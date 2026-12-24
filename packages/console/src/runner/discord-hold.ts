import { type DiscordMeant, type DiscordState, discordWaitsForThread } from "./discord-event.js";
import { type DiscordMessage, discordToCome } from "./discord-message.js";
import { momentOfSnowflake, snowflakeBefore } from "./discord-rest.js";
import type { WakeHost } from "./types.js";

// What the `discord` wake source holds for a moment before it takes it (ADR-0322). Discord says
// a thing in several events and promises no order among them, so a message can arrive before
// what it is read by:
//
// - a session begun anew names the bot's servers and says each in an event of its own after
//   that, with its channels, its threads and the bot's roles: a message heard before its server
//   was said would be read against nothing;
// - a message that brings an archived thread back may arrive before the event that says the bot
//   is a member of it, and so may the first message of a thread the bot was just added to; and
//   one of a place nothing says the kind of before Discord answers that it is a thread: it is
//   taken again once the source knows enough for it to mean something to the agent;
// - an app's answer that is still to come is a message with no words yet, and the words arrive
//   in an update of it.
//
// Each is held within a bound of time and of number, in memory alone, and taken by the source's
// own rules once what it waited for arrived, or as it stands once the wait is over. Nothing is
// held across a stop of the runner: what waits then is taken as it stands.

/** How long what is heard after a session began anew waits for the servers that session named, and how many messages wait at the most: with more, all of them are taken as things stand. */
export const DISCORD_SERVERS_WAIT_MS = 5000;
export const DISCORD_SERVERS_HELD_MOST = 50;
/** How long a message passed over in a thread waits for the news that the bot is a member of it, and how many do: the latest. */
export const DISCORD_THREAD_WAIT_MS = 5000;
export const DISCORD_THREAD_HELD_MOST = 20;
/** Of how many threads the source remembers the last message it let go of as nobody's: the latest. */
export const DISCORD_LET_GO_MOST = 1000;
/** How long after the first such message was let go before its wait was over a line says how many were, all of that while in one count. */
export const DISCORD_THREAD_SAID_EVERY_MS = 10 * 60_000;
/** How long the change that ends an answer still to come is taken, which is how long Discord gives an app to end one, and how many such answers are remembered: the latest. */
export const DISCORD_LOADING_MS = 15 * 60_000;
export const DISCORD_LOADING_MOST = 200;

/**
 * How far a read of a place brings the agent there, of what it read in its order: to the last
 * message, or, where an app's answer among them is still to come, to the last before the first
 * such, whose words are the agent's to read as any others once they arrive. Nothing where that
 * is the first of them. One from so long before `at` that its app can end it no more holds
 * nothing back.
 */
export const discordBroughtTo = (
  read: readonly Pick<DiscordMessage, "id" | "at" | "flags">[],
  at: number,
): string | undefined => {
  const first = read.findIndex((one) => discordToCome(one) && one.at > at - DISCORD_LOADING_MS);
  return (first === -1 ? read : read.slice(0, first)).at(-1)?.id;
};

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

interface Held {
  readonly message: DiscordMessage;
  readonly channelType: number | undefined;
}

/** What the source holds for a moment, and takes once what it waited for arrived. */
export interface DiscordHold {
  /**
   * A session began anew and named these servers as the bot's: what is written from here on
   * waits until Discord said each of them, or said it gone, and no longer than the bound.
   */
  begins(servers: readonly string[]): void;
  /** A message was written (`MESSAGE_CREATE`): taken now, or once the servers arrived. */
  written(message: DiscordMessage, channelType: number | undefined): void;
  /**
   * A message changed (`MESSAGE_UPDATE`): where it ends an answer that was still to come, it is
   * taken as the message, once. Any other change is nobody's.
   */
  changed(message: DiscordMessage, channelType: number | undefined): void;
  /**
   * A read met a message (ADR-0325): an answer that is still to come is remembered as one
   * heard, and one that has its words is waited for no more.
   */
  met(message: DiscordMessage): void;
  /** The ids of a place's answers that were still to come as the source last heard or met them. */
  awaited(place: string): ReadonlySet<string>;
  /**
   * The source passed a message over: held where it may mean something once more is known of
   * the thread it was written in (`discordWaitsForThread`), and taken again when it does. Not
   * one a read answered (`waits` false), which waits for no event.
   */
  passed(message: DiscordMessage, channelType: number | undefined, waits?: boolean): void;
  /**
   * Whether a message written in a thread after a moment was passed over and is held no more:
   * somebody's words, which only a read brings again where the account turns out to have
   * followed the thread by then. Answered once: whoever asks has the thread read.
   */
  letGo(thread: string, since: number): boolean;
  /** An event that is no message was taken into what the source knows: a server said, or a membership. */
  news(name: string, data: unknown): void;
  /** The source knows more of a thread by an answer of Discord's or a word of the account's: what waits in threads is looked at again. */
  look(): void;
  /** Whether the servers a session named are waited for still. */
  waits(): boolean;
  /** Ends the waiting: what waits for the servers is taken as things stand, and what no line said yet of messages let go is said. */
  end(): void;
}

export function discordHold(options: {
  readonly host: Pick<WakeHost, "wait" | "log">;
  readonly state: DiscordState;
  now(): number;
  /** Takes a message by the source's rules: it wakes, is noted, or is nobody's. */
  take(message: DiscordMessage, channelType: number | undefined): void;
  /** What a message means to the agent by those same rules and what the source knows now. */
  means(message: DiscordMessage, channelType: number | undefined): DiscordMeant | undefined;
  /** The servers a session named were all said, or waited for long enough: once for each session begun anew. */
  arrived?(): void;
}): DiscordHold {
  const { host, state, now, take } = options;
  /** The servers a session named that Discord did not say yet. */
  const unsaid = new Set<string>();
  let closed = false;
  let waiting: AbortController | undefined;
  const behind: Held[] = [];
  let passed: (Held & { readonly until: number })[] = [];
  /** How many messages of threads gave way to later ones before their wait was over and no line said yet, what ends the wait for the line that says so, and whether the source ended. */
  let gaveWay = 0;
  let saying: AbortController | undefined;
  let over = false;
  /** The last message let go of as nobody's in each thread, or place that may be one. */
  const gone = new Map<string, string>();
  /** The answers still to come, each with the place it stands in and the moment until which the change that ends it is taken. */
  const loading = new Map<string, { readonly place: string; readonly until: number }>();

  const taken = (held: readonly Held[]): void => {
    for (const one of held) {
      try {
        take(one.message, one.channelType);
      } catch (error) {
        // One that fails costs none behind it its turn.
        host.log(
          `the discord wake source could not take a message it held (${error instanceof Error ? error.name : "error"})`,
        );
      }
    }
  };

  /** Remembers that a message was let go of as nobody's, where it was somebody's words and its place is no channel. */
  const goes = ({ id, channel, words }: DiscordMessage): void => {
    const was = gone.get(channel);
    if (!words || state.channels.has(channel) || (was !== undefined && snowflakeBefore(id, was))) {
      return;
    }
    gone.delete(channel);
    gone.set(channel, id);
    const [oldest] = gone.keys();
    if (oldest !== undefined && gone.size > DISCORD_LET_GO_MOST) {
      gone.delete(oldest);
    }
  };

  /** Says how many gave way since a line last said so, in counts and never in words: one of a thread whose membership is said after this is not taken again. */
  const sayGaveWay = (): void => {
    saying?.abort();
    saying = undefined;
    if (gaveWay > 0) {
      host.log(
        `the discord wake source held more than ${DISCORD_THREAD_HELD_MOST} messages of threads at once for the news of a membership, and let go of ${gaveWay} before it came`,
      );
      gaveWay = 0;
    }
  };

  const open = (arrived: boolean): void => {
    if (!closed) {
      return;
    }
    closed = false;
    unsaid.clear();
    waiting?.abort();
    waiting = undefined;
    taken(behind.splice(0));
    if (arrived) {
      options.arrived?.();
    }
  };

  const met = (message: DiscordMessage): void => {
    loading.delete(message.id);
    if (!discordToCome(message)) {
      return;
    }
    loading.set(message.id, { place: message.channel, until: now() + DISCORD_LOADING_MS });
    // One past its time stays among them: its change is taken no more, and a read after a gap
    // in which it ended asks for it by its id (`awaited`).
    const [oldest] = loading.keys();
    if (oldest !== undefined && loading.size > DISCORD_LOADING_MOST) {
      loading.delete(oldest);
    }
  };

  const written = (message: DiscordMessage, channelType: number | undefined): void => {
    met(message);
    if (!closed) {
      take(message, channelType);
      return;
    }
    behind.push({ message, channelType });
    if (behind.length >= DISCORD_SERVERS_HELD_MOST) {
      open(true);
    }
  };

  /**
   * Takes what waits in threads and means something by now, by where it was written. Nothing is
   * raised after the fact: no message of a thread Discord says the bot a member of and not
   * since when, which nothing says that it was as the message was written, and no call of a
   * role the bot was given since.
   */
  const look = (): void => {
    if (passed.length === 0) {
      return;
    }
    const at = now();
    const again: Held[] = [];
    const still: typeof passed = [];
    for (const one of passed) {
      const { message, channelType } = one;
      const thread = state.threads.get(message.channel);
      const unsaid =
        thread?.member === true && thread.joined === undefined && !state.begun.has(message.channel);
      if (one.until <= at) {
        goes(message);
        continue;
      }
      const meant = unsaid ? undefined : options.means(message, channelType);
      const means = meant !== undefined && !(meant.what === "wakes" && meant.heard.kind === "role");
      (means ? again : still).push(one);
    }
    passed = still;
    taken(again);
  };

  return {
    begins(servers) {
      waiting?.abort();
      waiting = undefined;
      unsaid.clear();
      for (const server of servers) {
        if (!state.servers.has(server)) {
          unsaid.add(server);
        }
      }
      closed = true;
      if (unsaid.size === 0) {
        open(true);
        return;
      }
      const mine = new AbortController();
      waiting = mine;
      void host
        .wait(DISCORD_SERVERS_WAIT_MS, mine.signal)
        .catch(() => undefined)
        .then(() => {
          if (!mine.signal.aborted) {
            open(true);
          }
        });
    },
    written,
    changed(message, channelType) {
      const was = loading.get(message.id);
      if (was === undefined || discordToCome(message)) {
        return;
      }
      loading.delete(message.id);
      if (now() <= was.until) {
        written(message, channelType);
      }
    },
    met,
    awaited: (place) =>
      new Set([...loading].flatMap(([id, one]) => (one.place === place ? [id] : []))),
    passed(message, channelType, waits = true) {
      if (!waits || !discordWaitsForThread(message, channelType, state)) {
        goes(message);
        return;
      }
      const at = now();
      for (const one of passed.filter((one) => one.until <= at)) {
        goes(one.message);
      }
      passed = passed.filter((one) => one.until > at && one.message.id !== message.id);
      passed.push({ message, channelType, until: at + DISCORD_THREAD_WAIT_MS });
      if (passed.length <= DISCORD_THREAD_HELD_MOST) {
        return;
      }
      // The earliest give way. The log says how many, all of an interval in one count: the
      // line comes once the interval that began with the first of them is over, whether or
      // not any gives way after it, and as the source ends.
      for (const one of passed.slice(0, -DISCORD_THREAD_HELD_MOST)) {
        goes(one.message);
        gaveWay += 1;
      }
      passed = passed.slice(-DISCORD_THREAD_HELD_MOST);
      if (over) {
        sayGaveWay();
      } else if (saying === undefined) {
        const mine = new AbortController();
        saying = mine;
        void host
          .wait(DISCORD_THREAD_SAID_EVERY_MS, mine.signal)
          .catch(() => undefined)
          .then(() => {
            if (!mine.signal.aborted) {
              sayGaveWay();
            }
          });
      }
    },
    letGo(thread, since) {
      const last = gone.get(thread);
      return last !== undefined && momentOfSnowflake(last) > since && gone.delete(thread);
    },
    news(name, data) {
      if (closed && (name === "GUILD_CREATE" || name === "GUILD_DELETE") && isObject(data)) {
        const server = data.id;
        if (typeof server === "string" && unsaid.delete(server) && unsaid.size === 0) {
          open(true);
        }
      }
      look();
    },
    look,
    waits: () => closed,
    end() {
      open(false);
      over = true;
      sayGaveWay();
    },
  };
}
