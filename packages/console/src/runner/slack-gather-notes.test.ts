import { describe, expect, it } from "vitest";
import { fakeHost, MEMBER, message, payload, ran, run, wholeOf } from "./testing/slack.js";
import type { RaisedWake } from "./types.js";

// The `slack` wake source: what stays noted of what it gathers, and what is let go (ADR-0216).
// Every event and every answer here is invented.

describe("what the slack wake source keeps noted of what it gathers (ADR-0216)", () => {
  /** The moment the tests begin at, which is the moment `1762800000` of the messenger's. */
  const T0 = 1_762_800_000_000;
  const MINUTE = 60_000;
  const TOKEN = "xoxp-not-a-real-token";
  const talk = (ts: string, text: string, over: Record<string, unknown> = {}) =>
    message({ text, ts, team: "T0ACME", ...over });
  let events = 0;
  const event = (one: Record<string, unknown>) => {
    events += 1;
    return {
      type: "events_api",
      envelope_id: `n-${events}`,
      payload: { ...payload(one), is_ext_shared_channel: false },
    };
  };
  const clockAt = (start: number) => {
    let now = start;
    return {
      now: () => now,
      pass: (minutes: number) => () => {
        now += minutes * MINUTE;
      },
    };
  };
  /** What a read of a conversation is answered, as the messenger does: its messages after a moment, or from one, the newest first. */
  const history =
    (by: Record<string, readonly Record<string, unknown>[]>, asked: string[] = []) =>
    (url: URL): unknown => {
      if (url.pathname === "/api/auth.test") {
        return { ok: true, user_id: MEMBER };
      }
      const channel = url.searchParams.get("channel") ?? "";
      const oldest = url.searchParams.get("oldest");
      const from = url.searchParams.get("inclusive") === "true";
      asked.push(channel);
      return {
        ok: true,
        messages: (by[channel] ?? [])
          .filter((one) => {
            const ts = String(one.ts);
            return oldest === null || (from ? ts >= oldest : ts > oldest);
          })
          .toReversed(),
        has_more: false,
      };
    };
  const linesOf = (wake: RaisedWake | undefined): string[] =>
    wholeOf(wake).map((part) => ("says" in part ? part.says : `> ${part.words}`));
  const notedIn = (kept: ReadonlyMap<string, string>): string[] =>
    [...kept.keys()].filter((name) => name.startsWith("fresh:")).map((name) => name.slice(6));
  const names = (count: number): string[] =>
    Array.from({ length: count }, (_, index) => `C0A${String(index).padStart(2, "0")}`);
  /** One message in each conversation, the first noted first. */
  const oneEach = (channels: readonly string[]) =>
    Object.fromEntries(
      channels.map((channel, index) => [
        channel,
        [talk(`17628${String(index).padStart(5, "0")}.000100`, "Hello.", { channel })],
      ]),
    );

  it("lets go of a note whose message was deleted before it was read, and reads the conversation no more for it", async () => {
    const clock = clockAt(T0 + 5 * MINUTE);
    const asked: string[] = [];
    // The account's own message stands after what a wake brought; the one noted after it was
    // deleted at the messenger before the interval passed.
    const own = talk("1762800060.000100", "On it.", { user: MEMBER });
    const deleted = talk("1762800120.000100", "Never mind.");
    const at = await ran({
      member: TOKEN,
      now: clock.now,
      kept: new Map([
        ["gathered", "1762800000.000000"],
        ["brought:C0OPS:", "1762800000.000100"],
      ]),
      arrives: [event(deleted), clock.pass(60), clock.pass(60)],
      read: history({ C0OPS: [own] }, asked),
    });
    expect(at.raised).toHaveLength(0);
    expect(notedIn(at.host.kept)).toEqual([]);
    expect(at.host.kept.get("brought:C0OPS:")).toBe("1762800060.000100");
    // Read once, and not again an interval on.
    expect(asked).toEqual(["C0OPS"]);
  });

  it("raises nothing and keeps every note where no read was answered, however many conversations wait", async () => {
    const channels = names(14);
    const by = oneEach(channels);
    for (const error of ["ratelimited", "internal_error_that_is_none"]) {
      const clock = clockAt(T0 + 5 * MINUTE);
      const at = await ran({
        member: TOKEN,
        now: clock.now,
        arrives: [...channels.map((channel) => event(by[channel]?.[0] ?? {})), clock.pass(60)],
        read: (url) =>
          url.pathname === "/api/auth.test"
            ? { ok: true, user_id: MEMBER }
            : error === "ratelimited"
              ? { ok: false, error }
              : Promise.reject(new Error("no route to host")),
      });
      expect(at.raised).toHaveLength(0);
      expect(notedIn(at.host.kept)).toEqual(channels);
    }
    // One read answered is enough for the conversations past the twelve to be named.
    const clock = clockAt(T0 + 5 * MINUTE);
    const some = fakeHost({
      member: TOKEN,
      now: clock.now,
      arrives: [...channels.map((channel) => event(by[channel]?.[0] ?? {})), clock.pass(60)],
      read: (url) =>
        url.searchParams.get("channel") === "C0A00" || url.pathname === "/api/auth.test"
          ? history(by)(url)
          : { ok: false, error: "ratelimited" },
    });
    await run(some.host);
    expect(some.raised).toHaveLength(1);
    expect(linesOf(some.raised[0]).at(-1)).toBe(
      "Written in too, and not read for this wake: C0A12, C0A13. Read one: console agent messages slack:<conversation>",
    );
    expect(notedIn(some.host.kept)).toEqual(channels.slice(1, 12));
  });

  it("keeps the note of a conversation it neither read nor named, for the next interval", async () => {
    const channels = names(40);
    const by = oneEach(channels);
    const clock = clockAt(T0 + 5 * MINUTE);
    const asked: string[] = [];
    const noted: string[][] = [];
    const at = fakeHost({
      member: TOKEN,
      now: clock.now,
      arrives: [
        ...channels.map((channel) => event(by[channel]?.[0] ?? {})),
        clock.pass(60),
        () => noted.push(notedIn(at.host.kept)),
        clock.pass(60),
      ],
      read: history(by, asked),
    });
    await run(at.host);
    expect(linesOf(at.raised[0]).at(-1)).toBe(
      `Written in too, and not read for this wake: ${channels.slice(12, 32).join(", ")} and 8 more, left for the next. Read one: console agent messages slack:<conversation>`,
    );
    // Twelve read and twenty named: the eight after them wait on, and are read the next time.
    expect(noted).toEqual([channels.slice(32)]);
    expect(asked).toEqual([...channels.slice(0, 12), ...channels.slice(32)]);
    expect(at.raised).toHaveLength(2);
    expect(notedIn(at.host.kept)).toEqual([]);
  });
});
