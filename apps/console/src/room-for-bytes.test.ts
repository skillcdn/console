import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { FILES_HELD } from "./db/queries/usage.js";
import * as schema from "./db/schema.js";
import { ByteRoom } from "./room-for-bytes.js";

// The room for bytes under a bound (ADR-0365), without a database: `held` is what one would
// say is held, and a file is written to it only as its writing ends.

const FULL = new Error("full");

function room(atMost: number, held = 0) {
  const at = { held, counts: 0, atMost };
  /** What ends the count that is on its way: a test holds it back. */
  let counting: PromiseWithResolvers<void> | undefined;
  const bytes = new ByteRoom({
    atMost: () => at.atMost,
    count: async () => {
      at.counts += 1;
      const seen = at.held;
      await counting?.promise;
      return seen;
    },
  });
  /** Hands in some bytes: what lets their writing end, and whether they were kept. */
  const hand = (size: number) => {
    const written = Promise.withResolvers<void>();
    const outcome = bytes
      .keeping(
        size,
        () => FULL,
        async () => {
          await written.promise;
          at.held += size;
        },
      )
      .then(
        () => "kept",
        (error: unknown) => (error === FULL ? "refused" : "failed"),
      );
    return { outcome, write: () => written.resolve(), fail: () => written.reject(new Error("no")) };
  };
  return {
    at,
    hand,
    holdCounts: () => {
      counting = Promise.withResolvers<void>();
      return () => {
        counting?.resolve();
        counting = undefined;
      };
    },
  };
}
/** Lets everything that is ready go on. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

describe("the room for bytes", () => {
  it("lets in what there is room for of everything sent at once, and refuses the rest", async () => {
    const { at, hand } = room(1000);
    const sent = Array.from({ length: 30 }, () => hand(400));
    await settle();
    for (const one of sent) {
      one.write();
    }
    const outcomes = await Promise.all(sent.map((one) => one.outcome));
    expect(outcomes.filter((outcome) => outcome === "kept")).toHaveLength(2);
    expect(outcomes.filter((outcome) => outcome === "refused")).toHaveLength(28);
    expect(at.held).toBe(800);
  });

  it("counts what is on its way until it is written or given up", async () => {
    const { hand } = room(1000);
    const first = hand(700);
    await settle();
    expect(await hand(400).outcome).toBe("refused");
    first.fail();
    expect(await first.outcome).toBe("failed");
    // Given up, it takes no room.
    const second = hand(400);
    await settle();
    second.write();
    expect(await second.outcome).toBe("kept");
  });

  it("counts once for all that wait, and none of them the bytes of another", async () => {
    const { at, hand, holdCounts } = room(1000);
    const counted = holdCounts();
    const sent = [hand(400), hand(400), hand(400)];
    await settle();
    expect(at.counts).toBe(1);
    counted();
    await settle();
    for (const one of sent) {
      one.write();
    }
    expect(await Promise.all(sent.map((one) => one.outcome))).toEqual(["kept", "kept", "refused"]);
  });

  it("does not miss what was written while it counted, nor refuse for having it twice", async () => {
    const { at, hand, holdCounts } = room(1000);
    const first = hand(600);
    await settle();
    // The count begins before the first is written, and ends after.
    const counted = holdCounts();
    const second = hand(600);
    await settle();
    first.write();
    expect(await first.outcome).toBe("kept");
    counted();
    expect(await second.outcome).toBe("refused");
    // Its row stands and the request that wrote it has not ended: counted again until it has.
    at.atMost = 1200;
    at.held = 600;
    const third = hand(300);
    await settle();
    at.held += 300;
    const fourth = hand(300);
    await Promise.resolve();
    third.write();
    at.held -= 300;
    await settle();
    fourth.write();
    expect([await third.outcome, await fourth.outcome]).toEqual(["kept", "kept"]);
  });

  it("finds what was removed, and what another process wrote", async () => {
    const { at, hand } = room(1000, 900);
    expect(await hand(200).outcome).toBe("refused");
    at.held = 100;
    const one = hand(200);
    await settle();
    one.write();
    expect(await one.outcome).toBe("kept");
    at.held = 900;
    expect(await hand(200).outcome).toBe("refused");
  });

  it("asks nothing where there is no bound, or nothing is handed in", async () => {
    const free = room(Number.POSITIVE_INFINITY);
    const kept = free.hand(5000);
    kept.write();
    expect(await kept.outcome).toBe("kept");
    expect(free.at.counts).toBe(0);
    const full = room(0);
    const words = full.hand(0);
    words.write();
    expect(await words.outcome).toBe("kept");
    expect(full.at.counts).toBe(0);
  });

  it("counts every table that names a file's bytes by their hash", () => {
    const named = Object.values(schema)
      .filter((value) => value instanceof PgTable)
      .map((table) => getTableConfig(table))
      .filter(({ columns }) => columns.some((column) => column.name === "sha256"))
      .map((table) => (table.schema === undefined ? table.name : `${table.schema}_${table.name}`));
    expect(named.toSorted()).toEqual(
      // The two that hold the bytes themselves, which the others name.
      [...Object.keys(FILES_HELD), "blobs", "transcript_blobs"].toSorted(),
    );
  });
});
