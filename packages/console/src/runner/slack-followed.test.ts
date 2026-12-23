import { describe, expect, it } from "vitest";
import { fakeHost, MEMBER, message, payload, run } from "./testing/slack.js";
import type { WakeListen } from "./types.js";

// The `slack` wake source and a conversation the account says it follows (ADR-0323): the
// console keeps such a word for every source alike, and at Slack it changes nothing, since
// every conversation the member is in is gathered unless the account left it out.

describe("the slack wake source, handed a conversation the account follows (ADR-0323)", () => {
  const T0 = 1_762_800_000_000;
  let events = 0;
  const event = (one: Record<string, unknown>) => {
    events += 1;
    return {
      type: "events_api",
      envelope_id: `followed-${events}`,
      payload: { ...payload(one), is_ext_shared_channel: false },
    };
  };
  /** What arrives: talk that names nobody, a reply in a thread nobody follows, and a mention. */
  const arrives = () => [
    event(message({ text: "Shipping at noon.", ts: "1762800000.000100", team: "T0ACME" })),
    event(
      message({
        text: "Agreed.",
        ts: "1762800010.000100",
        thread_ts: "1762799000.000100",
        team: "T0ACME",
      }),
    ),
    event(
      message({ channel: "C0DEV", text: "Who reviews?", ts: "1762800020.000100", team: "T0ACME" }),
    ),
    event(
      message({
        text: `<@${MEMBER}> can you look?`,
        ts: "1762800030.000100",
        team: "T0ACME",
      }),
    ),
  ];
  /** What the source raised and noted for the gather, handed these places. */
  const heardWith = async (listens: readonly WakeListen[]) => {
    const at = fakeHost({ now: () => T0, listens: () => listens, arrives: arrives() });
    await run(at.host);
    return {
      raised: at.raised.map((wake) => wake.key),
      noted: [...at.host.kept.keys()].filter((name) => name.startsWith("fresh:")).sort(),
      followed: [...at.host.kept.keys()].filter((name) => name.startsWith("followed:")).sort(),
    };
  };

  it("hears and gathers there as it does with no word: the conversation is neither heard whole nor left out, and none of its threads is followed by it", async () => {
    const none = await heardWith([]);
    const followed = await heardWith([{ conversation: "C0OPS", off: false, at: T0 - 60_000 }]);
    expect(followed).toEqual(none);
    // The mention alone wakes; the talk of both conversations waits to be gathered, and the
    // reply in a thread nobody follows wakes nobody.
    expect(followed.raised).toEqual(["slack:C0OPS:1762800030.000100"]);
    expect(followed.noted).toEqual(["fresh:C0DEV", "fresh:C0OPS"]);
    expect(followed.followed).toEqual(["followed:C0OPS:1762800030.000100"]);
  });

  it("leaves a conversation out by the word that says so alone, whatever is followed beside it", async () => {
    const out = await heardWith([
      { conversation: "C0OPS", off: true, at: T0 - 60_000 },
      { conversation: "C0DEV", off: false, at: T0 - 60_000 },
    ]);
    expect(out.raised).toEqual(["slack:C0OPS:1762800030.000100"]);
    expect(out.noted).toEqual(["fresh:C0DEV"]);
  });
});
