import { describe, expect, it } from "vitest";
import { idOf } from "../testing/fixtures.js";
import { type CliIo, EXIT } from "./cli.js";
import type { RunnerHost } from "./runner-host.js";
import type { SetupMachine } from "./setup-machine.js";
import { ME, PERSON, WHEN } from "./testing/board.js";
import { type Answer, accounts, fakeConsole } from "./testing/cli.js";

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
  /** A machine that answers git from a table, by its words, and holds the folders and files named. */
  const machineWith = (
    git: Readonly<Record<string, string>>,
    holds: readonly string[] = [],
    files: Readonly<Record<string, string>> = {},
  ) => {
    const asked: string[] = [];
    const machine = {
      platform: "darwin",
      user: "mira",
      home: "/Users/mira",
      path: (...parts: readonly string[]) => parts.join("/"),
      read: async (path: string) => files[path],
      holds: async (path: string) => holds.includes(path),
      run: async (command: string, args: readonly string[]) => {
        const words = [command, ...args].join(" ");
        asked.push(words);
        const said = Object.entries(git).find(([like]) => words.includes(like));
        return { code: 0, out: said?.[1] ?? "", err: "" };
      },
    } as unknown as SetupMachine;
    return { io: { machine, runner: host } satisfies Partial<CliIo>, asked };
  };

  it("finds the work it did not push, the files git leaves out, its product's memory and its jobs", async () => {
    const { calls, cli } = consoleWith({ settings: { driver: "claude" } }, itself);
    const { io, asked } = machineWith(
      {
        "-C work/acme-web/ log": "abc1234\ndef5678\n",
        "--ignored --exclude-standard --directory": "node_modules/\nwork/\nnotes.local\n",
        "--ignored --exclude-standard work":
          "work/acme-web/\nwork/runner-state.json\nwork/plan.md\n",
        "fsmonitor=false status": " M AGENTS.md\n",
        "fsmonitor=false stash": "aaa1111\n",
      },
      ["/Users/mira/.claude/projects/-Users-mira-desk/memory"],
      { "runner.json": JSON.stringify({ jobs: [{ name: "nightly" }, { name: "Not a name" }] }) },
    );
    const { out } = await cli("agent move me --to cloud --check", io);
    expect(out()).toContain(
      "(1 file not committed, 1 stash; work/acme-web/: 2 commits not pushed)",
    );
    expect(out()).toContain(
      "found: files git leaves out (node_modules/, notes.local, work/plan.md)",
    );
    expect(out()).toContain("(~/.claude/projects/-Users-mira-desk/memory)");
    expect(out()).toContain("found: jobs its runner runs by itself (nightly)");
    // Nothing looks into the browser, and nobody is sent to a desk they are at.
    expect(out()).toContain("not looked at: what the browser of the machine is signed in at");
    expect(out()).not.toContain("have it run console agent move me");
    expect(changes(calls)).toEqual([]);
    // No program of a checkout's configuration is run for it, and nothing but looks is asked of git.
    expect(asked.every((words) => words.startsWith("git -c core.fsmonitor=false "))).toBe(true);
    expect(asked.some((words) => /\b(push|commit|fetch|add|clean)\b/.test(words))).toBe(false);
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
