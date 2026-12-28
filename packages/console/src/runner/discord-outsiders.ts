import type { DiscordHeard } from "./discord-event.js";
import { discordAccountsOf, discordWriterOf } from "./discord-message.js";
import { isSnowflake, momentOfSnowflake, snowflakeBefore } from "./discord-rest.js";
import {
  consoleStands,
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
 * first line asks it: as an account of the server the message was written in, and for a direct
 * conversation, which is of no server, as one of each server the bot is in, the first few. A
 * supervisor and a member wake at once; an account of a server the console is told the
 * accounts of that is nobody's is outside; and where the console says nothing, no plugin
 * telling it the accounts of the server or no answer in time, the message wakes as it always
 * did. So does what a webhook posted, which is nobody's account, and everything on a host that
 * says no moment, which hands nothing over.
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
    words: typeof message.shown.content === "string" ? message.shown.content : "",
  });
}
