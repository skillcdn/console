import { lineToRun } from "../cli/to-run.js";
import {
  type DiscordHeard,
  type DiscordNoted,
  type DiscordState,
  discordBare,
  discordHearsOf,
  discordMeantOf,
} from "./discord-event.js";
import { discordSaidInGap } from "./discord-gap.js";
import { discordBroughtTo } from "./discord-hold.js";
import {
  broughtAs,
  carriedAs,
  type DiscordWaiting,
  discordHas,
  discordNotedOf,
  freshAs,
  keepBrought,
  keepDiscord,
  refusedAs,
} from "./discord-kept.js";
import {
  type DiscordMessage,
  discordAccountsAmong,
  discordMessageOf,
  discordToCome,
  discordWriterOf,
  wordsAmong,
} from "./discord-message.js";
import { DISCORD_OUTSIDE, discordWakesAmong } from "./discord-outsiders.js";
import {
  DISCORD_CHANNEL,
  DISCORD_MESSAGES_DEFAULT,
  DISCORD_MESSAGES_MOST,
  type DiscordClient,
  type DiscordRefusal,
  discordFails,
  discordForNow,
  isSnowflake,
  momentOfSnowflake,
  snowflakeAt,
  snowflakeBefore,
} from "./discord-rest.js";
import { mine, raiseDiscordWake } from "./discord-wake.js";
import { gapSince, gapSpan, saidLatest } from "./messenger-gap.js";
import {
  fewOf,
  firstNotedAfter,
  type GatheredPlace,
  gatherCount,
  gatheredWithin,
  gatheredWords,
  hereSaid,
  LATE_FROM_MS,
  MAX_GATHER_NAMED,
  MAX_GATHER_PASSING,
  MAX_GATHER_READ,
  type NotedMeanwhile,
  noteMeanwhile,
} from "./messenger-gather.js";
import { lineBy } from "./messenger-outsiders.js";
import { within } from "./messenger-reads.js";
import { asksFor, readLine, stretchOf } from "./messenger-words.js";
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
/**
 * The source's word for a channel that answered no message at all though one was heard there,
 * which is what Discord answers a bot that may see a channel and not read its history. It is
 * said and kept as a refusal is, in a line of its own that claims no more than was answered.
 */
const NO_MESSAGES = "no_messages";

/** Whether a person wrote a message, and no app's bot, as an agent account's is, nor a webhook in anyone's name. */
const byPerson = (message: DiscordMessage): boolean =>
  message.author !== undefined && !message.author.bot && !message.author.webhook;

const inTime = (one: string, other: string): number =>
  snowflakeBefore(one, other) ? -1 : snowflakeBefore(other, one) ? 1 : 0;

/**
 * A message of a channel as a gathered wake carries it (ADR-0216): who wrote it and how long
 * ago, under which id, and that a thread was begun from it where Discord says one, in a line of
 * the source's own; then so much of its writer's words.
 */
function gatheredMessage(
  message: DiscordMessage,
  now: number,
  who: Writers,
  servers: readonly string[],
): readonly [WakePart, WakePart] {
  const { cut, part } = gatheredWords(wordsAmong(message));
  // A thread begun from a message has the message's id at Discord: the line names no second one.
  const thread = message.thread === undefined ? "" : ", with a thread under it";
  const by = discordWriterOf(message, who, servers);
  return [
    lineBy(
      DISCORD_OUTSIDE,
      by,
      `${stretchOf(Math.max(0, (now - message.at) / 1000))} ago, from ${by.says}, the message ${message.id}${thread}${cut}`,
    ),
    part,
  ];
}

/** What the source notes in a channel while a hand-over reads it (ADR-0216), as every source that gathers remembers it. */
export type DiscordSeen = NotedMeanwhile;

/**
 * Notes a message that woke nobody in a channel the account follows: the channel waits to be
 * handed over, from the oldest such message since the last hand-over (`fresh:<channel>`), which
 * a read after a gap may note after a later one, and where a hand-over reads the channel at
 * this moment the message is remembered beside that.
 */
export function noteDiscord(
  kept: Map<string, string>,
  seen: DiscordSeen,
  noted: DiscordNoted,
): void {
  noteMeanwhile(seen, noted.channel, noted.message);
  const name = freshAs(noted.channel);
  const was = kept.get(name);
  keepDiscord(
    kept,
    name,
    was !== undefined && !snowflakeBefore(noted.message, was) ? was : noted.message,
  );
}

/** What the source hands a gathering, of its own. */
export interface DiscordGathers {
  /** What the source knows of where its bot is, by which a message read is judged as an event of it is. */
  readonly state: DiscordState;
  readonly seen: DiscordSeen;
  /**
   * Takes a message by the rules an event of one meets (`discordMeantOf`): what the gathering
   * reads that was said to the agent goes this way, and where it wakes it is handed to `read`
   * and not to its turn among the wakes.
   */
  take(
    message: DiscordMessage,
    channelType: number | undefined,
    read: (heard: DiscordHeard) => void,
  ): unknown;
  /** The read of a wake it raises met an app's answer still to come (`DiscordGapTold.met`). */
  met?(message: DiscordMessage): void;
  /** Whether a read after a gap still owes the channel its wake (ADR-0325): it is not read then, and its note stays. */
  owes?(channel: string): boolean;
}

/** A channel as a gathered wake says it, with how far it brings the agent there. */
interface GatheredChannel extends GatheredPlace {
  readonly channel: string;
  /** As far as this wake brings the agent the channel (`discordBroughtTo`). */
  readonly upTo: string | undefined;
  /** The ids of the messages it carries where it is said whole. */
  readonly carried: readonly string[];
}

/**
 * Hands over what was gathered (ADR-0216): one wake for every channel in which something was
 * written that woke nobody, each read with the bot's own token, the latest messages of it, and
 * of them what was written after the last message a wake brought the agent from there, or from
 * the oldest message noted where its conversation holds none: from the beginning of a gap while
 * one is being read, so that nothing that read would note there is passed by. An app's answer that is still to come is none of it, and the channel is brought no
 * further than the first such: its words are news once they arrive.
 *
 * - Of each channel, a line that says how many messages were written there and the command
 *   that reads it, then a few of them, a person's rather than an app's where not all fit, the
 *   oldest first, each behind a line that says who wrote it, how long ago and under which id,
 *   and that a thread was begun from it where Discord says one.
 * - The channels a person wrote in go first. All of it within what the text of a signal holds:
 *   a channel whose messages do not fit is said in one line with its count, and of those noted
 *   past what one wake reads, the ids of so many.
 * - The wake wakes where a person wrote any of what is new, and waits (ADR-0214) where all of
 *   it was written through an app: what agent accounts say among themselves wakes none of them.
 *
 * What is read meets the rule an event of it meets (`discordMeantOf`). A message that was said
 * to the agent, by its name, in answer to it or by a call it is under, is no news: it is left
 * out of the wake, met as an event of it is (`take`), and raised as a message of a gap is
 * (ADR-0325), one wake a place, the latest such message there, where nothing woke for it
 * already; where the console does not take one, nothing is handed over and every note stays.
 * A channel a read after a gap owes its wake still is not read at all (`owes`). What the account wrote there itself is left out
 * too, and nothing a wake carried already is carried again.
 *
 * Once the console took the wake, the id of the latest message read is kept for each channel,
 * and each message carried, as a wake of a message keeps them, and the channel is noted no
 * more, unless something was noted there while it was read and after what was read (`seen`):
 * it then waits on from the first such message. A note left with nothing after what a wake
 * brought, of a message deleted since say, is let go.
 *
 * What a wake could not read: a read that came to nothing for now (`discordForNow`) leaves its
 * channel noted for the next time, and where none was answered nothing is raised at all. A
 * channel Discord refused and one that answered no message at all are said in the wake, once
 * for the source's word of why, and noted no more until something is written there again, what
 * was written while it was read among that. What a wake the console did not take would have
 * said stays noted. A channel neither read nor named waits for the next interval.
 *
 * One whose read failed (`discordFails`), a page that holds nothing that reads as a message
 * among that, at `MAX_GATHER_PASSING` hand-overs in a row is said once as not read, and its
 * note stays, so that nothing written there is lost: it is read on, after the others and in no
 * other's place, with nothing said of it, until a read of it is answered. What was written
 * since is handed over then, and it is told anew where it fails so again.
 *
 * The id of a message is kept, and of where it was written, never a word of one.
 */
export async function raiseDiscordGathered(
  host: WakeHost,
  client: DiscordClient,
  { state, seen, take, met, owes }: DiscordGathers,
  now: number,
  reading: AbortSignal,
): Promise<void> {
  // Its own messages are told by the bot's account, which a session says: before one stood,
  // nothing is handed over and everything stays noted.
  const me = state.me;
  if (me === undefined) {
    return;
  }
  // How long ago a message was written is told by Discord's clock, where an answer of its said it.
  const discordNow = (at: number): number => at + (client.ahead() ?? 0);
  const hears = discordHearsOf(host.listens(), host.kept, state);
  const count = gatherCount(host.kept);
  /** The first id of a gap whose read is not through, as that read reckons it. */
  const since = gapSince(host.kept, now);
  const behind =
    since === undefined
      ? undefined
      : snowflakeAt(gapSpan({ since, stood: since }, client.ahead()).from);
  const forget = (channel: string): void => {
    host.kept.delete(freshAs(channel));
    seen.delete(channel);
    count.anew(channel);
    // That the agent was told of it as failing goes with its note: noted again, and failing
    // still or again, it is told of anew.
    if (discordFails(host.kept.get(refusedAs(channel)) ?? "")) {
      host.kept.delete(refusedAs(channel));
    }
  };
  /**
   * Noted no more, where Discord refused the channel: unless something was noted there while it
   * was read, which that read says nothing of. It then waits on from the first such message.
   */
  const letGo = (channel: string): void => {
    const next = firstNotedAfter(seen, channel, undefined, inTime);
    forget(channel);
    if (next !== undefined) {
      keepDiscord(host.kept, freshAs(channel), next);
    }
  };
  const readable = (one: DiscordWaiting): boolean => {
    // Left out by the account's word since it was noted: read no more.
    if (hears.leftOut(one.channel)) {
      forget(one.channel);
      return false;
    }
    // A read after a gap has the place first: its wake is owed still, and the note stays.
    return owes?.(one.channel) !== true;
  };
  const waiting = discordNotedOf(host.kept);
  const noted = waiting.noted.filter(readable).sort((one, other) => inTime(one.since, other.since));
  // Those the agent was told of as failing are read after the others, by the reads the others
  // leave, the one read longest ago first; past them such a one waits, and is named no more.
  const failing = waiting.failing.filter(readable);
  const told: ReadonlySet<string> = new Set(failing.map((one) => one.channel));
  const asked = [...noted, ...failing].slice(0, MAX_GATHER_READ);
  const unread = noted.slice(MAX_GATHER_READ);
  if (asked.length === 0) {
    return;
  }
  const handOver = async (): Promise<void> => {
    // What was brought or carried before the agent's conversation began, that conversation
    // holds no more: an id counts only where its moment is of since then.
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
          if (!read.ok) {
            return { ...one, mark, read };
          }
          const page = read.messages.slice(0, READ_MESSAGES);
          // An answer of a read names no server: the channel's is what a session said of it.
          const known = state.channels.get(one.channel);
          const messages = page
            .flatMap((raw) => {
              const message = discordMessageOf(raw, known?.server);
              return message === undefined ? [] : [message];
            })
            .sort((message, other) => inTime(message.id, other.id));
          if (page.length > 0 && messages.length === 0) {
            // A page in which nothing reads as a message is no answer the source can go by.
            const unreadable: DiscordRefusal = { ok: false, why: "unreadable", refused: false };
            return { ...one, mark, read: unreadable };
          }
          return {
            ...one,
            mark,
            read: { ok: true, messages, many: page.length, type: known?.type } as const,
          };
        }),
      );
      // A channel whose read fails, hand-over after hand-over, is said as not read after so many
      // in a row, once. Told of so already, it is no news, by whatever it fails now: it is kept
      // by its reason again, as the one read last, so that each such has its turn.
      const lasting = new Set<string>();
      for (const { channel, read } of reads) {
        const why = host.kept.get(refusedAs(channel));
        if (told.has(channel) && why !== undefined && !read.ok && discordForNow(read)) {
          keepDiscord(host.kept, refusedAs(channel), why);
        } else if (!read.ok && discordFails(read.why)) {
          if (count.passing(channel)) {
            lasting.add(channel);
          }
        } else if (read.ok || !discordForNow(read)) {
          count.anew(channel);
        }
        if (read.ok && read.messages.length > 0) {
          // Read since it was refused, or told of as failing: where it is so again after this,
          // it is said again, whether or not the console takes what is handed over now.
          host.kept.delete(refusedAs(channel));
        }
      }
      const refused: {
        readonly channel: string;
        readonly why: string;
        /** Not read so many times in a row, rather than refused by Discord. */
        readonly lasting?: true;
      }[] = [];
      const said: { readonly message: DiscordMessage; readonly type: number }[] = [];
      const own: { readonly channel: string; readonly message: string }[] = [];
      const news = reads.flatMap((one) => {
        if (!one.read.ok) {
          if (lasting.has(one.channel)) {
            refused.push({ channel: one.channel, why: one.read.why, lasting: true });
          } else if (!discordForNow(one.read)) {
            refused.push({ channel: one.channel, why: one.read.why });
          }
          return [];
        }
        const read = one.read.messages;
        const oldest = read[0];
        if (oldest === undefined) {
          // A message was heard there, and none is answered: not a note of a message deleted
          // since, which the messages before it would be answered for.
          refused.push({ channel: one.channel, why: NO_MESSAGES });
          return [];
        }
        const from =
          one.mark ??
          (behind !== undefined && snowflakeBefore(behind, one.since) ? behind : one.since);
        // What was noted is a channel of a server, whatever a session says of it by now: a
        // message of one no session said the server of is nobody's by the rule, and never the
        // direct message a message of no server would be taken for.
        const type = one.read.type ?? DISCORD_CHANNEL.text;
        const fresh: DiscordMessage[] = [];
        for (const message of read) {
          if (mine(message, me)) {
            // The account wrote there: what was said to it before that raises nothing.
            own.push({ channel: one.channel, message: message.id });
            continue;
          }
          if (
            // After the last a wake brought, or from the first message noted, itself too.
            !(one.mark === undefined
              ? !snowflakeBefore(message.id, from)
              : snowflakeBefore(from, message.id)) ||
            !message.words ||
            discordToCome(message) ||
            (held(message.id) && host.kept.has(carriedAs(message.id)))
          ) {
            continue;
          }
          const meant = discordMeantOf(message, type, state, hears);
          if (meant?.what === "wakes") {
            said.push({ message, type });
          } else if (meant?.what !== "own") {
            fresh.push(message);
          }
        }
        return [
          {
            channel: one.channel,
            found: one.mark !== undefined,
            fresh,
            // A few of them: a person's rather than an app's, and of either the latest.
            picked: fewOf(fresh, byPerson, (message, other) => inTime(message.id, other.id)),
            upTo: discordBroughtTo(read, discordNow(now)),
            // As many as were asked for, none of them from before: there were more.
            more: one.read.many >= READ_MESSAGES && snowflakeBefore(from, oldest.id),
          },
        ];
      });
      return {
        news,
        refused,
        said: said.sort((one, other) => inTime(one.message.id, other.message.id)),
        own,
        // Whether any read is through, with messages, with Discord's refusal, or as one that is
        // said as not read.
        answered: reads.some(
          (one) => one.read.ok || !discordForNow(one.read) || lasting.has(one.channel),
        ),
      };
    });
    // What was said to the agent is met as an event of it is, the oldest first, and raised as
    // a message of a gap is (ADR-0325): one wake a place, the latest such message there,
    // which carries what was said before it, with the line that says it comes late where it
    // was written a minute ago or longer. Where the console does not take one, nothing is
    // handed over this time, and every note stays.
    const saidTo = saidLatest<DiscordHeard>(
      snowflakeBefore,
      () => false,
      (one) => one.message.author?.id,
      discordBare,
    );
    for (const one of gathered.said) {
      take(one.message, one.type, (heard) =>
        saidTo.said(heard.where.id, one.message.id, heard, heard.waits),
      );
    }
    // As the read after a gap holds it: the account's own later message in a channel lets go
    // of what was said to it there before.
    for (const one of gathered.own) {
      saidTo.own(one.channel, one.message);
    }
    const said = saidTo.places();
    /** The places a wake went up of in this hand-over, and that are looked at once more. */
    const twice = new Set<string>();
    for (const [index, place] of said.entries()) {
      // The latest there that is owed a wake, as the read after a gap chooses it: one that
      // woke already, or that a wake counted as said to the agent, leaves the wake to the
      // latest before it that the agent has nothing of.
      const owes = (one: DiscordHeard): boolean => !discordHas(host.kept, one, state.awaited);
      const latest = saidTo.of(place, owes);
      if (latest === undefined) {
        continue;
      }
      // Each owed one there is taken by who wrote it (ADR-0354), and the latest that wakes is
      // raised: what someone outside wrote is held for the hand-over, or left.
      const owed = saidTo.owed(place, owes);
      const taken = await discordWakesAmong(
        host,
        owed.length > 0 ? owed : [latest],
        servers,
        reading,
        new Map(),
        undefined,
        twice.has(place),
      );
      const heard = taken !== undefined ? taken.wakes : latest.bare === true ? undefined : latest;
      if (heard === undefined) {
        continue;
      }
      const judged = new Set(saidTo.woke(place));
      // Whoever wrote sees that the agent has the message now, as with an event's (ADR-0170).
      const over = heard.waits ? undefined : host.heard?.();
      let has: boolean | "unread";
      try {
        has = await raiseDiscordWake(host, client, heard, servers, reading, state, {
          late: discordNow(host.now?.() ?? now) - heard.message.at >= LATE_FROM_MS,
          said: [...judged],
          met,
          // What it read of the channel, and what was written there before that in a gap still
          // being read, which no event of it brings either.
          toAgent: (message) =>
            judged.has(message.id) ||
            discordSaidInGap({ host, state }, message, heard.where.direct, client.ahead()),
        });
      } finally {
        over?.();
      }
      if (has !== true) {
        return;
      }
      if (taken?.again !== undefined) {
        twice.add(place);
        said.splice(index + 1, 0, place);
      }
    }
    // No read was answered: nothing is known of any channel, nothing is said, and every note stays.
    if (!gathered.answered) {
      return;
    }
    // What a wake of this hand-over carried, as said before the message it was raised for, is
    // said already: no news.
    const news = gathered.news.map((one) => {
      const fresh = one.fresh.filter(
        (message) => !(held(message.id) && host.kept.has(carriedAs(message.id))),
      );
      return fresh.length === one.fresh.length
        ? one
        : {
            ...one,
            fresh,
            picked: fewOf(fresh, byPerson, (message, other) => inTime(message.id, other.id)),
          };
    });
    // Who wrote each, as the console says it (ADR-0164): asked once, of the messages the wake
    // may carry, each as an account of the server its channel is of.
    const who = await within(host, reading, (until) =>
      writersOf(
        host,
        discordAccountsAmong(
          news.flatMap((one) => one.picked),
          servers,
        ),
        until,
      ),
    );
    const channels: GatheredChannel[] = [];
    for (const one of news) {
      const count = one.fresh.length;
      if (count === 0) {
        continue;
      }
      const counted = `${count} ${count === 1 ? "message" : "messages"}${one.more ? " and more before them" : ""}`;
      const since = one.found ? " since the last a wake brought you from there" : "";
      const command = readLine(`discord:${one.channel}`, asksFor(count, DISCORD_MESSAGES_MOST));
      const here = hereSaid(one.fresh, one.picked, one.more);
      channels.push({
        channel: one.channel,
        person: one.fresh.some(byPerson),
        whole: [
          {
            says: `In the channel ${one.channel}, ${counted}${since}${here}. Read there: ${command}`,
          },
          ...one.picked.flatMap((message) => [
            ...gatheredMessage(message, discordNow(now), who, servers),
          ]),
        ],
        brief: {
          says: `In the channel ${one.channel}, ${counted}${since}, none of them here. Read there: ${command}`,
        },
        upTo: one.upTo,
        carried: one.picked.map((message) => message.id),
      });
    }
    /**
     * Brought as far as it was read, and noted no more, unless something was noted there
     * meanwhile that was not read: the channel then waits on from the first such message.
     */
    const settle = (those: readonly Pick<GatheredChannel, "channel" | "upTo">[]): void => {
      for (const one of those) {
        if (one.upTo !== undefined) {
          keepBrought(host.kept, one.channel, one.upTo);
        }
        const next = firstNotedAfter(seen, one.channel, one.upTo, inTime);
        forget(one.channel);
        if (next !== undefined) {
          keepDiscord(host.kept, freshAs(one.channel), next);
        }
      }
    };
    // Read, with nothing new to the agent in it: brought as far as it was read all the same.
    settle(news.filter((one) => one.fresh.length === 0));
    // A refusal is said once, by its reason: written in again, the channel is read again, and
    // said again only where Discord answers otherwise. One still to be said stays noted until
    // the console took the wake that says it.
    const refused = gathered.refused.filter((one) => {
      if (host.kept.get(refusedAs(one.channel)) !== one.why) {
        return true;
      }
      letGo(one.channel);
      return false;
    });
    if (refused.length > 0) {
      host.log(
        `the discord wake source could not read ${refused.length === 1 ? "a channel" : `${refused.length} channels`} it gathers (${[...new Set(refused.map((one) => one.why))].join(", ")})`,
      );
    }
    if (channels.length === 0 && unread.length === 0 && refused.length === 0) {
      return;
    }
    const first: WakePart = {
      says: `Gathered from Discord: what was written in channels you follow since you were last handed them, none of which woke you. It is news: read it, and answer only where your word is needed, as a reply to the message: ${lineToRun("console agent say discord:<channel>:<message> --seen <message>")}`,
    };
    const rest: WakePart[] = [];
    // Of those noted past what one wake reads, so many are named; the others wait on.
    const named = unread.slice(0, MAX_GATHER_NAMED);
    if (named.length > 0) {
      rest.push({
        says: `Written in too, and not read for this wake: ${named
          .map((one) => one.channel)
          .join(
            ", ",
          )}${unread.length > named.length ? ` and ${unread.length - named.length} more, left for the next` : ""}. Read one: ${readLine("discord:<channel>", DISCORD_MESSAGES_DEFAULT)}`,
      });
    }
    const unanswered = refused.filter((one) => one.why === NO_MESSAGES);
    const whys = (those: typeof refused): string =>
      those.map((one) => `${one.channel} (${one.why})`).join(", ");
    const denied = refused.filter((one) => one.why !== NO_MESSAGES && one.lasting !== true);
    if (denied.length > 0) {
      rest.push({ says: `Written in too, and refused to your bot by Discord: ${whys(denied)}` });
    }
    const notRead = refused.filter((one) => one.lasting === true);
    if (notRead.length > 0) {
      rest.push({
        says: `Written in too, and not read ${MAX_GATHER_PASSING} times in a row: ${whys(notRead)}. Read one: ${readLine("discord:<channel>", DISCORD_MESSAGES_DEFAULT)}`,
      });
    }
    if (unanswered.length > 0) {
      rest.push({
        says: `Written in too, and read as holding no message at all: ${unanswered
          .map((one) => one.channel)
          .join(
            ", ",
          )}. Discord answers so where a bot may see a channel and not read its history (the permission Read Message History)`,
      });
    }
    // The channels a person wrote in first, whole for as many as fit, and a line for each of the
    // others (`gatheredWithin`).
    const { parts, whole, places } = gatheredWithin(first, channels, rest);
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
    for (const one of named) {
      forget(one.channel);
    }
    // Said, and kept by its reason. Noted no more until something is written there again where
    // Discord refused it; read on where it failed, since what fails passes.
    for (const one of refused) {
      if (one.lasting === true) {
        count.anew(one.channel);
      } else {
        letGo(one.channel);
      }
      keepDiscord(host.kept, refusedAs(one.channel), one.why);
    }
  };
  // From the moment a channel's read is asked until the hand-over is through with it, what is
  // noted there is remembered (`DiscordSeen`).
  for (const one of asked) {
    seen.set(one.channel, []);
  }
  try {
    await handOver();
  } finally {
    for (const one of asked) {
      seen.delete(one.channel);
    }
  }
}
