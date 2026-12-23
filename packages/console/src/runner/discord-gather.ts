import { type DiscordState, discordHearsOf } from "./discord-event.js";
import {
  broughtAs,
  carriedAs,
  discordNotedOf,
  freshAs,
  keepDiscord,
  refusedAs,
} from "./discord-kept.js";
import {
  type DiscordMessage,
  discordAccountsOf,
  discordMessageOf,
  discordWriterOf,
} from "./discord-message.js";
import {
  type DiscordClient,
  type DiscordRefusal,
  isSnowflake,
  momentOfSnowflake,
  snowflakeBefore,
} from "./discord-rest.js";
import { mine, wordsAmong } from "./discord-wake.js";
import {
  fewOf,
  type GatheredPlace,
  gatheredWithin,
  gatheredWords,
  MAX_GATHER_NAMED,
  MAX_GATHER_READ,
} from "./messenger-gather.js";
import { within } from "./messenger-reads.js";
import { stretchOf } from "./messenger-words.js";
import { type Writers, writersOf } from "./messenger-writers.js";
import type { WakeHost, WakePart } from "./types.js";

// What the `discord` wake source hands over gathered (ADR-0216, ADR-0323): what was written in
// the channels the account follows and woke nobody, read at an interval with the bot's own
// token and raised as one wake. Modeled line for line on what Slack's source gathers, by the
// bounds every messenger's source keeps (`messenger-gather.ts`), with Discord's own words where
// the thing differs. Nothing a message holds reaches a line of the source's: an id, a count
// and a stretch of time, each held to its shape.

/** The key of a gathered wake: it names no place, since it is of several. */
const GATHERED_KEY = "discord:gathered";
/** How many messages of a channel are read, the latest. */
const READ_MESSAGES = 50;

/** Whether a person wrote a message, and no app's bot, as an agent account's is, nor a webhook in anyone's name. */
const byPerson = (message: DiscordMessage): boolean =>
  message.author !== undefined && !message.author.bot && !message.author.webhook;

const inTime = (one: string, other: string): number =>
  snowflakeBefore(one, other) ? -1 : snowflakeBefore(other, one) ? 1 : 0;

/**
 * Whether a read came to nothing for now, and may not the next time, so that its channel stays
 * noted: a limit Discord names, a request that did not go through or was not waited for, a
 * failure of Discord's own, and a token Discord takes no more, which the account may replace.
 * Anything else Discord answered is its refusal of the channel, and an answer that does not
 * read is taken as one.
 */
const forNow = (read: DiscordRefusal): boolean =>
  read.after !== undefined ||
  (!read.refused && read.why !== "unreadable") ||
  read.why === "unauthorized" ||
  read.why === "not_a_token";

/**
 * A message of a channel as a gathered wake carries it (ADR-0216): who wrote it and how long
 * ago, under which id, and the thread begun from it where Discord says one, in a line of the
 * source's own; then so much of its writer's words.
 */
function gatheredMessage(
  message: DiscordMessage,
  now: number,
  who: Writers,
  servers: readonly string[],
): readonly [WakePart, WakePart] {
  const { cut, part } = gatheredWords(wordsAmong(message));
  const thread = message.thread === undefined ? "" : `, with the thread ${message.thread} under it`;
  return [
    {
      says: `${stretchOf(Math.max(0, (now - message.at) / 1000))} ago, from ${discordWriterOf(message, who, servers)}, the message ${message.id}${thread}${cut}`,
    },
    part,
  ];
}

/** A channel as a gathered wake says it, with how far it brings the agent there. */
interface GatheredChannel extends GatheredPlace {
  readonly channel: string;
  /** The id of the latest message read there: as far as this wake brings the agent the channel. */
  readonly upTo: string;
  /** The ids of the messages it carries where it is said whole. */
  readonly carried: readonly string[];
}

/**
 * Hands over what was gathered (ADR-0216): one wake for every channel in which something was
 * written that woke nobody, each read with the bot's own token, the latest messages of it, and
 * of them what was written after the last message a wake brought the agent from there, or from
 * the first message noted where its conversation holds none.
 *
 * - Of each channel, a line that says how many messages were written there and the command
 *   that reads it, then a few of them, a person's rather than an app's where not all fit, the
 *   oldest first, each behind a line that says who wrote it, how long ago and under which id,
 *   with the thread begun from it where Discord says one.
 * - The channels a person wrote in go first. All of it within what the text of a signal holds:
 *   a channel whose messages do not fit is said in one line with its count, and of those noted
 *   past what one wake reads, the ids.
 * - The wake wakes where a person wrote any of what is new, and waits (ADR-0214) where all of
 *   it was written through an app: what agent accounts say among themselves wakes none of them.
 *
 * What the account wrote there itself is no news to it, and nothing a wake carried already is
 * carried again. Once the console took the wake, the id of the latest message read is kept for
 * each channel, and each message carried, as a wake of a message keeps them, and the channel
 * is noted no more, unless something was noted there meanwhile (`seen`, the latest message
 * noted in each channel by this run). A read that came to nothing for now leaves its channel
 * noted for the next time; one Discord refused is said in the wake, once for the source's word
 * of why, and noted no more until something is written there again.
 *
 * The id of a message is kept, and of where it was written, never a word of one.
 */
export async function raiseDiscordGathered(
  host: WakeHost,
  client: DiscordClient,
  state: Pick<DiscordState, "me" | "servers" | "channels">,
  seen: Map<string, string>,
  now: number,
  reading: AbortSignal,
): Promise<void> {
  // Its own messages are told by the bot's account, which a session says: before one stood,
  // nothing is handed over and everything stays noted.
  const me = state.me;
  if (me === undefined) {
    return;
  }
  const hears = discordHearsOf(host.listens(), host.kept);
  const forget = (channel: string): void => {
    host.kept.delete(freshAs(channel));
    seen.delete(channel);
  };
  const noted = discordNotedOf(host.kept).noted.filter((one) => {
    // Left out by the account's word since it was noted: read no more.
    if (hears.leftOut(one.channel)) {
      forget(one.channel);
      return false;
    }
    return true;
  });
  if (noted.length === 0) {
    return;
  }
  noted.sort((one, other) => inTime(one.since, other.since));
  const asked = noted.slice(0, MAX_GATHER_READ);
  const unread = noted.slice(MAX_GATHER_READ);
  // What was brought or carried before the agent's conversation began, that conversation holds
  // no more: an id counts only where its moment is of since then.
  const began = host.began?.() ?? 0;
  const held = (id: string): boolean => momentOfSnowflake(id) >= began;
  const servers = [...state.servers.keys()];
  const gathered = await within(host, reading, async (until) => {
    const reads = await Promise.all(
      asked.map(async (one) => {
        const was = host.kept.get(broughtAs(one.channel));
        const mark = isSnowflake(was) && held(was) ? was : undefined;
        // The latest of the channel, and of them what is new: no page of Discord's says which
        // messages a read after an id answers where there are more than it holds, and the
        // latest are what the wake carries.
        const read = await client
          .messages(one.channel, { limit: READ_MESSAGES }, { until })
          .catch((): DiscordRefusal => ({ ok: false, why: "failed", refused: false }));
        return { ...one, mark, read };
      }),
    );
    const refused: { readonly channel: string; readonly why: string }[] = [];
    const empty: string[] = [];
    const news = reads.flatMap((one) => {
      if (!one.read.ok) {
        if (!forNow(one.read)) {
          refused.push({ channel: one.channel, why: one.read.why });
        }
        return [];
      }
      const page = one.read.messages.slice(0, READ_MESSAGES);
      // An answer of a read names no server: the channel's is what a session said of it.
      const server = state.channels.get(one.channel)?.server;
      const read = page
        .flatMap((raw) => {
          const message = discordMessageOf(raw, server);
          return message === undefined ? [] : [message];
        })
        .sort((message, other) => inTime(message.id, other.id));
      const oldest = read[0];
      const latest = read.at(-1);
      if (oldest === undefined || latest === undefined) {
        // Read and empty, which a note of a message deleted since comes to: noted no more. A
        // page in which nothing reads as a message is no answer the source can go by.
        if (page.length === 0) {
          empty.push(one.channel);
        } else {
          refused.push({ channel: one.channel, why: "unreadable" });
        }
        return [];
      }
      const from = one.mark ?? one.since;
      const fresh = read.filter(
        (message) =>
          // After the last a wake brought, or from the first message noted, itself too.
          (one.mark === undefined
            ? !snowflakeBefore(message.id, from)
            : snowflakeBefore(from, message.id)) &&
          message.words &&
          !mine(message, me) &&
          !(held(message.id) && host.kept.has(carriedAs(message.id))),
      );
      return [
        {
          channel: one.channel,
          found: one.mark !== undefined,
          fresh,
          // A few of them: a person's rather than an app's, and of either the latest.
          picked: fewOf(fresh, byPerson, (message, other) => inTime(message.id, other.id)),
          upTo: latest.id,
          // As many as were asked for, none of them from before: there were more.
          more: page.length >= READ_MESSAGES && snowflakeBefore(from, oldest.id),
        },
      ];
    });
    // Who wrote each, as the console says it (ADR-0164): asked once, of the messages the wake
    // may carry, each as an account of the server its channel is of.
    const who = await writersOf(
      host,
      news.flatMap((one) => one.picked.flatMap((message) => discordAccountsOf(message, servers))),
      until,
    );
    const places: GatheredChannel[] = [];
    for (const one of news) {
      const count = one.fresh.length;
      if (count === 0) {
        continue;
      }
      const counted = `${count} ${count === 1 ? "message" : "messages"}${one.more ? " and more before them" : ""}`;
      const since = one.found ? " since the last a wake brought you from there" : "";
      const command = `console agent messages discord:${one.channel}`;
      const all = one.picked.length === count && !one.more;
      const here = all
        ? count === 1
          ? ""
          : ", the oldest first"
        : `, ${one.picked.length} of them here, a person's rather than an app's${one.picked.length === 1 ? "" : ", the oldest first"}`;
      places.push({
        channel: one.channel,
        person: one.fresh.some(byPerson),
        whole: [
          {
            says: `In the channel ${one.channel}, ${counted}${since}${here}. Read there: ${command}`,
          },
          ...one.picked.flatMap((message) => [...gatheredMessage(message, now, who, servers)]),
        ],
        brief: {
          says: `In the channel ${one.channel}, ${counted}${since}, none of them here. Read there: ${command}`,
        },
        upTo: one.upTo,
        carried: one.picked.map((message) => message.id),
      });
    }
    return {
      places,
      // Read, with nothing new to the agent in it: brought as far as it was read all the same.
      nothing: news.filter((one) => one.fresh.length === 0),
      empty,
      read: reads.filter((one) => one.read.ok).map((one) => one.channel),
      refused,
    };
  });
  /** Brought as far as it was read, and noted no more, unless something was noted there since. */
  const settle = (those: readonly { readonly channel: string; readonly upTo: string }[]): void => {
    for (const one of those) {
      const place = broughtAs(one.channel);
      const was = host.kept.get(place);
      keepDiscord(
        host.kept,
        place,
        isSnowflake(was) && snowflakeBefore(one.upTo, was) ? was : one.upTo,
      );
      const last = seen.get(one.channel);
      if (last !== undefined && snowflakeBefore(one.upTo, last)) {
        keepDiscord(host.kept, freshAs(one.channel), last);
      } else {
        forget(one.channel);
      }
    }
  };
  settle(gathered.nothing);
  for (const channel of [...gathered.empty, ...gathered.refused.map((one) => one.channel)]) {
    forget(channel);
  }
  // Read since it was refused: a refusal after this is said again.
  for (const channel of gathered.read) {
    host.kept.delete(refusedAs(channel));
  }
  // A refusal is said once, by its reason: written in again, the channel is read again, and
  // said again only where Discord answers otherwise.
  const refused = gathered.refused.filter(
    (one) => host.kept.get(refusedAs(one.channel)) !== one.why,
  );
  if (refused.length > 0) {
    host.log(
      `the discord wake source could not read ${refused.length === 1 ? "a channel" : `${refused.length} channels`} it gathers (${[...new Set(refused.map((one) => one.why))].join(", ")})`,
    );
  }
  if (gathered.places.length === 0 && unread.length === 0 && refused.length === 0) {
    return;
  }
  const first: WakePart = {
    says: "Gathered from Discord: what was written in channels you follow since you were last handed them, none of it said to you by name. It is news: read it, and answer only where your word is needed, as a reply to the message: console agent say discord:<channel>:<message> --seen <message>",
  };
  const rest: WakePart[] = [];
  if (unread.length > 0) {
    rest.push({
      says: `Written in too, and not read for this wake: ${unread
        .slice(0, MAX_GATHER_NAMED)
        .map((one) => one.channel)
        .join(
          ", ",
        )}${unread.length > MAX_GATHER_NAMED ? ` and ${unread.length - MAX_GATHER_NAMED} more` : ""}. Read one: console agent messages discord:<channel>`,
    });
  }
  if (refused.length > 0) {
    rest.push({
      says: `Written in too, and refused to your bot by Discord: ${refused
        .map((one) => `${one.channel} (${one.why})`)
        .join(", ")}`,
    });
  }
  // The channels a person wrote in first, whole for as many as fit, and a line for each of the
  // others (`gatheredWithin`).
  const { parts, whole, places } = gatheredWithin(first, gathered.places, rest);
  const taken = await host
    .raise({
      key: GATHERED_KEY,
      parts,
      // What apps posted and nobody else wrote is read with whatever wakes the agent next.
      ...(places.some((one) => one.person) ? {} : { waits: true }),
    })
    .catch((error: unknown) => {
      host.log(
        `a wake from discord was not raised (${error instanceof Error ? error.name : "error"})`,
      );
      return false;
    });
  if (!taken) {
    return;
  }
  settle(places);
  // Each message carried is kept as a wake of a message keeps what it carried, so that it is
  // not carried again; one that woke stays one that woke.
  for (const one of whole) {
    for (const id of one.carried) {
      const name = carriedAs(id);
      keepDiscord(host.kept, name, host.kept.get(name) === "woke" ? "woke" : "said");
    }
  }
  // Named, and read by the agent where it chooses: noted again by the next message there.
  for (const one of unread) {
    forget(one.channel);
  }
  for (const one of refused) {
    keepDiscord(host.kept, refusedAs(one.channel), one.why);
  }
}
