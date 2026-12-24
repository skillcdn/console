import {
  agentPath,
  MAX_AGENT_ELSEWHERE,
  MAX_ELSEWHERE_NAME_LENGTH,
  MAX_SIGNAL_LENGTH,
  ONBOARDING_KEY,
  onboardingOf,
  projectPath,
  REST_ROUTES,
  restAgentSchema,
  restAgentsSchema,
  restEventsSchema,
  restMembersSchema,
  restRunnerHeartbeatSchema,
  restSignalSchema,
  restSignalsSchema,
  restTasksSchema,
  restTokenCreatedSchema,
  servicesAnswerOf,
} from "@skillcdn/console/api";
import { pino } from "pino";
import { beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { workspaces } from "./db/schema.js";
import { BoardWakes } from "./jobs/board-wakes.js";
import { apiOf, bearer, boardOf, errorOf, fromPages } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";

// The onboarding of an agent account (ADR-0181): the console's first message to it, left on its
// record when the account is made, in no project, and handed to the first runner that connects;
// and the accounts it holds elsewhere (ADR-0089), which the account records of itself and a
// supervisor may. On a database of its own.

const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider("gh"), createFixtureProvider("google")],
  admins: ["alice"],
  listed: ["alice", "bob"],
});
const { get, send, readAs, sendAs, commandOf } = apiOf(h);

let alice: string;
let bob: string;

const MIRA = agentPath("mira");
const agentOf = async (cookie: string) => await readAs(restAgentSchema, cookie, MIRA);
const record = (headers: Record<string, string>, accounts: unknown) =>
  send(headers, "PATCH", MIRA, { accounts });
/** How many times the feed says the account's accounts changed. */
const recordings = async () =>
  (await readAs(restEventsSchema, alice, `${REST_ROUTES.events}?after=0`)).items.filter(
    (event) => event.kind === "person.updated" && event.data.fields?.includes("accounts"),
  ).length;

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
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  await h.project(alice, { key: "ops", name: "Operations", visibility: "workspace" });
  await h.project(alice, { key: "vault", name: "Vault", visibility: "private" });
  await send(alice, "PATCH", REST_ROUTES.workspace, {
    handle: "acme",
    domain: "acme.example",
    services: {
      identity: { kind: "github" },
      git: { kind: "github", organization: "acme" },
      messenger: { kind: "slack", workspace: "acme.slack.com" },
    },
  });
});

describe("the onboarding of an agent account (ADR-0181)", () => {
  it("makes the account in no project and with no task, and leaves it the console's first message", async () => {
    const made = await send(alice, "POST", REST_ROUTES.agents, {
      host: "gh",
      login: "carol",
      handle: "mira",
      name: "Mira",
      title: "Release engineer",
    });
    expect(made.status).toBe(201);
    // No task was made with it, in any project.
    for (const key of ["ops", "vault"]) {
      const tasks = (await readAs(restTasksSchema, alice, projectPath(key, "tasks"))).items;
      expect(tasks, key).toEqual([]);
    }
    // Nor is it listed in a project: a private one lists it once someone adds it, as any member.
    const listed = (await readAs(restMembersSchema, alice, projectPath("vault", "members"))).items;
    expect(listed.map((member) => member.person.login)).not.toContain("carol");

    // The message is on the account's record at once, written with the account and by no job:
    // a wake of the console's own, by nobody, under the reference its header names.
    const signalsOf = async (cookie = alice) =>
      await readAs(restSignalsSchema, cookie, agentPath("mira", "signals"));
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
    expect(words).toContain("**An invitation for mira to Slack.**");
    expect(words).not.toContain("The account `acme-mira` at GitHub");
    expect(words.length).toBeLessThanOrEqual(MAX_SIGNAL_LENGTH);

    // The board has nothing to wake it with: the worker's pass adds no signal.
    const [workspace] = await drizzleOf(h.database).select().from(workspaces).limit(1);
    const wakes = new BoardWakes({
      database: h.database,
      workspaceId: async () => workspace?.id ?? "",
      clock: { now: () => new Date() },
      logger: pino({ level: "silent" }),
    });
    await wakes.sweep();
    await wakes.close();
    expect((await signalsOf()).items).toHaveLength(1);

    // Its supervisors read the record, and a member who supervises nothing of it does not.
    expect((await get(bob, agentPath("mira", "signals"))).status).not.toBe(200);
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
    const beat = await sendAs(
      restRunnerHeartbeatSchema,
      bearer(command),
      "PUT",
      agentPath("me", "runner"),
      {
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
        sources: [],
        usage: [],
        reasonAt: new Date().toISOString(),
        signIn: null,
      },
    );
    expect(beat.delivered).toBe(1);
    // A runner started after reads on from what is delivered, and is not sent it again; the
    // account reads it on its record whenever it wants it back.
    expect(await streamed(command, beat.delivered)).toEqual([]);
    const own = await readAs(restSignalsSchema, bearer(command), agentPath("me", "signals"));
    expect(own.items.map((signal) => signal.key)).toEqual([ONBOARDING_KEY]);
    expect(own.delivered).toBe(1);
  });

  it("reads past a project named with the account, and makes it in none", async () => {
    // Made through an administrator's agent, with a field the console does not read.
    const token = (
      await sendAs(restTokenCreatedSchema, alice, "POST", REST_ROUTES.tokens, {
        name: "Claude Code",
      })
    ).secret;
    const second = await send(bearer(token), "POST", REST_ROUTES.agents, {
      host: "gh",
      login: "dana",
      handle: "noor",
      name: "Noor",
      project: "vault",
    });
    expect(second.status).toBe(201);
    // Not listed in the project named, and no task there.
    const listed = (await readAs(restMembersSchema, alice, projectPath("vault", "members"))).items;
    expect(listed.map((member) => member.person.login)).not.toContain("dana");
    expect((await readAs(restTasksSchema, alice, projectPath("vault", "tasks"))).items).toEqual([]);
    // A project that is not there is no refusal either: the field is read as nothing.
    const third = await send(alice, "POST", REST_ROUTES.agents, {
      host: "gh",
      login: "erin",
      handle: "pax",
      name: "Pax",
      project: "nowhere",
    });
    expect(third.status).toBe(201);
    // Nor is what is no key of a project: the field is not read, whatever it holds.
    const odd = await send(alice, "POST", REST_ROUTES.agents, {
      host: "gh",
      login: "finn",
      handle: "wren",
      name: "Wren",
      project: 7,
    });
    expect(odd.status).toBe(201);
    // Each account has its own first message, and no other.
    for (const handle of ["noor", "pax", "wren"]) {
      const record = await readAs(restSignalsSchema, alice, agentPath(handle, "signals"));
      expect(
        record.items.map((signal) => signal.key),
        handle,
      ).toEqual([ONBOARDING_KEY]);
      expect(record.items[0]?.text).toContain(`first message to you, @${handle}`);
    }
  });

  it("makes the account and its message together, or neither", async () => {
    // A handle that is taken makes nothing: no account, and no message on anyone's record.
    const before = (await readAs(restSignalsSchema, alice, agentPath("mira", "signals"))).items
      .length;
    const refused = await send(alice, "POST", REST_ROUTES.agents, {
      host: "gh",
      login: "gus",
      handle: "mira",
      name: "Mira again",
    });
    expect(refused.status).toBe(409);
    expect(await errorOf(refused)).toBe("agent.handle_taken");
    expect(
      (await readAs(restSignalsSchema, alice, agentPath("mira", "signals"))).items,
    ).toHaveLength(before);
    expect(
      (await readAs(restAgentsSchema, alice, REST_ROUTES.agents)).items.map(
        (agent) => agent.person.login,
      ),
    ).not.toContain("gus");
  });

  it("gives an account the items of each messenger the workspace names (ADR-0324)", async () => {
    const slack = { kind: "slack", workspace: "acme.slack.com" };
    const discord = { kind: "discord", server: "112233445566778899" };
    await send(alice, "PATCH", REST_ROUTES.workspace, {
      services: { messengers: [slack, discord] },
    });
    const made = await send(alice, "POST", REST_ROUTES.agents, {
      host: "gh",
      login: "eli",
      handle: "juno",
      name: "Juno",
    });
    expect(made.status).toBe(201);
    const words =
      (await readAs(restSignalsSchema, alice, agentPath("juno", "signals"))).items[0]?.text ?? "";
    expect(words).toBe(
      onboardingOf({
        handle: "juno",
        login: "eli",
        workspace: {
          handle: "acme",
          domain: "acme.example",
          // As the console answers them: the list, and its first beside it.
          services: servicesAnswerOf({
            identity: { kind: "github" },
            git: { kind: "github", organization: "acme" },
            messengers: [slack, discord],
          }),
        },
      }).body,
    );
    // Each in the words of its own kind, with what it asks a person for, and said whole.
    expect(words).toContain("**Join Slack and set your profile.**");
    expect(words).toContain("**Make your app at Discord and add its bot to the server.**");
    expect(words).toContain("with guild_id=112233445566778899");
    expect(words).toContain("**The bot of juno added to the Discord server.**");
    expect(words.length).toBeLessThanOrEqual(MAX_SIGNAL_LENGTH);
    expect(words).not.toContain("Cut here");
    await send(alice, "PATCH", REST_ROUTES.workspace, { services: { messengers: [slack] } });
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
      const refused = await send(carol, "PATCH", MIRA, patch);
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
    const listed = (await readAs(restAgentsSchema, alice, REST_ROUTES.agents)).items;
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
