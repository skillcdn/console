import { setTimeout as sleep } from "node:timers/promises";
import { pino } from "pino";
import { afterEach, describe, expect, it } from "vitest";
import type { WorkspaceRow } from "../db/control/workspaces.js";
import { type RunningServer, startServer } from "../http/server.js";
import { type OneConnection, oneConnection } from "../testing/one-connection.js";
import { createFront } from "./front.js";

// The front of a process that serves several workspaces, over real connections (ADR-0360): when an
// answer that its client does not take stands still, and what a stop does to one. What Node says of
// a connection is the matter here, so nothing of Node is stood in for; a unit is, by a file.

/** Much of what a system takes of answers nobody reads, and more of them than it takes: one may take a single write whole. */
const FILE = new Uint8Array(16 * 1024 * 1024).fill(120);
const FILES = [1, 2, 3, 4];
/** The minute of `front.ts`, made short. */
const STILL_AFTER_MS = 3_000;
const HOST = "acme.console.example.com";

const cleared: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const clear of cleared.splice(0).reverse()) {
    await clear();
  }
});

async function served(): Promise<{
  readonly server: RunningServer;
  readonly at: OneConnection;
  /** The requests let in, those that left, and when each stood still. */
  readonly entered: number[];
  readonly left: number[];
  readonly stood: { readonly which: number; readonly at: number }[];
}> {
  const entered: number[] = [];
  const left: number[] = [];
  const stood: { readonly which: number; readonly at: number }[] = [];
  const front = createFront({
    host: "console.example.com",
    workspaceOf: async () => ({ id: "w1", slug: "acme", state: "active" }) as WorkspaceRow,
    units: {
      enter: async () => {
        const which = entered.push(entered.length);
        return {
          unit: {
            fetch: () => new Response(FILE),
            signIn: [],
            drain: () => undefined,
            issueSignInTicket: async () => undefined,
            close: async () => undefined,
          },
          streams: () => undefined,
          still: () => void stood.push({ which, at: performance.now() }),
          leave: () => void (left.includes(which) || left.push(which)),
        };
      },
      changed: () => undefined,
      sweep: async () => undefined,
      awake: () => [],
      drain: () => undefined,
      close: async () => undefined,
    },
    ready: async () => ({ ready: true }),
    stillAfterMs: STILL_AFTER_MS,
  });
  const server = await startServer({
    fetch: front.fetch,
    host: "127.0.0.1",
    port: 0,
    keepAliveMs: 65_000,
    requestTimeoutMs: 60_000,
    logger: pino({ level: "silent" }),
  });
  cleared.push(() => server.close(AbortSignal.abort()));
  const at = await oneConnection(server.port);
  cleared.push(() => at.destroy());
  return { server, at, entered, left, stood };
}

describe("an answer over a connection that its client does not read", () => {
  it("stands still once nothing of it was taken for the time, and no later", async () => {
    const { at, entered, left, stood } = await served();
    at.hold();
    const from = performance.now();
    for (const _ of FILES) {
      at.ask("GET", "/file", { host: HOST });
    }
    await expect.poll(() => entered.length).toBe(FILES.length);
    // Those the system took whole have left; the last of them stands.
    await expect
      .poll(() => [...left, ...stood.map(({ which }) => which)].toSorted(), { timeout: 10_000 })
      .toEqual(FILES);
    expect(stood.map(({ which }) => which)).toContain(FILES.at(-1));
    // Where the clock is Node's own of the connection, it is twice the time: a part of the file is
    // always taken as it is written. Half a time is the machine's.
    const after = Math.max(...stood.map((one) => one.at)) - from;
    expect(after).toBeLessThan(STILL_AFTER_MS * 1.5);
  });

  it("does not while it is read, however slowly, and comes whole through a stop", async () => {
    const { server, at, entered, left, stood } = await served();
    at.hold();
    for (const _ of FILES) {
      at.ask("GET", "/file", { host: HOST });
    }
    await expect.poll(() => entered.length).toBe(FILES.length);
    // The one its client takes a part of at a time, for longer than one may stand still.
    const slowly = setInterval(() => {
      at.read();
      setImmediate(() => at.hold());
    }, 20);
    try {
      await sleep(STILL_AFTER_MS * 1.5);
      expect(stood.filter(({ which }) => which === 1)).toEqual([]);
    } finally {
      clearInterval(slowly);
    }
    at.hold();
    const over = AbortSignal.timeout(20_000);
    const closed = server.close(over);
    await sleep(700);
    at.read();
    for (const _ of FILES) {
      expect((await at.reply()).text).toHaveLength(FILE.length);
    }
    await expect.poll(() => left).toEqual(FILES);
    await at.over;
    at.end();
    await closed;
    expect(over.aborted).toBe(false);
  });
});
