import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  followSession,
  STREAM_GRACE_MS,
  STREAM_RETRY_MS,
  type StreamStanding,
} from "./agent-stream.js";
import type { RestTranscriptEvent } from "./api.js";
import { ApiError } from "./client.js";
import { fakeStreams } from "./testing/fakes.js";
import { aTranscriptEvent } from "./testing/fixtures.js";

const SESSION = "0199c4d8-0000-7000-8000-0000000000a1";

const event = (n: number) => aTranscriptEvent(n, { text: `event ${n}` });

interface Page {
  readonly items: RestTranscriptEvent[];
  readonly more: boolean;
}

function setup(pages: (after: number) => Page | Promise<Page>, open = true, streams?: boolean) {
  const { opened, EventSource } = fakeStreams();
  const asked: number[] = [];
  const events: RestTranscriptEvent[] = [];
  const standings: StreamStanding[] = [];
  let problems = 0;
  let ended = 0;
  const stop = followSession({
    client: {
      transcript: async (_handle, _session, query) => {
        asked.push(query?.after ?? 0);
        return pages(query?.after ?? 0);
      },
      transcriptStreamUrl: (handle, session, after) =>
        `/stream/${handle}/${session}?after=${after}`,
      streams,
    },
    handle: "mira",
    session: SESSION,
    after: 0,
    open: () => open,
    onEvents: (fresh) => events.push(...fresh),
    onStanding: (standing) => standings.push(standing),
    onProblem: () => {
      problems += 1;
    },
    onEnded: () => {
      ended += 1;
    },
    EventSource,
  });
  return {
    stop,
    opened,
    asked,
    events,
    standings,
    problems: () => problems,
    ended: () => ended,
  };
}

/** Lets what was awaited settle: the reads here answer at once. */
const settle = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(0);
};

describe("followSession", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reads on now and then in place of a stream where the client speaks with a token, which no stream carries", async () => {
    let last = 1;
    const followed = setup(
      (after) => ({ items: after < last ? [event(last)] : [], more: false }),
      true,
      false,
    );
    await settle();
    last = 2;
    await vi.advanceTimersByTimeAsync(STREAM_RETRY_MS);
    expect(followed.events.map((one) => one.n)).toEqual([1, 2]);
    expect(followed.opened).toHaveLength(0);
    followed.stop();
  });

  it("reads what is there page after page, then follows the stream from the last event read", async () => {
    const followed = setup((after) =>
      after === 0
        ? { items: [event(1), event(2)], more: true }
        : { items: [event(3)], more: false },
    );
    await settle();
    expect(followed.asked).toEqual([0, 2]);
    expect(followed.events.map((one) => one.n)).toEqual([1, 2, 3]);
    expect(followed.opened).toHaveLength(1);
    expect(followed.opened[0]?.url).toBe(`/stream/mira/${SESSION}?after=3`);
    followed.opened[0]?.opens();
    expect(followed.standings.at(-1)).toBe("live");
    // What the stream says twice, as it does when the browser opens it again, is shown once.
    followed.opened[0]?.sends("event", event(3));
    followed.opened[0]?.sends("event", event(4));
    followed.opened[0]?.sends("event", { not: "an event" });
    expect(followed.events.map((one) => one.n)).toEqual([1, 2, 3, 4]);
    followed.stop();
    expect(followed.opened[0]?.closed).toBe(true);
  });

  it("opens a stream that closed for good again, from the last event read, and says so meanwhile", async () => {
    let restarted = false;
    const followed = setup((after) =>
      !restarted
        ? { items: [event(1)], more: false }
        : { items: [event(2), event(3)].filter((one) => one.n > after), more: false },
    );
    await settle();
    const first = followed.opened[0];
    first?.opens();
    // The console restarts: the browser is answered something that is no stream, and gives up.
    restarted = true;
    first?.givesUp();
    expect(first?.closed).toBe(true);
    expect(followed.opened).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(STREAM_RETRY_MS);
    // What was missed is read first, and the stream is opened after it.
    expect(followed.asked).toEqual([0, 1]);
    expect(followed.events.map((one) => one.n)).toEqual([1, 2, 3]);
    expect(followed.opened).toHaveLength(2);
    expect(followed.opened[1]?.url).toBe(`/stream/mira/${SESSION}?after=3`);
    await vi.advanceTimersByTimeAsync(STREAM_GRACE_MS);
    expect(followed.standings.at(-1)).toBe("lost");
    followed.opened[1]?.opens();
    expect(followed.standings.at(-1)).toBe("live");
    expect(followed.problems()).toBe(0);
    followed.stop();
  });

  it("goes on trying, further apart, while the console does not answer", async () => {
    let down = false;
    const followed = setup(() => {
      if (down) {
        throw new Error("no answer");
      }
      return { items: [event(1)], more: false };
    });
    await settle();
    followed.opened[0]?.opens();
    down = true;
    followed.opened[0]?.givesUp();
    await vi.advanceTimersByTimeAsync(STREAM_RETRY_MS);
    expect(followed.asked).toHaveLength(2);
    expect(followed.opened).toHaveLength(1);
    // The next try waits twice as long.
    await vi.advanceTimersByTimeAsync(STREAM_RETRY_MS);
    expect(followed.asked).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(STREAM_RETRY_MS);
    expect(followed.asked).toHaveLength(3);
    expect(followed.standings.at(-1)).toBe("lost");
    // Nothing of this is the page's first read failing: the conversation read so far stays.
    expect(followed.problems()).toBe(0);
    down = false;
    await vi.advanceTimersByTimeAsync(4 * STREAM_RETRY_MS);
    expect(followed.opened).toHaveLength(2);
    followed.stop();
  });

  it("asks nothing further once nobody is signed in, and keeps what was read", async () => {
    let over = false;
    const followed = setup(() => {
      if (over) {
        throw new ApiError(401, "session.required", "Sign in.");
      }
      return { items: [event(1)], more: false };
    });
    await settle();
    followed.opened[0]?.opens();
    // The console ends the stream with the session, and refuses the browser that opens it again.
    over = true;
    followed.opened[0]?.givesUp();
    await vi.advanceTimersByTimeAsync(20 * STREAM_RETRY_MS);
    expect(followed.asked).toHaveLength(2);
    expect(followed.opened).toHaveLength(1);
    expect(followed.standings.at(-1)).toBe("waiting");
    expect([followed.events.length, followed.problems()]).toEqual([1, 0]);
    followed.stop();
  });

  it("says nothing of a stream the browser opened again by itself within a moment", async () => {
    const followed = setup(() => ({ items: [event(1)], more: false }));
    await settle();
    const stream = followed.opened[0];
    stream?.opens();
    stream?.drops();
    await vi.advanceTimersByTimeAsync(STREAM_GRACE_MS - 1);
    stream?.opens();
    await vi.advanceTimersByTimeAsync(STREAM_GRACE_MS);
    expect(followed.standings).not.toContain("lost");
    expect(followed.opened).toHaveLength(1);
    // One that stays away longer is said to be lost, and is still the browser's to open again.
    stream?.drops();
    await vi.advanceTimersByTimeAsync(STREAM_GRACE_MS);
    expect(followed.standings.at(-1)).toBe("lost");
    expect(followed.opened).toHaveLength(1);
    followed.stop();
  });

  it("says a first read that failed, and tries nothing more", async () => {
    const followed = setup(() => {
      throw new Error("no answer");
    });
    await settle();
    expect(followed.problems()).toBe(1);
    await vi.advanceTimersByTimeAsync(10 * STREAM_RETRY_MS);
    expect(followed.asked).toHaveLength(1);
    expect(followed.opened).toHaveLength(0);
    followed.stop();
  });

  it("ends with the session, and opens nothing again", async () => {
    const followed = setup(() => ({ items: [event(1)], more: false }));
    await settle();
    const stream = followed.opened[0];
    stream?.opens();
    stream?.sends("end", { whatever: "the session" });
    expect(stream?.closed).toBe(true);
    expect(followed.ended()).toBe(1);
    expect(followed.standings.at(-1)).toBe("waiting");
    await vi.advanceTimersByTimeAsync(10 * STREAM_RETRY_MS);
    expect(followed.opened).toHaveLength(1);
    followed.stop();
  });

  it("follows no stream of a session that is over, and none once it was stopped", async () => {
    const over = setup(() => ({ items: [event(1)], more: false }), false);
    await settle();
    expect(over.events).toHaveLength(1);
    expect(over.opened).toHaveLength(0);
    over.stop();

    const followed = setup(() => ({ items: [event(1)], more: false }));
    await settle();
    followed.opened[0]?.opens();
    followed.opened[0]?.givesUp();
    followed.stop();
    await vi.advanceTimersByTimeAsync(10 * STREAM_RETRY_MS);
    expect(followed.opened).toHaveLength(1);
    expect(followed.asked).toHaveLength(1);
  });
});
