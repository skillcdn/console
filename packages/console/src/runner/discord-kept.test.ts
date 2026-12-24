import { describe, expect, it } from "vitest";
import {
  broughtAs,
  carriedAs,
  DISCORD_DIRECT_MOST,
  DISCORD_FRESH_MOST,
  DISCORD_SAID_MOST,
  directAs,
  discordKeptFits,
  discordOwedOf,
  freshAs,
  KEPT_GATHERED,
  keepBrought,
  keepDiscord,
  owedAs,
  saidAs,
  unseenAs,
} from "./discord-kept.js";
import {
  behindAs,
  GAP_MARKS,
  GAP_MISSED,
  gapMark,
  KEPT_BEHIND,
  KEPT_LISTENED,
} from "./messenger-gap.js";
import { MAX_KEPT } from "./messenger-kept.js";
import { AT, idAt } from "./testing/discord-frames.js";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** The id of the `n`th place of a file: a thread, a channel or a direct conversation. */
const placeAt = (n: number): string => String(710_000_000_000_000_000n + BigInt(n));

describe("what the discord wake source keeps, read back from a file of the desk", () => {
  const apart = [
    { kind: "unseen", named: unseenAs, value: String(AT), most: DISCORD_SAID_MOST },
    { kind: "said", named: saidAs, value: String(AT), most: DISCORD_SAID_MOST },
    { kind: "direct", named: directAs, value: idAt(), most: DISCORD_DIRECT_MOST },
    { kind: "fresh", named: freshAs, value: idAt(), most: DISCORD_FRESH_MOST },
    { kind: "late", named: (id: string) => `late:${id}`, value: "woke", most: GAP_MARKS },
    { kind: "behind", named: behindAs, value: String(AT), most: 2 * GAP_MISSED },
  ];

  it("holds each kind kept apart to the bound a name of it is kept within", () => {
    expect(apart.map(({ kind, most }) => [kind, most])).toEqual([
      ["unseen", 250],
      ["said", 250],
      ["direct", 200],
      ["fresh", 500],
      ["late", 200],
      ["behind", 40],
    ]);
    // All of them full, and the three names that stand alone: the latest names have room.
    expect(apart.reduce((sum, { most }) => sum + most, 3)).toBeLessThan(MAX_KEPT - 500);
  });

  it.each(apart)(
    "keeps the latest $most names of a file full of $kind names, and every name kept after it",
    ({ named, value, most }) => {
      const kept = new Map<string, string>();
      for (let n = 0; n < MAX_KEPT; n += 1) {
        kept.set(named(placeAt(n)), value);
      }
      discordKeptFits(kept);
      expect([...kept.keys()]).toEqual(
        Array.from({ length: most }, (_, n) => named(placeAt(MAX_KEPT - most + n))),
      );
      // What is kept after it stays: none of the latest names costs the one kept before.
      keepDiscord(kept, broughtAs(placeAt(1)), idAt(3000));
      keepDiscord(kept, broughtAs(placeAt(2)), idAt(2000));
      keepDiscord(kept, broughtAs(placeAt(3)), idAt(1000));
      keepDiscord(kept, carriedAs(idAt(1000)), "woke");
      expect(kept.get(broughtAs(placeAt(1)))).toBe(idAt(3000));
      expect(kept.get(broughtAs(placeAt(2)))).toBe(idAt(2000));
      expect(kept.get(broughtAs(placeAt(3)))).toBe(idAt(1000));
      expect(kept.get(carriedAs(idAt(1000)))).toBe("woke");
      expect(kept.size).toBe(most + 4);
    },
  );

  it.each(apart)(
    "keeps a $kind name through however many names of the kinds not kept apart",
    ({ named, value }) => {
      const kept = new Map<string, string>();
      keepDiscord(kept, named(placeAt(0)), value);
      for (let n = 1; n <= MAX_KEPT + 1; n += 1) {
        keepDiscord(kept, broughtAs(placeAt(n)), idAt());
      }
      expect(kept.get(named(placeAt(0)))).toBe(value);
      expect(kept.has(broughtAs(placeAt(1)))).toBe(false);
    },
  );

  it("brings a place never back to a message before the last it was brought to", () => {
    const kept = new Map([[broughtAs(placeAt(1)), "no id"]]);
    for (const [message, stands] of [
      [idAt(3000), idAt(3000)],
      [idAt(1000), idAt(1000)],
      [idAt(2000), idAt(1000)],
    ] as const) {
      keepBrought(kept, placeAt(1), message);
      expect(kept.get(broughtAs(placeAt(1)))).toBe(stands);
    }
  });

  it("reads back of the joins still owed those that name a thread and a moment, and nothing else", () => {
    const kept = new Map([
      [owedAs(placeAt(1)), String(AT)],
      [owedAs(placeAt(2)), "soon"],
      ["owed:here", String(AT)],
      [saidAs(placeAt(3)), String(AT)],
    ]);
    discordKeptFits(kept);
    expect(discordOwedOf(kept)).toEqual([[placeAt(1), AT]]);
    expect([...kept.keys()]).toEqual([owedAs(placeAt(1)), saidAs(placeAt(3))]);
  });

  it("lets go of the oldest of one kind and of nothing else, what stands alone and the latest names kept as they were", () => {
    const kept = new Map<string, string>([
      [KEPT_GATHERED, String(AT)],
      [KEPT_LISTENED, String(AT)],
      [KEPT_BEHIND, String(AT)],
      [broughtAs(placeAt(1)), idAt(3000)],
      [carriedAs(idAt(3000)), "said"],
      [saidAs(placeAt(1)), String(AT)],
      [directAs(placeAt(2)), idAt(2000)],
    ]);
    for (let n = 0; n < DISCORD_SAID_MOST + 5; n += 1) {
      kept.set(unseenAs(placeAt(100 + n)), String(AT));
    }
    const before = [...kept];
    discordKeptFits(kept);
    // The five oldest of the kind past its bound, and no other name.
    expect([...kept]).toEqual(before.filter((_, at) => at < 7 || at >= 12));
  });

  it("holds a kind to its bound as a name of it is kept, the name kept the latest", () => {
    const kept = new Map<string, string>();
    for (let n = 0; n < DISCORD_FRESH_MOST + 3; n += 1) {
      keepDiscord(kept, freshAs(placeAt(n)), idAt());
    }
    expect([...kept.keys()]).toEqual(
      Array.from({ length: DISCORD_FRESH_MOST }, (_, n) => freshAs(placeAt(n + 3))),
    );
    // Kept again, a name is the latest of its kind, and the kind holds as many.
    keepDiscord(kept, freshAs(placeAt(3)), idAt(1000));
    expect(kept.size).toBe(DISCORD_FRESH_MOST);
    expect([...kept.keys()].at(-1)).toBe(freshAs(placeAt(3)));
    keepDiscord(kept, freshAs(placeAt(DISCORD_FRESH_MOST + 3)), idAt());
    expect(kept.has(freshAs(placeAt(4)))).toBe(false);
    expect(kept.has(freshAs(placeAt(3)))).toBe(true);
    // A name of another kind lets go of none of them.
    keepDiscord(kept, broughtAs(placeAt(1)), idAt());
    expect(kept.size).toBe(DISCORD_FRESH_MOST + 1);
  });

  it("holds what a place was told of to have been written: a stretch that ends more than a day after now is nothing kept, under its name and under its mark", () => {
    const told = (to: string): Map<string, string> =>
      new Map([
        [`told:${placeAt(1)}`, `${idAt(DAY)}-${to}`],
        [`late:told:${placeAt(1)}`, `${idAt(DAY)}-${to}`],
      ]);
    // Discord's clock may be a day ahead of the machine's, and no further.
    for (const [to, now, stays] of [
      [idAt(), AT, 2],
      [idAt(), AT - DAY, 2],
      [idAt(), AT - DAY - 1000, 0],
      ["9223372036854775807", AT, 0],
    ] as const) {
      const kept = told(to);
      discordKeptFits(kept, now);
      expect(kept.size, `${to} at ${now}`).toBe(stays);
    }
  });

  it("counts the two moments a gap is told by among no marks: both stay, with the latest marks, wherever they stand in the file", () => {
    const marks = Array.from({ length: GAP_MARKS + 3 }, (_, n) => `late:${placeAt(n)}`);
    const moments: readonly (readonly [string, string])[] = [
      [KEPT_LISTENED, String(AT)],
      [KEPT_BEHIND, String(AT - 60_000)],
    ];
    const latest = marks.slice(3).map((name) => [name, "woke"]);
    // The oldest names of the file, which a bound that counted them would let go of first.
    const first = new Map<string, string>([
      ...moments,
      ...marks.map((name) => [name, "woke"] as const),
    ]);
    discordKeptFits(first);
    expect([...first]).toEqual([...moments, ...latest]);
    // And the latest, where counting them would cost two marks more.
    const last = new Map<string, string>([
      ...marks.map((name) => [name, "woke"] as const),
      ...moments,
    ]);
    discordKeptFits(last);
    expect([...last]).toEqual([...latest, ...moments]);
    // A mark kept while the gap is read is held to the same bound, by the same test of a mark.
    const kept = new Map<string, string>(moments);
    for (let n = 0; n < GAP_MARKS + 3; n += 1) {
      gapMark(kept, placeAt(n));
    }
    expect([...kept]).toEqual([...moments, ...latest]);
  });
});
