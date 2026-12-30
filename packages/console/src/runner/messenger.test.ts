import { describe, expect, it } from "vitest";
import { wakeTextOf } from "./message.js";
import { keep, MAX_KEPT } from "./messenger-kept.js";
import {
  GATHER_EVERY_MS,
  GATHER_LEAST_MS,
  GATHER_LOOK_MS,
  gatherClock,
  gatherEveryOf,
  MAX_WAITING,
  wakeQueue,
} from "./messenger-queue.js";
import { ENDED, endedBy, READ_WAIT_MS, unlessEnded, within } from "./messenger-reads.js";
import {
  carriedOf,
  earlierWithin,
  everyWords,
  leadOf,
  MAX_BEFORE_MOST,
  MAX_BEFORE_TEXT,
  MAX_LEAD_LENGTH,
  MAX_WAKE_TEXT,
  partsOf,
  roomBefore,
  stretchOf,
} from "./messenger-words.js";
import { MAX_WRITERS_ASKED, NO_WRITERS, standsOf, UNSAID, writersOf } from "./messenger-writers.js";
import type { WakeAccount, WakePart, WakeWriter } from "./types.js";

// What every messenger's wake source shares (`messenger-*.ts`), by its own branches. What a
// wake from Slack reads like under them is held by the tests of the `slack` source.

/** What settles once every promise that could settle by now has. */
const settled = async (): Promise<void> => {
  for (let turn = 0; turn < 20; turn += 1) {
    await Promise.resolve();
  }
};

describe("what a messenger's source reads within", () => {
  it("hands the work a signal that ends with no_answer once the wait is over", async () => {
    let over = (): void => undefined;
    const waited: number[] = [];
    const host = {
      wait: (ms: number) => {
        waited.push(ms);
        return new Promise<void>((resolve) => {
          over = resolve;
        });
      },
    };
    const read = within(host, new AbortController().signal, async (until) => {
      over();
      await settled();
      return endedBy(until);
    });
    expect(await read).toBe("no_answer");
    expect(waited).toEqual([READ_WAIT_MS]);
  });

  it("asks nothing where the signal given has ended, and says by which word", async () => {
    const waited: number[] = [];
    const host = {
      wait: async (ms: number) => {
        waited.push(ms);
      },
    };
    const said = await within(host, AbortSignal.abort("stopped"), async (until) =>
      until.aborted ? endedBy(until) : "asked",
    );
    expect(said).toBe("stopped");
    expect(waited).toEqual([]);
  });

  it("answers that the signal ended where the answer comes after it, and never rejects for it", async () => {
    const control = new AbortController();
    let fail = (_: Error): void => undefined;
    const answer = new Promise<string>((_, reject) => {
      fail = reject;
    });
    const heard = unlessEnded(control.signal, answer);
    control.abort();
    expect(await heard).toBe(ENDED);
    // What fails after that is nobody's to hear.
    fail(new Error("late"));
    await settled();
    expect(await unlessEnded(new AbortController().signal, Promise.resolve("in time"))).toBe(
      "in time",
    );
  });
});

describe("who wrote, as every messenger's source asks the console", () => {
  const account = (account: string, workspace = "W1"): WakeAccount => ({ workspace, account });
  const member = (over: Partial<NonNullable<WakeWriter["member"]>> = {}) => ({
    login: "kim",
    kind: "person" as const,
    supervisor: false,
    ...over,
  });

  it("says how a member stands to the agent", () => {
    expect(standsOf(member())).toBe("no supervisor of yours");
    expect(standsOf(member({ line: "below" }))).toBe(
      "no supervisor of yours, reports to you through others",
    );
    expect(standsOf(member({ supervisor: true, line: "manager", administrator: true }))).toBe(
      "a supervisor of yours: your manager and an administrator",
    );
    expect(standsOf(member({ supervisor: true, line: "report" }))).toBe(
      "a supervisor of yours, who reports to you",
    );
  });

  it("asks of each account once, of no account that is none, and of so many at the most", async () => {
    const asked: WakeAccount[][] = [];
    const host = {
      writers: async (accounts: readonly WakeAccount[]) => {
        asked.push([...accounts]);
        return accounts.map((one) => ({ ...one, told: true, member: member() }));
      },
    };
    const many = Array.from({ length: MAX_WRITERS_ASKED + 5 }, (_, at) => account(`A${at}`));
    const who = await writersOf(
      host,
      [undefined, account("A0"), ...many],
      new AbortController().signal,
    );
    expect(asked).toHaveLength(1);
    expect(asked[0]).toHaveLength(MAX_WRITERS_ASKED);
    expect(who(account("A0")).says).toBe(" (@kim in the console, no supervisor of yours)");
    expect(who(undefined)).toEqual(UNSAID);
    // Past what one asking takes, nothing is said of an account.
    expect(who(account(`A${MAX_WRITERS_ASKED + 4}`))).toEqual(UNSAID);
  });

  it("hears only an answer for an account asked of, told, and a login shaped as one", async () => {
    const host = {
      writers: async (): Promise<WakeWriter[]> => [
        {
          ...account("A1"),
          told: true,
          member: member({ login: "kim)\n# a line", kind: "agent" }),
        },
        { ...account("A2"), told: true, member: null },
        { ...account("A3"), told: false, member: member() },
        { ...account("A9"), told: true, member: member({ supervisor: true }) },
      ],
    };
    const who = await writersOf(
      host,
      [account("A1"), account("A2"), account("A3")],
      new AbortController().signal,
    );
    expect(who(account("A1"))).toEqual({
      is: "member",
      says: " (a member of the console, an agent account, no supervisor of yours)",
    });
    expect(who(account("A2"))).toEqual({ is: "nobody", says: " (no member the console knows)" });
    expect(who(account("A3"))).toEqual(UNSAID);
    expect(who(account("A9"))).toEqual(UNSAID);
    // The same id in another workspace is another account.
    expect(who(account("A1", "W2"))).toEqual(UNSAID);
  });

  it("says nothing where the console is not asked, does not answer or fails", async () => {
    const signal = new AbortController().signal;
    expect(await writersOf({}, [account("A1")], signal)).toBe(NO_WRITERS);
    const never = { writers: () => new Promise<WakeWriter[]>(() => undefined) };
    expect(await writersOf(never, [], signal)).toBe(NO_WRITERS);
    expect(await writersOf(never, [account("A1")], AbortSignal.abort())).toBe(NO_WRITERS);
    const control = new AbortController();
    const waiting = writersOf(never, [account("A1")], control.signal);
    control.abort();
    expect(await waiting).toBe(NO_WRITERS);
    const failing = {
      writers: async (): Promise<WakeWriter[]> => {
        throw new Error("refused");
      },
    };
    expect(await writersOf(failing, [account("A1")], signal)).toBe(NO_WRITERS);
  });
});

describe("what a wake carries of a message, within its bounds", () => {
  it("says a stretch of time in whole seconds, minutes, hours or days", () => {
    expect(stretchOf(0)).toBe("1 second");
    expect(stretchOf(59.9)).toBe("59 seconds");
    expect(stretchOf(60)).toBe("1 minute");
    expect(stretchOf(3599)).toBe("59 minutes");
    expect(stretchOf(7200)).toBe("2 hours");
    expect(stretchOf(86_400)).toBe("1 day");
  });

  it("says an interval as how often something comes", () => {
    expect(everyWords(60 * 60_000)).toBe("once an hour");
    expect(everyWords(120 * 60_000)).toBe("every 2 hours");
    expect(everyWords(45 * 60_000)).toBe("every 45 minutes");
  });

  it("cuts a message at its own words first, and leaves out what hangs under it past the room", () => {
    const said = {
      words: "a".repeat(30),
      under: [
        { says: "Under it, one", words: "b".repeat(30), passedOn: false },
        { says: "Under it, another", words: "c".repeat(30), passedOn: true },
      ],
    };
    expect(carriedOf(said, 200)).toEqual({ ...said, length: 90 });
    const cut = carriedOf(said, 40);
    expect(cut.words).toBe("a".repeat(30));
    expect(cut.under).toHaveLength(1);
    expect(cut.under[0]?.words).toBe(`${"b".repeat(10)}…`);
    expect(cut.length).toBe(90);
    expect(partsOf({ words: "", under: said.under.slice(0, 1) })).toEqual([
      { says: "Under it, one" },
      { words: "b".repeat(30) },
    ]);
  });

  it("carries less of a message of a great many lines, by halves, until it leaves room", () => {
    const asked: number[] = [];
    const lines = (most: number): WakePart[] => {
      asked.push(most);
      // Each line of words costs the text of a signal more than its characters.
      return [{ says: "A message" }, { words: "x\n".repeat(most) }];
    };
    const parts = leadOf(lines);
    expect(asked[0]).toBe(MAX_WAKE_TEXT);
    expect(asked.length).toBeGreaterThan(1);
    expect(asked.at(-1)).toBe(MAX_WAKE_TEXT / 2 ** (asked.length - 1));
    expect(wakeTextOf(parts, Number.MAX_SAFE_INTEGER).length).toBeLessThanOrEqual(MAX_LEAD_LENGTH);
    // One that fits is asked for once.
    asked.length = 0;
    leadOf((most) => {
      asked.push(most);
      return [{ says: "A message" }, { words: "short" }];
    });
    expect(asked).toEqual([MAX_WAKE_TEXT]);
  });

  it("shares the room before a message among the earlier ones, the oldest first", () => {
    const carry = (message: string, most: number): readonly [WakePart, WakePart] => [
      { says: `before it, ${most}` },
      { words: message.slice(0, most) },
    ];
    const together = roomBefore([{ says: "A message" }, { words: "hello" }]);
    // One alone is carried at the most a message may be.
    const alone = earlierWithin(["m1"], together, carry);
    expect(alone.map((one) => one.parts[0])).toEqual([{ says: `before it, ${MAX_BEFORE_MOST}` }]);
    // Many are each cut at the least, and answered the oldest first of the latest that fit.
    const latest = Array.from({ length: 8 }, (_, at) => `m${at}`);
    const many = earlierWithin(latest, together, carry);
    expect(many.map((one) => one.message)).toEqual(latest.toReversed());
    expect(many[0]?.parts[0]).toEqual({ says: `before it, ${MAX_BEFORE_TEXT}` });
    // Past the room, the oldest are left out.
    const long = Array.from({ length: 8 }, (_, at) => `${at}`.repeat(450));
    const some = earlierWithin(long, together, carry);
    expect(some.length).toBeLessThan(long.length);
    expect(some.at(-1)?.message).toBe(long[0]);
  });

  it("cuts the latest shorter where it is all there is and does not fit at its share", () => {
    const cuts: number[] = [];
    const carry = (message: string, most: number): readonly [WakePart, WakePart] => {
      cuts.push(most);
      return [{ says: "before it" }, { words: message.slice(0, most) }];
    };
    // Each of its lines costs the text of a signal two characters more: at its share of a
    // thousand it comes to two thousand, and at five hundred it fits.
    const carried = earlierWithin(["x\n".repeat(4000)], 1200, carry);
    expect(cuts).toEqual([1000, MAX_BEFORE_TEXT]);
    expect(carried).toHaveLength(1);
    // Where it does not fit at the least either, nothing is carried.
    expect(earlierWithin(["x\n".repeat(4000)], 600, carry)).toEqual([]);
  });
});

describe("what a messenger's source keeps", () => {
  it("keeps the latest so many names, but for what is kept apart", () => {
    const kept = new Map<string, string>();
    const apart = (name: string): boolean => name === "gathered";
    keep(kept, "gathered", "1", apart);
    for (let at = 0; at < MAX_KEPT + 10; at += 1) {
      keep(kept, `carried:${at}`, "woke", apart);
    }
    expect(kept.size).toBe(MAX_KEPT);
    expect(kept.get("gathered")).toBe("1");
    expect(kept.has("carried:0")).toBe(false);
    expect(kept.has(`carried:${MAX_KEPT + 9}`)).toBe(true);
    // A name kept again is the latest.
    keep(kept, "carried:11", "said", apart);
    expect([...kept.keys()].at(-1)).toBe("carried:11");
    // With nothing kept apart, the oldest goes whatever it is.
    keep(kept, "one-more", "x");
    expect(kept.has("gathered")).toBe(false);
  });
});

describe("the order a messenger's source raises its wakes in", () => {
  it("raises one after another, and the one behind which too many wait with nothing read", async () => {
    let shown = 0;
    const queue = wakeQueue({
      heard: () => {
        shown += 1;
        return () => {
          shown -= 1;
        };
      },
    });
    const raised: string[] = [];
    let first = (): void => undefined;
    queue.hear(async () => {
      await new Promise<void>((resolve) => {
        first = resolve;
      });
      raised.push("first");
    }, true);
    for (let at = 0; at < MAX_WAITING + 2; at += 1) {
      queue.hear(async (reading) => {
        raised.push(reading.aborted ? String(reading.reason) : "read");
      }, at === 0);
    }
    queue.after(async (reading) => {
      raised.push(`after:${reading.aborted}`);
    });
    await settled();
    expect(shown).toBe(2);
    expect(raised).toEqual([]);
    first();
    await queue.end();
    // Behind the second, six more waited as its turn came: one more than may.
    expect(raised).toEqual([
      "first",
      "too_many_waiting",
      ...Array.from({ length: MAX_WAITING + 1 }, () => "stopped"),
      "after:true",
    ]);
    expect(shown).toBe(0);
  });

  it("ends what is shown where a wake fails, and fails at its end", async () => {
    let shown = 0;
    const queue = wakeQueue({
      heard: () => {
        shown += 1;
        return () => {
          shown -= 1;
        };
      },
    });
    queue.hear(async () => {
      throw new Error("refused");
    }, true);
    await expect(queue.end()).rejects.toThrow("refused");
    expect(shown).toBe(0);
  });
});

describe("the clock a messenger's source gathers by", () => {
  /** A host whose minute passes when the test says, with what the clock did under it. */
  const world = (at: number | undefined, every?: number) => {
    const lines: string[] = [];
    let now = at ?? 0;
    let pass = (): void => undefined;
    const host = {
      ...(at === undefined ? {} : { now: () => now }),
      ...(every === undefined ? {} : { gatherEvery: () => every }),
      wait: (ms: number, signal: AbortSignal) =>
        new Promise<void>((resolve) => {
          expect(ms).toBe(GATHER_LOOK_MS);
          pass = resolve;
          signal.addEventListener("abort", () => resolve(), { once: true });
        }),
      log: (line: string) => lines.push(line),
    };
    const marks: number[] = [];
    const did: string[] = [];
    let last: number | undefined;
    const gathering = {
      name: "chat",
      last: () => last,
      mark: (moment: number) => {
        marks.push(moment);
        last = moment;
      },
      gather: async () => {
        did.push("gather");
      },
      tell: async () => {
        did.push("tell");
      },
    };
    return {
      host,
      gathering,
      lines,
      marks,
      did,
      set: (moment: number | undefined) => {
        last = moment;
      },
      minute: async (to: number) => {
        now = to;
        pass();
        await settled();
      },
    };
  };

  it("counts the interval as the desk says, never under the floor, and by itself an hour", () => {
    expect(gatherEveryOf({})).toBe(GATHER_EVERY_MS);
    expect(gatherEveryOf({ gatherEvery: () => 60_000 })).toBe(GATHER_LEAST_MS);
    expect(gatherEveryOf({ gatherEvery: () => 2 * GATHER_EVERY_MS })).toBe(2 * GATHER_EVERY_MS);
  });

  it("hands nothing over at first, and then once every interval, in the queue's order", async () => {
    const one = world(1_000_000);
    const queue = wakeQueue({});
    const clock = gatherClock(one.host, queue, one.gathering, new AbortController().signal);
    await settled();
    // The first look keeps the moment and gathers nothing.
    expect(one.marks).toEqual([1_000_000]);
    expect(one.did).toEqual(["tell"]);
    await one.minute(1_000_000 + GATHER_EVERY_MS - 1);
    expect(one.marks).toHaveLength(1);
    await one.minute(1_000_000 + GATHER_EVERY_MS);
    expect(one.marks).toEqual([1_000_000, 1_000_000 + GATHER_EVERY_MS]);
    expect(one.did.filter((what) => what === "gather")).toHaveLength(1);
    await clock.end();
    await queue.end();
  });

  it("counts from now where the moment kept is still to come", async () => {
    const one = world(5_000_000);
    one.set(9_000_000);
    const queue = wakeQueue({});
    const clock = gatherClock(one.host, queue, one.gathering, new AbortController().signal);
    await settled();
    expect(one.marks).toEqual([5_000_000]);
    expect(one.did).not.toContain("gather");
    await clock.end();
    await queue.end();
  });

  it("says in a line that a gathering was not handed over, and gathers again after", async () => {
    const one = world(1_000_000);
    one.set(1_000_000 - GATHER_EVERY_MS);
    one.gathering.gather = async () => {
      throw new TypeError("no answer");
    };
    const queue = wakeQueue({});
    const clock = gatherClock(one.host, queue, one.gathering, new AbortController().signal);
    await settled();
    expect(one.lines).toEqual(["what chat gathered was not handed over (TypeError)"]);
    await one.minute(1_000_000 + GATHER_EVERY_MS);
    expect(one.lines).toHaveLength(2);
    await clock.end();
    await queue.end();
  });

  it("gathers nothing for a host that says no moment", async () => {
    const one = world(undefined);
    const queue = wakeQueue({});
    const clock = gatherClock(one.host, queue, one.gathering, new AbortController().signal);
    await settled();
    expect(one.marks).toEqual([]);
    expect(one.did).toEqual([]);
    await clock.end();
    await queue.end();
  });
});
