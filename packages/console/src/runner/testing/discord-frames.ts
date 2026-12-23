import { snowflakeAt } from "../discord-rest.js";
import { BOT, CHANNEL, SERVER, THREAD, TOM } from "./discord.js";

// Invented events of Discord's gateway for the tests of the `discord` wake source: shaped as
// its documentation shapes them, each with what a test says otherwise.

/** The moment the tests' machine begins at (`fakeDiscord`). */
export const AT = 1_800_000_000_000;
export const ROLE = "500000000000000001";
export const OTHER_ROLE = "500000000000000002";
export const OTHER_CHANNEL = "700000000000000009";

/** The id of a message written so long before the tests' moment, the `n`th of that millisecond. */
export const idAt = (before = 0, n = 0): string =>
  String(BigInt(snowflakeAt(AT - before)) + BigInt(n));

/** A message someone typed in a channel of a server, as an event of the gateway carries one. */
export const typed = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: idAt(),
  channel_id: CHANNEL,
  guild_id: SERVER,
  author: { id: TOM, username: "tom", global_name: "Tom", bot: false },
  content: "Are you there?",
  type: 0,
  flags: 0,
  mentions: [],
  mention_roles: [],
  mention_everyone: false,
  attachments: [],
  embeds: [],
  ...over,
});

/** A server as Discord sends one when a session begins: one channel, no thread, and the bot's own member with one role. */
export const serverOf = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: SERVER,
  channels: [{ id: CHANNEL, type: 0, last_message_id: null }],
  threads: [],
  members: [{ user: { id: BOT }, roles: [ROLE] }],
  ...over,
});

/** A thread under the channel, as an event carries one. */
export const threadOf = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: THREAD,
  type: 11,
  guild_id: SERVER,
  parent_id: CHANNEL,
  thread_metadata: { archived: false, locked: false },
  ...over,
});
