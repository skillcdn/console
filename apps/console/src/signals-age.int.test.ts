import {
  agentPath,
  REST_ROUTES,
  restAgentSchema,
  restRunnerHeartbeatSchema,
  restSignalSchema,
  restSignalsSchema,
} from "@skillcdn/console/api";
import { beforeAll, describe, expect, it } from "vitest";
import { createPgBlobStore } from "./adapters/pg-blob-store.js";
import { apiOf, bearer, boardOf, formOf } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { tinyPng } from "./testing/picture-bytes.js";

// How old a signal of an agent account's record is, and which supervisor reads it then
// (ADR-0245): the transcript's window (ADR-0230), a week for a manager who administers nothing,
// thirty days for an administrator, the record and a signal's files alike; and a signal its
// runner has not delivered yet whatever its age. The account itself reads the whole of what it
// was sent, in its record, its files and its runner's stream, which reads again what a usage
// limit kept the product from answering.
// The console's clock is the test's and moves: signals are sent forty, ten, nine and two days
// back, and the runner says the first two were delivered. On a database of its own.

const DAY = 86_400_000;
const TODAY = Date.parse("2031-06-15T12:00:00.000Z");
const begunAt = Date.now();
let offset = 0;
const clock = { now: () => new Date(TODAY + offset * DAY + (Date.now() - begunAt)) };

const h = boardOf(process.env.TEST_DATABASE_URL, (testDatabase) => ({
  providers: [createFixtureProvider("gh")],
  admins: ["alice"],
  listed: ["alice", "bob"],
  live: true,
  feed: { heartbeatMs: 200, pollMs: 60_000 },
  clock,
  sessionTtlMs: 400 * DAY,
  blobs: createPgBlobStore(testDatabase.database),
}));
const { get, readAs, sendAs, idOf, commandOf } = apiOf(h);
const on = (days: number) => {
  offset = days;
};

/** Alice administers; Bob is Mira's manager and administers nothing. */
let alice: string;
let bob: string;
/** Mira's command, signed in as the account: its runner's one credential. */
let command: string;
/** The numbers of the signals sent forty, ten, nine and two days back, and a file of each. */
const sent: { number: number; file: string }[] = [];

const PNG = tinyPng();

/** A tell with a picture, sent by Bob from the console's pages. */
async function tell(text: string): Promise<{ number: number; file: string }> {
  const signal = await sendAs(
    restSignalSchema,
    bob,
    "POST",
    agentPath("mira", "signals"),
    formOf({ signal: { kind: "tell", text } }, [
      { name: "screen.png", type: "image/png", bytes: PNG },
    ]),
    201,
  );
  return { number: signal.number, file: signal.attachments[0]?.id ?? "" };
}

const numbersOf = async (headers: Record<string, string>, path: string) => {
  return (await readAs(restSignalsSchema, headers, path)).items.map((signal) => signal.number);
};
const fileStatus = async (headers: Record<string, string>, handle: string, n: number) => {
  const one = sent[n];
  if (one === undefined) {
    throw new Error("no such signal");
  }
  return (await get(headers, agentPath(handle, "signals", String(one.number), "files", one.file)))
    .status;
};

/** The signals the runner's stream carries from the start, until it has nothing more to say. */
async function streamed(): Promise<number[]> {
  const response = await get(
    { ...bearer(command), accept: "text/event-stream" },
    `${agentPath("me", "signals", "stream")}?after=0`,
  );
  expect(response.status).toBe(200);
  const reader = response.body?.getReader();
  if (reader === undefined) {
    throw new Error("no body to read");
  }
  const decoder = new TextDecoder();
  let text = "";
  const deadline = Date.now() + 5000;
  while (!text.includes(": ping") && Date.now() < deadline) {
    const { value, done } = await reader.read();
    if (done) {
      break;
    }
    text += decoder.decode(value, { stream: true });
  }
  await reader.cancel();
  return [...text.matchAll(/^id: (\d+)$/gm)].map((match) => Number(match[1]));
}

beforeAll(async () => {
  on(-60);
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  const bobId = await idOf(bob);
  expect(
    (
      await sendAs(restAgentSchema, alice, "POST", REST_ROUTES.agents, {
        host: "gh",
        login: "acme-mira",
        handle: "mira",
        name: "Mira",
        managerId: bobId,
      })
    ).person.login,
  ).toBe("acme-mira");
  command = await commandOf(await h.signIn("acme-mira"));
  for (const [days, text] of [
    [-40, "A month back."],
    [-10, "Ten days back."],
    [-9, "Nine days back, never delivered."],
    [-2, "Two days back."],
  ] as const) {
    on(days);
    sent.push(await tell(text));
  }
  on(0);
  // The runner says the first two were delivered: the other two wait still.
  expect(
    (
      await sendAs(restRunnerHeartbeatSchema, bearer(command), "PUT", agentPath("me", "runner"), {
        state: "running",
        reason: "started",
        delivered: sent[1]?.number,
        session: null,
        machine: { name: "mac-mini", os: "macOS 15.1", user: "mira" },
        runner: "0.6.0",
        product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: true },
        offers: { models: ["opus"], efforts: ["high"], steer: true, images: true, resume: true },
        running: { model: null, effort: null },
        sources: [],
        usage: [],
        reasonAt: new Date().toISOString(),
        signIn: null,
      })
    ).delivered,
  ).toBe(sent[1]?.number);
});

describe("the record of signals within the transcript's window (ADR-0245)", () => {
  it("reads the manager a week back, and what waits undelivered whatever its age", async () => {
    const [, , nine, two] = sent.map((one) => one.number);
    expect(await numbersOf({ cookie: bob }, agentPath("mira", "signals"))).toEqual([two, nine]);
    expect(await fileStatus({ cookie: bob }, "mira", 0)).toBe(404);
    expect(await fileStatus({ cookie: bob }, "mira", 1)).toBe(404);
    expect(await fileStatus({ cookie: bob }, "mira", 2)).toBe(200);
    expect(await fileStatus({ cookie: bob }, "mira", 3)).toBe(200);
  });

  it("reads an administrator thirty days back, and nothing older that was delivered", async () => {
    const [, ten, nine, two] = sent.map((one) => one.number);
    expect(await numbersOf({ cookie: alice }, agentPath("mira", "signals"))).toEqual([
      two,
      nine,
      ten,
    ]);
    expect(await fileStatus({ cookie: alice }, "mira", 0)).toBe(404);
    expect(await fileStatus({ cookie: alice }, "mira", 1)).toBe(200);
  });

  it("reads the account the whole of what it was sent, in the record, the files and the stream", async () => {
    const [month, ten, nine, two] = sent.map((one) => one.number);
    // The console's first message to the account comes before them all (ADR-0181).
    const onboarding = (month ?? 0) - 1;
    expect(await numbersOf(bearer(command), agentPath("me", "signals"))).toEqual([
      two,
      nine,
      ten,
      month,
      onboarding,
    ]);
    expect(await fileStatus(bearer(command), "me", 0)).toBe(200);
    expect(await streamed()).toEqual([onboarding, month, ten, nine, two]);
  });

  it("pages within the window: nothing past it is said to be there", async () => {
    const [, , nine, two] = sent.map((one) => one.number);
    const first = await readAs(restSignalsSchema, bob, `${agentPath("mira", "signals")}?limit=1`);
    expect(first.items.map((signal) => signal.number)).toEqual([two]);
    expect(first.more).toBe(true);
    const rest = await readAs(
      restSignalsSchema,
      bob,
      `${agentPath("mira", "signals")}?before=${two}&limit=1`,
    );
    expect(rest.items.map((signal) => signal.number)).toEqual([nine]);
    expect(rest.more).toBe(false);
  });
});
