import type { DiscordHeard } from "./discord-event.js";
import { discordAccountsOf, discordWriterOf, wordsAmong } from "./discord-message.js";
import { isSnowflake, momentOfSnowflake, snowflakeBefore } from "./discord-rest.js";
import {
  consoleStands,
  type OutsideQuiet,
  type OutsiderShape,
  type OutsiderTaken,
  outsidersOf,
  standsSaid,
  type WriterStands,
} from "./messenger-outsiders.js";
import { within } from "./messenger-reads.js";
import { NO_WRITERS } from "./messenger-writers.js";
import type { WakeHost } from "./types.js";

// Who wrote decides whether what is said to an agent account at Discord wakes it at once
// (ADR-0354). A server at Discord is open to whoever is let in, so a writer the console knows
// nobody for is outside it: there is no full member of a workspace to tell from a guest, as
// there is at Slack.

/** What is Discord's own in what the source keeps and says of what outsiders wrote. */
export const DISCORD_OUTSIDE: OutsiderShape = {
  source: "discord",
  messenger: "Discord",
  writer: isSnowflake,
  place: isSnowflake,
  message: isSnowflake,
  before: snowflakeBefore,
  writtenAt: momentOfSnowflake,
  who: (writer) => `the account ${writer}`,
  where: (place) => `the place ${place}`,
};

/**
 * How a message said to the agent is taken (ADR-0354), by who wrote it and what the account
 * said of them: it wakes, at once or once its writer is done; it is held for the hand-over of
 * what outsiders wrote; or it is left, with a count.
 *
 * Who wrote is what the console says of the account (`consoleStands`), asked as the wake's
 * first line asks it (`discordAccountsOf`): as an account of the server the message was
 * written in and of the bot's other servers, since Discord gives an account one id wherever
 * it writes. The best answer counts, and is remembered by the account: a supervisor wakes at
 * once wherever they write, and so does a member; an account that is nobody's in any server
 * the console is told the accounts of is outside, also where it writes in a server the
 * console is told nothing of; and where the console is told of none of them, no plugin
 * telling it the accounts of any, the message wakes as it always did. Where the console did
 * not answer in time it wakes as well, and is never left by the account's word
 * (`unanswered`). What a webhook posted wakes as it did, which is nobody's account, and so
 * does everything on a host that says no moment, which hands nothing over.
 */
export async function discordTaken(
  host: WakeHost,
  heard: DiscordHeard,
  servers: readonly string[],
  reading: AbortSignal,
): Promise<OutsiderTaken> {
  const { message, where } = heard;
  const author = message.author;
  if (author === undefined || author.webhook || host.now === undefined) {
    return "wake";
  }
  const outside = outsidersOf(host, DISCORD_OUTSIDE);
  // Asked within one wait of its own, whatever waits behind this message: a writer nothing
  // is known of would wake at once.
  const patient =
    reading.aborted && reading.reason !== "stopped" ? new AbortController().signal : reading;
  const stands = await within(host, patient, async (until): Promise<WriterStands> => {
    const was = outside.stood(author.id);
    if (was !== undefined) {
      return was;
    }
    // As an account of the server it was written in and of the bot's other servers: the
    // console's best answer of them counts, and is remembered by the account alone.
    const said = await consoleStands(host, discordAccountsOf(message, servers), [], until);
    const now: WriterStands = said === "stranger" ? "outsider" : said;
    outside.stands(author.id, now);
    return now;
  });
  return outside.take({
    writer: author.id,
    place: where.id,
    message: message.id,
    stands,
    waits: heard.waits,
    direct: where.direct,
    who: `${discordWriterOf(message, NO_WRITERS, servers)}${standsSaid(stands)}`,
    where: where.direct
      ? `the direct conversation ${where.id}`
      : where.thread
        ? `the thread ${where.id}`
        : `the channel ${where.id}`,
    // As a wake carries a message among others: its words without what the console takes in
    // no text, and a mark for a file, a sticker and what hangs under it.
    words: wordsAmong(message, heard.me),
  });
}

/**
 * Of what a read found said to the agent in a place and a wake is owed still, the one that
 * wakes (ADR-0354): each is taken by who wrote it, the oldest first, as an event of it would
 * have been, so that whoever outside wrote last there hides nobody's message. What someone
 * outside wrote is held for the hand-over, each one counted, or left by the account's word
 * (`quiet` says which, by the message's id); the latest of the others wakes, and where several
 * of an outsider's would each have woken at once, the one wake carries the earlier ones and
 * counts once. Nothing where there is nothing to take by who wrote: the read's own choice
 * wakes as it did, on a host that hands nothing over say.
 */
export async function discordWakesAmong(
  host: WakeHost,
  ones: readonly DiscordHeard[],
  servers: readonly string[],
  reading: AbortSignal,
  quiet: OutsideQuiet,
): Promise<{ readonly wakes: DiscordHeard | undefined } | undefined> {
  if (host.now === undefined || ones.length === 0) {
    return undefined;
  }
  const outside = outsidersOf(host, DISCORD_OUTSIDE);
  let wakes: DiscordHeard | undefined;
  let settled: string | undefined;
  for (const one of ones) {
    const how = await discordTaken(host, one, servers, reading);
    if (how === "held" || how === "left") {
      // What was said to others in a thread, past its writer's bound, is neither.
      if (!one.waits) {
        quiet.set(one.message.id, how === "held" ? "gathered" : "left");
      }
      continue;
    }
    if (settled !== undefined) {
      outside.folded(settled);
    }
    settled = how === "settle" ? one.message.author?.id : undefined;
    wakes = one;
  }
  return { wakes };
}
