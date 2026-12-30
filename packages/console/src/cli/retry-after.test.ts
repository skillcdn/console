import { describe, expect, it } from "vitest";
import { askingAgain, keepingRetryAfter } from "./retry-after.js";

// What a run of the command keeps of a console that said when to ask again (ADR-0366), by a
// clock the test moves.

const CONSOLE = "https://console.test/api/v1/me";

/** A refusal of the console: its version on it, as on every answer of its API. */
const limited = (
  retryAfter: string | undefined,
  version: string | null = "0.9.0",
  code = "request.limited",
  status = 429,
) =>
  new Response(JSON.stringify({ error: { code, message: "Too many." } }), {
    status,
    headers: {
      "content-type": "application/json",
      ...(retryAfter === undefined ? {} : { "retry-after": retryAfter }),
      ...(version === null ? {} : { "console-version": version }),
    },
  });

/** A clock whose pauses end when the test says: at once and whole, unless `early` cuts them short. */
function clockOf(early?: number) {
  let at = 1000;
  const slept: number[] = [];
  return {
    slept,
    now: () => at,
    sleep: async (ms: number) => {
      slept.push(ms);
      at += early === undefined ? ms : Math.min(ms, early);
    },
    pass: (ms: number) => {
      at += ms;
    },
  };
}

describe("whoever goes on after a refusal", () => {
  const answered = (body = "{}") => new Response(body, { headers: { "console-version": "0.9.0" } });

  it("asks the same again when the console said, and is answered what was asked", async () => {
    const clock = clockOf();
    const asked: (readonly [string, RequestInit | undefined])[] = [];
    const answers = [limited("7"), limited("3"), answered('{"id":"1"}')];
    const waits: (number | undefined)[] = [];
    const ask = askingAgain(
      async (input, init) => {
        asked.push([input, init]);
        return answers.shift() ?? answered();
      },
      keepingRetryAfter(clock),
      (moment) => waits.push(moment),
    );
    const init = { method: "POST", body: "a picture" };
    expect(await (await ask(CONSOLE, init)).json()).toEqual({ id: "1" });
    expect(asked).toEqual([
      [CONSOLE, init],
      [CONSOLE, init],
      [CONSOLE, init],
    ]);
    expect(clock.slept).toEqual([7000, 3000]);
    // Whoever says it is told until when, each time before the wait.
    expect(waits).toEqual([8000, 11_000]);
  });

  it("answers any other refusal as it came, and asks nothing twice for it", async () => {
    const clock = clockOf();
    let asked = 0;
    const kept = keepingRetryAfter(clock);
    for (const refusal of [
      limited("7", "0.9.0", "signal.too_many"),
      limited("7", null),
      limited(undefined),
      limited("7", "0.9.0", "request.invalid", 400),
    ]) {
      const ask = askingAgain(async () => {
        asked += 1;
        return refusal;
      }, kept);
      expect(await ask(CONSOLE)).toBe(refusal);
    }
    expect(asked).toBe(4);
    expect(clock.slept).toEqual([]);
  });

  it("believes a console that refuses the same request time after time", async () => {
    const clock = clockOf();
    let asked = 0;
    const ask = askingAgain(async () => {
      asked += 1;
      return limited("2");
    }, keepingRetryAfter(clock));
    expect((await ask(CONSOLE)).status).toBe(429);
    // Once, and twenty times again.
    expect(asked).toBe(21);
  });

  it("ends the wait with the signal of whoever asked, and answers the refusal", async () => {
    const given = new AbortController();
    let asked = 0;
    const kept = keepingRetryAfter({ now: () => 1000, sleep: () => new Promise(() => undefined) });
    const ask = askingAgain(async () => {
      asked += 1;
      return limited("60");
    }, kept);
    const waiting = ask(CONSOLE, { signal: given.signal });
    await new Promise((resolve) => setTimeout(resolve, 5));
    given.abort();
    expect((await waiting).status).toBe(429);
    expect(asked).toBe(1);
  });

  it("knows the moment the console last named after it is over, for what is given a time of its own", async () => {
    const clock = clockOf();
    const kept = keepingRetryAfter(clock);
    expect(kept.named(CONSOLE)).toBeUndefined();
    await kept.after(CONSOLE, limited("7"));
    expect(kept.holds(CONSOLE)).toBe(true);
    await kept.before(CONSOLE);
    expect(kept.holds(CONSOLE)).toBe(false);
    expect(kept.named("https://console.test/another")).toBe(8000);
    expect(kept.named("https://elsewhere.test/")).toBeUndefined();
  });
});

describe("what a console said of when to ask again", () => {
  it("is read of a refusal's beginning, and never of one that does not end", async () => {
    const CHUNK = 16 * 1024;
    let sent = 0;
    const endless = new Response(
      new ReadableStream<Uint8Array>({
        pull: (body) => {
          sent += CHUNK;
          body.enqueue(new Uint8Array(CHUNK).fill(32));
          if (sent > 256 * CHUNK) {
            body.close();
          }
        },
      }),
      { status: 429, headers: { "retry-after": "7", "console-version": "0.9.0" } },
    );
    const kept = keepingRetryAfter(clockOf());
    expect(await kept.after(CONSOLE, endless)).toBe(false);
    expect(kept.holds(CONSOLE)).toBe(false);
    expect(sent).toBeLessThanOrEqual(8 * CHUNK);
  });

  it("is waited for before the next request to that console, and not a moment less", async () => {
    const clock = clockOf();
    const kept = keepingRetryAfter(clock);
    await kept.before(CONSOLE);
    expect(clock.slept).toEqual([]);
    await kept.after(CONSOLE, limited("7"));
    await kept.before("https://console.test/api/v1/projects/web/tasks");
    expect(clock.slept).toEqual([7000]);
    // Once it has passed, nothing is waited for.
    await kept.before(CONSOLE);
    expect(clock.slept).toEqual([7000]);
  });

  it("costs a run that no console holds back no look at the clock and no turn", async () => {
    // A command counts its own deadlines by this clock: what holds nothing back moves none.
    const looks = { times: 0 };
    const kept = keepingRetryAfter({
      now: () => {
        looks.times += 1;
        return 1000;
      },
      sleep: async () => undefined,
    });
    await kept.before(CONSOLE);
    await kept.after(CONSOLE, new Response("{}", { headers: { "console-version": "0.9.0" } }));
    await kept.before(CONSOLE);
    await kept.after(CONSOLE, limited("7", "0.9.0", "signal.too_many"));
    await kept.before(CONSOLE);
    expect(looks.times).toBe(0);
    // Nor does it wait a turn for it: whoever counts a request as asked, and gives it up as its
    // time ends, finds it asked and answered in the very turn it would be without this.
    expect(kept.before(CONSOLE)).toBeUndefined();
    expect(kept.after(CONSOLE, new Response("{}"))).toBeUndefined();
    const paced = new Response("{}", { status: 429, headers: { "retry-after": "7" } });
    expect(kept.after("https://messenger.test/channels/1/messages", paced)).toBeUndefined();
    // Held at one console, a run looks at no clock before it asks another.
    await kept.after(CONSOLE, limited("7"));
    const held = looks.times;
    expect(kept.before("https://elsewhere.test/api/v1/me")).toBeUndefined();
    expect(looks.times).toBe(held);
  });

  it("is waited out again where a pause ended early", async () => {
    const clock = clockOf(3000);
    const kept = keepingRetryAfter(clock);
    await kept.after(CONSOLE, limited("7"));
    await kept.before(CONSOLE);
    expect(clock.slept).toEqual([7000, 4000, 1000]);
    expect(clock.now()).toBe(8000);
  });

  it("is counted from the answer, so that time that passed since is not waited twice", async () => {
    const clock = clockOf();
    const kept = keepingRetryAfter(clock);
    await kept.after(CONSOLE, limited("7"));
    clock.pass(5000);
    await kept.before(CONSOLE);
    expect(clock.slept).toEqual([2000]);
  });

  it("keeps the later of two moments", async () => {
    const clock = clockOf();
    const kept = keepingRetryAfter(clock);
    await kept.after(CONSOLE, limited("30"));
    await kept.after(CONSOLE, limited("2"));
    await kept.before(CONSOLE);
    expect(clock.slept).toEqual([30_000]);
  });

  it("holds nothing of another address, of an answer that is not the console's, or of no number", async () => {
    const clock = clockOf();
    const kept = keepingRetryAfter(clock);
    await kept.after(CONSOLE, limited("7"));
    await kept.before("https://messenger.test/api/chat.postMessage");
    // A messenger's own limit, or what stands in front of the console: no version on it.
    await kept.after("https://messenger.test/api/chat.postMessage", limited("60", null));
    await kept.before("https://messenger.test/api/chat.postMessage");
    for (const said of [undefined, "soon", "-3", "1.5", "Wed, 21 Oct 2026 07:28:00 GMT"]) {
      await kept.after("https://other.test/api/v1/me", limited(said));
      await kept.before("https://other.test/api/v1/me");
    }
    await kept.after("not an address", limited("7"));
    await kept.before("not an address");
    expect(clock.slept).toEqual([]);
    // Another answer than this refusal says nothing of every request: a bound on one kind of
    // request (the wakes of an hour), a store that is away, words that are no refusal's.
    await kept.after("https://other.test/api/v1/me", limited("900", "0.9.0", "signal.too_many"));
    await kept.after("https://other.test/api/v1/me", limited("9", "0.9.0", "request.limited", 503));
    await kept.after(
      "https://other.test/api/v1/me",
      new Response("<html>", {
        status: 429,
        headers: { "retry-after": "9", "console-version": "1" },
      }),
    );
    await kept.before("https://other.test/api/v1/me");
    expect(clock.slept).toEqual([]);
  });

  it("leaves the answer to be read by whoever asked", async () => {
    const kept = keepingRetryAfter(clockOf());
    const answer = limited("7");
    await kept.after(CONSOLE, answer);
    expect(await answer.json()).toEqual({
      error: { code: "request.limited", message: "Too many." },
    });
  });

  it("is an hour at most, whatever the answer says", async () => {
    const clock = clockOf();
    const kept = keepingRetryAfter(clock);
    await kept.after(CONSOLE, limited("999999"));
    await kept.before(CONSOLE);
    expect(clock.slept).toEqual([3_600_000]);
  });

  it("is let go of by a request that was called off, and by a clock that stands still", async () => {
    const stopped = new AbortController();
    let asked = 0;
    const kept = keepingRetryAfter({
      now: () => 0,
      sleep: () => {
        asked += 1;
        // A pause nothing ends but the request being called off.
        return new Promise(() => undefined);
      },
    });
    await kept.after(CONSOLE, limited("7"));
    const waiting = kept.before(CONSOLE, stopped.signal);
    stopped.abort();
    await waiting;
    expect(asked).toBe(1);
    // A clock that never moves: the wait is looked at a bounded number of times.
    const still = keepingRetryAfter({ now: () => 0, sleep: async () => undefined });
    await still.after(CONSOLE, limited("7"));
    await still.before(CONSOLE);
  });
});
