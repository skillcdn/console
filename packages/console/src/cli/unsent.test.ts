import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { afterEach, describe, expect, it } from "vitest";
import {
  createUnsentStore,
  parseUnsent,
  UNSENT_PLACES_AT_MOST,
  UNSENT_WORDS_AT_MOST,
  unsentAt,
  unsentFor,
  unsentGoesTo,
  unsentStoreOver,
  withoutUnsent,
  withUnsent,
} from "./unsent.js";

const PLACE = { url: "https://console.test", account: "acme-mira", key: "slack:C0123ABCD:1.2" };
const KEPT = { words: "On it: the fix is in review.\n", keptAt: "2026-12-06T09:00:00.000Z" };
/** An answer to a message of a channel at Discord, and what is left of its words, which goes to the channel itself. */
const ANSWER = { ...PLACE, key: "discord:700000000000000001:1300000000000000005" };
const REST = { ...KEPT, to: "700000000000000001" };

describe("the words a sending did not send (ADR-0218)", () => {
  it("are kept one text a place, for the account at the console that meant to send them", () => {
    const one = withUnsent([], PLACE, KEPT);
    expect(unsentAt(one, PLACE)).toEqual(KEPT);
    // Another account, another console and another place each keep their own.
    for (const other of [
      { ...PLACE, account: "acme-noor" },
      { ...PLACE, url: "https://other.test" },
      { ...PLACE, key: "slack:C0123ABCD" },
    ]) {
      expect(unsentAt(one, other)).toBeUndefined();
    }
    // The next refusal at the place takes the room of the last.
    const next = withUnsent(one, PLACE, { words: "Second thoughts.", keptAt: KEPT.keptAt });
    expect(next).toHaveLength(1);
    expect(unsentAt(next, PLACE)?.words).toBe("Second thoughts.");
    // Sent, they are gone, and what is kept elsewhere stays.
    const elsewhere = { ...PLACE, key: "slack:D0456" };
    const two = withUnsent(next, elsewhere, KEPT);
    expect(withoutUnsent(two, PLACE)).toEqual([{ ...elsewhere, ...KEPT }]);
  });

  it("are kept for so many places and no more: the oldest kept goes", () => {
    let entries = withUnsent([], PLACE, KEPT);
    for (let at = 0; at < UNSENT_PLACES_AT_MOST; at += 1) {
      entries = withUnsent(entries, { ...PLACE, key: `slack:C${at}` }, KEPT);
    }
    expect(entries).toHaveLength(UNSENT_PLACES_AT_MOST);
    expect(unsentAt(entries, PLACE)).toBeUndefined();
    expect(unsentAt(entries, { ...PLACE, key: "slack:C0" })).toEqual(KEPT);
  });

  it("read nothing from a file that is not one the command wrote", () => {
    expect(parseUnsent({ unsent: [{ ...PLACE, ...KEPT }] })).toEqual([{ ...PLACE, ...KEPT }]);
    for (const hostile of [
      null,
      "words",
      [],
      { unsent: "all of them" },
      { unsent: [{ ...PLACE, words: 7, keptAt: KEPT.keptAt }] },
      { unsent: [{ ...PLACE, ...KEPT, words: "x".repeat(UNSENT_WORDS_AT_MOST + 1) }] },
      { unsent: Array.from({ length: UNSENT_PLACES_AT_MOST + 1 }, () => ({ ...PLACE, ...KEPT })) },
      // Nested deep where a text belongs.
      { unsent: [{ ...PLACE, ...KEPT, key: { key: { key: {} } } }] },
    ]) {
      expect(parseUnsent(hostile)).toEqual([]);
    }
  });

  it("leave out an entry that is not one the command wrote, and keep what was kept for the other places", () => {
    const elsewhere = { ...PLACE, key: "slack:D0456" };
    expect(
      parseUnsent({
        unsent: [
          { ...PLACE, ...KEPT, words: 7 },
          { ...elsewhere, ...KEPT },
          { ...PLACE, ...KEPT, key: { key: { key: {} } } },
        ],
      }),
    ).toEqual([{ ...elsewhere, ...KEPT }]);
  });
});

describe("words kept under one place that go to another (ADR-0326)", () => {
  it("are kept with where they go, and replace nothing kept for that place", () => {
    const channel = { ...PLACE, key: "discord:700000000000000001" };
    const entries = withUnsent(withUnsent([], channel, KEPT), ANSWER, REST);
    expect(unsentAt(entries, ANSWER)).toEqual(REST);
    expect(unsentAt(entries, channel)).toEqual(KEPT);
    expect(parseUnsent({ unsent: entries })).toEqual(entries);
  });

  it("go nowhere but the conversation of the place they are kept under, whatever a file says", () => {
    expect(unsentGoesTo(ANSWER.key, "700000000000000001")).toBe(true);
    for (const to of [
      // Another conversation, the place itself, a part of an id, and what is no place at all.
      "700000000000000005",
      "700000000000000001:1300000000000000005",
      "70000000000000000",
      "discord",
      "",
    ]) {
      expect(unsentGoesTo(ANSWER.key, to), to).toBe(false);
    }
    const elsewhere = { ...PLACE, key: "slack:D0456" };
    expect(
      parseUnsent({
        unsent: [
          { ...ANSWER, ...KEPT, to: "700000000000000005" },
          { ...ANSWER, ...KEPT, to: "" },
          { ...ANSWER, ...KEPT, to: 7 },
          { ...ANSWER, ...KEPT, to: { to: { to: {} } } },
          { ...ANSWER, ...KEPT, to: "7".repeat(301) },
          { ...elsewhere, ...KEPT },
        ],
      }),
    ).toEqual([{ ...elsewhere, ...KEPT }]);
  });
});

describe("what a sending that stands at a place takes away (ADR-0218, ADR-0326)", () => {
  const CHANNEL = { ...PLACE, key: "discord:700000000000000001" };
  const OTHER = { ...PLACE, key: "discord:700000000000000001:1300000000000000009" };
  const THREAD = { ...PLACE, key: "discord:700000000000000001:1250000000000000001" };
  const ELSEWHERE = { ...PLACE, key: "discord:700000000000000005:1300000000000000005" };
  /** What is kept for a channel, after two answers to messages of it, for a thread of it, and after an answer elsewhere. */
  const kept = () =>
    [
      [CHANNEL, KEPT],
      [ANSWER, REST],
      [OTHER, REST],
      [THREAD, KEPT],
      [ELSEWHERE, { ...KEPT, to: "700000000000000005" }],
    ].reduce<ReturnType<typeof withUnsent>>(
      (entries, [place, unsent]) =>
        withUnsent(entries, place as typeof PLACE, unsent as typeof KEPT),
      [],
    );
  const keys = (entries: ReturnType<typeof withUnsent>) => entries.map((entry) => entry.key);

  it("is what was kept to go there: under the place, and under an answer's place marked for it", () => {
    // At the conversation: its own, and what is left after each answer to a message of it.
    expect(keys(unsentFor(kept(), CHANNEL))).toEqual([CHANNEL.key, ANSWER.key, OTHER.key]);
    // At an answer's place, a thread's or another conversation's: what is kept under it alone.
    expect(keys(unsentFor(kept(), ANSWER))).toEqual([ANSWER.key]);
    expect(keys(unsentFor(kept(), THREAD))).toEqual([THREAD.key]);
    expect(keys(unsentFor(kept(), { ...PLACE, key: "discord:700000000000000005" }))).toEqual([
      ELSEWHERE.key,
    ]);
    expect(unsentFor(kept(), { ...PLACE, key: "discord:700000000000000009" })).toEqual([]);
  });

  it("is nothing of another account, another console or another source", () => {
    for (const other of [
      { ...CHANNEL, account: "acme-noor" },
      { ...CHANNEL, url: "https://other.test" },
      // The same id, as another source names a conversation by it.
      { ...CHANNEL, key: "slack:700000000000000001" },
      // No part of an id, and no place a key cannot name.
      { ...CHANNEL, key: "discord:70000000000000000" },
      { ...CHANNEL, key: "700000000000000001" },
      { ...CHANNEL, key: "" },
    ]) {
      expect(unsentFor(kept(), other), JSON.stringify(other)).toEqual([]);
    }
  });

  it("is taken away in one writing, and said by its places where it could not be", async () => {
    let entries = kept();
    let written = 0;
    const store = unsentStoreOver(
      async () => entries,
      async (next) => {
        written += 1;
        entries = next;
      },
    );
    // The answer says which places' words went, and never the words.
    expect(await store.sent(CHANNEL)).toEqual({
      took: [CHANNEL.key, ANSWER.key, OTHER.key],
      kept: [],
    });
    expect(written).toBe(1);
    expect(keys(entries)).toEqual([THREAD.key, ELSEWHERE.key]);
    // Nothing kept to go there: nothing is written.
    expect(await store.sent(CHANNEL)).toEqual({ took: [], kept: [] });
    expect(written).toBe(1);
    // A store that cannot write keeps them, and says under which places.
    const stuck = unsentStoreOver(
      async () => kept(),
      async () => {
        throw new Error("the disk is full");
      },
    );
    expect(await stuck.sent(CHANNEL)).toEqual({
      took: [],
      kept: [CHANNEL.key, ANSWER.key, OTHER.key],
    });
    expect(await stuck.sent(ANSWER)).toEqual({ took: [], kept: [ANSWER.key] });
  });
});

describe("a mark on any place of a conversation (ADR-0326)", () => {
  it("is read as the command's own is, under a thread's place and under a reply's at Slack", () => {
    // The command writes a mark only for what is left after an answer at Discord. Nothing
    // tells a thread's id from a message's without asking the messenger, so the rule is of
    // the key alone: a mark names the conversation of its place, and nothing else.
    const thread = { ...PLACE, key: "discord:700000000000000001:1250000000000000001" };
    const reply = { ...PLACE, key: "slack:C0123ABCD:1762800600.000100" };
    const entries = [
      { ...thread, ...KEPT, to: "700000000000000001" },
      { ...reply, ...KEPT, to: "C0123ABCD" },
    ];
    expect(parseUnsent({ unsent: entries })).toEqual(entries);
    expect(unsentAt(entries, thread)?.to).toBe("700000000000000001");
    expect(unsentAt(entries, reply)?.to).toBe("C0123ABCD");
    // And no other conversation, at either.
    expect(
      parseUnsent({
        unsent: [
          { ...thread, ...KEPT, to: "700000000000000005" },
          { ...reply, ...KEPT, to: "C0ELSE" },
          { ...reply, ...KEPT, to: "C0123ABCD:1762800600.000100" },
        ],
      }),
    ).toEqual([]);
  });

  it("is the first part of its place and no longer one, which is all the command marks words with", async () => {
    // A place of three parts, which no key of a wake names and a hand may write.
    const deep = { ...PLACE, key: "discord:700000000000000001:1300000000000000005:9" };
    expect(unsentGoesTo(deep.key, "700000000000000001")).toBe(true);
    expect(unsentGoesTo(deep.key, "700000000000000001:1300000000000000005")).toBe(false);
    // A place of one part has no conversation it is inside of.
    expect(unsentGoesTo("discord:700000000000000001", "700000000000000001")).toBe(false);
    const elsewhere = { ...PLACE, key: "slack:D0456" };
    // An entry marked with a longer leading part is dropped alone, as any mark that does not
    // fit is; the one marked with the conversation stays, and so does what is kept elsewhere.
    expect(
      parseUnsent({
        unsent: [
          { ...deep, ...KEPT, to: "700000000000000001:1300000000000000005" },
          { ...ANSWER, ...REST },
          { ...elsewhere, ...KEPT },
        ],
      }),
    ).toEqual([
      { ...ANSWER, ...REST },
      { ...elsewhere, ...KEPT },
    ]);
    // Nor is it kept so, by the same rule.
    const kept: ReturnType<typeof withUnsent>[] = [];
    const store = unsentStoreOver(
      async () => kept.at(-1) ?? [],
      async (next) => {
        kept.push(next);
      },
    );
    expect(await store.save(deep, { ...KEPT, to: "700000000000000001:1300000000000000005" })).toBe(
      false,
    );
    expect(kept).toEqual([]);
  });
});

describe("the file the unsent words are kept in", () => {
  const made: string[] = [];
  const directory = async () => {
    const path = await mkdtemp(join(tmpdir(), "console-unsent-"));
    made.push(path);
    return path;
  };
  afterEach(async () => {
    await Promise.all(made.splice(0).map((path) => rm(path, { recursive: true, force: true })));
  });

  it("is the OS account's alone to read, written whole with nothing left beside it, and emptied by the sending", async () => {
    const dir = await directory();
    const store = createUnsentStore(join(dir, "skillcdn-console"));
    expect(await store.load(PLACE)).toBeUndefined();
    expect(await store.save(PLACE, KEPT)).toBe(true);
    expect(await store.load(PLACE)).toEqual(KEPT);
    expect(await readdir(join(dir, "skillcdn-console"))).toEqual(["unsent.json"]);
    if (process.platform !== "win32") {
      expect((await stat(join(dir, "skillcdn-console", "unsent.json"))).mode & 0o777).toBe(0o600);
      expect((await stat(join(dir, "skillcdn-console"))).mode & 0o777).toBe(0o700);
    }
    expect(await store.remove(PLACE)).toBe(true);
    expect(await store.load(PLACE)).toBeUndefined();
    expect(await readFile(join(dir, "skillcdn-console", "unsent.json"), "utf8")).not.toContain(
      "On it",
    );
  });

  it("keeps what was kept for other places over an entry it cannot read", async () => {
    const dir = await directory();
    const store = createUnsentStore(dir);
    const elsewhere = { ...PLACE, key: "slack:D0456" };
    await writeFile(
      join(dir, "unsent.json"),
      JSON.stringify({
        unsent: [
          { ...PLACE, words: 7, keptAt: KEPT.keptAt },
          { ...elsewhere, ...KEPT },
        ],
      }),
    );
    expect(await store.load(elsewhere)).toEqual(KEPT);
    expect(await store.save(PLACE, KEPT)).toBe(true);
    expect(await store.load(elsewhere)).toEqual(KEPT);
    expect(await store.load(PLACE)).toEqual(KEPT);
  });

  it("keeps nothing past its bound, and takes a file it cannot read for none", async () => {
    const dir = await directory();
    const store = createUnsentStore(dir);
    expect(await store.save(PLACE, { ...KEPT, words: "x".repeat(UNSENT_WORDS_AT_MOST + 1) })).toBe(
      false,
    );
    expect(await readdir(dir)).toEqual([]);
    await writeFile(join(dir, "unsent.json"), "{ not json");
    expect(await store.load(PLACE)).toBeUndefined();
    // Kept over it all the same: the file is the command's own, and holds nothing else.
    expect(await store.save(PLACE, KEPT)).toBe(true);
    expect(await store.load(PLACE)).toEqual(KEPT);
  });

  it("keeps where words go with them, and nothing marked for another conversation than its place's", async () => {
    const dir = await directory();
    const store = createUnsentStore(dir);
    expect(await store.save(ANSWER, REST)).toBe(true);
    expect(await store.load(ANSWER)).toEqual(REST);
    expect(await store.save(PLACE, { ...KEPT, to: "700000000000000001" })).toBe(false);
    expect(await store.load(PLACE)).toBeUndefined();
    // A mark written into the file by another hand names no place the words go to.
    await writeFile(
      join(dir, "unsent.json"),
      JSON.stringify({ unsent: [{ ...ANSWER, ...KEPT, to: "700000000000000005" }] }),
    );
    expect(await store.load(ANSWER)).toBeUndefined();
  });

  it("says that it kept nothing where the directory cannot be written", async () => {
    const dir = await directory();
    // A file stands where the directory would be.
    await writeFile(join(dir, "taken"), "");
    const store = createUnsentStore(join(dir, "taken"));
    expect(await store.save(PLACE, KEPT)).toBe(false);
    expect(await store.load(PLACE)).toBeUndefined();
    expect(await store.remove(PLACE)).toBe(true);
    expect(await store.sent(PLACE)).toEqual({ took: [], kept: [] });
  });

  it("takes away with a sending that stands what was kept to go there, and leaves the rest in the file", async () => {
    const dir = await directory();
    const store = createUnsentStore(dir);
    const channel = { ...PLACE, key: "discord:700000000000000001" };
    const elsewhere = { ...PLACE, key: "slack:D0456" };
    for (const [place, unsent] of [
      [channel, KEPT],
      [ANSWER, REST],
      [elsewhere, KEPT],
    ] as const) {
      expect(await store.save(place, unsent)).toBe(true);
    }
    expect(await store.sent(channel)).toEqual({ took: [channel.key, ANSWER.key], kept: [] });
    expect(await store.load(channel)).toBeUndefined();
    expect(await store.load(ANSWER)).toBeUndefined();
    expect(await store.load(elsewhere)).toEqual(KEPT);
    expect(
      (JSON.parse(await readFile(join(dir, "unsent.json"), "utf8")) as { unsent: unknown[] })
        .unsent,
    ).toEqual([{ ...elsewhere, ...KEPT }]);
  });
});
