import process from "node:process";
import {
  decisionPath,
  MAX_OPTION_LABEL_LENGTH,
  pluginPath,
  projectPath,
  REST_ROUTES,
  restDecisionSchema,
  restDocumentSchema,
  restErrorSchema,
  restEventsSchema,
  restPluginDetailSchema,
  restPluginInvocationSchema,
  restPluginRecordSchema,
  restPluginsSchema,
  restTasksSchema,
} from "@skillcdn/console/api";
import { MAX_PLUGIN_OUTBOUND_BYTES } from "@skillcdn/console/plugin";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "../db/client.js";
import { pluginInstalls } from "../db/schema.js";
import { apiOf } from "../testing/api.js";
import { BOARD, leaveBoard } from "../testing/leave-board.js";
import { pluginApiOf } from "../testing/plugin-console.js";

// What a plugin asks of others and is called for, end to end: an outbound request with the secret
// put in by the console, and what of its answer is sealed (docs/specs/plugins/server-module.md); a
// call from one plugin to another's api, as itself or for a person ("Between plugins" there); the
// jobs on their schedule, with a failure told once an hour, and the stream of events it holds
// (docs/specs/plugins/events-hooks-and-jobs.md). On the board of `leave-board.ts`. Needs PostgreSQL
// and the compiled host.

const { h, who, answers, bodies, dispatcher, scheduler, sent, time } = leaveBoard(process.env);
const { get, send, readAs, sendAs } = apiOf(h);
const { detailOf, grantTo, invoke, invoked, listIn } = pluginApiOf(h);
let admin: string;
let member: string;
let aliceId: string;
let aliceLogin: string;
let bobId: string;
/** The number of the task the audit plugin's hook left for a request that was approved. */
let auditedNumber: number | undefined;

beforeAll(async () => {
  ({ admin, member, aliceId, aliceLogin, bobId } = who());
  const requested = await invoked(member, "leave", [
    "request",
    "--from",
    "2026-11-03",
    "--to",
    "2026-11-04",
    "--approver",
    "alice",
  ]);
  const answer = `${decisionPath(requested.waiting ?? "")}/answer`;
  const answered = await send(admin, "POST", answer, { option: "1" });
  expect(answered.status, await answered.clone().text()).toBe(200);
  // The console's event reaches leave's hook, and leave's event audit's.
  await dispatcher.dispatch();
  await dispatcher.dispatch();
  const tasks = await readAs(restTasksSchema, admin, projectPath(BOARD, "tasks"));
  auditedNumber = tasks.items.find((task) => task.title.startsWith("Audit "))?.number;
  expect(auditedNumber).toBeDefined();
});

describe("what a plugin asks of a host outside", () => {
  it("makes outbound requests to the host declared, the secret put in by the console, and to no other", async () => {
    const probed = await invoked(member, "leave", ["probe"]);
    expect(probed.data).toMatchObject({
      status: 200,
      body: { pong: true },
      headers: { "content-type": "application/json" },
      elsewhere: "plugin.forbidden",
    });
    expect(sent).toHaveLength(1);
    const request = sent[0];
    expect(request?.url.href).toBe("https://api.example.test/ping?x=1");
    expect(request?.address).toBe("93.184.216.34");
    expect(request?.method).toBe("POST");
    expect(request?.headers).toEqual({ "content-type": "application/json", "x-token": "t0k3n" });
    expect(new TextDecoder().decode(request?.body)).toBe('{"hello":"there"}');
  });

  it("sends a body of bytes as its bytes, up to the bound of an answer, and refuses one past it with the host left up (ADR-0284)", async () => {
    sent.length = 0;
    /** The body the fixture sends: each place's low byte, as the plugin writes it. */
    const expected = (length: number) => {
      const body = new Uint8Array(length);
      for (let index = 0; index < length; index += 1) {
        body[index] = index % 251;
      }
      return body;
    };
    const upload = async (bytes: number) =>
      (await invoked(member, "leave", ["upload", "--bytes", String(bytes)])).data as Record<
        string,
        unknown
      >;
    // A picture of a mebibyte: measured as JSON it was twelve times as long, and refused.
    const mebibyte = 1024 * 1024;
    expect(await upload(mebibyte)).toEqual({ status: 200 });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.url.href).toBe("https://api.example.test/upload");
    expect(sent[0]?.headers).toEqual({ "content-type": "application/octet-stream" });
    expect(Buffer.from(sent[0]?.body ?? []).equals(Buffer.from(expected(mebibyte)))).toBe(true);
    // The longest an answer may be fits one frame with the rest of the call.
    expect(await upload(MAX_PLUGIN_OUTBOUND_BYTES)).toEqual({ status: 200 });
    expect(sent).toHaveLength(2);
    expect(sent[1]?.body?.byteLength).toBe(MAX_PLUGIN_OUTBOUND_BYTES);
    expect(
      Buffer.from(sent[1]?.body ?? []).equals(Buffer.from(expected(MAX_PLUGIN_OUTBOUND_BYTES))),
    ).toBe(true);
    // A byte more is refused in the plugin's thread with the bound named, and nothing is sent.
    expect(await upload(MAX_PLUGIN_OUTBOUND_BYTES + 1)).toEqual({
      refused: "plugin.too_many",
      message: `the bytes of the arguments of ctx.fetch.fetch are over ${MAX_PLUGIN_OUTBOUND_BYTES}`,
    });
    expect(sent).toHaveLength(2);
    // The host is up: the next request goes.
    expect(await upload(16)).toEqual({ status: 200 });
    expect(sent).toHaveLength(3);
  });

  it("seals what a plugin names of an answer, puts a secret where named and to its hosts alone, and keeps a verifying secret from signing (ADR-0070)", async () => {
    sent.length = 0;
    answers.set("/oauth/token", {
      ok: true,
      access_token: "xoxb-1",
      expires_in: 3600,
      credentials: { signing_secret: "s1gn", client_id: "id" },
    });
    for (const [name, value] of [
      ["clientSecret", "cs"],
      ["pinned", "p1n"],
    ] as const) {
      const put = await send(admin, "PUT", pluginPath("leave", "secrets", name), { value });
      expect(put.status).toBe(204);
    }
    const exchanged = await invoked(member, "leave", ["exchange"]);
    expect(exchanged.data).toMatchObject({
      token: {
        ok: true,
        access_token: "[sealed]",
        expires_in: 3600,
        credentials: { signing_secret: "[sealed]", client_id: "id" },
      },
      me: 200,
      has: true,
      status: { set: true, source: "api.example.test" },
    });
    expect(JSON.stringify(exchanged)).not.toContain("xoxb-1");
    expect(sent).toHaveLength(2);
    expect(new TextDecoder().decode(sent[0]?.body)).toBe(
      "grant_type=authorization_code&code=c0de&client_secret=cs",
    );
    expect(sent[1]?.headers).toEqual({ authorization: "Bearer xoxb-1" });
    // The settings say from where and until when, never the value; the feed says the setting changed and from where.
    const detail = await detailOf(admin, "leave");
    const settingOf = (key: string) => detail.settings.find((setting) => setting.key === key);
    expect(settingOf("botToken")).toMatchObject({
      set: true,
      value: null,
      source: "api.example.test",
      hosts: ["api.example.test"],
      use: null,
    });
    expect(settingOf("botToken")?.expiresAt).toMatch(/Z$/);
    expect(settingOf("signingSecret")).toMatchObject({
      set: true,
      source: "api.example.test",
      expiresAt: null,
      use: "verify",
    });
    expect(settingOf("clientSecret")).toMatchObject({ set: true, source: "administrator" });
    expect(JSON.stringify(detail)).not.toContain("xoxb-1");
    const events = await readAs(restEventsSchema, admin, pluginPath("leave", "events"));
    expect(
      events.items
        .filter(
          (event) => event.kind === "plugin.configured" && event.data.source === "api.example.test",
        )
        .map((event) => event.data.fields)
        .sort(),
    ).toEqual([["botToken"], ["signingSecret"]]);
    expect(JSON.stringify(events)).not.toContain("xoxb-1");
    // What a secret refuses: a pinned one to another host, signing with one that verifies, and a
    // request that would carry that one.
    sent.length = 0;
    expect((await invoked(member, "leave", ["misuse"])).data).toMatchObject({
      pinned: "plugin.forbidden",
      verifying: "plugin.forbidden",
      sign: "plugin.forbidden",
      botToken: "sent",
      verified: false,
    });
    expect(sent.map((one) => one.headers.authorization)).toEqual(["Bearer xoxb-1"]);
    // Past its expiry, the bot token stands unset and goes into no request, until sealed again.
    time.skewMs = 2 * 3_600_000;
    try {
      expect(
        (await invoked(member, "leave", ["standing", "--name", "botToken"])).data,
      ).toMatchObject({ set: false, source: "api.example.test" });
      expect((await invoked(member, "leave", ["misuse"])).data).toMatchObject({
        botToken: "plugin.secret_unset",
      });
    } finally {
      time.skewMs = 0;
    }
  });

  it("withholds from a plugin what it cannot seal, and says so: a form where JSON was meant, a value too long or no string, a path to nothing (ADR-0070)", async () => {
    // A token endpoint that answers a form unless asked for JSON: what it holds reaches no plugin.
    bodies.set("/oauth/form", {
      type: "application/x-www-form-urlencoded",
      body: "access_token=xoxb-form&signing_secret=s1gn-form",
    });
    answers.set("/oauth/odd", {
      access_token: "x".repeat(5000),
      credentials: { signing_secret: "s1gn-odd" },
    });
    answers.set("/oauth/refused", { ok: false, error: "invalid_code" });
    const standing = async () =>
      (await invoked(member, "leave", ["standing", "--name", "botToken"])).data;
    const before = await standing();
    const tried = await invoked(member, "leave", ["unsealable"]);
    expect(tried.data).toEqual({
      form: {
        status: 200,
        body: "",
        sealed: { botToken: "not_json", signingSecret: "not_json" },
      },
      odd: {
        status: 200,
        body: JSON.stringify({ access_token: "[withheld]", credentials: "[withheld]" }),
        sealed: { botToken: "too_long", signingSecret: "not_a_string" },
      },
      refused: {
        status: 200,
        body: JSON.stringify({ ok: false, error: "invalid_code" }),
        sealed: { botToken: "absent", signingSecret: "absent" },
      },
    });
    const said = JSON.stringify(tried);
    for (const secret of ["xoxb-form", "s1gn-form", "s1gn-odd", "x".repeat(4097)]) {
      expect(said).not.toContain(secret);
    }
    // Nothing was sealed: the bot token stands as the exchange sealed it.
    expect(await standing()).toEqual(before);
  });

  it("hands a plugin no secret the console put in, sent back or carried by a redirect, and sends no TRACE (ADR-0070)", async () => {
    sent.length = 0;
    const standing = async () =>
      (await invoked(member, "leave", ["standing", "--name", "botToken"])).data;
    const before = await standing();
    const basic = Buffer.from("t0k3n").toString("base64");
    const echoed = await invoked(member, "leave", ["echo"]);
    expect(echoed.data).toMatchObject({
      trace: "plugin.invalid_args",
      // What the plugin named to seal is withheld wherever else the answer holds it too.
      echo: {
        headers: { "x-echo-authorization": "[withheld]" },
        body: { headers: { authorization: "[withheld]" }, body: '{"hello":"there"}' },
        sealed: { botToken: "echoed" },
      },
      basic: { "x-echo-authorization": "Basic [withheld]" },
      redirect: { status: 302, location: "https://api.example.test/redirect?key=[withheld]" },
    });
    const said = JSON.stringify(echoed);
    for (const secret of ["t0k3n", basic]) {
      expect(said).not.toContain(secret);
    }
    // The secret went out where it was put; TRACE never did, and the redirect was not followed.
    expect(sent.map((request) => request.method)).toEqual(["POST", "GET", "GET"]);
    expect(sent[0]?.headers.authorization).toBe("Bearer t0k3n");
    expect(sent[1]?.headers.authorization).toBe(`Basic ${basic}`);
    expect(sent[2]?.url.searchParams.get("key")).toBe("t0k3n");
    // The echo of the API token was not sealed as the bot token.
    expect(await standing()).toEqual(before);
  });

  it("seals a secret pinned to hosts from their answers alone, refused before the request goes out (ADR-0070)", async () => {
    sent.length = 0;
    expect((await invoked(member, "leave", ["stray"])).data).toEqual({
      pinned: "plugin.forbidden",
    });
    expect(sent).toEqual([]);
    expect((await invoked(member, "leave", ["standing", "--name", "pinned"])).data).toMatchObject({
      set: true,
      source: "administrator",
    });
  });

  it("leaves what a plugin can go without to the administrator, and keeps what it requires (ADR-0060)", async () => {
    const consentNow = () => detailOf(admin, "leave");
    const before = await consentNow();
    expect(before.optionalCapabilities).toEqual([
      "events:console",
      "jobs",
      "notifications:read",
      "outbound:api.example.test",
      "people:accounts",
      "people:read:email",
      "projects:read",
      "projects:read:all",
    ]);
    expect(before.capabilities).not.toContain("outbound:api.example.test");
    expect(before.consent).toContain("outbound:api.example.test");
    const consent = (body: readonly string[], cookie = admin) =>
      send(cookie, "PATCH", pluginPath("leave", "consent"), { consent: body });
    const off = (before.consent ?? []).filter((name) => name !== "outbound:api.example.test");
    // Those it requires are not the administrator's to take away, and it asks nothing else.
    const lacking = await consent(off.filter((name) => name !== "board:read"));
    expect(lacking.status).toBe(409);
    expect(restErrorSchema.parse(await lacking.json()).error.code).toBe("plugin.needs_consent");
    const unasked = await consent([...off, "files"]);
    expect(unasked.status).toBe(400);
    expect(restErrorSchema.parse(await unasked.json()).error.code).toBe("plugin.invalid_args");
    expect((await consent(off, member)).status).toBe(403);
    // Turned off, the call is refused from the next one on, and the plugin can tell.
    const turned = await consent(off);
    expect(turned.status, await turned.clone().text()).toBe(200);
    expect(restPluginDetailSchema.parse(await turned.json()).consent).toEqual(off);
    const held = await invoked(member, "leave", ["holds"]);
    expect(held.data).not.toContain("outbound:api.example.test");
    expect(held.data).toContain("people:read");
    const refused = await invoke(member, "leave", ["probe"]);
    expect(refused.status).toBe(403);
    expect(restErrorSchema.parse(await refused.json()).error.code).toBe("plugin.forbidden");
    // Turned on again, it holds it.
    expect((await consent([...off, "outbound:api.example.test"])).status).toBe(200);
    expect((await invoked(member, "leave", ["holds"])).data).toContain("outbound:api.example.test");
    expect((await invoke(member, "leave", ["probe"])).status).toBe(200);
  });

  it("turns the optional ones named, and keeps what somebody else turned at the same moment", async () => {
    const before = (await detailOf(admin, "leave")).consent ?? [];
    const turn = (optional: object, cookie = admin) =>
      send(cookie, "PATCH", pluginPath("leave", "consent"), { optional });
    const held = async () => [...((await detailOf(admin, "leave")).consent ?? [])].sort();
    const refused = async (answer: Response) => [
      answer.status,
      restErrorSchema.parse(await answer.json()).error.code,
    ];
    const [one, other] = ["people:accounts", "people:read:email"];
    expect(before).not.toContain(one);
    expect(before).not.toContain(other);
    for (let round = 0; round < 5; round += 1) {
      const answers = await Promise.all([turn({ [one]: true }), turn({ [other]: true })]);
      expect(answers.map(({ status }) => status)).toEqual([200, 200]);
      expect(await held()).toEqual([...before, one, other].sort());
      const taken = await Promise.all([turn({ [one]: false }), turn({ [other]: false })]);
      expect(taken.map(({ status }) => status)).toEqual([200, 200]);
      expect(await held()).toEqual([...before].sort());
    }
    // The rules are those of the whole list: what it requires stays, it asks nothing else, and
    // it is an administrator's.
    expect(await refused(await turn({ "board:read": false }))).toEqual([
      409,
      "plugin.needs_consent",
    ]);
    expect(await refused(await turn({ files: true }))).toEqual([400, "plugin.invalid_args"]);
    expect(await refused(await turn({ files: false }))).toEqual([400, "plugin.invalid_args"]);
    expect((await turn({ [one]: true }, member)).status).toBe(403);
    // One way or the other is named, and not both.
    for (const body of [{}, { consent: before, optional: { [one]: true } }]) {
      const answer = await send(admin, "PATCH", pluginPath("leave", "consent"), body);
      expect(answer.status, JSON.stringify(body)).toBe(400);
    }
    expect(await held()).toEqual([...before].sort());
    // The board is told all the plugin holds, and nothing where it held just that.
    const told = async () =>
      (
        (await (
          await get(admin, `${pluginPath("leave", "events")}?kind=plugin.configured`)
        ).json()) as {
          readonly items: readonly { readonly data: { readonly capabilities?: string[] } }[];
        }
      ).items;
    const count = (await told()).length;
    expect((await turn({ [before.find((name) => name === "jobs") ?? "jobs"]: true })).status).toBe(
      200,
    );
    const since = (await told()).slice(count);
    expect(since.map(({ data }) => data.capabilities)).toEqual(
      before.includes("jobs") ? [] : [[...before, "jobs"]],
    );
    await send(admin, "PATCH", pluginPath("leave", "consent"), { consent: before });
  });
});

describe("what a plugin asks of another", () => {
  it("calls another plugin's api as the caller, with the callee's roles, and only with the capability", async () => {
    const peeked = await invoked(member, "audit", ["peek", "--person", bobId]);
    expect(peeked.text).toBe("12");
    expect(peeked.data).toMatchObject({
      version: "0.0.1",
      balance: { personId: bobId, days: 12, caller: "person", roles: ["employee"] },
    });
    const refused = await invoke(member, "audit", ["nothing"]);
    expect(refused.status).toBe(403);
    expect(restErrorSchema.parse(await refused.json()).error.code).toBe("plugin.forbidden");
    // Nor has it a schema of its own, which its manifest never asked for.
    const unasked = await invoke(member, "audit", ["count"]);
    expect(unasked.status).toBe(403);
    expect(restErrorSchema.parse(await unasked.json()).error).toMatchObject({
      code: "plugin.forbidden",
      message: expect.stringContaining("storage:sql"),
    });
    // Leave is required by audit: it is not disabled while audit is enabled.
    const held = await send(admin, "POST", pluginPath("leave", "disable"), {});
    expect(held.status).toBe(409);
    expect(restErrorSchema.parse(await held.json()).error.code).toBe("plugin.required_by");
  });

  it("calls another plugin as itself from a hook, for a person with the roles both hold, and answers a decision for a person (ADR-0072)", async () => {
    // From the hook: the plugin as itself, with the role granted to it and the callee's default role.
    const seen = await invoked(member, "audit", ["read", "--number", String(auditedNumber)]);
    expect((seen.data as { body: string }).body).toContain(
      "seen as plugin audit with employee, approver.",
    );
    expect((await invoked(member, "audit", ["held"])).data).toEqual([
      { plugin: "leave", role: "approver" },
    ]);
    // For bob, an employee: the roles both hold, in bob's name.
    expect((await invoked(member, "audit", ["peekFor", "--person", bobId])).data).toMatchObject({
      caller: "plugin",
      by: "audit",
      for: "bob",
      roles: ["employee"],
    });
    await grantTo(admin, "leave", {
      role: "approver",
      person: bobId,
    });
    expect((await invoked(member, "audit", ["peekFor", "--person", bobId])).data).toMatchObject({
      roles: ["employee", "approver"],
    });
    // Nobody to act for, or an id that is nobody's: refused before the callee hears of it, and
    // before the database is asked.
    for (const person of ["0199c4d8-0000-7000-8000-0000000000dd", "not-a-person"]) {
      const nobody = await invoke(member, "audit", ["peekFor", "--person", person]);
      expect(nobody.status, await nobody.clone().text()).toBe(404);
      expect(restErrorSchema.parse(await nobody.json()).error.code).toBe("plugin.not_found");
    }
    // A decision is answered for a person where it is on their own plate (ADR-0068), whatever
    // else they administer or work in: addressed to carol, who is outside the board project, it
    // is answered for neither alice, who administers the workspace, nor bob, who works in the
    // project and asked for it.
    const carol = await h.signIn("carol");
    const carolId = (
      (await (await get(carol, REST_ROUTES.me)).json()) as {
        person: { id: string };
      }
    ).person.id;
    const requested = await invoked(member, "leave", [
      "request",
      "--from",
      "2026-12-01",
      "--to",
      "2026-12-02",
      "--approver",
      "carol",
    ]);
    const decisionId = requested.waiting ?? "";
    expect(decisionId).not.toBe("");
    const answerFor = (person: string, decision = decisionId, option = "approve") =>
      invoke(member, "audit", [
        "answerFor",
        "--decision",
        decision,
        "--option",
        option,
        "--person",
        person,
      ]);
    for (const person of [aliceId, bobId]) {
      const refused = await answerFor(person);
      expect(refused.status, await refused.clone().text()).toBe(403);
      expect(restErrorSchema.parse(await refused.json()).error.code).toBe("plugin.forbidden");
    }
    // An id that is none is the plugin's mistake: the decision's said so, the person's nobody.
    const malformed = await answerFor(carolId, "not-a-decision");
    expect(malformed.status, await malformed.clone().text()).toBe(400);
    expect(restErrorSchema.parse(await malformed.json()).error.code).toBe("plugin.invalid_args");
    const noOne = await answerFor("not-a-person");
    expect(noOne.status, await noOne.clone().text()).toBe(404);
    expect(restErrorSchema.parse(await noOne.json()).error.code).toBe("plugin.not_found");
    // Carol's to answer, and the feed names her, through audit.
    const answered = await answerFor(carolId);
    expect(answered.status, await answered.clone().text()).toBe(200);
    const answeredEvent = async (id: string) =>
      (
        await readAs(restEventsSchema, admin, `${projectPath(BOARD, "events")}?decision=${id}`)
      ).items.find((candidate) => candidate.kind === "decision.answered");
    expect(await answeredEvent(decisionId)).toMatchObject({
      actor: { login: "carol" },
      agent: null,
      plugin: "audit",
      via: "audit",
    });
    // Whoever manages the person it is addressed to answers it too, up the reporting line:
    // carol manages bob.
    const managed = await send(admin, "PATCH", `${REST_ROUTES.people}/${bobId}`, {
      managerId: carolId,
    });
    expect(managed.status, await managed.clone().text()).toBe(200);
    try {
      const forBob = await invoked(member, "leave", [
        "request",
        "--from",
        "2026-12-03",
        "--to",
        "2026-12-03",
        "--approver",
        "bob",
      ]);
      const byManager = await answerFor(carolId, forBob.waiting ?? "", "reject");
      expect(byManager.status, await byManager.clone().text()).toBe(200);
      expect(await answeredEvent(forBob.waiting ?? "")).toMatchObject({
        actor: { login: "carol" },
        via: "audit",
      });
    } finally {
      await send(admin, "PATCH", `${REST_ROUTES.people}/${bobId}`, { managerId: null });
    }
    // A person's own decision is on their plate only while they are in its project (ADR-0077):
    // addressed to bob in the board project, it is answered for him by nobody once he is taken
    // out of it, and again once he is listed again.
    const plain = await sendAs(restDecisionSchema, admin, "POST", projectPath(BOARD, "decisions"), {
      question: "Still Bob's?",
      options: [
        { label: "Yes", key: "approve" },
        { label: "No", key: "reject" },
      ],
      deciderId: bobId,
    });
    const unlisted = await send(admin, "DELETE", projectPath(BOARD, "members", bobId));
    expect(unlisted.status, await unlisted.clone().text()).toBe(204);
    try {
      const gone = await answerFor(bobId, plain.id);
      expect(gone.status, await gone.clone().text()).toBe(403);
      expect(restErrorSchema.parse(await gone.json()).error.code).toBe("plugin.forbidden");
    } finally {
      await listIn(admin, BOARD, bobId);
    }
    const back = await answerFor(bobId, plain.id);
    expect(back.status, await back.clone().text()).toBe(200);
  });

  it("answers a decision for a person in their own words, held as the route of the API holds them", async () => {
    const raised = await sendAs(
      restDecisionSchema,
      admin,
      "POST",
      projectPath(BOARD, "decisions"),
      {
        question: "Which day?",
        options: [
          { label: "Monday", key: "approve" },
          { label: "Tuesday", key: "reject" },
        ],
        deciderId: bobId,
      },
    );
    const answerOwn = (own: string, shape?: string) =>
      invoke(member, "audit", [
        "answerOwn",
        "--decision",
        raised.id,
        "--own",
        own,
        "--person",
        bobId,
        ...(shape === undefined ? [] : ["--shape", shape]),
      ]);
    // What the route refuses is refused here: a second line, a line past a label's length, and
    // words beside an option, since an answer is one of the two.
    for (const refused of [
      await answerOwn("Wednesday", "lines"),
      await answerOwn("x".repeat(MAX_OPTION_LABEL_LENGTH + 1)),
      await answerOwn("Wednesday", "both"),
    ]) {
      expect(refused.status, await refused.clone().text()).toBe(400);
      expect(restErrorSchema.parse(await refused.json()).error.code).toBe("plugin.invalid_args");
    }
    // Their own words become one more option, marked as theirs and chosen, as on the pages.
    const answered = await answerOwn("  Wednesday, after the release  ");
    expect(answered.status, await answered.clone().text()).toBe(200);
    const decision = restDecisionSchema.parse(
      restPluginInvocationSchema.parse(await answered.json()).data,
    );
    expect(decision.options.at(-1)).toMatchObject({
      label: "Wednesday, after the release",
      own: true,
    });
    expect(decision.answer).toMatchObject({
      option: decision.options.at(-1)?.id,
      note: "typed at the messenger",
      by: { login: "bob" },
    });
    const told = (
      await readAs(restEventsSchema, admin, `${projectPath(BOARD, "events")}?decision=${raised.id}`)
    ).items.find((candidate) => candidate.kind === "decision.answered");
    expect(told).toMatchObject({
      actor: { login: "bob" },
      plugin: "audit",
      via: "audit",
      data: { option: "Wednesday, after the release" },
    });
    expect(told?.data.optionKey).toBeUndefined();
  });

  it("reads for a person what they may as a member, whatever they administer, and never as the administrator who enabled it (ADR-0072)", async () => {
    // A private project alice is not listed in: hers to see as an administrator alone.
    const vault = await send(admin, "POST", REST_ROUTES.projects, {
      key: "vault",
      name: "Vault",
      visibility: "private",
    });
    expect(vault.status, await vault.clone().text()).toBe(201);
    const unlisted = await send(admin, "DELETE", projectPath("vault", "members", aliceId));
    expect(unlisted.status, await unlisted.clone().text()).toBe(204);
    const before = (await detailOf(admin, "leave")).consent ?? [];
    const consent = async (body: readonly string[]) => {
      const changed = await send(admin, "PATCH", pluginPath("leave", "consent"), { consent: body });
      expect(changed.status, await changed.clone().text()).toBe(200);
    };
    const looked = async (person: string) =>
      (
        (await invoked(member, "audit", ["lookFor", "--person", person])).data as {
          projects: string[];
        }
      ).projects;
    try {
      await consent([...before, "projects:read"]);
      expect(await looked(aliceId)).toContain(BOARD);
      expect(await looked(aliceId)).not.toContain("vault");
      expect(await looked(bobId)).not.toContain("vault");
      // Every project, with projects:read:all, is a person's own call's and the plugin's own,
      // never a call's for a person.
      await consent([...before, "projects:read", "projects:read:all"]);
      expect(await looked(aliceId)).not.toContain("vault");
      const own = (await invoked(member, "leave", ["people"])).data as { projects: string[] };
      expect(own.projects).toContain("vault");
    } finally {
      await consent(before);
    }
  });

  it("names the plugin that acted for a person beside them, and none where a plugin called as itself (ADR-0072)", async () => {
    const noted = await invoked(member, "audit", [
      "noteFor",
      "--person",
      bobId,
      "--title",
      "Noted for bob",
    ]);
    expect(noted.text).toBe("noted");
    const tasks = await readAs(restTasksSchema, admin, `${projectPath(BOARD, "tasks")}?q=Noted`);
    const createdOf = async (titled: (title: string) => boolean) => {
      const task = tasks.items.find((candidate) => titled(candidate.title));
      expect(task).toBeDefined();
      return (
        await readAs(
          restEventsSchema,
          admin,
          `${projectPath(BOARD, "events")}?task=${task?.id ?? ""}`,
        )
      ).items.find((event) => event.kind === "task.created");
    };
    // For bob: his, through audit, by leave's code.
    expect(await createdOf((title) => title === "Noted for bob")).toMatchObject({
      actor: { login: "bob" },
      plugin: "leave",
      via: "audit",
    });
    // From audit's hook, which called leave as itself: the console's own act, through no one.
    expect(
      await createdOf((title) => title.startsWith("Noted ") && title !== "Noted for bob"),
    ).toMatchObject({ actor: { login: aliceLogin }, plugin: "leave", via: null });
  });

  it("tells an administrator alone how the roles a plugin asks of others stand, a callee's default role held (ADR-0072)", async () => {
    const asks = async (cookie: string) => (await detailOf(cookie, "audit")).asks;
    expect((await asks(admin))?.map((ask) => [ask.plugin, ask.role, ask.state])).toEqual([
      ["leave", "approver", "granted"],
      ["leave", "employee", "granted"],
    ]);
    expect(await asks(member)).toBeUndefined();
  });

  it("refuses a plugin calling its own api, whatever its install was given (ADR-0072)", async () => {
    const installs = drizzleOf(h.database);
    const [install] = await installs
      .select({ consent: pluginInstalls.consent })
      .from(pluginInstalls)
      .where(eq(pluginInstalls.key, "audit"));
    const held = install?.consent ?? [];
    const consented = (consent: readonly string[]) =>
      installs
        .update(pluginInstalls)
        .set({ consent: [...consent] })
        .where(eq(pluginInstalls.key, "audit"));
    // No manifest may ask it any more; an install that holds it from before is refused at the call.
    await consented([...held, "plugins:audit"]);
    try {
      const refused = await invoke(member, "audit", ["itself"]);
      expect(refused.status, await refused.clone().text()).toBe(403);
      expect(restErrorSchema.parse(await refused.json()).error).toMatchObject({
        code: "plugin.forbidden",
        message: expect.stringContaining("no api of its own"),
      });
    } finally {
      await consented(held);
    }
  });
});

describe("what a plugin is called for by the console", () => {
  it("runs the jobs on their schedule, and tells a failure once an hour", async () => {
    // Seen for the first time: the first run is one period from now.
    await scheduler.tick();
    time.scheduler = new Date(time.scheduler.getTime() + 6 * 60_000);
    await scheduler.tick();
    const page = await readAs(
      restDocumentSchema,
      admin,
      projectPath(BOARD, "docs", "plugins/leave/accrual"),
    );
    expect(page.body).toContain("as console");
    // A job has no caller whose view of the people it could read (ADR-0168).
    expect(page.body).toContain("the people a caller may see: plugin.forbidden");
    expect(page.plugin).toBe("leave");
    expect(page.updatedBy.login).toBe(aliceLogin);
    const failed = () =>
      get(admin, pluginPath("leave", "events")).then(async (response) =>
        restEventsSchema
          .parse(await response.json())
          .items.filter((event) => event.kind === "plugin.failed"),
      );
    const once = await failed();
    expect(once).toHaveLength(1);
    expect(once[0]?.data.problem).toContain("the job broken failed");
    // One failure is no problem of the plugin yet (ADR-0128): the jobs say how each run went.
    const firstFailureAt = time.scheduler.toISOString();
    const detail = (cookie = admin) => detailOf(cookie, "leave");
    const afterOne = await detail();
    expect(afterOne.problems).toEqual([]);
    expect(afterOne.jobs?.map((job) => [job.name, job.every, job.lastOutcome])).toEqual([
      ["accrue", "PT5M", "ok"],
      ["broken", "PT5M", "failed"],
    ]);
    const brokenOnce = afterOne.jobs?.find((job) => job.name === "broken");
    expect(brokenOnce?.lastRunAt).toBe(firstFailureAt);
    expect(brokenOnce?.failedSince).toBe(firstFailureAt);
    // Due a period after it was seen and run a minute late, it is due next a period after the
    // time it was due, not after the run.
    expect(brokenOnce?.nextAt).toBe(new Date(time.scheduler.getTime() + 4 * 60_000).toISOString());
    expect(afterOne.jobs?.find((job) => job.name === "accrue")?.failedSince).toBeNull();
    // Due again, and failing again: a line in the log, and no second event within the hour.
    time.scheduler = new Date(time.scheduler.getTime() + 6 * 60_000);
    await scheduler.tick();
    expect(await failed()).toHaveLength(1);
    // Failed twice running: a problem of the plugin, since its first failure, for the
    // administrator who lists the plugins and for a member who reads this one.
    const since = firstFailureAt.replace(".000Z", "Z");
    const problem = `the job broken has failed since ${since}: plugin.failed among its events says why`;
    const afterTwo = await detail();
    expect(afterTwo.state).toBe("enabled");
    expect(afterTwo.problems).toEqual([problem]);
    expect(afterTwo.reasons).toEqual([{ why: "job_failing", job: "broken", since }]);
    expect(afterTwo.jobs?.find((job) => job.name === "broken")).toMatchObject({
      lastRunAt: time.scheduler.toISOString(),
      lastOutcome: "failed",
      failedSince: firstFailureAt,
    });
    expect((await detail(member)).problems).toEqual([problem]);
    // The reason is an event of the plugin's board project, which is private. A member who is
    // not listed in it cannot read the event, and is told where the reason is and who reads it,
    // not sent to read it; an administrator reads every event, and is told as before.
    const unlisted = await send(admin, "DELETE", projectPath(BOARD, "members", bobId));
    expect(unlisted.status, await unlisted.clone().text()).toBe(204);
    try {
      expect(
        (
          await readAs(
            restEventsSchema,
            member,
            `${pluginPath("leave", "events")}?kind=plugin.failed`,
          )
        ).items,
      ).toEqual([]);
      expect((await detail(member)).problems).toEqual([
        `the job broken has failed since ${since}: why is said in its board project ${BOARD}, which you are not in; a member of it or an administrator reads plugin.failed among its events`,
      ]);
      expect((await detail(member)).reasons).toEqual([
        { why: "job_failing", job: "broken", since, project: BOARD },
      ]);
      expect((await detail()).problems).toEqual([problem]);
      // An upgrade that failed is told the same way: why is an event of that project too.
      const rows = drizzleOf(h.database);
      const [kept] = await rows
        .select({ dataVersion: pluginInstalls.dataVersion })
        .from(pluginInstalls)
        .where(eq(pluginInstalls.key, "leave"));
      const at = kept?.dataVersion ?? 1;
      await rows
        .update(pluginInstalls)
        .set({ dataVersion: at - 1 })
        .where(eq(pluginInstalls.key, "leave"));
      try {
        const behind = `its records are at data version ${at - 1} and its code at ${at}: the upgrades did not run, or one failed; the migrate role runs them`;
        expect((await detail(member)).problems[0]).toBe(
          `${behind}, and why one failed is said in its board project ${BOARD}, which you are not in; a member of it or an administrator reads plugin.failed among its events`,
        );
        expect((await detail()).problems[0]).toBe(
          `${behind}, and plugin.failed in the feed says why one failed`,
        );
      } finally {
        await rows
          .update(pluginInstalls)
          .set({ dataVersion: at })
          .where(eq(pluginInstalls.key, "leave"));
      }
    } finally {
      await listIn(admin, BOARD, bobId);
    }
    expect((await detail(member)).problems).toEqual([problem]);
    const listed = await readAs(restPluginsSchema, admin, REST_ROUTES.plugins);
    expect(listed.items.find((plugin) => plugin.key === "leave")?.problems).toEqual([problem]);
    expect(listed.items.find((plugin) => plugin.key === "audit")?.problems).toEqual([]);
    time.scheduler = new Date(time.scheduler.getTime() + 61 * 60_000);
    await scheduler.tick();
    expect(await failed()).toHaveLength(2);
    // The failures alone, by kind, newest first; a word that is no kind of event is refused.
    const narrowed = await readAs(
      restEventsSchema,
      admin,
      `${pluginPath("leave", "events")}?kind=plugin.failed&limit=1`,
    );
    expect(narrowed.items.map((event) => event.kind)).toEqual(["plugin.failed"]);
    expect(narrowed.more).toBe(true);
    const unknown = await get(admin, `${pluginPath("leave", "events")}?kind=plugin.exploded`);
    expect(unknown.status).toBe(400);
    // Without the jobs capability its jobs are not run: the next time is no promise, and what
    // they did last is no problem of a plugin whose jobs are off.
    const installs = drizzleOf(h.database);
    const [install] = await installs
      .select({ consent: pluginInstalls.consent })
      .from(pluginInstalls)
      .where(eq(pluginInstalls.key, "leave"));
    const held = install?.consent ?? [];
    const consented = (consent: readonly string[]) =>
      installs
        .update(pluginInstalls)
        .set({ consent: [...consent] })
        .where(eq(pluginInstalls.key, "leave"));
    await consented(held.filter((capability) => capability !== "jobs"));
    try {
      const unscheduled = await detail();
      expect(unscheduled.problems).toEqual([]);
      expect(unscheduled.jobs?.map((job) => job.nextAt)).toEqual([null, null]);
      expect(unscheduled.jobs?.find((job) => job.name === "broken")?.lastOutcome).toBe("failed");
    } finally {
      await consented(held);
    }
  });

  it("tells a plugin nothing of what happened while it did not hold the stream", async () => {
    const consentOf = async () => (await detailOf(admin, "leave")).consent ?? [];
    const consented = (consent: readonly string[]) =>
      drizzleOf(h.database)
        .update(pluginInstalls)
        .set({ consent: [...consent] })
        .where(eq(pluginInstalls.key, "leave"));
    const requested = await invoked(member, "leave", [
      "request",
      "--from",
      "2026-12-07",
      "--to",
      "2026-12-08",
      "--approver",
      "alice",
    ]);
    const { record } = requested.data as { record: { id: string } };
    const held = await consentOf();
    expect(held).toContain("events:console");
    await dispatcher.dispatch();

    // The answer comes while the plugin does not hold the console's events.
    await consented(held.filter((capability) => capability !== "events:console"));
    const answered = await send(
      admin,
      "POST",
      `${projectPath(BOARD, "decisions", requested.waiting ?? "")}/answer`,
      { option: "1" },
    );
    expect(answered.status, await answered.clone().text()).toBe(200);
    await dispatcher.dispatch();

    // Given them again, the plugin hears from here on, and not of what it missed.
    await consented(held);
    await dispatcher.dispatch();
    await dispatcher.dispatch();
    const unheard = await readAs(
      restPluginRecordSchema,
      member,
      pluginPath("leave", "records", "requests", record.id),
    );
    expect(unheard.data.state).toBe("requested");
  });
});
