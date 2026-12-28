import { describe, expect, it } from "vitest";
import { REMOVED_FOR_MS, removedDigest, withoutRemoved } from "./outsiders-removed.js";

// Who stands removed among the writers a runner names (ADR-0354): by a digest, for two days.

const NOW = new Date("2026-11-20T08:00:00.000Z");
const standing = (source: string, writer: string, from = NOW) => ({
  digest: removedDigest(source, writer),
  until: new Date(from.getTime() + REMOVED_FOR_MS).toISOString(),
});
const said = [
  {
    name: "slack",
    outside: {
      messages: 12,
      most: [
        { writer: "U0GUEST99", messages: 9 },
        { writer: "U0VENDOR7", messages: 3 },
      ],
    },
  },
  { name: "discord", outside: { messages: 1, most: [{ writer: "U0GUEST99", messages: 1 }] } },
  { name: "chat" },
];

it("stands for a writer by a digest a runner makes too, of the source and their account", () => {
  // The same two lines stand in the package's own test (`writerDigest`).
  expect(removedDigest("slack", "U0GUEST99")).toBe(
    "803fea0acabe1816145a8dcd2c0d63f70cca64c0102e79a25d8f69eed624bc62",
  );
  expect(removedDigest("discord", "600000000000000042")).toBe(
    "77d64878804eb9e66783406c08536198f801c32c5576ede287c963ba07dd119a",
  );
});

describe("what a runner says of who wrote most, without whoever was removed", () => {
  it("is as it was said where nobody stands removed", () => {
    expect(withoutRemoved(said, null, NOW)).toEqual(said);
    expect(withoutRemoved(said, [], NOW)).toEqual(said);
  });

  it("leaves out the writer of that source alone, and keeps every count as it was said", () => {
    const kept = withoutRemoved(said, [standing("slack", "U0GUEST99")], NOW);
    expect(kept).toEqual([
      { name: "slack", outside: { messages: 12, most: [{ writer: "U0VENDOR7", messages: 3 }] } },
      said[1],
      said[2],
    ]);
    // What was said is not changed in place.
    expect(said[0]?.outside?.most).toHaveLength(2);
  });

  it("stands for two days, and no longer", () => {
    const removed = [standing("slack", "U0GUEST99")];
    const almost = new Date(NOW.getTime() + REMOVED_FOR_MS - 1);
    const after = new Date(NOW.getTime() + REMOVED_FOR_MS);
    expect(withoutRemoved(said, removed, almost)[0]?.outside?.most).toHaveLength(1);
    expect(withoutRemoved(said, removed, after)).toEqual(said);
  });

  it("is kept by a digest that is not the id, another for another source", () => {
    const digest = removedDigest("slack", "U0GUEST99");
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(digest).not.toContain("U0GUEST99");
    expect(removedDigest("discord", "U0GUEST99")).not.toBe(digest);
    expect(removedDigest("slack", "U0GUEST99X")).not.toBe(digest);
  });
});
