import { en } from "../i18n/en.js";
import { ko } from "../i18n/ko.js";
import { withoutForbiddenCodePoints } from "../text.js";
import { type DiscordPresence, discordClientOf, discordConnectionOf } from "./discord-gateway.js";
import {
  DISCORD_BOT_TOKEN,
  type DiscordClient,
  discordClient,
  isSnowflake,
} from "./discord-rest.js";
import { READ_WAIT_MS } from "./messenger-reads.js";
import { drawnEmoji, STATUS_EMOJI } from "./status-emoji.js";
import type { AgentStatus, WakeHost, WakeSource } from "./types.js";

// How the `discord` wake source shows an agent account's status (ADR-0170, ADR-0327), by the
// two places Discord has for it. The words beside the bot's name are its presence, which
// Discord takes over the connection the source listens on and by no call: they are sent
// through the connection `run` holds, found by what the source keeps: a session begins with
// them, and after one was gone on with they are said again from here, in the same count as
// every other. Which words stand there is the connection's to say, since
// a presence stands and falls with the session it was sent in. And where a message is on its
// way to the agent, the bot is shown as typing where it was written, half a minute at the
// most: a call of the bot's own every few seconds, which whoever heard the message asks for
// and `show` carries out, with the calls the source listens with. Written from Discord's
// documentation of a presence and of the typing indicator; the words were seen there.

type Host = Parameters<NonNullable<WakeSource["show"]>>[0];
type Options = Parameters<NonNullable<WakeSource["show"]>>[2];

/** The most the words of a status are, in characters: no page of Discord's says what it shows of more. */
const MAX_TEXT = 100;
/**
 * How often the presence is sent: so many within so long. No page of Discord's says how often
 * one may be: the count is the source's own, and assumed to be within what Discord takes. What
 * changed meanwhile is not sent: the latest is, when its turn comes.
 */
const PRESENCE_MOST = 4;
const PRESENCE_WINDOW_MS = 20_000;
/** How often one sender looks again at what is to be shown before it leaves the rest to the next say. */
const MAX_TURNS = 20;
/** How long a sign of typing stands at Discord by itself, how often it is sent, and how long after a message was heard the bot is shown as typing at the most. */
const TYPING_STANDS_MS = 10_000;
const TYPING_EVERY_MS = 8000;
export const DISCORD_TYPING_MOST_MS = 30_000;
/**
 * How long before the moment after which a sign would stand past its time the last one is due:
 * what a call may take to reach Discord. A sign later than that is not sent, and a call under
 * way then is given up.
 */
const TYPING_SLACK_MS = 1000;
/** In how many places at once the bot is shown as typing: the latest. */
const TYPING_PLACES = 20;

/** What the source holds of one account's status, by what it keeps. */
interface Standing {
  /** What the runner said last, and through which host: nothing before it said anything. */
  host: Host | undefined;
  status: AgentStatus | undefined;
  options: Options | undefined;
  /** The moments the presence was sent at, or handed to whoever opens a connection, the latest of them. */
  sent: number[];
  /** How many times the words were asked to be brought to what is to be shown: as the runner said how the agent stands, and as a session was gone on with. */
  asked: number;
  sending: Promise<void> | undefined;
  /** Ends the wait of the sender under way: something was said meanwhile. */
  wake: AbortController | undefined;
  /** What the runner's lines last said of it, so that each thing is said once. */
  said: string | undefined;
  /** Where the bot is shown as typing: until when at the most, and when the next sign of it is due. */
  typing: Map<string, { readonly until: number; next: number }>;
  typingRuns: boolean;
  typingWake: AbortController | undefined;
  /** The calls of the bot where the source listens with none, with the token they are made with. */
  calls: { readonly token: string; readonly client: DiscordClient } | undefined;
}

const standings = new WeakMap<object, Standing>();

function standingOf(kept: object): Standing {
  const before = standings.get(kept);
  if (before !== undefined) {
    return before;
  }
  const standing: Standing = {
    host: undefined,
    status: undefined,
    options: undefined,
    sent: [],
    asked: 0,
    sending: undefined,
    wake: undefined,
    said: undefined,
    typing: new Map(),
    typingRuns: false,
    typingWake: undefined,
    calls: undefined,
  };
  standings.set(kept, standing);
  return standing;
}

/** The source's own words for each state, in the workspace's language where the package speaks it. */
const wordsOf = (language: string | undefined) =>
  (language ?? "").toLowerCase().split("-")[0] === "ko" ? ko.agents.status : en.agents.status;

/** Words as a status holds them: plain, one line, within what is shown. */
const plain = (text: string): string =>
  [...withoutForbiddenCodePoints(text, "line").trim()].slice(0, MAX_TEXT).join("").trim();

/** Two parts of a status as one, where the two together are no more than one holds, and else the words alone. */
const together = (words: string, whole: string): string =>
  [...whole].length <= MAX_TEXT ? whole : words;

/**
 * The words a state is shown with, the desk's where it names some and the source's otherwise;
 * the empty text for an agent with nothing to show. Discord lets no bot give its status an
 * emoji, and shows one among the words as it is: so the state's stands before them, the desk's
 * where it names one that is known here, but where they begin with one of their own.
 */
function wordsFor(status: AgentStatus, options: Options, now: number): string {
  if (status.state === "idle") {
    return "";
  }
  const own = wordsOf(options.language);
  const said = options.words[status.state];
  let words = plain(said?.text ?? own[status.state]);
  if (status.state === "limited" && status.until !== undefined && status.until > now) {
    // With the moment it is back.
    const back = withoutForbiddenCodePoints(
      (options.words.limited?.back ?? own.back).replace("{time}", options.time(status.until)),
      "line",
    ).trim();
    words = together(words, `${words} · ${back}`);
  }
  if (words === "" || /^[\p{Extended_Pictographic}\p{Regional_Indicator}]/u.test(words)) {
    return words;
  }
  const emoji = drawnEmoji(said?.emoji ?? "") ?? drawnEmoji(STATUS_EMOJI[status.state]) ?? "";
  return together(words, `${emoji} ${words}`);
}

/** The bot as it is shown with these words: there, with them beside its name or with none. */
const presenceOf = (words: string): DiscordPresence =>
  words === "" ? { status: "online" } : { status: "online", state: words };

/** Lets go of the moments that count no more among those the presence was sent at. */
function counted(standing: Standing, now: number): number {
  while (standing.sent.length > 0 && (standing.sent[0] ?? 0) <= now - PRESENCE_WINDOW_MS) {
    standing.sent.shift();
  }
  return standing.sent.length;
}

/** It is shown, as the connection says: whatever was said of why it was not is over. */
function shown(standing: Standing): void {
  if (standing.said !== undefined) {
    standing.said = undefined;
    standing.host?.log("the discord wake source shows the agent's status again");
  }
}

/**
 * The presence a session of this source begins with (`DiscordGatewayOptions.presence`): what
 * the runner said last. It counts among what was sent from here, since whoever asks sends it;
 * whether it is shown the connection says, once Discord took the session it was begun with.
 * Nothing where the runner never said how the agent stands, as where the settings show no
 * status: the bot is there, with no words.
 */
export function discordPresenceOf(kept: object): DiscordPresence | undefined {
  const standing = standings.get(kept);
  if (standing?.status === undefined || standing.options === undefined) {
    return undefined;
  }
  const now = standing.options.now();
  const words = wordsFor(standing.status, standing.options, now);
  counted(standing, now);
  standing.sent.push(now);
  return presenceOf(words);
}

/** Waits so long, or until something else is said or the runner ends. */
async function pause(
  host: Pick<WakeHost, "wait">,
  signal: AbortSignal,
  ms: number,
  held: (wake: AbortController | undefined) => void,
): Promise<void> {
  const wake = new AbortController();
  const ended = (): void => wake.abort();
  signal.addEventListener("abort", ended, { once: true });
  held(wake);
  try {
    await host.wait(ms, wake.signal);
  } finally {
    signal.removeEventListener("abort", ended);
    held(undefined);
  }
}

/**
 * Brings the words beside the bot's name to what the runner said last, a frame at a time, until
 * the two are the same or nothing more can be done about it now.
 */
async function send(kept: object, standing: Standing): Promise<void> {
  for (let turn = 0; turn < MAX_TURNS; turn += 1) {
    const { host, status, options } = standing;
    if (
      host === undefined ||
      status === undefined ||
      options === undefined ||
      options.signal.aborted
    ) {
      return;
    }
    // As the runner ends, so does the connection, and the bot's presence with it: there is
    // nothing to take back.
    if (status.state === "idle" && status.last === true) {
      return;
    }
    const now = options.now();
    const words = wordsFor(status, options, now);
    const connection = discordConnectionOf(kept);
    if (connection === undefined) {
      // Whoever opens the next connection says what is to be shown then.
      if (words !== "" && standing.said === undefined) {
        standing.said = "not connected";
        host.log("the discord wake source shows no status while it is not connected to Discord");
      }
      return;
    }
    // What stands there is what the connection sent, or began its session with: nothing is
    // taken for shown before Discord took the session it was said in.
    const stands = connection.shown();
    if (stands !== undefined && (stands.state ?? "") === words) {
      shown(standing);
      return;
    }
    if (counted(standing, now) >= PRESENCE_MOST) {
      await pause(
        host,
        options.signal,
        (standing.sent[0] ?? now) + PRESENCE_WINDOW_MS - now,
        (wake) => {
          standing.wake = wake;
        },
      );
      continue;
    }
    if (!connection.presence(presenceOf(words))) {
      // The connection ended meanwhile, or took all it takes within a minute: tried again when
      // the runner next says how the agent stands, half a minute on at the most.
      return;
    }
    standing.sent.push(now);
    shown(standing);
  }
}

/**
 * The calls of the bot: those the source listens with, so that one client keeps what Discord
 * said of the bot's limits whoever asked; and where the source listens with none, calls of its
 * own with the token the account keeps now. Nothing where it keeps none.
 */
async function callsOf(
  host: Host,
  standing: Standing,
  options: Options,
): Promise<DiscordClient | undefined> {
  const held = discordClientOf(host.kept);
  if (held !== undefined) {
    return held;
  }
  const token = await host.secret(DISCORD_BOT_TOKEN).catch(() => undefined);
  if (token === undefined) {
    return undefined;
  }
  if (standing.calls?.token !== token) {
    standing.calls = {
      token,
      client: discordClient({ fetch: host.fetch, wait: host.wait, now: options.now }, token),
    };
  }
  return standing.calls.client;
}

/**
 * Asks for one sign of typing, for so long and no longer, as `within` does for what a wake
 * reads: the signal handed to the call ends once the wait is over (`no_answer`), or before
 * that with the runner's.
 */
async function signed<T>(
  host: Pick<WakeHost, "wait">,
  signal: AbortSignal,
  ms: number,
  ask: (until: AbortSignal) => Promise<T>,
): Promise<T> {
  const control = new AbortController();
  const stop = (): void => control.abort(signal.reason);
  if (signal.aborted) {
    stop();
  } else {
    signal.addEventListener("abort", stop, { once: true });
    void host.wait(ms, control.signal).then(() => control.abort("no_answer"));
  }
  try {
    return await ask(control.signal);
  } finally {
    control.abort();
    signal.removeEventListener("abort", stop);
  }
}

/**
 * Shows the bot as typing wherever a message is on its way to the agent, for as long as the
 * runner says the agent thinks it over: a sign every few seconds, the last so that it stands no
 * longer than the half minute, and none asked for or waited for past the moment after which it
 * would. Where Discord refuses the sign, that place is let go and nothing is said: nobody is
 * owed it.
 */
async function type(standing: Standing): Promise<void> {
  try {
    for (;;) {
      const { host, status, options } = standing;
      if (
        host === undefined ||
        options === undefined ||
        options.signal.aborted ||
        status?.state !== "thinking"
      ) {
        return;
      }
      const now = options.now();
      const due: string[] = [];
      let next: number | undefined;
      for (const [channel, one] of standing.typing) {
        if (now >= one.until - TYPING_STANDS_MS) {
          // A sign Discord takes from now on would stand past the half minute.
          standing.typing.delete(channel);
        } else if (one.next <= now) {
          due.push(channel);
        } else {
          next = Math.min(next ?? one.next, one.next);
        }
      }
      if (due.length > 0) {
        const calls = await callsOf(host, standing, options);
        if (calls === undefined) {
          standing.typing.clear();
          return;
        }
        await Promise.all(
          due.map(async (channel) => {
            // The moment after which a sign would stand too long: the call is given up at it.
            const last = (standing.typing.get(channel)?.until ?? now) - TYPING_STANDS_MS;
            const answer = await signed(
              host,
              options.signal,
              Math.max(0, Math.min(READ_WAIT_MS, last - now)),
              (until) => calls.typing(channel, { until }),
            );
            const one = standing.typing.get(channel);
            if (one === undefined) {
              return;
            }
            one.next = Math.min(
              now + TYPING_EVERY_MS,
              one.until - TYPING_STANDS_MS - TYPING_SLACK_MS,
            );
            // Refused, or the last of them: a limit on requests, by whichever name, is
            // neither, and is asked past at the next sign.
            if (one.next <= now || (!answer.ok && answer.refused && answer.after === undefined)) {
              standing.typing.delete(channel);
            }
          }),
        );
        continue;
      }
      if (next === undefined) {
        return;
      }
      await pause(host, options.signal, next - now, (wake) => {
        standing.typingWake = wake;
      });
    }
  } finally {
    standing.typingRuns = false;
  }
}

/** Has what is typed looked at again, by the one that looks or by a new one. */
function looks(standing: Standing): void {
  standing.typingWake?.abort();
  if (!standing.typingRuns) {
    standing.typingRuns = true;
    void type(standing).catch(() => undefined);
  }
}

/** What whoever hears the messages says of them, for the sign that the bot types. */
export interface DiscordTyping {
  /** A message that wakes the agent was heard in this channel or thread, at this moment of the runner's clock: the bot may be shown as typing there from now, for `DISCORD_TYPING_MOST_MS` at the most. */
  said(channel: string, at: number): void;
  /** The bot wrote there: Discord takes the sign away with a message, and no more is sent for it. */
  wrote(channel: string): void;
}

/** The places the bot is shown as typing in, of the source that keeps this: fed by whoever listens (`run`), carried out as the runner says how the agent stands (`show`). */
export function discordTypingOf(kept: object): DiscordTyping {
  const standing = standingOf(kept);
  return {
    said(channel, at) {
      if (!isSnowflake(channel) || !Number.isFinite(at)) {
        return;
      }
      standing.typing.delete(channel);
      for (const oldest of standing.typing.keys()) {
        if (standing.typing.size < TYPING_PLACES) {
          break;
        }
        standing.typing.delete(oldest);
      }
      standing.typing.set(channel, { until: at + DISCORD_TYPING_MOST_MS, next: at });
      looks(standing);
    },
    wrote(channel) {
      standing.typing.delete(channel);
    },
  };
}

/** Has the one sender bring the words to what is to be shown now: the one under way, which looks again, or a new one. */
function says(kept: object, standing: Standing): Promise<void> {
  standing.asked += 1;
  standing.wake?.abort();
  standing.sending ??= (async () => {
    try {
      // What was said while the sender was on its way out is sent by it still.
      for (let asked = -1; asked !== standing.asked; ) {
        asked = standing.asked;
        await send(kept, standing);
      }
    } finally {
      standing.sending = undefined;
    }
  })();
  return standing.sending;
}

/**
 * A session of this source was gone on with (`DiscordGatewayOptions.resumed`): what is to be
 * shown may be another thing than when the connection ended, and the connection says of none
 * that it stands, so it is said again. By the one sender, in the same count of presences as
 * every other, and so no sooner than its turn; nothing where the runner never said how the
 * agent stands.
 */
export function discordShowsAgain(kept: object): void {
  const standing = standings.get(kept);
  if (standing !== undefined) {
    void says(kept, standing).catch(() => undefined);
  }
}

/**
 * Shows how the agent stands at Discord (ADR-0327): the words of it beside the bot's name, and
 * the bot typing where a message is on its way to it, which ends with whatever else the runner
 * says. One sender at a time brings the words to the latest thing said, so that what changed
 * twice while it waited is sent once.
 */
export async function showDiscordStatus(
  host: Host,
  status: AgentStatus,
  options: Options,
): Promise<void> {
  const standing = standingOf(host.kept);
  standing.host = host;
  standing.status = status;
  standing.options = options;
  if (status.state === "thinking") {
    looks(standing);
  } else {
    // At work for long, stopped by a limit, or with nothing under way: no answer is seconds away.
    standing.typing.clear();
    standing.typingWake?.abort();
  }
  await says(host.kept, standing);
}
