import { randomBytes } from "node:crypto";
import process from "node:process";
import {
  agentPath,
  MAX_AGENT_SECRET_BYTES,
  MAX_AGENT_SECRETS,
  pluginPath,
  projectPath,
  REST_ROUTES,
  restAgentSecretAccessesSchema,
  restAgentWordsSchema,
  restDecisionSchema,
  restErrorSchema,
  restRunSchema,
  restTaskSchema,
  SECRET_HEADER,
} from "@skillcdn/console/api";
import { type CliIo, runCli } from "@skillcdn/console/cli";
import { redactorOf } from "@skillcdn/console/runner";
import { beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { putMessengerAccount } from "./db/queries/messenger-accounts.js";
import { comments, documents, events, people, pluginInstalls } from "./db/schema.js";
import { routeName } from "./http/points.js";
import { NOT_LOOKED_THROUGH, NOTHING_OPENS } from "./http/words-held.js";
import { apiOf, bearer, errorOf, formOf } from "./testing/api.js";
import { SIGN_IN_URL } from "./testing/harness.js";
import { pluginApiOf, pluginsOn } from "./testing/plugin-console.js";
import { HELLO_PLUGIN_DIR } from "./testing/plugins.js";

// A secret does not leave in what an agent writes (ADR-0398): what an agent account sends the
// console is looked through for the values of its own store, and what any agent sends for what
// is a credential by its form alone. Every route that takes words is walked in
// `workspaces-isolation.int.test.ts`; here is what is held, what is not, what names one, and
// what is said of it. On a database of its own; every value is made of a few characters again
// and again, and is nobody's.

const h = pluginsOn(process.env, { hello: HELLO_PLUGIN_DIR });
const { get, send, readAs, sendAs, idOf, commandOf, tokenOf, makeAgent } = apiOf(h);
const { enable } = pluginApiOf(h);

const WEB = projectPath("web");
/** A password, as somebody draws one. */
const PASSWORD = "aB3xY7".repeat(4);
/** The body of a private key, over lines of 64 characters. */
const LINES = ["qW8eR5", "tY6uI4", "oP2aS9"].map((word) => word.repeat(11).slice(0, 64));
const KEY = `-----BEGIN ${"PRIVATE"} KEY-----\n${LINES.join("\n")}\n-----END ${"PRIVATE"} KEY-----\n`;
/** A token of a git host's by its form alone, in nobody's store. */
const BY_FORM = `${"ghp"}_${"kL5mN8".repeat(6)}`;
/** Nothing of a value is said back: not eight characters of one. */
const partsOf = (value: string): string[] =>
  Array.from({ length: Math.max(0, value.length - 7) }, (_, at) => value.slice(at, at + 8));
const saysNone = (text: string): void => {
  for (const value of [PASSWORD, ...LINES, BY_FORM]) {
    expect(partsOf(value).filter((part) => text.includes(part))).toEqual([]);
  }
};

let alice: string;
let bob: string;
let bobId: string;
let mira: string;
let miraId: string;
let rioId: string;
/** The secret of Mira's command, signed in as the account itself. */
let command: string;
let task: string;
let run: string;

beforeAll(async () => {
  alice = await h.signIn("alice");
  await h.project(alice, { key: "web", name: "The web app", visibility: "workspace" });
  miraId = await makeAgent(alice, { login: "carol", handle: "mira", name: "Mira" });
  rioId = await makeAgent(alice, { login: "dana", handle: "rio", name: "Rio" });
  bob = await h.signIn("bob");
  bobId = await idOf(bob);
  mira = await h.signIn("carol");
  command = await commandOf(mira);
  for (const [name, value] of [
    ["mail.password", PASSWORD],
    ["deploy.key", KEY],
    ["beta", "true"],
    ["port", "8080"],
    ["mail.user", "mira@example.com"],
  ] as const) {
    const kept = await send(bearer(command), "PUT", agentPath("me", "secrets", name), { value });
    expect(kept.status, name).toBe(200);
  }
  await enable(alice, "hello", { consent: ["people:read"] });
  task = `${WEB}/tasks/${
    (await sendAs(restTaskSchema, bearer(command), "POST", `${WEB}/tasks`, { title: "Look." }, 201))
      .id
  }`;
  run = `${WEB}/runs/${
    (
      await sendAs(
        restRunSchema,
        bearer(command),
        "POST",
        `${WEB}/runs`,
        { taskId: task.slice(task.lastIndexOf("/") + 1), agent: "console" },
        201,
      )
    ).id
  }`;
}, 120_000);

const record = async () =>
  (
    await readAs(restAgentSecretAccessesSchema, alice, agentPath("mira", "secret-accesses"))
  ).items.filter(({ action }) => action === "said");
const letting = (...names: string[]) => ({
  ...bearer(command),
  [SECRET_HEADER]: names.join(", "),
});
const file = (bytes: Uint8Array | string, name = "notes.txt") => [
  { name, type: "application/octet-stream", bytes },
];

describe("words of an agent account's with a secret of its own in them", () => {
  it("are not taken at any place it writes, with the secret's name alone in the refusal", async () => {
    const words = `The password is ${PASSWORD}, use it.`;
    const rows = async () => {
      const handle = drizzleOf(h.database);
      return {
        comments: (await handle.select().from(comments)).length,
        documents: (await handle.select().from(documents)).length,
        events: (await handle.select().from(events)).length,
      };
    };
    const before = await rows();
    const options = [{ label: "Yes" }, { label: "No" }];
    for (const [what, method, path, body] of [
      ["a comment", "POST", `${task}/comments`, { body: words }],
      [
        "a comment with a file",
        "POST",
        `${task}/comments`,
        formOf({ body: "See it." }, file(words)),
      ],
      [
        "a comment with a file named so",
        "POST",
        `${task}/comments`,
        formOf({ body: "See it." }, file("nothing", `${PASSWORD}.txt`)),
      ],
      ["a task's title", "POST", `${WEB}/tasks`, { title: PASSWORD }],
      ["a task's body", "POST", `${WEB}/tasks`, { title: "Sign in", body: words }],
      ["a change of a task", "PATCH", task, { body: words }],
      ["a report", "POST", `${run}/reports`, { body: words }],
      ["the name of a field", "POST", `${task}/comments`, { body: "See it.", [PASSWORD]: 1 }],
      ["a link", "POST", `${run}/artifacts`, { url: `https://example.com/?key=${PASSWORD}` }],
      ["a file handed in", "POST", `${run}/files`, formOf({}, file(words))],
      [
        "a decision",
        "POST",
        `${WEB}/decisions`,
        { question: "Shall I?", options: [...options, { label: PASSWORD }] },
      ],
      [
        "a decision with a file",
        "POST",
        `${WEB}/decisions`,
        formOf({ decision: { question: "Shall I?", options } }, file(words)),
      ],
      ["a document", "PUT", `${WEB}/docs/how-to`, { title: "How", body: words, baseVersion: 0 }],
      ["the end of a run", "POST", `${run}/end`, { status: "finished", summary: words }],
      ["its own settings", "PATCH", REST_ROUTES.me, { language: PASSWORD }],
      [
        "a wake it keeps",
        "POST",
        agentPath("me", "wakes"),
        { key: "later", at: "2030-01-01T00:00:00.000Z", text: words },
      ],
      [
        "a plugin's command",
        "POST",
        pluginPath("hello", "invoke"),
        { argv: ["greet", "--to", PASSWORD] },
      ],
      [
        "a plugin's command by name",
        "POST",
        pluginPath("hello", "commands", "greet"),
        { args: { to: words } },
      ],
    ] as const) {
      const refused = await send(bearer(command), method, path, body);
      const said = await refused.text();
      expect(`${refused.status} ${said}`, what).toContain('409 {"error":{"code":"secret.in_words"');
      expect(said, what).toContain("your secret mail.password");
      saysNone(said);
    }
    expect(await rows()).toEqual(before);
    // Nor is any of it logged: which secret, and where, and nothing more.
    const logs = JSON.stringify(h.logs);
    saysNone(logs);
    expect(logs).toContain("words with a secret in them were not taken");
    expect(await record()).toEqual([]);
  });

  it("are known however the value is broken: over two lines, in quotes, in a block of code, a line of a key", async () => {
    const half = PASSWORD.length / 2;
    for (const words of [
      `${PASSWORD.slice(0, half)}\n${PASSWORD.slice(half)}`,
      `> ${PASSWORD.slice(0, half)}\r\n> ${PASSWORD.slice(half)}`,
      `\`\`\`\nPASSWORD="${PASSWORD}"\n\`\`\``,
      JSON.stringify({ password: `${PASSWORD}\n` }),
      `The key's second line is ${LINES[1]}.`,
    ]) {
      const refused = await send(bearer(command), "POST", `${task}/comments`, { body: words });
      expect(await errorOf(refused), words.slice(0, 20)).toBe("secret.in_words");
    }
  });

  it("are taken where the store keeps a plain word, a number or a name that is in them", async () => {
    const taken = await send(bearer(command), "POST", `${task}/comments`, {
      body: "It is true: mira@example.com answers at port 8080. 비밀번호는 저장소에 넣었습니다.",
    });
    expect(taken.status).toBe(201);
  });

  it("are looked for in every file but one with a byte of nothing near its beginning, which is no text", async () => {
    const hands = (bytes: Uint8Array) =>
      send(bearer(command), "POST", `${run}/files`, formOf({}, file(bytes)));
    const said = Buffer.from(`key=${PASSWORD}`);
    const colour = (code: number) => Buffer.from(`${String.fromCharCode(0x1b)}[${code}m`);
    for (const [what, bytes] of [
      ["a log in colours", [colour(32), said, colour(0)]],
      ["a letter that is no UTF-8", [Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]), said]],
      ["UTF-16 by its mark", [Buffer.from([0xff, 0xfe]), Buffer.from(said.toString(), "utf16le")]],
      ["a byte of nothing far in", [Buffer.alloc(8 * 1024, " "), Buffer.from([0, 0x20]), said]],
    ] as const) {
      expect(await errorOf(await hands(Buffer.concat(bytes))), what).toBe("secret.in_words");
    }
    const coloured = Buffer.concat([colour(32), Buffer.from(BY_FORM), colour(0)]);
    expect(await errorOf(await hands(coloured))).toBe("secret.in_words");
    const binary = Buffer.concat([Buffer.from([0x89, 0x50, 0x00, 0x01]), said]);
    expect((await hands(binary)).status).toBe(201);
  });

  it("are looked for in a part of a form as its route reads it, and as it came besides", async () => {
    const spelled = [...PASSWORD]
      .map((one) => `\\u${one.charCodeAt(0).toString(16).padStart(4, "0")}`)
      .join("");
    const asked = (words: string, ahead = ""): string =>
      `${ahead}{"question":"Is it ${words}?","options":[{"label":"Yes"},{"label":"No"}]}`;
    const asks = (decision: string) =>
      send(
        bearer(command),
        "POST",
        `${WEB}/decisions`,
        formOf({ decision }, file("A plain word.")),
      );
    // However its letters are spelled, and however long the part is that the route still reads.
    for (const ahead of ["", " ".repeat(70_000), " ".repeat(200_000)]) {
      expect(await errorOf(await asks(asked(spelled, ahead))), `${ahead.length}`).toBe(
        "secret.in_words",
      );
      expect((await asks(asked("a plain word", ahead))).status, `${ahead.length}`).toBe(201);
    }
    // A longer one is no decision to the route, and is looked through as it came.
    const beyond = " ".repeat(256 * 1024);
    expect(await errorOf(await asks(asked(spelled, beyond)))).toBe("request.invalid");
    expect(await errorOf(await asks(asked(PASSWORD, beyond)))).toBe("secret.in_words");
    // A comment is kept as it was written, whatever it reads as: the first of two alike too.
    const twice = `{"password":"${PASSWORD}","password":"x"}`;
    const commented = await send(
      bearer(command),
      "POST",
      `${task}/comments`,
      formOf({ body: twice }, file("A plain word.")),
    );
    expect(await errorOf(commented)).toBe("secret.in_words");
  });

  it("are held in a file of one run of letters behind a token's beginning, and never an error", async () => {
    const letters = randomBytes(48 * 1024).toString("hex");
    const long = `${"xoxb"}-${letters.repeat(94)}`;
    expect(long.length).toBeGreaterThan(9_000_000);
    const refused = await send(bearer(command), "POST", `${run}/files`, formOf({}, file(long)));
    expect(await errorOf(refused)).toBe("secret.in_words");
  });

  it("are none in what the runner of the account took its secrets out of, a part of one too", async () => {
    const key = randomBytes(24).toString("hex");
    const address = `postgres://app:${key}@db.internal:5432/board`;
    const path = agentPath("me", "secrets", "db.url");
    expect((await send(bearer(command), "PUT", path, { value: address })).status).toBe(200);
    const wrote = `login refused for app with ${key.slice(0, 20)}\n${key.slice(20)}`;
    const wakes = (text: string) =>
      send(bearer(command), "POST", agentPath("me", "wakes"), { key: "job-backup", text });
    expect(await errorOf(await wakes(wrote))).toBe("secret.in_words");
    const redact = redactorOf([PASSWORD, KEY, "true", "8080", "mira@example.com", address]);
    expect((await wakes(redact(wrote))).status).toBe(201);
    expect((await send(bearer(command), "DELETE", path)).status).toBeLessThan(300);
  });

  it("are held for an agent of the account's own too, and by the page the account is signed in at", async () => {
    const helper = await tokenOf(mira, "a helper");
    for (const as of [bearer(helper), mira]) {
      const refused = await send(as, "POST", `${task}/comments`, { body: PASSWORD });
      expect(await errorOf(refused)).toBe("secret.in_words");
    }
  });

  it("are not told to whoever may not write there", async () => {
    await h.project(alice, { key: "ops", name: "Operations", visibility: "private" });
    const refused = await send(bearer(command), "POST", `${projectPath("ops")}/tasks`, {
      title: PASSWORD,
    });
    expect(`${refused.status} ${await errorOf(refused)}`).toBe("404 project.not_found");
  });

  it("are taken where they are what the route takes: a secret, for its own store or another's", async () => {
    const again = await send(bearer(command), "PUT", agentPath("me", "secrets", "mail.password"), {
      value: PASSWORD,
    });
    expect(again.status).toBe(200);
    const offered = await send(bearer(command), "POST", agentPath("rio", "secret-offers"), {
      name: "mail.password",
      value: PASSWORD,
    });
    expect(offered.status).toBe(201);
    // What stands beside it in the clear is looked through, for the value it offers as well.
    const other = "Zk4Wq9".repeat(4);
    const offers = (note: string, name = "new.key", names: string[] = []) =>
      send(letting(...names), "POST", agentPath("rio", "secret-offers"), {
        name,
        value: other,
        note,
      });
    for (const [note, name, names, says] of [
      [`As ${PASSWORD} was.`, "new.key", [], "your secret mail.password"],
      [`As ${PASSWORD} was.`, "new.key", ["mail.password"], "your secret mail.password"],
      [`It is ${other}.`, "new.key", ["new.key", "value"], "the value it offers"],
      // Sent for its name too, which is then never said back.
      [`It is ${other}.`, other, [other], "the value it offers"],
    ] as const) {
      const refused = await offers(note, name, [...names]);
      const said = await refused.text();
      expect(JSON.parse(said), says).toEqual({
        error: {
          code: "secret.in_words",
          message: `What was written holds ${says}, so nothing was done with it. Take it out: a note is kept as it is written.`,
        },
      });
      saysNone(said);
      expect(partsOf(other).filter((part) => said.includes(part))).toEqual([]);
    }
    expect((await offers("For the mail.")).status).toBe(201);
    // And every name on that list is a route there is.
    const routes = new Set(h.app.routes.map(routeName));
    expect(
      Object.keys({ ...NOT_LOOKED_THROUGH, ...NOTHING_OPENS }).filter((name) => !routes.has(name)),
    ).toEqual([]);
  });
});

describe("a secret an agent account names", () => {
  it("is let through in that one writing, and stands on the account's record with where", async () => {
    // Another name than the one that is there opens nothing.
    const other = await send(letting("deploy.key"), "POST", `${task}/comments`, { body: PASSWORD });
    expect(await errorOf(other)).toBe("secret.in_words");
    expect(await record()).toEqual([]);
    const refused = restErrorSchema.parse(
      await (
        await send(bearer(command), "POST", `${task}/comments`, {
          body: `${PASSWORD} ${BY_FORM}`,
        })
      ).json(),
    );
    expect(refused.error.message).toBe(
      "What was written holds your secret mail.password and a GitHub token, so nothing was done with it. Take it out, or, where the person it is from asked for it here, write it again with --secret mail.password --secret github-token.",
    );
    const taken = await send(letting("mail.password", "github-token"), "POST", `${task}/comments`, {
      body: `${PASSWORD} ${BY_FORM}`,
    });
    expect(taken.status).toBe(201);
    expect(await record()).toMatchObject([
      { name: "github-token", place: "/projects/web", to: null, seeded: false, agent: null },
      { name: "mail.password", place: "/projects/web", to: null, by: { id: miraId } },
    ]);
    // A name with nothing of it in the words is no line of the record.
    const none = await send(letting("mail.password"), "POST", `${task}/comments`, { body: "Hi." });
    expect(none.status).toBe(201);
    expect(await record()).toHaveLength(2);
    // The agent the account wrote it through is named.
    const helper = await tokenOf(mira, "another helper");
    await send(
      { ...bearer(helper), [SECRET_HEADER]: "mail.password" },
      "POST",
      `${task}/comments`,
      { body: PASSWORD },
    );
    expect((await record())[0]).toMatchObject({ agent: "another helper" });
    // To another agent account: who it is, and never by a name in the place, which would outlast them.
    await send(alice, "PATCH", `${REST_ROUTES.people}/${rioId}`, { managerId: miraId });
    const told = await send(letting("mail.password"), "POST", agentPath("rio", "signals"), {
      kind: "tell",
      text: PASSWORD,
    });
    expect(told.status).toBe(201);
    expect((await record())[0]).toMatchObject({ place: "/agents", to: { id: rioId } });
  });

  it("is let through by no name where a plugin takes the words, who may hand them to anybody", async () => {
    const before = await record();
    for (const [what, path, body] of [
      ["a line of its command", ["invoke"], { argv: ["greet", "--to", PASSWORD] }],
      ["a command by its name", ["commands", "greet"], { args: { to: PASSWORD } }],
      ["a file", ["files"], formOf({}, file(PASSWORD))],
      ["an endpoint", ["x", "inbox"], { text: PASSWORD }],
      ["a path of an endpoint", ["x", "inbox", "new"], { text: PASSWORD }],
    ] as const) {
      const refused = await send(
        letting("mail.password"),
        "POST",
        pluginPath("hello", ...path),
        body,
      );
      expect(restErrorSchema.parse(await refused.json()).error, what).toEqual({
        code: "secret.in_words",
        message:
          "What was written holds your secret mail.password, so nothing was done with it. Take it out: somebody outside may read it there.",
      });
    }
    expect(await record()).toEqual(before);
  });
});

describe("words of a person's", () => {
  it("are held by the form of a credential where an agent of theirs writes, and by no store", async () => {
    const agent = await tokenOf(bob, "a laptop");
    const before = await record();
    const refused = await send(bearer(agent), "POST", `${task}/comments`, {
      body: `Use ${BY_FORM}.`,
    });
    expect(restErrorSchema.parse(await refused.json()).error).toMatchObject({
      code: "secret.in_words",
      message: expect.stringContaining("a GitHub token"),
    });
    // Another member's secret is nobody else's to be told of.
    const taken = await send(bearer(agent), "POST", `${task}/comments`, { body: PASSWORD });
    expect(taken.status).toBe(201);
    const named = await send(
      { ...bearer(agent), [SECRET_HEADER]: "github-token" },
      "POST",
      `${task}/comments`,
      { body: BY_FORM },
    );
    expect(named.status).toBe(201);
    // The record is an account's, and a person has none.
    expect(await record()).toEqual(before);
  });

  it("are not looked over where they write themselves, on the pages", async () => {
    const taken = await send(bob, "POST", `${task}/comments`, { body: `${PASSWORD} ${BY_FORM}` });
    expect(taken.status).toBe(201);
    const decision = await sendAs(
      restDecisionSchema,
      bob,
      "POST",
      `${WEB}/decisions`,
      { question: BY_FORM, options: [{ label: "Yes" }, { label: "No" }] },
      201,
    );
    expect(decision.question).toBe(BY_FORM);
  });
});

describe("words an account is about to say at a messenger", () => {
  const WORDS = agentPath("me", "words");
  const HOLDS = { held: [{ name: "mail.password", what: "your secret mail.password" }] };
  it("are answered with what they hold, by its name, and noted where it is let through", async () => {
    const before = (await record()).length;
    const asked = (text: string, secrets?: string[]) =>
      sendAs(
        restAgentWordsSchema,
        bearer(command),
        "POST",
        WORDS,
        {
          texts: [text],
          ...(secrets === undefined ? {} : { said: { secrets, place: "slack", to: "Bob" } }),
        },
        200,
      );
    expect(await asked("Good morning.")).toEqual({ held: [] });
    expect(await asked(`Here: ${PASSWORD} ${BY_FORM}`)).toEqual({
      held: [
        { name: "mail.password", what: "your secret mail.password" },
        { name: "github-token", what: "a GitHub token" },
      ],
    });
    // Named in part, nothing of it is let through yet, and nothing noted.
    expect(await asked(`Here: ${PASSWORD} ${BY_FORM}`, ["mail.password"])).toEqual({
      held: [{ name: "github-token", what: "a GitHub token" }],
    });
    expect(await record()).toHaveLength(before);
    expect(await asked(`Here: ${PASSWORD}`, ["mail.password"])).toEqual({ held: [] });
    expect((await record())[0]).toMatchObject({
      name: "mail.password",
      place: "slack",
      to: { id: bobId },
    });
    expect(await record()).toHaveLength(before + 1);
    // A login nobody goes by is no reason to say nothing: the place stands alone.
    const stranger = { secrets: ["mail.password"], place: "slack", to: "nobody-here" };
    await send(bearer(command), "POST", WORDS, { texts: [PASSWORD], said: stranger });
    expect((await record())[0]).toMatchObject({ place: "slack", to: null });
  });

  it("are noted with nobody where two members go by the login they are said to", async () => {
    const handle = drizzleOf(h.database);
    const [one] = await handle.select({ of: people.workspaceId }).from(people);
    for (const host of ["gh", "gl"]) {
      await handle.insert(people).values({
        workspaceId: one?.of ?? "",
        host,
        hostAccountId: `invented-${host}`,
        login: "twin",
        lastLoginAt: new Date(),
      });
    }
    const said = { secrets: ["mail.password"], place: "discord", to: "twin" };
    await sendAs(
      restAgentWordsSchema,
      bearer(command),
      "POST",
      WORDS,
      { texts: [PASSWORD], said },
      200,
    );
    expect((await record())[0]).toMatchObject({ place: "discord", to: null });
  });

  it("are looked through text for text: the end of one and the beginning of the next are no value", async () => {
    const asked = (...texts: string[]) =>
      sendAs(restAgentWordsSchema, bearer(command), "POST", WORDS, { texts }, 200);
    const half = PASSWORD.length / 2;
    expect(await asked(PASSWORD.slice(0, half), PASSWORD.slice(half))).toEqual({ held: [] });
    expect(await asked("The plan.", `Of ${PASSWORD}`)).toEqual(HOLDS);
  });

  it("are the account's own to ask about, on a session of its own", async () => {
    const helper = await tokenOf(mira, "one more helper");
    const refused = await send(bearer(helper), "POST", WORDS, { texts: ["Hi."] });
    expect(`${refused.status} ${await errorOf(refused)}`).toBe("403 secret.own_session");
    expect(await errorOf(await send(bob, "POST", WORDS, { texts: ["Hi."] }))).toBe(
      "agent.not_found",
    );
    const nobody = await send(bearer("nobody"), "POST", WORDS, { texts: ["Hi."] });
    expect(nobody.status).toBe(401);
    const before = await record();
    for (const unread of [
      { texts: PASSWORD },
      { texts: [] },
      // The place is a messenger's name, and nothing else is kept of it.
      { texts: ["Hi."], said: { secrets: ["mail.password"], place: PASSWORD } },
      { texts: ["Hi."], said: { secrets: ["mail.password"], place: `to ${PASSWORD}` } },
    ]) {
      const refused = await send(bearer(command), "POST", WORDS, unread);
      expect(refused.status).toBe(400);
      saysNone(await refused.text());
    }
    expect(await record()).toEqual(before);
  });
});

describe("the account's own command at a messenger", () => {
  /** What Slack was asked to send. */
  const sent: unknown[] = [];
  /** Slack, as far as a sending asks it: a direct conversation with Bob, and a group. */
  const slack = (url: URL, body: string | undefined): unknown => {
    const channel = url.searchParams.get("channel");
    switch (url.pathname) {
      case "/api/auth.test":
        return { ok: true, user_id: "U0MIRA", team_id: "T0ACME" };
      case "/api/conversations.info":
        return {
          ok: true,
          channel:
            channel === "D0BOB"
              ? { id: channel, is_im: true, user: "U0BOB" }
              : { id: channel, is_mpim: true },
        };
      case "/api/chat.postMessage":
        sent.push(JSON.parse(body ?? "null"));
        return { ok: true, ts: "1762801000.000100" };
      default:
        return { ok: false, error: "unknown_method" };
    }
  };
  /** Runs `console agent say` as Mira, against this console and that Slack. */
  const say = async (line: string, words: string) => {
    let printed = "";
    const nothing = async (): Promise<never> => {
      throw new Error("no files here");
    };
    const print = (text: string) => {
      printed += text;
    };
    const io: CliIo = {
      env: { CONSOLE_URL: SIGN_IN_URL, CONSOLE_TOKEN: command },
      stdout: print,
      stderr: print,
      fetch: async (url, init) =>
        url.startsWith(SIGN_IN_URL)
          ? h.app.fetch(new Request(url, init))
          : Response.json(
              slack(new URL(url), typeof init?.body === "string" ? init.body : undefined),
            ),
      readStdin: async () => words,
      readFile: nothing,
      readBytes: nothing,
      writeBytes: nothing,
      store: {
        load: async () => undefined,
        save: async () => "nowhere",
        clear: async () => undefined,
      },
      directory: { load: async () => undefined, save: async () => "nowhere" },
      sleep: async () => undefined,
      now: () => Date.now(),
    };
    return { code: await runCli(["agent", "say", ...line.split(" ")], io), printed };
  };

  beforeAll(async () => {
    await send(bearer(command), "PUT", agentPath("me", "secrets", "slack.user_token"), {
      value: "a token of nobody's",
    });
    const handle = drizzleOf(h.database);
    const [bobs] = (
      await handle
        .select({ id: people.id, login: people.login, of: people.workspaceId })
        .from(people)
    ).filter(({ login }) => login === "bob");
    // Who Bob is at Slack, as a plugin that may say so said it.
    await handle.update(pluginInstalls).set({ consent: ["people:read", "people:accounts"] });
    await putMessengerAccount(h.database, {
      workspaceId: bobs?.of ?? "",
      plugin: "hello",
      messenger: "slack",
      team: "T0ACME",
      account: "U0BOB",
      personId: bobs?.id ?? "",
      actor: undefined,
      loaded: ["hello"],
      most: 100,
      now: new Date(),
    });
  });

  it("asks this console before it sends, and says a secret to the one member who asked for it alone", async () => {
    const before = (await record()).length;
    expect((await say("slack:G0TEAM", "Good morning.")).printed).toContain("Sent to slack:G0TEAM");
    const group = await say("slack:G0TEAM --secret mail.password", PASSWORD);
    expect(group.code).toBe(1);
    expect(group.printed).toContain("others than one member of the console may read it there");
    const asked = await say("slack:D0BOB", PASSWORD);
    expect(asked.code).toBe(1);
    expect(asked.printed).toContain(
      "where @bob asked for it here, send it again with --secret mail.password.",
    );
    saysNone(group.printed + asked.printed);
    expect(sent).toHaveLength(1);
    expect(await record()).toHaveLength(before);
    const named = await say("slack:D0BOB --secret mail.password", PASSWORD);
    expect(named.printed).toContain("Sent to slack:D0BOB");
    expect(sent.at(-1)).toMatchObject({ channel: "D0BOB", markdown_text: PASSWORD });
    expect((await record())[0]).toMatchObject({
      name: "mail.password",
      place: "slack",
      to: { id: bobId },
    });
  });
});

describe("a store that is full", () => {
  it("costs a writing no time anybody would notice", async () => {
    const rio = await h.signIn("dana");
    const own = bearer(await commandOf(rio));
    // Each as large as a value may be: a file of settings, a key a line, drawn as keys are.
    const drawn = () => randomBytes(24).toString("base64url");
    const last = "zX9cV1".repeat(5);
    for (let at = 0; at < MAX_AGENT_SECRETS; at += 1) {
      const lines = Array.from(
        { length: 160 },
        (_, line) => `KEY=${at === MAX_AGENT_SECRETS - 1 && line === 9 ? last : drawn()}`,
      );
      const value = lines.join("\n").slice(0, MAX_AGENT_SECRET_BYTES);
      const kept = await send(own, "PUT", agentPath("me", "secrets", `settings.${at}`), { value });
      expect(kept.status).toBe(200);
    }
    const words = "A report of what was done today, and why. ".repeat(450);
    const from = performance.now();
    expect((await send(own, "POST", `${task}/comments`, { body: words })).status).toBe(201);
    const took = performance.now() - from;
    // A tenth of it on a machine at rest; the bound is for one that runs every other test beside.
    expect(took).toBeLessThan(2_000);
    const held = await send(own, "POST", `${task}/comments`, { body: `${words} ${last}.` });
    expect(await errorOf(held)).toBe("secret.in_words");
    expect((await get(own, REST_ROUTES.me)).status).toBe(200);
  });
});
