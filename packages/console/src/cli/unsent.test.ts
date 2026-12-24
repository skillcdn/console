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
  unsentGoesTo,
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
  });
});
