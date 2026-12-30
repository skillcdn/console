import { describe, expect, it } from "vitest";
import { idOf } from "../testing/fixtures.js";
import { type CliIo, EXIT } from "./cli.js";
import type { RunnerHost } from "./runner-host.js";
import type { SetupMachine } from "./setup-machine.js";
import { ME, PERSON, WHEN } from "./testing/board.js";
import { type Answer, accounts, fakeConsole, memoryStore, SIGNED_IN } from "./testing/cli.js";

// `console agent move` (ADR-0392, docs/specs/cli/agent-accounts.md): what is needed first, what
// stays behind, and the one change of the account's settings that moves it.

const DESK = "/Users/mira/desk";

interface Stands {
  /** The login it has, or what stands for one where it has none. */
  readonly login?: string;
  readonly settings?: Record<string, unknown>;
  readonly up?: boolean;
  readonly signIn?: "good" | "out" | null;
  readonly driver?: string;
  readonly state?: string | null;
  /** Whether a turn is under way, as the console says it of one that runs; nothing where it says neither. */
  readonly turn?: boolean;
  readonly environments?: readonly string[];
}

/** A console with Mira's account as it stands, for whoever asks: a person, where none is said. */
const consoleWith = (stands: Stands = {}, me: Answer = { body: ME }) => {
  const [mira] = accounts("mira")["GET /api/v1/agents"].body.items;
  const { settings = {}, up = true, signIn = "good", driver = "codex-cloud" } = stands;
  const { state = "running", turn, environments = [] } = stands;
  const kept = { settings, revision: 4, moved: true, updatedAt: WHEN };
  const at = "/api/v1/agents/mira";
  return fakeConsole({
    ...accounts("mira"),
    "GET /api/v1/me": me,
    [`GET ${at}`]: {
      body: {
        ...mira,
        person: {
          ...mira?.person,
          ...(stands.login === undefined ? {} : { login: stands.login }),
        },
        state:
          state === null
            ? null
            : { state, reason: "started", since: WHEN, reasonAt: null, heardAt: WHEN, until: null },
        runner: null,
        ...(turn === undefined
          ? {}
          : {
              work: {
                turn: turn ? { since: WHEN, by: "person" } : null,
                subagents: null,
                lastAt: WHEN,
                turnEndedAt: null,
                endedAt: turn ? null : WHEN,
              },
            }),
      },
    },
    [`GET ${at}/settings`]: { body: kept },
    [`GET ${at}/hosting`]: { body: { up, hosted: false, waits: null, restingAt: null } },
    [`GET ${at}/product-sign-ins`]: {
      body: {
        // Asked by a command, which changes none of them.
        changes: false,
        items:
          signIn === null
            ? []
            : [
                {
                  driver,
                  form: "file",
                  standing: signIn,
                  linkedBy: PERSON,
                  linkedAt: WHEN,
                  endsAt: null,
                },
              ],
        linking: null,
      },
    },
    [`GET ${at}/environments`]: {
      body: {
        changes: false,
        items: environments.map((name, i) => ({
          id: idOf(700 + i),
          name,
          createdAt: WHEN,
          expiresAt: WHEN,
          lastUsedAt: null,
          madeBy: PERSON,
          standing: "good",
        })),
      },
    },
    [`PATCH ${at}/settings`]: { body: { ...kept, revision: 5 } },
  });
};
const changes = (calls: readonly { readonly key: string; readonly body: unknown }[]) =>
  calls.filter((call) => !call.key.startsWith("GET ")).map((call) => call.body);

describe("a supervisor who moves an account to its product's cloud", () => {
  it("says driver, place and runner in one change, on what they read, and what stays behind", async () => {
    const { calls, cli } = consoleWith({
      settings: { driver: "codex", cloud: { repository: "acme/desk-mira" } },
    });
    const { out } = await cli("agent move mira --to cloud --environment env_1");
    expect(changes(calls)).toEqual([
      {
        settings: {
          runs: "hosted",
          driver: "codex-cloud",
          cloud: { repository: "acme/desk-mira", environment: "env_1" },
        },
        revision: 4,
      },
    ]);
    const lines = out().split("\n");
    expect(lines[0]).toBe(
      "@mira works in its product's cloud, run by this console, with the driver codex-cloud.",
    );
    // From anywhere but its desk, what is on its machine was not looked at, and is said so.
    expect(out()).toContain("not looked at: work that is not at the repository's host");
    expect(out()).toContain("found: the conversation");
    expect(out()).toContain("The runner on its machine ends within half a minute");
    expect(out()).not.toContain("this was a look");
  });

  it("says when the console's own begins: with what the machine leaves, without it, or as the first", async () => {
    const begins = async (state: string | null) => {
      const { cli } = consoleWith({ settings: { driver: "codex" }, state });
      return (await cli("agent move mira --to cloud --environment env_1")).out();
    };
    expect(await begins("stopped")).toContain("leaves what it keeps to the console's own");
    const away = await begins("unheard");
    expect(away).toContain("Its machine is not heard of: the console's own begins without what");
    expect(away).not.toContain("ends within half a minute");
    expect(await begins(null)).toContain("No runner of it was heard of yet");
  });

  it("changes nothing where something is needed first, and says each", async () => {
    const { calls, cli } = consoleWith({ settings: { driver: "codex" }, up: false, signIn: "out" });
    const { err } = await cli("agent move mira --to cloud", { exit: EXIT.failed });
    expect(err()).toContain("@mira was not moved to the cloud: something is needed first.");
    expect(err().match(/^\s+needed: /gm)).toHaveLength(3);
    expect(err()).toContain("https://console.test/agents/mira/settings");
    expect(err()).toContain("--environment");
    expect(changes(calls)).toEqual([]);
  });

  it("looks with --check, says the same of what is needed, and changes nothing", async () => {
    const { calls, cli } = consoleWith({
      settings: { driver: "codex", secrets: { env: { GH_TOKEN: "gh-token" } } },
      signIn: null,
    });
    const { out } = await cli("agent move mira --to cloud --environment env_1 --check");
    expect(out()).toContain("@mira would work in its product's cloud");
    expect(out()).toMatch(/there: .*\n\s+needed: .*\n\s+there: /);
    expect(out()).toContain("found: secrets handed to a session as variables or files (GH_TOKEN)");
    expect(out()).toContain(
      "console agent move me --to cloud --check --url https://console.test at its desk",
    );
    expect(out()).toContain("Nothing was changed: this was a look.");
    expect(changes(calls)).toEqual([]);
  });

  it("says what an account that is there already changes of its place, and of no runner that ends", async () => {
    const hosted = {
      driver: "codex-cloud",
      runs: "hosted",
      cloud: { environment: "env_1", repository: "acme/desk-mira" },
    };
    const { calls, cli } = consoleWith({ settings: hosted });
    const { out } = await cli("agent move mira --to cloud --environment env_2");
    expect(changes(calls)).toHaveLength(1);
    expect(out().trimEnd().split("\n")).toEqual([
      "@mira works there already: in its product's cloud, run by this console, with the driver codex-cloud. Changed: cloud.environment env_2.",
      "What it needs there:",
      ...Array.from({ length: 3 }, () => expect.stringMatching(/^ {2}there: /)),
      "Its runner goes on with that between two turns, within half a minute.",
    ]);
    // Another product's conversation is another one, and its session is not carried over.
    const other = consoleWith({ settings: hosted, driver: "claude-cloud" });
    const said = (
      await other.cli(
        "agent move mira --to cloud --driver claude-cloud --session session_01 --check",
      )
    ).out();
    expect(said).toContain("It would change: driver claude-cloud, cloud.session session_01.");
    expect(said).toContain("What stays behind:\n  found: the conversation");
    expect(said).not.toContain("not looked at");
    const same = consoleWith({ settings: hosted });
    expect((await same.cli("agent move mira --to cloud --check")).out()).toContain(
      "Nothing of it changes.",
    );
  });

  it("answers with --json what is needed, what stays and whether it moved", async () => {
    const { cli } = consoleWith({ driver: "claude-cloud" });
    const { out } = await cli("agent move mira --to cloud --session session_01 --json");
    expect(JSON.parse(out())).toMatchObject({
      handle: "mira",
      to: "cloud",
      driver: "claude-cloud",
      ready: true,
      needs: [
        { need: "hosting", ready: true },
        { need: "sign_in", ready: true },
        { need: "place", ready: true },
      ],
      moved: true,
      revision: 5,
    });
    expect(JSON.parse(out()).leaves).toContainEqual({ what: "jobs", looked: "not_looked_at" });
  });

  it("refuses words that move nobody: no place, a product with no cloud, a place on a machine", async () => {
    const { refuses } = consoleWith({ settings: { driver: "acp" } });
    await refuses("agent move mira", "--to cloud|machine");
    await refuses("agent move mira --to mars", "--to cloud|machine");
    await refuses("agent move mira --to cloud", "acp works on a machine alone");
    await refuses(
      "agent move mira --to cloud --driver codex-cloud --repository nothing",
      "cloud.repository",
    );
    await refuses("agent move mira --to machine --session session_01", "a move to a machine takes");
  });
});

describe("a command older than the console it asks", () => {
  it("names what it did not read of the place, so that a move does not clear it", async () => {
    const { calls, cli } = consoleWith({
      settings: { driver: "codex", cloud: { repository: "acme/desk-mira", region: "north" } },
    });
    await cli("agent move mira --to cloud --environment env_1");
    expect(changes(calls)).toEqual([
      {
        settings: {
          runs: "hosted",
          driver: "codex-cloud",
          cloud: { repository: "acme/desk-mira", environment: "env_1" },
        },
        revision: 4,
        notRead: ["cloud.region"],
      },
    ]);
  });
});

describe("a supervisor who moves an account back to a machine", () => {
  it("needs nothing, and says what the cloud keeps and what is done about it", async () => {
    const { calls, cli } = consoleWith({
      settings: { driver: "codex-cloud", runs: "hosted", cloud: { environment: "env_1" } },
      up: false,
      signIn: null,
      state: "running",
      turn: true,
      environments: ["codex web"],
    });
    const { out } = await cli("agent move mira --to machine");
    // Where it worked there is kept, for the way back.
    expect(changes(calls)).toEqual([
      { settings: { runs: "machine", driver: "codex" }, revision: 4 },
    ]);
    expect(out()).toContain("@mira works on a machine, with the driver codex.");
    expect(out()).not.toContain("What it needs there");
    expect(out()).toContain("found: a turn at work.");
    expect(out()).toContain("(codex web)");
    expect(out()).toContain("console agent invite mira");
  });

  it("goes by where the runner is to be: a machine's own speaks to a product in the cloud, and needs nothing of the console", async () => {
    const { calls, cli } = consoleWith({
      settings: { driver: "codex-cloud", runs: "hosted", cloud: { environment: "env_1" } },
      up: false,
      signIn: null,
    });
    const { out } = await cli("agent move mira --to machine --driver codex-cloud");
    expect(changes(calls)).toEqual([
      { settings: { runs: "machine", driver: "codex-cloud" }, revision: 4 },
    ]);
    expect(out().split("\n")[0]).toBe(
      "@mira works in its product's cloud, run by the runner of a machine, with the driver codex-cloud.",
    );
    // What is at the product's stays in its reach.
    expect(out()).not.toContain("What stays");
    expect(out()).toContain("The runner at the console ends within half a minute");
  });

  it("says a turn at work of one that is at work, none of one that is free, and neither where nobody knows", async () => {
    const of = async (stands: Stands) => {
      const { cli } = consoleWith({
        settings: { driver: "codex-cloud", runs: "hosted" },
        ...stands,
      });
      const { out } = await cli("agent move mira --to machine --check --json");
      const left: { what: string; looked: string }[] = JSON.parse(out()).leaves;
      return left.find((one) => one.what === "turn")?.looked;
    };
    expect(await of({ state: "running", turn: true })).toBe("found");
    expect(await of({ state: "running", turn: false })).toBe("none");
    expect(await of({ state: "stopped" })).toBe("none");
    expect(await of({ state: "running" })).toBe("not_looked_at");
    expect(await of({ state: "unheard", turn: true })).toBe("not_looked_at");
    expect(await of({ state: null })).toBe("not_looked_at");
  });
});

describe("an account that has no login (ADR-0393)", () => {
  it("is moved to no machine before an administrator gave it one", async () => {
    const { calls, cli } = consoleWith({
      login: "@mira",
      settings: { driver: "codex-cloud", runs: "hosted" },
      up: true,
      signIn: "good",
      state: "running",
      environments: [],
    });
    const { err } = await cli("agent move mira --to machine", { exit: EXIT.failed });
    expect(err()).toContain("was not moved to a machine");
    expect(err()).toContain("console agent mira --login <login>");
    expect(changes(calls)).toEqual([]);
  });
});

describe("the account itself, at its desk", () => {
  const itself: Answer = {
    body: {
      ...ME,
      person: { ...PERSON, login: "acme-mira", kind: "agent", handle: "mira" },
      agent: null,
      session: { kind: "command", name: "console on mac-mini" },
    },
  };
  const host = { cwd: DESK } as RunnerHost;
  /**
   * A machine whose desk has a `runner.json`, the files named and the checkouts under them,
   * and that answers git from a table, by its words.
   */
  const machineWith = (
    git: Readonly<Record<string, string>>,
    holds: readonly string[] = [],
    files: Readonly<Record<string, string>> = {},
  ) => {
    const asked: string[] = [];
    const all = Object.keys({ [`${DESK}/runner.json`]: "", ...files });
    const machine = {
      exists: async (path: string) =>
        all.some((file) => file === path || file.startsWith(`${path}/`)),
      list: async (path: string) => {
        const under = all.flatMap((file) =>
          file.startsWith(`${path}/`) ? [file.slice(path.length + 1).split("/")] : [],
        );
        const names = new Map(under.map(([name = "", ...rest]) => [name, rest.length > 0]));
        return under.length === 0
          ? undefined
          : [...names].map(([name, folder]) => ({
              name,
              is: folder ? ("folder" as const) : ("file" as const),
            }));
      },
      platform: "darwin",
      user: "mira",
      home: "/Users/mira",
      path: (...parts: readonly string[]) => parts.join("/"),
      read: async (path: string) => files[path],
      holds: async (path: string) => holds.includes(path),
      run: async (command: string, args: readonly string[]) => {
        const words = [command, ...args].join(" ");
        asked.push(words);
        // Each folder asked is a checkout of its own, with no worktree beside it.
        const at = (args[3] ?? "").replace(/\/\.?$/, "");
        const said =
          Object.entries(git).find(([like]) => words.includes(like)) ??
          Object.entries({
            "--show-toplevel": at,
            "worktree list": `worktree ${at}\nHEAD ${"a".repeat(40)}\n`,
          }).find(([like]) => words.includes(like));
        return said?.[1] === REFUSED
          ? { code: 128, out: "", err: "fatal: no" }
          : { code: 0, out: said?.[1] ?? "", err: "" };
      },
    } as unknown as SetupMachine;
    return { io: { machine, runner: host } satisfies Partial<CliIo>, asked };
  };
  const REFUSED = "refused";
  const look = async (io: Partial<CliIo>) =>
    (
      await consoleWith({ settings: { driver: "claude" } }, itself).cli(
        "agent move me --to cloud --check",
        io,
      )
    ).out();

  it("finds the work it did not push, the files git leaves out, its product's memory and its jobs", async () => {
    const { calls, cli } = consoleWith({ settings: { driver: "claude" } }, itself);
    const { io, asked } = machineWith(
      {
        [`-C ${DESK}/work/acme-web/ log`]: "abc1234\ndef5678\n",
        [`-C ${DESK}/. -c core.quotePath=false status`]:
          " M AGENTS.md\n!! node_modules/\n!! work/\n!! notes.local\n",
        [`-C ${DESK}/. status`]: " M AGENTS.md\n",
        [`-C ${DESK}/. stash`]: "aaa1111\n",
      },
      ["/Users/mira/.claude/projects/-Users-mira-desk/memory"],
      {
        [`${DESK}/runner.json`]: JSON.stringify({
          jobs: [{ name: "nightly" }, { name: "Not a name" }],
        }),
        [`${DESK}/work/acme-web/.git/HEAD`]: "",
        [`${DESK}/work/runner-state.json`]: "{}",
        [`${DESK}/work/plan.md`]: "",
      },
    );
    const { out } = await cli("agent move me --to cloud --check", io);
    expect(out()).toContain(
      "(1 file not committed, 1 stash; work/acme-web/: 2 commits not pushed)",
    );
    expect(out()).toContain("found: files git leaves out (work/plan.md, notes.local)");
    expect(out()).toContain("(~/.claude/projects/-Users-mira-desk/memory)");
    expect(out()).toContain("found: jobs its runner runs by itself (nightly)");
    // Nothing looks into the browser, and nobody is sent to a desk they are at.
    expect(out()).toContain("not looked at: what the browser of the machine is signed in at");
    expect(out()).toContain("not looked at: what was added to the product on the machine");
    expect(out()).toContain("none found: other consoles it is signed in at");
    expect(out()).not.toContain("have it run console agent move me");
    expect(changes(calls)).toEqual([]);
    // No program of a checkout's configuration is run for it, and nothing but looks is asked of git.
    expect(asked.every((words) => words.startsWith("git -c core.fsmonitor=false -C "))).toBe(true);
    expect(asked.some((words) => /\b(push|commit|fetch|add|clean)\b/.test(words))).toBe(false);
  });

  it("names the other consoles its command is signed in at, of which nothing reaches it in the cloud", async () => {
    const login = (url: string) => ({
      url,
      token: "a".repeat(32),
      account: "acme-mira",
      agent: undefined,
      since: WHEN,
    });
    const at = (...urls: string[]) => {
      const { store } = memoryStore({ default: undefined, logins: urls.map(login) });
      const { io } = machineWith({}, [], { [`${DESK}/runner.json`]: "{}" });
      return look({ ...io, env: SIGNED_IN, store });
    };
    const home = "https://console.test";
    expect(await at(home, "https://other.example:8443")).toContain(
      "found: other consoles it is signed in at (other.example:8443)",
    );
    // Where whose sign-ins they are is not known, nothing is said of them.
    expect(await at("https://other.example", "https://third.example")).toContain(
      "not looked at: other consoles it is signed in at",
    );
  });

  it("says that nothing was found where all is pushed, and moves nothing itself", async () => {
    const clean = consoleWith({ settings: { driver: "claude" } }, itself);
    const { io } = machineWith({});
    const { out } = await clean.cli("agent move me --to cloud --check", io);
    expect(out()).toContain("none found: work that is not at the repository's host\n");
    expect(out()).toContain("none found: jobs its runner runs by itself\n");
    const { err } = await clean.cli("agent move me --to cloud", { ...io, exit: EXIT.failed });
    expect(err()).toContain("Where an account runs is for a supervisor of it to say");
    expect(changes(clean.calls)).toEqual([]);
  });

  it("finds a checkout wherever it stands under work/, however much else is there", async () => {
    const deep = `${DESK}/work/clients/acme/site`;
    const files = Object.fromEntries([
      ...Array.from({ length: 400 }, (_, at) => [`${DESK}/work/drafts/${at}.md`, ""]),
      [`${deep}/.git`, "gitdir: elsewhere"],
      // What a program put there is nobody's checkout.
      [`${DESK}/work/node_modules/thing/.git/HEAD`, ""],
    ]);
    const { io, asked } = machineWith({ [`-C ${deep}/ status`]: "?? new.ts\n" }, [], files);
    expect(await look(io)).toContain("(work/clients/acme/site/: 1 file not committed)");
    expect(asked.some((words) => words.includes("node_modules"))).toBe(false);
  });

  it("looks at the whole desk from any folder in it, and says that it looked at none where it stands in none", async () => {
    const files = { [`${DESK}/work/acme-web/.git/HEAD`]: "" };
    const { io } = machineWith({ [`-C ${DESK}/. status`]: " M AGENTS.md\n" }, [], files);
    for (const cwd of [`${DESK}/records`, `${DESK}/work/acme-web/src`]) {
      const said = await look({ ...io, runner: { cwd } as RunnerHost });
      expect(said).toContain(
        "found: work that is not at the repository's host (1 file not committed)",
      );
      expect(said).not.toContain("This folder is in no desk");
    }
    const away = await look({ ...io, runner: { cwd: "/Users/mira" } as RunnerHost });
    expect(away).toContain("not looked at: work that is not at the repository's host");
    expect(away).toContain("This folder is in no desk, and nothing was looked at");
    // What the console itself keeps, the secrets its settings hand on, is known from anywhere.
    expect(away.match(/none found: .*/g)).toEqual([expect.stringContaining("secrets handed")]);
  });

  it("never says none of what it could not look through: an answer cut short, a checkout git does not read", async () => {
    // The command keeps the end of what a program says: the first line of so much is half a line.
    const long = `lf-a-line\n${" M a.ts\n".repeat(2400)}`.slice(-16 * 1024);
    const cut = machineWith({ [`-C ${DESK}/. status`]: long });
    expect(await look(cut.io)).toMatch(/\(more than \d+ files not committed\)/);
    const files = { [`${DESK}/work/acme-web/.git/HEAD`]: "" };
    const refused = { [`-C ${DESK}/work/acme-web/ `]: REFUSED };
    expect(await look(machineWith(refused, [], files).io)).toContain(
      "not looked at: work that is not at the repository's host",
    );
    const beside = { ...refused, [`-C ${DESK}/. stash`]: "aaa1111\n" };
    expect(await look(machineWith(beside, [], files).io)).toContain(
      "(1 stash; and not all of it was looked at)",
    );
  });

  it("reads a checkout that has no commit yet by what is in it", async () => {
    const files = { [`${DESK}/work/new/.git/HEAD`]: "" };
    const at = `-C ${DESK}/work/new/`;
    const { io, asked } = machineWith(
      { [`${at} rev-parse --quiet`]: REFUSED, [`${at} status`]: "?? a.ts\n" },
      [],
      files,
    );
    expect(await look(io)).toContain("(work/new/: 1 file not committed)");
    expect(asked.find((words) => words.includes(`${at} log`))).not.toContain("HEAD");
  });

  it("says that it did not look where git answers nothing", async () => {
    const { cli } = consoleWith({ settings: { driver: "claude" } }, itself);
    const { io } = machineWith({});
    const machine = {
      ...io.machine,
      run: async () => ({ code: 128, out: "", err: "fatal: not a git repository" }),
    } as SetupMachine;
    const { out } = await cli("agent move me --to cloud --check", { ...io, machine });
    expect(out()).toContain("not looked at: work that is not at the repository's host");
    expect(out()).toContain("not looked at: files git leaves out");
  });
});
