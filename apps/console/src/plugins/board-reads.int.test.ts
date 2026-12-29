import {
  projectPath,
  REST_ROUTES,
  type RestTask,
  restCommentSchema,
  restDecisionSchema,
  restDocumentSchema,
  restGoalSchema,
  restProjectsSchema,
  restRunSchema,
  restTaskSchema,
  restTasksSchema,
} from "@skillcdn/console/api";
import type { PluginCaller } from "@skillcdn/console/plugin";
import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "../db/client.js";
import { recordPluginFailure } from "../db/queries/plugins.js";
import { ensureWorkspace } from "../db/queries/workspaces.js";
import { apiOf, boardOf } from "../testing/api.js";
import { createFixtureProvider } from "../testing/fixture-provider.js";
import { CONSOLE, callersOf } from "../testing/plugin-callers.js";
import { PluginBoard } from "./board.js";

// What a plugin reads of the board's projects through `ctx.console`, and the pages it writes
// (docs/specs/plugins/board.md, "The board" and docs/specs/plugins/context.md, "The context"):
// within the projects it is placed on (ADR-0080), and for a person nothing of a project closed to
// them, a plugin that acts for an administrator included (ADR-0072). The plugin `hr` is on the
// project `alpha` and not on `beta`, both private; Bob works in the one and Dana in the other, and
// Alice administers, a member of neither. The board is called as the plugins' host calls it. On a
// database of its own.

const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider("gh")],
  admins: ["alice"],
  listed: ["alice", "bob", "dana"],
});
const api = apiOf(h);
const { send, sendAs, readAs } = api;

const ids = new Map<string, string>();
const idOf = (login: string): string => ids.get(login) ?? "";
const { person, plugin } = callersOf(idOf);

/** One of each thing a project holds, by what a read names it by. */
interface Things {
  readonly task: RestTask;
  readonly decision: string;
  readonly run: string;
  readonly comment: string;
}
type Key = "alpha" | "beta";
const things = {} as Record<Key, Things>;
let board: PluginBoard;
let alice: string;
let bob: string;

/** One call on the board by the plugin `hr`, which is on `alpha` alone and was enabled by Alice. */
const call = (
  caller: PluginCaller,
  member: string,
  method: string,
  args: readonly unknown[],
  consent: readonly string[] = ["board:read"],
) =>
  board.call(
    {
      key: "hr",
      manifest: { roles: { member: {}, hr: {} }, defaultRole: "member" },
      install: { projects: ["alpha"], boardProjectId: undefined, enabledBy: idOf("alice") },
      collections: [],
      caller,
      consent,
    } as never,
    member,
    method,
    args,
  );

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  const dana = await h.signIn("dana");
  for (const [login, cookie] of [
    ["alice", alice],
    ["bob", bob],
    ["dana", dana],
  ] as const) {
    ids.set(login, await api.idOf(cookie));
  }
  for (const [key, login, cookie] of [
    ["alpha", "bob", bob],
    ["beta", "dana", dana],
  ] as const) {
    const at = projectPath(key);
    await h.project(alice, { key, name: key, visibility: "private" });
    const listed = await send(alice, "POST", `${at}/members`, {
      personId: idOf(login),
      role: "owner",
    });
    expect(listed.status, await listed.clone().text()).toBe(201);
    expect((await send(alice, "DELETE", `${at}/members/${idOf("alice")}`)).status).toBe(204);
    const task = await sendAs(restTaskSchema, cookie, "POST", `${at}/tasks`, { title: "Draw" });
    const run = await sendAs(restRunSchema, cookie, "POST", `${at}/runs`, { taskId: task.id });
    const decision = await sendAs(restDecisionSchema, cookie, "POST", `${at}/decisions`, {
      question: "Which?",
      options: [{ label: "a" }, { label: "b" }],
    });
    const comment = await sendAs(
      restCommentSchema,
      cookie,
      "POST",
      `${at}/tasks/${task.id}/comments`,
      { body: "Here." },
    );
    await sendAs(restDocumentSchema, cookie, "PUT", `${at}/docs/guide`, {
      title: "Guide",
      body: "How it goes.",
    });
    things[key] = { task, decision: decision.id, run: run.id, comment: comment.id };
  }
  const workspace = await ensureWorkspace(h.database, { name: "Acme", now: new Date() });
  board = new PluginBoard({
    database: h.database,
    workspace: async () => workspace,
    clock: { now: () => new Date() },
  });
});

/** The reads that name a project, and what each answers of the things in it. */
const BY_PROJECT: readonly [string, string, (key: Key) => unknown[], (key: Key) => object][] = [
  ["console.tasks", "list", (key) => [key], (key) => [{ id: things[key].task.id }]],
  [
    "console.tasks",
    "get",
    (key) => [key, things[key].task.number],
    (key) => ({ id: things[key].task.id }),
  ],
  ["console.decisions", "list", (key) => [key], (key) => [{ id: things[key].decision }]],
  ["console.documents", "list", (key) => [key], () => [{ path: "guide" }]],
  ["console.documents", "read", (key) => [key, "guide"], () => ({ body: "How it goes." })],
  ["console.runs", "list", (key) => [key], (key) => [{ id: things[key].run }]],
];
/** The reads that name a thing by its id, which say nothing of one out of reach. */
const BY_ID: readonly [string, "decision" | "run" | "comment"][] = [
  ["console.decisions", "decision"],
  ["console.runs", "run"],
  ["console.comments", "comment"],
];

describe("what a plugin reads of a project it is on", () => {
  it.each(BY_PROJECT)(
    "%s.%s: what the project holds, for its member, an administrator and the console, and for nobody else",
    async (member, method, args, holds) => {
      for (const caller of [
        person("bob"),
        person("bob", "an agent of his"),
        plugin("bob"),
        person("alice"),
        CONSOLE,
        plugin(null),
      ]) {
        expect(await call(caller, member, method, args("alpha"))).toMatchObject(holds("alpha"));
      }
      // Dana is not in the project; and Alice, whom another plugin acts for, is a member there
      // and no administrator.
      for (const caller of [person("dana"), plugin("dana"), plugin("alice")]) {
        await expect(call(caller, member, method, args("alpha"))).rejects.toMatchObject({
          code: "plugin.not_found",
        });
      }
      await expect(call(person("bob"), member, method, args("alpha"), [])).rejects.toMatchObject({
        code: "plugin.forbidden",
      });
    },
  );

  it.each(BY_ID)(
    "%s.get: a %s by its id, for the same, and nothing for anyone else",
    async (member, thing) => {
      const id = things.alpha[thing];
      for (const caller of [person("bob"), plugin("bob"), person("alice"), CONSOLE, plugin(null)]) {
        expect(await call(caller, member, "get", [id])).toMatchObject({ id });
      }
      for (const caller of [person("dana"), plugin("dana"), plugin("alice")]) {
        expect(await call(caller, member, "get", [id])).toBeNull();
      }
      expect(await call(CONSOLE, member, "get", ["no id"])).toBeNull();
      await expect(call(person("bob"), member, "get", [id], [])).rejects.toMatchObject({
        code: "plugin.forbidden",
      });
    },
  );
});

describe("a project the plugin is not on", () => {
  it.each(BY_PROJECT)("is closed to it: %s.%s, whoever calls", async (member, method, args) => {
    for (const caller of [person("dana"), person("alice"), CONSOLE, plugin(null)]) {
      await expect(call(caller, member, method, args("beta"))).rejects.toMatchObject({
        code: "plugin.forbidden",
      });
    }
  });

  it.each(BY_ID)("is closed to it: %s.get, whoever calls", async (member, thing) => {
    for (const caller of [person("dana"), person("alice"), CONSOLE, plugin(null)]) {
      expect(await call(caller, member, "get", [things.beta[thing]])).toBeNull();
    }
  });
});

describe("the projects a plugin lists", () => {
  const listed = async (caller: PluginCaller, ...consent: string[]) =>
    ((await call(caller, "console.projects", "list", [], consent)) as { key: string }[])
      .map(({ key }) => key)
      .toSorted();
  const READ = "projects:read";
  const ALL = "projects:read:all";

  it("are those its caller sees, or with projects:read:all every one, and never more than a person sees whom it acts for", async () => {
    expect(await listed(person("bob"), READ)).toEqual(["alpha"]);
    expect(await listed(person("alice"), READ)).toEqual(["alpha", "beta"]);
    expect(await listed(person("bob"), READ, ALL)).toEqual(["alpha", "beta"]);
    expect(await listed(CONSOLE, ALL)).toEqual(["alpha", "beta"]);
    expect(await listed(plugin("bob"), READ, ALL)).toEqual(["alpha"]);
    expect(await listed(plugin("alice"), READ, ALL)).toEqual([]);
    // As the console's own page lists them.
    const { items } = await readAs(restProjectsSchema, bob, REST_ROUTES.projects);
    expect(items.map(({ key }) => key)).toEqual(["alpha"]);
    for (const [caller, held] of [
      [CONSOLE, READ],
      [plugin(null), READ],
      [person("bob"), "board:read"],
    ] as const) {
      await expect(listed(caller, held)).rejects.toMatchObject({ code: "plugin.forbidden" });
    }
  });

  it("are read one by one, and with who is in them, the same way", async () => {
    const read = (login: string, method: string, key: string) =>
      call(person(login), "console.projects", method, [key], [READ]);
    expect(await read("bob", "get", "alpha")).toMatchObject({ key: "alpha" });
    expect(await read("bob", "get", "beta")).toBeNull();
    expect(await read("bob", "members", "alpha")).toMatchObject([
      { person: { login: "bob" }, role: "owner" },
    ]);
    expect(await read("bob", "members", "beta")).toEqual([]);
  });
});

describe("the tasks a plugin lists", () => {
  let goal: string;

  beforeAll(async () => {
    const at = projectPath("alpha");
    goal = (await sendAs(restGoalSchema, bob, "POST", `${at}/goals`, { title: "Ship" })).id;
    expect(
      (
        await send(alice, "POST", REST_ROUTES.categories, {
          key: "ink",
          name: "Ink",
          color: "blue",
        })
      ).status,
    ).toBe(201);
    for (const task of [
      { title: "Ink it", category: "ink" },
      { title: "Ship it", goalId: goal },
      { title: "Soon", dueOn: "2027-01-02" },
      { title: "Bob's", workerIds: [idOf("bob")] },
    ]) {
      await sendAs(restTaskSchema, bob, "POST", `${at}/tasks`, task);
    }
    const gone = await sendAs(restTaskSchema, bob, "POST", `${at}/tasks`, { title: "Put away" });
    expect((await send(bob, "POST", `${at}/tasks/${gone.id}/archive`)).status).toBeLessThan(300);
  });

  const titles = async (filter?: unknown): Promise<string[]> =>
    (
      (await call(CONSOLE, "console.tasks", "list", [
        "alpha",
        ...(filter === undefined ? [] : [filter]),
      ])) as RestTask[]
    ).map(({ title }) => title);

  it.each([
    ["its category", () => ({ category: "ink" }), ["Ink it"]],
    ["its goal", () => ({ goal }), ["Ship it"]],
    ["the day it is due by", () => ({ dueBy: "2027-01-03" }), ["Soon"]],
    ["who works on it", () => ({ worker: idOf("bob"), state: "idea" }), ["Bob's"]],
    ["a word in it", () => ({ q: "ink" }), ["Ink it"]],
    ["its state", () => ({ state: "in_progress" }), ["Draw"]],
    ["being put away", () => ({ archived: true }), ["Put away"]],
  ])("are found by %s", async (_, filter, found) => {
    expect(await titles(filter())).toEqual(found);
  });

  it("are the project's that are not put away, a page at a time as the plugin asks", async () => {
    const all = await titles();
    expect(all.toSorted()).toEqual(["Bob's", "Draw", "Ink it", "Ship it", "Soon"]);
    expect(await titles({ limit: 2, offset: 1 })).toEqual(all.slice(1, 3));
    const { items } = await readAs(restTasksSchema, bob, `${projectPath("alpha")}/tasks`);
    expect(items.map(({ title }) => title)).toEqual(all);
    expect((await titles({ unassigned: true })).toSorted()).not.toContain("Bob's");
    expect(await titles({ open: false })).toEqual([]);
  });

  it.each([
    [{ dueBy: "2027-02-30" }],
    [{ worker: "bob" }],
    [{ goal: "Ship" }],
    [{ state: "lost" }],
    [{ limit: 10_000 }],
    [{ offset: -1 }],
    ["ink"],
  ])(
    "are not looked for by %j, which the database would refuse or no page holds",
    async (filter) => {
      await expect(titles(filter)).rejects.toMatchObject({ code: "plugin.invalid_args" });
    },
  );
});

describe("the words a plugin writes on the board", () => {
  const ID = "11111111-2222-4333-8444-555555555555";
  let task: number;
  beforeAll(async () => {
    const made = await call(
      CONSOLE,
      "console.tasks",
      "create",
      ["alpha", { title: "Its own" }],
      ["board:tasks"],
    );
    task = (made as RestTask).number;
  });
  const tasks = (method: string, ...args: unknown[]) =>
    call(CONSOLE, "console.tasks", method, ["alpha", ...args], ["board:tasks"]);
  const asks = (given: object) =>
    call(
      CONSOLE,
      "console.decisions",
      "ask",
      [
        "alpha",
        {
          question: "Which?",
          options: [{ label: "a" }, { label: "b" }],
          about: { collection: "requests", id: ID },
          ...given,
        },
      ],
      ["board:decisions"],
    );
  const answers = (given: object) =>
    call(CONSOLE, "console.decisions", "answer", [ID, given, { for: ID }], ["people:act"]);
  const writes = (given: object) =>
    call(
      CONSOLE,
      "console.documents",
      "write",
      ["alpha", "plugins/hr/words", { title: "Words", body: "Fine.", ...given }],
      ["board:documents"],
    );

  /** Every text of a write, how much of it is taken, and the write with it. */
  const FIELDS: readonly (readonly [string, number, (text: string) => Promise<unknown>])[] = [
    ["a task's title", 200, (title) => tasks("create", { title })],
    ["a task's body", 20_000, (body) => tasks("create", { title: "T", body })],
    [
      "a link's label",
      120,
      (label) => tasks("create", { title: "T", links: [{ url: "https://example.com/", label }] }),
    ],
    ["a new title", 200, (title) => tasks("update", task, { title })],
    ["a new body", 20_000, (body) => tasks("update", task, { body })],
    ["a comment", 20_000, (text) => tasks("comment", task, text)],
    ["a question", 500, (question) => asks({ question })],
    ["a question's body", 20_000, (body) => asks({ body })],
    ["an option", 120, (label) => asks({ options: [{ label }, { label: "b" }] })],
    ["an answer in a person's own words", 120, (own) => answers({ own })],
    ["the note of an answer", 4000, (note) => answers({ option: "a", note })],
    ["a page's title", 200, (title) => writes({ title })],
    ["a page's body", 64_000, (body) => writes({ body })],
  ];
  /** What a write is refused for: its words, or nothing where they fit and something else was amiss. */
  const refusal = async (write: Promise<unknown>): Promise<string> => {
    const said = await write.then(
      () => "",
      (error: unknown) => {
        expect(error).toMatchObject({ code: expect.stringMatching(/^plugin\./) });
        return (error as Error).message;
      },
    );
    return said.includes("does not fit") ? said : "";
  };

  it.each(FIELDS)("are held to the rule of every text: %s", async (_, most, write) => {
    expect(await refusal(write("Nine to five."))).toBe("");
    for (const [hidden, codePoint, at] of [
      ["\u{E0069}\u{E0067}", "U+E0069", 13],
      ["\u0000", "U+0000", 14],
      ["\uD83D", "U+D83D", 14],
    ] as const) {
      expect(await refusal(write(`Nine to five.${hidden}`)), codePoint).toContain(
        `holds a character that does not show, ${codePoint}, at character ${at}`,
      );
    }
    // Over its bound, for that and at once, whatever it is made of.
    expect(await refusal(write(`\u{E0069}${"a".repeat(most)}`))).toMatch(
      /does not fit.*(?:big|long)/i,
    );
  });

  it("say what went wrong with it, whatever its error holds and wherever that is cut", async () => {
    const workspace = await ensureWorkspace(h.database, { name: "Acme", now: new Date() });
    for (const [problem, kept] of [
      [`${"x".repeat(499)}\u{1F600}`, "x".repeat(499)],
      ["the page\u0000 of \uD83D hides\u{E0069}", "the page of \uFFFD hides"],
    ] as const) {
      await recordPluginFailure(h.database, {
        workspaceId: workspace.id,
        key: "hr",
        problem,
        now: new Date(),
      });
      const { rows } = await drizzleOf(h.database).execute<{ problem: string }>(
        sql`select data->>'problem' as problem from events where kind = 'plugin.failed' order by id desc limit 1`,
      );
      expect(rows).toEqual([{ problem: kept }]);
    }
  });
});

describe("the pages a plugin writes", () => {
  const write = (path: string, page: unknown, consent = ["board:documents"], project = "alpha") =>
    call(CONSOLE, "console.documents", "write", [project, path, page], consent);
  const page = { title: "Hours", body: "Nine to five." };

  it("are under its own folder, marked as its own, and written over from the version it read", async () => {
    expect(await write("plugins/hr/hours", page)).toMatchObject({
      path: "plugins/hr/hours",
      version: 1,
      plugin: "hr",
    });
    expect(
      await write("plugins/hr/hours", { ...page, body: "Ten to six.", baseVersion: 1 }),
    ).toMatchObject({ version: 2, body: "Ten to six." });
    await expect(write("plugins/hr/hours", { ...page, baseVersion: 1 })).rejects.toMatchObject({
      code: "plugin.invalid_args",
      message: expect.stringContaining("document.conflict"),
    });
    const read = await readAs(
      restDocumentSchema,
      bob,
      `${projectPath("alpha")}/docs/${encodeURIComponent("plugins/hr/hours")}`,
    );
    expect(read).toMatchObject({ body: "Ten to six.", plugin: "hr" });
  });

  it("are written only where none stands yet from version 0, what stands there kept", async () => {
    const first = { title: "Rooms", body: "Two on the third floor.", baseVersion: 0 };
    expect(await write("plugins/hr/rooms", first)).toMatchObject({ version: 1, plugin: "hr" });
    // The same words again are no page of its own either: whoever says none is there is told.
    for (const page of [first, { ...first, body: "None." }]) {
      await expect(write("plugins/hr/rooms", page)).rejects.toMatchObject({
        code: "plugin.invalid_args",
        message: expect.stringMatching(/^document\.conflict: /),
      });
    }
    expect(
      await call(
        CONSOLE,
        "console.documents",
        "read",
        ["alpha", "plugins/hr/rooms"],
        ["board:read"],
      ),
    ).toMatchObject({ version: 1, body: "Two on the third floor." });
    await expect(write("plugins/hr/more", { ...first, baseVersion: -1 })).rejects.toMatchObject({
      code: "plugin.invalid_args",
    });
  });

  it.each([
    ["guide"],
    ["rules"],
    ["plugins/hr"],
    ["plugins/hrx/hours"],
    ["plugins/other/hours"],
    ["plugins/hr/../../rules"],
    ["plugins/hr/"],
  ])("are nowhere else: not at %s", async (path) => {
    await expect(write(path, page)).rejects.toMatchObject({ code: "plugin.forbidden" });
  });

  it("want the capability, the project, and a page that fits one", async () => {
    await expect(write("plugins/hr/x", page, ["board:read"])).rejects.toMatchObject({
      code: "plugin.forbidden",
    });
    await expect(write("plugins/hr/x", page, ["board:documents"], "beta")).rejects.toMatchObject({
      code: "plugin.forbidden",
    });
    for (const wrong of [
      { title: "", body: "x" },
      { title: "x", body: "x".repeat(64_001) },
      null,
    ]) {
      await expect(write("plugins/hr/x", wrong)).rejects.toMatchObject({
        code: "plugin.invalid_args",
      });
    }
  });
});
