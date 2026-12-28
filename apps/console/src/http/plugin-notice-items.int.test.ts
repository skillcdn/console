import process from "node:process";
import { MAX_NOTICE_ITEMS, MAX_NOTICE_VALUE_LENGTH } from "@skillcdn/console/plugin";
import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "../db/client.js";
import { type NoticeRef, showNoticeTo, takeNoticeBack } from "../db/queries/plugin-notices.js";
import { pluginNotices } from "../db/schema.js";
import { apiOf } from "../testing/api.js";
import { clubOn } from "../testing/club-notices.js";
import { pluginApiOf } from "../testing/plugin-console.js";

// A notice of a plugin about several things at once (ADR-0337, docs/specs/plugins/notices.md): each
// of its items beside the others, how many stand at once, and what is kept of those that are over.
// The rest of the notices is in `plugin-notices.int.test.ts`; apart, since the two are the longest
// tests of the app and run beside each other so. Needs PostgreSQL and the compiled host.

const { h, members, whom, show, clear, close, tell, told, refOf } = clubOn(process.env);
const { idOf } = apiOf(h);
const { detailOf, grantTo, invoked } = pluginApiOf(h);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
let alice: string;
let bob: string;
let carol: string;
let mira: string;
let bobId: string;
let miraId: string;

beforeAll(() => {
  ({ alice, bob, carol, mira, bobId, miraId } = members);
});

describe("a notice of a plugin about several things at once", () => {
  /** What a member is shown of a notice, by its items, the one shown last first. */
  const items = async (as: string, notice: string) =>
    ((await detailOf(as, "club")).notices ?? []).flatMap((one) =>
      one.key === notice ? [[one.item, one.description.en]] : [],
    );
  const invite = (who: readonly string[], item: string, host: string, ...more: string[]) =>
    show("guests", ...whom(who), "--item", item, "--host", host, "--count", "1", ...more);
  const ofGuests = async (as: string) => (await told(as)).filter((one) => one.notice === "guests");
  /** The items of a notice that anything is kept of for one member. */
  const rowsOf = async (ref: NoticeRef) =>
    (
      await drizzleOf(h.database)
        .select({ item: pluginNotices.item })
        .from(pluginNotices)
        .where(and(eq(pluginNotices.personId, bobId), eq(pluginNotices.notice, ref.notice)))
    ).map((row) => row.item);
  /** So long from now that nothing told before is in the way. */
  let later = 10 * DAY;

  it("shows each beside the others, to each member with what it says to them", async () => {
    const before = (await ofGuests(bob)).length;
    await invite([bobId, miraId], "lunch", "Carol");
    await invite([bobId], "dinner", "Dana");
    // As many as there are members may each be told a thing of their own.
    await invite([await idOf(carol)], "lunch", "Eve");
    expect(await items(bob, "guests")).toEqual([
      ["dinner", "Dana asked 1 to come."],
      ["lunch", "Carol asked 1 to come."],
    ]);
    expect(await items(mira, "guests")).toEqual([["lunch", "Carol asked 1 to come."]]);
    expect(await items(carol, "guests")).toEqual([["lunch", "Eve asked 1 to come."]]);
    // Both are new to one of them, who is told once of the two.
    expect(await tell(later)).toBe(3);
    expect(await ofGuests(bob)).toHaveLength(before + 1);
    expect(await tell(later)).toBe(0);
    // Said again of the same, it says what it says now, stands where it stood, and is told no more.
    await invite([bobId], "lunch", "Carol and Eve");
    expect(await items(bob, "guests")).toEqual([
      ["dinner", "Dana asked 1 to come."],
      ["lunch", "Carol and Eve asked 1 to come."],
    ]);
    expect(await tell(later + DAY)).toBe(0);
  });

  it("is closed and is over one by one, and what told of it is read with the last", async () => {
    // One that is not theirs, or that they were not shown so, is none they close.
    expect((await close(bob, "guests", "", "breakfast")).status).toBe(204);
    expect((await close(bob, "guests", "")).status).toBe(204);
    expect(await items(bob, "guests")).toHaveLength(2);
    expect((await close(bob, "guests", "", "dinner")).status).toBe(204);
    expect(await items(bob, "guests")).toHaveLength(1);
    expect((await ofGuests(bob))[0]?.read).toBe(false);
    await clear("guests", ...whom([bobId]), "--item", "lunch");
    expect(await items(bob, "guests")).toEqual([]);
    expect((await ofGuests(bob))[0]?.read).toBe(true);
    // The others have theirs still, and a clear that names no item is of every one.
    await invite([miraId], "tea", "Dana");
    expect(await items(mira, "guests")).toHaveLength(2);
    await clear("guests", ...whom([miraId]));
    expect(await items(mira, "guests")).toEqual([]);
    expect(await items(carol, "guests")).toHaveLength(1);
    // Closed, it stays closed, whatever else is shown to them.
    await invite([bobId], "dinner", "Dana");
    expect(await items(bob, "guests")).toEqual([]);
  });

  it("is told of a next one a few minutes later, and of the same one an hour later at most", async () => {
    later += 2 * DAY;
    await invite([bobId], "picnic", "Carol");
    expect(await tell(later)).toBe(1);
    await invite([bobId], "hike", "Carol");
    await invite([bobId], "swim", "Carol");
    await invite([bobId], "picnic", "Carol", "--occasion", "again");
    expect(await tell(later + 4 * MINUTE)).toBe(0);
    const before = (await ofGuests(bob)).length;
    expect(await tell(later + 5 * MINUTE)).toBe(1);
    expect(await ofGuests(bob)).toHaveLength(before + 1);
    expect(await tell(later + 59 * MINUTE)).toBe(0);
    expect(await tell(later + 60 * MINUTE)).toBe(1);
    expect(await tell(later + DAY)).toBe(0);
  });

  it("stands no more once its time is up, and the others do", async () => {
    await invite([bobId], "hike", "Carol", "--until", new Date(Date.now() + HOUR).toISOString());
    expect(await items(bob, "guests")).toHaveLength(3);
    await tell(later + 2 * HOUR);
    expect((await items(bob, "guests")).map(([item]) => item).toSorted()).toEqual([
      "picnic",
      "swim",
    ]);
    await clear("guests");
    expect(await items(bob, "guests")).toEqual([]);
  });

  it("is for everyone it is for as well, each with who did it already", async () => {
    later += 2 * DAY;
    await grantTo(alice, "club", { role: "keeper", person: await idOf(alice) });
    // Who did one of them is said before it is shown, as of a notice about one thing.
    await clear("keys", ...whom([await idOf(alice)]), "--item", "attic");
    for (const item of ["cellar", "attic", "__proto__", "constructor"]) {
      await show("keys", "--item", item);
    }
    const names = async (as: string) => (await items(as, "keys")).map(([item]) => item);
    expect(await names(carol)).toEqual(["constructor", "__proto__", "attic", "cellar"]);
    expect(await names(alice)).toEqual(["constructor", "__proto__", "cellar"]);
    const ofKeys = async (as: string) => (await told(as)).filter((one) => one.notice === "keys");
    const before = [(await ofKeys(alice)).length, (await ofKeys(carol)).length];
    await tell(later);
    expect(await tell(later + DAY)).toBe(0);
    expect([(await ofKeys(alice)).length, (await ofKeys(carol)).length]).toEqual(
      before.map((some) => some + 1),
    );
    await clear("keys", "--item", "constructor");
    await clear("keys", "--item", "__proto__");
    expect((await close(carol, "keys", "", "cellar")).status).toBe(204);
    expect(await names(carol)).toEqual(["attic"]);
    expect(await names(alice)).toEqual(["cellar"]);
    // Named by nobody, a member did all of them, and may have all of them again but what they closed.
    await clear("keys", ...whom([await idOf(carol), await idOf(alice)]));
    expect([await names(carol), await names(alice)]).toEqual([[], []]);
    await show("keys", ...whom([await idOf(carol), await idOf(alice)]));
    expect([await names(carol), await names(alice)]).toEqual([["attic"], ["attic", "cellar"]]);
    await clear("keys", ...whom([await idOf(alice)]));
    await show("keys", ...whom([await idOf(alice)]), "--item", "attic");
    expect(await names(alice)).toEqual(["attic"]);
    await clear("keys");
    expect([await names(carol), await names(alice)]).toEqual([[], []]);
    expect((await invoked(bob, "club", ["notices"])).data).toContainEqual({
      key: "keys",
      shown: false,
    });
  });

  it("is so many at once and no more, the first giving way to the last", async () => {
    const many = Array.from({ length: MAX_NOTICE_ITEMS + 2 }, (_, at) => `item-${at}`);
    for (const item of many) {
      await invite([bobId], item, "Carol");
      await show("door-stuck", "--item", item);
    }
    const left = many.slice(2).toReversed();
    expect((await items(bob, "guests")).map(([item]) => item)).toEqual(left);
    expect((await items(alice, "door-stuck")).map(([item]) => item)).toEqual(left);
    // One that gave way is shown again as any other is, and the next gives way to it, which the
    // plugin is told.
    expect((await invite([bobId, miraId], "item-0", "Carol")).data).toEqual({ gaveWay: 1 });
    expect((await show("door-stuck", "--item", "item-21")).data).toEqual({ gaveWay: 0 });
    expect((await show("door-stuck", "--item", "item-0")).data).toEqual({ gaveWay: 1 });
    expect((await items(bob, "guests")).map(([item]) => item)).toEqual([
      "item-0",
      ...left.slice(0, -1),
    ]);
    await clear("guests");
    await clear("door-stuck");
  });

  it("gives way to none whose time is up as it is shown", async () => {
    const past = ["--until", "2026-01-01T00:00:00Z"];
    for (const item of ["lunch", "dinner"]) {
      await invite([bobId], item, "Carol", "--occasion", "stays");
      await show("door-stuck", "--item", item);
    }
    for (let at = 0; at < MAX_NOTICE_ITEMS; at += 1) {
      const gone = [
        await invite([bobId], `gone-${at}`, "Carol", ...past),
        await show("door-stuck", "--item", `gone-${at}`, ...past),
      ];
      expect(gone.map(({ data }) => data)).toEqual([{ gaveWay: 0 }, { gaveWay: 0 }]);
    }
    const names = async () => [
      (await items(bob, "guests")).map(([item]) => item),
      (await items(alice, "door-stuck")).map(([item]) => item),
    ];
    expect(await names()).toEqual([
      ["dinner", "lunch"],
      ["dinner", "lunch"],
    ]);
    // One whose time was up, shown for longer, is the last that was shown again.
    await invite([bobId], "gone-0", "Carol");
    await show("door-stuck", "--item", "gone-0");
    expect(await names()).toEqual([
      ["gone-0", "dinner", "lunch"],
      ["gone-0", "dinner", "lunch"],
    ]);
    // Those whose time is up keep nobody from being told of the others.
    later += 2 * DAY;
    const ofDoor = async () => (await told(alice)).filter((one) => one.notice === "door-stuck");
    const before = (await ofDoor()).length;
    await tell(later);
    expect(await ofDoor()).toHaveLength(before + 1);
    await clear("guests");
    await clear("door-stuck");
  });

  it("is read once all it told of is over, where that is said of two at once", async () => {
    const ref = await refOf("guests");
    for (let round = 0; round < 5; round += 1) {
      later += 2 * DAY;
      const two = [`left-${round}`, `right-${round}`];
      for (const item of two) {
        await invite([bobId], item, "Carol");
      }
      expect(await tell(later)).toBe(1);
      expect((await ofGuests(bob))[0]?.read).toBe(false);
      await Promise.all(
        two.map((item) =>
          takeNoticeBack(h.database, ref, [bobId], "clearedAt", { item }, new Date()),
        ),
      );
      expect((await ofGuests(bob))[0]?.read).toBe(true);
    }
  });

  it("is told once of each, however often a plugin shows more than stand at once", async () => {
    later += 2 * DAY;
    const ref = await refOf("guests");
    const said = { occasion: "", values: { host: "Carol", count: 1 } };
    const all = Array.from({ length: 310 }, (_, at) => `every-${at}`);
    for (const told of [1, 0]) {
      for (const item of all) {
        await showNoticeTo(h.database, ref, item, [bobId], said, new Date());
      }
      expect(await tell(later)).toBe(told);
      later += DAY;
    }
    // Those that only gave way are none that is kept.
    const kept = await rowsOf(ref);
    expect(kept.length).toBeLessThan(all.length);
    expect(kept).toEqual(expect.arrayContaining(all.slice(-MAX_NOTICE_ITEMS)));
    await clear("guests");
    // Six hundred transactions one after another, each a dozen questions to the database: half a
    // second each on a machine that does all its other work beside them.
  }, 600_000);

  it("keeps of what is over the last of it alone, what they closed apart from the rest", async () => {
    const ref = await refOf("guests");
    await drizzleOf(h.database).delete(pluginNotices).where(eq(pluginNotices.personId, bobId));
    const { workspaceId } = ref;
    const at = (minutes: number) => new Date(Date.now() - DAY + minutes * MINUTE);
    const row = { workspaceId, pluginKey: "club", notice: "guests", personId: bobId };
    const said = { values: { host: "Carol", count: 1 } };
    const rows = (name: string, marks: (at: Date) => object) =>
      Array.from({ length: 150 }, (_, one) => ({
        ...{ ...row, item: `${name}-${one}`, said, shownAt: at(one), ...marks(at(one)) },
      }));
    await drizzleOf(h.database)
      .insert(pluginNotices)
      .values([
        ...rows("closed", (closedAt) => ({ closedAt })),
        ...rows("told", (clearedAt) => ({ clearedAt, toldEventId: 1, toldAt: clearedAt })),
        ...rows("gave", (clearedAt) => ({ clearedAt })),
        { ...row, item: "stands", said, shownAt: at(0) },
      ]);
    await tell(later);
    const kept = await rowsOf(ref);
    const last = (name: string) => Array.from({ length: 100 }, (_, one) => `${name}-${one + 50}`);
    expect(kept.toSorted()).toEqual([...last("closed"), ...last("told"), "stands"].toSorted());
    // What was closed lately stays closed.
    await invite([bobId], "closed-140", "Carol");
    expect((await items(bob, "guests")).map(([item]) => item)).toEqual(["stands"]);
    await clear("guests");
  });

  it("puts a value on one line and cuts a long one, so that nobody's words are in its way", async () => {
    await invite([bobId], "long", `Carol   and ${"others ".repeat(40)}`);
    const [[, about = ""] = []] = await items(bob, "guests");
    expect(about).toMatch(/^Carol and others others .*… asked 1 to come\.$/);
    expect(about.length).toBeLessThanOrEqual(MAX_NOTICE_VALUE_LENGTH + " asked 1 to come.".length);
    // One that says nothing, a title left empty say, is in nobody's way either.
    await invite([bobId], "long", " \u200b ");
    expect(await items(bob, "guests")).toEqual([["long", "… asked 1 to come."]]);
    await clear("guests");
  });
});
