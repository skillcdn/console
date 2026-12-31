import { describe, expect, it } from "vitest";
import { EXIT } from "./cli.js";
import {
  BOB,
  DECISION,
  LISTING,
  ME,
  MOUNT,
  PERSON,
  RULES,
  RUN,
  TASK,
  WHEN,
  WHEN_SAID,
} from "./testing/board.js";
import {
  fakeConsole,
  IN,
  MISSING,
  memoryFiles,
  OPEN_RUNS,
  pageOf,
  peopleOf,
  refusalOf,
  UNBOUND,
} from "./testing/cli.js";

// The plugins: enabled, set, granted, used, and what they keep.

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
    const { cli, refuses } = fakeConsole({
      "GET /api/v1/plugins": { body: { items: [PLUGIN], sql: false } },
      [`GET ${AT}`]: { body: DETAIL },
      "GET /api/v1/me": { body: ME },
    });
    const h = await cli("plugins");
    expect(h.out()).toContain("hello  Hello 0.1.0  enabled  roles: greeter");
    expect(h.out()).toContain("One plugin, with its commands: console plugin <key>.");
    const one = await cli("plugin hello");
    expect(one.out()).toContain("hello: Hello 0.1.0, enabled");
    expect(one.out()).toContain("For agents: Keeps greetings as records");
    expect(one.out()).toContain("Your roles in it: greeter.");
    expect(one.out()).toContain(
      "Board project: none yet. enable --board new makes hello-board (Hello board).",
    );
    // The listing, which an agent reads whole at every first use, has every option where they
    // are few, so that a command is typed from its line.
    expect(one.out()).toContain("  console plugin hello greet <to> [--text <text>] [--loud]");
    expect(one.out()).toContain(
      "What an argument takes, where its name does not say it: console plugin hello help <command>.",
    );
    expect(one.out()).toContain("[query] The latest greetings, newest first.");
    expect(one.out()).toContain("console plugin hello skills lists them");
    expect(one.out()).toContain('  greeting (text): "Hi"  Greeting');
    expect(one.out()).toContain("  token (secret): not set  Token");
    const help = await cli("plugin hello help greet");
    expect(help.out()).toContain("console plugin hello greet <to> [--text <text>] [--loud]");
    expect(help.out()).toContain("A command. Greets someone");
    expect(help.out()).toContain("  <to>  text, up to 80 characters: who is greeted");
    expect(help.out()).toContain(
      "  [--text <text>]  text, up to 200 characters, optional: the words",
    );
    expect(help.out()).toContain("  [--loud]  true or false; the flag alone is true, optional");
    expect(help.out()).toContain("Roles: greeter");
    // What a refusal says when it comes is on no page (ADR-0167).
    expect(help.out()).not.toContain("plugin.invalid_args");
    const every = await cli("plugin hello help");
    expect(every.out()).toMatch(/console plugin hello latest \[--[^\n]*\n {4}\[query\] The latest/);
    await refuses(
      "plugin hello help nothing",
      "Not a command or a query of hello you may run: nothing.",
    );
    // A plugin's name in the language the person chose, where the manifest has it.
    const korean = fakeConsole({
      "GET /api/v1/plugins": { body: { items: [PLUGIN], sql: false } },
      "GET /api/v1/me": { body: { ...ME, language: "ko" } },
    });
    const k = await korean.cli("plugins");
    expect(k.out()).toContain("hello  헬로 0.1.0  enabled");
    await refuses("plugin", "Say which plugin: console plugin <key>");
  });

  it("says what a plugin has to say to one, with the command that sees to it (ADR-0337)", async () => {
    const notice = {
      key: "link",
      item: "",
      occasion: "",
      tone: "todo",
      name: { en: "Link your account" },
      description: { en: "Greetings go there." },
      action: null,
      glyph: null,
      image: null,
      page: "door",
    };
    const notices = [
      { ...notice, command: "link" },
      { ...notice, key: "look", tone: "warning", name: { en: "Look around" }, command: null },
      {
        ...notice,
        key: "read",
        occasion: "friday",
        tone: "later",
        name: { en: "Read" },
        page: null,
        command: null,
      },
    ];
    const { cli, calls, refuses } = fakeConsole({
      "GET /api/v1/plugins": { body: { items: [{ ...PLUGIN, notices }], sql: false } },
      [`GET ${AT}`]: { body: { ...DETAIL, notices } },
      [`POST ${AT}/notices/read/close`]: { status: 204 },
      "GET /api/v1/me": { body: { ...ME, person: { ...ME.person, kind: "agent", handle: "io" } } },
    });
    expect((await cli("plugins")).out()).toContain(
      "to do: Link your account, console plugin hello link",
    );
    const one = (await cli("plugin hello")).out();
    expect(one).toContain(
      "To do (link): Link your account, console plugin hello link. Greetings go there.",
    );
    expect(one).toContain(
      "Warning (look): Look around, on the console's page /plugins/hello/door.",
    );
    // A tone of a later console's is one to know, and what names no way is only read.
    expect(one).toContain(
      "Notice (read): Read. Greetings go there. Once read: console plugin hello close-notice read",
    );
    expect(one).not.toContain("close-notice link");
    // What stands for a person is theirs to read: their agent is not told how to close it.
    const theirs = fakeConsole({
      [`GET ${AT}`]: { body: { ...DETAIL, notices } },
      "GET /api/v1/me": { body: ME },
    });
    const read = (await theirs.cli("plugin hello")).out();
    expect(read).toContain("Notice (read): Read. Greetings go there.");
    expect(read).not.toContain("close-notice");
    // Closed as it was shown, and only one that stands for whoever asks.
    expect((await cli("plugin hello close-notice read")).out()).toContain("Closed: read");
    expect(calls.at(-1)?.body).toEqual({ item: "", occasion: "friday" });
    await refuses(
      "plugin hello close-notice gone",
      "Not a notice that hello has for you now: gone.",
    );
    await refuses(
      "plugin hello close-notice",
      "Say which notice: console plugin hello close-notice",
    );
  });

  it("says a notice about several things once, and closes all of it by what each says (ADR-0337)", async () => {
    const shared = (item: string, occasion = "") => ({
      ...{ key: "shared", item, occasion, tone: "info", name: { en: "Shared with you" } },
      ...{ description: { en: `Bob shared ${item}.`, ko: `Bob 님이 ${item} 공유` } },
      ...{ action: null, glyph: null, image: null, page: null, command: null },
    });
    const notices = [shared("plan", "v2"), shared("notes")];
    const agent = { ...ME, person: { ...ME.person, kind: "agent", handle: "io" } };
    const { cli, calls } = fakeConsole({
      "GET /api/v1/plugins": { body: { items: [{ ...PLUGIN, notices }], sql: false } },
      [`GET ${AT}`]: { body: { ...DETAIL, notices } },
      [`POST ${AT}/notices/shared/close`]: { status: 204 },
      "GET /api/v1/me": { body: agent },
    });
    expect((await cli("plugins")).out()).toContain("notice: Shared with you (2 of them)");
    expect((await cli("plugin hello")).out()).toContain(
      [
        "Notice (shared): Shared with you (2 of them). Once read: console plugin hello close-notice shared",
        "  Bob shared plan.",
        "  Bob shared notes.",
      ].join("\n"),
    );
    // One that came since it was read is among those named as closed.
    expect((await cli("plugin hello close-notice shared")).out()).toContain(
      ["Closed: shared", "  Bob shared plan.", "  Bob shared notes."].join("\n"),
    );
    expect(calls.filter((call) => call.key.startsWith("POST ")).map((call) => call.body)).toEqual([
      { item: "plan", occasion: "v2" },
      { item: "notes", occasion: "" },
    ]);
    const closed = JSON.parse((await cli("plugin hello close-notice shared --json")).out());
    expect(closed).toEqual({ closed: "shared", items: ["plan", "notes"] });
  });

  it("says every one of a notice that also stands for no item, and which a command is told of", async () => {
    const waits = (item: string, command: string | null) => ({
      ...{ key: "waits", item, occasion: "", tone: "todo", name: { en: "Waits for you" } },
      ...{ description: { en: `About ${item === "" ? "all" : item}.` }, action: null, glyph: null },
      ...{ image: null, page: null, command },
    });
    const agent = { ...ME, person: { ...ME.person, kind: "agent", handle: "io" } };
    const read = async (notices: readonly object[]) => {
      const { cli } = fakeConsole({
        [`GET ${AT}`]: { body: { ...DETAIL, notices } },
        [`POST ${AT}/notices/waits/close`]: { status: 204 },
        "GET /api/v1/me": { body: agent },
      });
      const said = (await cli("plugin hello")).out();
      return { said, closed: (await cli("plugin hello close-notice waits")).out() };
    };
    const both = await read([waits("plan", null), waits("", null)]);
    expect(both.said).toContain(["close-notice waits", "  About plan.", "  About all."].join("\n"));
    expect(both.closed).toContain(["Closed: waits", "  About plan.", "  About all."].join("\n"));
    // The command may ask which of them it is to see to.
    const one = await read([waits("plan", "answer")]);
    expect(one.said).toContain(
      "To do (waits): Waits for you, console plugin hello answer. About plan. (plan)",
    );
    const two = await read([waits("plan", "answer"), waits("notes", "answer")]);
    expect(two.said).toContain(["  About plan. (plan)", "  About notes. (notes)"].join("\n"));
  });

  it("prints a plugin's jobs and the one that keeps failing, and nothing of them for a plugin without (ADR-0128)", async () => {
    const SINCE = "2026-10-08T02:18:00.000Z";
    const PROBLEM =
      "the job match has failed since 2026-10-08T02:18:00.000Z: plugin.failed among its events says why";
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
    const listed = await now.cli("plugins");
    expect(listed.out()).toContain(
      `hello  Hello 0.1.0  enabled  roles: greeter  problems: ${PROBLEM}`,
    );
    const one = await now.cli("plugin hello");
    expect(one.out()).toContain(`problems: ${PROBLEM}`);
    expect(one.out()).toContain(
      [
        "Jobs (what went wrong in one: console plugin hello events --kind plugin.failed):",
        `  match  every P1D at 02:18  last run ${WHEN_SAID}: failed, failing since 2026-10-08 02:18Z  next: 2026-10-10 02:18Z`,
        `  rotate  every PT1H  last run ${WHEN_SAID}: ok  next: 2026-10-09 11:00Z`,
        "  sweep  every PT5M  has not run yet  next: not scheduled",
        "",
        "Settings:",
      ].join("\n"),
    );
    // A plugin that declares none has none to print, whether the console names an empty list
    // or none: no empty block.
    for (const before of [DETAIL, { ...DETAIL, jobs: [] }]) {
      const old = fakeConsole({ [`GET ${AT}`]: { body: before }, "GET /api/v1/me": { body: ME } });
      const was = await old.cli("plugin hello");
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
    const { calls, cli, refuses } = fakeConsole({
      [`GET ${AT}/events?limit=50&offset=0`]: pageOf(FAILED, COMMAND, ENABLED),
      [`GET ${AT}/events?limit=1&offset=2&kind=plugin.failed`]: {
        body: { items: [FAILED], more: true },
      },
      "GET /api/v1/plugins/nothing/events?limit=50&offset=0": MISSING,
      [`GET ${AT}/events?limit=50&offset=0&kind=plugin.upgraded`]: pageOf(),
    });
    const all = await cli("plugin hello events");
    expect(all.out()).toBe(
      [
        `#31  ${WHEN_SAID}  plugin.failed  the console  the job match failed (plugin.failed)`,
        `#30  ${WHEN_SAID}  plugin.command  alice as Claude Code  greet refused (plugin.forbidden), 12 ms`,
        `#29  ${WHEN_SAID}  plugin.enabled  alice as Claude Code  {"key":"hello","capabilities":["files"]}`,
        "",
      ].join("\n"),
    );
    const failures = await cli("plugin hello events --kind plugin.failed --limit 1 --offset 2");
    expect(failures.out()).toBe(
      `#31  ${WHEN_SAID}  plugin.failed  the console  the job match failed (plugin.failed)\n... more: --offset 3\n`,
    );
    expect(calls.at(-1)?.key).toBe(`GET ${AT}/events?limit=1&offset=2&kind=plugin.failed`);
    const none = await cli("plugin hello events --kind plugin.upgraded");
    // Nothing answered is nothing the caller may read: whether the plugin has events that are
    // not theirs, the console does not say, and neither does the command.
    expect(none.out()).toBe("No plugin.upgraded event of hello that you may read.\n");
    const beyond = fakeConsole({
      [`GET ${AT}/events?limit=50&offset=50`]: pageOf(),
    });
    const far = await beyond.cli("plugin hello events --offset 50");
    expect(far.out()).toBe("No event of hello that you may read, that far back.\n");
    // What is not asked right is said before the console is asked.
    await refuses("plugin hello events --kind failed", "Not a kind of event: failed");
    await refuses("plugin hello events --kind Plugin.Failed", "Not a kind of event: Plugin.Failed");
    await refuses(
      "plugin hello events --limit 101",
      "--limit takes an integer between 1 and 100: 101",
    );
    await refuses(
      "plugin hello events --offset -1",
      "--offset takes an integer between 0 and 1000000: -1",
    );
    await refuses(
      "plugin hello events plugin.failed",
      "Events take no word but their flags: console plugin hello events",
    );
    // A plugin nobody may know of is the console's refusal, as for every read of it.
    await refuses("plugin nothing events", "not_found: Nothing here", { exit: EXIT.failed });
  });

  it("runs a command by the words as typed, which the console parses, and says when a decision waits", async () => {
    const { calls, cli, refuses } = fakeConsole({
      [`POST ${AT}/invoke`]: [
        { body: INVOKED },
        { body: { ...INVOKED, text: "Requested.", waiting: DECISION.id, project: "hello-board" } },
        refusalOf(400, "plugin.invalid_args", "to is required"),
        { body: { ...INVOKED, kind: "query", text: "", data: [{ to: "moon" }] } },
        { body: INVOKED },
      ],
    });
    const h = await cli('plugin hello greet world --text "Hi there" --loud');
    // The words go as typed, after the command's name; the project the directory works in goes with them.
    expect(calls[0]?.body).toEqual({
      argv: ["greet", "world", "--text", "Hi there", "--loud"],
      project: "web",
    });
    expect(h.out()).toBe(`${INVOKED.text}\n`);
    // A command that raised a decision: its id on a line of its own, and exit 3.
    const waiting = await cli(`plugin hello request --run ${RUN.id}`, {
      exit: EXIT.waiting,
    });
    expect(calls[1]?.body).toEqual({ argv: ["request"], project: "web", run: RUN.id });
    expect(waiting.out()).toContain("Requested.");
    expect(waiting.out()).toContain(`decision id: ${DECISION.id}`);
    expect(waiting.out()).toContain(
      `The decision waits for a person in the project hello-board: console decision ${DECISION.id} --wait 100`,
    );
    // The console's refusal, in its form, and exit 1, with the line that says what this one takes.
    await refuses(
      "plugin hello greet",
      /^plugin\.invalid_args: to is required\nconsole plugin hello help greet says what it takes\.\n$/,
      { exit: EXIT.failed },
    );
    // A query prints its answer as JSON; = binds a value too.
    const query = await cli("plugin hello latest --limit=1");
    expect(calls[3]?.body).toEqual({ argv: ["latest", "--limit=1"], project: "web" });
    expect(JSON.parse(query.out())).toEqual([{ to: "moon" }]);
    // --json prints the whole answer, and is the command's own wherever it stands among the words.
    const asJson = await cli("plugin hello greet world --json");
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
    const { calls, cli, refuses } = fakeConsole({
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
    await cli("plugin hello attach --file notes.txt --note x", {
      readBytes: async (path) => {
        expect(path).toBe("notes.txt");
        return new TextEncoder().encode("hello");
      },
    });
    expect(calls[0]?.key).toBe(`POST ${AT}/files`);
    expect(calls[0]?.init?.body).toBeInstanceOf(FormData);
    expect(calls[1]?.body).toEqual({
      argv: ["attach", "--note", "x"],
      files: [HANDLE.handle],
      project: "web",
    });
    // - reads the file from standard input.
    await cli("plugin hello attach -", { readStdin: async () => "from stdin" });
    expect(calls[3]?.body).toEqual({ argv: ["attach"], files: [HANDLE.handle], project: "web" });
    await refuses(
      "plugin hello attach - --file x",
      "Say one file: --file <path>, or - for standard input",
    );
    // A query that answers a file: saved under its name, as console file saves one.
    const { written, writeBytes } = memoryFiles();
    const saving = await cli("plugin hello export", { writeBytes });
    expect(written).toMatchObject([{ path: "report.csv", name: "report.csv", keep: true }]);
    expect(new TextDecoder().decode(written[0]?.bytes)).toBe("a,b");
    expect(saving.out()).toBe("Saved report.csv (3 bytes, text/csv) at /work/app/report.csv\n");
  });

  it.each([
    ["../../.bashrc", ".bashrc"],
    [String.raw`C:\x\evil.cmd`, "evil.cmd"],
    ["/", "answer"],
  ])(
    "saves the file a query answers as %j under the bare name, in no other file's place",
    async (name, saved) => {
      const file = { name, type: "text/plain", bytes: 2, base64: "aGk=" };
      const { cli } = fakeConsole({
        [`POST ${AT}/invoke`]: {
          body: { kind: "query", text: "", data: { file }, waiting: null, project: null },
        },
      });
      const { written, writeBytes } = memoryFiles();
      await cli("plugin hello export", { writeBytes });
      expect(written).toEqual([
        { path: saved, name: saved, bytes: new Uint8Array([0x68, 0x69]), keep: true },
      ]);
    },
  );

  it("reads a plugin's records, one record, and its versions", async () => {
    const where = new URLSearchParams({
      where: JSON.stringify({ to: "world", n: 3, done: true }),
      order: "-id",
      limit: "5",
    });
    const { cli, refuses } = fakeConsole({
      [`GET ${AT}/records/greetings?${where}`]: {
        body: { items: [RECORD, { ...RECORD, archivedAt: WHEN }], after: "next-cursor" },
      },
      [`GET ${AT}/records/greetings?q=moon&project=web`]: { body: { items: [], after: null } },
      [`GET ${AT}/records/greetings/${RECORD.id}`]: { body: RECORD },
      [`GET ${AT}/records/greetings/${RECORD.id}/versions`]: {
        body: { items: [{ version: 1, data: RECORD.data, at: WHEN, by: BOB.id }] },
      },
    });
    const h = await cli(
      "plugin hello records greetings --where to=world --where n=3 --where done=true --order id:desc --limit 5",
    );
    expect(h.out()).toContain(
      `${RECORD.id}  v1  ${WHEN_SAID}  {"to":"world","text":"Hi, world!","by":"bob"}`,
    );
    expect(h.out()).toContain(`${RECORD.id}  v1  ${WHEN_SAID}  archived  {"to"`);
    expect(h.out()).toContain("More: --after next-cursor");
    // Words, and the project's records: the project is the command's own flag.
    const searched = await cli("plugin hello records greetings --search moon --project web");
    expect(searched.out()).toBe("No records.\n");
    // A second bare word is a record's id here, so the words of a search are one word: typed
    // without quotes, the second read a record and the search was dropped without a line
    // (ADR-0179).
    await refuses(
      "plugin hello records greetings --search full moon",
      'A record is read by its id alone, and moon was read as one: --search goes with a collection, its words as one word in quotes: console plugin hello records greetings --search "<words>"',
    );
    const one = await cli(`plugin hello records greetings ${RECORD.id}`);
    expect(one.out()).toContain(`id: ${RECORD.id}  collection: greetings  version: 1`);
    expect(one.out()).toContain(`owner: ${BOB.id}`);
    expect(one.out()).toContain('"to": "world"');
    const versions = await cli(`plugin hello records greetings ${RECORD.id} --versions`);
    expect(versions.out()).toContain(`v1  ${WHEN_SAID}  by ${BOB.id}  {"to":"world"`);
    await refuses(
      "plugin hello records greetings --where nope",
      "Not a condition, as <field>=<value>: nope",
    );
  });

  it("reads a plugin's skills as a project's pack, and says where the plugins' skills are after the project's", async () => {
    const { cli } = fakeConsole({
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
    const h = await cli("plugin hello skills", { skillsDir: "/usr/lib/skills/" });
    expect(h.out()).toContain(
      "skills at /local/plugins/hello, read from the console's machine: ready",
    );
    expect(h.out()).toContain("review/SKILL.md: Reviews a change.");
    expect(h.out()).not.toContain("The console's own skills");
    expect(h.out()).not.toContain("The plugins of this console have skills");
    const project = await cli("skills", { skillsDir: "/usr/lib/skills/" });
    expect(project.out()).toContain(
      "The console's own skills, for working the board and keeping a desk: /usr/lib/skills/",
    );
    expect(project.out()).toContain(
      "The plugins of this console have skills of their own: console plugins lists the plugins, console plugin <key> skills the skills of one.",
    );
  });

  it("reads a condition's value as a number, true, false or null, and as JSON where it is JSON", async () => {
    const where = {
      to: null,
      done: false,
      score: -1.5,
      power: "1e3",
      tags: ["a", 2],
      by: { id: 7 },
      open: "{not json",
      text: "a=b",
      none: "",
    };
    const { cli } = fakeConsole({
      [`GET ${AT}/records/greetings?${new URLSearchParams({ where: JSON.stringify(where) })}`]: {
        body: { items: [], after: null },
      },
    });
    const typed = [
      "to=null",
      "done=false",
      "score=-1.5",
      "power=1e3",
      'tags=["a",2]',
      'by={"id":7}',
      "open={not json",
      "text=a=b",
      "none=",
    ];
    await cli([
      ...["plugin", "hello", "records", "greetings"],
      ...typed.flatMap((pair) => ["--where", pair]),
    ]);
  });

  it("takes its own flags out of a plugin's words wherever they stand, and none after --", async () => {
    const { calls, cli, refuses } = fakeConsole({ [`POST ${AT}/invoke`]: { body: INVOKED } });
    const json = await cli("plugin --json hello greet --project ops world --run r-1 --loud");
    expect(JSON.parse(json.out())).toEqual(INVOKED);
    expect(calls.at(-1)?.body).toEqual({
      argv: ["greet", "world", "--loud"],
      project: "ops",
      run: "r-1",
    });
    const said = await cli("plugin hello greet --project=ops -- --json --run r-1");
    expect(said.out()).toBe(`${INVOKED.text}\n`);
    expect(calls.at(-1)?.body).toEqual({
      argv: ["greet", "--", "--json", "--run", "r-1"],
      project: "ops",
    });
    await refuses("plugin hello greet --json=yes", "--json takes no value");
    await refuses("plugin hello greet world --run", "--run needs a value");
    await refuses("plugin hello greet world --project", "--project needs a value");
  });

  it("names the run a command is for by its task too, unless the plugin's command takes a task itself", async () => {
    const BOARD_RUNS = "GET /api/v1/projects/hello-board/runs?open=true&mine=true&brief=true";
    const operation = (name: string, args: Record<string, unknown>) => ({
      name,
      kind: "command",
      about: "A command.",
      args,
      roles: null,
    });
    const { calls, cli, refuses } = fakeConsole({
      [`GET ${AT}`]: {
        body: {
          ...DETAIL,
          board: { key: "hello-board", name: "Hello board" },
          operations: [
            operation("greet", {}),
            operation("plan", {
              task: { type: "text", about: "Which.", optional: false, positional: false, max: 20 },
            }),
          ],
        },
      },
      // The project of the folder has a run on a task of that number too, which is no run the
      // console takes for a command of the plugin's.
      [OPEN_RUNS]: pageOf({ ...RUN, id: DECISION.id }),
      [BOARD_RUNS]: pageOf(RUN),
      [`POST ${AT}/invoke`]: { body: INVOKED },
    });
    for (const task of [["--task", "7"], ["--task=#7"]]) {
      await cli(["plugin", "hello", "greet", "world", ...task]);
      expect(calls.at(-1)?.body).toEqual({ argv: ["greet", "world"], project: "web", run: RUN.id });
    }
    await cli("plugin hello plan --task 7");
    expect(calls.at(-1)?.body).toEqual({ argv: ["plan", "--task", "7"], project: "web" });
    await refuses(["plugin", "hello", "greet", "--run", ""], "--run was given nothing");
    await refuses(["plugin", "hello", "greet", "--task", ""], "--task was given nothing");
    await refuses(`plugin hello greet --task 7 --run ${RUN.id}`, "Say one of --task and --run");
    // None on that task there: said of the plugin's board project, with the line that takes the
    // task there and not the one of that number here. No file went up for it.
    calls.length = 0;
    await refuses(
      "plugin hello greet --task 8 --file notes.md",
      "run.none: no run begun through this sign-in is open on #8 of hello-board, the board project of the plugin hello, whose runs alone its commands are on. Yours there are open on #7. Say it without --task, or take that task first: console take 8 --project hello-board\n",
      { exit: EXIT.failed, readBytes: async () => new Uint8Array([1]) },
    );
    expect(calls.map((call) => call.key)).toEqual([`GET ${AT}`, BOARD_RUNS]);
    // Who may use the plugin and is not in its board project named another, or none: the
    // answer says which is meant, and no other refusal of that reading is put in its place.
    for (const [code, said] of [
      [
        "project.not_found",
        "run.none: the commands of the plugin hello are on runs of its board project alone, hello-board, which is not yours to see. Without --task a command is on no run.\n",
      ],
      ["rate.limited", "rate.limited: "],
    ] as const) {
      const outside = fakeConsole({
        [`GET ${AT}`]: {
          body: { ...DETAIL, board: { key: "hello-board", name: "Hello board" } },
        },
        [BOARD_RUNS]: refusalOf(404, code, "The project was not found."),
      });
      await outside.refuses("plugin hello greet --task 7 --project ops", said, {
        exit: EXIT.failed,
      });
      expect(outside.calls.map((call) => call.key)).toEqual([`GET ${AT}`, BOARD_RUNS]);
    }
    // A plugin with no board project has no run for its commands to be on.
    await fakeConsole({ [`GET ${AT}`]: { body: DETAIL } }).refuses(
      "plugin hello greet --task 7",
      "run.none: the plugin hello has no board project, so a command of its is on no run. Say it without --task.\n",
      { exit: EXIT.failed },
    );
  });

  it("says what a plugin requires and what it can go without, and turns the optional ones on and off (ADR-0060)", async () => {
    const OPTIONAL = {
      ...DETAIL,
      capabilities: ["board:read"],
      optionalCapabilities: ["jobs", "files"],
    };
    const { calls, cli, refuses } = fakeConsole({
      [`GET ${AT}`]: { body: { ...OPTIONAL, consent: ["board:read", "jobs"] } },
      "GET /api/v1/me": { body: ME },
      [`POST ${AT}/enable`]: { body: { ...OPTIONAL, board: null, projects: "all" } },
      [`PATCH ${AT}/consent`]: { body: { ...OPTIONAL, consent: ["board:read", "files"] } },
    });
    // Enabling names what it requires; what it can go without is said, and left off.
    const enabling = await cli("plugin hello enable --consent board:read");
    expect(enabling.out()).toContain("hello requires one capability:\n  board:read: opens ");
    expect(enabling.out()).toContain("It can go without these");
    expect(enabling.out()).toContain("  jobs: opens ");
    expect(calls.find((call) => call.key === `POST ${AT}/enable`)?.body).toMatchObject({
      consent: ["board:read"],
    });
    const read = await cli("plugin hello capabilities");
    expect(read.out()).toContain("required: board:read");
    expect(read.out()).toContain("optional, on: jobs");
    expect(read.out()).toContain("optional, off: files");
    // What it requires stays, whatever is named; `none` takes every optional one away.
    const changed = await cli("plugin hello capabilities --consent files");
    expect(calls.at(-1)?.body).toEqual({ consent: ["board:read", "files"] });
    expect(changed.out()).toContain("optional, on: files");
    await cli("plugin hello capabilities --consent none");
    expect(calls.at(-1)?.body).toEqual({ consent: ["board:read"] });
    await refuses(
      "plugin hello capabilities files",
      "Nothing follows capabilities but --consent: console plugin hello capabilities",
    );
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
    const { calls, cli } = fakeConsole({
      [`GET ${AT}`]: { body: { ...DETAIL, settings: [SETTING, TEAM] } },
      "GET /api/v1/me": { body: ME },
      [`PUT ${AT}/secrets/teamToken/keys/T0003`]: { status: 204 },
      [`DELETE ${AT}/secrets/teamToken/keys/T0001`]: { status: 204 },
    });
    const shown = await cli("plugin hello settings");
    expect(shown.out()).toContain("  teamToken (secret, per key): 2 of 50 keys  Bot token\n");
    expect(shown.out()).toMatch(/\n {4}T0001: set [^\n]* from slack\.com\n {4}T0002: set /);
    const sealed = await cli("plugin hello secret teamToken --key T0003", {
      readStdin: async () => "xoxb-s3cret\n",
    });
    expect(calls.at(-1)?.key).toBe(`PUT ${AT}/secrets/teamToken/keys/T0003`);
    expect(calls.at(-1)?.body).toEqual({ value: "xoxb-s3cret" });
    expect(sealed.out()).toContain("Set the secret teamToken under T0003 of hello");
    expect(sealed.out()).not.toContain("xoxb-s3cret");
    const removed = await cli("plugin hello secret teamToken --key T0001 --remove");
    expect(calls.at(-1)?.key).toBe(`DELETE ${AT}/secrets/teamToken/keys/T0001`);
    expect(removed.out()).toContain("Removed the secret teamToken under T0001 of hello.");
  });

  it("enables with consent to every capability after saying what each opens", async () => {
    const TWO = { ...DETAIL, state: "installed", capabilities: ["files", "jobs"] };
    const { calls, cli } = fakeConsole({
      [`GET ${AT}`]: { body: TWO },
      "GET /api/v1/me": { body: ME },
      [`POST ${AT}/enable`]: {
        body: { ...TWO, board: { key: "hello-board", name: "Hello board" }, projects: "all" },
      },
    });
    const changes = () => calls.filter((call) => !call.key.startsWith("GET "));
    // Without consent to every capability: what each opens is said, and nothing is asked of the console.
    const asked = await cli("plugin hello enable", { exit: EXIT.usage });
    expect(asked.out()).toContain("hello requires 2 capabilities:\n  files: opens ");
    expect(asked.out()).toContain("\n  jobs: opens ");
    expect(asked.err()).toContain("--consent files,jobs. Not named: files, jobs.");
    // One of the two named is no consent to the other, which is the one said.
    const half = await cli("plugin hello enable --consent files", { exit: EXIT.usage });
    expect(half.err()).toContain("--consent files,jobs. Not named: jobs.");
    expect(changes()).toEqual([]);
    const enabled = await cli(
      "plugin hello enable --consent files,jobs --board new --set greeting=Hey",
    );
    expect(changes().map((call) => call.body)).toEqual([
      {
        consent: ["files", "jobs"],
        board: { create: { key: "hello-board", name: "Hello board", description: "" } },
        projects: "all",
        settings: { greeting: "Hey" },
      },
    ]);
    expect(enabled.out()).toContain(
      "Enabled hello, with the board project hello-board; on every project.",
    );
    expect(enabled.out()).not.toContain("The workspace has no time zone");
    await cli("plugin hello enable --consent files --consent jobs --board ops --projects web,ops");
    expect(calls.at(-1)?.body).toEqual({
      consent: ["files", "jobs"],
      board: { project: "ops" },
      projects: ["web", "ops"],
    });
  });

  it("says as it enables that a time of day runs on UTC while the workspace has no time zone", async () => {
    const { cli } = fakeConsole({
      [`GET ${AT}`]: { body: { ...DETAIL, state: "installed" } },
      "GET /api/v1/me": { body: ME },
      [`POST ${AT}/enable`]: {
        body: { ...DETAIL, board: null, projects: "all", needsTimeZone: true },
      },
    });
    const told = await cli("plugin hello enable --consent files");
    expect(told.out()).toContain(
      "The workspace has no time zone: the plugin's times of day run on UTC until an administrator sets one, with console workspace edit --time-zone <zone>.",
    );
  });

  it("makes the plugin's project with the mark the plugin names (ADR-0155)", async () => {
    // One that names none sends none, as the first enabling holds.
    const { calls, cli } = fakeConsole({
      [`GET ${AT}`]: {
        body: {
          ...DETAIL,
          state: "installed",
          boardDefaults: { ...DETAIL.boardDefaults, glyph: "calendar", color: "teal" },
        },
      },
      "GET /api/v1/me": { body: ME },
      [`POST ${AT}/enable`]: {
        body: { ...DETAIL, board: { key: "hello-board", name: "Hello board" }, projects: "all" },
      },
    });
    await cli("plugin hello enable --consent files --board new");
    expect(calls.at(-1)?.body).toMatchObject({
      board: {
        create: {
          key: "hello-board",
          name: "Hello board",
          description: "",
          color: "teal",
          glyph: "calendar",
        },
      },
    });
  });

  describe("its settings", () => {
    const ofType = (key: string, type: string, of: string | null = null) => ({
      ...SETTING,
      key,
      type,
      of,
      set: false,
      value: null,
      default: null,
      max: null,
    });
    const settings = [
      SETTING,
      SECRET,
      ofType("count", "number"),
      ofType("loud", "boolean"),
      ofType("tags", "list"),
      ofType("sizes", "list", "number"),
    ];
    const set = () =>
      fakeConsole({
        [`GET ${AT}`]: { body: { ...DETAIL, settings } },
        "GET /api/v1/me": { body: ME },
        [`PATCH ${AT}/settings`]: { body: DETAIL },
      });

    it("are shown with their types and values", async () => {
      const shown = await set().cli("plugin hello settings");
      expect(shown.out()).toContain('Settings of hello:\n  greeting (text): "Hi"  Greeting');
    });

    it("are changed as their types have it, none of them left as the text that was typed", async () => {
      const { calls, cli } = set();
      const pairs = ["greeting=a=b", "count=-1.5", "loud=false", "tags=a, b,,c", "sizes=1,20"];
      await cli(["plugin", "hello", "settings", ...pairs.flatMap((pair) => ["--set", pair])]);
      expect(calls.at(-1)?.body).toEqual({
        values: {
          greeting: "a=b",
          count: -1.5,
          loud: false,
          tags: ["a", "b", "c"],
          sizes: [1, 20],
        },
      });
      // An empty value clears one.
      await cli("plugin hello settings --set greeting= --set count=");
      expect(calls.at(-1)?.body).toEqual({ values: { greeting: null, count: null } });
    });

    it.each([
      ["count=three", "Not a number for the setting count: three"],
      ["sizes=1,x", "Not a number for the setting sizes: x"],
      ["loud=yes", "The setting loud is true or false: yes"],
      [
        "nothing=x",
        "Not a setting of hello: nothing. Its settings: greeting, token, count, loud, tags, sizes",
      ],
      ["greeting", "Not a setting, as <key>=<value>: greeting"],
      ["=x", "Not a setting, as <key>=<value>: =x"],
    ])("are not changed by %s", async (pair, says) => {
      await set().refuses(`plugin hello settings --set ${pair}`, says);
    });

    it("hold a secret that no argument sets: the value is typed at a prompt or read from standard input, and said nowhere", async () => {
      const { calls, cli, refuses } = fakeConsole({
        [`GET ${AT}`]: { body: { ...DETAIL, settings } },
        "GET /api/v1/me": { body: ME },
        [`PUT ${AT}/secrets/token`]: { status: 204 },
        [`DELETE ${AT}/secrets/token`]: { status: 204 },
      });
      await refuses(
        "plugin hello settings --set token=s3cret",
        /^(?![\s\S]*s3cret)token is a secret: console plugin hello secret token/,
      );
      const sealed = await cli("plugin hello secret token", { readStdin: async () => "s3cret\n" });
      expect(calls.at(-1)?.key).toBe(`PUT ${AT}/secrets/token`);
      expect(calls.at(-1)?.body).toEqual({ value: "s3cret" });
      expect(sealed.out() + sealed.err()).not.toContain("s3cret");
      // At a terminal the value is typed unseen, after a prompt naming the secret; it reaches the
      // console and nothing the command prints.
      const prompts: string[] = [];
      const typed = await cli("plugin hello secret token", {
        readStdin: async () => {
          throw new Error("standard input is not read when the terminal is asked");
        },
        readSecret: async (prompt) => {
          prompts.push(prompt);
          return "typ3d\n";
        },
      });
      expect(prompts).toEqual(["Secret token of hello (typed unseen; Enter ends it): "]);
      expect(calls.at(-1)?.body).toEqual({ value: "typ3d" });
      expect(typed.out() + typed.err()).not.toContain("typ3d");
      await refuses(
        "plugin hello secret token",
        /Type the value at the prompt, or redirect a file into it[\s\S]*Never give it on the command line/,
      );
      await cli("plugin hello secret token --remove");
      expect(calls.at(-1)?.key).toBe(`DELETE ${AT}/secrets/token`);
    });
  });

  it("grants a role to a person by login, to everyone, a project, a plugin or a team, and takes a grant back by its id", async () => {
    const { calls, cli, refuses } = fakeConsole({
      "GET /api/v1/me": { body: ME },
      "GET /api/v1/people?login=bob": peopleOf(BOB),
      [`POST ${AT}/grants`]: { status: 201, body: GRANT },
      [`DELETE ${AT}/grants/${GRANT.id}`]: { body: GRANT },
    });
    const granted = await cli("plugin hello grant greeter --person bob");
    expect(calls.at(-1)?.body).toEqual({ role: "greeter", person: BOB.id });
    expect(granted.out()).toContain(`Granted: ${GRANT.id}  greeter to person bob  since`);
    for (const [flag, to] of [
      ["--everyone", { everyone: true }],
      ["--project ops", { project: "ops" }],
      ["--plugin messenger", { plugin: "messenger" }],
      ["--team platform", { team: "platform" }],
    ] as const) {
      await cli(`plugin hello grant greeter ${flag}`);
      expect(calls.at(-1)?.body).toEqual({ role: "greeter", ...to });
    }
    await refuses(
      "plugin hello grant greeter",
      "Say whom, one of the five: console plugin hello grant",
    );
    const revoked = await cli(`plugin hello revoke ${GRANT.id}`);
    expect(calls.at(-1)?.key).toBe(`DELETE ${AT}/grants/${GRANT.id}`);
    expect(revoked.out()).toContain("Revoked: ");
  });

  it("disables a plugin, and says that what the console kept of it stays", async () => {
    const { calls, cli } = fakeConsole({
      [`POST ${AT}/disable`]: { body: { ...DETAIL, state: "disabled" } },
    });
    const disabled = await cli("plugin hello disable");
    expect(calls.map((call) => call.key)).toEqual([`POST ${AT}/disable`]);
    expect(disabled.out()).toContain("Disabled hello:");
    expect(disabled.out()).toContain("what the console kept of it stays");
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
    const { cli } = fakeConsole({
      [`GET ${IN}/rules`]: { body: ruled },
      "GET /api/v1/me": { body: ME },
      [`GET ${IN}/tasks/7`]: { body: TASK },
      [`POST ${IN}/runs`]: { status: 201, body: RUN },
      [`GET ${IN}/tasks/${TASK.id}/comments`]: { body: { items: [] } },
      [`GET ${IN}/decisions?task=${TASK.id}`]: pageOf(),
      [`GET ${IN}/runs?task=${TASK.id}&brief=true`]: pageOf(),
      [OPEN_RUNS]: pageOf(RUN),
    });
    const h = await cli("rules");
    expect(h.out()).toContain(
      "## Plugins\n\n- hello (Hello): Keeps greetings as records; greet someone with greet. Start with console plugin hello.\n- leave (Leave): Leave requests and their approval. Start with console plugin leave.",
    );
    const taken = await cli("take 7");
    expect(taken.out()).toMatch(/Ask before pushing\.[\s\S]*## Plugins[\s\S]*Then, as it goes:/);
    // The workspace's rules alone, with every plugin the person may use; none named, nothing said.
    const bare = fakeConsole({
      "GET /api/v1/rules": { body: { ...RULES.workspace, plugins: [] } },
      "GET /api/v1/me": { body: ME },
    });
    const w = await bare.cli("rules", { env: UNBOUND });
    expect(w.out()).not.toContain("## Plugins");
  });
});
