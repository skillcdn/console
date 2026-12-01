import {
  agentPath,
  CLAIM_PATH,
  connectPath,
  MAX_AGENT_ELSEWHERE,
  MAX_ELSEWHERE_NAME_LENGTH,
  MAX_SIGNAL_LENGTH,
  ONBOARDING_KEY,
  onboardingOf,
  projectPath,
  REST_ROUTES,
  restAgentSchema,
  restAgentsSchema,
  restClaimSchema,
  restConnectionSchema,
  restErrorSchema,
  restEventsSchema,
  restMembersSchema,
  restRunnerHeartbeatSchema,
  restSignalSchema,
  restSignalsSchema,
  restTasksSchema,
  restTokenCreatedSchema,
} from "@skillcdn/console/api";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { workspaces } from "./db/schema.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "./db/testing.js";
import { BoardWakes } from "./jobs/board-wakes.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { createHarness, type Harness, SIGN_IN_URL } from "./testing/harness.js";

// The onboarding of an agent account (ADR-0181): the console's first message to it, left on its
// record when the account is made, in no project, and handed to the first runner that connects;
// and the accounts it holds elsewhere (ADR-0089), which the account records of itself and a
// supervisor may. On a database of its own.

let testDatabase: TestDatabase;
let h: Harness;
let alice: string;
let bob: string;

const JSON_HEADERS = { "content-type": "application/json" };
const fromPages = (cookie: string) => ({ cookie, origin: SIGN_IN_URL });
const get = (headers: Record<string, string>, path: string) => h.request(path, { headers });
const send = (headers: Record<string, string>, method: string, path: string, body?: unknown) =>
  h.request(path, {
    method,
    headers: { ...headers, ...JSON_HEADERS },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const errorOf = async (response: Response) =>
  restErrorSchema.parse(await response.json()).error.code;
const bearer = (secret: string) => ({ authorization: `Bearer ${secret}` });
const MIRA = agentPath("mira");
const agentOf = async (cookie: string) =>
  restAgentSchema.parse(await (await get({ cookie }, MIRA)).json());
const record = (headers: Record<string, string>, accounts: unknown) =>
  send(headers, "PATCH", MIRA, { accounts });
/** How many times the feed says the account's accounts changed. */
const recordings = async () =>
  restEventsSchema
    .parse(await (await get({ cookie: alice }, `${REST_ROUTES.events}?after=0`)).json())
    .items.filter(
      (event) => event.kind === "person.updated" && event.data.fields?.includes("accounts"),
    ).length;

/** A command signed in as whoever the cookie carries: the secret of its session, a runner's one credential. */
async function commandOf(cookie: string): Promise<string> {
  const begun = await send({}, "POST", REST_ROUTES.connect, { agent: "console", as: "self" });
  const connection = restConnectionSchema.parse(await begun.json());
  await send(fromPages(cookie), "POST", connectPath(connection.code, "approve"));
  const claim = restClaimSchema.parse(
    await (await send({}, "POST", CLAIM_PATH, { secret: connection.secret })).json(),
  );
  if (claim.status !== "signed_in") {
    throw new Error("the command was not signed in");
  }
  return claim.secret;
}

/**
 * What a runner's stream carries from after a signal on, read until the stream has been quiet
 * for a moment: the signals it was sent, in order.
 */
async function streamed(secret: string, after: number) {
  const response = await get(
    bearer(secret),
    `${agentPath("me", "signals", "stream")}?after=${after}`,
  );
  expect(response.status).toBe(200);
  const reader = response.body?.getReader();
  if (reader === undefined) {
    throw new Error("no body to read");
  }
  const decoder = new TextDecoder();
  let text = "";
  for (;;) {
    const read = await Promise.race([
      reader.read(),
      new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 400)),
    ]);
    if (read === undefined || read.done) {
      break;
    }
    text += decoder.decode(read.value, { stream: true });
  }
  await reader.cancel().catch(() => undefined);
  return text
    .split("\n\n")
    .flatMap((block) => block.split("\n").filter((line) => line.startsWith("data: ")))
    .map((line) => restSignalSchema.parse(JSON.parse(line.slice("data: ".length))));
}

beforeAll(async () => {
  testDatabase = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
  h = createHarness(testDatabase, {
    providers: [createFixtureProvider("gh"), createFixtureProvider("google")],
    admins: ["alice"],
    listed: ["alice", "bob"],
  });
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  await h.project(alice, { key: "ops", name: "Operations", visibility: "workspace" });
  await h.project(alice, { key: "vault", name: "Vault", visibility: "private" });
  await send(fromPages(alice), "PATCH", REST_ROUTES.workspace, {
    handle: "acme",
    domain: "acme.example",
    services: {
      identity: { kind: "github" },
      git: { kind: "github", organization: "acme" },
      messenger: { kind: "slack", workspace: "acme.slack.com" },
    },
  });
});

afterAll(async () => {
  await testDatabase?.drop();
});

describe("the onboarding of an agent account (ADR-0181)", () => {
  it("makes the account in no project and with no task, and leaves it the console's first message", async () => {
    const made = await send(fromPages(alice), "POST", REST_ROUTES.agents, {
      host: "gh",
      login: "carol",
      handle: "mira",
      name: "Mira",
      title: "Release engineer",
    });
    expect(made.status).toBe(201);
    const account = restAgentSchema.parse(await made.json());
    // No task was made with it, so none is answered.
    expect(account.onboarding).toBeUndefined();
    for (const key of ["ops", "vault"]) {
      const tasks = restTasksSchema.parse(
        await (await get({ cookie: alice }, projectPath(key, "tasks"))).json(),
      ).items;
      expect(tasks, key).toEqual([]);
    }
    // Nor is it listed in a project: a private one lists it once someone adds it, as any member.
    const listed = restMembersSchema.parse(
      await (await get({ cookie: alice }, projectPath("vault", "members"))).json(),
    ).items;
    expect(listed.map((member) => member.person.login)).not.toContain("carol");

    // The message is on the account's record at once, written with the account and by no job:
    // a wake of the console's own, by nobody, under the reference its header names.
    const signalsOf = async (cookie = alice) =>
      restSignalsSchema.parse(await (await get({ cookie }, agentPath("mira", "signals"))).json());
    const record = await signalsOf();
    expect(record.items).toHaveLength(1);
    expect(record.items[0]).toMatchObject({
      number: 1,
      kind: "wake",
      source: "console",
      key: ONBOARDING_KEY,
      by: null,
      agent: null,
    });
    // It waits: no runner has taken it.
    expect(record.delivered).toBe(0);
    // Its words, for this account and the services of its workspace: what the agent does
    // itself, and what it cannot, asked as decisions on a task it writes. The account it signs
    // in with came before the line, and is asked for nowhere.
    const words = record.items[0]?.text ?? "";
    expect(words).toBe(
      onboardingOf({
        handle: "mira",
        login: "carol",
        workspace: {
          handle: "acme",
          domain: "acme.example",
          services: {
            identity: { kind: "github" },
            git: { kind: "github", organization: "acme" },
            messenger: { kind: "slack", workspace: "acme.slack.com" },
          },
        },
      }).body,
    );
    expect(words).toContain("This is the console's first message to you, @mira");
    expect(words).toContain("Make the repository `acme-mira/desk`, private");
    expect(words).toContain("`console agent mira --account <service>=<name>`");
    expect(words).toContain('`console task new "Set up @mira" --project <key> --take`');
    expect(words).toContain("**An invitation for mira to the messenger.**");
    expect(words).not.toContain("The account `acme-mira` at GitHub");
    expect(words.length).toBeLessThanOrEqual(MAX_SIGNAL_LENGTH);

    // The board has nothing to wake it with: the worker's pass adds no signal.
    const [workspace] = await drizzleOf(testDatabase.database).select().from(workspaces).limit(1);
    const wakes = new BoardWakes({
      database: testDatabase.database,
      workspaceId: async () => workspace?.id ?? "",
      clock: { now: () => new Date() },
      logger: pino({ level: "silent" }),
    });
    await wakes.sweep();
    await wakes.close();
    expect((await signalsOf()).items).toHaveLength(1);

    // Its supervisors read the record, and a member who supervises nothing of it does not.
    expect((await get({ cookie: bob }, agentPath("mira", "signals"))).status).not.toBe(200);
  });

  it("hands the message to the first runner that connects, once", async () => {
    // The account signs in as itself, and its command is its runner's credential.
    const carol = await h.signIn("carol");
    const command = await commandOf(carol);
    // A runner that begins holds nothing: it reads its record from the start, and the message
    // is the first thing its stream carries.
    const first = await streamed(command, 0);
    expect(first.map((signal) => [signal.number, signal.source, signal.key])).toEqual([
      [1, "console", ONBOARDING_KEY],
    ]);
    expect(first[0]?.text).toContain("This is the console's first message to you, @mira");
    // The runner says it is delivered, and the record holds that.
    const beat = restRunnerHeartbeatSchema.parse(
      await (
        await send(bearer(command), "PUT", agentPath("me", "runner"), {
          state: "running",
          reason: "started",
          delivered: 1,
          session: null,
          machine: { name: "mac-mini", os: "macOS 15.1", user: "mira" },
          runner: "0.6.0",
          product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: true },
          offers: {
            models: ["opus", "sonnet"],
            efforts: ["low", "medium", "high"],
            steer: true,
            images: true,
            resume: true,
          },
          running: { model: null, effort: null },
        })
      ).json(),
    );
    expect(beat.delivered).toBe(1);
    // A runner started after reads on from what is delivered, and is not sent it again; the
    // account reads it on its record whenever it wants it back.
    expect(await streamed(command, beat.delivered)).toEqual([]);
    const own = restSignalsSchema.parse(
      await (await get(bearer(command), agentPath("me", "signals"))).json(),
    );
    expect(own.items.map((signal) => signal.key)).toEqual([ONBOARDING_KEY]);
    expect(own.delivered).toBe(1);
  });

  it("takes a project a command of before sends, and does nothing with it", async () => {
    // Made through an administrator's agent, with the project a console before 0.6.4 required.
    const token = restTokenCreatedSchema.parse(
      await (
        await send(fromPages(alice), "POST", REST_ROUTES.tokens, { name: "Claude Code" })
      ).json(),
    ).secret;
    const second = await send(bearer(token), "POST", REST_ROUTES.agents, {
      host: "gh",
      login: "dana",
      handle: "noor",
      name: "Noor",
      project: "vault",
    });
    expect(second.status).toBe(201);
    expect(restAgentSchema.parse(await second.json()).onboarding).toBeUndefined();
    // Not listed in the project named, and no task there.
    const listed = restMembersSchema.parse(
      await (await get({ cookie: alice }, projectPath("vault", "members"))).json(),
    ).items;
    expect(listed.map((member) => member.person.login)).not.toContain("dana");
    expect(
      restTasksSchema.parse(
        await (await get({ cookie: alice }, projectPath("vault", "tasks"))).json(),
      ).items,
    ).toEqual([]);
    // A project that is not there is no refusal either: the field is read as nothing.
    const third = await send(fromPages(alice), "POST", REST_ROUTES.agents, {
      host: "gh",
      login: "erin",
      handle: "pax",
      name: "Pax",
      project: "nowhere",
    });
    expect(third.status).toBe(201);
    // What is no key of a project is still refused where it is read: the body is parsed whole.
    const odd = await send(fromPages(alice), "POST", REST_ROUTES.agents, {
      host: "gh",
      login: "finn",
      handle: "wren",
      name: "Wren",
      project: 7,
    });
    expect(odd.status).toBe(400);
    expect(await errorOf(odd)).toBe("request.invalid");
    // Each account has its own first message, and no other.
    for (const handle of ["noor", "pax"]) {
      const record = restSignalsSchema.parse(
        await (await get({ cookie: alice }, agentPath(handle, "signals"))).json(),
      );
      expect(
        record.items.map((signal) => signal.key),
        handle,
      ).toEqual([ONBOARDING_KEY]);
      expect(record.items[0]?.text).toContain(`first message to you, @${handle}`);
    }
  });

  it("makes the account and its message together, or neither", async () => {
    // A handle that is taken makes nothing: no account, and no message on anyone's record.
    const before = restSignalsSchema.parse(
      await (await get({ cookie: alice }, agentPath("mira", "signals"))).json(),
    ).items.length;
    const refused = await send(fromPages(alice), "POST", REST_ROUTES.agents, {
      host: "gh",
      login: "gus",
      handle: "mira",
      name: "Mira again",
    });
    expect(refused.status).toBe(409);
    expect(await errorOf(refused)).toBe("agent.handle_taken");
    expect(
      restSignalsSchema.parse(
        await (await get({ cookie: alice }, agentPath("mira", "signals"))).json(),
      ).items,
    ).toHaveLength(before);
    expect(
      restAgentsSchema
        .parse(await (await get({ cookie: alice }, REST_ROUTES.agents)).json())
        .items.map((agent) => agent.person.login),
    ).not.toContain("gus");
  });
});

describe("the accounts an agent account holds elsewhere (ADR-0089)", () => {
  it("are recorded by a supervisor and by the account itself, and by nobody else", async () => {
    expect((await agentOf(alice)).accounts).toEqual({});
    const first = await record(fromPages(alice), { github: "acme-mira" });
    expect(first.status).toBe(200);
    expect(restAgentSchema.parse(await first.json()).accounts).toEqual({ github: "acme-mira" });

    // The account, signed in as itself, records its own: the one thing it keeps of itself here.
    const carol = await h.signIn("carol");
    const own = await record(fromPages(carol), { slack: "U0123 (mira)" });
    expect(own.status).toBe(200);
    expect(restAgentSchema.parse(await own.json()).accounts).toEqual({
      github: "acme-mira",
      slack: "U0123 (mira)",
    });
    // Its persona stays a supervisor's to keep, alone or beside an account.
    for (const patch of [{ name: "Mirabel" }, { name: "Mirabel", accounts: { mail: "m@x" } }]) {
      const refused = await send(fromPages(carol), "PATCH", MIRA, patch);
      expect(refused.status).toBe(403);
      expect(await errorOf(refused)).toBe("auth.forbidden");
    }
    // A member who sees the account and supervises nothing of it records nothing.
    const stranger = await record(fromPages(bob), { github: "someone-else" });
    expect(stranger.status).toBe(403);
    expect(await agentOf(alice)).toMatchObject({
      person: { name: "Mira" },
      accounts: { github: "acme-mira", slack: "U0123 (mira)" },
    });
    // Whoever sees the account reads them: they say what it is called, and no secret.
    expect((await agentOf(bob)).accounts).toEqual({ github: "acme-mira", slack: "U0123 (mira)" });
    // The list of the accounts says nothing of them.
    const listed = restAgentsSchema.parse(
      await (await get({ cookie: alice }, REST_ROUTES.agents)).json(),
    ).items;
    expect(listed.every((agent) => agent.accounts === undefined)).toBe(true);
  });

  it("takes one away, writes nothing that is so already, and tells the board when one changed", async () => {
    const before = await recordings();
    // What is so already writes nothing, and says nothing.
    expect((await record(fromPages(alice), { github: "acme-mira" })).status).toBe(200);
    expect((await record(fromPages(alice), { mail: null })).status).toBe(200);
    expect(await recordings()).toBe(before);
    // A name changed, one taken away and one added: once on the feed, for one request.
    const changed = await record(fromPages(alice), {
      github: "acme-mira-2",
      slack: null,
      mail: "mira@acme.example",
    });
    expect(restAgentSchema.parse(await changed.json()).accounts).toEqual({
      github: "acme-mira-2",
      mail: "mira@acme.example",
    });
    expect(await recordings()).toBe(before + 1);
  });

  it("is held to what an account is: a few, each a short name and a line, and never markup", async () => {
    for (const accounts of [
      {},
      { GitHub: "acme-mira" },
      { "git hub": "acme-mira" },
      { github: "" },
      { github: "acme\nmira" },
      { github: "x".repeat(MAX_ELSEWHERE_NAME_LENGTH + 1) },
      { github: 7 },
      { github: { name: "acme-mira" } },
      Object.fromEntries(
        Array.from({ length: MAX_AGENT_ELSEWHERE + 1 }, (_, index) => [`s${index}`, "x"]),
      ),
      "github=acme-mira",
    ]) {
      const refused = await record(fromPages(alice), accounts);
      expect(refused.status, JSON.stringify(accounts).slice(0, 60)).toBe(400);
      expect(await errorOf(refused)).toBe("request.invalid");
    }
    // What is held is counted, whatever one request names.
    const room = MAX_AGENT_ELSEWHERE - Object.keys((await agentOf(alice)).accounts ?? {}).length;
    const filled = await record(
      fromPages(alice),
      Object.fromEntries(Array.from({ length: room }, (_, index) => [`more-${index}`, "x"])),
    );
    expect(filled.status).toBe(200);
    const over = await record(fromPages(alice), { "one-more": "x" });
    expect(over.status).toBe(409);
    expect(await errorOf(over)).toBe("agent.too_many_accounts");
    // One taken away makes room for one, in the same request.
    expect((await record(fromPages(alice), { "more-0": null, "one-more": "x" })).status).toBe(200);
    // A name is words: what it holds is answered as it was written, as data.
    const odd = await record(fromPages(alice), { "one-more": '<img src=x onerror="alert(1)">' });
    expect(restAgentSchema.parse(await odd.json()).accounts?.["one-more"]).toBe(
      '<img src=x onerror="alert(1)">',
    );
  });
});
