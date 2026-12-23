import { afterEach, describe, expect, it, vi } from "vitest";
import { EXIT, runCli } from "./cli.js";
import {
  BOB,
  COMMENT,
  DECISION,
  LISTING,
  ME,
  MOUNT,
  PERSON,
  RULES,
  RUN,
  TASK,
  WHEN,
} from "./testing/board.js";
import {
  accounts,
  fakeConsole,
  harness,
  IN,
  MISSING,
  OPEN_RUNS,
  ORIGIN,
  SIGNED_IN,
} from "./testing/cli.js";

describe("the plugins on the command line (ADR-0049, ADR-0053)", () => {
  const AT = "/api/v1/plugins/hello";
  const PLUGIN = {
    key: "hello",
    name: { en: "Hello", ko: "헬로" },
    description: { en: "Greetings kept as records: who greeted whom." },
    agentNote: { en: "Keeps greetings as records; greet someone with greet." },
    version: "0.1.0",
    console: null,
    state: "enabled",
    problems: [],
    roles: ["greeter"],
    declaredRoles: [
      { key: "greeter", name: { en: "Greeter" }, description: { en: "Greets." }, follows: null },
    ],
    defaultRole: "greeter",
    menu: null,
    pages: [],
    widgets: [],
    board: null,
    boardNeeds: "optional",
    capabilities: ["files"],
    optionalCapabilities: [],
    consent: null,
    projects: null,
    requires: {},
    dataVersion: 1,
    enabledAt: WHEN,
  };
  const GREET = {
    name: "greet",
    kind: "command",
    about: "Greets someone, and keeps the greeting as a record.",
    args: {
      to: { type: "text", about: "who is greeted", optional: false, positional: true, max: 80 },
      text: { type: "text", about: "the words", optional: true, positional: false, max: 200 },
      loud: { type: "boolean", optional: true, positional: false },
    },
    roles: ["greeter"],
  };
  const LATEST = {
    name: "latest",
    kind: "query",
    about: "The latest greetings, newest first.",
    args: {
      limit: { type: "number", optional: true, positional: false, integer: true, min: 1, max: 50 },
    },
    roles: ["greeter"],
  };
  const SETTING = {
    key: "greeting",
    type: "text",
    name: { en: "Greeting" },
    description: null,
    required: false,
    default: "Hello",
    min: null,
    max: 40,
    options: null,
    of: null,
    group: null,
    set: true,
    value: "Hi",
    setAt: null,
    expiresAt: null,
    source: null,
    hosts: null,
    use: null,
    keyed: null,
    keys: null,
  };
  const SECRET = {
    ...SETTING,
    key: "token",
    type: "secret",
    name: { en: "Token" },
    default: null,
    max: null,
    set: false,
    value: null,
  };
  const DETAIL = {
    ...PLUGIN,
    operations: [GREET, LATEST],
    skills: `${AT}/skills`,
    boardDefaults: {
      key: "hello-board",
      name: { en: "Hello board" },
      description: { en: "" },
      color: null,
      glyph: null,
    },
    settings: [SETTING, SECRET],
    settingGroups: [],
    grants: null,
    events: `${AT}/events`,
    needsTimeZone: false,
    keeps: [],
    jobs: [],
  };
  const RECORD = {
    id: "0199c4d8-0000-7000-8000-000000000090",
    collection: "greetings",
    project: null,
    owner: BOB.id,
    data: { to: "world", text: "Hi, world!", by: "bob" },
    version: 1,
    createdAt: WHEN,
    updatedAt: WHEN,
    createdBy: BOB.id,
    updatedBy: BOB.id,
    archivedAt: null,
  };
  const INVOKED = {
    kind: "command",
    text: `Hi, world! (kept as ${RECORD.id})`,
    data: RECORD,
    waiting: null,
    project: null,
  };
  const GRANT = {
    id: "0199c4d8-0000-7000-8000-0000000000b0",
    role: "greeter",
    person: { id: BOB.id, login: "bob", name: null },
    project: null,
    everyone: false,
    plugin: null,
    team: null,
    createdAt: WHEN,
  };

  it("lists the plugins one may use, one plugin with its commands, and one command in full", async () => {
    const { fetch } = fakeConsole({
      "GET /api/v1/plugins": { body: { items: [PLUGIN], sql: false } },
      [`GET ${AT}`]: { body: DETAIL },
      "GET /api/v1/me": { body: ME },
    });
    const h = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugins"], h.io)).toBe(EXIT.ok);
    expect(h.out()).toContain("hello  Hello 0.1.0  enabled  roles: greeter");
    expect(h.out()).toContain("One plugin, with its commands: console plugin <key>.");
    const one = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello"], one.io)).toBe(EXIT.ok);
    expect(one.out()).toContain("hello: Hello 0.1.0, enabled");
    expect(one.out()).toContain("For agents: Keeps greetings as records");
    expect(one.out()).toContain("Your roles in it: greeter.");
    expect(one.out()).toContain(
      "Board project: none yet. enable --board new makes hello-board (Hello board).",
    );
    // The listing, which an agent reads whole at every first use, shows the positionals and the
    // required flags and folds the rest into [options]; help <command> has them all.
    expect(one.out()).toContain("  console plugin hello greet <to> [options]");
    expect(one.out()).not.toContain("greet <to> [--text <text>] [--loud]");
    expect(one.out()).toContain(
      "One in full, with every option: console plugin hello help <command>.",
    );
    expect(one.out()).toContain("[query] The latest greetings, newest first.");
    expect(one.out()).toContain("console plugin hello skills lists them");
    expect(one.out()).toContain('  greeting (text): "Hi"  Greeting');
    expect(one.out()).toContain("  token (secret): not set  Token");
    const help = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "help", "greet"], help.io)).toBe(EXIT.ok);
    expect(help.out()).toContain("console plugin hello greet <to> [--text <text>] [--loud]");
    expect(help.out()).toContain("A command. Greets someone");
    expect(help.out()).toContain("  <to>  text, up to 80 characters: who is greeted");
    expect(help.out()).toContain(
      "  [--text <text>]  text, up to 200 characters, optional: the words",
    );
    expect(help.out()).toContain("  [--loud]  true or false; the flag alone is true, optional");
    expect(help.out()).toContain("Roles: greeter");
    expect(help.out()).toContain("plugin.invalid_args: a word does not fit the definition");
    const every = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "help"], every.io)).toBe(EXIT.ok);
    expect(every.out()).toContain("console plugin hello latest [options]\n    [query] The latest");
    const unknown = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "help", "nothing"], unknown.io)).toBe(EXIT.usage);
    expect(unknown.err()).toContain("Not a command or a query of hello you may run: nothing.");
    // A plugin's name in the language the person chose, where the manifest has it.
    const korean = fakeConsole({
      "GET /api/v1/plugins": { body: { items: [PLUGIN], sql: false } },
      "GET /api/v1/me": { body: { ...ME, language: "ko" } },
    });
    const k = harness({ fetch: korean.fetch, env: SIGNED_IN });
    expect(await runCli(["plugins"], k.io)).toBe(EXIT.ok);
    expect(k.out()).toContain("hello  헬로 0.1.0  enabled");
    const nothing = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin"], nothing.io)).toBe(EXIT.usage);
    expect(nothing.err()).toContain("Say which plugin: console plugin <key>");
  });

  it("prints a plugin's jobs and the one that keeps failing, and nothing of them for a plugin without (ADR-0128)", async () => {
    const SINCE = "2026-10-08T02:18:00.000Z";
    const PROBLEM =
      "the job match has failed since 2026-10-08T02:18:00Z: plugin.failed among its events says why";
    const JOBS = [
      {
        name: "match",
        every: "P1D",
        at: "02:18",
        lastRunAt: WHEN,
        lastOutcome: "failed",
        nextAt: "2026-10-10T02:18:00.000Z",
        failedSince: SINCE,
      },
      {
        name: "rotate",
        every: "PT1H",
        at: null,
        lastRunAt: WHEN,
        lastOutcome: "ok",
        nextAt: "2026-10-09T11:00:00.000Z",
        failedSince: null,
      },
      {
        name: "sweep",
        every: "PT5M",
        at: null,
        lastRunAt: null,
        lastOutcome: null,
        nextAt: null,
        failedSince: null,
      },
    ];
    const now = fakeConsole({
      "GET /api/v1/plugins": { body: { items: [{ ...PLUGIN, problems: [PROBLEM] }], sql: false } },
      [`GET ${AT}`]: { body: { ...DETAIL, problems: [PROBLEM], jobs: JOBS } },
      "GET /api/v1/me": { body: ME },
    });
    const listed = harness({ fetch: now.fetch, env: SIGNED_IN });
    expect(await runCli(["plugins"], listed.io)).toBe(EXIT.ok);
    expect(listed.out()).toContain(
      `hello  Hello 0.1.0  enabled  roles: greeter  problems: ${PROBLEM}`,
    );
    const one = harness({ fetch: now.fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello"], one.io)).toBe(EXIT.ok);
    expect(one.out()).toContain(`problems: ${PROBLEM}`);
    expect(one.out()).toContain(
      [
        "Jobs (what went wrong in one: console plugin hello events --kind plugin.failed):",
        `  match  every P1D at 02:18  last run ${WHEN}: failed, failing since ${SINCE}  next: 2026-10-10T02:18:00.000Z`,
        `  rotate  every PT1H  last run ${WHEN}: ok  next: 2026-10-09T11:00:00.000Z`,
        "  sweep  every PT5M  has not run yet  next: not scheduled",
        "",
        "Settings:",
      ].join("\n"),
    );
    // A plugin that declares none has none to print, whether the console names an empty list
    // or none: no empty block.
    for (const before of [DETAIL, { ...DETAIL, jobs: [] }]) {
      const old = fakeConsole({ [`GET ${AT}`]: { body: before }, "GET /api/v1/me": { body: ME } });
      const was = harness({ fetch: old.fetch, env: SIGNED_IN });
      expect(await runCli(["plugin", "hello"], was.io)).toBe(EXIT.ok);
      expect(was.out()).toContain("hello: Hello 0.1.0, enabled");
      expect(was.out()).not.toContain("Jobs");
      expect(was.out()).not.toContain("problems:");
      expect(was.out()).toContain(
        "console plugin hello skills lists them; console plugin hello skill <path> reads one. Read the one that fits before the first command.\n\nSettings:",
      );
    }
  });

  it("reads a plugin's events, and the failures alone by kind (ADR-0128)", async () => {
    const event = (
      id: number,
      kind: string,
      data: Record<string, unknown>,
      actor: unknown = null,
    ) => ({
      id,
      kind,
      actor,
      agent: actor === null ? null : "Claude Code",
      projectId: null,
      taskId: null,
      decisionId: null,
      runId: null,
      documentId: null,
      via: null,
      goalId: null,
      plugin: "hello",
      data,
      createdAt: WHEN,
    });
    const FAILED = event(31, "plugin.failed", {
      key: "hello",
      problem: "the job match failed (plugin.failed)",
    });
    const COMMAND = event(
      30,
      "plugin.command",
      { command: "greet", outcome: "refused", code: "plugin.forbidden", durationMs: 12, args: {} },
      PERSON,
    );
    const ENABLED = event(29, "plugin.enabled", { key: "hello", capabilities: ["files"] }, PERSON);
    const { fetch, calls } = fakeConsole({
      [`GET ${AT}/events?limit=50&offset=0`]: {
        body: { items: [FAILED, COMMAND, ENABLED], more: false },
      },
      [`GET ${AT}/events?limit=1&offset=2&kind=plugin.failed`]: {
        body: { items: [FAILED], more: true },
      },
      "GET /api/v1/plugins/nothing/events?limit=50&offset=0": MISSING,
      [`GET ${AT}/events?limit=50&offset=0&kind=plugin.upgraded`]: {
        body: { items: [], more: false },
      },
    });
    const all = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "events"], all.io)).toBe(EXIT.ok);
    expect(all.out()).toBe(
      [
        `#31  ${WHEN}  plugin.failed  the console  the job match failed (plugin.failed)`,
        `#30  ${WHEN}  plugin.command  alice as Claude Code  greet refused (plugin.forbidden), 12 ms`,
        `#29  ${WHEN}  plugin.enabled  alice as Claude Code  {"key":"hello","capabilities":["files"]}`,
        "",
      ].join("\n"),
    );
    const failures = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        ["plugin", "hello", "events", "--kind", "plugin.failed", "--limit", "1", "--offset", "2"],
        failures.io,
      ),
    ).toBe(EXIT.ok);
    expect(failures.out()).toBe(
      `#31  ${WHEN}  plugin.failed  the console  the job match failed (plugin.failed)\n... more: --offset 3\n`,
    );
    expect(calls.at(-1)?.key).toBe(`GET ${AT}/events?limit=1&offset=2&kind=plugin.failed`);
    const none = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "events", "--kind", "plugin.upgraded"], none.io)).toBe(
      EXIT.ok,
    );
    // Nothing answered is nothing the caller may read: whether the plugin has events that are
    // not theirs, the console does not say, and neither does the command.
    expect(none.out()).toBe("No plugin.upgraded event of hello that you may read.\n");
    const beyond = fakeConsole({
      [`GET ${AT}/events?limit=50&offset=50`]: { body: { items: [], more: false } },
    });
    const far = harness({ fetch: beyond.fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "events", "--offset", "50"], far.io)).toBe(EXIT.ok);
    expect(far.out()).toBe("No event of hello that you may read, that far back.\n");
    // What is not asked right is said before the console is asked.
    for (const words of [
      ["--kind", "failed"],
      ["--kind", "Plugin.Failed"],
      ["--limit", "101"],
      ["--offset", "-1"],
      ["plugin.failed"],
    ]) {
      const bad = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(["plugin", "hello", "events", ...words], bad.io), words.join(" ")).toBe(
        EXIT.usage,
      );
    }
    // A plugin nobody may know of is the console's refusal, as for every read of it.
    const unknown = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "nothing", "events"], unknown.io)).toBe(EXIT.failed);
  });

  it("runs a command by the words as typed, which the console parses, and says when a decision waits", async () => {
    const { fetch, calls } = fakeConsole({
      [`POST ${AT}/invoke`]: [
        { body: INVOKED },
        { body: { ...INVOKED, text: "Requested.", waiting: DECISION.id, project: "hello-board" } },
        {
          status: 400,
          body: { error: { code: "plugin.invalid_args", message: "to is required" } },
        },
        { body: { ...INVOKED, kind: "query", text: "", data: [{ to: "moon" }] } },
        { body: INVOKED },
      ],
    });
    const h = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["plugin", "hello", "greet", "world", "--text", "Hi there", "--loud"], h.io),
    ).toBe(EXIT.ok);
    // The words go as typed, after the command's name; the project the directory works in goes with them.
    expect(calls[0]?.body).toEqual({
      argv: ["greet", "world", "--text", "Hi there", "--loud"],
      project: "web",
    });
    expect(h.out()).toBe(`${INVOKED.text}\n`);
    // A command that raised a decision: its id on a line of its own, and exit 3.
    const waiting = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "request", "--run", RUN.id], waiting.io)).toBe(
      EXIT.waiting,
    );
    expect(calls[1]?.body).toEqual({ argv: ["request"], project: "web", run: RUN.id });
    expect(waiting.out()).toContain("Requested.");
    expect(waiting.out()).toContain(`decision id: ${DECISION.id}`);
    expect(waiting.out()).toContain(
      `The decision waits for a person in the project hello-board: console decision ${DECISION.id} --wait 100`,
    );
    // The console's refusal, in its form, and exit 1.
    const refused = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "greet"], refused.io)).toBe(EXIT.failed);
    expect(refused.err()).toContain("plugin.invalid_args: to is required");
    // A query prints its answer as JSON; = binds a value too.
    const query = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "latest", "--limit=1"], query.io)).toBe(EXIT.ok);
    expect(calls[3]?.body).toEqual({ argv: ["latest", "--limit=1"], project: "web" });
    expect(JSON.parse(query.out())).toEqual([{ to: "moon" }]);
    // --json prints the whole answer, and is the command's own wherever it stands among the words.
    const asJson = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "greet", "world", "--json"], asJson.io)).toBe(EXIT.ok);
    expect(calls[4]?.body).toEqual({ argv: ["greet", "world"], project: "web" });
    expect(JSON.parse(asJson.out())).toEqual(INVOKED);
  });

  it("uploads a file first and sends its handle with the words, and saves a file a query answers", async () => {
    const HANDLE = {
      handle: "0199c4d8-0000-7000-8000-0000000000a0",
      name: "notes.txt",
      type: "text/plain",
      bytes: 5,
    };
    const { fetch, calls } = fakeConsole({
      [`POST ${AT}/files`]: { status: 201, body: HANDLE },
      [`POST ${AT}/invoke`]: [
        { body: INVOKED },
        { body: INVOKED },
        {
          body: {
            kind: "query",
            text: "",
            data: {
              file: {
                name: "report.csv",
                type: "text/csv",
                bytes: 3,
                base64: Buffer.from("a,b").toString("base64"),
              },
            },
            waiting: null,
            project: null,
          },
        },
      ],
    });
    const h = harness({
      fetch,
      env: SIGNED_IN,
      readBytes: async (path) => {
        expect(path).toBe("notes.txt");
        return new TextEncoder().encode("hello");
      },
    });
    expect(
      await runCli(["plugin", "hello", "attach", "--file", "notes.txt", "--note", "x"], h.io),
    ).toBe(EXIT.ok);
    expect(calls[0]?.key).toBe(`POST ${AT}/files`);
    expect(calls[0]?.init?.body).toBeInstanceOf(FormData);
    expect(calls[1]?.body).toEqual({
      argv: ["attach", "--note", "x"],
      files: [HANDLE.handle],
      project: "web",
    });
    // - reads the file from standard input.
    const stdin = harness({ fetch, env: SIGNED_IN, readStdin: async () => "from stdin" });
    expect(await runCli(["plugin", "hello", "attach", "-"], stdin.io)).toBe(EXIT.ok);
    expect(calls[3]?.body).toEqual({ argv: ["attach"], files: [HANDLE.handle], project: "web" });
    const both = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "attach", "-", "--file", "x"], both.io)).toBe(
      EXIT.usage,
    );
    // A query that answers a file: saved under its name, as console file saves one.
    const written: { path: string; name: string; bytes: number }[] = [];
    const saving = harness({
      fetch,
      env: SIGNED_IN,
      writeBytes: async (path, bytes, name) => {
        written.push({ path, name, bytes: bytes.byteLength });
        return `/work/${path}`;
      },
    });
    expect(await runCli(["plugin", "hello", "export"], saving.io)).toBe(EXIT.ok);
    expect(written).toEqual([{ path: "report.csv", name: "report.csv", bytes: 3 }]);
    expect(saving.out()).toBe("Saved report.csv (3 bytes, text/csv) at /work/report.csv\n");
  });

  it("reads a plugin's records, one record, and its versions", async () => {
    const where = new URLSearchParams({
      where: JSON.stringify({ to: "world", n: 3, done: true }),
      order: "-id",
      limit: "5",
    });
    const { fetch } = fakeConsole({
      [`GET ${AT}/records/greetings?${where}`]: {
        body: { items: [RECORD, { ...RECORD, archivedAt: WHEN }], after: "next-cursor" },
      },
      [`GET ${AT}/records/greetings?q=moon&project=web`]: { body: { items: [], after: null } },
      [`GET ${AT}/records/greetings/${RECORD.id}`]: { body: RECORD },
      [`GET ${AT}/records/greetings/${RECORD.id}/versions`]: {
        body: { items: [{ version: 1, data: RECORD.data, at: WHEN, by: BOB.id }] },
      },
    });
    const h = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        [
          "plugin",
          "hello",
          "records",
          "greetings",
          "--where",
          "to=world",
          "--where",
          "n=3",
          "--where",
          "done=true",
          "--order",
          "id:desc",
          "--limit",
          "5",
        ],
        h.io,
      ),
    ).toBe(EXIT.ok);
    expect(h.out()).toContain(
      `${RECORD.id}  v1  ${WHEN}  {"to":"world","text":"Hi, world!","by":"bob"}`,
    );
    expect(h.out()).toContain(`${RECORD.id}  v1  ${WHEN}  archived  {"to"`);
    expect(h.out()).toContain("More: --after next-cursor");
    // Words, and the project's records: the project is the command's own flag.
    const searched = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        ["plugin", "hello", "records", "greetings", "--search", "moon", "--project", "web"],
        searched.io,
      ),
    ).toBe(EXIT.ok);
    expect(searched.out()).toBe("No records.\n");
    // A second bare word is a record's id here, so the words of a search are one word: typed
    // without quotes, the second read a record and the search was dropped without a line
    // (ADR-0179).
    const bare = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        ["plugin", "hello", "records", "greetings", "--search", "full", "moon"],
        bare.io,
      ),
    ).toBe(EXIT.usage);
    expect(bare.err()).toContain(
      'A record is read by its id alone, and moon was read as one: --search goes with a collection, its words as one word in quotes: console plugin hello records greetings --search "<words>"',
    );
    expect(bare.out()).toBe("");
    const one = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "records", "greetings", RECORD.id], one.io)).toBe(
      EXIT.ok,
    );
    expect(one.out()).toContain(`id: ${RECORD.id}  collection: greetings  version: 1`);
    expect(one.out()).toContain(`owner: ${BOB.id}`);
    expect(one.out()).toContain('"to": "world"');
    const versions = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        ["plugin", "hello", "records", "greetings", RECORD.id, "--versions"],
        versions.io,
      ),
    ).toBe(EXIT.ok);
    expect(versions.out()).toContain(`v1  ${WHEN}  by ${BOB.id}  {"to":"world"`);
    const bad = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["plugin", "hello", "records", "greetings", "--where", "nope"], bad.io),
    ).toBe(EXIT.usage);
  });

  it("reads a plugin's skills as a project's pack, and says where the plugins' skills are after the project's", async () => {
    const { fetch } = fakeConsole({
      [`GET ${AT}/skills`]: {
        body: {
          ...LISTING,
          address: "/local/plugins/hello",
          source: null,
          page: null,
          items: [
            {
              ...LISTING.items[0],
              page: null,
              uri: "skill://local/plugins/hello/review/SKILL.md",
            },
          ],
          mount: {
            ...MOUNT,
            address: "/local/plugins/hello",
            repository: {
              ...MOUNT.repository,
              host: "local",
              owner: "plugins",
              name: "hello",
              defaultBranch: "",
              avatar: "",
            },
            verified: true,
          },
        },
      },
      [`GET ${IN}/skills`]: { body: LISTING },
    });
    const h = harness({ fetch, env: SIGNED_IN, skillsDir: "/usr/lib/skills/" });
    expect(await runCli(["plugin", "hello", "skills"], h.io)).toBe(EXIT.ok);
    expect(h.out()).toContain(
      "skills at /local/plugins/hello, read from the console's machine: ready",
    );
    expect(h.out()).toContain("review/SKILL.md: Reviews a change.");
    expect(h.out()).not.toContain("The console's own skills");
    expect(h.out()).not.toContain("The plugins of this console have skills");
    const project = harness({ fetch, env: SIGNED_IN, skillsDir: "/usr/lib/skills/" });
    expect(await runCli(["skills"], project.io)).toBe(EXIT.ok);
    expect(project.out()).toContain(
      "The console's own skills, for working the board and keeping a desk: /usr/lib/skills/",
    );
    expect(project.out()).toContain(
      "The plugins of this console have skills of their own: console plugins lists the plugins, console plugin <key> skills the skills of one.",
    );
  });

  it("says what a plugin requires and what it can go without, and turns the optional ones on and off (ADR-0060)", async () => {
    const OPTIONAL = {
      ...DETAIL,
      capabilities: ["board:read"],
      optionalCapabilities: ["jobs", "files"],
    };
    const { fetch, calls } = fakeConsole({
      [`GET ${AT}`]: { body: { ...OPTIONAL, consent: ["board:read", "jobs"] } },
      "GET /api/v1/me": { body: ME },
      [`POST ${AT}/enable`]: { body: { ...OPTIONAL, board: null, projects: "all" } },
      [`PATCH ${AT}/consent`]: { body: { ...OPTIONAL, consent: ["board:read", "files"] } },
    });
    // Enabling names what it requires; what it can go without is said, and left off.
    const enabling = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["plugin", "hello", "enable", "--consent", "board:read"], enabling.io),
    ).toBe(EXIT.ok);
    expect(enabling.out()).toContain("hello requires one capability:\n  board:read: opens ");
    expect(enabling.out()).toContain("It can go without these");
    expect(enabling.out()).toContain("  jobs: opens ");
    expect(calls.find((call) => call.key === `POST ${AT}/enable`)?.body).toMatchObject({
      consent: ["board:read"],
    });
    const read = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "capabilities"], read.io)).toBe(EXIT.ok);
    expect(read.out()).toContain("required: board:read");
    expect(read.out()).toContain("optional, on: jobs");
    expect(read.out()).toContain("optional, off: files");
    // What it requires stays, whatever is named; `none` takes every optional one away.
    const changed = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["plugin", "hello", "capabilities", "--consent", "files"], changed.io),
    ).toBe(EXIT.ok);
    expect(calls.at(-1)?.body).toEqual({ consent: ["board:read", "files"] });
    expect(changed.out()).toContain("optional, on: files");
    const none = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "capabilities", "--consent", "none"], none.io)).toBe(
      EXIT.ok,
    );
    expect(calls.at(-1)?.body).toEqual({ consent: ["board:read"] });
    const stray = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "capabilities", "files"], stray.io)).toBe(EXIT.usage);
  });

  it("lists a secret kept per key by its keys, and sets and removes its value under one key (ADR-0111)", async () => {
    const TEAM = {
      ...SECRET,
      key: "teamToken",
      name: { en: "Bot token" },
      set: true,
      setAt: null,
      keyed: { max: 50 },
      keys: [
        { key: "T0001", setAt: WHEN, expiresAt: null, source: "slack.com" },
        { key: "T0002", setAt: WHEN, expiresAt: null, source: "administrator" },
      ],
    };
    const { fetch, calls } = fakeConsole({
      [`GET ${AT}`]: { body: { ...DETAIL, settings: [SETTING, TEAM] } },
      "GET /api/v1/me": { body: ME },
      [`PUT ${AT}/secrets/teamToken/keys/T0003`]: { status: 204 },
      [`DELETE ${AT}/secrets/teamToken/keys/T0001`]: { status: 204 },
    });
    const shown = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "settings"], shown.io)).toBe(EXIT.ok);
    expect(shown.out()).toContain("  teamToken (secret, per key): 2 of 50 keys  Bot token\n");
    expect(shown.out()).toMatch(/\n {4}T0001: set [^\n]* from slack\.com\n {4}T0002: set /);
    const sealed = harness({ fetch, env: SIGNED_IN, readStdin: async () => "xoxb-s3cret\n" });
    expect(
      await runCli(["plugin", "hello", "secret", "teamToken", "--key", "T0003"], sealed.io),
    ).toBe(EXIT.ok);
    expect(calls.at(-1)?.key).toBe(`PUT ${AT}/secrets/teamToken/keys/T0003`);
    expect(calls.at(-1)?.body).toEqual({ value: "xoxb-s3cret" });
    expect(sealed.out()).toContain("Set the secret teamToken under T0003 of hello");
    expect(sealed.out()).not.toContain("xoxb-s3cret");
    const removed = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        ["plugin", "hello", "secret", "teamToken", "--key", "T0001", "--remove"],
        removed.io,
      ),
    ).toBe(EXIT.ok);
    expect(calls.at(-1)?.key).toBe(`DELETE ${AT}/secrets/teamToken/keys/T0001`);
    expect(removed.out()).toContain("Removed the secret teamToken under T0001 of hello.");
  });

  it("enables with consent to every capability after saying what each opens, configures, seals a secret, grants and revokes", async () => {
    const { fetch, calls } = fakeConsole({
      [`GET ${AT}`]: { body: { ...DETAIL, state: "installed", capabilities: ["files"] } },
      "GET /api/v1/me": { body: ME },
      [`POST ${AT}/enable`]: {
        body: { ...DETAIL, board: { key: "hello-board", name: "Hello board" }, projects: "all" },
      },
      [`PATCH ${AT}/settings`]: { body: DETAIL },
      [`PUT ${AT}/secrets/token`]: { status: 204 },
      [`DELETE ${AT}/secrets/token`]: { status: 204 },
      "GET /api/v1/people?login=bob": { body: { items: [BOB], listed: [], organization: null } },
      [`POST ${AT}/grants`]: { status: 201, body: GRANT },
      [`DELETE ${AT}/grants/${GRANT.id}`]: { body: GRANT },
      [`POST ${AT}/disable`]: { body: { ...DETAIL, state: "disabled" } },
    });
    // Without consent to every capability: what each opens is said, and nothing is asked of the console.
    const asked = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "enable"], asked.io)).toBe(EXIT.usage);
    expect(asked.out()).toContain("hello requires one capability:\n  files: opens ");
    expect(asked.err()).toContain("--consent files. Not named: files.");
    expect(calls.some((call) => call.key === `POST ${AT}/enable`)).toBe(false);
    const enabled = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        [
          "plugin",
          "hello",
          "enable",
          "--consent",
          "files",
          "--board",
          "new",
          "--set",
          "greeting=Hey",
        ],
        enabled.io,
      ),
    ).toBe(EXIT.ok);
    expect(calls.find((call) => call.key === `POST ${AT}/enable`)?.body).toEqual({
      consent: ["files"],
      board: { create: { key: "hello-board", name: "Hello board", description: "" } },
      projects: "all",
      settings: { greeting: "Hey" },
    });
    expect(enabled.out()).toContain(
      "Enabled hello, with the board project hello-board; on every project.",
    );
    expect(enabled.out()).not.toContain("The workspace has no time zone");
    // A plugin that reads a time of day while the workspace has no time zone: the administrator is told.
    const zoneless = fakeConsole({
      [`GET ${AT}`]: { body: { ...DETAIL, state: "installed", capabilities: ["files"] } },
      "GET /api/v1/me": { body: ME },
      [`POST ${AT}/enable`]: {
        body: { ...DETAIL, board: null, projects: "all", needsTimeZone: true },
      },
    });
    const told = harness({ fetch: zoneless.fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "enable", "--consent", "files"], told.io)).toBe(
      EXIT.ok,
    );
    expect(told.out()).toContain(
      "The workspace has no time zone: the plugin's times of day run on UTC until an administrator sets one, with console workspace edit --time-zone <zone>.",
    );
    // A plugin that names the mark of its project (ADR-0155): the project is made with it. One
    // that names none sends none, as above.
    const marked = fakeConsole({
      [`GET ${AT}`]: {
        body: {
          ...DETAIL,
          state: "installed",
          capabilities: ["files"],
          boardDefaults: { ...DETAIL.boardDefaults, glyph: "calendar", color: "teal" },
        },
      },
      "GET /api/v1/me": { body: ME },
      [`POST ${AT}/enable`]: {
        body: { ...DETAIL, board: { key: "hello-board", name: "Hello board" }, projects: "all" },
      },
    });
    const made = harness({ fetch: marked.fetch, env: SIGNED_IN });
    expect(
      await runCli(["plugin", "hello", "enable", "--consent", "files", "--board", "new"], made.io),
    ).toBe(EXIT.ok);
    expect(marked.calls.find((call) => call.key === `POST ${AT}/enable`)?.body).toEqual({
      consent: ["files"],
      board: {
        create: {
          key: "hello-board",
          name: "Hello board",
          description: "",
          color: "teal",
          glyph: "calendar",
        },
      },
      projects: "all",
    });
    const chosen = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        [
          "plugin",
          "hello",
          "enable",
          "--consent",
          "files",
          "--board",
          "ops",
          "--projects",
          "web,ops",
        ],
        chosen.io,
      ),
    ).toBe(EXIT.ok);
    expect(calls.at(-1)?.body).toEqual({
      consent: ["files"],
      board: { project: "ops" },
      projects: ["web", "ops"],
    });
    // The settings: shown, changed as their types have it, a secret set from standard input alone.
    const shown = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "settings"], shown.io)).toBe(EXIT.ok);
    expect(shown.out()).toContain('Settings of hello:\n  greeting (text): "Hi"  Greeting');
    const changed = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "settings", "--set", "greeting="], changed.io)).toBe(
      EXIT.ok,
    );
    expect(calls.at(-1)?.body).toEqual({ values: { greeting: null } });
    const secretly = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "settings", "--set", "token=x"], secretly.io)).toBe(
      EXIT.usage,
    );
    expect(secretly.err()).toContain("token is a secret: console plugin hello secret token");
    const sealed = harness({ fetch, env: SIGNED_IN, readStdin: async () => "s3cret\n" });
    expect(await runCli(["plugin", "hello", "secret", "token"], sealed.io)).toBe(EXIT.ok);
    expect(calls.at(-1)?.key).toBe(`PUT ${AT}/secrets/token`);
    expect(calls.at(-1)?.body).toEqual({ value: "s3cret" });
    expect(sealed.out()).not.toContain("s3cret");
    // At a terminal the value is typed unseen, after a prompt naming the secret; it reaches the
    // console and nothing the command prints.
    const prompts: string[] = [];
    const typed = harness({
      fetch,
      env: SIGNED_IN,
      readStdin: async () => {
        throw new Error("standard input is not read when the terminal is asked");
      },
      readSecret: async (prompt) => {
        prompts.push(prompt);
        return "typ3d\n";
      },
    });
    expect(await runCli(["plugin", "hello", "secret", "token"], typed.io)).toBe(EXIT.ok);
    expect(prompts).toEqual(["Secret token of hello (typed unseen; Enter ends it): "]);
    expect(calls.at(-1)?.body).toEqual({ value: "typ3d" });
    expect(typed.out() + typed.err()).not.toContain("typ3d");
    const empty = harness({ fetch, env: SIGNED_IN, readStdin: async () => "" });
    expect(await runCli(["plugin", "hello", "secret", "token"], empty.io)).toBe(EXIT.usage);
    expect(empty.err()).toContain("Type the value at the prompt, or redirect a file into it");
    expect(empty.err()).toContain("Never give it on the command line");
    const removed = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "secret", "token", "--remove"], removed.io)).toBe(
      EXIT.ok,
    );
    expect(calls.at(-1)?.key).toBe(`DELETE ${AT}/secrets/token`);
    // Grants: to a person by login, to everyone; and taken back by id.
    const granted = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["plugin", "hello", "grant", "greeter", "--person", "bob"], granted.io),
    ).toBe(EXIT.ok);
    expect(calls.at(-1)?.body).toEqual({ role: "greeter", person: BOB.id });
    expect(granted.out()).toContain(`Granted: ${GRANT.id}  greeter to person bob  since`);
    const everyone = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "grant", "greeter", "--everyone"], everyone.io)).toBe(
      EXIT.ok,
    );
    expect(calls.at(-1)?.body).toEqual({ role: "greeter", everyone: true });
    const members = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["plugin", "hello", "grant", "greeter", "--project", "ops"], members.io),
    ).toBe(EXIT.ok);
    expect(calls.at(-1)?.body).toEqual({ role: "greeter", project: "ops" });
    const asPlugin = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["plugin", "hello", "grant", "greeter", "--plugin", "messenger"], asPlugin.io),
    ).toBe(EXIT.ok);
    expect(calls.at(-1)?.body).toEqual({ role: "greeter", plugin: "messenger" });
    const toTeam = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["plugin", "hello", "grant", "greeter", "--team", "platform"], toTeam.io),
    ).toBe(EXIT.ok);
    expect(calls.at(-1)?.body).toEqual({ role: "greeter", team: "platform" });
    const whom = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "grant", "greeter"], whom.io)).toBe(EXIT.usage);
    const revoked = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "revoke", GRANT.id], revoked.io)).toBe(EXIT.ok);
    expect(calls.at(-1)?.key).toBe(`DELETE ${AT}/grants/${GRANT.id}`);
    expect(revoked.out()).toContain("Revoked: ");
    const disabled = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "disable"], disabled.io)).toBe(EXIT.ok);
    expect(disabled.out()).toContain("Disabled hello:");
  });

  it("prints the plugins the console names with the rules, a line each, with take and with rules", async () => {
    const ruled = {
      ...RULES,
      plugins: [
        {
          key: "hello",
          name: { en: "Hello" },
          agentNote: { en: "Keeps greetings as records; greet someone with greet." },
          description: { en: "Greetings kept as records." },
          roles: ["greeter"],
        },
        {
          key: "leave",
          name: { en: "Leave" },
          agentNote: null,
          description: { en: "Leave requests and their approval." },
          roles: ["employee"],
        },
      ],
    };
    const { fetch } = fakeConsole({
      [`GET ${IN}/rules`]: { body: ruled },
      "GET /api/v1/me": { body: ME },
      [`GET ${IN}/tasks/7`]: { body: TASK },
      [`POST ${IN}/runs`]: { status: 201, body: RUN },
      [`GET ${IN}/tasks/${TASK.id}/comments`]: { body: { items: [] } },
      [OPEN_RUNS]: { body: { more: false, items: [RUN] } },
    });
    const h = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["rules"], h.io)).toBe(EXIT.ok);
    expect(h.out()).toContain(
      "## Plugins\n\n- hello (Hello): Keeps greetings as records; greet someone with greet. Start with console plugin hello.\n- leave (Leave): Leave requests and their approval. Start with console plugin leave.",
    );
    const taken = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["take", "7"], taken.io)).toBe(EXIT.ok);
    expect(taken.out()).toMatch(/Ask before pushing\.[\s\S]*## Plugins[\s\S]*Say how it goes/);
    // The workspace's rules alone, with every plugin the person may use; none named, nothing said.
    const bare = fakeConsole({
      "GET /api/v1/rules": { body: { ...RULES.workspace, plugins: [] } },
      "GET /api/v1/me": { body: ME },
    });
    const w = harness({
      fetch: bare.fetch,
      env: { CONSOLE_URL: ORIGIN, CONSOLE_TOKEN: "cns_t_secret" },
    });
    expect(await runCli(["rules"], w.io)).toBe(EXIT.ok);
    expect(w.out()).not.toContain("## Plugins");
  });
});

describe("the command where the library of a pack's reads does not load (ADR-0179, ADR-0186)", () => {
  afterEach(() => {
    vi.doUnmock("./pack.js");
    vi.resetModules();
  });

  it("spells its lines all the same, since a take and an invitation read no pack", async () => {
    vi.resetModules();
    vi.doMock("./pack.js", () => {
      throw new Error("The library is not there.");
    });
    const { runCli: withoutTheLibrary } = await import("./cli.js");
    const { fetch } = fakeConsole({
      ...accounts("mira"),
      [`GET ${IN}/tasks/7`]: { body: TASK },
      [`POST ${IN}/runs`]: { status: 201, body: RUN },
      [`GET ${IN}/rules`]: { body: RULES },
      "GET /api/v1/me": { body: ME },
      [`GET ${IN}/tasks/${TASK.id}/comments`]: { body: { items: [COMMENT] } },
      [OPEN_RUNS]: { body: { more: false, items: [RUN] } },
      "POST /api/v1/agents/mira/invitation": {
        status: 201,
        body: {
          invitation: {
            createdAt: WHEN,
            expiresAt: "2026-10-16T10:00:00.000Z",
            by: { ...PERSON, id: "0199c4d8-0000-7000-8000-000000000002", login: "bob" },
          },
          code: "ABCD-EFGH",
          command: "console agent setup --console https://console.test --code ABCD-EFGH",
        },
      },
    });
    // The take began its run: it says so, and the job's skill by two lines to run, with where
    // the pack is read as it was given. The words are spelled by the line's own entry point of
    // the skillcdn command, which a take loads where it begins, and the reads of a pack are not
    // asked for: they are mocked away here, and the line is whole.
    const took = harness({ fetch, env: SIGNED_IN });
    expect(await withoutTheLibrary(["take", "7", "--project", "web"], took.io)).toBe(EXIT.ok);
    expect(took.out()).toContain(`Run ${RUN.id} began on #7 Fix the parser`);
    expect(took.out()).toContain(
      "\nFirst, the job's skill: console skill <path> --project web for the one the task names; else console skills --kinds --project web says whether the pack has skills for a job of this kind, and how one is found. Of another kind, or where none fits, go on.\n",
    );
    expect(took.err()).toBe("");
    // Where a word of it has no spelling every shell takes, the two commands are named in a
    // sentence and no line is printed.
    const unspelled = harness({ fetch, env: SIGNED_IN });
    expect(await withoutTheLibrary(["take", "7", "--account", "it's $me"], unspelled.io)).toBe(
      EXIT.ok,
    );
    expect(unspelled.out()).toContain(
      "\nFirst, the job's skill: console skill <path> for the one the task names; else console skills --kinds says whether the pack has skills for a job of this kind, and how one is found; each asked with --account as this take was, quoted for your shell. Of another kind, or where none fits, go on.\n",
    );
    // The invitation is made and its line written: said, with the file as a word of a line.
    const invited = harness({
      fetch,
      env: SIGNED_IN,
      terminal: false,
      writeBytes: async (path) => (path.startsWith("/") ? path : `/home/bob/${path}`),
    });
    expect(
      await withoutTheLibrary(["agent", "invite", "mira", "--out", "line.md"], invited.io),
    ).toBe(EXIT.ok);
    expect(invited.out()).toContain("Its line is written to /home/bob/line.md");
    expect(invited.out()).toContain("--file /home/bob/line.md --to <member>");
    expect(invited.err()).toBe("");
    // A path with no spelling every shell takes is named in words.
    const odd = harness({
      fetch,
      env: SIGNED_IN,
      terminal: false,
      writeBytes: async () => "/home/bob/it's $HOME/line.md",
    });
    expect(await withoutTheLibrary(["agent", "invite", "mira", "--out", "line.md"], odd.io)).toBe(
      EXIT.ok,
    );
    expect(odd.out()).toContain("--file <the file's path, quoted for your shell> --to <member>");
  });
});
