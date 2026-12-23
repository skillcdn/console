import { describe, expect, it } from "vitest";
import { ApiError } from "./client.js";
import {
  createKeeper,
  KEPT_AGAIN_MS,
  KEPT_GIVEN_UP_BEATS,
  KEPT_GREETED_MS,
  KEPT_PACE_MS,
  KEPT_RETRY_MS,
  KEPT_SELDOM_BEATS,
  KEPT_SETTLE_MS,
  KEPT_STALE_READ_MS,
  type Keeper,
  type KeptOptions,
} from "./kept.js";
import { createStage, settled } from "./testing/stage.js";

/** A clock a test moves, a view it hides and shows, and the keeper on both. */
function stage() {
  const { view, now, later, ...moves } = createStage();
  return { keeper: createKeeper({ view, now, later }), ...moves };
}

/** Something to keep whose reads a test answers one by one, in whatever order it likes. */
function source<T>(): {
  readonly options: KeptOptions<T>;
  readonly taken: T[];
  /** The reads begun and not answered yet, the oldest first. */
  readonly asked: { answer(value: T): void; fail(failure: unknown): void; signal: AbortSignal }[];
  /** How many reads were ever begun. */
  begun(): number;
} {
  const taken: T[] = [];
  const asked: { answer(value: T): void; fail(failure: unknown): void; signal: AbortSignal }[] = [];
  let begun = 0;
  return {
    taken,
    asked,
    begun: () => begun,
    options: {
      read: (signal) =>
        new Promise<T>((resolve, reject) => {
          begun += 1;
          const one = {
            signal,
            answer(value: T) {
              asked.splice(asked.indexOf(one), 1);
              resolve(value);
            },
            fail(failure: unknown) {
              asked.splice(asked.indexOf(one), 1);
              reject(failure);
            },
          };
          asked.push(one);
        }),
      take: (answer) => {
        taken.push(answer);
      },
    },
  };
}

/** Keeps a source and reads it once, so that it holds an answer. */
async function held<T>(keeper: Keeper, from: ReturnType<typeof source<T>>, first: T) {
  const kept = keeper.keep(from.options);
  const read = kept.again();
  from.asked[0]?.answer(first);
  await read;
  return kept;
}

describe("what the pages keep current (ADR-0304)", () => {
  it("is read when it is asked for, and with every beat from its first answer on", async () => {
    const { keeper, pass } = stage();
    const count = source<number>();
    const kept = keeper.keep(count.options);
    // Nothing reads what was never asked for: no beat, no write.
    keeper.wrote({ path: "/api/v1/projects/web/decisions/d1/answer" });
    await pass(KEPT_AGAIN_MS * 2);
    expect(count.begun()).toBe(0);

    const read = kept.again();
    expect(count.begun()).toBe(1);
    count.asked[0]?.answer(1);
    await read;
    expect(count.taken).toEqual([1]);

    await pass(KEPT_AGAIN_MS);
    expect(count.begun()).toBe(2);
    count.asked[0]?.answer(0);
    await settled();
    expect(count.taken).toEqual([1, 0]);
    await pass(KEPT_AGAIN_MS);
    expect(count.begun()).toBe(3);
  });

  it("has one read under way at a time, so that no answer arrives after a newer one", async () => {
    const { keeper, pass } = stage();
    const count = source<string>();
    const kept = keeper.keep(count.options);
    const first = kept.again();
    // Asked again twice while the first is on its way: one read follows it, not two beside it.
    let second = false;
    const again = kept.again().then(() => {
      second = true;
    });
    void kept.again();
    expect(count.begun()).toBe(1);
    count.asked[0]?.answer("older");
    await first;
    // Whoever asked while it was on its way waits for the read that began after they asked,
    // which begins a moment after the first ended.
    expect(second).toBe(false);
    expect(count.begun()).toBe(1);
    await pass(KEPT_SETTLE_MS);
    expect(count.begun()).toBe(2);
    count.asked[0]?.answer("newer");
    await again;
    expect(count.taken).toEqual(["older", "newer"]);
    expect(count.begun()).toBe(2);
  });

  it("gives up a read asked for before a write was answered, and does not wait for it to read again", async () => {
    const { keeper, pass } = stage();
    const count = source<number>();
    const kept = await held(keeper, count, 1);
    // A read is on its way when the person hands their decision on in this window.
    let done = false;
    const read = kept.again().then(() => {
      done = true;
    });
    const older = count.asked[0];
    keeper.wrote({ path: "/api/v1/projects/web/decisions/d1/address" });
    expect(older?.signal.aborted).toBe(true);
    // The read asked for after the write begins while the older one is still on its way,
    // however slow that is, and is what the page shows.
    await pass(KEPT_SETTLE_MS);
    expect(count.begun()).toBe(3);
    count.asked[1]?.answer(0);
    await read;
    expect(done).toBe(true);
    expect(count.taken).toEqual([1, 0]);
    // The older one answers what was so before the write, late: it is not taken.
    older?.answer(1);
    await settled();
    expect(count.taken).toEqual([1, 0]);
    expect(count.begun()).toBe(3);
  });

  it("reads again a first read a write overtook, for whoever waits for it", async () => {
    const { keeper, pass } = stage();
    const count = source<number>();
    const kept = keeper.keep(count.options);
    const read = kept.again();
    keeper.wrote({ path: "/api/v1/me" });
    await pass(KEPT_SETTLE_MS);
    expect(count.begun()).toBe(2);
    count.asked[1]?.answer(2);
    await read;
    expect(count.taken).toEqual([2]);
  });

  it("lets a read land in a run of writes: after two given up in a row the next ends, and one more follows", async () => {
    const { keeper, pass } = stage();
    const count = source<number>();
    const kept = await held(keeper, count, 1);
    const write = { path: "/api/v1/plugins/leave/commands/ask" };
    // Writes come closer together than a read takes, as a plugin's page sends them.
    keeper.wrote(write);
    await pass(KEPT_SETTLE_MS);
    expect(count.begun()).toBe(2);
    // An action waits for what its write changed to be shown.
    let done = false;
    const shown = kept.again().then(() => {
      done = true;
    });
    keeper.wrote(write);
    expect(count.asked.at(-1)?.signal.aborted).toBe(true);
    await pass(KEPT_SETTLE_MS);
    expect(count.begun()).toBe(3);
    keeper.wrote(write);
    expect(count.asked.at(-1)?.signal.aborted).toBe(true);
    await pass(KEPT_SETTLE_MS);
    expect(count.begun()).toBe(4);
    // The third write in a row: the read under way is left to end, or none ever would.
    const fourth = count.asked.at(-1);
    keeper.wrote(write);
    keeper.wrote(write);
    expect(fourth?.signal.aborted).toBe(false);
    await pass(KEPT_SETTLE_MS * 4);
    expect(count.begun()).toBe(4);
    fourth?.answer(2);
    await shown;
    expect(done).toBe(true);
    expect(count.taken).toEqual([1, 2]);
    // What it answered may be of before the last write: one more read follows, a moment later.
    await pass(KEPT_SETTLE_MS);
    expect(count.begun()).toBe(5);
    // And a write gives that one up again, as it does where writes are few.
    keeper.wrote(write);
    expect(count.asked.at(-1)?.signal.aborted).toBe(true);
    await pass(KEPT_SETTLE_MS);
    expect(count.begun()).toBe(6);
    count.asked.at(-1)?.answer(3);
    await settled();
    expect(count.taken).toEqual([1, 2, 3]);
  });

  it("reads everything a write may have changed at one moment, once for writes that come together", async () => {
    const { keeper, pass } = stage();
    const count = source<number>();
    const list = source<readonly string[]>();
    const people = source<readonly string[]>();
    await held(keeper, count, 1);
    await held(keeper, list, ["d1"]);
    const others = keeper.keep({
      ...people.options,
      after: (write) => !write.path.includes("/decisions/"),
    });
    const first = others.again();
    people.asked[0]?.answer(["ana"]);
    await first;

    keeper.wrote({ path: "/api/v1/projects/web/decisions/d1/address" });
    keeper.wrote({ path: "/api/v1/projects/web/decisions/d2/address" });
    expect(count.begun()).toBe(1);
    await pass(KEPT_SETTLE_MS);
    // The tab's count and the page's list are asked for in one breath, each once.
    expect(count.begun()).toBe(2);
    expect(list.begun()).toBe(2);
    // And what a decision handed on cannot have changed is left as it is.
    expect(people.begun()).toBe(1);
    count.asked[0]?.answer(0);
    list.asked[0]?.answer([]);
    await settled();
    expect(count.taken).toEqual([1, 0]);
    expect(list.taken).toEqual([["d1"], []]);
    await pass(KEPT_SETTLE_MS * 4);
    expect(count.begun()).toBe(2);
  });

  it("leaves alone what a write could not have changed", async () => {
    const { keeper, pass } = stage();
    const people = source<readonly string[]>();
    const kept = keeper.keep({
      ...people.options,
      again: "seldom",
      after: (write) => !write.path.startsWith("/api/v1/projects/web/tasks"),
    });
    const first = kept.again();
    people.asked[0]?.answer(["ana"]);
    await first;
    keeper.wrote({ path: "/api/v1/projects/web/tasks/7" });
    await pass(KEPT_SETTLE_MS);
    expect(people.begun()).toBe(1);
    keeper.wrote({ path: "/api/v1/people/p1" });
    await pass(KEPT_SETTLE_MS);
    expect(people.begun()).toBe(2);
  });

  it("tries a read that failed again, later each time, and keeps what it showed meanwhile", async () => {
    const { keeper, pass } = stage();
    const count = source<number>();
    await held(keeper, count, 1);
    // The person hands the decision on, and the read after it fails.
    keeper.wrote({ path: "/api/v1/projects/web/decisions/d1/address" });
    await pass(KEPT_SETTLE_MS);
    count.asked[0]?.fail(new Error("unreachable"));
    await settled();
    expect(count.taken).toEqual([1]);
    expect(count.begun()).toBe(2);
    // Not left at one for good: asked again after a moment, then after twice as long.
    await pass(KEPT_RETRY_MS - 1);
    expect(count.begun()).toBe(2);
    await pass(1);
    expect(count.begun()).toBe(3);
    count.asked[0]?.fail(new Error("unreachable"));
    await settled();
    await pass(KEPT_RETRY_MS * 2 - 1);
    expect(count.begun()).toBe(3);
    await pass(1);
    expect(count.begun()).toBe(4);
    count.asked[0]?.answer(0);
    await settled();
    expect(count.taken).toEqual([1, 0]);
    // And from there with the beat, as before.
    await pass(KEPT_AGAIN_MS);
    expect(count.begun()).toBe(5);
  });

  it("refuses a first read that failed to whoever asked, and tries it again by itself", async () => {
    const { keeper, pass } = stage();
    const count = source<number>();
    const kept = keeper.keep(count.options);
    const read = kept.again();
    const failure = new Error("unreachable");
    count.asked[0]?.fail(failure);
    // The page is told, and says so.
    await expect(read).rejects.toBe(failure);
    // And is not left so until it is opened again: tried after a moment, then after twice as
    // long, as a read that failed after an answer is.
    await pass(KEPT_RETRY_MS - 1);
    expect(count.begun()).toBe(1);
    await pass(1);
    expect(count.begun()).toBe(2);
    count.asked[0]?.fail(failure);
    await settled();
    await pass(KEPT_RETRY_MS * 2 - 1);
    expect(count.begun()).toBe(2);
    await pass(1);
    expect(count.begun()).toBe(3);
    count.asked[0]?.answer(2);
    await settled();
    expect(count.taken).toEqual([2]);
    // Kept from then on, with the beat.
    await pass(KEPT_AGAIN_MS);
    expect(count.begun()).toBe(4);
  });

  it("reads what never answered after a write and when the window comes back, as it reads the rest", async () => {
    const { keeper, pass, hide, show } = stage();
    const count = source<number>();
    const kept = keeper.keep(count.options);
    kept.again().catch(() => undefined);
    count.asked[0]?.fail(new Error("unreachable"));
    await settled();
    // The person acts in the window: read a moment later, the try that waited called off.
    keeper.wrote({ path: "/api/v1/projects/web/decisions/d1/answer" });
    await pass(KEPT_SETTLE_MS);
    expect(count.begun()).toBe(2);
    count.asked[0]?.fail(new Error("unreachable"));
    await settled();
    // Out of view nothing is tried, and it is owed for the return.
    hide();
    await pass(KEPT_AGAIN_MS * 2);
    expect(count.begun()).toBe(2);
    await show();
    expect(count.begun()).toBe(3);
    count.asked[0]?.answer(1);
    await settled();
    expect(count.taken).toEqual([1]);
  });

  it("asks one beat apart at most for what keeps failing, the beat and the try never both", async () => {
    const { keeper, pass } = stage();
    const count = source<number>();
    const kept = keeper.keep(count.options);
    kept.again().catch(() => undefined);
    const failing = async () => {
      count.asked[0]?.fail(new Error("unreachable"));
      await settled();
    };
    await failing();
    // Two seconds, four, eight, sixteen, then the beat's half minute: five tries in the first minute.
    for (const wait of [1, 2, 4, 8, 15]) {
      await pass(KEPT_RETRY_MS * wait);
      await failing();
    }
    expect(count.begun()).toBe(6);
    // From there one read a beat, though the beat and the try both come round.
    for (let beats = 1; beats <= 4; beats += 1) {
      await pass(KEPT_AGAIN_MS);
      await failing();
    }
    expect(count.begun()).toBe(10);
  });

  it("refuses a first read the console refused for good, and asks again every few minutes", async () => {
    const { keeper, pass } = stage();
    const plate = source<string>();
    const kept = keeper.keep(plate.options);
    const read = kept.again();
    const refusal = new ApiError(403, "auth.forbidden", "Not the asker's.");
    plate.asked[0]?.fail(refusal);
    await expect(read).rejects.toBe(refusal);
    await pass(KEPT_AGAIN_MS * (KEPT_SELDOM_BEATS - 1));
    expect(plate.begun()).toBe(1);
    await pass(KEPT_AGAIN_MS);
    expect(plate.begun()).toBe(2);
    // Theirs again: shown, and read with every beat.
    plate.asked[0]?.answer("a week");
    await settled();
    expect(plate.taken).toEqual(["a week"]);
    await pass(KEPT_AGAIN_MS);
    expect(plate.begun()).toBe(3);
  });

  it("tries nothing for what was let be after its first read failed", async () => {
    const { keeper, pass, hide, show } = stage();
    const count = source<number>();
    const kept = keeper.keep(count.options);
    kept.again().catch(() => undefined);
    count.asked[0]?.fail(new Error("unreachable"));
    await settled();
    // The page that asked says so and offers to ask again: nothing reads behind it.
    kept.rest();
    keeper.wrote({ path: "/api/v1/me" });
    await pass(KEPT_AGAIN_MS * 3);
    hide();
    await show();
    expect(count.begun()).toBe(1);
  });

  it("gives up a first read that does not end, and tries it again", async () => {
    const { keeper, pass } = stage();
    const count = source<number>();
    const kept = keeper.keep(count.options);
    const read = kept.again();
    read.catch(() => undefined);
    const stuck = count.asked[0];
    await pass(KEPT_AGAIN_MS * KEPT_GIVEN_UP_BEATS);
    expect(stuck?.signal.aborted).toBe(true);
    await expect(read).rejects.toThrow("The read did not end.");
    await pass(KEPT_RETRY_MS);
    expect(count.begun()).toBe(2);
    count.asked.at(-1)?.answer(1);
    await settled();
    expect(count.taken).toEqual([1]);
  });

  it("does not ask again with every beat for what the console refused for good", async () => {
    const { keeper, pass } = stage();
    const plate = source<string>();
    await held(keeper, plate, "a week");
    await pass(KEPT_AGAIN_MS);
    expect(plate.begun()).toBe(2);
    // The plate is no longer the asker's to see: asked a moment later, the answer is the same.
    plate.asked[0]?.fail(new ApiError(403, "auth.forbidden", "Not the asker's."));
    await settled();
    await pass(KEPT_AGAIN_MS * (KEPT_SELDOM_BEATS - 1));
    expect(plate.begun()).toBe(2);
    // Every few minutes all the same: it may be theirs again.
    await pass(KEPT_AGAIN_MS);
    expect(plate.begun()).toBe(3);
    plate.asked[0]?.fail(new ApiError(404, "not_found", "Not there."));
    await settled();
    await pass(KEPT_AGAIN_MS);
    expect(plate.begun()).toBe(3);
    // A write of the window may have changed it: read after it, once.
    keeper.wrote({ path: "/api/v1/people/p1" });
    await pass(KEPT_SETTLE_MS);
    expect(plate.begun()).toBe(4);
    // Answered again, it is read with every beat as before.
    plate.asked[0]?.answer("another week");
    await settled();
    expect(plate.taken).toEqual(["a week", "another week"]);
    await pass(KEPT_AGAIN_MS);
    expect(plate.begun()).toBe(5);
    // A refusal that passes, a console that is overloaded, is tried again as before.
    plate.asked[0]?.fail(new ApiError(503, "internal", "Overloaded."));
    await settled();
    await pass(KEPT_RETRY_MS);
    expect(plate.begun()).toBe(6);
  });

  it("asks no sooner for what is refused because nobody is signed in", async () => {
    const { keeper, pass } = stage();
    const list = source<number>();
    // A page opened in a window whose session ended: every answer is the same until someone
    // signs in, which opens the console anew.
    const kept = keeper.keep(list.options);
    const read = kept.again();
    const refusal = new ApiError(401, "auth.required", "Sign in to continue.");
    list.asked[0]?.fail(refusal);
    await expect(read).rejects.toBe(refusal);
    await pass(KEPT_AGAIN_MS * (KEPT_SELDOM_BEATS - 1));
    expect(list.begun()).toBe(1);
  });

  it("leaves what a stream keeps and the console refused for good until the stream or a write says", async () => {
    const { keeper, pass, hide, show } = stage();
    const board = source<string>();
    const kept = keeper.keep({ ...board.options, again: "asked" });
    const first = kept.again();
    board.asked[0]?.answer("one task");
    await first;
    await pass(KEPT_PACE_MS);
    kept.changed();
    await pass(KEPT_SETTLE_MS);
    // The person was taken out of the project.
    board.asked[0]?.fail(new ApiError(404, "project.not_found", "Not there."));
    await settled();
    await pass(KEPT_AGAIN_MS * KEPT_SELDOM_BEATS * 2);
    hide();
    await pass(KEPT_AGAIN_MS);
    await show();
    expect(board.begun()).toBe(2);
    kept.changed();
    await pass(KEPT_SETTLE_MS);
    expect(board.begun()).toBe(3);
  });

  it("reads nothing out of view, and everything at one moment when the window comes back", async () => {
    const { keeper, pass, hide, show } = stage();
    const count = source<number>();
    const list = source<readonly string[]>();
    const lists = source<string>();
    await held(keeper, count, 1);
    await held(keeper, list, ["d1"]);
    const asked = keeper.keep({ ...lists.options, again: "asked" });
    const first = asked.again();
    lists.asked[0]?.answer("board");
    await first;

    hide();
    // A beat, a write, a change told of: none of them reads while nobody looks.
    await pass(KEPT_AGAIN_MS * 3);
    keeper.wrote({ path: "/api/v1/projects/web/decisions/d1/answer" });
    await pass(KEPT_SETTLE_MS);
    expect([count.begun(), list.begun(), lists.begun()]).toEqual([1, 1, 1]);

    await show();
    // What the beat keeps, and what a write left owed, the board's lists among it.
    expect([count.begun(), list.begun(), lists.begun()]).toEqual([2, 2, 2]);
    count.asked[0]?.answer(0);
    list.asked[0]?.answer([]);
    lists.asked[0]?.answer("board");
    await settled();
    // The beat counts from the return: half a minute later, and not before.
    await pass(KEPT_AGAIN_MS - 1);
    expect(count.begun()).toBe(2);
    await pass(1);
    expect([count.begun(), list.begun(), lists.begun()]).toEqual([3, 3, 2]);
  });

  it("reads what it is asked for even out of view", async () => {
    const { keeper, hide } = stage();
    const count = source<number>();
    hide();
    // A page opened in a window nobody looks at yet still stands when it is looked at.
    const kept = keeper.keep(count.options);
    const read = kept.again();
    expect(count.begun()).toBe(1);
    count.asked[0]?.answer(1);
    await read;
    expect(count.taken).toEqual([1]);
  });

  it("reads what changes seldom every few minutes, and with every beat while a page shows it", async () => {
    const { keeper, pass } = stage();
    const people = source<number>();
    const kept = keeper.keep({ ...people.options, again: "seldom" });
    const first = kept.again();
    people.asked[0]?.answer(1);
    await first;
    for (let beats = 1; beats < KEPT_SELDOM_BEATS; beats += 1) {
      await pass(KEPT_AGAIN_MS);
      expect(people.begun()).toBe(1);
    }
    await pass(KEPT_AGAIN_MS);
    expect(people.begun()).toBe(2);
    people.asked[0]?.answer(2);
    await settled();

    // A page that shows it: read at once, then with every beat.
    const leave = kept.shown();
    expect(people.begun()).toBe(3);
    people.asked[0]?.answer(3);
    await settled();
    await pass(KEPT_AGAIN_MS);
    expect(people.begun()).toBe(4);
    people.asked[0]?.answer(4);
    await settled();
    leave();
    await pass(KEPT_AGAIN_MS * (KEPT_SELDOM_BEATS - 1));
    expect(people.begun()).toBe(4);
    await pass(KEPT_AGAIN_MS);
    expect(people.begun()).toBe(5);
  });

  it("reads what changes seldom when the window comes back, and not at every coming and going", async () => {
    const { keeper, pass, hide, show } = stage();
    const people = source<number>();
    const kept = keeper.keep({ ...people.options, again: "seldom" });
    const first = kept.again();
    people.asked[0]?.answer(1);
    await first;
    // Away for a moment and back, as from one window to the next: it was read just now.
    hide();
    await pass(KEPT_AGAIN_MS - 1);
    await show();
    expect(people.begun()).toBe(1);
    // Away for as long as a beat: read on the way back.
    hide();
    await pass(1);
    await show();
    expect(people.begun()).toBe(2);
    people.asked[0]?.answer(2);
    await settled();
    hide();
    await show();
    expect(people.begun()).toBe(2);
  });

  it("reads what a stream keeps when it is told of a change, and takes the read under way", async () => {
    const { keeper, pass, show } = stage();
    const board = source<string>();
    const kept = keeper.keep({ ...board.options, again: "asked" });
    const first = kept.again();
    board.asked[0]?.answer("one task");
    await first;
    // Neither the beat nor a return reads it.
    await pass(KEPT_AGAIN_MS * KEPT_SELDOM_BEATS);
    await show();
    expect(board.begun()).toBe(1);

    // Several events together are one read.
    kept.changed();
    kept.changed();
    await pass(KEPT_SETTLE_MS);
    expect(board.begun()).toBe(2);
    // Another event while it is on its way: its answer is taken, since it is newer than what is
    // shown and a busy board must not stand still, and one more read follows.
    kept.changed();
    board.asked[0]?.answer("two tasks");
    await settled();
    expect(board.taken).toEqual(["one task", "two tasks"]);
    // Never back to back: the one more begins as long after as its pace says, with whatever
    // else came by then.
    expect(board.begun()).toBe(2);
    kept.changed();
    await pass(KEPT_PACE_MS - 1);
    expect(board.begun()).toBe(2);
    await pass(1);
    expect(board.begun()).toBe(3);
    board.asked[0]?.answer("three tasks");
    await settled();
    expect(board.taken).toEqual(["one task", "two tasks", "three tasks"]);
    await pass(KEPT_PACE_MS * 4);
    expect(board.begun()).toBe(3);
  });

  it("waits out the pause after a read that failed, however much is said meanwhile", async () => {
    const { keeper, pass } = stage();
    const board = source<string>();
    const kept = keeper.keep({ ...board.options, again: "asked" });
    const first = kept.again();
    board.asked[0]?.answer("one task");
    await first;
    await pass(KEPT_PACE_MS);
    kept.changed();
    await pass(KEPT_SETTLE_MS);
    expect(board.begun()).toBe(2);
    // The stream says more while the read is on its way, and the console refuses the read as
    // one that is overloaded does.
    kept.changed();
    board.asked[0]?.fail(new Error("overloaded"));
    await settled();
    // The read that was wanted waits as a try after a failure does, not a moment.
    await pass(KEPT_SETTLE_MS * 2);
    expect(board.begun()).toBe(2);
    // Nor does what the stream says during the pause cut it short.
    kept.changed();
    await pass(KEPT_SETTLE_MS * 2);
    expect(board.begun()).toBe(2);
    await pass(KEPT_RETRY_MS - KEPT_SETTLE_MS * 4);
    expect(board.begun()).toBe(3);
    // And the pause grows where it fails again, as it does with nothing said.
    kept.changed();
    board.asked[0]?.fail(new Error("overloaded"));
    await settled();
    await pass(KEPT_RETRY_MS * 2 - 1);
    expect(board.begun()).toBe(3);
    await pass(1);
    expect(board.begun()).toBe(4);
    board.asked[0]?.answer("two tasks");
    await settled();
    expect(board.taken).toEqual(["one task", "two tasks"]);
  });

  it("reads at once for a write of the window and for whoever asks, pause or not", async () => {
    const { keeper, pass } = stage();
    const count = source<number>();
    const kept = await held(keeper, count, 1);
    await pass(KEPT_AGAIN_MS);
    count.asked[0]?.fail(new Error("unreachable"));
    await settled();
    expect(count.begun()).toBe(2);
    // The person acts: what they did is read after, a moment later, and the try that waited is
    // called off, so that it is read once.
    keeper.wrote({ path: "/api/v1/me" });
    await pass(KEPT_SETTLE_MS);
    expect(count.begun()).toBe(3);
    count.asked[0]?.fail(new Error("unreachable"));
    await settled();
    const asked = kept.again();
    expect(count.begun()).toBe(4);
    count.asked[0]?.answer(2);
    await asked;
    await pass(KEPT_RETRY_MS * 4);
    expect(count.begun()).toBe(4);
  });

  it("lets something be: the read under way is given up and nothing reads it again", async () => {
    const { keeper, pass } = stage();
    const count = source<number>();
    const kept = await held(keeper, count, 1);
    let done = false;
    const read = kept.again().then(() => {
      done = true;
    });
    const under = count.asked[0];
    kept.rest();
    await read;
    expect(done).toBe(true);
    expect(under?.signal.aborted).toBe(true);
    // An answer that arrives all the same is nobody's.
    under?.answer(5);
    await settled();
    expect(count.taken).toEqual([1]);
    keeper.wrote({ path: "/api/v1/me" });
    await pass(KEPT_AGAIN_MS * 2);
    expect(count.begun()).toBe(2);
  });

  it("lets everything be at once, a page's own piece with the rest, until each is asked for again", async () => {
    const { keeper, pass, hide, show } = stage();
    const count = source<number>();
    const list = source<readonly string[]>();
    await held(keeper, count, 1);
    const page = await held(keeper, list, ["d1"]);
    await pass(KEPT_AGAIN_MS);
    const under = list.asked[0];
    // Whoever the pages were shown to is signed in no more.
    keeper.rest();
    expect(under?.signal.aborted).toBe(true);
    under?.answer(["of the person before"]);
    await settled();
    expect(list.taken).toEqual([["d1"]]);
    keeper.wrote({ path: "/api/v1/me" });
    await pass(KEPT_AGAIN_MS * 2);
    hide();
    await show();
    expect([count.begun(), list.begun()]).toEqual([2, 2]);
    // A page that opens anew asks, and is kept from there.
    const again = page.again();
    list.asked.at(-1)?.answer([]);
    await again;
    await pass(KEPT_AGAIN_MS);
    expect([count.begun(), list.begun()]).toEqual([2, 4]);
  });

  it("goes on where what takes an answer throws: whoever asked is refused with it, and the beat reads again", async () => {
    const { keeper, pass } = stage();
    const count = source<number>();
    const thrown = new Error("a page of another's making");
    let throwing = true;
    const taken: number[] = [];
    const kept = keeper.keep<number>({
      read: count.options.read,
      take: (answer) => {
        if (throwing) {
          throw thrown;
        }
        taken.push(answer);
      },
    });
    const read = kept.again();
    count.asked[0]?.answer(1);
    // Whoever asked is answered, with what was thrown, and nothing is left unanswered.
    await expect(read).rejects.toBe(thrown);
    // The answer came, so nothing is tried again sooner: the beat reads it as it reads the rest.
    await pass(KEPT_AGAIN_MS - 1);
    expect(count.begun()).toBe(1);
    await pass(1);
    expect(count.begun()).toBe(2);
    throwing = false;
    count.asked[0]?.answer(2);
    await settled();
    expect(taken).toEqual([2]);
  });

  it("takes a write to have changed what an `after` that throws cannot say", async () => {
    const { keeper, pass } = stage();
    const count = source<number>();
    const other = source<number>();
    const kept = keeper.keep({
      ...count.options,
      after: () => {
        throw new Error("a page of another's making");
      },
    });
    const first = kept.again();
    count.asked[0]?.answer(1);
    await first;
    await held(keeper, other, 1);
    // Neither the write nor what else is kept is broken by it.
    expect(() => keeper.wrote({ path: "/api/v1/people/p1" })).not.toThrow();
    await pass(KEPT_SETTLE_MS);
    expect(count.begun()).toBe(2);
    expect(other.begun()).toBe(2);
  });

  it("gives up a read that does not end, so that it holds nothing up for good", async () => {
    const { keeper, pass } = stage();
    const count = source<number>();
    await held(keeper, count, 1);
    await pass(KEPT_AGAIN_MS);
    expect(count.begun()).toBe(2);
    const stuck = count.asked[0];
    await pass(KEPT_AGAIN_MS * KEPT_GIVEN_UP_BEATS);
    expect(stuck?.signal.aborted).toBe(true);
    // Tried again as a read that failed is.
    await pass(KEPT_RETRY_MS);
    expect(count.begun()).toBe(3);
    count.asked.at(-1)?.answer(0);
    await settled();
    expect(count.taken).toEqual([1, 0]);
    // What the one given up answers at last is not taken.
    stuck?.answer(7);
    await settled();
    expect(count.taken).toEqual([1, 0]);
  });
});

/** A piece whose every read is answered at once, and how often it was read. */
function quick(options: Partial<KeptOptions<number>> = {}) {
  let read = 0;
  return {
    options: {
      read: async () => {
        read += 1;
        return read;
      },
      take: () => undefined,
      ...options,
    } satisfies KeptOptions<number>,
    read: () => read,
  };
}

describe("what is told of by name (ADR-0316)", () => {
  it("is read at once at the first word, and no more often than its pace however much is said", async () => {
    const { keeper, pass } = stage();
    const board = quick({ again: "told", on: ["project:web"] });
    const plate = quick({ again: "told", shownOn: ["project:"] });
    await keeper.keep(board.options).again();
    const plated = keeper.keep(plate.options);
    await plated.again();
    keeper.live(true);
    plated.shown();
    await pass(60_000);
    expect([board.read(), plate.read()]).toEqual([1, 2]);
    keeper.told(["project:web"]);
    await pass(KEPT_SETTLE_MS);
    expect([board.read(), plate.read()]).toEqual([2, 3]);
    // A busy minute: ten words a second.
    for (let word = 0; word < 600; word += 1) {
      keeper.told(["project:web"]);
      await pass(100);
    }
    expect(board.read()).toBeLessThanOrEqual(2 + 60_000 / KEPT_PACE_MS);
    expect(board.read()).toBeGreaterThanOrEqual(60_000 / KEPT_PACE_MS);
    expect(plate.read()).toBeLessThanOrEqual(3 + 60_000 / KEPT_AGAIN_MS);
    // The last word is not lost to the pace: a word soon after a read is one more, later.
    await pass(KEPT_PACE_MS * 2);
    const before = board.read();
    keeper.told(["project:web"]);
    await pass(KEPT_SETTLE_MS * 2);
    keeper.told(["project:web"]);
    await pass(KEPT_SETTLE_MS);
    expect(board.read()).toBe(before + 1);
    await pass(KEPT_PACE_MS * 3);
    expect(board.read()).toBe(before + 2);
  });

  it("waits no longer than its pace where the clock was set back since its last read", async () => {
    const { view, now, later, pass } = createStage();
    let moved = 0;
    const keeper = createKeeper({ view, now: () => now() + moved, later });
    const board = quick({ again: "told", on: ["project:web"] });
    await keeper.keep(board.options).again();
    keeper.live(true);
    moved = -120_000;
    keeper.told(["project:web"]);
    await pass(KEPT_PACE_MS);
    expect(board.read()).toBe(2);
  });

  it("is told of a little of it while a page shows it alone, and read at once for the rest", async () => {
    const { keeper, pass } = stage();
    const plate = quick({ again: "told", on: ["me"], shownOn: ["project:"] });
    const kept = keeper.keep(plate.options);
    await kept.again();
    keeper.live(true);
    await pass(KEPT_AGAIN_MS);
    // Nobody looks at what a project of theirs counts: what a board says is nothing to it.
    keeper.told(["project:web"]);
    await pass(KEPT_AGAIN_MS * 2);
    expect(plate.read()).toBe(1);
    // It opens, and is read for what it was not told of.
    const leave = kept.shown();
    await settled();
    expect(plate.read()).toBe(2);
    await pass(KEPT_PACE_MS);
    keeper.told(["project:web"]);
    await pass(KEPT_PACE_MS * 2);
    expect(plate.read()).toBe(2);
    // A word of what it is about does not wait for the one of a little.
    keeper.told(["me"]);
    await pass(KEPT_SETTLE_MS);
    expect(plate.read()).toBe(3);
    await pass(KEPT_AGAIN_MS);
    expect(plate.read()).toBe(3);
    keeper.told(["project:web"]);
    await pass(KEPT_SETTLE_MS);
    expect(plate.read()).toBe(4);
    leave();
    keeper.told(["project:web"]);
    await pass(KEPT_AGAIN_MS * 2);
    expect(plate.read()).toBe(4);
  });

  it("says of every read that failed what it failed with, whoever asked for it", async () => {
    const { keeper, pass } = stage();
    const said: unknown[] = [];
    const list = source<number>();
    const kept = keeper.keep({
      ...list.options,
      again: "told",
      on: ["project:web"],
      failed: (failure) => {
        said.push(failure);
        throw new Error("The page broke.");
      },
    });
    const first = kept.again();
    list.asked[0]?.answer(1);
    await first;
    keeper.live(true);
    await pass(KEPT_PACE_MS);
    keeper.told(["project:web"]);
    await pass(KEPT_SETTLE_MS);
    const gone = new ApiError(404, "project.unknown", "No such project.");
    list.asked[0]?.fail(gone);
    await settled();
    expect(said).toEqual([gone]);
    // What told of it broke, and the keeper goes on: it may be the reader's again.
    await pass(KEPT_PACE_MS);
    keeper.told(["project:web"]);
    await pass(KEPT_SETTLE_MS);
    list.asked[0]?.answer(2);
    await settled();
    expect([said.length, list.taken]).toEqual([1, [1, 2]]);
  });

  it("is read at once after a write of the window, whatever its pace", async () => {
    const { keeper, pass } = stage();
    const board = quick({ again: "told", on: ["project:web"] });
    await keeper.keep(board.options).again();
    keeper.live(true);
    keeper.told(["project:web"]);
    await pass(KEPT_SETTLE_MS);
    // Read a moment ago: what others did waits, what this window did does not.
    expect(board.read()).toBe(1);
    keeper.wrote({ path: "/api/v1/projects/web/tasks/7" });
    await pass(KEPT_SETTLE_MS);
    expect(board.read()).toBe(2);
    // And the read that waited for its pace is no second one.
    await pass(KEPT_PACE_MS * 2);
    expect(board.read()).toBe(2);
  });

  it.each<[readonly string[], string, boolean]>([
    [["me"], "me", true],
    [["me"], "tokens", false],
    [["project:web"], "project:web", true],
    [["project:web"], "project:web2", false],
    // A list across the projects, and a word that says of every account at once.
    [["project:"], "project:web", true],
    [["agent:mira"], "agent:", true],
    [["agent:mira", "agents"], "agents", true],
    [["project:"], "projects", false],
  ])("kept on %j hears %s: %s", async (on, name, hears) => {
    const { keeper, pass } = stage();
    const piece = quick({ again: "told", on });
    await keeper.keep(piece.options).again();
    keeper.live(true);
    await pass(KEPT_PACE_MS);
    keeper.told([name]);
    await pass(KEPT_SETTLE_MS);
    expect(piece.read()).toBe(hears ? 2 : 1);
    // And anything may have changed where so much did that it was not named.
    await pass(KEPT_PACE_MS);
    keeper.told([], true);
    await pass(KEPT_SETTLE_MS);
    expect(piece.read()).toBe(hears ? 3 : 2);
  });

  it.each<[KeptOptions<number>["again"], readonly string[] | undefined, boolean, string, number]>([
    // How often in five minutes: `live` hears the names, `people` is a name it is not told.
    ["told", ["me"], false, "live", 1],
    ["told", ["me"], false, "away", 10],
    ["told", ["people"], false, "live", 10],
    ["seldom", ["projects"], false, "live", 1],
    ["seldom", ["projects"], false, "away", 1],
    ["seldom", ["projects"], true, "live", 1],
    ["seldom", ["projects"], true, "away", 10],
    ["seldom", ["people"], true, "live", 10],
    // What nobody tells of is read as it always was, whether or not the window hears names.
    ["often", ["agent:mira"], false, "live", 10],
    [undefined, undefined, false, "live", 10],
    ["seldom", undefined, true, "live", 10],
    ["asked", undefined, false, "live", 0],
  ])(
    "read %s, on %j, shown %s, the stream %s: %i times in five minutes",
    async (again, on, shown, stream, times) => {
      const { keeper, pass } = stage();
      const piece = quick({ again, on });
      const kept = keeper.keep(piece.options);
      await kept.again();
      keeper.live(stream === "live", ["people"]);
      if (shown) {
        kept.shown();
        await pass(0);
      }
      const before = piece.read();
      await pass(KEPT_AGAIN_MS * KEPT_SELDOM_BEATS);
      expect(piece.read() - before).toBe(times);
    },
  );

  it("is read when the window comes back where it was named, and left as it is where it was not", async () => {
    const { keeper, pass, hide, show } = stage();
    const named = quick({ again: "told", on: ["project:web"] });
    const unnamed = quick({ again: "told", on: ["me"] });
    const nobodys = quick();
    for (const piece of [named, unnamed, nobodys]) {
      await keeper.keep(piece.options).again();
    }
    keeper.live(true);
    hide();
    await pass(KEPT_PACE_MS);
    // The stream is let go of a while after the window went out of view: until then it is owed.
    keeper.told(["project:web"]);
    await pass(KEPT_AGAIN_MS);
    expect([named.read(), unnamed.read(), nobodys.read()]).toEqual([1, 1, 1]);
    keeper.live(false);
    await pass(KEPT_AGAIN_MS * 20);
    await show();
    expect([named.read(), unnamed.read(), nobodys.read()]).toEqual([2, 1, 2]);
    // The stream is back in time, and names what changed while there was none.
    await pass(KEPT_GREETED_MS / 2);
    keeper.live(true);
    keeper.told([]);
    await pass(KEPT_GREETED_MS);
    expect([named.read(), unnamed.read()]).toEqual([2, 1]);
  });

  it("is read when the window comes back where the stream does not", async () => {
    const { keeper, pass, hide, show } = stage();
    const piece = quick({ again: "told", on: ["me"] });
    const list = quick({ again: "seldom", on: ["projects"] });
    await keeper.keep(piece.options).again();
    await keeper.keep(list.options).again();
    keeper.live(true);
    hide();
    await pass(KEPT_AGAIN_MS);
    keeper.live(false);
    await show();
    expect([piece.read(), list.read()]).toEqual([1, 1]);
    await pass(KEPT_GREETED_MS);
    expect([piece.read(), list.read()]).toEqual([2, 2]);
    // Lost while the person looked, it is waited for no more.
    keeper.live(true);
    keeper.live(false);
    hide();
    await pass(KEPT_AGAIN_MS);
    await show();
    expect([piece.read(), list.read()]).toEqual([3, 3]);
    await pass(KEPT_GREETED_MS);
    expect([piece.read(), list.read()]).toEqual([3, 3]);
  });

  it("is not read twice as the page that shows it opens", async () => {
    const { keeper, pass } = stage();
    const list = source<number>();
    const kept = keeper.keep({ ...list.options, again: "seldom", on: ["projects"] });
    const first = kept.again();
    // The page stands and says what it shows while the console's first read is on its way.
    const leave = kept.shown();
    list.asked[0]?.answer(1);
    await first;
    await pass(KEPT_PACE_MS);
    expect(list.begun()).toBe(1);
    leave();
    // Another page shows it a minute later: told of what changes, it is as it was read.
    keeper.live(true);
    const left = kept.shown();
    await settled();
    expect(list.begun()).toBe(1);
    left();
    // Not where a word waits for its pace: whoever opens the page sees what it said.
    keeper.told(["projects"]);
    await pass(KEPT_SETTLE_MS);
    list.asked[0]?.answer(2);
    await settled();
    keeper.told(["projects"]);
    await pass(KEPT_SETTLE_MS);
    expect(list.begun()).toBe(2);
    kept.shown();
    expect(list.begun()).toBe(3);
  });
});

describe("a read of before the machine slept", () => {
  it("is given up when the window comes back, for whoever waits for it too", async () => {
    const { keeper, pass, hide, show } = stage();
    const count = source<number>();
    const kept = await held(keeper, count, 1);
    const read = kept.again();
    const dead = count.asked[0];
    hide();
    await pass(KEPT_STALE_READ_MS);
    await show();
    expect(dead?.signal.aborted).toBe(true);
    expect(count.begun()).toBe(3);
    count.asked[1]?.answer(2);
    await read;
    // What the dead one answers in the end is of before.
    dead?.answer(1);
    await settled();
    expect(count.taken).toEqual([1, 2]);
  });

  it("is waited for where it is young", async () => {
    const { keeper, pass, hide, show } = stage();
    const count = source<number>();
    const kept = await held(keeper, count, 1);
    void kept.again();
    hide();
    await pass(KEPT_STALE_READ_MS - 1);
    await show();
    expect(count.asked[0]?.signal.aborted).toBe(false);
  });
});
