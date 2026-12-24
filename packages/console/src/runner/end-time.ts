import { ApiError } from "../client.js";

// The time the runner's end has, counted from the moment the runner is told to stop. Whatever
// keeps a runner kills one that takes longer, and launchd is the first to, after twenty seconds
// (`EXIT_SECONDS` in `launchd.ts`): what the end waits for stands under this one clock, so that
// the last that is written of a run is written before that, however slow the console is. The
// wakes of the runner's sources have a rule of their own under it (`sources-end.ts`).

/** How long what was under way as the runner was told to stop, a heartbeat say, is waited for the console's answer. */
export const UNDER_WAY_MS = 3000;
/** How long the end's own calls are, the last of the transcript and the session's end: the product may take seven seconds to end before them. */
export const LAST_CALLS_MS = 12_000;
/** How long the end lasts at the most, whatever it waits for: a repository that lets git go no further, say. */
export const END_AT_MOST_MS = 18_000;

export interface EndTimes {
  readonly underWayMs: number;
  readonly lastCallsMs: number;
  readonly endMs: number;
}

/** What the console is asked that the runner's end waits for, by the call, in the words of the runner's line. */
const ASKED: Readonly<Record<string, string>> = {
  runnerHeartbeat: "a heartbeat",
  sendTranscript: "the transcript",
  uploadTranscriptFile: "a picture of the transcript",
  beginAgentSession: "a session's beginning",
  endAgentSession: "a session's end",
  agentSession: "how a session stands",
  secrets: "for the account's secrets",
  secret: "for the account's secrets",
  listens: "where the account listens",
  readSignalFile: "for a signal's file",
  raiseOwnWake: "a job's wake",
};

export interface EndTime {
  /** The runner's end is asked for, or begins by itself: what it waits for the console is counted from the first of the two. */
  begin(): void;
  /** The runner was told to stop: whoever told it waits no longer than so long, and `over` says when that is. */
  told(): void;
  /** From here on what is asked of the console is asked by the end itself. */
  ends(): void;
  /**
   * The client, each answer the end would wait for waited for as long as there is time: refused
   * then with `runner.ends`, though the console may have taken what was asked, as after a
   * connection that broke. Nothing of a call stays once it is answered.
   */
  held<T extends object>(client: T): T;
  /** Resolves once the end has lasted as long as it may, where the runner was told to stop. */
  readonly over: Promise<undefined>;
  /** What the console did not answer in time, in words, each once. */
  readonly unanswered: Set<string>;
  /** The end is over: nothing of the clock is left. */
  clear(): void;
}

export function endTime(times: EndTimes): EndTime {
  const underWay = new AbortController();
  const lastCalls = new AbortController();
  const unanswered = new Set<string>();
  const timers: ReturnType<typeof setTimeout>[] = [];
  const { promise: over, resolve: pass } = Promise.withResolvers<undefined>();
  let begun = false;
  let told = false;
  let own = false;
  const begin = (): void => {
    if (!begun) {
      begun = true;
      timers.push(
        setTimeout(() => underWay.abort(), times.underWayMs),
        setTimeout(() => lastCalls.abort(), times.lastCallsMs),
      );
    }
  };
  const answered = async (what: string, ask: () => Promise<unknown>): Promise<unknown> => {
    const { signal } = own ? lastCalls : underWay;
    const { promise: ended, reject } = Promise.withResolvers<never>();
    const letGo = (): void => {
      unanswered.add(what);
      reject(new ApiError(0, "runner.ends", "The runner ends, and waits for no answer any more."));
    };
    // Asked all the same where the time is up: the console may take what nobody waits for.
    const answer = ask();
    if (signal.aborted) {
      letGo();
    } else {
      signal.addEventListener("abort", letGo, { once: true });
    }
    try {
      return await Promise.race([answer, ended]);
    } finally {
      signal.removeEventListener("abort", letGo);
    }
  };
  return {
    begin,
    told() {
      begin();
      if (!told) {
        told = true;
        timers.push(setTimeout(() => pass(undefined), times.endMs));
      }
    },
    ends() {
      own = true;
    },
    held: (client) =>
      new Proxy(client, {
        get(of, name) {
          const call: unknown = Reflect.get(of, name);
          const what = typeof name === "string" ? ASKED[name] : undefined;
          return typeof call !== "function" || what === undefined
            ? call
            : (...given: unknown[]) => answered(what, async () => Reflect.apply(call, of, given));
        },
      }),
    over,
    unanswered,
    clear() {
      for (const timer of timers) {
        clearTimeout(timer);
      }
    },
  };
}
