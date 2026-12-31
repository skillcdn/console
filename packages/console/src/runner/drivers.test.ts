import { afterEach, describe, expect, it, vi } from "vitest";
import { createAcpDriver } from "./acp.js";
import { createClaudeDriver } from "./claude.js";
import { createClaudeCloudDriver } from "./claude-cloud.js";
import { createCodexDriver } from "./codex.js";
import { createCodexCloudDriver } from "./codex-cloud.js";
import type { DriverHost } from "./registry.js";
import { eventOf, type FakeChild, fakeChild, type Hears } from "./testing/child.js";
import type { DriverEvent, StartOptions } from "./types.js";

// What is so of every driver, whatever product it runs: a command that is not there, a process
// that falls over, one that does not end by itself or does not answer. What a product says in its
// own words is in the tests of its own driver.

type Json = Record<string, unknown>;

const ID = "0199c4d8-0000-7000-8000-0000000000c1";
const TURN = { id: "0199c4d8-0000-7000-8000-0000000000d1", items: [], status: "inProgress" };
/** An answer to a request, by its method; none to one the list does not name, which is then under way. */
const answersOf =
  (results: Json) =>
  (line: Json): Json[] => {
    const result = results[String(line.method)];
    return result === undefined ? [] : [{ jsonrpc: "2.0", id: line.id, result }];
  };

/** Each driver with a product that opens a conversation, takes a message into a turn and never ends it. */
const DRIVERS = [
  {
    name: "claude",
    create: createClaudeDriver,
    /** How a command that is not there is named. */
    command: "its command claude",
    /** What it is asked to open a conversation, where it opens one by being asked. */
    opens: undefined,
    /** What it prints unasked, and what it answers to a line of its input. */
    prints: [{ type: "system", subtype: "init", session_id: ID, model: "claude-sonnet-5-5" }],
    answers: () => [],
  },
  {
    name: "codex",
    create: createCodexDriver,
    command: "its command codex",
    opens: "a conversation",
    prints: [],
    answers: answersOf({
      initialize: { userAgent: "skillcdn-console-runner/0.172.0 (Linux 6.8; x86_64) unknown" },
      "thread/start": { thread: { id: ID }, model: "gpt-6-sol" },
      "turn/start": { turn: TURN },
    }),
  },
  {
    name: "acp",
    create: (host: DriverHost) => createAcpDriver({ ...host, command: "lathe" }),
    command: "its command",
    opens: "a session",
    prints: [],
    answers: answersOf({
      initialize: { protocolVersion: 1, agentCapabilities: {}, authMethods: [] },
      "session/new": { sessionId: "sess-1" },
    }),
  },
] as const;

const OPTIONS: StartOptions = {
  cwd: "/home/mira/desk",
  env: {},
  model: null,
  effort: null,
  resume: undefined,
};
const message = (text: string) => ({ text, images: [], priority: "next" as const });

afterEach(() => {
  vi.useRealTimers();
});

describe.each(DRIVERS)(
  "the $name driver, as every driver",
  ({ create, command, prints, answers }) => {
    /** A session with a message in its turn, and all it says kept as it is said. */
    async function atWork(over: Partial<StartOptions> = {}, hears: Hears = {}) {
      const product: FakeChild = fakeChild({
        ...hears,
        written: (line) => product.says(...answers(JSON.parse(line) as Json)),
      });
      product.says(...prints);
      const session = create({ spawn: () => product.child, cwd: OPTIONS.cwd }).start({
        ...OPTIONS,
        ...over,
      });
      const events: DriverEvent[] = [];
      const read = (async () => {
        for await (const event of session.events) {
          events.push(event);
        }
      })();
      await vi.waitFor(
        () => expect(events).toContainEqual(expect.objectContaining({ type: "conversation" })),
        { timeout: 15_000 },
      );
      await session.send(message("Go."));
      await vi.waitFor(() => expect(product.sent.join("\n")).toContain("Go."), { timeout: 15_000 });
      return { product, session, events, read };
    }

    it("says a command that is not there to start, with where it is looked for: nothing was taken", async () => {
      const named = command.split("its command ")[1];
      const product = fakeChild();
      const session = create({ spawn: () => product.child, cwd: OPTIONS.cwd }).start(OPTIONS);
      product.exits(null, null, "spawn ENOENT");
      const events: DriverEvent[] = [];
      for await (const event of session.events) {
        events.push(event);
      }
      expect(events).toEqual([
        eventOf(
          "error",
          `The product could not be started: ${command} was not found where the runner looks for programs. Install it, or put its folder on the PATH the runner is started with.`,
          {
            line: "not_started",
            missing: true,
            ...(named === undefined ? {} : { command: named }),
          },
        ),
        { type: "cannot_go_on", state: "failed", reason: "start" },
        { type: "ended", how: "crashed" },
      ]);
    });

    // The end is kept with what the runner hands to keep it with, which takes the secrets out
    // first; where the process kept the end alone, which begins with the mark of a cut and may
    // begin inside a secret, the runner is told so.
    it.each([
      ["whole", "e".repeat(5000), { length: 5000, most: 4000, more: false }],
      ["the end of it", `\u2026${"e".repeat(16_000)}`, { length: 16_000, most: 4000, more: true }],
    ])(
      "says how a process that fell over in a turn ended, with the end of what it wrote on its standard error, %s",
      async (_what, wrote, kept) => {
        const asked: object[] = [];
        const { product, session, events, read } = await atWork({
          cutEnd: (text, most, more) => {
            asked.push({ length: text.length, most, more });
            return `[the end, ${most} at most]`;
          },
        });
        product.writes(`${wrote}\n`);
        product.exits(null, "SIGSEGV");
        await read;
        expect(events.slice(-3)).toEqual([
          eventOf("error", "The product's process ended on SIGSEGV.\n[the end, 4000 at most]", {
            line: "process_ended",
            exit: "SIGSEGV",
          }),
          {
            type: "cannot_go_on",
            state: "failed",
            reason: "crashed",
            exit: { code: null, signal: "SIGSEGV" },
          },
          { type: "ended", how: "crashed" },
        ]);
        expect(asked).toEqual([kept]);
        // A process that is gone takes nothing: the runner keeps what it would have handed over.
        await expect(session.send(message("More."))).rejects.toThrow("takes no more input");
        expect(product.sent.join("\n")).not.toContain("More.");
      },
    );

    it.each([
      ["by nothing more", 0, []],
      ["by asking it, five seconds after", 5000, ["SIGTERM"]],
      ["by force, two seconds after that", 7000, ["SIGTERM", "SIGKILL"]],
    ])(
      "stops a session by closing the product's input, and ends the process %s",
      async (_how, ms, signals) => {
        const { product, session, events, read } = await atWork(
          {},
          {
            closed: () => ms === 0 && product.exits(0),
            signalled: (signal) => signal === signals.at(-1) && product.exits(null, signal),
          },
        );
        vi.useFakeTimers();
        const stopping = session.stop();
        await vi.advanceTimersByTimeAsync(Math.max(0, ms - 1));
        expect(product.ended()).toBe(true);
        expect(product.killed).toEqual(signals.slice(0, -1));
        await vi.advanceTimersByTimeAsync(1);
        expect(product.killed).toEqual(signals);
        await stopping;
        await read;
        // Asked for, however it came: nothing of it is said as a failure.
        expect(events.at(-1)).toEqual({ type: "ended", how: "exited" });
        expect(events).not.toContainEqual(expect.objectContaining({ type: "cannot_go_on" }));
        await expect(session.send(message("More."))).rejects.toThrow("takes no more input");
      },
    );

    it("says no version of a product that is not there, however the system says so", async () => {
      const thrown = create({
        spawn: () => {
          throw new Error("spawn ENOENT");
        },
        cwd: OPTIONS.cwd,
      });
      expect((await thrown.probe()).version).toBeUndefined();
      const absent = create({
        spawn: () => {
          const product = fakeChild();
          product.exits(null, null, "spawn ENOENT");
          return product.child;
        },
        cwd: OPTIONS.cwd,
      });
      expect((await absent.probe()).version).toBeUndefined();
    });

    // The runner asks between two turns, in its one queue: a product that hangs would stall its
    // heartbeat and every signal.
    it("asks the product what it is within half a minute, and ends one that does not answer", async () => {
      const products: FakeChild[] = [];
      const driver = create({
        spawn: () => {
          const product = fakeChild({
            signalled: (signal) => signal === "SIGKILL" && product.exits(null, signal),
          });
          products.push(product);
          return product.child;
        },
        cwd: OPTIONS.cwd,
      });
      vi.useFakeTimers();
      let probe: { readonly version?: string | undefined } | undefined;
      void driver.probe().then((one) => {
        probe = one;
      });
      await vi.advanceTimersByTimeAsync(29_999);
      expect(products.map((product) => product.killed)).toEqual([[]]);
      // Once for each thing a driver asks its product, and no longer than it is given to end.
      await vi.advanceTimersByTimeAsync(37_001);
      expect(probe).toMatchObject({ version: undefined });
      expect(products.map((product) => product.killed.at(-1))).toEqual(
        products.map(() => "SIGKILL"),
      );
    });
  },
);

describe.each(DRIVERS.filter((driver) => driver.opens !== undefined))(
  "the $name driver, whose product opens $opens by being asked",
  ({ create }) => {
    it("gives up one that does not within two minutes: nothing was taken", async () => {
      vi.useFakeTimers();
      const product: FakeChild = fakeChild({ closed: () => product.exits(0) });
      const session = create({ spawn: () => product.child, cwd: OPTIONS.cwd }).start(OPTIONS);
      const events: DriverEvent[] = [];
      const read = (async () => {
        for await (const event of session.events) {
          events.push(event);
        }
      })();
      await session.send(message("Go."));
      await vi.advanceTimersByTimeAsync(119_999);
      expect(events).toEqual([]);
      await vi.advanceTimersByTimeAsync(1);
      await read;
      expect(events).toEqual([
        eventOf("error", "The product did not open a session: it did not answer in time.", {
          line: "no_session",
          why: "time",
        }),
        { type: "cannot_go_on", state: "failed", reason: "start" },
        { type: "ended", how: "exited" },
      ]);
      expect(product.sent.join("\n")).not.toContain("Go.");
    });
  },
);

// A driver whose product works on a machine the runner cannot reach starts no process with a
// session: a process is one call, started with a message and over with its turn. What is so of
// every driver is so of a call.
describe("the codex-cloud driver, as every driver", () => {
  /** A session whose message is in its turn, the call that carried it still reading. */
  async function atWork(over: Partial<StartOptions> = {}, hears: Hears = {}) {
    const product: FakeChild = fakeChild({
      ...hears,
      closed: () =>
        product.says({ type: "thread.started", thread_id: ID }, { type: "turn.started" }),
    });
    const session = createCodexCloudDriver({
      spawn: () => product.child,
      cwd: OPTIONS.cwd,
      cloud: { environment: "env-desk-1" },
    }).start({
      ...OPTIONS,
      ...over,
    });
    const events: DriverEvent[] = [];
    const read = (async () => {
      for await (const event of session.events) {
        events.push(event);
      }
    })();
    await session.send(message("Go."));
    await vi.waitFor(() => expect(events).toContainEqual({ type: "taken", begins: true }), {
      timeout: 15_000,
    });
    return { product, session, events, read };
  }

  it("says a command that is not there to start, with where it is looked for: nothing was taken", async () => {
    const product = fakeChild();
    product.exits(null, null, "spawn ENOENT");
    const session = createCodexCloudDriver({
      spawn: () => product.child,
      cwd: OPTIONS.cwd,
      cloud: { environment: "env-desk-1" },
    }).start(OPTIONS);
    const events: DriverEvent[] = [];
    const read = (async () => {
      for await (const event of session.events) {
        events.push(event);
      }
    })();
    await session.send(message("Go."));
    await read;
    expect(events.slice(1)).toEqual([
      eventOf(
        "error",
        "The product could not be started: its command codex was not found where the runner looks for programs. Install it, or put its folder on the PATH the runner is started with.",
        { line: "not_started", missing: true, command: "codex" },
      ),
      { type: "cannot_go_on", state: "failed", reason: "start" },
      { type: "ended", how: "crashed" },
    ]);
  });

  it.each([
    ["whole", "e".repeat(5000), { length: 5000, most: 4000, more: false }],
    ["the end of it", `\u2026${"e".repeat(16_000)}`, { length: 16_000, most: 4000, more: true }],
  ])(
    "says how a call that fell over in a turn ended, with the end of what it wrote on its standard error, %s",
    async (_what, wrote, kept) => {
      const asked: object[] = [];
      const { product, session, events, read } = await atWork({
        cutEnd: (text, most, more) => {
          asked.push({ length: text.length, most, more });
          return `[the end, ${most} at most]`;
        },
      });
      product.writes(`${wrote}\n`);
      product.exits(null, "SIGSEGV");
      await read;
      expect(events.slice(-4)).toEqual([
        eventOf("error", "The product's process ended on SIGSEGV.\n[the end, 4000 at most]", {
          line: "process_ended",
          exit: "SIGSEGV",
        }),
        // The turn is the provider's to go on with: said, since nothing here reads it any more.
        eventOf(
          "status",
          "The turn goes on where the product works: what the agent does in the rest of it is not on this record.",
          { line: "turn_goes_on", seen: false },
        ),
        {
          type: "cannot_go_on",
          state: "failed",
          reason: "crashed",
          exit: { code: null, signal: "SIGSEGV" },
        },
        { type: "ended", how: "crashed" },
      ]);
      expect(asked).toEqual([kept]);
      await expect(session.send(message("More."))).rejects.toThrow("takes no more input");
    },
  );

  it.each([
    ["by asking it", 0, ["SIGTERM"]],
    ["by force, two seconds after", 2000, ["SIGTERM", "SIGKILL"]],
  ])("stops a session in a turn by ending the call, %s", async (_how, ms, signals) => {
    const { product, session, events, read } = await atWork(
      {},
      { signalled: (signal) => signal === signals.at(-1) && product.exits(null, signal) },
    );
    vi.useFakeTimers();
    const stopping = session.stop();
    await vi.advanceTimersByTimeAsync(Math.max(0, ms - 1));
    // Its input was closed with the message: it is asked at once.
    expect(product.killed).toEqual(["SIGTERM"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(product.killed).toEqual(signals);
    await stopping;
    await read;
    expect(events.at(-1)).toEqual({ type: "ended", how: "exited" });
    expect(events).not.toContainEqual(expect.objectContaining({ type: "cannot_go_on" }));
    await expect(session.send(message("More."))).rejects.toThrow("takes no more input");
  });

  it("says no version of a product that is not there, however the system says so", async () => {
    const thrown = createCodexCloudDriver({
      spawn: () => {
        throw new Error("spawn ENOENT");
      },
      cwd: OPTIONS.cwd,
    });
    expect((await thrown.probe()).version).toBeUndefined();
    const absent = createCodexCloudDriver({
      spawn: () => {
        const product = fakeChild();
        product.exits(null, null, "spawn ENOENT");
        return product.child;
      },
      cwd: OPTIONS.cwd,
    });
    expect((await absent.probe()).version).toBeUndefined();
  });
});

// The same of the other driver of a product that works elsewhere: a call hands a message over and
// ends with its answer, and no call reads a turn.
describe("the claude-cloud driver, as every driver", () => {
  const SESSION = "cse_01ABCDEFGHJKLMNPQRSTUVW1";
  const driverOf = (product: FakeChild) =>
    createClaudeCloudDriver({
      spawn: () => product.child,
      cwd: OPTIONS.cwd,
      cloud: { session: SESSION },
    });
  const heard = (session: ReturnType<ReturnType<typeof driverOf>["start"]>) => {
    const events: DriverEvent[] = [];
    const read = (async () => {
      for await (const event of session.events) {
        events.push(event);
      }
    })();
    return { events, read };
  };

  it("says a command that is not there to start, with where it is looked for: nothing was taken", async () => {
    const product = fakeChild();
    product.exits(null, null, "spawn ENOENT");
    const session = driverOf(product).start({ ...OPTIONS, resume: SESSION });
    const { events, read } = heard(session);
    await session.send(message("Go."));
    await read;
    expect(events.slice(-3)).toEqual([
      eventOf(
        "error",
        "The product could not be started: its command claude was not found where the runner looks for programs. Install it, or put its folder on the PATH the runner is started with.",
        { line: "not_started", missing: true, command: "claude" },
      ),
      { type: "cannot_go_on", state: "failed", reason: "start" },
      { type: "ended", how: "crashed" },
    ]);
  });

  it.each([
    ["whole", "e".repeat(5000), { length: 5000, most: 4000, more: false }],
    ["the end of it", `\u2026${"e".repeat(16_000)}`, { length: 16_000, most: 4000, more: true }],
  ])(
    "says of a call that fell over before it answered that nothing tells, with the end of what it wrote on its standard error, %s",
    async (_what, wrote, kept) => {
      const asked: object[] = [];
      const product = fakeChild();
      const session = driverOf(product).start({
        ...OPTIONS,
        resume: SESSION,
        cutEnd: (text, most, more) => {
          asked.push({ length: text.length, most, more });
          return `[the end, ${most} at most]`;
        },
      });
      const { events } = heard(session);
      await session.send(message("Go."));
      product.writes(`${wrote}\n`);
      product.exits(null, "SIGSEGV");
      await vi.waitFor(
        () =>
          expect(events.at(-1)).toEqual({
            type: "outcome_unknown",
            what: "[the end, 4000 at most]",
          }),
        { timeout: 15_000 },
      );
      expect(asked).toEqual([kept]);
      // The session is open still: a call is no session, and the next message is a call as any.
      await expect(session.send(message("More."))).resolves.toBeUndefined();
      await session.stop();
    },
  );

  it.each([
    ["by asking it", 0, ["SIGTERM"]],
    ["by force, two seconds after", 2000, ["SIGTERM", "SIGKILL"]],
  ])("stops a session in a call by ending the call, %s", async (_how, ms, signals) => {
    const product: FakeChild = fakeChild({
      signalled: (signal) => signal === signals.at(-1) && product.exits(null, signal),
    });
    const session = driverOf(product).start({ ...OPTIONS, resume: SESSION });
    const { events, read } = heard(session);
    await session.send(message("Go."));
    await vi.waitFor(() => expect(product.ended()).toBe(true), { timeout: 15_000 });
    vi.useFakeTimers();
    const stopping = session.stop();
    await vi.advanceTimersByTimeAsync(Math.max(0, ms - 1));
    expect(product.killed).toEqual(["SIGTERM"]);
    await vi.advanceTimersByTimeAsync(1);
    expect(product.killed).toEqual(signals);
    await stopping;
    await read;
    expect(events.at(-1)).toEqual({ type: "ended", how: "exited" });
    expect(events).not.toContainEqual(expect.objectContaining({ type: "cannot_go_on" }));
    await expect(session.send(message("More."))).rejects.toThrow("takes no more input");
  });

  it("says no version of a product that is not there, however the system says so", async () => {
    const thrown = createClaudeCloudDriver({
      spawn: () => {
        throw new Error("spawn ENOENT");
      },
      cwd: OPTIONS.cwd,
    });
    expect((await thrown.probe()).version).toBeUndefined();
    const absent = createClaudeCloudDriver({
      spawn: () => {
        const product = fakeChild();
        product.exits(null, null, "spawn ENOENT");
        return product.child;
      },
      cwd: OPTIONS.cwd,
    });
    expect((await absent.probe()).version).toBeUndefined();
  });
});
