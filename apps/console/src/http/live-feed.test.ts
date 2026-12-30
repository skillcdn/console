import { randomUUID } from "node:crypto";
import { pino } from "pino";
import { describe, expect, it } from "vitest";
import type { Database } from "../db/client.js";
import { LiveFeed } from "./live-feed.js";

// What a process holds of notifications no event says again (ADR-0316). Any role of the database
// may send one, a plugin's among them (`nudgeOf`), as many as it likes: taking one in must not
// cost more the more there were.

/** A feed whose board nobody looks at: nothing here has a window. */
function feedOf(): LiveFeed {
  const unasked = (): never => {
    throw new Error("nobody listens, and the board is not looked at");
  };
  return new LiveFeed({
    database: {} as Database,
    workspace: unasked,
    standing: unasked,
    readersOf: unasked,
    clock: { now: () => new Date() },
    logger: pino({ level: "silent" }),
    gatherMs: 20,
    restMs: 50,
    heartbeatMs: 15_000,
    pollMs: 15_000,
  });
}

describe("a flood of notifications", () => {
  it("costs each the same, however many came before it", () => {
    const feed = feedOf();
    const began = performance.now();
    for (let sent = 0; sent < 50_000; sent += 1) {
      feed.nudge(`agent:${randomUUID()}`);
    }
    // Each looked through all those before it once, and this took minutes.
    expect(performance.now() - began).toBeLessThan(5_000);
    feed.close();
  });

  it("of one thing is one thing", () => {
    const feed = feedOf();
    const one = randomUUID();
    const began = performance.now();
    for (let sent = 0; sent < 50_000; sent += 1) {
      feed.nudge(`${one} me tokens`);
    }
    expect(performance.now() - began).toBeLessThan(5_000);
    feed.close();
  });
});
