import type { DiscordHeard, DiscordWhere } from "./discord-event.js";
import { directAs } from "./discord-kept.js";
import { discordAccountsOf, discordWriterOf, wordsAmong } from "./discord-message.js";
import { isSnowflake, momentOfSnowflake, snowflakeBefore } from "./discord-rest.js";
import {
  consoleStands,
  type OutsideGap,
  type OutsideQuiet,
  type OutsiderRead,
  type OutsiderShape,
  type OutsiderTaken,
  type OutsideWakes,
  outsidersOf,
  patientOf,
  standsSaid,
  type WriterStands,
  wakesAmong,
} from "./messenger-outsiders.js";
import { within } from "./messenger-reads.js";
import { NO_WRITERS } from "./messenger-writers.js";
import type { WakeHost } from "./types.js";

// Who wrote decides whether what is said to an agent account at Discord wakes it at once
// (ADR-0354). A server at Discord is open to whoever is let in, so a writer the console knows
// nobody for is outside it: there is no full member of a workspace to tell from a guest, as
// there is at Slack.

/** Where whoever writes to the account directly does, as what is said of a writer is kept by it: in no server. */
const DIRECTLY = "direct";

/** What is Discord's own in what the source keeps and says of what outsiders wrote. */
export const DISCORD_OUTSIDE: OutsiderShape = {
  source: "discord",
  messenger: "Discord",
  writer: isSnowflake,
  place: isSnowflake,
  message: isSnowflake,
  before: snowflakeBefore,
  writtenAt: momentOfSnowflake,
  // The id of a direct conversation is one as any channel's: it is one the source heard in.
  direct: (place, kept) => kept.has(directAs(place)),
  who: (writer) => `the account ${writer}`,
  where: (place) => `the place ${place}`,
};

/** The channel whoever writes in a place reads, for whether people outside read it (ADR-0373): a thread's is the one it is under, where that is known, and a direct conversation has none. */
export const discordChannelRead = (where: DiscordWhere): string | undefined =>
  where.direct ? undefined : where.thread ? (where.parent ?? where.id) : where.id;

/** Whether people outside read the place a message was written in, as far as the source knows. */
export function discordReadOutside(
  host: Pick<WakeHost, "kept" | "now">,
  where: DiscordWhere,
): boolean {
  const channel = discordChannelRead(where);
  return channel !== undefined && outsidersOf(host, DISCORD_OUTSIDE).outsideReads(channel);
}

/**
 * How a message said to the agent is taken (ADR-0354), by who wrote it and what the account
 * said of them: it wakes, at once or once its writer is done; it is held for the hand-over of
 * what outsiders wrote; or it is left, with a count.
 *
 * Who wrote is what the console says of the account (`consoleStands`), asked as the wake's
 * first line asks it (`discordAccountsOf`): as an account of the server the message was
 * written in and of the bot's other servers, since Discord gives an account one id wherever
 * it writes. The best answer counts: a supervisor wakes at once wherever they write, and so
 * does a member, remembered by the account; an account that is nobody's in any server the
 * console is told the accounts of is outside, also where it writes in a server the console is
 * told nothing of; and where the console is told of none of them, no plugin telling it the
 * accounts of any, the message wakes as it always did. Another console the account is a member
 * of (ADR-0394) speaks for a server it is told of itself, and what it says is remembered for
 * that one: there a member of it wakes within the outsiders' bounds, and anyone else nobody
 * knows is outside. Of whoever writes directly it says only that they are a member there. Where
 * the console did
 * not answer in time it wakes as well, and is never left by the account's word
 * (`unanswered`). What a webhook posted wakes as it did, which is nobody's account, and so
 * does everything on a host that says no moment, which hands nothing over. `found` says how a
 * read hands the message on, where one found it.
 */
export async function discordTaken(
  host: WakeHost,
  heard: DiscordHeard,
  servers: readonly string[],
  reading: AbortSignal,
  found: OutsiderRead = {},
): Promise<OutsiderTaken> {
  const { message, where } = heard;
  const author = message.author;
  if (author === undefined || author.webhook || host.now === undefined) {
    return "wake";
  }
  const outside = outsidersOf(host, DISCORD_OUTSIDE);
  const stands = await within(host, patientOf(reading), async (until): Promise<WriterStands> => {
    const at = message.server ?? DIRECTLY;
    const was = outside.stood(author.id, at);
    if (was !== undefined) {
      return was;
    }
    // As an account of the server it was written in and of the bot's other servers: the
    // console's best answer of them counts.
    const said = await consoleStands(host, discordAccountsOf(message, servers), [], until);
    const now: WriterStands = said === "stranger" || said === "unasked" ? "outsider" : said;
    outside.stands(author.id, now, said !== "unasked", at);
    return now;
  });
  return outside.take({
    writer: author.id,
    place: where.id,
    message: message.id,
    stands,
    waits: heard.waits,
    direct: where.direct,
    channel: discordChannelRead(where),
    app: author.bot,
    who: `${discordWriterOf(message, NO_WRITERS, servers)}${standsSaid(stands)}`,
    where: where.direct
      ? `the direct conversation ${where.id}`
      : where.thread
        ? `the thread ${where.id}`
        : `the channel ${where.id}`,
    // As a wake carries a message among others: its words without what the console takes in
    // no text, and a mark for a file, a sticker and what hangs under it.
    words: heard.bare === true ? undefined : wordsAmong(message, heard.me),
    ...found,
  });
}

/**
 * Of what a read found said to the agent in a place and a wake is owed still, the one that
 * wakes, by who wrote each (`wakesAmong`).
 */
export const discordWakesAmong = (
  host: WakeHost,
  ones: readonly DiscordHeard[],
  servers: readonly string[],
  reading: AbortSignal,
  quiet: OutsideQuiet,
  gap?: OutsideGap,
  behind?: boolean,
): Promise<OutsideWakes<DiscordHeard> | undefined> =>
  wakesAmong(
    host,
    DISCORD_OUTSIDE,
    ones,
    ({ message, where, waits, bare }) => ({
      writer: message.author?.webhook === true ? undefined : message.author?.id,
      at: message.server ?? DIRECTLY,
      place: where.id,
      within: where.id,
      message: message.id,
      waits,
      whole: bare !== true,
      name: message.id,
      accounts: () => discordAccountsOf(message, servers),
    }),
    (one, found) => discordTaken(host, one, servers, reading, found),
    quiet,
    { signal: reading, gap, behind },
  );
