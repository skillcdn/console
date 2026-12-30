import { createHmac } from "node:crypto";
import process from "node:process";
import {
  CLAIM_PATH,
  connectPath,
  pluginPath,
  projectPath,
  REST_ROUTES,
  restClaimSchema,
  restConnectionSchema,
  restErrorSchema,
  restEventsSchema,
  restPluginDetailSchema,
  restPluginFileHandleSchema,
  restPluginInvocationSchema,
  restProjectRulesSchema,
  restProjectSchema,
  restRulesSchema,
  restSkillCodeSchema,
  restSkillFindSchema,
  restSkillLoadSchema,
  restSkillRowsSchema,
  restSkillsSchema,
} from "@skillcdn/console/api";
import { beforeAll, describe, expect, it } from "vitest";
import { apiOf } from "../testing/api.js";
import { SIGN_IN_URL } from "../testing/harness.js";
import { pluginApiOf, pluginsOn } from "../testing/plugin-console.js";
import { GATE_PLUGIN_DIR } from "../testing/plugins.js";

// The way an agent works a plugin (docs/specs/plugins/rest-and-command.md, "REST" and "The
// command"), against a real database and a real host: a command by the words as typed, parsed by
// the console against the definition; a command and a query by name; the endpoints, a person's and
// a webhook's with its signature; the plugins named after the rules; a plugin's skills as a pack of
// its own; and the run a command is written on. Needs PostgreSQL and the compiled host.

const h = pluginsOn(
  process.env,
  { gate: GATE_PLUGIN_DIR },
  {
    // A clock that stands still, so that the minute of the webhook bound never rolls over mid-test.
    clock: { now: () => new Date("2026-11-02T10:00:00.000Z") },
    plugins: () => ({ webhooksPerMinute: 2 }),
  },
);
const { get, send, readAs, sendAs, idOf, makeAgent } = apiOf(h);
const { enable, listIn } = pluginApiOf(h);
let admin: string;
let member: string;
let bobId: string;
const AT = pluginPath("gate");

/** Runs a command or a query by its words, as the command does. */
async function invoke(
  cookie: string,
  argv: readonly string[],
  extra: Record<string, unknown> = {},
): Promise<Response> {
  return send(cookie, "POST", pluginPath("gate", "invoke"), { argv, ...extra });
}

/** Enables the plugin with this board project, or enables it again with another, or with none. */
const enableOn = (board: Record<string, unknown> | null) =>
  enable(admin, "gate", {
    consent: ["endpoints", "files"],
    board,
    projects: ["gate-board"],
  });

beforeAll(async () => {
  admin = await h.signIn("alice");
  member = await h.signIn("bob");
  bobId = await idOf(member);
  // A project the plugin is not on, beside the board project the enabling makes.
  const elsewhere = await send(admin, "POST", REST_ROUTES.projects, {
    key: "ops",
    name: "Operations",
    visibility: "workspace",
  });
  expect(elsewhere.status).toBe(201);
  const detail = await enableOn({
    create: { key: "gate-board", name: "Gate board", description: "Where the gate decides." },
  });
  expect(detail.board?.key).toBe("gate-board");
  // The board project is private: bob is listed in it, so that he works there.
  await listIn(admin, "gate-board", bobId);
}, 120_000);

describe("the mark of a plugin's board project (ADR-0155)", () => {
  it("reads an icon the pack does not have as none, makes a project without a mark where none was sent, and refuses one sent that the pack lacks", async () => {
    // The fixture names `turnstile`, which is no icon of this console's pack: none, and the
    // colour stands.
    const detail = await readAs(restPluginDetailSchema, admin, AT);
    expect(detail.boardDefaults).toMatchObject({
      key: "gate-board",
      glyph: null,
      color: "orange",
    });
    // The enabling above sent no mark: the project has what any has without one.
    const project = await readAs(restProjectSchema, admin, projectPath("gate-board"));
    expect(project).toMatchObject({ glyph: null, color: null });
    // What is sent is held to the pack and the vocabulary, as a project's own form is.
    const consent = ["endpoints", "files"];
    for (const mark of [{ glyph: "turnstile" }, { color: "crimson" }, { glyph: "<svg>" }]) {
      const refused = await send(admin, "POST", pluginPath("gate", "enable"), {
        consent,
        board: { create: { key: "gate-two", name: "Gate two", description: "", ...mark } },
        projects: "all",
      });
      expect(refused.status, JSON.stringify(mark)).toBe(400);
    }
    expect((await get(admin, projectPath("gate-two"))).status).toBe(404);
  });
});

describe("a command by the words as typed", () => {
  it("is parsed by the console against the definition: positionals, flags, lists, booleans, a person, a project", async () => {
    const response = await invoke(member, [
      "plan",
      "Fix the gate",
      "--when",
      "2026-11-02",
      "--count=3",
      "--tags",
      "a,b",
      "--tags",
      "c",
      "--urgent",
      "--kind",
      "small",
      "--who",
      "me",
      "--where",
      "gate-board",
      "--token",
      "hush",
    ]);
    expect(response.status).toBe(200);
    const result = restPluginInvocationSchema.parse(await response.json());
    expect(result.kind).toBe("command");
    expect(result.text).toBe("planned Fix the gate (urgent)");
    expect(result.waiting).toBeNull();
    const data = result.data as {
      args: Record<string, unknown>;
      caller: { kind: string; person: { login: string }; roles: string[] };
    };
    expect(data.args).toEqual({
      title: "Fix the gate",
      when: "2026-11-02",
      count: 3,
      tags: ["a", "b", "c"],
      urgent: true,
      kind: "small",
      who: { id: bobId, login: "bob", name: null },
      where: { id: expect.any(String), key: "gate-board", name: "Gate board" },
      token: "hush",
    });
    expect(data.caller).toMatchObject({
      kind: "person",
      person: { login: "bob" },
      roles: ["clerk"],
    });
    // The event: the command, its outcome, the arguments with the secret one hidden.
    const events = await readAs(restEventsSchema, admin, pluginPath("gate", "events"));
    const command = events.items.find((event) => event.kind === "plugin.command");
    expect(command?.data).toMatchObject({
      command: "plan",
      outcome: "ok",
      args: { title: "Fix the gate", token: "[hidden]", who: "me" },
    });
    expect(command?.runId).toBeNull();
  });

  it("refuses the first word that does not fit, naming it", async () => {
    const cases: [string[], string][] = [
      [["plan"], "title is required"],
      [["plan", "x", "y"], '"y" is one word too many: the command takes 1 positional argument'],
      [["plan", "x", "--nope", "1"], "--nope is not an argument of this command"],
      [["plan", "x", "--count", "three"], "count is not a number"],
      [["plan", "x", "--count", "11"], "count is above 10"],
      [["plan", "x", "--kind", "huge"], "kind is one of small, large"],
      [["plan", "x", "--when", "tomorrow"], "when is not a day as YYYY-MM-DD"],
      [["plan", "x", "--who", "nobody"], "who: no person nobody you may see"],
      [["plan", "x", "--where", "secret-ops"], "where: no project secret-ops you may see"],
      [["plan", "x", "--attachment", "not-a-handle"], "attachment: not a file you uploaded"],
      [["--plan"], "the first word names the command or the query"],
    ];
    for (const [argv, message] of cases) {
      const response = await invoke(member, argv);
      expect(response.status, argv.join(" ")).toBe(400);
      const refusal = restErrorSchema.parse(await response.json());
      expect(refusal.error.code).toBe("plugin.invalid_args");
      expect(refusal.error.message, argv.join(" ")).toContain(message);
    }
    // A character that does not show is said by itself too, for a page to say in its own words.
    const hidden = await invoke(member, ["plan", "ab\u200Bc"]);
    expect(hidden.status).toBe(400);
    expect(restErrorSchema.parse(await hidden.json()).error).toEqual({
      code: "plugin.invalid_args",
      message: "title holds a character that does not show, U+200B, at character 3",
      character: { codePoint: "U+200B", line: 1, at: 3, field: "title" },
    });
    // What a phone writes is taken, on one line as in a text.
    const family = "Trip with \u{1F468}\u200D\u{1F469}\u200D\u{1F467}";
    const taken = await invoke(member, ["plan", family]);
    expect(restPluginInvocationSchema.parse(await taken.json()).text).toContain(family);
    // The space bar of a keyboard of Khmer, pressed twice, is one break between two words.
    const twice = await invoke(member, ["plan", "\u1791\u17C5\u200B\u200B\u1795"]);
    expect(restPluginInvocationSchema.parse(await twice.json()).text).toContain(
      "\u1791\u17C5\u200B\u1795",
    );
    const unknown = await invoke(member, ["nothing"]);
    expect(unknown.status).toBe(404);
    expect(restErrorSchema.parse(await unknown.json()).error.code).toBe("plugin.not_found");
    // A role the person does not hold; the administrator holds every role.
    const forbidden = await invoke(member, ["decide"]);
    expect(forbidden.status).toBe(403);
    expect(restErrorSchema.parse(await forbidden.json()).error.code).toBe("plugin.forbidden");
    const decided = await invoke(admin, ["decide"]);
    expect(decided.status).toBe(200);
    expect(restPluginInvocationSchema.parse(await decided.json()).text).toBe("decided");
    // A change needs the console's own pages, or a token.
    const elsewhere = await send({ cookie: member }, "POST", pluginPath("gate", "invoke"), {
      argv: ["plan", "x"],
    });
    expect(elsewhere.status).toBe(403);
  });

  it("says when the command waits for a decision, and writes the caller's open run on the event", async () => {
    // Bob takes a task in the board project: his one open run there is the command's.
    const task = await send(member, "POST", projectPath("gate-board", "tasks"), {
      title: "Open the gate",
    });
    expect(task.status).toBe(201);
    const { id: taskId } = (await task.json()) as { id: string };
    const run = await send(member, "POST", projectPath("gate-board", "runs"), { taskId });
    expect(run.status).toBe(201);
    const { id: runId } = (await run.json()) as { id: string };
    const response = await invoke(member, ["wait"]);
    expect(response.status).toBe(200);
    const result = restPluginInvocationSchema.parse(await response.json());
    expect(result.waiting).toBe("0199c4d8-0000-7000-8000-0000000000d1");
    // What it names is no decision the caller reaches, so it waits in no project the console names.
    expect(result.project).toBeNull();
    const events = await readAs(restEventsSchema, admin, pluginPath("gate", "events"));
    const waited = events.items.find(
      (event) => event.kind === "plugin.command" && event.data.command === "wait",
    );
    expect(waited?.data.outcome).toBe("waiting");
    expect(waited?.runId).toBe(runId);
    // The run named must be the caller's; the caller sees their run through ctx.
    const wrong = await invoke(member, ["wait"], { run: "0199c4d8-0000-7000-8000-0000000000ee" });
    expect(wrong.status).toBe(400);
    const echoed = restPluginInvocationSchema.parse(
      await (await invoke(member, ["echo", "--n", "2"], { run: runId })).json(),
    );
    expect(echoed.kind).toBe("query");
    expect(echoed.data).toMatchObject({
      args: { n: 2 },
      caller: { run: { id: runId }, project: null },
      project: { key: "gate-board" },
    });
    // With no board project the plugin is told of no run, not of one in the project the call is
    // on either, and none can be named (ADR-0080).
    await enableOn(null);
    const on = { project: "gate-board" };
    const boardless = restPluginInvocationSchema.parse(
      await (await invoke(member, ["echo", "--n", "2"], on)).json(),
    );
    expect(boardless.data).toMatchObject({ caller: { run: null, project: { key: "gate-board" } } });
    expect((await invoke(member, ["echo", "--n", "2"], { ...on, run: runId })).status).toBe(400);
    await enableOn({ project: "gate-board" });
  });

  it("takes a file uploaded first, by its handle, for the caller who uploaded it", async () => {
    const form = new FormData();
    form.set("file", new File(["hello"], "notes.txt", { type: "text/plain" }), "notes.txt");
    const uploaded = await h.request(pluginPath("gate", "files"), {
      method: "POST",
      headers: { cookie: member, origin: SIGN_IN_URL },
      body: form,
    });
    expect(uploaded.status).toBe(201);
    const handle = restPluginFileHandleSchema.parse(await uploaded.json());
    expect(handle).toMatchObject({ name: "notes.txt", type: "text/plain", bytes: 5 });
    // Another person's handle is nobody else's.
    const notMine = await invoke(admin, ["plan", "x"], { files: [handle.handle] });
    expect(notMine.status).toBe(400);
    const planned = restPluginInvocationSchema.parse(
      await (await invoke(member, ["plan", "x"], { files: [handle.handle] })).json(),
    );
    expect((planned.data as { args: { attachment: unknown } }).args.attachment).toEqual(handle);
    const twice = await invoke(member, ["plan", "x"], { files: [handle.handle, handle.handle] });
    expect(restErrorSchema.parse(await twice.json()).error.message).toBe(
      "the command takes 1 file, not 2",
    );
  });

  it("runs a command by name with its arguments as JSON, and a query that answers JSON or a file", async () => {
    expect(
      (
        await sendAs(
          restPluginInvocationSchema,
          member,
          "POST",
          pluginPath("gate", "commands", "plan"),
          { args: { title: "By name", urgent: true } },
          200,
        )
      ).text,
    ).toBe("planned By name (urgent)");
    const query = await get(
      member,
      `${pluginPath("gate", "queries", "echo")}?args=${encodeURIComponent(JSON.stringify({ n: 7 }))}`,
    );
    expect(query.status).toBe(200);
    expect(await query.json()).toMatchObject({ args: { n: 7 }, caller: { kind: "person" } });
    const file = await get(member, pluginPath("gate", "queries", "report"));
    expect(file.status).toBe(200);
    expect(file.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(file.headers.get("content-disposition")).toBe('attachment; filename="report.csv"');
    expect(await file.text()).toBe("a,b\n1,2\n");
    // Through invoke, the same file travels as base64, for the command to save.
    const invoked = restPluginInvocationSchema.parse(
      await (await invoke(member, ["report"])).json(),
    );
    expect(invoked.data).toEqual({
      file: {
        name: "report.csv",
        type: "text/csv",
        bytes: 8,
        base64: Buffer.from("a,b\n1,2\n").toString("base64"),
      },
    });
    const badArgs = await get(member, `${pluginPath("gate", "queries", "echo")}?args=nope`);
    expect(badArgs.status).toBe(400);
  });
});

describe("an endpoint of the plugin", () => {
  it("takes a person's request with the headers the definition names, and refuses nobody", async () => {
    const response = await h.request(`${AT}/x/ping/deeper/path?a=1&b=2`, {
      method: "POST",
      headers: {
        cookie: member,
        origin: SIGN_IN_URL,
        "content-type": "text/plain",
        "x-note": "hello",
        "x-other": "dropped",
        "proxy-authorization": "Basic dXNlcjpwYXNz",
      },
      body: "the body",
    });
    // The definition names the cookie and the proxy's credentials as well, and is handed
    // neither: the member's session is the console's, never the plugin's.
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("content-type")).toBe("application/json");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await response.json()).toEqual({
      method: "POST",
      path: "/deeper/path",
      query: { a: "1", b: "2" },
      headers: { "content-type": "text/plain", "x-note": "hello" },
      body: "the body",
      caller: expect.objectContaining({ kind: "person", roles: ["clerk"] }),
    });
    const nobody = await send({}, "GET", `${AT}/x/ping`);
    expect(nobody.status).toBe(403);
    expect(restErrorSchema.parse(await nobody.json()).error.code).toBe("plugin.forbidden");
    const notAllowed = await send(member, "DELETE", `${AT}/x/ping`);
    expect(notAllowed.status).toBe(400);
    const unknown = await get(member, `${AT}/x/nothing`);
    expect(unknown.status).toBe(404);
    // Headers the contract does not allow are dropped, and the console's own hold.
    const leaky = await get(member, `${AT}/x/leaky`);
    expect(leaky.status).toBe(200);
    expect(leaky.headers.get("set-cookie")).toBeNull();
    expect(leaky.headers.get("content-type")).toBe("text/html");
    expect(leaky.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
    expect(await leaky.text()).toBe("<b>hi</b>");
  });

  it("takes the command signed in as an agent account itself as it takes a token, with no page behind it (ADR-0084)", async () => {
    // The command asks to be the account, the account says so on the console's own pages, and
    // the command holds a session it presents as a token is presented.
    const accountId = await makeAgent(admin, { login: "carol", handle: "mira", name: "Mira" });
    await listIn(admin, "gate-board", accountId);
    const connection = await sendAs(
      restConnectionSchema,
      {},
      "POST",
      REST_ROUTES.connect,
      { agent: "console on a desk", as: "self" },
      201,
    );
    const account = await h.signIn("carol");
    const approved = await send(account, "POST", connectPath(connection.code, "approve"));
    expect(approved.status).toBe(200);
    const claim = await sendAs(restClaimSchema, {}, "POST", CLAIM_PATH, {
      secret: connection.secret,
    });
    if (claim.status !== "signed_in") {
      throw new Error(`the claim answered ${claim.status}`);
    }
    // A change by it is the account's, as a token's is its person's: no origin to name, and none asked for.
    const response = await h.request(`${AT}/x/ping`, {
      method: "POST",
      headers: { authorization: `Bearer ${claim.secret}`, "content-type": "text/plain" },
      body: "from the command",
    });
    expect(response.status).toBe(200);
    const echoed = (await response.json()) as { readonly headers?: unknown };
    expect(echoed).toMatchObject({
      method: "POST",
      body: "from the command",
      caller: expect.objectContaining({ kind: "person", roles: ["clerk"] }),
    });
    // The session it presents is never handed to the plugin, which names `authorization`.
    expect(echoed.headers).toEqual({ "content-type": "text/plain" });
    // A browser's session from elsewhere than the console's own pages is still nobody's change.
    const elsewhere = await h.request(`${AT}/x/ping`, {
      method: "POST",
      headers: { cookie: member, "content-type": "text/plain" },
      body: "from another site",
    });
    expect(elsewhere.status).toBe(403);
  });

  it("takes a webhook as nobody, which the plugin verifies with a secret it never sees, within the bound", async () => {
    const sealed = await send(admin, "PUT", pluginPath("gate", "secrets", "signing"), {
      value: "shh",
    });
    expect(sealed.status).toBe(204);
    const body = JSON.stringify({ event: "opened" });
    const signature = createHmac("sha256", "shh").update(body).digest("hex");
    const accepted = await h.request(`${AT}/x/inbound`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-signature": signature },
      body,
    });
    expect(accepted.status).toBe(202);
    expect(accepted.headers.get("location")).toBe("/nowhere");
    expect(await accepted.json()).toEqual({
      ok: true,
      caller: "console",
      roles: ["clerk", "boss"],
    });
    const forged = await h.request(`${AT}/x/inbound`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-signature": "0".repeat(64) },
      body,
    });
    expect(forged.status).toBe(401);
    expect(await forged.text()).toBe("bad signature");
    // Two requests this minute were all the bound allows.
    const limited = await h.request(`${AT}/x/inbound`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-signature": signature },
      body,
    });
    expect(limited.status).toBe(429);
    expect(restErrorSchema.parse(await limited.json()).error.code).toBe("plugin.rate_limited");
    const tooBig = await h.request(`${AT}/x/inbound`, {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: "x".repeat(1024 * 1024 + 1),
    });
    expect(tooBig.status).toBe(413);
  });
});

describe("the plugins named after the rules", () => {
  it("are those bound to the project that the person holds a role in, and every one at the workspace", async () => {
    const board = await readAs(restProjectRulesSchema, member, projectPath("gate-board", "rules"));
    expect(board.plugins).toEqual([
      {
        key: "gate",
        name: { en: "Gate" },
        agentNote: expect.objectContaining({ en: expect.stringContaining("plan") }),
        description: expect.any(Object),
        roles: ["clerk"],
      },
    ]);
    const ops = await readAs(restProjectRulesSchema, member, projectPath("ops", "rules"));
    expect(ops.plugins).toEqual([]);
    const workspace = await readAs(restRulesSchema, member, REST_ROUTES.rules);
    expect(workspace.plugins?.map((plugin) => plugin.key)).toEqual(["gate"]);
    expect((await readAs(restRulesSchema, admin, REST_ROUTES.rules)).plugins?.[0]?.roles).toEqual([
      "clerk",
      "boss",
    ]);
  });
});

describe("a plugin's skills", () => {
  it("are a pack of their own, read from the package through the five reads", async () => {
    const listed = await readAs(restSkillsSchema, member, pluginPath("gate", "skills"));
    expect(listed.status).toBe("ready");
    expect(listed.address).toBe("/local/plugins/gate");
    expect(listed.source).toBeNull();
    expect(listed.items.map((skill) => [skill.name, skill.path, skill.uri])).toEqual([
      ["gate", "skills/gate/SKILL.md", "skill://local/plugins/gate/skills/gate/SKILL.md"],
    ]);
    const loaded = await readAs(
      restSkillLoadSchema,
      member,
      `${pluginPath("gate", "skills", "one")}?path=skills%2Fgate%2FSKILL.md`,
    );
    expect(loaded.status).toBe("ready");
    expect(loaded.read?.status === "ready" && loaded.read.skill.body).toContain(
      "console plugin gate plan",
    );
    const found = await readAs(
      restSkillFindSchema,
      member,
      `${pluginPath("gate", "skills", "find")}?query=plan`,
    );
    expect(found.status).toBe("ready");
    expect(
      (
        await readAs(
          restSkillLoadSchema,
          member,
          `${pluginPath("gate", "skills", "one")}?path=nothing%2FSKILL.md`,
        )
      ).status,
    ).toBe("not_found");
    const unknown = await get(member, pluginPath("nothing", "skills"));
    expect(unknown.status).toBe(404);
  });

  it("answer their tables and their code blocks as data, as a project's pack does (ADR-0100)", async () => {
    const headers = { cookie: member };
    const rows = await readAs(restSkillRowsSchema, headers, pluginPath("gate", "skills", "rows"));
    expect(rows).toMatchObject({ address: "/local/plugins/gate", source: null, status: "ready" });
    expect(rows.read?.status === "ready" ? rows.read.tables : undefined).toEqual([]);
    const code = await readAs(
      restSkillCodeSchema,
      headers,
      `${pluginPath("gate", "skills", "code")}?path=skills%2Fgate`,
    );
    expect(code.read?.status === "ready" ? code.read.blocks : undefined).toEqual([]);
    const missing = await readAs(
      restSkillRowsSchema,
      headers,
      `${pluginPath("gate", "skills", "rows")}?path=nothing`,
    );
    expect(missing).toMatchObject({ status: "not_found", refusal: { code: "file.not_found" } });
    expect((await get(headers, `${pluginPath("gate", "skills", "rows")}?limit=5001`)).status).toBe(
      400,
    );
    expect((await get(headers, pluginPath("nothing", "skills", "rows"))).status).toBe(404);
    expect((await h.request(pluginPath("gate", "skills", "code"))).status).toBe(401);
  });
});
