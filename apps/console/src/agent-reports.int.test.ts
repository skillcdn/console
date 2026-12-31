import {
  agentPath,
  createClient,
  MAX_AGENT_REPORTS_PER_HOUR,
  MAX_REPORT_BYTES,
  MAX_REPORT_EVENTS,
  MAX_REPORT_TEXT_LENGTH,
  REST_ROUTES,
  restAgentReportKeptSchema,
  restAgentSessionsSchema,
  restTokenCreatedSchema,
  restTranscriptEventsSchema,
} from "@skillcdn/console/api";
import {
  type Child,
  claudeHookOf,
  claudeReportOf,
  createRunner,
  DEFAULT_RUNNER_CONFIG,
  ownRunnerModules,
  WITHHELD,
} from "@skillcdn/console/runner";
import { asc, eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { newToken } from "./auth/secrets.js";
import { SESSION_TOKEN_PREFIX } from "./auth/sessions.js";
import { drizzleOf } from "./db/client.js";
import { keepReport, REPORTS_KEPT } from "./db/queries/agent-reports.js";
import { agentReports, agentSecretAccesses } from "./db/schema.js";
import { apiOf, bearer, boardOf, errorOf, tail } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";

// What a session of an agent account's product reports of its turns through the console
// (ADR-0383): `console agent record` makes a report where the product works, the account
// sends it, the console keeps it with the account's secrets out of it until the account's
// runner read it, and the runner's driver turns it into the lines of the session's record
// and the turn's end. On a database of its own, with the quotas the console ships with. Every
// id, line and value here is invented.

const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider("gh")],
  admins: ["alice"],
  listed: ["alice", "bob"],
  live: true,
  feed: { heartbeatMs: 300, pollMs: 60_000 },
});
const { get, send, readAs, sendAs, commandOf, tokenOf } = apiOf(h);

let alice: string;
let mira: string;
let miraId: string;
/** The secret of Mira's command, signed in as the account itself. */
let command: string;

const REPORTS = agentPath("me", "reports");
const STREAM = agentPath("me", "signals", "stream");
const TOKEN = "an-invented-value-4f9a2c71";
const SESSION = "cse_01AbCdEfGhJkLmNpQrStUvWx";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function until<T>(what: string, read: () => Promise<T | undefined>, ms = 8000): Promise<T> {
  const deadline = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (value !== undefined) {
      return value;
    }
    if (Date.now() > deadline) {
      throw new Error(`waited in vain for ${what}`);
    }
    await sleep(20);
  }
}

const line = (value: unknown): string => JSON.stringify(value);
/** The product's record of a conversation, shaped as Claude Code writes one: the turn before, its end, and a turn that read a secret. */
const recordOf = (last: string): string[] => [
  line({ type: "user", uuid: `${last}-0`, message: { content: "Earlier." } }),
  line({ type: "system", subtype: "stop_hook_summary" }),
  line({ type: "user", uuid: `${last}-1`, message: { content: "Run it." } }),
  line({
    type: "assistant",
    uuid: `${last}-2`,
    version: "2.1.358",
    message: {
      id: "msg_a",
      model: "claude-opus-5-6",
      content: [
        { type: "thinking", thinking: "I will read the token." },
        {
          type: "tool_use",
          id: "toolu_01A",
          name: "Bash",
          input: { command: "console secret git.token" },
        },
      ],
      usage: {
        input_tokens: 10,
        cache_creation_input_tokens: 100,
        cache_read_input_tokens: 1000,
        output_tokens: 20,
      },
    },
  }),
  line({
    type: "user",
    uuid: `${last}-3`,
    message: {
      content: [{ type: "tool_result", tool_use_id: "toolu_01A", content: `${TOKEN}\n` }],
    },
  }),
  line({
    type: "assistant",
    uuid: last,
    version: "2.1.358",
    message: {
      id: "msg_b",
      model: "claude-opus-5-6",
      content: [{ type: "text", text: `Deployed with ${TOKEN}.` }],
      usage: { input_tokens: 3, cache_read_input_tokens: 1200, output_tokens: 8 },
    },
  }),
];
/** The report `console agent record` makes of that record, for the hook that runs as a turn ends. */
const reportOf = (last: string) => {
  const hook = claudeHookOf(
    line({
      transcript_path: "/home/mira/s.jsonl",
      hook_event_name: "Stop",
      effort: { level: "xhigh" },
    }),
    SESSION,
  );
  const report = hook === undefined ? undefined : claudeReportOf(recordOf(last), hook);
  if (report === undefined) {
    throw new Error("no report was made");
  }
  return report;
};
const post = async (headers: Record<string, string>, body: unknown) =>
  await send(headers, "POST", REPORTS, body);
const rows = async () =>
  await drizzleOf(h.database)
    .select()
    .from(agentReports)
    .where(eq(agentReports.personId, miraId))
    .orderBy(asc(agentReports.createdAt), asc(agentReports.key));
const reads = async () =>
  (
    await drizzleOf(h.database)
      .select({ action: agentSecretAccesses.action })
      .from(agentSecretAccesses)
      .where(eq(agentSecretAccesses.personId, miraId))
  ).filter((row) => row.action === "read").length;

beforeAll(async () => {
  alice = await h.signIn("alice");
  await h.project(alice, { key: "ops", name: "Operations", visibility: "private" });
  await send(alice, "POST", REST_ROUTES.agents, {
    host: "gh",
    login: "carol",
    handle: "mira",
    name: "Mira",
  });
  mira = await h.signIn("carol");
  command = await commandOf(mira);
  await send(bearer(command), "PUT", agentPath("me", "secrets", "git.token"), { value: TOKEN });
  const people = await drizzleOf(h.database).query.people.findMany();
  miraId = people.find((person) => person.handle === "mira")?.id ?? "";
});

describe("what a session of an account's product reports through the console (ADR-0383)", () => {
  it("is the account's own to send, on its own command: nobody else's word, and no token's", async () => {
    const report = reportOf("turn-refused");
    // Nobody: a request that carries no token and comes from no page of the console, and a token that is none.
    expect((await post({}, report)).status).toBe(403);
    expect((await post(bearer("cns_a_no-session-of-anyone"), report)).status).toBe(401);
    const person = await post(bearer(await tokenOf(alice, "an agent")), report);
    expect(person.status).toBe(404);
    expect(await errorOf(person)).toBe("agent.not_found");
    const token = (
      await sendAs(restTokenCreatedSchema, mira, "POST", REST_ROUTES.tokens, { name: "a helper" })
    ).secret;
    const helper = await post(bearer(token), report);
    expect(helper.status).toBe(403);
    expect(await errorOf(helper)).toBe("agent.own_command");
    // A browser elsewhere that carries the account's session sends none.
    expect((await post({ cookie: mira }, report)).status).toBe(403);
    expect(await rows()).toEqual([]);
  });

  it("is parsed and bounded at the edge: what does not read as a report is refused, and nothing of it is kept", async () => {
    const report = reportOf("turn-malformed");
    const event = { kind: "assistant", text: "x" };
    for (const body of [
      "not a report",
      { ...report, key: "a key with spaces" },
      { ...report, key: "" },
      { ...report, session: undefined },
      { ...report, session: "a session with spaces" },
      { ...report, over: "yes" },
      { ...report, tokens: { read: 0 } },
      { ...report, events: [{ kind: "shell", text: "rm -rf /" }] },
      { ...report, events: [{ ...event, text: "x".repeat(MAX_REPORT_TEXT_LENGTH + 1) }] },
      { ...report, events: Array.from({ length: MAX_REPORT_EVENTS + 1 }, () => event) },
      { ...report, events: [{ ...event, tool: "<script>" }] },
      { ...report, model: "a model with spaces" },
    ]) {
      const refused = await post(bearer(command), body);
      expect(refused.status, JSON.stringify(body).slice(0, 80)).toBe(400);
      expect(await errorOf(refused)).toBe("request.invalid");
    }
    const unreadable = await h.request(REPORTS, {
      method: "POST",
      headers: { ...bearer(command), "content-type": "application/json" },
      body: "{not json",
    });
    expect(unreadable.status).toBe(400);
    // Larger than a report may be, within what a request may be; and larger than a request.
    const wide = { ...event, text: "x".repeat(MAX_REPORT_TEXT_LENGTH) };
    const large = { ...report, events: Array.from({ length: 28 }, () => wide) };
    expect(Buffer.byteLength(JSON.stringify(large), "utf8")).toBeGreaterThan(MAX_REPORT_BYTES);
    const tooLarge = await post(bearer(command), large);
    expect(tooLarge.status).toBe(413);
    expect(await errorOf(tooLarge)).toBe("request.too_large");
    const huge = await post(bearer(command), {
      ...report,
      events: Array.from({ length: MAX_REPORT_EVENTS }, () => wide),
    });
    expect(huge.status).toBe(413);
    // A report named by a value of the account's secrets is none.
    const named = await post(bearer(command), { ...report, key: TOKEN });
    expect(named.status).toBe(400);
    expect(await rows()).toEqual([]);
  });

  it("is kept with the account's secrets out of it, once, and sent to the account's runner once", async () => {
    const before = await reads();
    const report = reportOf("turn-kept");
    expect(JSON.stringify(report)).toContain(TOKEN);
    const kept = await sendAs(
      restAgentReportKeptSchema,
      bearer(command),
      "POST",
      REPORTS,
      report,
      201,
    );
    expect(kept).toEqual({ known: false });
    const [row] = await rows();
    expect(row).toMatchObject({ key: "turn-kept", sentAt: null });
    // No value of the account's store rests in the row, and what stood there says so.
    expect(row?.text).not.toContain(TOKEN);
    expect(JSON.parse(row?.text ?? "{}")).toEqual({
      ...report,
      events: [
        { kind: "thinking", text: "I will read the token." },
        { kind: "tool_call", text: "console secret git.token", tool: "Bash", id: "toolu_01A" },
        { kind: "tool_result", text: `${WITHHELD}\n`, id: "toolu_01A" },
        { kind: "assistant", text: `Deployed with ${WITHHELD}.` },
      ],
    });
    // The console opened the values to take them out: nobody read one, and the account's record of its store says nothing.
    expect(await reads()).toBe(before);
    // The same report again, a hook that ran twice say, is known, and nothing changes.
    const again = await sendAs(
      restAgentReportKeptSchema,
      bearer(command),
      "POST",
      REPORTS,
      report,
      200,
    );
    expect(again).toEqual({ known: true });
    expect(await rows()).toHaveLength(1);

    // The account's own runner reads it on its stream, beside the signals and with no number.
    const reading = tail(await get(bearer(command), `${STREAM}?after=1000000`));
    const carried = await reading.until((text) => text.includes("event: report"));
    const block = carried.split("\n\n").find((one) => one.includes("event: report")) ?? "";
    expect(block).not.toMatch(/^id:/m);
    expect(JSON.parse(/^data: (.*)$/m.exec(block)?.[1] ?? "{}")).toEqual(
      JSON.parse(row?.text ?? ""),
    );
    // Its words are kept no longer once the runner was sent it, and its name is: it is sent no second time.
    const sent = await until("the report to be said sent", async () => {
      const [now] = await rows();
      return now?.sentAt === null ? undefined : now;
    });
    expect(sent.text).toBe("");
    await reading.cancel();
    const second = tail(await get(bearer(command), `${STREAM}?after=1000000`));
    // The stream wrote what there was before it waits for more, and says so in a while.
    expect(await second.until((text) => text.includes(": ping"))).not.toContain("event: report");
    await second.cancel();
    expect(
      await sendAs(restAgentReportKeptSchema, bearer(command), "POST", REPORTS, report, 200),
    ).toEqual({ known: true });
  });

  it("is kept once where both the desk's hook and the machine's report a turn, at one moment", async () => {
    // Each hook runs the command for itself, over one record of the conversation: two reports, one name.
    const [desk, machine] = [reportOf("turn-of-two-hooks"), reportOf("turn-of-two-hooks")];
    const both = await Promise.all([desk, machine].map((one) => post(bearer(command), one)));
    expect(both.map(({ status }) => status).sort()).toEqual([200, 201]);
    const kept = (await rows()).filter((row) => row.key === "turn-of-two-hooks");
    expect(kept).toHaveLength(1);
    await drizzleOf(h.database)
      .delete(agentReports)
      .where(eq(agentReports.key, "turn-of-two-hooks"));
  });

  it("holds nothing that signs in to the console: not the credential it was sent with, in any form, and none of another's", async () => {
    // Beside the hook, the session's environment holds what its command signs in with.
    const another = newToken(SESSION_TOKEN_PREFIX);
    const pair = Buffer.from(`mira:${command}`).toString("base64");
    const report = {
      ...reportOf("turn-of-a-sign-in"),
      events: [
        { kind: "tool_call" as const, text: `curl -H 'Authorization: Bearer ${command}'` },
        { kind: "tool_result" as const, text: `CONSOLE_TOKEN=${command}\nOTHER=${another}\n` },
        { kind: "assistant" as const, text: `As a pair it is ${pair}.` },
      ],
    };
    expect((await post(bearer(command), report)).status).toBe(201);
    const row = (await rows()).find((one) => one.key === "turn-of-a-sign-in");
    expect(row?.text).toContain(`CONSOLE_TOKEN=${WITHHELD}`);
    expect(row?.text).toContain(`OTHER=${WITHHELD}`);
    for (const form of [command.slice(6), another.slice(6), pair.slice(8, -8)]) {
      expect(row?.text).not.toContain(form);
    }
    await drizzleOf(h.database)
      .delete(agentReports)
      .where(eq(agentReports.key, "turn-of-a-sign-in"));
  });

  it("is sent on the next stream where the one it was read for broke meanwhile: a stream that is gone took nothing", async () => {
    const key = "turn-broken";
    await keepReport(h.database, {
      account: miraId,
      key,
      text: JSON.stringify(reportOf(key)),
      perHour: 1000,
      now: new Date(),
    });
    // The stream's look at the reports is held by a lock on their table, and the runner goes
    // away in the middle of it, as one that is restarted does.
    await drizzleOf(h.database).transaction(async (tx) => {
      await tx.execute(sql`lock table agent_reports in access exclusive mode`);
      const broken = tail(await get(bearer(command), `${STREAM}?after=1000000`));
      await until("the stream to look at the reports", async () => {
        const waiting = await tx.execute<{ waiting: number }>(sql`
          select count(*)::int as waiting from pg_locks
          where relation = 'agent_reports'::regclass and not granted`);
        return (waiting.rows[0]?.waiting ?? 0) > 0 ? true : undefined;
      });
      await broken.cancel();
    });
    await sleep(300);
    const row = (await rows()).find((one) => one.key === key);
    expect(row).toMatchObject({ sentAt: null });
    expect(row?.text).toContain(key);
    const next = tail(await get(bearer(command), `${STREAM}?after=1000000`));
    expect(await next.until((text) => text.includes("event: report"))).toContain(key);
    await next.cancel();
    await drizzleOf(h.database).delete(agentReports).where(eq(agentReports.key, key));
  });

  it("reaches the session's record through the account's runner: what the agent did, the secrets out, and the turn's end with what it read", async () => {
    const sent: string[] = [];
    /** The product's command, spoken for: it takes every message, as the product says it did. */
    const spawn = (_command: string, args: readonly string[]): Child => {
      let written = "";
      const answer = args.includes("--cloud")
        ? [line({ ok: true, session_id: SESSION })]
        : args.includes("--version")
          ? ["2.1.358 (Claude Code)"]
          : [line({ loggedIn: true, authMethod: "claude.ai" })];
      return {
        write: async (words) => {
          written += words;
        },
        end: () => {
          if (args.includes("--cloud")) {
            sent.push(written);
          }
        },
        lines: (async function* () {
          yield* answer;
        })(),
        errors: () => "",
        kill: () => undefined,
        exited: Promise.resolve({ code: 0, signal: null }),
      };
    };
    const driver = ownRunnerModules({ user: "mira" }).drivers.get("claude-cloud")?.({
      spawn,
      cwd: "/home/mira/desk",
      cloud: { session: SESSION },
      // A turn's end is waited for as long as the test takes.
      timing: { reportMs: [600_000, 600_000] },
    });
    if (driver === undefined) {
      throw new Error("the package ships no claude-cloud driver");
    }
    const client = createClient({
      baseUrl: h.origin,
      token: command,
      fetch: (input, init) => h.request(input.replace(h.origin, ""), init),
    });
    const log: string[] = [];
    const runner = createRunner({
      client,
      driver,
      config: { ...DEFAULT_RUNNER_CONFIG, driver: "claude-cloud" },
      cwd: "/home/mira/desk",
      machine: { name: "a-runner", os: "Linux 6.8", user: "mira" },
      version: "0.9.0",
      now: () => Date.now(),
      random: Math.random,
      time: () => "14:02",
      files: { write: async () => undefined, remove: async () => undefined },
      state: { load: async () => undefined, save: async () => undefined },
      log: (said) => log.push(said),
      timing: { heartbeatMs: 200, batchMs: 30, groupWindowMs: 30, reconnectMs: 50 },
    });
    const done = runner.run();
    try {
      // The console's first message to the account is one call, and the session's record begins.
      const open = await until("the session", async () => {
        const [first] = (
          await readAs(restAgentSessionsSchema, alice, agentPath("mira", "sessions"))
        ).items;
        return first !== undefined && sent.length === 1 ? first : undefined;
      });
      const transcript = async () =>
        (
          await readAs(
            restTranscriptEventsSchema,
            alice,
            agentPath("mira", "sessions", open.id, "events"),
          )
        ).items;
      // Where the product works, a hook runs the command as the turn ends: the account sends the report.
      expect(await client.sendAgentReport(reportOf("turn-reached"))).toEqual({ known: false });
      const events = await until("the turn's end on the record", async () => {
        const all = await transcript();
        return all.some((event) => event.text === "The turn completed.") ? all : undefined;
      });
      expect(events.slice(-5).map((event) => [event.kind, event.text])).toEqual([
        ["thinking", "I will read the token."],
        ["tool_call", "console secret git.token"],
        ["tool_result", `${WITHHELD}\n`],
        ["assistant", `Deployed with ${WITHHELD}.`],
        ["status", "The turn completed."],
      ]);
      // What the turn read, as the session counted it: every request once.
      expect(events.at(-1)?.data).toMatchObject({
        turn: "completed",
        read: 1110 + 1203,
        cached: 2200,
        written: 28,
        context: 1203,
      });
      expect(JSON.stringify(events)).not.toContain(TOKEN);
      expect(JSON.stringify(events)).not.toContain("Earlier.");
      expect(events.map((event) => event.data?.line)).not.toContain("turn_unheard");
    } finally {
      runner.stop();
      await done;
    }
  });

  it("is bounded by the hour at the number the console ships with: a name is kept as long as the hour counts it", async () => {
    // All but one of an hour's, written in one statement half an hour ago, none of them sent on.
    const stand = (await rows()).length;
    const halfAnHourAgo = Date.now() - 30 * 60_000;
    await drizzleOf(h.database)
      .insert(agentReports)
      .values(
        Array.from({ length: MAX_AGENT_REPORTS_PER_HOUR - 1 - stand }, (_, number) => ({
          personId: miraId,
          key: `turn-hour-${String(number).padStart(3, "0")}`,
          text: "{}",
          sentAt: null,
          createdAt: new Date(halfAnHourAgo + number),
        })),
      );
    expect((await post(bearer(command), reportOf("turn-last-of-the-hour"))).status).toBe(201);
    const over = await post(bearer(command), reportOf("turn-one-too-many"));
    expect(over.status).toBe(429);
    expect(await errorOf(over)).toBe("agent.too_many_reports");
    expect(over.headers.get("retry-after")).toBe("60");
    // One the console has is known all the same: a hook that runs again is told so.
    expect((await post(bearer(command), reportOf("turn-kept"))).status).toBe(200);
    expect((await post(bearer(command), reportOf("turn-hour-000"))).status).toBe(200);
    // Of the oldest the name alone is kept: the words of an account whose runner reads none take
    // no more room than the latest do, and what is let go is sent to no runner.
    const all = await rows();
    expect(all).toHaveLength(MAX_AGENT_REPORTS_PER_HOUR);
    for (const row of all.slice(0, -REPORTS_KEPT)) {
      expect(row, row.key).toMatchObject({ text: "", sentAt: expect.any(Date) });
    }
    expect(all.slice(-REPORTS_KEPT).filter((row) => row.text === "{}").length).toBeGreaterThan(0);
  });

  it("goes with its name once the hour is over and it is none of the latest", async () => {
    const later = Date.now() + 2 * 60 * 60_000;
    const keyOf = (number: number) => `turn-later-${String(number).padStart(3, "0")}`;
    await drizzleOf(h.database)
      .insert(agentReports)
      .values(
        Array.from({ length: REPORTS_KEPT - 1 }, (_, number) => ({
          personId: miraId,
          key: keyOf(number),
          text: "{}",
          sentAt: null,
          createdAt: new Date(later + number),
        })),
      );
    expect(
      await keepReport(h.database, {
        account: miraId,
        key: keyOf(REPORTS_KEPT - 1),
        text: "{}",
        perHour: MAX_AGENT_REPORTS_PER_HOUR,
        now: new Date(later + REPORTS_KEPT),
      }),
    ).toBe("kept");
    expect((await rows()).map((row) => row.key)).toEqual(
      Array.from({ length: REPORTS_KEPT }, (_, number) => keyOf(number)),
    );
  });

  it("opens none of the account's secrets for a report it does not keep, one it knows or one too many", async () => {
    await drizzleOf(h.database).delete(agentReports).where(eq(agentReports.personId, miraId));
    expect((await post(bearer(command), reportOf("turn-known"))).status).toBe(201);
    const askedWithin = async (key: string): Promise<number | "waits for the secrets"> =>
      await Promise.race([
        post(bearer(command), reportOf(key)).then((response) => response.status),
        sleep(5000).then(() => "waits for the secrets" as const),
      ]);
    // The account's store is held shut: whatever opens it waits.
    await drizzleOf(h.database).transaction(async (tx) => {
      await tx.execute(sql`lock table agent_secrets in access exclusive mode`);
      expect(await askedWithin("turn-known")).toBe(200);
      const now = Date.now();
      await drizzleOf(h.database)
        .insert(agentReports)
        .values(
          Array.from({ length: MAX_AGENT_REPORTS_PER_HOUR - 1 }, (_, number) => ({
            personId: miraId,
            key: `turn-full-${number}`,
            text: "",
            sentAt: new Date(now),
            createdAt: new Date(now),
          })),
        );
      expect(await askedWithin("turn-past-the-hour")).toBe(429);
      expect(await askedWithin("turn-known")).toBe(200);
    });
  });

  it("is the account's own: its name is known to it alone, and another account's stream carries none of it", async () => {
    await drizzleOf(h.database).delete(agentReports).where(eq(agentReports.personId, miraId));
    const made = await send(alice, "POST", REST_ROUTES.agents, {
      host: "gh",
      login: "acme-otis",
      handle: "flint",
      name: "Flint",
    });
    expect(made.status).toBe(201);
    const flint = await commandOf(await h.signIn("acme-otis"));
    const report = reportOf("turn-of-one-name");
    expect((await post(bearer(command), report)).status).toBe(201);
    // The same name of another account's is that account's report, and not one it sent before.
    const other = { ...report, events: [{ kind: "assistant" as const, text: "By Flint." }] };
    expect((await post(bearer(flint), other)).status).toBe(201);
    const own = tail(await get(bearer(flint), `${STREAM}?after=1000000`));
    // The stream waits for more once it wrote all there was for it, and says so in a while.
    const whole = await own.until((text) => text.includes(": ping"));
    await own.cancel();
    expect(whole).toContain("By Flint.");
    expect(whole).not.toContain("Deployed with");
    expect(whole.split("event: report")).toHaveLength(2);
    // What Flint's runner was sent is said of Flint's report alone.
    const [row] = await rows();
    expect(row).toMatchObject({ key: "turn-of-one-name", sentAt: null });
    expect(row?.text).toContain("Deployed with");
  });
});
