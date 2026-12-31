import { describe, expect, it } from "vitest";
import { type RestAgentMove, restAgentMovePreparedInputSchema } from "../agent-move.js";
import { COMPOSED_ANSWERS } from "./answers.js";
import { type CliIo, EXIT } from "./cli.js";
import type { Credentials } from "./credentials.js";
import type { RunnerHost } from "./runner-host.js";
import type { SetupMachine } from "./setup-machine.js";
import { ME, PERSON, WHEN } from "./testing/board.js";
import { type Answer, accounts, cliAt, fakeConsole, memoryStore, ORIGIN } from "./testing/cli.js";

// `console agent move` (ADR-0392, docs/specs/cli/agent-accounts.md): a supervisor asks for it, or
// makes the one change of the account's settings that moves it at once; and the account gets
// ready at its desk, with what the command does of that by itself.

const DESK = "/Users/mira/desk";
const AT = "/api/v1/agents/mira";
const MOVE: RestAgentMove = {
  to: "cloud",
  driver: "codex-cloud",
  askedBy: { ...PERSON, login: "acme-ann", name: "Ann Lee" } as RestAgentMove["askedBy"],
  askedAt: WHEN,
  stands: "preparing",
  saidAt: null,
  brought: [],
  stays: [],
  needs: [],
  waits: [],
  movedAt: null,
};

/** The account's sign-in at `other.example`, as its store has it. */
const KEPT = "/api/v1/agents/me/secrets/console.other.example";
const SECRET = {
  name: "console.other.example",
  setAt: WHEN,
  seeded: false,
  expiresOn: null,
  host: null,
};
const FULL: Answer = {
  status: 409,
  body: {
    error: {
      code: "secret.too_many",
      message: "The account keeps as many secrets as one may.",
    },
  },
};

interface Stands {
  /** The login it has, or what stands for one where it has none. */
  readonly login?: string;
  readonly settings?: Record<string, unknown>;
  readonly up?: boolean;
  readonly signIn?: "good" | "out" | null;
  readonly driver?: string;
  /** The move asked for, as it stands before and after anybody asks. */
  readonly move?: Partial<RestAgentMove> | null;
  /** Where none stood before the asking. */
  readonly before?: null;
  readonly secrets?: readonly Record<string, unknown>[];
  /** What the account's store answers of the sign-in at `other.example`. */
  readonly kept?: Answer;
}

/** A console with Mira's account as it stands, for whoever asks: a person, where none is said. */
const consoleWith = (stands: Stands = {}, me: Answer = { body: ME }) => {
  const [mira] = accounts("mira")["GET /api/v1/agents"].body.items;
  const { settings = {}, up = true, signIn = "good", driver = "codex-cloud" } = stands;
  const kept = { settings, revision: 4, moved: true, updatedAt: WHEN };
  const move = { body: { move: stands.move === null ? null : { ...MOVE, ...stands.move } } };
  return fakeConsole({
    ...accounts("mira"),
    "GET /api/v1/me": me,
    [`GET ${AT}`]: {
      body: {
        ...mira,
        person: {
          ...mira?.person,
          ...(stands.login === undefined ? {} : { login: stands.login }),
        },
        state: null,
        runner: null,
      },
    },
    [`GET ${AT}/settings`]: { body: kept },
    [`GET ${AT}/move`]: stands.before === null ? { body: { move: null } } : move,
    [`PUT ${AT}/move`]: move,
    [`DELETE ${AT}/move`]: { body: { move: null } },
    "PUT /api/v1/agents/me/move/prepared": move,
    "GET /api/v1/agents/me/secrets": { body: { items: stands.secrets ?? [] } },
    [`PUT ${KEPT}`]: stands.kept ?? { body: SECRET },
    [`PUT ${KEPT}/host`]: { body: SECRET },
    [`GET ${AT}/hosting`]: {
      body: { up, hosted: false, waits: null, restingAt: null, queuedAt: null },
    },
    [`GET ${AT}/product-sign-ins`]: {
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
    [`PATCH ${AT}/settings`]: { body: { ...kept, revision: 5 } },
    "PATCH /api/v1/agents/me/settings": { body: { ...kept, revision: 5 } },
  });
};
type Calls = readonly { readonly key: string; readonly body: unknown }[];
const changes = (calls: Calls) =>
  calls.filter((call) => !call.key.startsWith("GET ")).map(({ key, body }) => [key, body]);

describe("a supervisor who has an account moved to its product's cloud", () => {
  it("names its place, asks the account to get ready and says what is missing there", async () => {
    const { calls, cli } = consoleWith({
      settings: { driver: "codex", cloud: { repository: "acme/desk-mira" } },
      move: { waits: ["sign_in"] },
      before: null,
    });
    const { out } = await cli("agent move mira --to cloud --environment env_1");
    expect(changes(calls)).toEqual([
      [
        `PATCH ${AT}/settings`,
        {
          settings: { cloud: { repository: "acme/desk-mira", environment: "env_1" } },
          revision: 4,
        },
      ],
      [`PUT ${AT}/move`, { to: "cloud" }],
    ]);
    expect(out()).toContain(
      "@mira is to move to its product's cloud, with the driver codex-cloud.",
    );
    expect(out()).toContain("It gets ready by itself, and says what it needs a hand with.");
    expect(out()).toMatch(/Missing there still:\n {2}- no sign-in of its product is linked/);
    expect(out()).toContain("https://console.test/agents/mira/cloud");
    expect(out()).toContain("console agent move mira --to cloud --now");
  });

  it("names the place of one that gets ready or is ready, and asks it nothing again", async () => {
    const named = async (move: Stands["move"], line = "--to cloud --environment env_1") => {
      const { calls, cli } = consoleWith({ settings: { driver: "codex" }, move });
      const { out } = await cli(`agent move mira ${line}`);
      return { keys: changes(calls).map(([key]) => key), out: out() };
    };
    const [names, asks] = [`PATCH ${AT}/settings`, `PUT ${AT}/move`];
    const ready = await named({ stands: "ready", saidAt: WHEN, brought: ["notes"] });
    expect(ready.keys).toEqual([names]);
    expect(ready.out).toContain("It is ready, and moves in a moment.");
    expect((await named({ stands: "preparing" })).keys).toEqual([names]);
    // What it asked a hand for stands, and is said with the line that says it is seen to.
    const helps = await named({ stands: "help", needs: ["A repository"] });
    expect(helps.keys).toEqual([names]);
    expect(helps.out).toContain(
      "It cannot do this by itself:\n  - A repository\nOnce that is seen to: console agent move mira --to cloud\n",
    );
    const same = "--to cloud --environment env_1 --driver codex-cloud";
    expect((await named({ stands: "help", needs: ["A repository"] }, same)).keys).toEqual([names]);
    // Another way is another asking, and another product is said to the console too.
    expect((await named({ stands: "moved", movedAt: WHEN })).keys).toEqual([names, asks]);
    expect((await named({ to: "machine", stands: "ready" })).keys).toEqual([names, asks]);
    const other = "--to cloud --environment env_1 --driver claude-cloud";
    expect((await named({ stands: "ready" }, other)).keys).toEqual([names, asks]);
    // Nothing named is an asking, which the console leaves a ready account out of.
    expect((await named({ stands: "ready" }, "--to cloud")).keys).toEqual([asks]);
  });

  it("reads how it stands: what it needs a hand with, that it is ready, and what it brought", async () => {
    const says = async (move: Stands["move"]) =>
      (await consoleWith({ move }).cli("agent move mira")).out();
    expect(await says(null)).toBe("Nobody asks @mira to move.\n");
    const helps = await says({ stands: "help", needs: ["A token for the wiki"] });
    expect(helps).toContain("It cannot do this by itself:\n  - A token for the wiki");
    expect(helps).toContain("Once that is seen to: console agent move mira --to cloud");
    const ready = await says({
      stands: "ready",
      brought: ["notes, in notes/moved.md"],
      stays: ["a build cache"],
    });
    expect(ready).toContain("It is ready, and moves in a moment.");
    expect(ready).toContain("It brought:\n  - notes, in notes/moved.md");
    expect(ready).toContain("This stays behind:\n  - a build cache");
    expect(ready).not.toContain("--now");
    const again = await says({ stands: "preparing", saidAt: WHEN, brought: ["notes"] });
    expect(again).toContain(
      "It worked on after it said that it is ready, and looks again before it goes: nothing was looked at since ",
    );
    expect(again).toContain("--now");
    const moved = await says({ stands: "moved", movedAt: WHEN, needs: ["Rights to push"] });
    expect(moved).toContain("Asked for, and nobody saw to it before it moved:\n  - Rights to push");
    expect(await says({ stands: "ready", waits: ["place"] })).toContain(
      "moves by itself once nothing is missing there",
    );
    expect(await says({ stands: "moved", movedAt: WHEN })).toContain("@mira moved to");
  });

  it("calls it off", async () => {
    const { calls, cli } = consoleWith();
    await cli("agent move mira --off");
    expect(changes(calls)).toEqual([[`DELETE ${AT}/move`, undefined]]);
  });

  it("moves it at once with --now, driver, place and runner in one change", async () => {
    const { calls, cli } = consoleWith({
      settings: { driver: "codex", cloud: { repository: "acme/desk-mira" } },
    });
    const { out } = await cli("agent move mira --to cloud --environment env_1 --now");
    expect(changes(calls)).toEqual([
      [
        `PATCH ${AT}/settings`,
        {
          settings: {
            runs: "hosted",
            driver: "codex-cloud",
            cloud: { repository: "acme/desk-mira", environment: "env_1" },
          },
          revision: 4,
        },
      ],
    ]);
    expect(out().split("\n")[0]).toBe(
      "@mira works in its product's cloud, run by this console, with the driver codex-cloud. The runner it leaves ends once no turn is under way, and what the account had not brought along stays there.",
    );
  });

  it("moves nobody at once where something is needed first, and says each", async () => {
    const { calls, cli } = consoleWith({ settings: { driver: "codex" }, up: false, signIn: "out" });
    const { err } = await cli("agent move mira --to cloud --now", { exit: EXIT.failed });
    expect(err()).toContain(
      "@mira was not moved to its product's cloud: something is needed first.",
    );
    expect(err().match(/^ {2}- /gm)).toHaveLength(3);
    expect(err()).toContain("--environment");
    expect(changes(calls)).toEqual([]);
  });

  it("changes the place and the product alone of one that is there already", async () => {
    const hosted = {
      driver: "codex-cloud",
      runs: "hosted",
      cloud: { environment: "env_1", repository: "acme/desk-mira" },
    };
    const { calls, cli } = consoleWith({ settings: hosted });
    const { out } = await cli("agent move mira --to cloud --environment env_2");
    expect(changes(calls)).toHaveLength(1);
    expect(out()).toBe(
      "@mira works there already: in its product's cloud, run by this console, with the driver codex-cloud. Changed: cloud.environment env_2. Its runner goes on with that between two turns, within half a minute.\n",
    );
    const same = consoleWith({ settings: hosted });
    expect((await same.cli("agent move mira --to cloud")).out()).toContain(
      "Nothing of it changes.",
    );
  });

  it("answers with --json the move, and whether it was made", async () => {
    const { cli } = consoleWith({ driver: "claude-cloud" });
    const { out } = await cli("agent move mira --to cloud --session session_01 --json");
    expect(JSON.parse(out())).toMatchObject({
      handle: "mira",
      move: { to: "cloud", stands: "preparing" },
      moved: false,
    });
    const now = await cli("agent move mira --to cloud --session session_01 --now --json");
    expect(JSON.parse(now.out())).toEqual({ handle: "mira", move: null, moved: true });
  });

  it("refuses words that move nobody: no place, a product with no cloud, a place on a machine", async () => {
    const { refuses } = consoleWith({ settings: { driver: "acp" } });
    await refuses("agent move mira --now", "--to cloud|machine");
    await refuses("agent move mira --to mars", "--to cloud|machine");
    await refuses("agent move mira --to cloud --off", "--to cloud|machine");
    await refuses("agent move mira --to cloud", "acp works on a machine alone");
    await refuses(
      "agent move mira --to cloud --driver codex-cloud --repository nothing",
      "cloud.repository",
    );
    await refuses("agent move mira --to machine --session session_01", "a move to a machine takes");
  });

  it("leaves getting ready to the account itself", async () => {
    const { calls, cli } = consoleWith();
    const { err } = await cli("agent move mira --ready", { exit: EXIT.failed });
    expect(err()).toContain("Only the account itself gets ready");
    expect(changes(calls)).toEqual([]);
  });
});

describe("a command older than the console it asks", () => {
  it("names what it did not read of the place, so that a move does not clear it", async () => {
    const { calls, cli } = consoleWith({
      settings: { driver: "codex", cloud: { repository: "acme/desk-mira", region: "north" } },
    });
    await cli("agent move mira --to cloud --environment env_1 --now");
    expect(changes(calls)).toEqual([
      [
        `PATCH ${AT}/settings`,
        {
          settings: {
            runs: "hosted",
            driver: "codex-cloud",
            cloud: { repository: "acme/desk-mira", environment: "env_1" },
          },
          revision: 4,
          notRead: ["cloud.region"],
        },
      ],
    ]);
  });
});

describe("a supervisor who moves an account back to a machine", () => {
  const hosted = { driver: "codex-cloud", runs: "hosted", cloud: { environment: "env_1" } };

  it("asks it the same way, and says that no runner stands by there", async () => {
    const { calls, cli } = consoleWith({
      settings: hosted,
      move: { to: "machine", driver: "codex", waits: ["machine"] },
    });
    const { out } = await cli("agent move mira --to machine");
    expect(changes(calls)).toEqual([[`PUT ${AT}/move`, { to: "machine" }]]);
    expect(out()).toContain("console agent invite mira");
  });

  it("moves it at once and keeps where it worked there, for the way back", async () => {
    const { calls, cli } = consoleWith({ settings: hosted, up: false, signIn: null });
    const { out } = await cli("agent move mira --to machine --now");
    expect(changes(calls)).toEqual([
      [`PATCH ${AT}/settings`, { settings: { runs: "machine", driver: "codex" }, revision: 4 }],
    ]);
    expect(out()).toContain("@mira works on a machine, with the driver codex.");
    // A machine's own runner speaks to a product in the cloud, and needs nothing of the console.
    const there = consoleWith({ settings: hosted, up: false, signIn: null });
    expect(
      (await there.cli("agent move mira --to machine --driver codex-cloud --now")).out(),
    ).toContain("in its product's cloud, run by the runner of a machine");
  });

  it("moves none that has no login, before an administrator gave it one (ADR-0393)", async () => {
    const { calls, cli } = consoleWith({ login: "@mira", settings: hosted });
    const { err } = await cli("agent move mira --to machine --now", { exit: EXIT.failed });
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
      real: (path: string) => path,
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
  const PREPARED = "PUT /api/v1/agents/me/move/prepared";
  const look = async (io: Partial<CliIo>) =>
    (
      await consoleWith({ settings: { driver: "claude" } }, itself).cli(
        "agent move me --prepare",
        io,
      )
    ).out();
  const login = (url: string, over: Partial<Credentials["logins"][number]> = {}) => ({
    url,
    token: "b".repeat(32),
    account: "acme-mira",
    agent: undefined,
    since: WHEN,
    ...over,
  });
  /** The command signed in at home, and at these beside it. */
  const signedIn = (...others: string[]) => ({
    env: {},
    store: memoryStore({
      default: ORIGIN,
      logins: [
        login(ORIGIN, { token: "a".repeat(32), self: true }),
        ...others.map((url) => login(url)),
      ],
    }).store,
  });

  it("says what is left to do: work at no remote, files git leaves out, its product's memory, its jobs", async () => {
    const { calls, cli } = consoleWith({ settings: { driver: "claude" } }, itself);
    const { io, asked } = machineWith(
      {
        [`-C ${DESK}/work/acme-web log --branches`]: "abc1234\ndef5678\n",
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
        "/Users/mira/.claude/skills/wiki/SKILL.md": "",
        "/Users/mira/.codex/skills/.system/kept/SKILL.md": "",
      },
    );
    const { out } = await cli("agent move me --prepare", io);
    expect(out()).toMatch(/^You move to your product's cloud, asked by .*\. Get ready:\n/);
    expect(out()).toContain(
      "- work that is at no remote (1 file not committed, 1 stash; work/acme-web/: 2 commits not pushed). Commit and push it",
    );
    expect(out()).toContain("- files git leaves out (work/plan.md, notes.local). A secret goes");
    expect(out()).toContain("(~/.claude/projects/-Users-mira-desk/memory)");
    expect(out()).toContain("- what was added to your product here (~/.claude/skills/wiki)");
    expect(out()).toContain("- jobs your runner runs (nightly). None runs there.");
    // Its desk is at no host its product checks it out from.
    expect(out()).toContain("- your desk has no repository at GitHub");
    expect(out()).toContain("console agent move me --ready --brought");
    expect(changes(calls)).toEqual([]);
    // No program of a checkout's configuration is run for it, and nothing but looks is asked of git.
    expect(asked.some((words) => / (push|commit|fetch|add|clean)\b/.test(words))).toBe(false);
  });

  it("does by itself what a command can: names the desk's repository, and keeps its sign-ins at other consoles", async () => {
    const other = "https://other.example:8443";
    const name = "console.other.example_8443";
    const secret = { name, setAt: WHEN, seeded: false, expiresOn: null, host: null };
    const { fetch, calls } = consoleWith({ settings: { driver: "codex" } }, itself);
    const { io } = machineWith({ "remote.origin.url": "git@github.com:acme/desk-mira.git\n" });
    const { out } = await cliAt(
      async (url, init) =>
        url.includes(`/secrets/${name}`)
          ? new Response(JSON.stringify(secret), {
              status: 200,
              headers: { "content-type": "application/json" },
            })
          : fetch(url, init),
      "agent move me --prepare",
      { ...io, ...signedIn(other, "http://localhost:3000") },
    );
    expect(out()).toContain("Done: acme/desk-mira is named as your desk's repository");
    expect(out()).toContain("Done: your sign-ins at other.example:8443 are in your store");
    expect(out()).toContain(
      "Not in your store, so you sign in there anew: localhost:3000 (its address is not https)",
    );
    expect(out()).not.toContain("b".repeat(32));
    expect(changes(calls)).toEqual([
      [
        "PATCH /api/v1/agents/me/settings",
        { settings: { cloud: { repository: "acme/desk-mira" } }, revision: 4 },
      ],
    ]);
  });

  it("goes on where its store takes no more: says which sign-in stays and why, and asks for a hand without a look at it", async () => {
    const OTHER = "https://other.example";
    const why = "other.example (The account keeps as many secrets as one may)";
    const { io } = machineWith({});
    const run = async (line: string | string[]) => {
      const { calls, cli } = consoleWith({ settings: { driver: "claude" }, kept: FULL }, itself);
      const { out } = await cli(line, { ...io, ...signedIn(OTHER) });
      const said = calls.find(({ key }) => key === PREPARED)?.body;
      return { out: out(), said, keys: calls.map(({ key }) => key) };
    };
    const looked = await run("agent move me --prepare");
    expect(looked.out).toContain(`Not in your store, so you sign in there anew: ${why}`);
    expect(looked.out).not.toContain("Done: your sign-ins");
    const stays = [`Sign-ins that are not in its store: ${why}`];
    expect((await run("agent move me --ready")).said).toEqual({ needs: [], brought: [], stays });
    const asks = await run(["agent", "move", "me", "--needs", "Room in my store"]);
    expect(asks.said).toEqual({ needs: ["Room in my store"], brought: [], stays: [] });
    expect(asks.keys.filter((key) => key.includes("secrets"))).toEqual([]);
  });

  it("names no more consoles than a line holds, of those its store has now and of those it has not", async () => {
    const { io } = machineWith({});
    const many = Array.from({ length: 30 }, (_, at) => `https://one-of-many-${at}.example`);
    for (const [kept, list, begins] of [
      [undefined, "brought", "Its sign-ins at "],
      [FULL, "stays", "Sign-ins that are not in its store: "],
    ] as const) {
      const { calls, fetch } = consoleWith({ settings: { driver: "claude" } }, itself);
      const store = async () =>
        new Response(JSON.stringify(kept?.body ?? SECRET), {
          status: kept?.status ?? 200,
          headers: { "content-type": "application/json" },
        });
      await cliAt(
        (url, init) => (url.includes("/secrets/") ? store() : fetch(url, init)),
        "agent move me --ready",
        { ...io, ...signedIn(...many) },
      );
      const said = calls.find(({ key }) => key === PREPARED)?.body;
      const { success, data } = restAgentMovePreparedInputSchema.safeParse(said);
      expect(success, list).toBe(true);
      expect(data?.[list]).toEqual([expect.stringMatching(new RegExp(`^${begins}.* and more$`))]);
    }
  });

  it("says that it left the sign-ins of a folder that keeps those of more accounts than its own", async () => {
    const { calls, cli } = consoleWith({ settings: { driver: "claude" } }, itself);
    const { io } = machineWith({});
    const { store } = memoryStore({
      default: ORIGIN,
      logins: [
        login(ORIGIN, { token: "a".repeat(32), self: true }),
        login(ORIGIN, { token: "c".repeat(32), account: "acme-ann" }),
        login("https://other.example"),
      ],
    });
    const at = { ...io, env: {}, store };
    const { out } = await cli("agent move me --prepare --account acme-mira", at);
    const why = "other.example (this folder keeps the sign-ins of more accounts than one)";
    expect(out()).toContain(`Not in your store, so you sign in there anew: ${why}`);
    await cli("agent move me --ready --account acme-mira", at);
    expect(changes(calls)).toEqual([
      [PREPARED, { needs: [], brought: [], stays: [`Sign-ins that are not in its store: ${why}`] }],
    ]);
  });

  it("has twenty lines of its own of each, beside what the command adds", async () => {
    const { calls, cli, refuses } = consoleWith({ settings: { driver: "claude" } }, itself);
    const { io } = machineWith({});
    const at = { ...io, ...signedIn("https://other.example") };
    const notes = (many: number) =>
      Array.from({ length: many }, (_, one) => ["--brought", `note ${one}`]).flat();
    await cli(["agent", "move", "me", "--ready", ...notes(20)], at);
    const said = calls.find(({ key }) => key === PREPARED)?.body;
    expect(restAgentMovePreparedInputSchema.safeParse(said).success).toBe(true);
    expect(said).toMatchObject({
      brought: [
        "Its sign-ins at other.example, in its secret store: the command finds them there",
        ...Array.from({ length: 20 }, (_, one) => `note ${one}`),
      ],
    });
    await refuses(
      ["agent", "move", "me", "--ready", ...notes(21)],
      "--brought is said 20 times at the most",
      at,
    );
  });

  it("changes nothing where nobody asked it to move: neither its store nor its settings", async () => {
    const { calls, cli } = consoleWith({ settings: { driver: "codex" }, move: null }, itself);
    const { io } = machineWith({ "remote.origin.url": "git@github.com:acme/desk-mira.git\n" });
    const { out } = await cli("agent move me --prepare", {
      ...io,
      ...signedIn("https://other.example"),
    });
    expect(changes(calls)).toEqual([]);
    expect(out()).not.toContain("Done:");
    expect(out()).toContain(
      "Done by this command once you are asked: acme/desk-mira is named as your desk's repository, and your sign-ins at other.example go into your store.",
    );
  });

  it("looks where nobody asked it to move, and says so", async () => {
    const { cli } = consoleWith({ settings: { driver: "claude" }, move: null }, itself);
    const { io } = machineWith({});
    const { out } = await cli("agent move me --prepare", io);
    expect(out()).toMatch(/^Nobody asks you to move\./);
    expect(out()).not.toContain("--ready");
  });

  it("says that it is ready, with what it brought and what is there still by its look", async () => {
    const { calls, cli } = consoleWith(
      { settings: { driver: "claude" }, move: { stands: "ready" } },
      itself,
    );
    const { io } = machineWith({}, ["/Users/mira/.claude/projects/-Users-mira-desk/memory"]);
    const { out } = await cli(
      ["agent", "move", "me", "--ready", "--brought", "notes, in notes/a.md", "--stays", "a cache"],
      io,
    );
    expect(changes(calls)).toEqual([
      [
        PREPARED,
        {
          needs: [],
          brought: ["notes, in notes/a.md"],
          stays: [
            "a cache",
            "Still there: what its product remembers (~/.claude/projects/-Users-mira-desk/memory)",
          ],
        },
      ],
    ]);
    expect(out()).toContain("the console moves you once this turn is over: end it now");
  });

  it("is not ready while work is at no remote, unless it leaves that behind and says so", async () => {
    const { calls, cli } = consoleWith(
      { settings: { driver: "claude" }, move: { stands: "ready", waits: ["place"] } },
      itself,
    );
    const { io } = machineWith({ [`-C ${DESK}/. status`]: " M AGENTS.md\n" });
    const { err } = await cli("agent move me --ready", { ...io, exit: EXIT.failed });
    expect(err()).toContain("work is at no remote (1 file not committed)");
    expect(changes(calls)).toEqual([]);
    const { out } = await cli("agent move me --ready --anyway", io);
    expect(changes(calls)).toEqual([
      [
        PREPARED,
        {
          needs: [],
          brought: [],
          stays: ["At no remote: 1 file not committed"],
        },
      ],
    ]);
    // What it does in the rest of that turn would be asked about before it goes.
    expect(out()).toContain("End this turn now. What you work on after that is asked about");
  });

  it("is not ready where its work was not looked at, or not all of it, and names that among what stays", async () => {
    const files = { [`${DESK}/work/acme-web/.git/HEAD`]: "" };
    const { io } = machineWith({ [`-C ${DESK}/work/acme-web `]: REFUSED }, [], files);
    const nowhere = { ...io, runner: { cwd: "/Users/mira" } as RunnerHost };
    for (const [at, says, stays] of [
      [io, "not looked at: work/acme-web/.", "Not looked at: work/acme-web/"],
      [nowhere, "in no desk, and nothing was looked at", "Not looked at: its whole desk"],
    ] as const) {
      const { calls, cli } = consoleWith({ settings: { driver: "claude" } }, itself);
      const { err } = await cli("agent move me --ready", { ...at, exit: EXIT.failed });
      expect(err()).toContain(says);
      expect(changes(calls)).toEqual([]);
      await cli("agent move me --ready --anyway", at);
      expect(changes(calls)).toEqual([[PREPARED, { needs: [], brought: [], stays: [stays] }]]);
    }
  });

  it("keeps what it said before whatever it says next, but for what it names again", async () => {
    const before = {
      brought: [
        "Its sign-ins at old.example, in its secret store: the command finds them there",
        "The notes: the branch move/notes of work/app",
        "A plan",
      ],
      stays: [
        "A cache: made again",
        "Still there: files git leaves out (x)",
        "At no remote: work/old/: 1 stash",
        "Not looked at: work/",
      ],
    };
    const { io } = machineWith({});
    const run = async (move: Partial<RestAgentMove>, ...of: string[]) => {
      const { calls, cli } = consoleWith(
        { settings: { driver: "claude" }, move: { ...before, ...move } },
        itself,
      );
      const { out } = await cli(["agent", "move", "me", ...of], io);
      return { out: out(), said: calls.find(({ key }) => key === PREPARED)?.body };
    };
    const [notes, plan, cache] = [before.brought[1], before.brought[2], before.stays[0]];
    // However it stands: it gets ready first or again, is ready already, or asked for a hand.
    for (const move of [
      { stands: "preparing" },
      { stands: "preparing", saidAt: WHEN },
      { stands: "ready", saidAt: WHEN },
      { stands: "help", saidAt: WHEN, needs: ["A token"] },
    ]) {
      const { out } = await run(move, "--prepare");
      expect(out).toContain(
        `What you said before stands, and goes along with what you say next. A thing said again by its words before the colon takes the place of that:\n  - brought: ${notes}\n  - brought: ${plan}\n  - stays: ${cache}\n`,
      );
      expect(out).not.toMatch(/old\.example|work\/old/);
      const stands = { brought: [notes, plan], stays: [cache] };
      expect((await run(move, "--ready")).said).toEqual({ needs: [], ...stands });
      // An asking for a hand looks at nothing: what was found before stands as well.
      expect((await run(move, "--needs", "Rights")).said).toEqual({
        needs: ["Rights"],
        brought: [before.brought[0], notes, plan],
        stays: [cache, ...before.stays.slice(1)],
      });
    }
    const pushed = "the notes: on main by now";
    const [again, more] = [
      ["--ready", "--brought", pushed, "--stays", "A plan"],
      ["--ready", "--brought", "A sketch: draft.md"],
    ];
    const ready = { stands: "ready", saidAt: WHEN };
    expect((await run(ready, ...again)).said).toEqual({
      needs: [],
      brought: [pushed],
      stays: [cache, "A plan"],
    });
    const added = await run(ready, ...more);
    expect(added.said).toMatchObject({ brought: [notes, plan, "A sketch: draft.md"] });
    // The answer says what stands, as the console has it then.
    expect(added.out).toContain(`\nSo it stands:\n  - brought: ${before.brought[0]}\n`);
  });

  it("says how to put it together where what stands and what it adds is more than the console takes", async () => {
    const brought = Array.from({ length: 20 }, (_, at) => `Note ${at}: notes/${at}.md`);
    const { calls, cli } = consoleWith(
      { settings: { driver: "claude" }, move: { brought } },
      itself,
    );
    const { io } = machineWith({});
    const ready = ["agent", "move", "me", "--ready", "--brought"];
    const { err } = await cli([...ready, "One more"], { ...io, exit: EXIT.failed });
    expect(err()).toContain("That makes 21 lines of --brought with what you said before, and 20");
    expect(changes(calls)).toEqual([]);
    await cli([...ready, "Note 3: notes/3.md, and one more"], io);
    expect(changes(calls)).toHaveLength(1);
  });

  it("says in its own lines nothing the console refuses, whatever a file is called and however long they are", async () => {
    const says = async (...files: string[]) => {
      const { calls, cli } = consoleWith({ settings: { driver: "claude" } }, itself);
      const { io } = machineWith({
        [`-C ${DESK}/. -c core.quotePath=false status`]: files.map((one) => `!! ${one}\n`).join(""),
      });
      await cli("agent move me --ready", io);
      const said = calls.find(({ key }) => key === PREPARED)?.body;
      const { success, data } = restAgentMovePreparedInputSchema.safeParse(said);
      expect(success, JSON.stringify(said)).toBe(true);
      return data?.stays ?? [];
    };
    expect(await says("a\u200bb.local", '"c\\td.local"', "\u202ee.local")).toEqual([
      "Still there: files git leaves out (ab.local, cd.local, e.local)",
    ]);
    // Wherever the end falls: within an emoji of several, say.
    for (let at = 0; at < 12; at += 1) {
      const [line = "", ...others] = await says(
        `${"x".repeat(420 + at)}${"👍🏽".repeat(20)}.local`,
      );
      expect(others).toEqual([]);
      expect(line).toMatch(/(?:x|👍🏽) and more$/u);
    }
  });

  it("asks for a hand with all of it at once", async () => {
    const { calls, cli } = consoleWith({ move: { stands: "help" } }, itself);
    const { io } = machineWith({});
    const { out } = await cli(
      ["agent", "move", "me", "--needs", "A repository", "--needs", "A token"],
      io,
    );
    expect(changes(calls)).toEqual([
      [PREPARED, { needs: ["A repository", "A token"], brought: [], stays: [] }],
    ]);
    expect(out()).toContain("was told. You are woken once it is seen to");
    expect(out()).not.toContain("So it stands");
  });

  it("is told where it runs by its supervisors alone, and one thing at a time", async () => {
    const { calls, cli, refuses } = consoleWith({ settings: { driver: "claude" } }, itself);
    const { io } = machineWith({});
    const { err } = await cli("agent move me --to cloud", { ...io, exit: EXIT.failed });
    expect(err()).toContain("Where an account runs is for a supervisor of it to say");
    await refuses("agent move me --prepare --ready", "One at a time", io);
    await refuses(["agent", "move", "me", "--ready", "--needs", "A token"], "One at a time", io);
    await refuses(["agent", "move", "me", "--brought", "notes"], "One at a time", io);
    expect(changes(calls)).toEqual([]);
  });

  it("finds a checkout wherever it stands under work/, however much else is there", async () => {
    const deep = `${DESK}/work/clients/acme/site`;
    const files = Object.fromEntries([
      ...Array.from({ length: 400 }, (_, at) => [`${DESK}/work/drafts/${at}.md`, ""]),
      [`${deep}/.git`, "gitdir: elsewhere"],
      // What a program put there is nobody's checkout.
      [`${DESK}/work/node_modules/thing/.git/HEAD`, ""],
    ]);
    const { io, asked } = machineWith({ [`-C ${deep} status`]: "?? new.ts\n" }, [], files);
    const said = await look(io);
    expect(said).toContain("(work/clients/acme/site/: 1 file not committed)");
    // It looked at the desk alone, and says so.
    expect(said).toContain("- Only your desk was looked at");
    expect(asked.some((words) => words.includes("node_modules"))).toBe(false);
  });

  it("looks at the whole desk from any folder in it, and says that it looked at none where it stands in none", async () => {
    const files = { [`${DESK}/work/acme-web/.git/HEAD`]: "" };
    const { io } = machineWith({ [`-C ${DESK}/. status`]: " M AGENTS.md\n" }, [], files);
    for (const cwd of [`${DESK}/records`, `${DESK}/work/acme-web/src`]) {
      const said = await look({ ...io, runner: { cwd } as RunnerHost });
      expect(said).toContain("- work that is at no remote (1 file not committed)");
      expect(said).not.toContain("This folder is in no desk");
    }
    const away = await look({ ...io, runner: { cwd: "/Users/mira" } as RunnerHost });
    expect(away).toContain("This folder is in no desk, and nothing was looked at");
  });

  it("never says none of what it could not look through: an answer cut short, a checkout git does not read", async () => {
    // The command keeps the end of what a program says: the first line of so much is half a line.
    const long = `lf-a-line\n${" M a.ts\n".repeat(140_000)}`.slice(-1024 * 1024);
    const cut = machineWith({ [`-C ${DESK}/. status`]: long });
    expect(await look(cut.io)).toMatch(/\(more than \d+ files not committed\)/);
    const files = { [`${DESK}/work/acme-web/.git/HEAD`]: "" };
    const refused = { [`-C ${DESK}/work/acme-web `]: REFUSED };
    expect(await look(machineWith(refused, [], files).io)).toContain(
      "- work that is at no remote (not looked at: work/acme-web/)",
    );
    const beside = { ...refused, [`-C ${DESK}/. stash`]: "aaa1111\n" };
    expect(await look(machineWith(beside, [], files).io)).toContain(
      "(1 stash; not looked at: work/acme-web/)",
    );
    // With `--json`, by the names its answer is documented to have.
    const { cli } = consoleWith({ settings: { driver: "claude" } }, itself);
    const { out } = await cli("agent move me --prepare --json", machineWith(beside, [], files).io);
    const { left } = JSON.parse(out()) as { left: readonly { what: string }[] };
    expect(Object.keys(left.find(({ what }) => what === "work") ?? {})).toEqual(
      COMPOSED_ANSWERS["console agent move --prepare, one of left"].map((key) =>
        key.replace("?", ""),
      ),
    );
  });

  it("reads a checkout that has no commit yet by what is in it", async () => {
    const files = { [`${DESK}/work/new/.git/HEAD`]: "" };
    const at = `-C ${DESK}/work/new`;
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
    const { out } = await cli("agent move me --prepare", { ...io, machine });
    expect(out()).toContain("- work that is at no remote (not looked at: the desk itself)");
    expect(out()).toContain("- files git leaves out (not looked at: the desk itself)");
  });
});
