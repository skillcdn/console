import {
  SLACK_APP_TOKEN,
  SLACK_GATHER_LOOK_MS,
  SLACK_USER_TOKEN,
  slack,
  slackWakeOf,
} from "../slack.js";
import type {
  RaisedWake,
  WakeAccount,
  WakeHost,
  WakeListen,
  WakePart,
  WakeSocket,
  WakeWriter,
} from "../types.js";

export const MEMBER = "U0MIRA";
export const TOM = "U0TOM";
/** An event as the socket carries one: the Events API's wrapper, with the member the app acts for. */
export const payload = (event: Record<string, unknown>, member: string | null = MEMBER) => ({
  type: "event_callback",
  team_id: "T0ACME",
  api_app_id: "A0WAKE",
  event,
  event_id: "Ev0001",
  event_time: 1_762_800_000,
  authorizations: member === null ? [] : [{ team_id: "T0ACME", user_id: member, is_bot: false }],
});
export const message = (over: Record<string, unknown> = {}) => ({
  type: "message",
  channel: "C0OPS",
  channel_type: "channel",
  user: TOM,
  text: `<@${MEMBER}> can you look at the release?`,
  ts: "1762800000.000100",
  ...over,
});
/** The parts of a message's blocks, in the shapes the messenger documents for them. */
export const said = (text: string, style?: Record<string, boolean>) =>
  style === undefined ? { type: "text", text } : { type: "text", text, style };
export const section = (...elements: unknown[]) => ({ type: "rich_text_section", elements });
export const richText = (...elements: unknown[]) => ({ type: "rich_text", elements });
export const cell = (text: string) => ({ type: "raw_text", text });
/** A direct message, whose wake begins with one line of the source's own. */
export const direct = (over: Record<string, unknown> = {}) =>
  message({ channel: "D0MIRA", channel_type: "im", text: "Are you there?", ...over });
export const DIRECT =
  "A direct message at Slack, from the member U0TOM, in the conversation D0MIRA";
/** The line of the source's own before what hangs under a message and is no message passed on. */
export const UNDER =
  "Under it, what the messenger shows with the message, a table or a preview say";
/**
 * The parts of a wake read one after another, as one text: a line of the source's own ends in a
 * colon, and what someone wrote stands under it as it was written.
 */
export const textOf = (parts: readonly WakePart[]): string =>
  parts.map((part) => ("says" in part ? `${part.says}:` : part.words)).join("\n");
/** The conversations an account hears every new message of by its own word, as the runner hands them to the source. */
export const heardWhole = (channels: readonly string[] = []): WakeListen[] =>
  channels.map((conversation) => ({ conversation, off: false, at: 0 }));
/** The wake an event means, its parts as one text. */
export const wakeOf = (
  event: unknown,
  channels?: readonly string[],
  kept?: Map<string, string>,
) => {
  const wake = slackWakeOf(event, heardWhole(channels), kept);
  return wake === undefined ? undefined : { key: wake.key, text: textOf(wake.parts) };
};

/** How often a source waits in a test at the very most: see `wait` below. */
const MAX_WAITS = 20_000;

/** A machine the test speaks for: what the source asked, what it was answered, what it raised. */
export function fakeHost(
  over: {
    /** The app's token, one that is none where left out; `undefined` for an account that keeps none. */
    readonly token?: string | undefined;
    readonly opened?: unknown;
    /** What arrives on the first connection; a function among it is the test's turn, time passing say, and what the source does then is over before the next arrives. */
    readonly arrives?: readonly unknown[];
    /** What arrives on the connections after the first: where nothing is left, one ends at once. */
    readonly next?: readonly (readonly unknown[])[];
    readonly channels?: readonly string[];
    /** Where the account listens by its own word, where the test says more than conversations: asked at every event. */
    readonly listens?: (() => readonly WakeListen[]) | undefined;
    /** The member's own token, where the account keeps it, and what a read of a conversation is answered. */
    readonly member?: string | undefined;
    readonly read?: ((url: URL) => unknown) | undefined;
    /** Whether the messenger answers a read at all: where not, the wait for it runs out, or is as long as the test. */
    readonly silent?: boolean | "waits";
    /** What the console answers when it is asked who wrote (ADR-0164); a console that knows no such question where left out. */
    readonly writers?: ((accounts: readonly WakeAccount[]) => unknown) | undefined;
    /** Whether the console answers that question at all. */
    readonly consoleSilent?: boolean;
    /** What the source kept from a run before, where the runner went on since. */
    readonly kept?: Map<string, string>;
    /** Whether the console takes a wake, by how many were raised before it: every one, where nothing says. */
    readonly takes?: (raisedBefore: number) => boolean;
    /** When the agent's conversation began (ADR-0166); a host that says nothing of it where left out. */
    readonly began?: number;
    /** The clock the source gathers by (ADR-0216); a host that says no moment, and gathers nothing, where left out. */
    readonly now?: (() => number) | undefined;
    /** The interval the desk says what is gathered is handed over at, in milliseconds. */
    readonly every?: number | undefined;
    /**
     * How far the messenger's clock is ahead of the test's, in milliseconds: its answers say
     * the moment they were sent at (`Date`) by it. `null` for a messenger that says none, as
     * a host with no clock has it.
     */
    readonly ahead?: number | null;
  } = {},
) {
  const token = "token" in over ? over.token : "xapp-not-a-real-token";
  const askedOf: (readonly WakeAccount[])[] = [];
  const asked: { url: string; method: string; headers: Readonly<Record<string, string>> }[] = [];
  const sockets: string[] = [];
  const sent: string[] = [];
  const raised: RaisedWake[] = [];
  const log: string[] = [];
  const stood: string[] = [];
  /** The name of the reason said with each of them, where it had one. */
  const reasons: (string | undefined)[] = [];
  const gathered: { reads: boolean; waiting: number; refused: number; at: number | undefined }[] =
    [];
  const waited: number[] = [];
  const connections = [over.arrives ?? [], ...(over.next ?? [])];
  /** Whoever waits a minute to look again whether it is time (ADR-0216): woken when the test's time passes. */
  const looking: (() => void)[] = [];
  let closed = 0;
  // What is under way, so that a connection stays for as long as what was heard on it is being
  // raised, as the messenger's own does: unless the messenger answers nothing at all.
  let reads = 0;
  let moved = 0;
  const under = async <T>(signal: AbortSignal, answer: () => T | Promise<T>): Promise<T> => {
    reads += 1;
    let ended = false;
    const end = () => {
      reads -= ended ? 0 : 1;
      ended = true;
      moved += 1;
    };
    signal.addEventListener("abort", end, { once: true });
    try {
      return await answer();
    } finally {
      end();
    }
  };
  /** What answers nothing: it ends when whoever asked gives it up. */
  const unanswered = async (signal: AbortSignal): Promise<never> => {
    await new Promise<void>((resolve) => {
      signal.addEventListener("abort", () => resolve(), { once: true });
    });
    throw new Error("aborted");
  };
  const settled = async () => {
    for (let seen = -1; over.silent !== "waits" && (seen !== moved || reads > 0); ) {
      seen = moved;
      await new Promise((resolve) => {
        // As short as a timer is: none at all would hold a clock that the tests move still.
        setTimeout(resolve, 1);
      });
    }
  };
  const host: WakeHost = {
    secret: async (name) =>
      name === SLACK_APP_TOKEN ? token : name === SLACK_USER_TOKEN ? over.member : undefined,
    listens: over.listens ?? (() => heardWhole(over.channels)),
    raise: async (wake) => {
      raised.push({ ...wake });
      moved += 1;
      return over.takes?.(raised.length - 1) ?? true;
    },
    kept: over.kept ?? new Map<string, string>(),
    ...(over.began === undefined ? {} : { began: () => over.began ?? 0 }),
    ...(over.now === undefined ? {} : { now: over.now }),
    ...(over.every === undefined ? {} : { gatherEvery: () => over.every ?? 0 }),
    log: (line) => log.push(line),
    stands: (state, why, reason) => {
      stood.push(why === undefined ? state : `${state}: ${why}`);
      reasons.push(reason);
    },
    gathers: (said) => {
      gathered.push(said);
    },
    fetch: async (url, init) => {
      asked.push({ url, method: init.method, headers: init.headers });
      if (!url.startsWith("https://slack.com/api/apps.connections.open")) {
        const answer = await under(init.signal, async () =>
          over.silent === undefined || over.silent === false
            ? ((await over.read?.(new URL(url))) ?? { ok: true, messages: [] })
            : unanswered(init.signal),
        );
        return {
          json: async () => answer,
          headers: {
            get: (name: string): string | null =>
              name.toLowerCase() === "date" && over.now !== undefined && over.ahead !== null
                ? new Date(over.now() + (over.ahead ?? 0)).toUTCString()
                : null,
          },
        };
      }
      return {
        json: async () =>
          "opened" in over ? over.opened : { ok: true, url: "wss://wss.slack.com/link/?ticket=1" },
      };
    },
    socket: (url): WakeSocket => {
      sockets.push(url);
      return {
        messages: (async function* () {
          for (const one of connections.shift() ?? []) {
            if (typeof one === "function") {
              one();
              for (const look of looking.splice(0)) {
                look();
              }
              await new Promise((resolve) => {
                setTimeout(resolve, 1);
              });
              await settled();
              continue;
            }
            yield typeof one === "string" ? one : JSON.stringify(one);
          }
          await settled();
        })(),
        send: (text) => {
          sent.push(text);
        },
        close: () => {
          closed += 1;
        },
      };
    },
    ...(over.writers === undefined
      ? {}
      : {
          writers: async (accounts, signal) => {
            askedOf.push(accounts);
            return under(signal, () =>
              over.consoleSilent === true
                ? unanswered(signal)
                : (over.writers?.(accounts) as readonly WakeWriter[]),
            );
          },
        }),
    wait: async (ms, signal) => {
      waited.push(ms);
      // No test waits so often: a source that looks again without end, where the test's clock
      // stands still, fails its test here, and holds no run of the tests for good.
      if (waited.length > MAX_WAITS) {
        throw new Error(`the source waited more than ${MAX_WAITS} times: it does not end`);
      }
      // The wait before the source looks again whether it is time lasts until the test's
      // time passes, or the source ends.
      if (ms === SLACK_GATHER_LOOK_MS && over.now !== undefined) {
        await new Promise<void>((resolve) => {
          looking.push(resolve);
          signal.addEventListener("abort", () => resolve(), { once: true });
        });
        return;
      }
      // The wait for a read is as long as the messenger takes, unless it says nothing at all.
      if (ms === 5000 && over.silent !== true && over.consoleSilent !== true) {
        await new Promise<void>((resolve) => {
          signal.addEventListener("abort", () => resolve(), { once: true });
        });
      }
    },
  };
  return {
    host,
    asked,
    askedOf,
    sockets,
    sent,
    raised,
    log,
    stood,
    reasons,
    gathered,
    waited,
    closed: () => closed,
  };
}
/** The answers of a console that could not be reached for the first wake (`takes`), and took the ones after. */
export const missesFirst = (raisedBefore: number): boolean => {
  if (raisedBefore === 0) {
    throw new TypeError("connect ECONNREFUSED hunter2");
  }
  return true;
};
export const run = (host: WakeHost) => slack.run?.(host, new AbortController().signal);
/** A host the source ran at until all that arrives there had. */
export async function ran(over: Parameters<typeof fakeHost>[0]) {
  const at = fakeHost(over);
  await run(at.host);
  return at;
}

/** How a wake says the command that sends (ADR-0192), in a line at its end where an answer is sent by it. */
export const SENDS = "To answer there, pipe your words to: ";
/** How it says so of a direct conversation, for a message in no thread (ADR-0248). */
export const SENDS_ITSELF = "To answer in the conversation itself, pipe your words to: ";
/** A wake's parts but for that line, which the tests of the command hold. */
export const butSending = (parts: readonly WakePart[]): readonly WakePart[] =>
  parts.filter(
    (part) =>
      !("says" in part && (part.says.startsWith(SENDS) || part.says.startsWith(SENDS_ITSELF))),
  );

/** Events as the socket brings them, one after another, each to be acknowledged. */
export const arrives = (...events: readonly unknown[]) =>
  events.map((one, at) => ({ type: "events_api", envelope_id: `e-${at + 1}`, payload: one }));

/** A message as a read of a conversation answers one. */
export const wrote = (
  ts: string,
  user: string,
  text: string,
  over: Record<string, unknown> = {},
) => ({ type: "message", user, text, ts, ...over });

/** Every part of a wake, the line that says how to answer among them. */
export const wholeOf = (wake: RaisedWake | undefined): readonly WakePart[] =>
  wake !== undefined && "parts" in wake ? wake.parts : [];
/** The parts of a wake but for that line. */
export const partsOf = (wake: RaisedWake | undefined): readonly WakePart[] =>
  butSending(wholeOf(wake));
/** Of a wake's own lines, those that say somebody outside wrote (ADR-0373): the runner goes by them. */
export const outsideIn = (wake: RaisedWake | undefined): string[] =>
  wake !== undefined && "parts" in wake
    ? wake.parts.flatMap((part) => ("outside" in part && part.outside ? [part.says] : []))
    : [];
/** Each part as its text: a line of the source's own, or someone's words. */
export const textsOf = (parts: readonly WakePart[]): string[] =>
  parts.map((part) => ("says" in part ? part.says : part.words));
/** The lines of the source's own alone. */
export const saysOf = (parts: readonly WakePart[]): string[] =>
  parts.flatMap((part) => ("says" in part ? [part.says] : []));
/** The source's own line a wake begins with. */
export const firstOf = (wake: RaisedWake | undefined): string => {
  const part = wholeOf(wake)[0];
  return part !== undefined && "says" in part ? part.says : "";
};
