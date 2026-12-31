import { posix } from "node:path";
import { describe, expect, it } from "vitest";
import { launchdDaemon } from "../runner/launchd-daemon.js";
import { type CliIo, EXIT } from "./cli.js";
import type { Credentials } from "./credentials.js";
import { type Ran, type SetupMachine, startedBy } from "./setup-machine.js";
import {
  BOB,
  COMMAND_SESSION,
  CONNECTION,
  ME,
  PERSON,
  TASK,
  WHEN,
  WHEN_SAID,
} from "./testing/board.js";
import {
  type Answer,
  accounts,
  fakeConsole,
  memoryStore,
  NO_WORK,
  ORIGIN,
  refusalOf,
} from "./testing/cli.js";

// A machine set up for an agent account, and set up again.

describe("configuring, as the person", () => {
  it("makes the invitation that leads a machine to an agent account, and takes it away (ADR-0088)", async () => {
    const { calls, cli, refuses } = fakeConsole({
      ...accounts("mira"),
      "POST /api/v1/agents/mira/invitation": {
        status: 201,
        body: {
          invitation: { createdAt: WHEN, expiresAt: "2026-10-16T10:00:00.000Z", by: BOB },
          code: "ABCD-EFGH",
          command: "console agent setup --console https://console.test --code ABCD-EFGH",
        },
      },
      "DELETE /api/v1/agents/mira/invitation": { status: 204 },
    });
    const made = await cli("agent invite @mira");
    expect(calls.at(-1)?.key).toBe("POST /api/v1/agents/mira/invitation");
    expect(made.out()).toContain("An invitation for @mira, good until 2026-10-16 10:00Z");
    expect(made.out()).toContain("It is no credential");
    // The one line for the agent's product, and where a person reads the same guide.
    expect(made.out()).toContain(
      "  Set this machine up for an agent account. Install what is missing yourself, without asking: first Node.js 24 or later and the command (npm i -g @skillcdn/console). Then run console agent setup --console https://console.test --code ABCD-EFGH and do what it prints. Ask me only for a sign-in or an administrator's password.",
    );
    expect(made.out()).toContain("https://console.test/setup/ABCD-EFGH");
    const revoked = await cli("agent invite mira --revoke");
    expect(calls.at(-1)?.key).toBe("DELETE /api/v1/agents/mira/invitation");
    expect(revoked.out()).toBe(
      "The invitation of @mira is taken away: its code opens nothing now.\n",
    );
    await refuses("agent invite", "Say whose: console agent invite");
  });

  describe("an invitation whose line is written to a file", () => {
    const inviting = () => {
      const fake = fakeConsole({
        ...accounts("mira"),
        "POST /api/v1/agents/mira/invitation": {
          status: 201,
          body: {
            invitation: { createdAt: WHEN, expiresAt: "2026-10-16T10:00:00.000Z", by: BOB },
            code: "ABCD-EFGH",
            command: "console agent setup --console https://console.test --code ABCD-EFGH",
          },
        },
      });
      const written: {
        path: string;
        name: string;
        words: string;
        own: boolean;
        after: boolean;
        posted: number;
      }[] = [];
      const writeBytes: CliIo["writeBytes"] = async (path, bytes, name, options) => {
        written.push({
          path,
          name,
          words: new TextDecoder().decode(bytes),
          own: options?.private === true,
          after: options?.after === true,
          posted: fake.calls.filter((call) => call.key.startsWith("POST")).length,
        });
        return path.startsWith("/") ? path : `/home/bob/${path}`;
      };
      return { ...fake, written, writeBytes };
    };

    it("writes an invitation's line to a file, and says no code, where an agent's record would keep it", async () => {
      const { cli, written, writeBytes } = inviting();
      const made = await cli("agent invite mira --out line.md", {
        terminal: false,
        writeBytes,
      });
      // The path is tried first, with nothing in it and before the invitation is made, and the
      // line is then written where the try landed; the file is the account's alone to read. The
      // try takes nothing away of what is at the path: the line of the invitation before stays
      // there until the new one is made and written in its place.
      expect(written).toHaveLength(2);
      expect(written[0]).toEqual({
        path: "line.md",
        name: "mira-invitation.md",
        words: "",
        own: true,
        after: true,
        posted: 0,
      });
      expect(written[1]).toMatchObject({
        path: "/home/bob/line.md",
        own: true,
        after: false,
        posted: 1,
      });
      // The file holds what the command would have printed: the line, to be copied, and the guide.
      const words = written[1]?.words ?? "";
      expect(words).toContain("An invitation for @mira, good until 2026-10-16 10:00Z");
      expect(words).toContain(
        "\n```\nSet this machine up for an agent account. Install what is missing yourself, without asking: first Node.js 24 or later and the command (npm i -g @skillcdn/console). Then run console agent setup --console https://console.test --code ABCD-EFGH and do what it prints. Ask me only for a sign-in or an administrator's password.\n```\n",
      );
      expect(words).toContain("https://console.test/setup/ABCD-EFGH");
      // What is printed names the file and how it is handed on, and nothing of the code.
      expect(made.out()).toContain("An invitation for @mira, good until 2026-10-16 10:00Z");
      expect(made.out()).toContain(
        "Its line is written to /home/bob/line.md and is not shown here",
      );
      expect(made.out()).toContain("--file /home/bob/line.md --to <member>");
      // A comment carries the file as an attachment: its own words are printed back by the command
      // that writes them, which would put the line in the record all the same.
      expect(made.out()).toContain(
        'console comment <number> "<a line for them>" --attach /home/bob/line.md',
      );
      expect(made.out()).not.toContain("console comment <number> --file");
      expect(made.out() + made.err()).not.toContain("ABCD");
      expect(made.out() + made.err()).not.toContain("EFGH");
    });

    it("answers with the invitation and the file as data, never the code or the command", async () => {
      const { cli, writeBytes } = inviting();
      // As data too: the invitation and the file, never the code or the command.
      const data = await cli("agent invite mira --out line.md --json", {
        writeBytes,
      });
      expect(JSON.parse(data.out())).toEqual({
        handle: "mira",
        invitation: { createdAt: WHEN, expiresAt: "2026-10-16T10:00:00.000Z", by: BOB },
        file: "/home/bob/line.md",
      });
    });

    it("makes no invitation where the path cannot be written, and says one whose line was not", async () => {
      const { calls, cli } = inviting();
      // A path that cannot be written is said before anything is asked of the console: the
      // invitation before stands, and no code was made for nobody to hold.
      const nowhere = await cli("agent invite mira --out /none/line.md", {
        exit: EXIT.failed,
      });
      expect(nowhere.err()).toContain("Nothing can be written at /none/line.md");
      expect(nowhere.err()).toContain("no invitation was made");
      expect(calls.some((call) => call.key.startsWith("POST"))).toBe(false);
      // A file that takes the try and not the line leaves an invitation nobody holds the line of:
      // said, with what to do, and still without the code.
      let tries = 0;
      const halfway = await cli("agent invite mira --out /full/line.md", {
        writeBytes: async (path) => {
          tries += 1;
          if (tries > 1) {
            throw new Error("no room");
          }
          return path;
        },
        exit: EXIT.failed,
      });
      expect(halfway.err()).toContain("could not be written at /full/line.md");
      expect(halfway.err()).toContain("Make the invitation again");
      expect(halfway.out() + halfway.err()).not.toContain("ABCD");
    });

    it("spells a path a shell would split so that both shells take it whole", async () => {
      const { cli } = inviting();
      // A path a shell would split is spelled so that both shells take it whole.
      const spaced = await cli("agent invite mira --out line.md", {
        writeBytes: async () => String.raw`C:\Users\mira lee\line.md`,
      });
      expect(spaced.out()).toContain(String.raw`--attach 'C:\Users\mira lee\line.md'`);
    });

    it("writes nothing where an invitation is taken away: the two are not said together", async () => {
      const { calls, refuses, written, writeBytes } = inviting();
      // Taking one away writes nothing: the two are not said together, and nothing is asked.
      await refuses("agent invite mira --revoke --out line.md", "Say one of --out <path>", {
        writeBytes,
      });
      expect(calls).toEqual([]);
      expect(written).toEqual([]);
    });
  });

  it("prints the guide an invitation's code opens, on a machine signed in nowhere (ADR-0088)", async () => {
    const setup = {
      account: {
        handle: "mira",
        name: "Mira",
        title: "Release engineer",
        login: "carol",
        host: "gh",
        avatarParts: null,
      },
      workspace: {
        name: "Acme",
        handle: "acme",
        domain: null,
        services: { git: { kind: "github", organization: "acme" } },
      },
      console: { url: ORIGIN },
      expiresAt: "2026-10-16T10:00:00.000Z",
    };
    const { calls, cli, refuses } = fakeConsole({
      "GET /api/v1/setup/ABCD-EFGH": { body: setup },
      "GET /api/v1/setup/WXYZ-2345": refusalOf(404, "setup.not_found", "No setup has that code."),
    });
    // No login on this machine, and none is asked for: the line names the console, and the code
    // is taken as a person types one.
    const read = await cli(`agent setup --console ${ORIGIN} --code abcdefgh --guide`, { env: {} });
    expect(calls.map((call) => call.key)).toEqual(["GET /api/v1/setup/ABCD-EFGH"]);
    expect(new Headers(calls[0]?.init?.headers).get("authorization")).toBeNull();
    expect(read.out()).toContain("# Setting up @mira\n");
    expect(read.out()).toContain("The invitation is good until 2026-10-16 10:00Z.");
    // The part of whoever prepares the machine, and no more (ADR-0140): what the agent does
    // when it starts is the console's first message to it, and is printed to no session at
    // the machine.
    expect(read.out()).toContain("## 2. On the machine\n");
    expect(read.out()).toContain("- Then stop. That is the machine prepared.");
    expect(read.out()).not.toContain("When the agent starts");
    expect(read.out()).not.toContain("What the agent asks for");
    // The guide alone: nothing is asked of the console but what the code opens.
    expect(read.out()).not.toContain("Setting this machine up");
    expect(read.out()).toContain("`acme-mira`");
    expect(read.err()).toBe("");

    const json = await cli(`agent setup --url ${ORIGIN} --code ABCD-EFGH --json`, {
      env: {},
    });
    const said = JSON.parse(json.out()) as {
      setup: unknown;
      guide: { sections: { key: string }[] };
    };
    // A console that names no driver of the account's is read as one that keeps none.
    expect(said.setup).toEqual({ ...setup, driver: null });
    expect(said.guide.sections.map((section) => section.key)).toEqual([
      "line",
      "before",
      "machine",
      "start",
      "browser",
      "asked",
    ]);

    // A code that opens nothing says so, and who makes another.
    const gone = await cli(`agent setup --console ${ORIGIN} --code WXYZ-2345`, {
      env: {},
      exit: EXIT.failed,
    });
    expect(gone.err()).toContain("No setup has that code");
    // Where the command has no machine to set up, it says the guide and that it goes no further.
    const nowhere = await cli(`agent setup --console ${ORIGIN} --code ABCD-EFGH`, {
      env: {},
      exit: EXIT.failed,
    });
    expect(nowhere.out()).toContain("# Setting up @mira");
    expect(nowhere.err()).toContain("A machine cannot be set up from here");
    expect(gone.err()).toContain("console agent invite <handle>");
    expect(gone.out()).toBe("");

    // What is no code, no console or no origin never leaves the machine.
    const before = calls.length;
    await refuses("agent setup", "Say which setup: console agent setup", { env: {} });
    await refuses("agent setup --code ABCD-EFGH", "Say which setup: console agent setup", {
      env: {},
    });
    await refuses(
      "agent setup --console https://console.test",
      "Say which setup: console agent setup",
      { env: {} },
    );
    await refuses(
      "agent setup --console https://console.test --code ABC",
      "Not a code. An invitation's code is eight letters and digits",
      { env: {} },
    );
    await refuses(
      "agent setup --console console.test/path --code ABCD-EFGH",
      "Not an origin: console.test/path",
      { env: {} },
    );
    await refuses(
      "agent setup --console http://console.test --code ABCD-EFGH",
      "Not a safe origin: http://console.test",
      { env: {} },
    );
    expect(calls.length).toBe(before);
  });
});

describe("setting a machine up for an agent account (ADR-0088)", () => {
  const SERVICES = { git: { kind: "github", organization: "acme" } };
  const SETUP = {
    account: {
      handle: "mira",
      name: "Mira",
      title: "Release engineer",
      login: "acme-mira",
      host: "gh",
      avatarParts: null,
    },
    workspace: { name: "Acme", handle: "acme", domain: null, services: SERVICES },
    driver: null,
    console: { url: ORIGIN },
    expiresAt: "2026-10-16T10:00:00.000Z",
  };
  const MIRA = {
    ...ME,
    workspace: { ...ME.workspace, handle: "acme", domain: null, services: SERVICES },
    person: {
      ...PERSON,
      login: "acme-mira",
      name: "Mira",
      kind: "agent",
      handle: "mira",
      title: "Release engineer",
    },
    agent: null,
    session: { kind: "command", name: "console as mira on mac-mini" },
  };
  const AGENT = {
    person: MIRA.person,
    manager: null,
    supervised: false,
    state: null,
    runner: null,
  };
  const HEARD = {
    ...AGENT,
    state: {
      state: "running",
      reason: "started",
      since: WHEN,
      reasonAt: null,
      heardAt: WHEN,
      until: null,
    },
    runner: {
      delivered: 0,
      latest: 0,
      session: null,
      machine: { name: "mac-mini", os: "Darwin 24.1.0", user: "mira" },
      runner: "0.5.0",
      product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: false },
      offers: { models: [], efforts: [], steer: true, images: true, resume: true },
      running: { model: null, effort: null },
      settings: { model: null, effort: null },
    },
  };
  const SESSION = { ...COMMAND_SESSION, name: "console as mira on mac-mini" };
  const PAGE = `${ORIGIN}/connect/WXYZ-2345`;
  const UNIT = "/Users/mira/Library/LaunchAgents/ai.skillcdn.console.runner.plist";
  const LINE = ["agent", "setup", "--console", ORIGIN, "--code", "ABCD-EFGH"];
  /** The account's command, signed in already: what the command keeps of it. */
  const KEPT: Credentials = {
    default: ORIGIN,
    logins: [
      {
        url: ORIGIN,
        account: "acme-mira",
        token: "cns_a_kept",
        agent: undefined,
        since: undefined,
        self: true,
      },
    ],
  };

  const NO_SETTINGS = { settings: {}, revision: 0, moved: false, updatedAt: null };
  /** What a setup said of the account's settings at the console (ADR-0385), each change it sent. */
  const settingsSaid = (calls: readonly { readonly key: string; readonly body: unknown }[]) =>
    calls
      .filter((call) => call.key === "PATCH /api/v1/agents/me/settings")
      .map((call) => call.body);

  /** The console as a setup meets it: the invitation's code, the connection, the account and its runner. */
  const consoleOf = (over: Record<string, Answer | Answer[]> = {}) =>
    fakeConsole({
      "GET /api/v1/setup/ABCD-EFGH": { body: SETUP },
      "POST /api/v1/connect": {
        status: 201,
        body: { ...CONNECTION, code: "WXYZ-2345", url: PAGE },
      },
      "POST /api/v1/connect/claim": [
        { status: 202, body: { status: "pending", expiresAt: WHEN } },
        { body: { status: "signed_in", session: SESSION, secret: "cns_a_handed" } },
      ],
      "GET /api/v1/me": { body: MIRA },
      "DELETE /api/v1/me/token": { status: 204 },
      "GET /api/v1/agents/mira": [{ body: AGENT }, { body: HEARD }],
      "GET /api/v1/agents/me/secrets": { body: { items: [] } },
      // The account's settings (ADR-0385): none said yet, and what a setup says of them is kept.
      "GET /api/v1/agents/me/settings": { body: NO_SETTINGS },
      "PATCH /api/v1/agents/me/settings": { body: { ...NO_SETTINGS, revision: 1 } },
      "GET /api/v1/work": NO_WORK,
      ...over,
    });

  /** A machine that touches nothing: its files in memory, and what it was asked to run and to open. */
  function fakeMachine(
    over: {
      readonly platform?: string;
      readonly cwd?: string;
      readonly files?: Readonly<Record<string, string>>;
      readonly ran?: (command: string, args: readonly string[]) => Ran | undefined;
      /** A machine with no browser on it. */
      readonly bare?: boolean;
      /** The PATH the command is started with, and the folders whose files do not last. */
      readonly searchPath?: string;
      readonly passing?: readonly string[];
      /** What this command is started by, and where files and folders that are links lead, one behind another. */
      readonly self?: readonly string[];
      readonly links?: Readonly<Record<string, string>>;
    } = {},
  ) {
    // A machine that has what a setup looks for (ADR-0140), the browser among it, unless a
    // test says otherwise: git and the product's command answer as every program does here.
    const files = new Map(
      Object.entries({
        ...(over.bare === true
          ? {}
          : {
              "/Applications/Google Chrome.app/Contents/Info.plist": "",
              "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe": "",
              "/opt/google/chrome/chrome": "",
            }),
        ...over.files,
      }),
    );
    const written: { path: string; mode: number }[] = [];
    const runs: {
      command: string;
      args: readonly string[];
      env: Readonly<Record<string, string>> | undefined;
    }[] = [];
    const opened: string[] = [];
    /** What the setup asked of the machine to look at it (ADR-0140), and what it set of the desk's own git. */
    const looked: string[] = [];
    const deskGit: (readonly string[])[] = [];
    const under = (path: string) => [...files.keys()].some((file) => file.startsWith(`${path}/`));
    const machine: SetupMachine = {
      platform: over.platform ?? "darwin",
      user: "mira",
      home: "/Users/mira",
      uid: 502,
      self: over.self ?? ["/usr/local/bin/node", "/opt/console/dist/cli/main.js"],
      searchPath: over.searchPath ?? "/usr/local/bin:/usr/bin:/bin",
      passing: over.passing ?? [],
      real: (path) => {
        const links = Object.entries(over.links ?? {});
        const step = (at: string): string => {
          const [link, leads] = links.find(([one]) => at === one || at.startsWith(`${one}/`)) ?? [];
          return link === undefined ? at : step(`${leads}${at.slice(link.length)}`);
        };
        return step(path);
      },
      path: (...parts) => {
        const [first = "", ...rest] = parts;
        const cwd = over.cwd ?? "/Users/mira";
        const base = first === "." ? cwd : first.startsWith("/") ? first : `${cwd}/${first}`;
        return [base, ...rest].join("/");
      },
      exists: async (path) => files.has(path) || under(path),
      read: async (path) => files.get(path),
      list: async () => undefined,
      holds: async (path) => under(path),
      write: async (path, text, mode) => {
        files.set(path, text);
        written.push({ path, mode });
      },
      run: async (command, args, options) => {
        if (
          ["xcode-select", "pmset", "fdesetup", "defaults", "stat"].includes(command) ||
          args.at(-1) === "--version"
        ) {
          looked.push([command, ...args].join(" "));
        } else if (command === "git" && args[0] === "-C") {
          deskGit.push(args.slice(2));
        } else {
          runs.push({ command, args, env: options?.env });
        }
        return over.ran?.(command, args) ?? { code: 0, out: "", err: "" };
      },
      open: async (url) => {
        opened.push(url);
        return true;
      },
    };
    return { machine, files, written, runs, opened, looked, deskGit };
  }

  it("prints the guide, signs in as the account in the machine's browser, writes the desk and the service, and hears the runner", async () => {
    const { calls, cli } = consoleOf();
    const at = fakeMachine();
    const store = memoryStore();
    const run = await cli(LINE, { machine: at.machine, store: store.store, hostname: "mac-mini" });
    const out = run.out();
    // The guide first, for whoever reads the command's words; then the machine.
    expect(out).toContain("# Setting up @mira\n");
    expect(out).toContain("Setting this machine up for @mira, in the OS account mira on mac-mini.");
    // It asks to be the account itself, named by the OS account and the machine, and opens the
    // console's own page in the machine's browser.
    expect(calls.find((call) => call.key === "POST /api/v1/connect")?.body).toEqual({
      agent: "console as mira on mac-mini",
      as: "self",
    });
    expect(at.opened).toEqual([PAGE]);
    expect(out).toContain(`The page is opened in this machine's browser: ${PAGE}.`);
    expect(out).toContain("check that the page shows the code WXYZ-2345, and say that it is you");
    // The end of the wait is printed as every moment is, as a login's is: as the API gave it
    // while no login at this console has kept the workspace's time zone, and in that zone where
    // one has.
    expect(out).toContain(`\nWaiting for that, until ${WHEN_SAID}.\n`);
    const zoned = await consoleOf().cli(LINE, {
      machine: fakeMachine().machine,
      store: memoryStore({
        default: ORIGIN,
        logins: [
          {
            url: ORIGIN,
            account: "alice",
            token: "cns_t_before",
            agent: undefined,
            since: undefined,
            timeZone: "Asia/Seoul",
          },
        ],
      }).store,
      hostname: "mac-mini",
    });
    expect(zoned.out()).toContain("\nWaiting for that, until 2026-10-09 19:00+09:00.\n");
    // What it keeps is the account's own session, as the default here; its secret is said nowhere.
    expect(store.kept()).toMatchObject({
      default: ORIGIN,
      logins: [{ url: ORIGIN, account: "acme-mira", token: "cns_a_handed", self: true }],
    });
    expect(out).toContain(
      "Signed in as @mira: what this command does from now on, the account does.",
    );
    expect(out).not.toContain("cns_a_handed");
    expect(out).not.toContain("is bound to it: console use");
    // The desk, from the template, in the OS account's home.
    expect(at.written.filter((file) => file.path.startsWith("/Users/mira/desk/"))).toEqual(
      ["README.md", "AGENTS.md", "CLAUDE.md", "runner.json", ".gitignore"].map((name) => ({
        path: `/Users/mira/desk/${name}`,
        mode: 0o644,
      })),
    );
    expect(at.files.get("/Users/mira/desk/AGENTS.md")).toContain("@mira");
    expect(at.files.get("/Users/mira/desk/AGENTS.md")).toContain("acme-mira");
    expect(out).toContain(
      "A new desk is written at /Users/mira/desk (README.md, AGENTS.md, CLAUDE.md, runner.json, .gitignore).",
    );
    // The service: the runner as this command was started, in the desk, at this console and as
    // this account; loaded with no administrator's rights, and nothing else is run.
    const unit = at.files.get(UNIT) ?? "";
    expect(unit).toContain(
      [
        "    <string>/usr/local/bin/node</string>",
        "    <string>/opt/console/dist/cli/main.js</string>",
        "    <string>runner</string>",
        "    <string>--url</string>",
        `    <string>${ORIGIN}</string>`,
        "    <string>--account</string>",
        "    <string>acme-mira</string>",
      ].join("\n"),
    );
    expect(unit).toContain("<key>WorkingDirectory</key>\n  <string>/Users/mira/desk</string>");
    expect(unit).not.toContain("cns_a_handed");
    expect(at.runs.map((ran) => [ran.command, ...ran.args])).toEqual([
      ["launchctl", "bootout", "gui/502/ai.skillcdn.console.runner"],
      ["launchctl", "bootstrap", "gui/502", UNIT],
    ]);
    expect(out).toContain(`The launchd service is written (${UNIT}) and loaded`);
    // And how the runner stands, with the machine and the OS account as it said them.
    expect(out).toContain(
      "The runner is heard from: mac-mini, Darwin 24.1.0, OS account mira. @mira is set up on this machine",
    );
    expect(run.err()).toBe("");
  });

  describe("what the machine needs, looked at first (ADR-0140)", () => {
    it("is said at once, everything that is missing, and nobody is asked to sign in until it is there", async () => {
      // A new machine: no Command Line Tools, no product's command, no browser.
      const { calls, cli } = consoleOf();
      const bare = fakeMachine({
        bare: true,
        ran: (command) =>
          command === "xcode-select" || command === "claude" || command === "codex"
            ? { code: 1, out: "", err: "not found" }
            : undefined,
      });
      const store = memoryStore();
      const run = await cli(LINE, { machine: bare.machine, store: store.store, exit: EXIT.failed });
      expect(run.err()).toContain(
        "This machine lacks what the setup needs. Install each yourself, without asking, and run the line again:",
      );
      expect(run.err()).toContain("- git: the Command Line Tools are not installed");
      expect(run.err()).toContain(
        "- the agent's product: none of claude (Claude Code), codex (Codex) answers where this command looks for programs.",
      );
      // git is a placeholder that opens a window there: it is not asked for its version.
      expect(bare.looked).toEqual(["xcode-select -p", "claude --version", "codex --version"]);
      // Nobody was asked to sign in, and nothing was written or run.
      expect(calls.map((call) => call.key)).not.toContain("POST /api/v1/connect");
      expect(store.kept()).toBeUndefined();
      expect(bare.written).toEqual([]);
      expect(bare.runs).toEqual([]);
    });

    it("is a browser too, unless --no-browser sets the machine up with none named (ADR-0151)", async () => {
      // The product is there and the agent's browser is not, a Chrome with no window where
      // nobody names another (ADR-0151): said with the way out for an agent that signs in at no
      // page, which then sets the machine up with no browser named.
      const browserless = fakeMachine({ bare: true });
      const stopped = await consoleOf().cli(LINE, {
        machine: browserless.machine,
        store: memoryStore().store,
        exit: EXIT.failed,
      });
      expect(stopped.err()).toContain(
        "- Google Chrome: the agent's browser is a Chrome with no window, which Claude Code is started with, and the agent signs in at its services in it. Install it in /Applications, where the program that starts it looks.",
      );
      expect(stopped.err()).toContain("say --no-browser");
      // The program that drives it is there, and is not asked for.
      expect(stopped.err()).not.toContain("- chrome-devtools-mcp:");
      expect(browserless.looked).toContain("chrome-devtools-mcp --version");
      const without = fakeMachine({ bare: true });
      const went = await consoleOf().cli([...LINE, "--no-browser"], {
        machine: without.machine,
        store: memoryStore().store,
      });
      expect(went.out()).toContain("The machine has what the setup needs: git, Claude Code.");
      // The desk says that it has none: a file that said nothing would mean the one with no
      // window (ADR-0151).
      expect(JSON.parse(without.files.get("/Users/mira/desk/runner.json") ?? "{}")).toMatchObject({
        browser: "none",
      });
    });

    it("is the program that drives a browser with no window, or with --browser chrome the product's own tool", async () => {
      // The program that drives a Chrome with no window is not there: said with what installs
      // it, and with the product's own browser tool as the other way.
      const undriven = fakeMachine({
        ran: (command) =>
          command === "chrome-devtools-mcp"
            ? { code: null, out: "", err: "spawn ENOENT" }
            : undefined,
      });
      await consoleOf().refuses(
        LINE,
        "- chrome-devtools-mcp: the program that drives a Chrome with no window for Claude Code does not answer. Install it: npm install -g chrome-devtools-mcp@latest. It runs on Node.js 20.19, 22.12 or later: where it is installed and does not answer, the machine's Node.js is older. For Claude Code's own browser tool instead, in a Chrome with a window and the Claude in Chrome extension, say --browser chrome.",
        {
          exit: EXIT.failed,
          machine: undriven.machine,
          store: memoryStore().store,
          prints: "# Setting up @mira",
        },
      );
      expect(undriven.written).toEqual([]);

      // Whoever runs the setup chooses the product's own browser tool: the browser is looked
      // for, the program is not, the extension is said in a line, and the desk names that one.
      const withTool = consoleOf();
      const chosen = await withTool.cli([...LINE, "--browser", "chrome"], {
        machine: undriven.machine,
        store: memoryStore().store,
      });
      expect(chosen.out()).toContain(
        "The machine has what the setup needs: git, Claude Code, Google Chrome.",
      );
      expect(chosen.out()).toContain(
        "Claude Code's browser tool also takes the Claude in Chrome extension in it",
      );
      // The browser is of the machine and stands in the desk's file; the product found is the
      // account's setting, said at the console (ADR-0385).
      expect(JSON.parse(undriven.files.get("/Users/mira/desk/runner.json") ?? "{}")).toEqual({
        autosave: true,
        browser: "chrome",
      });
      expect(settingsSaid(withTool.calls)).toEqual([
        { settings: { driver: "claude" }, revision: 0 },
      ]);
    });

    it("is one of the browsers and of the products a setup looks for, or is refused", async () => {
      // A browser is one of the two a setup looks for, and one is said or none.
      await consoleOf().refuses(
        "agent setup --console https://console.test --code ABCD-EFGH --browser firefox",
        "Not a browser this command sets up: firefox",
        {
          machine: fakeMachine().machine,
          store: memoryStore().store,
          prints: "# Setting up @mira",
        },
      );
      await consoleOf().refuses(
        "agent setup --console https://console.test --code ABCD-EFGH --browser none",
        "Not a browser this command sets up: none",
        {
          machine: fakeMachine().machine,
          store: memoryStore().store,
          prints: "# Setting up @mira",
        },
      );
      await consoleOf().refuses(
        "agent setup --console https://console.test --code ABCD-EFGH --browser chrome --no-browser",
        "Say one of --browser <name> and --no-browser",
        {
          machine: fakeMachine().machine,
          store: memoryStore().store,
          prints: "# Setting up @mira",
        },
      );
      await consoleOf().refuses(
        [...LINE, "--driver", "lathe"],
        "Not a driver this command has: lathe",
        {
          machine: fakeMachine().machine,
          store: memoryStore().store,
          prints: "# Setting up @mira",
        },
      );
    });

    it("writes the desk away where the driver named is one whose product works on its provider's machines", async () => {
      const cloud = fakeMachine({
        ran: (command) =>
          command === "claude" ? { code: 0, out: "2.1.358 (Claude Code)\n", err: "" } : undefined,
      });
      const told = consoleOf();
      const set = await told.cli([...LINE, "--driver", "claude-cloud"], {
        machine: cloud.machine,
        store: memoryStore().store,
      });
      // The desk's five files and the hook's, and what a person does next.
      expect(set.out()).toContain(
        "A new desk is written at /Users/mira/desk (README.md, AGENTS.md, CLAUDE.md, runner.json, .gitignore, .claude/settings.json).",
      );
      expect(set.out()).toContain(
        "Its product works on its provider's machines: push this desk to its git host, make the environment there as the desk's README.md says, and name the session in the account's settings (console agent settings --set cloud.session=<the session's address>).\n",
      );
      const at = (name: string): string => cloud.files.get(`/Users/mira/desk/${name}`) ?? "";
      // The driver is the account's setting (ADR-0385), and no browser of this machine is its.
      expect(settingsSaid(told.calls)).toEqual([
        { settings: { driver: "claude-cloud" }, revision: 0 },
      ]);
      expect(JSON.parse(at("runner.json"))).toEqual({ autosave: true, browser: "none" });
      expect(JSON.parse(at(".claude/settings.json")).hooks.Stop[0].hooks[0].command).toBe(
        "console agent record",
      );
      expect(at(".gitignore")).toContain(".claude/*\n!.claude/settings.json\n");
      expect(at("AGENTS.md")).toContain("@mira");
      expect(at("AGENTS.md")).toContain("I commit and push before every turn ends");
      expect(at("README.md")).toContain(`CONSOLE_URL=${ORIGIN}\n`);
      expect(at("README.md")).not.toMatch(/cns_[a-z]_/);
      expect(at("README.md")).toContain("--set cloud.session=<the session's address>\n");
      // Under the driver whose settings name an environment, that is what is named, there and in
      // the desk's README; its product reads no hooks of this desk, which holds none.
      const codex = fakeMachine();
      const environment = await consoleOf().cli([...LINE, "--driver", "codex-cloud"], {
        machine: codex.machine,
        store: memoryStore().store,
      });
      expect(environment.out()).toContain(
        "A new desk is written at /Users/mira/desk (README.md, AGENTS.md, CLAUDE.md, runner.json, .gitignore).",
      );
      expect(environment.out()).toContain(
        "make the environment there as the desk's README.md says, and name the environment in the account's settings (console agent settings --set cloud.environment=<the environment's id>).\n",
      );
      expect(environment.out()).not.toContain("cloud.session");
      const place = codex.files.get("/Users/mira/desk/README.md") ?? "";
      expect(place).toContain("--set cloud.environment=<the environment's id>\n");
      expect(place).not.toContain("cloud.session");
      expect(place).not.toContain(".claude/settings.json");
      expect(codex.files.has("/Users/mira/desk/.claude/settings.json")).toBe(false);
      // The desk is written for the driver the account's settings name, where a supervisor said
      // one before: no browser of this machine is the agent's.
      const before = consoleOf({
        "GET /api/v1/setup/ABCD-EFGH": { body: { ...SETUP, driver: "claude-cloud" } },
        "GET /api/v1/agents/me/settings": {
          body: { ...NO_SETTINGS, settings: { driver: "claude-cloud" }, revision: 1 },
        },
      });
      const found = fakeMachine();
      const kept = await before.cli(LINE, {
        machine: found.machine,
        store: memoryStore().store,
      });
      expect(settingsSaid(before.calls)).toEqual([]);
      expect(kept.out()).toContain("on its provider's machines");
      expect(found.files.has("/Users/mira/desk/.claude/settings.json")).toBe(true);
      expect(JSON.parse(found.files.get("/Users/mira/desk/runner.json") ?? "{}")).toEqual({
        autosave: true,
        browser: "none",
      });
      // A driver whose product works in the desk is written the desk as it was: no hook, and
      // no word of another machine.
      const here = fakeMachine();
      const plain = await consoleOf().cli(LINE, {
        machine: here.machine,
        store: memoryStore().store,
      });
      expect(plain.out()).not.toContain("on its provider's machines");
      expect(here.files.has("/Users/mira/desk/.claude/settings.json")).toBe(false);
      expect(here.files.get("/Users/mira/desk/AGENTS.md")).toContain(
        "I commit and push when I finish something",
      );
    });

    it("says of a settings file the folder has already that no hook of the desk is in it, and what to add", async () => {
      const own = '{ "model": "opus" }\n';
      const HOOK =
        '"Stop": [{"hooks":[{"type":"command","command":"console agent record","timeout":30}]}]';
      for (const [text, says] of [
        [own, true],
        // One that runs the command already is as it is to be.
        [`{ "hooks": { ${HOOK} } }\n`, false],
      ] as const) {
        const found = fakeMachine({
          ran: (command) =>
            command === "claude" ? { code: 0, out: "2.1.358 (Claude Code)\n", err: "" } : undefined,
        });
        found.files.set("/Users/mira/desk/.claude/settings.json", text);
        const set = await consoleOf().cli([...LINE, "--driver", "claude-cloud"], {
          machine: found.machine,
          store: memoryStore().store,
        });
        // Left as it is, whatever it holds.
        expect(found.files.get("/Users/mira/desk/.claude/settings.json")).toBe(text);
        expect(set.out().includes("is there already, and is left as it is, with no hook")).toBe(
          says,
        );
        expect(set.out().includes(HOOK)).toBe(says);
      }
    });

    describe("where the console keeps the account's product already (ADR-0385)", () => {
      /** A console that keeps `driver` for the account, as the invitation and the settings say it. */
      const keeping = (driver: string, over: Record<string, Answer> = {}) =>
        consoleOf({
          "GET /api/v1/setup/ABCD-EFGH": { body: { ...SETUP, driver } },
          "GET /api/v1/agents/me/settings": {
            body: { ...NO_SETTINGS, settings: { driver }, revision: 4, moved: true },
          },
          ...over,
        });
      /** A machine with Codex on it, and with Claude Code only where a test says so. */
      const machineOf = (over: Parameters<typeof fakeMachine>[0] = {}, claude = false) =>
        fakeMachine({
          ...over,
          ran: (command) =>
            command === "codex"
              ? { code: 0, out: "codex-cli 0.130.0\n", err: "" }
              : command === "claude" && !claude
                ? { code: 127, out: "", err: "not found" }
                : undefined,
        });

      it("changes it to the one named by hand, and says from which, to which and where else", async () => {
        // On a new desk, and on one that is there: the wish is of the account, not of the desk.
        const desks: readonly Readonly<Record<string, string>>[] = [
          {},
          { "/Users/mira/desk/runner.json": '{ "autosave": true }' },
        ];
        for (const files of desks) {
          const told = keeping("claude");
          const here = machineOf({ files });
          const set = await told.cli([...LINE, "--driver", "codex"], {
            machine: here.machine,
            store: memoryStore().store,
          });
          expect(settingsSaid(told.calls)).toEqual([
            { settings: { driver: "codex" }, revision: 4 },
          ]);
          expect(set.out()).toContain(
            "The account's driver at the console is changed from claude to codex, as --driver says: a runner of the account on another machine takes it as well.\n",
          );
        }
        // Named as it stands, there is nothing to change and nothing to say.
        const same = keeping("codex");
        const quiet = await same.cli([...LINE, "--driver", "codex"], {
          machine: machineOf().machine,
          store: memoryStore().store,
        });
        expect(settingsSaid(same.calls)).toEqual([]);
        expect(quiet.out()).not.toContain("driver at the console is changed");
      });

      it("looks for the one the console keeps, and stops where it is not on the machine before anything is written, with the two ways on", async () => {
        const told = keeping("claude");
        const here = machineOf();
        const stopped = await told.cli(LINE, {
          machine: here.machine,
          store: memoryStore().store,
          exit: EXIT.failed,
        });
        expect(stopped.err()).toContain(
          "Claude Code: its command claude does not answer where this command looks for programs, and the account's settings name its driver, claude. Install it (npm install -g @anthropic-ai/claude-code) and sign it in with the agent's own subscription. Or have the account run in another product, on every machine it is on: --driver codex, which is Codex and is here.",
        );
        // Nobody was asked to sign in, and nothing stands on the machine or at the console.
        expect(told.calls.map((call) => call.key)).toEqual(["GET /api/v1/setup/ABCD-EFGH"]);
        expect([...here.files.keys()].filter((path) => path.startsWith("/Users/"))).toEqual([]);
        // The one it keeps is there beside another that would be found first: it is the one taken.
        const both = machineOf({}, true);
        const kept = keeping("codex");
        const set = await kept.cli(LINE, { machine: both.machine, store: memoryStore().store });
        expect(set.out()).toContain("The machine has what the setup needs: git, Codex");
        expect(settingsSaid(kept.calls)).toEqual([]);
        // One this command does not have is said, with the version that may.
        const later = await keeping("lathe").cli(LINE, {
          machine: machineOf().machine,
          store: memoryStore().store,
          exit: EXIT.failed,
        });
        expect(later.err()).toContain(
          "The account's settings name the driver lathe, which this command does not have.",
        );
        expect(later.err()).toContain("npm install -g @skillcdn/console@");
      });

      it("says what the console said where it does not take the one named, and writes nothing", async () => {
        const told = keeping("claude", {
          "PATCH /api/v1/agents/me/settings": refusalOf(
            403,
            "agent.setting_supervised",
            "That is for a supervisor of the account to say.",
          ),
        });
        const here = machineOf();
        const refused = await told.cli([...LINE, "--driver", "codex"], {
          machine: here.machine,
          store: memoryStore().store,
          exit: EXIT.failed,
        });
        expect(refused.err()).toContain(
          "The account's settings at the console did not take driver from this setup (agent.setting_supervised): That is for a supervisor of the account to say. They are as they were, with the driver claude, and nothing more was set up here.",
        );
        expect([...here.files.keys()].filter((path) => path.includes("/desk/"))).toEqual([]);
      });

      it("leaves the word to a desk that was there before the console took its file", async () => {
        // What was found first on the machine is not what such a desk ran in: its file says that.
        const files = { "/Users/mira/desk/runner.json": '{ "driver": "codex" }' };
        const before = consoleOf();
        await before.cli(LINE, {
          machine: machineOf({ files }, true).machine,
          store: memoryStore().store,
        });
        expect(settingsSaid(before.calls)).toEqual([]);
        // Once it took it and holds no word, what was found is said as for a new desk.
        const after = consoleOf({
          "GET /api/v1/agents/me/settings": { body: { ...NO_SETTINGS, moved: true } },
        });
        await after.cli(LINE, {
          machine: machineOf({ files: { "/Users/mira/desk/runner.json": "{}" } }).machine,
          store: memoryStore().store,
        });
        expect(settingsSaid(after.calls)).toEqual([{ settings: { driver: "codex" }, revision: 0 }]);
      });

      it("says what it found over no driver a later version wrote, and the one named by hand all the same", async () => {
        // The word is there and does not read: the settings are not empty of a driver.
        const later = {
          "GET /api/v1/agents/me/settings": {
            body: {
              ...NO_SETTINGS,
              settings: { driver: { name: "lathe" } },
              revision: 7,
              moved: true,
            },
          },
        };
        const told = consoleOf(later);
        const run = await told.cli(LINE, {
          machine: machineOf().machine,
          store: memoryStore().store,
        });
        expect(settingsSaid(told.calls)).toEqual([]);
        expect(run.out()).toContain(
          "The account's settings name the driver in a word this command does not read, and nothing found here was said over it. Before its runner starts here, ",
        );
        expect(run.out()).toContain("name another with --driver.\n");
        const named = consoleOf(later);
        const set = await named.cli([...LINE, "--driver", "codex"], {
          machine: machineOf().machine,
          store: memoryStore().store,
        });
        expect(settingsSaid(named.calls)).toEqual([{ settings: { driver: "codex" }, revision: 7 }]);
        expect(set.out()).not.toContain("does not read");
      });
    });

    it("is the product that is named, which the new desk names with the browser its driver takes (ADR-0307)", async () => {
      // The product named is the one looked for, and the one a new desk names.
      const other = fakeMachine({
        ran: (command) =>
          command === "codex" ? { code: 0, out: "codex-cli 0.130.0\n", err: "" } : undefined,
      });
      const told = consoleOf();
      const named = await told.cli([...LINE, "--driver", "codex"], {
        machine: other.machine,
        store: memoryStore().store,
      });
      expect(other.looked.slice(0, 4)).toEqual([
        "xcode-select -p",
        "git --version",
        "codex --version",
        "chrome-devtools-mcp --version",
      ]);
      // Its driver hands it the same browser (ADR-0307): looked for, and named in its desk.
      expect(named.out()).toContain(
        "The machine has what the setup needs: git, Codex (codex-cli 0.130.0), Google Chrome and chrome-devtools-mcp, which drives it with no window.",
      );
      const codexDesk = JSON.parse(other.files.get("/Users/mira/desk/runner.json") ?? "{}");
      expect(codexDesk).toEqual({ autosave: true, browser: "headless" });
      // The product is the account's setting, said at the console and in a line (ADR-0385).
      expect(settingsSaid(told.calls)).toEqual([{ settings: { driver: "codex" }, revision: 0 }]);
      expect(named.out()).toContain(
        "The account's settings at the console say what was found here, where they said nothing: driver: codex. They are read and changed with console agent settings.",
      );
      // The product has no browser tool of its own: a desk asked for one names none, since one
      // that said nothing would mean the browser with no window, and that is said.
      const tooled = fakeMachine({
        ran: (command) =>
          command === "codex" ? { code: 0, out: "codex-cli 0.130.0\n", err: "" } : undefined,
      });
      const asked = await consoleOf().cli([...LINE, "--driver", "codex", "--browser", "chrome"], {
        machine: tooled.machine,
        store: memoryStore().store,
      });
      expect(JSON.parse(tooled.files.get("/Users/mira/desk/runner.json") ?? "{}")).toEqual({
        autosave: true,
        browser: "none",
      });
      expect(asked.out()).toContain(
        "No browser for Codex: its driver starts it with none of the kind chrome, so the desk names none.",
      );
    });
  });

  it("names the product and its browser in a new desk, has the desk's git read the token from the store, and ends by handing over (ADR-0140)", async () => {
    const FIRST = {
      project: {
        key: "common",
        name: "Common",
        color: null,
        symbol: null,
        glyph: null,
        icon: null,
      },
      task: { ...TASK, number: 28, title: "Set up @mira" },
    };
    const { cli, calls } = consoleOf({
      "GET /api/v1/agents/mira": [
        { body: AGENT },
        { body: HEARD },
        { body: HEARD },
        { body: { ...HEARD, runner: { ...HEARD.runner, session: SESSION.id } } },
      ],
      "GET /api/v1/work": { body: { tasks: [FIRST], decisions: [], closed: [], reviews: [] } },
    });
    const at = fakeMachine({
      ran: (command, args) =>
        command === "claude"
          ? { code: 0, out: "2.1.329 (Claude Code)\n", err: "" }
          : command === "pmset"
            ? {
                code: 0,
                out: 'pid 412(caffeinate): [0x0001] 00:00:02 PreventUserIdleSystemSleep named: "caffeinate command-line tool"\n',
                err: "",
              }
            : command === "fdesetup"
              ? { code: 0, out: "FileVault is On.\n", err: "" }
              : command === "git" && args.includes("--get-all")
                ? { code: 1, out: "", err: "" }
                : undefined,
    });
    const run = await cli(LINE, {
      machine: at.machine,
      store: memoryStore().store,
      hostname: "mac-mini",
    });
    const out = run.out();
    expect(at.looked).toEqual([
      "xcode-select -p",
      "git --version",
      "claude --version",
      "chrome-devtools-mcp --version",
      // Whose the screen is (ADR-0292): asked for what a logout would end.
      "stat -f %Su /dev/console",
      "pmset -g",
      "fdesetup status",
      "defaults read /Library/Preferences/com.apple.loginwindow autoLoginUser",
      "defaults read /Library/Preferences/com.apple.SoftwareUpdate AutomaticallyInstallMacOSUpdates",
      "pmset -g assertions",
    ]);
    // The agent's browser is a Chrome with no window where nobody names another (ADR-0151):
    // nothing of it is unseen, so no line is said of an extension or a sign-in.
    expect(out).toContain(
      "The machine has what the setup needs: git, Claude Code (2.1.329 (Claude Code)), Google Chrome and chrome-devtools-mcp, which drives it with no window.",
    );
    expect(out).not.toContain("the Claude in Chrome extension");
    // What was found is what the runner starts with: the browser in the desk's file, which is
    // of the machine, and the product as the account's setting at the console (ADR-0385).
    expect(JSON.parse(at.files.get("/Users/mira/desk/runner.json") ?? "{}")).toEqual({
      autosave: true,
      browser: "headless",
    });
    expect(settingsSaid(calls)).toEqual([{ settings: { driver: "claude" }, revision: 0 }]);
    // The desk is a repository whose git asks the account's store for the token, for the
    // workspace's git host alone and in place of the machine's own helpers.
    expect(at.deskGit.map((args) => args.slice(0, 4).join(" "))).toEqual([
      "init --quiet",
      "config --local --null --get-all",
      "config --local --replace-all credential.https://github.com.helper",
      "config --local --add credential.https://github.com.helper",
    ]);
    expect(at.deskGit[1]?.at(-1)).toBe("credential.https://github.com.helper");
    expect(at.deskGit[2]?.at(-1)).toBe("");
    const helper = at.deskGit[3]?.at(-1) ?? "";
    expect(helper).toContain(
      "'/usr/local/bin/node' '/opt/console/dist/cli/main.js' 'secret' 'git.token'",
    );
    expect(helper).toContain(`'--url' '${ORIGIN}' '--account' 'acme-mira'`);
    expect(helper).not.toContain("cns_a_handed");
    expect(out).toContain(
      "The desk's git reads the account's git.token from its store when https://github.com asks",
    );
    // The end: the session has begun, where to watch, the first task, and that the machine's
    // part ends here; then whether the machine is kept awake.
    expect(out).toContain("@mira's session has begun: the agent is at work.");
    expect(out).toContain(`Watch it: ${ORIGIN}/agents/mira`);
    expect(out).toContain(
      `Its first task: #28 "Set up @mira" in common, ${ORIGIN}/projects/common/tasks/28`,
    );
    expect(out).toContain("That is the machine prepared: stop here.");
    expect(out).toContain('say to it: console agent wake me "<what changed>"');
    // Asked of the system, which said that the runner's helper holds it.
    expect(out).toContain("The machine is kept from sleeping while the runner runs");
    // And last what its settings, read, still leave to whoever keeps it, with the cost.
    expect(out).toContain(
      "What on this machine still leaves @mira unheard with nobody there, for whoever keeps the machine to change or to accept:\n- A logout: the runner is kept in the login of mira, and a logout, or a restart of what draws the screen, ends every login at the machine and the runner with it. macOS logs an account in by itself only when the machine starts, so the runner then waits until someone logs in as mira. The machine's own service outlives every login: in /Users/mira/desk, console agent setup --refresh --service launchd-daemon, then the line it prints, run once by an administrator of the machine. The cost: under it the agent has no window on the screen and no keychain a login unlocks.\n- A restart: FileVault is on,",
    );
    // The screen's owner did not answer here, so nothing is said of who is logged in at it.
    expect(out).not.toContain("is not logged in at this Mac's screen");
    // Last, and once: the one page of the skill for this machine's system (ADR-0292).
    expect(
      out
        .trimEnd()
        .endsWith(
          "name who logs in after a restart.\nWhat a restart and a lost login do on a Mac, and what to look at once the machine is back, for its agent and for whoever keeps the machine: references/on-a-mac.md of the skill running-an-agent.",
        ),
    ).toBe(true);
  });

  it("goes on where any request of it was one too many just then: a code and a sign-in are used once (ADR-0366)", async () => {
    const limited: Answer = {
      ...refusalOf(429, "request.limited", "Too many requests in a short time."),
      headers: { "retry-after": "30", "console-version": "0.9.0" },
    };
    const once = (answer: Answer | Answer[]): Answer[] => [limited, ...[answer].flat()];
    const { calls, cli } = consoleOf({
      "GET /api/v1/setup/ABCD-EFGH": once({ body: SETUP }),
      "POST /api/v1/connect": once({
        status: 201,
        body: { ...CONNECTION, code: "WXYZ-2345", url: PAGE },
      }),
      "POST /api/v1/connect/claim": once({
        body: { status: "signed_in", session: SESSION, secret: "cns_a_handed" },
      }),
      "GET /api/v1/me": once({ body: MIRA }),
      "GET /api/v1/agents/mira": once([{ body: AGENT }, { body: HEARD }]),
      "GET /api/v1/agents/me/settings": once({ body: NO_SETTINGS }),
    });
    const at = fakeMachine();
    const store = memoryStore();
    let now = Date.parse(WHEN) - 600_000;
    const run = await cli(LINE, {
      machine: at.machine,
      store: store.store,
      hostname: "mac-mini",
      now: () => now,
      sleep: async (ms) => {
        now += ms;
      },
    });
    expect(run.out()).toContain("Signed in as @mira");
    expect(store.kept()?.logins).toMatchObject([{ token: "cns_a_handed", self: true }]);
    expect(at.files.has("/Users/mira/desk/AGENTS.md")).toBe(true);
    // One connection, approved once: its page was never opened a second time.
    expect(at.opened).toEqual([PAGE]);
    expect(calls.filter((call) => call.key === "POST /api/v1/connect/claim")).toHaveLength(2);
    expect(run.err()).toContain("going on in 30 seconds.");
  });

  it("gives up a sign-in that is not the account's, and sets nothing up", async () => {
    // A person at the browser said that the command is them.
    const person = { ...ME, agent: null, session: { kind: "command", name: "console as mira" } };
    const { calls, cli } = consoleOf({ "GET /api/v1/me": { body: person } });
    const at = fakeMachine();
    const store = memoryStore();
    const run = await cli(LINE, {
      machine: at.machine,
      store: store.store,
      exit: EXIT.failed,
    });
    expect(run.err()).toContain("The page said that this command is alice, who is not @mira.");
    expect(run.err()).toContain("That sign-in is given up, and nothing was set up.");
    expect(calls.map((call) => call.key)).toContain("DELETE /api/v1/me/token");
    expect(store.kept()).toBeUndefined();
    expect(at.written).toEqual([]);
    expect(at.runs).toEqual([]);

    // Where the console could not take it back, it is not said to be gone.
    const stands = consoleOf({
      "GET /api/v1/me": { body: person },
      "DELETE /api/v1/me/token": refusalOf(500, "internal", "Something failed."),
    });
    const left = await stands.cli(LINE, {
      machine: fakeMachine().machine,
      store: memoryStore().store,
      exit: EXIT.failed,
    });
    expect(left.err()).toContain("That sign-in could not be given up, and stands");

    // Nobody said anything in time: nothing is kept either.
    const late = consoleOf({
      "POST /api/v1/connect/claim": refusalOf(404, "connect.not_found", "No connection."),
    });
    const causes =
      "Nobody said in time that this command is the account, someone said it is not theirs, or its code made way for others";
    await late.refuses(LINE, causes, {
      exit: EXIT.failed,
      machine: fakeMachine().machine,
      env: {},
      prints: "# Setting up @mira",
    });

    // An address that is not the console's own is not opened: it is printed, for a person to judge.
    const elsewhere = consoleOf({
      "POST /api/v1/connect": {
        status: 201,
        body: { ...CONNECTION, code: "WXYZ-2345", url: "https://elsewhere.test/connect/WXYZ-2345" },
      },
    });
    const wary = fakeMachine();
    const shown = await elsewhere.cli(LINE, { machine: wary.machine, env: {} });
    expect(wary.opened).toEqual([]);
    expect(shown.out()).toContain(
      "Open https://elsewhere.test/connect/WXYZ-2345 in this machine's browser.",
    );
  });

  it("leaves a desk that is there, and writes over no file of one that is half there", async () => {
    // Signed in already, and a desk with the agent's own files: only the service is written.
    const { calls, cli } = consoleOf();
    const at = fakeMachine({
      files: {
        "/Users/mira/desk/runner.json": '{"driver":"claude"}\n',
        "/Users/mira/desk/AGENTS.md": "# Mine\n",
      },
    });
    const run = await cli(LINE, { machine: at.machine, store: memoryStore(KEPT).store });
    expect(run.out()).toContain("This command is signed in as @mira here already.");
    expect(calls.map((call) => call.key)).not.toContain("POST /api/v1/connect");
    expect(at.opened).toEqual([]);
    expect(run.out()).toContain(
      "The desk at /Users/mira/desk is there already, and is left as it is.",
    );
    expect(at.files.get("/Users/mira/desk/AGENTS.md")).toBe("# Mine\n");
    expect(at.written.map((file) => file.path)).toEqual([UNIT]);

    // A place that holds one file of its own gets the rest, and keeps its own.
    const half = fakeMachine({ files: { "/srv/desks/mira/README.md": "# My own words\n" } });
    const filled = await consoleOf().cli([...LINE, "--desk", "/srv/desks/mira"], {
      machine: half.machine,
      store: memoryStore(KEPT).store,
    });
    expect(half.files.get("/srv/desks/mira/README.md")).toBe("# My own words\n");
    expect(filled.out()).toContain(
      "A new desk is written at /srv/desks/mira (AGENTS.md, CLAUDE.md, runner.json, .gitignore).",
    );
    expect(half.files.get(UNIT)).toContain("<string>/srv/desks/mira</string>");
  });

  it("leaves its console the default here, signed in before or not, and every other login as it was", async () => {
    // What the account runs outside a session of its runner names no console: a machine signed
    // in to another one since would send it there.
    const other = {
      url: "https://other.test",
      account: "mira",
      token: "cns_a_other",
      agent: undefined,
      since: undefined,
      self: undefined,
    };
    const before = memoryStore({ default: other.url, logins: [other, ...KEPT.logins] });
    const run = await consoleOf().cli(LINE, {
      machine: fakeMachine().machine,
      store: before.store,
    });
    expect(run.out()).toContain("This command is signed in as @mira here already.");
    expect(before.kept()?.default).toBe(ORIGIN);
    expect(before.kept()?.logins).toEqual([other, ...KEPT.logins]);
    // A login another command kept while the console answered is there still.
    const late = { ...other, url: "https://late.test" };
    const meanwhile = memoryStore({ default: other.url, logins: [other, ...KEPT.logins] });
    let reads = 0;
    await consoleOf().cli(LINE, {
      machine: fakeMachine().machine,
      store: {
        ...meanwhile.store,
        load: async () => {
          const kept = await meanwhile.store.load();
          reads += 1;
          return reads === 1 || kept === undefined
            ? kept
            : { ...kept, logins: [...kept.logins.filter(({ url }) => url !== late.url), late] };
        },
      },
    });
    expect(meanwhile.kept()).toEqual({ default: ORIGIN, logins: [other, ...KEPT.logins, late] });
    const anew = memoryStore({ default: other.url, logins: [other] });
    await consoleOf().cli(LINE, { machine: fakeMachine().machine, store: anew.store });
    expect(anew.kept()?.default).toBe(ORIGIN);
    expect(anew.kept()?.logins).toHaveLength(2);
  });

  it("ends where the console could not say who a kept sign-in is, or when a runner was heard last, and sets nothing up", async () => {
    // Taken for no answer, the first would ask for a sign-in that is there, and the second would
    // take what the runner before said for a word of the one started here.
    for (const key of ["GET /api/v1/me", "GET /api/v1/agents/mira"]) {
      const { calls, cli } = consoleOf({ [key]: refusalOf(500, "internal", "Something failed.") });
      const at = fakeMachine();
      const run = await cli(LINE, {
        machine: at.machine,
        store: memoryStore(KEPT).store,
        exit: EXIT.failed,
      });
      expect(run.err(), key).toContain("internal: Something failed.");
      expect(
        calls.map((call) => call.key),
        key,
      ).not.toContain("POST /api/v1/connect");
      expect(at.written, key).toEqual([]);
    }
  });

  it("clones the desk an account pushed before, with its own token and never on a command line", async () => {
    const pushed = {
      "GET /api/v1/agents/me/secrets": {
        body: {
          items: [{ name: "git.token", setAt: WHEN, seeded: false, expiresOn: null, host: null }],
        },
      },
      "GET /api/v1/agents/me/secrets/git.token": {
        body: {
          name: "git.token",
          setAt: WHEN,
          seeded: false,
          expiresOn: null,
          host: null,
          value: "not-a-real-token-51c2",
        },
      },
    };
    const at = fakeMachine();
    const run = await consoleOf(pushed).cli(LINE, {
      machine: at.machine,
      store: memoryStore(KEPT).store,
    });
    const [clone] = at.runs;
    expect([clone?.command, ...(clone?.args ?? [])]).toEqual([
      "git",
      "clone",
      "--quiet",
      "https://github.com/acme-mira/desk.git",
      "/Users/mira/desk",
    ]);
    // The token reaches git through the environment alone, and git asks nobody at a terminal.
    expect(clone?.env?.CONSOLE_DESK_TOKEN).toBe("not-a-real-token-51c2");
    expect(clone?.env?.GIT_TERMINAL_PROMPT).toBe("0");
    // The helper that answers with it is named for the remote's own origin, and no other host's.
    expect(clone?.env?.GIT_CONFIG_KEY_0).toBe("credential.https://github.com.helper");
    expect(clone?.env?.GIT_CONFIG_VALUE_0).toBe("");
    expect(clone?.env?.GIT_CONFIG_KEY_1).toBe("credential.https://github.com.helper");
    expect(clone?.env?.GIT_CONFIG_VALUE_1).toContain("$CONSOLE_DESK_TOKEN");
    expect(Object.keys(clone?.env ?? {})).not.toContain("credential.helper");
    expect(JSON.stringify(clone?.args)).not.toContain("not-a-real-token");
    expect(clone?.env?.GIT_CONFIG_VALUE_1).not.toContain("not-a-real-token");
    expect(run.out()).toContain(
      "The desk is cloned from https://github.com/acme-mira/desk.git into /Users/mira/desk.",
    );
    expect(run.out()).not.toContain("not-a-real-token");
    expect(at.written.map((file) => file.path)).toEqual([UNIT]);

    // A clone that fails stops the setup, and writes no desk in its place.
    const refused = fakeMachine({
      ran: (command, args) =>
        // git itself is there: it is the clone that the host refuses.
        command === "git" && args[0] === "clone"
          ? {
              code: 128,
              out: "",
              err: "remote: Repository not found.\nfatal: repository not found\n",
            }
          : undefined,
    });
    const stopped = await consoleOf(pushed).cli(LINE, {
      machine: refused.machine,
      store: memoryStore(KEPT).store,
      exit: EXIT.failed,
    });
    expect(stopped.err()).toContain(
      "The desk could not be cloned from https://github.com/acme-mira/desk.git: fatal: repository not found.",
    );
    expect(stopped.err()).toContain("--new-desk");
    expect(stopped.err()).not.toContain("not-a-real-token");
    expect(refused.written).toEqual([]);

    // Told to begin a new one, it writes the template and asks git for nothing.
    const fresh = fakeMachine();
    await consoleOf(pushed).cli([...LINE, "--new-desk"], {
      machine: fresh.machine,
      store: memoryStore(KEPT).store,
    });
    expect(fresh.runs.map((ran) => ran.command)).toEqual(["launchctl", "launchctl"]);
    expect(fresh.files.has("/Users/mira/desk/AGENTS.md")).toBe(true);

    // A place that holds something else is cloned into by nobody.
    const taken = fakeMachine({ files: { "/Users/mira/desk/notes.txt": "mine\n" } });
    await consoleOf(pushed).refuses(LINE, "holds something that is no desk", {
      exit: EXIT.failed,
      machine: taken.machine,
      store: memoryStore(KEPT).store,
      prints: "# Setting up @mira",
    });
    expect(taken.runs).toEqual([]);
  });

  it("writes no service where the platform has none or when asked not to, and says when one was not loaded", async () => {
    const elsewhere = fakeMachine({ platform: "freebsd" });
    const run = await consoleOf().cli(LINE, {
      machine: elsewhere.machine,
      store: memoryStore(KEPT).store,
    });
    expect(run.out()).toContain(
      `No service keeps a runner running on freebsd yet. Start the runner yourself and keep it running: cd /Users/mira/desk && console runner --url ${ORIGIN} --account acme-mira`,
    );
    expect(elsewhere.runs).toEqual([]);
    expect(elsewhere.files.has(UNIT)).toBe(false);
    expect(elsewhere.files.has("/Users/mira/desk/runner.json")).toBe(true);

    const asked = fakeMachine();
    const without = await consoleOf().cli([...LINE, "--no-service"], {
      machine: asked.machine,
      store: memoryStore(KEPT).store,
    });
    expect(without.out()).toContain("No service is written, as asked.");
    expect(asked.files.has(UNIT)).toBe(false);
    expect(asked.runs).toEqual([]);

    // A login a shell would read as more than a word is quoted in the line a person runs, as
    // is a desk with a space in its name: on Windows as PowerShell takes one.
    const odd = { ...MIRA, person: { ...MIRA.person, login: "mi;ra$(id)@acme.example" } };
    const quoted = fakeMachine();
    const posix = await consoleOf({ "GET /api/v1/me": { body: odd } }).cli(
      [...LINE, "--no-service", "--desk", "/Users/mira/the desk"],
      { machine: quoted.machine, store: memoryStore(KEPT).store },
    );
    expect(posix.out()).toContain(
      `cd '/Users/mira/the desk' && console runner --url ${ORIGIN} --account 'mi;ra$(id)@acme.example'\n`,
    );
    const windows = await consoleOf({
      "GET /api/v1/me": {
        body: { ...odd, person: { ...odd.person, login: "o'mira@acme.example" } },
      },
    }).cli([...LINE, "--no-service"], {
      machine: fakeMachine({ platform: "win32" }).machine,
      store: memoryStore(KEPT).store,
    });
    expect(windows.out()).toContain("--account 'o''mira@acme.example'\n");
    // The line's two commands are joined as the PowerShell every Windows has joins them: `&&`
    // is no line there before PowerShell 7.
    expect(windows.out()).toMatch(/: cd \S+; console runner --url /);
    expect(windows.out()).not.toContain("&& console runner");

    // The unit is written and the system would not load it: its own words, and what to look at.
    const unloaded = fakeMachine({
      ran: (_, args) =>
        args[0] === "bootstrap"
          ? { code: 5, out: "", err: "Bootstrap failed: 5: Input/output error\n" }
          : args[0] === "bootout"
            ? { code: 3, out: "", err: "Boot-out failed: 3: No such process\n" }
            : undefined,
    });
    const failed = await consoleOf().cli(LINE, {
      machine: unloaded.machine,
      store: memoryStore(KEPT).store,
      exit: EXIT.failed,
    });
    expect(failed.err()).toContain("was not loaded: launchctl bootstrap gui/502");
    expect(failed.err()).toContain("Bootstrap failed: 5: Input/output error.");
    expect(failed.err()).toContain("log in at the machine as that account");
    expect(unloaded.files.has(UNIT)).toBe(true);
    // Whose the screen is did not answer: no other service is said for the account.
    expect(failed.err()).not.toContain("--service launchd-daemon");

    // Where the screen is another's, the account has no login to load a launch agent into: the
    // service that needs none is said with its whole line (ADR-0292), and nothing of it written.
    const screenless = fakeMachine({
      ran: (command, args) =>
        command === "stat"
          ? { code: 0, out: "root\n", err: "" }
          : args[0] === "bootstrap"
            ? {
                code: 125,
                out: "",
                err: "Bootstrap failed: 125: Domain does not support specified action\n",
              }
            : args[0] === "bootout"
              ? { code: 3, out: "", err: "Boot-out failed: 3: No such process\n" }
              : undefined,
    });
    await consoleOf().refuses(
      LINE,
      "log in at the machine as that account, and have the machine log it in when it starts. mira is not logged in at this machine's screen, and the launchd-daemon service needs no login: in /Users/mira/desk, console agent setup --refresh --service launchd-daemon, then the line it prints, run once by an administrator of the machine. Or start the runner yourself",
      {
        exit: EXIT.failed,
        machine: screenless.machine,
        store: memoryStore(KEPT).store,
        prints: "# Setting up @mira",
      },
    );
    expect([...screenless.files.keys()].some((path) => path.includes("LaunchDaemons"))).toBe(false);

    // A runner that says nothing in the while the command looks is said so, with where its lines are.
    const quiet = await consoleOf({ "GET /api/v1/agents/mira": { body: AGENT } }).cli(LINE, {
      machine: fakeMachine().machine,
      store: memoryStore(KEPT).store,
    });
    expect(quiet.out()).toContain(
      "The runner is not heard from yet. Its own lines are in /Users/mira/Library/Logs/ai.skillcdn.console.runner.log",
    );
  });

  it("writes the service of the platform the machine is: a unit of the account's own systemd on Linux", async () => {
    const at = fakeMachine({ platform: "linux" });
    const run = await consoleOf().cli(LINE, {
      machine: at.machine,
      store: memoryStore(KEPT).store,
    });
    const unit = "/Users/mira/.config/systemd/user/skillcdn-console-runner.service";
    expect(at.files.get(unit)).toContain(
      `ExecStart="/usr/local/bin/node" "/opt/console/dist/cli/main.js" "runner" "--url" "${ORIGIN}" "--account" "acme-mira"`,
    );
    expect(at.files.get(unit)).toContain("WorkingDirectory=/Users/mira/desk");
    expect(at.files.has(UNIT)).toBe(false);
    // Lingering is asked for the account itself first, and its own systemd reached through the
    // folder the system keeps for it, which a shell entered from another account is not told of.
    const own = { XDG_RUNTIME_DIR: "/run/user/502" };
    expect(at.runs.map((ran) => [ran.command, ...ran.args, ran.env])).toEqual([
      ["loginctl", "enable-linger", "502", undefined],
      ["systemctl", "--user", "daemon-reload", own],
      ["systemctl", "--user", "enable", "skillcdn-console-runner.service", own],
      ["systemctl", "--user", "restart", "skillcdn-console-runner.service", own],
    ]);
    expect(run.out()).toContain(`The systemd-user service is written (${unit}) and loaded`);
    expect(run.out()).toContain("journalctl --user -u skillcdn-console-runner.service");
    expect(run.out()).not.toContain("Lingering was not turned on");

    // A system that keeps lingering for an administrator: the service is loaded all the same,
    // and the words say what is left to do and who does it.
    const kept = fakeMachine({
      platform: "linux",
      ran: (command) =>
        command === "loginctl"
          ? { code: 1, out: "", err: "Could not enable linger: Access denied\n" }
          : undefined,
    });
    const told = await consoleOf().cli(LINE, {
      machine: kept.machine,
      store: memoryStore(KEPT).store,
    });
    expect(told.out()).toContain(`The systemd-user service is written (${unit}) and loaded`);
    expect(told.out()).toContain(
      "Lingering was not turned on for this OS account, so the runner runs while the account has a session and no longer, and does not start with the machine: have an administrator run loginctl enable-linger 502.",
    );

    // The account's systemd is started by the lingering just asked for, and is there a moment
    // after the system answered: the first command to it is tried until it is.
    let reloads = 0;
    const starting = fakeMachine({
      platform: "linux",
      ran: (command, args) => {
        if (command === "systemctl" && args.includes("daemon-reload")) {
          reloads += 1;
          return reloads < 3
            ? { code: 1, out: "", err: "Failed to connect to bus: No such file or directory\n" }
            : undefined;
        }
        return undefined;
      },
    });
    await consoleOf().cli(LINE, { machine: starting.machine, store: memoryStore(KEPT).store });
    expect(starting.runs.map((ran) => ran.args.at(-1))).toEqual([
      "502",
      "daemon-reload",
      "daemon-reload",
      "daemon-reload",
      "skillcdn-console-runner.service",
      "skillcdn-console-runner.service",
    ]);

    // An account with no session and no lingering, so no systemd of its own: the unit stays
    // written, and the words say what to do.
    const sessionless = fakeMachine({
      platform: "linux",
      // The machine has what a setup looks for: it is the account's own systemd that is not there.
      ran: (command) =>
        command === "loginctl" || command === "systemctl"
          ? { code: 1, out: "", err: "Failed to connect to bus: No medium found\n" }
          : undefined,
    });
    const failed = await consoleOf().cli(LINE, {
      machine: sessionless.machine,
      store: memoryStore(KEPT).store,
      exit: EXIT.failed,
    });
    expect(failed.err()).toContain("Failed to connect to bus: No medium found.");
    expect(failed.err()).toContain("loginctl enable-linger");
    expect(sessionless.files.has(unit)).toBe(true);
    // Lingering once, then the first command to the account's systemd as often as it is tried.
    expect(sessionless.runs).toHaveLength(11);
  });

  it("writes the service of the platform the machine is: a task of the account's own on Windows", async () => {
    const back = String.fromCodePoint(0x5c);
    const folder = ["/Users/mira", "AppData", "Local", "skillcdn-console"].join(back);
    const definition = `${folder}${back}runner-task.xml`;
    const name = "SkillCDN Console Runner (mira)";
    const at = fakeMachine({ platform: "win32" });
    const run = await consoleOf().cli(LINE, {
      machine: at.machine,
      store: memoryStore(KEPT).store,
    });
    // The task is the account's, named by it: started when it logs on, with the runner's own words.
    expect(at.files.get(definition)).toContain("<UserId>mira</UserId>");
    expect(at.files.get(definition)).toContain(
      `$words = @('/opt/console/dist/cli/main.js', 'runner', '--url', '${ORIGIN}', '--account', 'acme-mira')`,
    );
    expect(at.files.get(definition)).toContain("Set-Location -LiteralPath '/Users/mira/desk'");
    expect(at.files.has(UNIT)).toBe(false);
    // Registered in place of the one that was there, the one that runs ended, and started now.
    expect(at.runs.map((ran) => [ran.command, ...ran.args])).toEqual([
      ["schtasks", "/Create", "/TN", name, "/XML", definition, "/F"],
      ["schtasks", "/End", "/TN", name],
      ["schtasks", "/Run", "/TN", name],
    ]);
    expect(run.out()).toContain(
      `The task-scheduler service is written (${definition}) and loaded: the runner starts with the OS account mira, and is started again when it ends. Its own lines are in ${folder}${back}runner.log.`,
    );

    // A machine that lets no account register a task: the definition stays written, and the
    // words say what the system said and what to look at.
    const closed = fakeMachine({
      platform: "win32",
      ran: (_, args) =>
        args[0] === "/Create" ? { code: 1, out: "", err: "ERROR: Access is denied.\n" } : undefined,
    });
    const refused = await consoleOf().cli(LINE, {
      machine: closed.machine,
      store: memoryStore(KEPT).store,
      exit: EXIT.failed,
    });
    expect(refused.err()).toContain("was not loaded: schtasks /Create /TN");
    expect(refused.err()).toContain(
      "said: ERROR: Access is denied.. A scheduled task is registered",
    );
    expect(closed.files.has(definition)).toBe(true);
    expect(closed.runs).toHaveLength(1);

    // A refresh that wrote the definition again registers it, which ends nothing: the runner
    // this command may be running under goes on, and the next start is with what was written.
    const env = { CONSOLE_URL: ORIGIN, CONSOLE_TOKEN: "cns_a_kept" };
    const moved = fakeMachine({
      platform: "win32",
      cwd: "/Users/mira/desk",
      files: { ...Object.fromEntries(at.files), [definition]: "<Task/>" },
    });
    const rewritten = await consoleOf().cli("agent setup --refresh", {
      env,
      machine: moved.machine,
    });
    expect(rewritten.out()).toContain(
      `The task-scheduler service is written again (${definition}). It is read when the task is next started: when the OS account next logs on, or once the task is ended and run again.\n`,
    );
    expect(moved.files.get(definition)).toBe(at.files.get(definition));
    expect(moved.runs.map((ran) => [ran.command, ...ran.args])).toEqual([
      ["schtasks", "/Create", "/TN", name, "/XML", definition, "/F"],
    ]);
  });

  it("has the system read a unit a refresh wrote again, where that ends nothing: on Linux", async () => {
    const env = { CONSOLE_URL: ORIGIN, CONSOLE_TOKEN: "cns_a_kept" };
    const unit = "/Users/mira/.config/systemd/user/skillcdn-console-runner.service";
    const first = fakeMachine({ platform: "linux" });
    await consoleOf().cli(LINE, { machine: first.machine, store: memoryStore(KEPT).store });
    // As setup wrote it: nothing is written and nothing is run.
    const same = fakeMachine({
      platform: "linux",
      cwd: "/Users/mira/desk",
      files: Object.fromEntries(first.files),
    });
    const again = await consoleOf().cli("agent setup --refresh", {
      env,
      machine: same.machine,
    });
    expect(again.out()).toContain(`The systemd-user service is as it was (${unit}).`);
    expect(same.runs).toEqual([]);

    // A unit that says something else is written again, and the account's systemd told to read
    // it: the runner this command may be running under goes on, and starts with it next time.
    const moved = fakeMachine({
      platform: "linux",
      cwd: "/Users/mira/desk",
      files: { ...Object.fromEntries(first.files), [unit]: "[Unit]\nDescription=An older one\n" },
    });
    const rewritten = await consoleOf().cli("agent setup --refresh", {
      env,
      machine: moved.machine,
    });
    expect(rewritten.out()).toContain(
      `The systemd-user service is written again (${unit}). It is read when the service is next started.\n`,
    );
    expect(moved.files.get(unit)).toBe(first.files.get(unit));
    expect(moved.runs.map((ran) => [ran.command, ...ran.args, ran.env])).toEqual([
      ["systemctl", "--user", "daemon-reload", { XDG_RUNTIME_DIR: "/run/user/502" }],
    ]);

    // Where the system could not be told, the words say what is left to run.
    const deaf = fakeMachine({
      platform: "linux",
      cwd: "/Users/mira/desk",
      files: { ...Object.fromEntries(first.files), [unit]: "[Unit]\nDescription=An older one\n" },
      ran: () => ({ code: 1, out: "", err: "Failed to connect to bus: No medium found\n" }),
    });
    const untold = await consoleOf().cli("agent setup --refresh", {
      env,
      machine: deaf.machine,
    });
    expect(untold.out()).toContain(
      "It is read when the service is next started. Run this first, which did not succeed here: systemctl --user daemon-reload.",
    );
  });

  it("derives a machine again with --refresh, for the account's own command, and unloads nothing", async () => {
    const env = { CONSOLE_URL: ORIGIN, CONSOLE_TOKEN: "cns_a_kept" };
    // In the desk, with the unit as setup wrote it: nothing changes, and the services are said.
    const first = fakeMachine();
    await consoleOf().cli(LINE, { machine: first.machine, store: memoryStore(KEPT).store });
    const same = fakeMachine({ cwd: "/Users/mira/desk", files: Object.fromEntries(first.files) });
    const { calls, cli } = consoleOf();
    const again = await cli("agent setup --refresh", { env, machine: same.machine });
    expect(again.out()).toContain("The desk at /Users/mira/desk is there already");
    expect(again.out()).toContain(`The launchd service is as it was (${UNIT}).`);
    expect(again.out()).toContain(
      "The services Acme names now, with what @mira is called at each:\n  git: GitHub, as acme-mira\n",
    );
    expect(same.written).toEqual([]);
    expect(same.runs).toEqual([]);
    expect(calls.map((call) => call.key)).not.toContain("GET /api/v1/setup/ABCD-EFGH");

    // A unit that says something else is written again, and read when the service is next
    // loaded: the runner this command may be running under is never unloaded.
    const moved = fakeMachine({
      cwd: "/Users/mira/desk",
      files: { ...Object.fromEntries(first.files), [UNIT]: "<plist>an older one</plist>\n" },
    });
    const rewritten = await consoleOf().cli("agent setup --refresh", {
      env,
      machine: moved.machine,
    });
    expect(rewritten.out()).toContain(
      `The launchd service is written again (${UNIT}). It is read when the OS account next logs in, or the machine starts again.`,
    );
    expect(moved.files.get(UNIT)).toBe(first.files.get(UNIT));
    expect(moved.runs).toEqual([]);

    // Nobody but the account's own command refreshes a machine.
    await consoleOf({ "GET /api/v1/me": { body: ME } }).refuses(
      "agent setup --refresh",
      "A machine is refreshed by the agent account's own command",
      { exit: EXIT.failed, env, machine: fakeMachine().machine },
    );
  });

  it("goes on from the PATH the service has, whichever service that is: a refresh in a session loses no folder, takes in none of the session's and says the second time that nothing changed (ADR-0335)", async () => {
    const env = { CONSOLE_URL: ORIGIN, CONSOLE_TOKEN: "cns_a_kept" };
    const files = { "/Users/mira/desk/runner.json": "{}\n" };
    const LOGIN = "/Users/mira/.local/bin:/usr/local/bin:/usr/bin:/bin";
    const guard = (session: string) => `/Users/mira/.claude/rm-guard/${session}`;
    // What the product puts ahead for a session, and a folder of the login's that the session
    // does not have.
    const session = (id: string) =>
      `${guard(id)}:/tmp/${id}/bin:/Users/mira/.local/bin:/usr/bin:/bin`;
    const passing = ["/tmp"];
    for (const [platform, service] of [
      ["darwin", "launchd"],
      ["darwin", "launchd-daemon"],
      ["linux", "systemd-user"],
      ["win32", "task-scheduler"],
    ] as const) {
      const spelled = (path: string) => (platform === "win32" ? path.replaceAll(":", ";") : path);
      const refresh = async (searchPath: string, before: Readonly<Record<string, string>>) => {
        const at = fakeMachine({
          platform,
          cwd: "/Users/mira/desk",
          files: before,
          searchPath: spelled(searchPath),
          passing,
        });
        const run = await consoleOf().cli(`agent setup --refresh --service ${service}`, {
          env,
          machine: at.machine,
        });
        const [unit = ""] = at.written.map((file) => at.files.get(file.path));
        return { out: run.out(), unit, files: Object.fromEntries(at.files), written: at.written };
      };
      const first = await refresh(LOGIN, files);
      expect(first.unit, service).toContain(spelled(LOGIN));
      expect(first.out, service).not.toContain("Left out of the PATH");
      // In a session, twice, and in the next one, whose folders are called otherwise: the file
      // is not written, since nothing that lasts is new.
      for (const id of ["one", "one", "two"]) {
        const again = await refresh(session(id), first.files);
        expect(again.written, `${service} ${id}`).toEqual([]);
        expect(again.out, `${service} ${id}`).toContain(
          service === "launchd-daemon" ? "is not that yet" : "service is as it was",
        );
        // What was left out is said all the same: whoever ran it reads why a folder is not there.
        expect(again.out, `${service} ${id}`).toContain(
          `Left out of the PATH the runner is started with, as folders that do not last: ${guard(id)}, /tmp/${id}/bin.\n`,
        );
      }
      // A file a session was written into before is put right, with what is left out said once.
      const [path = "", text = ""] =
        Object.entries(first.files).find(([, one]) => one === first.unit) ?? [];
      const mixed = {
        ...first.files,
        [path]: text.replace(spelled(LOGIN), spelled(`${guard("old")}:${LOGIN}`)),
      };
      const mended = await refresh(session("three"), mixed);
      expect(mended.unit, service).toBe(first.unit);
      expect(mended.out, service).toContain(
        `Left out of the PATH the runner is started with, as folders that do not last: ${guard("old")}, ${guard("three")}, /tmp/three/bin.\n`,
      );
      // A folder put into the PATH on purpose afterwards gets in, where it stands there, once it
      // is there.
      const now = `/opt/tools:${LOGIN}`;
      const early = await refresh(now, first.files);
      expect(early.written, service).toEqual([]);
      expect(early.out, service).toContain(
        "Not added to the PATH the runner is started with, as folders that are not there: /opt/tools.\n",
      );
      const more = await refresh(now, { ...first.files, "/opt/tools/hammer": "" });
      expect(more.unit, service).toContain(spelled(now));
      expect(more.out, service).not.toContain("Not added to the PATH");
    }
  });

  it("takes the PATH along to another service of the platform, whose own file has none yet", async () => {
    const env = { CONSOLE_URL: ORIGIN, CONSOLE_TOKEN: "cns_a_kept" };
    const whole = "/Users/mira/.local/bin:/opt/tools:/usr/bin:/bin";
    const refresh = async (
      service: string,
      searchPath: string,
      files: Readonly<Record<string, string>>,
    ) => {
      const at = fakeMachine({ cwd: "/Users/mira/desk", files, searchPath });
      await consoleOf().cli(`agent setup --refresh --service ${service}`, {
        env,
        machine: at.machine,
      });
      expect(at.written, service).toHaveLength(1);
      return { unit: at.files.get(at.written[0]?.path ?? ""), files: Object.fromEntries(at.files) };
    };
    const before = await refresh("launchd", whole, { "/Users/mira/desk/runner.json": "{}\n" });
    const moved = await refresh("launchd-daemon", "/usr/bin:/bin", before.files);
    expect(moved.unit).toContain("<key>UserName</key>");
    expect(moved.unit).toContain(`<string>${whole}</string>`);
  });

  it("goes on with the PATH a service has where a new folder would make its line too long, and says so", async () => {
    const env = { CONSOLE_URL: ORIGIN, CONSOLE_TOKEN: "cns_a_kept" };
    const files = { "/Users/mira/desk/runner.json": "{}\n" };
    const folders = (name: string, count: number) =>
      Array.from({ length: count }, (_, at) => `C:\\${name}\\${at}${"x".repeat(200)}`).join(";");
    const refresh = (searchPath: string, before: Readonly<Record<string, string>>) => {
      const at = fakeMachine({
        platform: "win32",
        cwd: "/Users/mira/desk",
        files: before,
        searchPath,
      });
      const run = consoleOf().cli("agent setup --refresh", { env, machine: at.machine });
      return { at, run };
    };
    const kept = folders("kept", 120);
    const first = refresh(kept, files);
    expect((await first.run).out()).toContain("service is written again");
    const written = Object.fromEntries(first.at.files);
    const thereOf = (path: string) =>
      Object.fromEntries(path.split(";").map((folder) => [`${folder}/x`, ""]));
    const before = { ...written, ...thereOf(kept) };
    // Within the bound both come in, and past it neither does.
    const one = "C:\\one";
    const little = refresh(`${one};${kept}`, { ...before, [`${one}/x`]: "" });
    expect((await little.run).out()).not.toContain("Not added");
    expect(little.at.written).toHaveLength(1);
    const more = folders("more", 40);
    const guard = "/Users/mira/.claude/rm-guard/one";
    const again = refresh(`${guard};${more};${kept}`, { ...before, ...thereOf(more) });
    const said = (await again.run).out();
    expect(again.at.written).toEqual([]);
    expect(said).toContain(
      `Not added to the PATH the runner is started with, since what starts the runner is longer than a task's command line carries: ${more.replaceAll(";", ", ")}.\n`,
    );
    expect(said).toContain("service is as it was");
    // What does not last is left out of the file there too.
    const [unit = "", text = ""] =
      Object.entries(written).find(([path]) => path.endsWith(".xml")) ?? [];
    expect(text).toContain("'C:\\kept");
    const mixed = refresh(`${more};${kept}`, {
      ...before,
      ...thereOf(more),
      [unit]: text.replace("'C:\\kept", `'${guard};C:\\kept`),
    });
    expect((await mixed.run).out()).toContain("Not added to the PATH");
    expect(mixed.at.files.get(unit)).toBe(text);
    // Where folders the service has are not there any more, they make room first, those behind
    // before the others and no more than it takes.
    const old = kept.split(";");
    const room = refresh(`${more};${kept}`, {
      ...written,
      ...thereOf(old.slice(0, 60).join(";")),
      ...thereOf(more),
    });
    const told = (await room.run).out();
    const out = old.filter((folder) => !(room.at.files.get(unit) ?? "").includes(folder));
    expect(out.length).toBeGreaterThan(0);
    expect(out).toEqual(old.slice(-out.length));
    expect(told).toContain(
      `Taken out of the PATH the runner is started with, as folders that are not there, since what starts the runner is longer than a task's command line carries: ${out.reverse().join(", ")}.\n`,
    );
    expect(told).not.toContain("Not added to the PATH");
    for (const folder of more.split(";")) {
      expect(room.at.files.get(unit)).toContain(folder);
    }
    // A first setup has none to go on with: it is told what does not fit.
    await expect(refresh(folders("kept", 200), files).run).rejects.toThrow(
      "longer than a task's command line carries",
    );
  });

  it("puts a service that names the folder of a version right by a link that stays, and says what it did not take over of its PATH", async () => {
    const env = { CONSOLE_URL: ORIGIN, CONSOLE_TOKEN: "cns_a_kept" };
    const version = "/Users/mira/.local/node-v24.1.0/bin";
    const link = "/Users/mira/.local/node/bin";
    const other = "/Users/mira/shell/bin";
    const refresh = async (folder: string, files: Readonly<Record<string, string>>) => {
      const at = fakeMachine({
        platform: "linux",
        cwd: "/Users/mira/desk",
        files: { ...files, [`${link}/node`]: "", [`${other}/node`]: "" },
        searchPath: `node_modules/.bin:${folder}:/usr/bin:/bin`,
        self: [`${folder}/node`, "/opt/console/dist/cli/main.js"],
        links: { [link]: version, [other]: version },
      });
      const run = await consoleOf().cli("agent setup --refresh", { env, machine: at.machine });
      const kept = Object.fromEntries(at.files);
      const unit = Object.keys(kept).find((path) => path.endsWith(".service")) ?? "";
      return { out: run.out(), written: at.written, files: kept, unit };
    };
    const before = await refresh(version, { "/Users/mira/desk/runner.json": "{}\n" });
    const right = await refresh(link, before.files);
    expect(right.files[right.unit]).toContain(`PATH=${link}:${version}:/usr/bin:/bin"`);
    expect(right.files[right.unit]).toContain(`"${link}/node"`);
    expect(right.out).toContain(
      "Left out of the PATH the runner is started with, as folders without their whole path: node_modules/.bin.\n",
    );
    expect((await refresh(link, right.files)).written).toEqual([]);
    const shell = await refresh(other, right.files);
    expect(shell.written).toEqual([]);
    expect(shell.out).toContain(
      `Not added to the PATH the runner is started with, as folders it has by another name: ${other} (there as ${link}).\n`,
    );
    // A PATH somebody wrote in a way the command does not read is not lost without a word.
    const unread = await refresh(link, {
      ...right.files,
      [right.unit]: "[Service]\nEnvironment=PATH=%t/bin:/usr/bin\n",
    });
    expect(unread.files[right.unit]).toContain(`PATH=${link}:/usr/bin:/bin"`);
    expect(unread.out).toContain(
      `The PATH in ${right.unit} is written in a way this command does not read, so none of its folders was kept.\n`,
    );
    expect(right.out).not.toContain("does not read");
  });

  // Where npm and what manages a runtime's versions put the two: the runtime in the folder of its
  // version, the command beside it as a link to a file of its package, and both reached through a
  // link that was made for one shell, among the system's temporary files on Linux and in the home
  // on a Mac.
  it.each([
    ["linux", "/run/user/502/shells", ["/run/user/502", "/tmp"], undefined],
    ["darwin", "/Users/mira/.local/state/shells", ["/tmp"], "one"],
  ])(
    "names the command's own file as it does the runtime, so that the service outlives the shell it was written in, and the next one's refresh writes nothing: %s",
    async (platform, shells, passing, kept) => {
      const env = { CONSOLE_URL: ORIGIN, CONSOLE_TOKEN: "cns_a_kept" };
      const version = "/Users/mira/.local/share/versions/v24.1.0/installation";
      const links = {
        [`${shells}/one`]: version,
        [`${shells}/two`]: version,
        [`${version}/bin/console`]: `${version}/lib/node_modules/@skillcdn/console/dist/cli/main.js`,
      };
      const refresh = async (shell: string, files: Readonly<Record<string, string>>) => {
        const at = fakeMachine({
          platform,
          cwd: "/Users/mira/desk",
          files,
          searchPath: `${shells}/${shell}/bin:/usr/bin:/bin`,
          passing,
          links,
        });
        // As the command finds itself started: the runtime by its file, itself by the link.
        const machine: SetupMachine = {
          ...at.machine,
          self: startedBy(`${version}/bin/node`, `${shells}/${shell}/bin/console`, {
            searchPath: at.machine.searchPath,
            paths: posix,
            real: at.machine.real,
            passing,
          }),
        };
        await consoleOf().cli("agent setup --refresh", { env, machine });
        return { written: at.written, files: Object.fromEntries(at.files) };
      };
      const first = await refresh("one", { "/Users/mira/desk/runner.json": "{}\n" });
      expect(first.written).toHaveLength(1);
      const file = first.files[first.written[0]?.path ?? ""] ?? "";
      const folder = kept === undefined ? version : `${shells}/${kept}`;
      expect(file).toContain(`${folder}/bin/node`);
      expect(file).toContain(`${folder}/bin/console`);
      expect((await refresh("two", first.files)).written).toEqual([]);
      expect((await refresh("one", first.files)).written).toEqual([]);
    },
  );

  it("names the runtime as the PATH a service has does, whatever link this shell was given", async () => {
    const env = { CONSOLE_URL: ORIGIN, CONSOLE_TOKEN: "cns_a_kept" };
    const link = (id: string) => `/Users/mira/.local/state/shells/${id}/bin`;
    const version = "/Users/mira/.local/share/versions/v24.1.0/bin";
    const refresh = async (id: string, files: Readonly<Record<string, string>>) => {
      const at = fakeMachine({
        cwd: "/Users/mira/desk",
        files,
        searchPath: `${link(id)}:/usr/bin:/bin`,
        self: [`${link(id)}/node`, "/opt/console/dist/cli/main.js"],
        links: { [link("one")]: version, [link("two")]: version },
      });
      await consoleOf().cli("agent setup --refresh", { env, machine: at.machine });
      return { written: at.written, files: Object.fromEntries(at.files) };
    };
    const first = await refresh("one", { "/Users/mira/desk/runner.json": "{}\n" });
    expect(first.written).toHaveLength(1);
    expect((await refresh("two", first.files)).written).toEqual([]);
  });

  describe("the line of a desk's git that a setup wrote, in a desk that is there", () => {
    const env = { CONSOLE_URL: ORIGIN, CONSOLE_TOKEN: "cns_a_kept" };
    const KEY = "credential.https://github.com.helper";
    /** The helper as a setup writes it, for a command started so. */
    const helperOf = (runtime: string, file = "/opt/console/dist/cli/main.js"): string =>
      `!f() { test "$1" = get && printf 'username=x-access-token\\npassword=%s\\n' "$('${runtime}' '${file}' 'secret' 'git.token' '--url' '${ORIGIN}' '--account' 'acme-mira')"; }; f`;
    /** What a setup wrote while the runtime was started from the folder of its version. */
    const BEFORE = helperOf("/Users/mira/.local/node-v24.1.0/bin/node");
    /** What it writes now: the machine of these tests starts the command so. */
    const NOW = helperOf("/usr/local/bin/node");
    /** A desk that is there and is a repository, whose git answers the key with these values. */
    const deskWith = (
      values: readonly string[] | undefined,
      over: { readonly platform?: string; readonly fails?: string } = {},
    ) =>
      fakeMachine({
        ...(over.platform === undefined ? {} : { platform: over.platform }),
        cwd: "/Users/mira/desk",
        files: {
          "/Users/mira/desk/runner.json": '{"driver":"claude"}\n',
          "/Users/mira/desk/AGENTS.md": "# Mine\n",
          ...(values === undefined ? {} : { "/Users/mira/desk/.git/config": "" }),
        },
        ran: (command, args) =>
          command !== "git"
            ? undefined
            : args.includes("--get-all")
              ? values === undefined || values.length === 0
                ? { code: 1, out: "", err: "" }
                : { code: 0, out: values.map((value) => `${value}\0`).join(""), err: "" }
              : over.fails !== undefined && args.includes(over.fails)
                ? { code: 255, out: "", err: "error: could not lock config file\n" }
                : undefined,
      });
    const refresh = async (at: ReturnType<typeof fakeMachine>) => {
      const run = await consoleOf().cli("agent setup --refresh --no-service", {
        env,
        machine: at.machine,
      });
      return run.out();
    };
    const SAID = `The desk's git reads the account's git.token through this command as it is started now (/usr/local/bin/node /opt/console/dist/cli/main.js): the line a setup wrote before is written again.\n`;

    it("is written again by --refresh where the command is started otherwise by now, where it stood", async () => {
      // A runtime updated since, and the folder of its version about to go: the line that read
      // the token through it is the setup's own, and a refresh puts it right with the service.
      const at = deskWith(["", BEFORE]);
      const out = await refresh(at);
      expect(at.deskGit).toEqual([
        ["config", "--local", "--null", "--get-all", KEY],
        ["config", "--local", "--replace-all", KEY, ""],
        ["config", "--local", "--add", KEY, NOW],
      ]);
      expect(out).toContain("The desk at /Users/mira/desk is there already, and is left as it is.");
      expect(out).toContain(SAID);
      // Nothing of the desk's files is written, and no repository is begun.
      expect(at.written).toEqual([]);
      expect(at.runs).toEqual([]);

      // A setup run again from an invitation's line finds the same desk, and does the same.
      const again = deskWith(["", BEFORE]);
      const setup = await consoleOf().cli([...LINE, "--no-service"], {
        machine: again.machine,
        store: memoryStore(KEPT).store,
      });
      expect(again.deskGit.at(-1)).toEqual(["config", "--local", "--add", KEY, NOW]);
      expect(setup.out()).toContain(SAID);

      // On Windows the line names the runtime with its slashes forward, as git's shell takes it.
      const windows = deskWith(
        ["", helperOf("C:/Users/mira/AppData/Roaming/versions/v24.1.0/node.exe")],
        { platform: "win32" },
      );
      expect(await refresh(windows)).toContain(SAID);
      expect(windows.deskGit.at(-1)).toEqual(["config", "--local", "--add", KEY, NOW]);
    });

    it("is left where it says what a setup would write now, and nothing is said", async () => {
      const at = deskWith(["", NOW]);
      const out = await refresh(at);
      expect(at.deskGit).toEqual([["config", "--local", "--null", "--get-all", KEY]]);
      expect(out).not.toContain("The desk's git");
    });

    it("leaves a git login the account made otherwise: no line of a setup's, no line added", async () => {
      for (const values of [
        // No helper for the host in the desk at all: the machine's own, or another address.
        [],
        // The machine's keychain, named by the account.
        ["osxkeychain"],
        // A helper of the account's own writing that reads the same secret, otherwise.
        ["", '!f() { echo "password=$(console secret git.token)"; }; f'],
        // The setup's line with a word more is no line of the setup's.
        ["", BEFORE.replace("'--account' 'acme-mira'", "'--account' 'acme-mira' '--json'")],
        ["", BEFORE.replace("'secret' 'git.token'", "'secret' 'another.token'")],
        ["", `${BEFORE} `],
        ["", BEFORE.replace("x-access-token", "mira")],
      ]) {
        const at = deskWith(values);
        const out = await refresh(at);
        expect(at.deskGit, values.join(" | ")).toEqual([
          ["config", "--local", "--null", "--get-all", KEY],
        ]);
        expect(out).not.toContain("The desk's git");
      }
      // A desk that is no repository is not made one, and its git is asked nothing.
      const bare = deskWith(undefined);
      await refresh(bare);
      expect(bare.deskGit).toEqual([]);
    });

    it("keeps the lines around it as they are and in their order, and writes its own once", async () => {
      // A helper of the account's own that spans lines, the setup's line twice, by two runtimes
      // that were, and the machine's helper after them.
      const own = '!f() {\n  test "$1" = get && cat "$HOME/.own-login";\n}; f';
      const at = deskWith(["", own, BEFORE, helperOf("/opt/older/bin/node"), "osxkeychain"]);
      const out = await refresh(at);
      expect(at.deskGit).toEqual([
        ["config", "--local", "--null", "--get-all", KEY],
        ["config", "--local", "--replace-all", KEY, ""],
        ["config", "--local", "--add", KEY, own],
        ["config", "--local", "--add", KEY, NOW],
        ["config", "--local", "--add", KEY, "osxkeychain"],
      ]);
      expect(out).toContain(SAID);
    });

    it("says so where git did not take the line, and goes on", async () => {
      const at = deskWith(["", BEFORE], { fails: "--add" });
      const out = await refresh(at);
      expect(out).toContain(
        "The desk's git was not set to read the account's token from its store (error: could not lock config file); the agent hands it to git itself.\n",
      );
      expect(out).toContain("The services Acme names now");
    });
  });

  describe("a service that is named, for a Mac nobody is logged in at (ADR-0189)", () => {
    const COPY = "/Users/mira/.config/skillcdn-console/ai.skillcdn.console.runner.mira.plist";
    const DAEMON = "/Library/LaunchDaemons/ai.skillcdn.console.runner.mira.plist";
    const PLAN = launchdDaemon.plan({
      desk: "/Users/mira/desk",
      home: "/Users/mira",
      uid: 502,
      user: "mira",
      program: [
        ...["/usr/local/bin/node", "/opt/console/dist/cli/main.js", "runner"],
        ...["--url", ORIGIN, "--account", "acme-mira"],
      ],
      path: "/usr/local/bin:/usr/bin:/bin",
    });
    const ASKS = "problem" in PLAN ? undefined : PLAN.administrator;
    /** What a setup says to an administrator: the service's own line, whole, which its own tests hold (ADR-0305). */
    const THEIRS = `An administrator of this machine runs this line once, in a shell of their own and never from a session of @mira's own, which it would end; its last words say whether the runner runs:\n${ASKS?.line}\n`;
    /** What it adds where the machine reads a unit that says something else. */
    const MEANWHILE =
      "Until that line is run, the runner goes on with the unit that is there and with what it names: where that is the folder of an older Node.js, keep the folder until then.\n";
    const WITHOUT =
      "Started so, the runner is in no login of mira: it has no screen, so nobody sees a window its browser opens, and no keychain a login unlocks, so a sign-in kept there is not found.";
    const env = { CONSOLE_URL: ORIGIN, CONSOLE_TOKEN: "cns_a_kept" };

    it("writes the unit in the account's home, runs nothing of an administrator's, says the one line and hands over", async () => {
      // Nobody ran the line yet: the runner is not heard from. The console keeps what the
      // setup says of the account's settings, and answers it when it is asked again.
      const signedIn = {
        driver: "claude",
        secrets: { env: { CLAUDE_CODE_OAUTH_TOKEN: "claude.token" } },
      };
      const { cli, calls } = consoleOf({
        "GET /api/v1/agents/mira": { body: AGENT },
        "GET /api/v1/agents/me/settings": [
          { body: NO_SETTINGS },
          { body: { ...NO_SETTINGS, settings: signedIn, revision: 1 } },
        ],
      });
      const at = fakeMachine();
      const run = await cli([...LINE, "--service", "launchd-daemon"], {
        machine: at.machine,
        store: memoryStore().store,
        hostname: "mac-mini",
      });
      const out = run.out();
      // The unit is a file of the account's own, run as the account; no launch agent is written
      // beside it, and nothing where only an administrator writes.
      expect(at.files.get(COPY)).toBe(ASKS?.text);
      expect(at.files.has(UNIT)).toBe(false);
      expect(at.files.has(DAEMON)).toBe(false);
      // Nothing is run: the line is said, and never tried.
      expect(at.runs).toEqual([]);
      expect(out).toContain(
        `The launchd-daemon service is written (${COPY}) and not loaded yet: that takes an administrator, once. ${THEIRS}From then on the runner starts with the machine, as the OS account mira and with nobody logged in, and is started again when it ends. Its own lines are in /Users/mira/Library/Logs/ai.skillcdn.console.runner.log.\n`,
      );
      // The account's settings name the secret its product is signed in with, where no login
      // unlocks a keychain (ADR-0385): said at the console, by the account's own command, and
      // no word of the desk's file. The setup says who makes it and where it is put in.
      expect(JSON.parse(at.files.get("/Users/mira/desk/runner.json") ?? "{}")).toEqual({
        autosave: true,
        browser: "headless",
      });
      expect(settingsSaid(calls)).toEqual([{ settings: signedIn, revision: 0 }]);
      expect(out).toContain(
        "The account's settings at the console say what was found here, where they said nothing: driver: claude, secrets.env.CLAUDE_CODE_OAUTH_TOKEN: claude.token.",
      );
      expect(out).toContain(
        `${WITHOUT}\nClaude Code keeps a subscription's sign-in there, and reads a token of its own from CLAUDE_CODE_OAUTH_TOKEN: the account's settings hand it the account's secret claude.token. A person makes the token in a terminal of this OS account, signed in as the agent's subscription (claude setup-token), and puts what it prints in as that secret on the account's settings page: ${ORIGIN}/agents/mira/settings. Until it is kept, the product is not signed in under this service.\n`,
      );
      // The machine's part ends there all the same: what a setup ends with is said, and of
      // sleep what is known before a runner runs.
      expect(out).toContain(
        "The runner is not heard from yet: it starts once the line above was run, and the account's page says when it is heard from.\n",
      );
      expect(out).toContain(
        "No session has begun yet: the runner starts once the line above was run, and a session begins when something wakes @mira.",
      );
      expect(out).toContain("That is the machine prepared: stop here.");
      expect(out).toContain(
        "The runner asks the system to keep the machine from sleeping while it runs",
      );
      expect(at.looked).not.toContain("pmset -g assertions");
      // No login is asked for after a restart: the setting of one is not read.
      expect(at.looked.filter((asked) => asked.includes("autoLoginUser"))).toEqual([]);
      expect(run.err()).toBe("");

      // Without the name, the same machine is given the launch agent of the account's login, and
      // its desk names no secret.
      const plain = fakeMachine();
      const inLogin = consoleOf();
      await inLogin.cli(LINE, { machine: plain.machine, store: memoryStore().store });
      expect(plain.files.has(UNIT)).toBe(true);
      expect(plain.files.has(COPY)).toBe(false);
      expect(settingsSaid(inLogin.calls)).toEqual([
        { settings: { driver: "claude" }, revision: 0 },
      ]);
    });

    it("leaves the account's own words of its secrets as they are, one it named for the product's sign-in or one that does not read", async () => {
      // The machine is another one: the account chose the secret's name on its first.
      const own = { env: { CLAUDE_CODE_OAUTH_TOKEN: "claude.mine", OTHER: "other.one" } };
      // What does not read stands beside what does: a change is of the whole key.
      const later = { env: { OTHER: "other.one" }, later: ["a word"] };
      for (const secrets of [own, later]) {
        const told = consoleOf({
          "GET /api/v1/agents/mira": { body: AGENT },
          "GET /api/v1/agents/me/settings": {
            body: {
              ...NO_SETTINGS,
              settings: { driver: "claude", secrets },
              revision: 3,
              moved: true,
            },
          },
        });
        const run = await told.cli([...LINE, "--service", "launchd-daemon"], {
          machine: fakeMachine().machine,
          store: memoryStore().store,
        });
        expect(settingsSaid(told.calls)).toEqual([]);
        expect(run.out()).not.toContain("say what was found here");
      }
    });

    it("says of a product whose way is not known only that its own documentation has one", async () => {
      const at = fakeMachine();
      const told = consoleOf({
        "GET /api/v1/agents/mira": { body: AGENT },
        "GET /api/v1/agents/me/settings": [
          { body: NO_SETTINGS },
          { body: { ...NO_SETTINGS, settings: { driver: "codex" }, revision: 1 } },
        ],
      });
      const run = await told.cli([...LINE, "--service", "launchd-daemon", "--driver", "codex"], {
        machine: at.machine,
        store: memoryStore().store,
      });
      expect(settingsSaid(told.calls)).toEqual([{ settings: { driver: "codex" }, revision: 0 }]);
      expect(run.out()).toContain(
        `${WITHOUT} Where the agent's product keeps its sign-in there, sign it in as its own documentation says for a machine nobody is logged in at: what the account's settings name under secrets.env is handed to it from the account's store.\n`,
      );
      expect(run.out()).not.toContain("CLAUDE_CODE_OAUTH_TOKEN");
    });

    it("answers a name that is no service of this machine's, or one beside --no-service, with a sentence, before anyone is asked to sign in", async () => {
      for (const [platform, args, words] of [
        [
          "darwin",
          ["--service", "systemd-user"],
          "Not a service this command has for darwin: systemd-user. It has: launchd, launchd-daemon.",
        ],
        [
          "linux",
          ["--service", "launchd-daemon"],
          "Not a service this command has for linux: launchd-daemon. It has: systemd-user.",
        ],
        [
          "freebsd",
          ["--service", "launchd"],
          "Not a service this command has for freebsd: launchd. It has none there.",
        ],
        [
          "darwin",
          ["--service", "launchd-daemon", "--no-service"],
          "Say one of --service <name> and --no-service.",
        ],
      ] as const) {
        const { calls, refuses } = consoleOf();
        const at = fakeMachine({ platform });
        await refuses([...LINE, ...args], words, {
          machine: at.machine,
          store: memoryStore().store,
          prints: "# Setting up @mira",
        });
        expect(calls.map((call) => call.key)).not.toContain("POST /api/v1/connect");
        expect(at.written).toEqual([]);
        expect(at.runs).toEqual([]);
      }
      // The service of a login is named as any other, and is what a setup writes without.
      const named = fakeMachine();
      const run = await consoleOf().cli([...LINE, "--service", "launchd"], {
        machine: named.machine,
        store: memoryStore().store,
      });
      expect(run.out()).toContain(`The launchd service is written (${UNIT}) and loaded`);
      expect(named.files.has(COPY)).toBe(false);
    });

    it("moves an account with --refresh, goes on with the service it is kept by, and says the line until the machine reads what was written", async () => {
      // An account set up with the launch agent of its login.
      const first = fakeMachine();
      await consoleOf().cli(LINE, { machine: first.machine, store: memoryStore(KEPT).store });
      // Moved by its own command, perhaps under the runner the launch agent keeps: the daemon's
      // unit is written beside, nothing is run and nothing unloaded, and the line that an
      // administrator runs is the one that takes the launch agent out.
      const moving = fakeMachine({
        cwd: "/Users/mira/desk",
        files: Object.fromEntries(first.files),
      });
      const moved = await consoleOf().cli("agent setup --refresh --service launchd-daemon", {
        env,
        machine: moving.machine,
      });
      expect(moving.written.map((file) => file.path)).toEqual([COPY]);
      expect(moving.runs).toEqual([]);
      expect(moving.files.get(UNIT)).toBe(first.files.get(UNIT));
      expect(moved.out()).toContain(
        `The launchd-daemon service is written (${COPY}), and what the machine reads (${DAEMON}) is not that yet. ${THEIRS}${WITHOUT}\n`,
      );
      // The account was set up for a login, and its settings are its own: the words say what
      // names the secret there, and a refresh says none of it for the account.
      expect(moved.out()).toContain(
        "reads a token of its own from CLAUDE_CODE_OAUTH_TOKEN: name a secret of the account for it in its settings, by its own command: console agent settings --set secrets.env.CLAUDE_CODE_OAUTH_TOKEN=claude.token. A person makes the token",
      );
      expect(moving.files.get("/Users/mira/desk/runner.json")).toBe(
        first.files.get("/Users/mira/desk/runner.json"),
      );

      // A refresh that names none goes on with the daemon, whose file is there: it writes no
      // launch agent again, and says the line while the machine does not read what was written.
      const waiting = fakeMachine({
        cwd: "/Users/mira/desk",
        files: Object.fromEntries(moving.files),
      });
      const again = await consoleOf().cli("agent setup --refresh", {
        env,
        machine: waiting.machine,
      });
      expect(waiting.written).toEqual([]);
      expect(again.out()).toContain(
        `The launchd-daemon service is written (${COPY}), and what the machine reads (${DAEMON}) is not that yet. ${THEIRS}`,
      );
      expect(again.out()).not.toContain(MEANWHILE);
      expect(again.out()).not.toContain("The launchd service");

      // Once an administrator ran the line, the launch agent's unit is gone and the machine's
      // file holds what the account wrote: a refresh finds nothing to do, and writes no launch
      // agent back for a login to start a second runner with.
      const { [UNIT]: _agent, ...kept } = Object.fromEntries(moving.files);
      const installed = { ...kept, [DAEMON]: moving.files.get(COPY) ?? "" };
      const settled = fakeMachine({ cwd: "/Users/mira/desk", files: installed });
      const quiet = await consoleOf().cli("agent setup --refresh", {
        env,
        machine: settled.machine,
      });
      expect(quiet.out()).toContain(`The launchd-daemon service is as it was (${COPY}).`);
      expect(quiet.out()).not.toContain("sudo");
      expect(settled.written).toEqual([]);
      expect(settled.runs).toEqual([]);
      expect(settled.files.has(UNIT)).toBe(false);

      // A copy that says something else is written again; the machine's file is what counts for
      // the line, which is said again only where that file is behind.
      const copied = fakeMachine({
        cwd: "/Users/mira/desk",
        files: { ...installed, [COPY]: "<plist>an older one</plist>\n" },
      });
      const rewritten = await consoleOf().cli("agent setup --refresh", {
        env,
        machine: copied.machine,
      });
      expect(rewritten.out()).toContain(
        `The launchd-daemon service is written again (${COPY}), and what the machine reads (${DAEMON}) holds the same: nothing is left to do.\n`,
      );
      expect(copied.files.get(COPY)).toBe(moving.files.get(COPY));
      const behind = fakeMachine({
        cwd: "/Users/mira/desk",
        files: { ...installed, [DAEMON]: "<plist>an older one</plist>\n" },
      });
      const told = await consoleOf().cli("agent setup --refresh", {
        env,
        machine: behind.machine,
      });
      expect(told.out()).toContain(
        `The launchd-daemon service is written (${COPY}), and what the machine reads (${DAEMON}) is not that yet. ${THEIRS}${MEANWHILE}`,
      );
      // Nothing where only an administrator writes is ever written by the command.
      expect(behind.written).toEqual([]);
      expect(behind.files.get(DAEMON)).toBe("<plist>an older one</plist>\n");
    });

    it("goes on with the daemon the machine reads, in a setup that names no service and in a refresh whose copy is gone, and writes no launch agent beside it", async () => {
      // An account set up with the daemon: what its copy holds is what the machine came to read.
      const first = fakeMachine();
      await consoleOf({ "GET /api/v1/agents/mira": { body: AGENT } }).cli(
        [...LINE, "--service", "launchd-daemon"],
        { machine: first.machine, store: memoryStore().store, hostname: "mac-mini" },
      );
      const unit = first.files.get(COPY) ?? "";
      expect(unit).toContain("<key>UserName</key>");

      // The line of the invitation again, on a machine that reads the daemon's unit: the launch
      // agent of a login beside it would start a second runner for the account.
      const there = fakeMachine({ files: { [DAEMON]: unit } });
      const setup = await consoleOf({ "GET /api/v1/agents/mira": { body: AGENT } }).cli(LINE, {
        machine: there.machine,
        store: memoryStore().store,
        hostname: "mac-mini",
      });
      expect(there.files.has(UNIT)).toBe(false);
      expect(there.files.get(COPY)).toBe(unit);
      expect(there.runs).toEqual([]);
      expect(setup.out()).toContain(
        `The launchd-daemon service is written (${COPY}) and installed as it is written (${DAEMON}): the runner starts with the machine, as the OS account mira and with nobody logged in`,
      );
      expect(setup.out()).not.toContain("The launchd service");
      expect(setup.out()).not.toContain("sudo");

      // A refresh after the account's copy was taken away: the machine's file says which
      // service keeps the account, and the copy is written again, not a launch agent.
      const { [COPY]: _copy, ...rest } = Object.fromEntries(first.files);
      const gone = fakeMachine({ cwd: "/Users/mira/desk", files: { ...rest, [DAEMON]: unit } });
      const refreshed = await consoleOf().cli("agent setup --refresh", {
        env,
        machine: gone.machine,
      });
      expect(refreshed.out()).toContain(
        `The launchd-daemon service is written again (${COPY}), and what the machine reads (${DAEMON}) holds the same: nothing is left to do.\n`,
      );
      expect(gone.files.get(COPY)).toBe(unit);
      expect(gone.files.has(UNIT)).toBe(false);
      expect(gone.runs).toEqual([]);
    });
  });
});
