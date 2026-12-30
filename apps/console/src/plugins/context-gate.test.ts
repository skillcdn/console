import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CONTEXT_CALLS_AT_ONCE,
  CONTEXT_CALLS_WAITING_AT_MOST,
  ContextGate,
  contextCallsAtOnceFor,
  GateRefusal,
  type Release,
} from "./context-gate.js";

afterEach(() => {
  vi.useRealTimers();
});

const FAR = Date.now() + 60_000;

/** Lets every turn that can be given be given. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

const refusalOf = (promise: Promise<Release>): Promise<string> =>
  promise.then(
    () => "granted",
    (error: unknown) => (error instanceof GateRefusal ? error.wire.code : "thrown"),
  );

describe("the turns of the calls on ctx (ADR-0239)", () => {
  it("halves the pool for the plugins of a process, one at least", () => {
    expect(contextCallsAtOnceFor(10)).toBe(5);
    expect(contextCallsAtOnceFor(7)).toBe(3);
    expect(contextCallsAtOnceFor(1)).toBe(1);
    expect(CONTEXT_CALLS_AT_ONCE).toBe(4);
    expect(CONTEXT_CALLS_WAITING_AT_MOST).toBe(1_000);
  });

  it("runs four calls of a plugin at once and gives the rest their turns in order", async () => {
    const gate = new ContextGate({ atOnce: 100 });
    const order: number[] = [];
    const releases: Release[] = [];
    const calls = Array.from({ length: 7 }, (_, index) =>
      gate.enter("leave", "records", FAR).then((release) => {
        order.push(index);
        releases.push(release);
      }),
    );
    await settle();
    expect(order).toEqual([0, 1, 2, 3]);
    releases[1]?.();
    releases[1]?.(); // given back twice, counted once
    await settle();
    expect(order).toEqual([0, 1, 2, 3, 4]);
    for (const release of [...releases]) {
      release();
    }
    await settle();
    for (const release of [...releases]) {
      release();
    }
    await Promise.all(calls);
    expect(order).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it("refuses a plugin's call past the calls it may keep waiting, and only that plugin's", async () => {
    const gate = new ContextGate({ atOnce: 100, waitingAtMost: 2 });
    const held = Array.from({ length: 4 }, () => gate.enter("leave", "records", FAR));
    const waiting = [gate.enter("leave", "records", FAR), gate.enter("leave", "records", FAR)];
    expect(await refusalOf(gate.enter("leave", "records", FAR))).toBe("plugin.too_many");
    expect(await refusalOf(gate.enter("ledger", "records", FAR))).toBe("granted");
    (await held[0])?.();
    expect(await refusalOf(waiting[0] as Promise<Release>)).toBe("granted");
  });

  it("refuses a plugin's call past what the waiting calls may carry together, and takes it back as they go", async () => {
    const gate = new ContextGate({ atOnce: 100, bytesWaitingAtMost: 100 });
    const held = Array.from({ length: 4 }, () => gate.enter("leave", "records", FAR, 1_000));
    // Running calls carry what they like; the waiting ones are held to the bound together.
    const first = gate.enter("leave", "records", FAR, 60);
    expect(await refusalOf(gate.enter("leave", "records", FAR, 60))).toBe("plugin.too_many");
    expect(await refusalOf(gate.enter("ledger", "records", FAR, 60))).toBe("granted");
    (await held[0])?.();
    expect(await refusalOf(first)).toBe("granted");
    // Its turn given, what it carried waits no more.
    const second = gate.enter("leave", "records", FAR, 90);
    (await held[1])?.();
    expect(await refusalOf(second)).toBe("granted");
  });

  it("refuses a call whose own call's time ran out while it waited, and gives its turn to none", async () => {
    vi.useFakeTimers({ now: 0 });
    const gate = new ContextGate({ atOnce: 100, now: () => Date.now() });
    const held = await Promise.all(
      Array.from({ length: 4 }, () => gate.enter("leave", "records", 60_000)),
    );
    const late = refusalOf(gate.enter("leave", "records", 1_000));
    const next = refusalOf(gate.enter("leave", "records", 60_000));
    await vi.advanceTimersByTimeAsync(1_001);
    expect(await late).toBe("plugin.timeout");
    held[0]?.();
    expect(await next).toBe("granted");
  });

  it("holds the plugins of a process together to their share of the pool, a request elsewhere apart", async () => {
    const gate = new ContextGate({ atOnce: 5 });
    let running = 0;
    const enter = (plugin: string, member = "records") =>
      gate.enter(plugin, member, FAR).then((release) => {
        running += 1;
        return release;
      });
    const first = Array.from({ length: 4 }, () => enter("leave"));
    const second = Array.from({ length: 4 }, () => enter("ledger"));
    await settle();
    expect(running).toBe(5);
    // A fetch takes its plugin's turn alone: the leave plugin has none left, the chat one does.
    const fetched = enter("chat", "fetch");
    await settle();
    expect(running).toBe(6);
    (await fetched)();
    (await first[0])?.();
    await settle();
    expect(running).toBe(7);
    void second;
  });

  it("keeps a plugin's own turn until what it is given back after has passed, and the process's not", async () => {
    const gate = new ContextGate({ atOnce: 5 });
    const held = await Promise.all(
      Array.from({ length: 4 }, () => gate.enter("leave", "records", FAR)),
    );
    const other = await gate.enter("ledger", "records", FAR);
    let next = 0;
    const count = (release: Release): Release => {
      next += 1;
      return release;
    };
    const { promise: after, resolve: pass } = Promise.withResolvers<void>();
    void gate.enter("leave", "records", FAR).then(count);
    const beside = gate.enter("ledger", "records", FAR);
    held[0]?.(after);
    // Another plugin has the process's turn at once.
    await beside;
    other();
    await settle();
    expect(next).toBe(0);
    pass();
    await settle();
    expect(next).toBe(1);
  });

  it("refuses what of a plugin waits when its host went", async () => {
    const gate = new ContextGate({ atOnce: 100 });
    const held = Array.from({ length: 4 }, () => gate.enter("leave", "records", FAR));
    const waiting = refusalOf(gate.enter("leave", "records", FAR));
    gate.drop("leave");
    expect(await waiting).toBe("plugin.unavailable");
    await Promise.all(held);
  });
});
