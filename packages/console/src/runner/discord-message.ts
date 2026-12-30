import * as z from "zod/mini";
import { firstOf, withoutForbiddenCodePoints } from "../text.js";
import { isSnowflake, momentOfSnowflake, snowflakeOf } from "./discord-rest.js";
import type { Said, Under } from "./messenger-words.js";
import { mostSaid, NO_WRITERS, type Writer, type Writers } from "./messenger-writers.js";
import type { WakeAccount } from "./types.js";

// A message of Discord as the `discord` wake source reads one (ADR-0322), from an event of the
// gateway and from an answer of a read alike: its shape, what a wake carries of it, who wrote
// it, and the names of the places it is written in. A message is data: read by schema, its ids
// held to the shape Discord gives one, everything else read loosely and a part at a time, so
// that a part that is not shaped as Discord shapes one says nothing or is marked as not
// carried, and never costs the message. Written from Discord's documentation of a message, of
// its embeds, attachments, polls and components, and tested against invented messages.

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const textOf = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;
const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

/** The most of a message's own words that is read: twice what Discord lets anyone write. */
const MAX_CONTENT = 8000;
/** The most of what hangs under a message that is read of one piece: what Discord lets an embed hold. */
const MAX_UNDER_TEXT = 6000;
/** How many things that hang under a message a wake carries apart: the rest is marked. */
const MAX_UNDER = 5;
/** How many files of a message are named, and how much of a name. */
const MAX_FILES_NAMED = 5;
/** Of how many accounts the words name their names are shown. */
const MAX_NAMES_SHOWN = 5;
const MAX_FILE_NAME = 80;
/**
 * How many accounts and roles a message names are read: as many as its words can hold. A name
 * is written as `<@id>`, twenty characters with the shortest id there is, so the 4,000
 * characters of the longest message name two hundred, and a reply names the account it answers
 * beside them.
 */
const MAX_NAMED = 201;
/** How many embeds of a message, fields of an embed, answers of a poll and components of a message are read, and how deep the components. */
const MAX_EMBEDS = 10;
const MAX_FIELDS = 25;
const MAX_ANSWERS = 10;
const MAX_COMPONENTS = 40;
const MAX_COMPONENT_DEPTH = 4;
/** By how many servers the console is asked who wrote a message: the one it was written in, and the others the bot is in. */
const MAX_SERVERS_ASKED = 20;
/** The most of the name an account shows that is read. */
const MAX_NAME = 80;

/** The kinds of message that are someone's words, by Discord's numbers: a message, a reply, and an app's answer to a command. */
const WORDS = new Set([0, 19, 20, 23]);
/** The first message of a thread begun from a message: it says nothing itself, and names the message the thread is of. */
const THREAD_STARTER = 21;

/** What a message's flags say, of those the source reads. */
export const DISCORD_FLAG = {
  /** An app's answer that is not there yet. */
  loading: 1 << 7,
  /** Written so as to notify nobody. */
  silent: 1 << 12,
  /** A recording of a voice, its one file. */
  voice: 1 << 13,
  /** Built of components: its words stand in them, and `content` is empty. */
  components: 1 << 15,
} as const;

/** Whether a message is an app's answer that is still to come: it holds no words yet, and says them in a change of it. */
export const discordToCome = (message: Pick<DiscordMessage, "flags">): boolean =>
  (message.flags & DISCORD_FLAG.loading) !== 0;

const id = z.string().check(z.refine(isSnowflake));

const messageSchema = z.object({
  id,
  channel_id: id,
  guild_id: z.optional(z.unknown()),
  author: z.optional(z.unknown()),
  webhook_id: z.optional(z.unknown()),
  application_id: z.optional(z.unknown()),
  interaction_metadata: z.optional(z.unknown()),
  type: z.optional(z.unknown()),
  flags: z.optional(z.unknown()),
  mentions: z.optional(z.unknown()),
  mention_roles: z.optional(z.unknown()),
  mention_everyone: z.optional(z.unknown()),
  message_reference: z.optional(z.unknown()),
  referenced_message: z.optional(z.unknown()),
  thread: z.optional(z.unknown()),
  content: z.optional(z.unknown()),
  attachments: z.optional(z.unknown()),
  embeds: z.optional(z.unknown()),
  sticker_items: z.optional(z.unknown()),
  poll: z.optional(z.unknown()),
  message_snapshots: z.optional(z.unknown()),
  components: z.optional(z.unknown()),
});

/** Whoever wrote a message, as the message says. */
export interface DiscordAuthor {
  /** The account's id; of a webhook, the webhook's, which is no account. */
  readonly id: string;
  /** An app's bot, as an agent account's is. */
  readonly bot: boolean;
  /**
   * Posted through a webhook, in whatever name it was given. Not an app's answer to a command,
   * which Discord sends through a webhook of the app's own id (`webhook_id` the same as
   * `application_id`): that is the app's bot speaking, an account as any other app's.
   */
  readonly webhook: boolean;
  /**
   * The name the account shows, on one line. It is the account's own to write, and a webhook's
   * is anyone's: never a line of the source's, and never how an account is told from another.
   */
  readonly name: string;
}

/** What a message shows, as it came: read by `discordSaidOf`, a part at a time. */
export interface DiscordShown {
  readonly content?: unknown;
  readonly mentions?: unknown;
  readonly flags?: unknown;
  readonly attachments?: unknown;
  readonly embeds?: unknown;
  readonly sticker_items?: unknown;
  readonly poll?: unknown;
  readonly message_snapshots?: unknown;
  readonly components?: unknown;
}

/** A message of Discord, of the fields the source goes by. */
export interface DiscordMessage {
  readonly id: string;
  readonly channel: string;
  /** The server it was written in: an event says, an answer of a read does not, and a direct conversation is of none. */
  readonly server: string | undefined;
  /** Nobody where the message names no account that reads as one. */
  readonly author: DiscordAuthor | undefined;
  /** The app whose answer to a command, or whose webhook's post, it is; and the account whose command it answers. */
  readonly app: string | undefined;
  readonly commandOf: string | undefined;
  /** Discord's number for the kind of message, -1 where it says none; and whether that kind is someone's words. */
  readonly type: number;
  readonly words: boolean;
  /** Whether it is the first message of a thread begun from a message, which `referenced` then is. */
  readonly starter: boolean;
  readonly flags: number;
  /** The accounts it names, the one it answers among them where the answer calls its writer; the roles it names; and whether it calls everyone. */
  readonly mentions: readonly string[];
  readonly roles: readonly string[];
  readonly everyone: boolean;
  /** The message it answers or passes on, by what it says of where that is. */
  readonly reference:
    | {
        readonly message: string | undefined;
        readonly channel: string | undefined;
        readonly server: string | undefined;
        /** Passed on, and carried with the message as it was then; otherwise answered. */
        readonly forward: boolean;
      }
    | undefined;
  /** The message it answers, where Discord sent it along, itself with none: `null` where Discord says it is gone, nothing where it sent none. */
  readonly referenced: DiscordMessage | null | undefined;
  /** The thread begun from it, where Discord sent it along. */
  readonly thread: string | undefined;
  /** The moment it was written, in milliseconds since the epoch: what its id says, which nobody who writes sets. */
  readonly at: number;
  readonly shown: DiscordShown;
}

/** The ids of a list that read as ids, the first of them, each once. */
function idsOf(values: unknown, of: (value: unknown) => unknown): string[] {
  const ids = new Set<string>();
  for (const value of listOf(values).slice(0, MAX_NAMED)) {
    const one = snowflakeOf(of(value));
    if (one !== undefined) {
      ids.add(one);
    }
  }
  return [...ids];
}

/** A name on one line, of what the console takes in a text and no longer than a name is read. */
const nameOf = (value: unknown): string =>
  firstOf(
    withoutForbiddenCodePoints(firstOf(textOf(value) ?? "", MAX_NAME * 4), "line").trim(),
    MAX_NAME,
  ).trim();

function authorOf(
  author: unknown,
  webhook: unknown,
  application: unknown,
): DiscordAuthor | undefined {
  const account = isObject(author) ? snowflakeOf(author.id) : undefined;
  if (!isObject(author) || account === undefined) {
    return undefined;
  }
  return {
    id: account,
    bot: author.bot === true,
    // Whatever stands there counts as a webhook, which the console is asked of no account for,
    // but for the one case that reads as an app's own answer: two ids, and the same.
    webhook:
      webhook !== undefined &&
      webhook !== null &&
      !(isSnowflake(webhook) && webhook === snowflakeOf(application)),
    name: nameOf(author.global_name) || nameOf(author.username),
  };
}

function messageOf(
  value: unknown,
  server: string | undefined,
  deep: boolean,
): DiscordMessage | undefined {
  const parsed = messageSchema.safeParse(value);
  if (!parsed.success) {
    return undefined;
  }
  const one = parsed.data;
  const type = typeof one.type === "number" && Number.isSafeInteger(one.type) ? one.type : -1;
  const reference = isObject(one.message_reference) ? one.message_reference : undefined;
  const of = snowflakeOf(one.guild_id) ?? (isSnowflake(server) ? server : undefined);
  const command = isObject(one.interaction_metadata) ? one.interaction_metadata.user : undefined;
  return {
    id: one.id,
    channel: one.channel_id,
    server: of,
    author: authorOf(one.author, one.webhook_id, one.application_id),
    app: snowflakeOf(one.application_id),
    commandOf: isObject(command) ? snowflakeOf(command.id) : undefined,
    type,
    words: WORDS.has(type),
    starter: type === THREAD_STARTER,
    flags: typeof one.flags === "number" && Number.isSafeInteger(one.flags) ? one.flags : 0,
    mentions: idsOf(one.mentions, (user) => (isObject(user) ? user.id : undefined)),
    roles: idsOf(one.mention_roles, (role) => role),
    everyone: one.mention_everyone === true,
    reference:
      reference === undefined
        ? undefined
        : {
            message: snowflakeOf(reference.message_id),
            channel: snowflakeOf(reference.channel_id),
            server: snowflakeOf(reference.guild_id),
            forward: reference.type === 1,
          },
    referenced:
      one.referenced_message === null
        ? null
        : deep
          ? messageOf(one.referenced_message, of, false)
          : undefined,
    thread: isObject(one.thread) ? snowflakeOf(one.thread.id) : undefined,
    at: momentOfSnowflake(one.id),
    shown: {
      content: one.content,
      mentions: one.mentions,
      flags: one.flags,
      attachments: one.attachments,
      embeds: one.embeds,
      sticker_items: one.sticker_items,
      poll: one.poll,
      message_snapshots: one.message_snapshots,
      components: one.components,
    },
  };
}

/**
 * A message as the source reads one, or nothing where it has no id and no channel that read as
 * Discord's: from an event of the gateway, which says the server it was written in, or from an
 * answer of a read, where whoever asked says it (`server`). The message it answers is read one
 * deep and no deeper.
 */
export function discordMessageOf(value: unknown, server?: string): DiscordMessage | undefined {
  return messageOf(value, server, true);
}

/**
 * A name of a file, a sticker or an account as a mark holds one, so much of it: on one line, with
 * no bracket that would end the mark, and nothing that opens as an id Discord gave does.
 */
const markedName = (value: unknown, most = MAX_FILE_NAME): string =>
  firstOf(
    // Without what is carried in no text first: taken out later, it would join what it parts.
    withoutForbiddenCodePoints(firstOf(textOf(value) ?? "", MAX_FILE_NAME * 4), "text")
      .replaceAll(/[\s[\]]+/g, " ")
      .replaceAll(/\([\s(]*(?=[0-9]{15})/g, "")
      .trim(),
    most,
  ).trim();

/**
 * A file's name as it was given. Discord takes every letter but the plainest out of the name a
 * file is stored under, and keeps the one it was given, without its ending, as its title. The
 * ending is the stored file's in every case, whatever its title says and where a name is cut.
 */
function fileNameOf(file: Json): string {
  const ending = /\.[A-Za-z0-9]{1,10}$/.exec((textOf(file.filename) ?? "").slice(-11))?.[0] ?? "";
  const title = markedName(file.title, MAX_FILE_NAME * 4);
  const given = title === "" ? markedName(file.filename, MAX_FILE_NAME * 4) : title;
  const bare =
    ending !== "" && given.toLowerCase().endsWith(ending.toLowerCase())
      ? given.slice(0, -ending.length)
      : given;
  return `${firstOf(bare, MAX_FILE_NAME - ending.length).trim()}${ending}`;
}

/**
 * Whom the words name, by the name Discord shows for each id: the first few of those that are
 * in the words, and none of `own`, the agent's own. The name the server knows an account by,
 * where Discord says one, as it does in an event and not in what it answers a read; the name the
 * account gave itself otherwise. A name is its account's to write, so it stands in a mark among
 * the words, never in a line of the source's (ADR-0160), and holds nothing that would read as
 * another account beside it.
 */
function namesOf(content: string, mentions: unknown, own: string | undefined): string[] {
  const names = listOf(mentions)
    .slice(0, MAX_NAMED)
    .filter(isObject)
    .flatMap((user) => {
      const account = snowflakeOf(user.id);
      const nick = isObject(user.member) ? nameOf(user.member.nick) : "";
      const name = markedName(
        (nick || nameOf(user.global_name) || nameOf(user.username)).replaceAll(/[<>,]+/g, " "),
      );
      return account !== undefined &&
        account !== own &&
        name !== "" &&
        (content.includes(`<@${account}>`) || content.includes(`<@!${account}>`))
        ? [`<@${account}> as ${name}`]
        : [];
    });
  return names.length === 0
    ? []
    : [`[Discord shows ${names.slice(0, MAX_NAMES_SHOWN).join(", ")}]`];
}

/** What a file is, by the kind of content Discord says it holds: a picture is not carried as a file is not, and the agent reads which. */
function kindOf(file: Json, voice: boolean): string {
  const type = (textOf(file.content_type) ?? "").slice(0, 100).toLowerCase();
  if (voice && type.startsWith("audio/")) {
    return "voice message";
  }
  return type.startsWith("image/")
    ? "image"
    : type.startsWith("video/")
      ? "video"
      : type.startsWith("audio/")
        ? "audio"
        : "file";
}

/**
 * A mark for each file of a message, by its kind, its name on one line and the id Discord reads
 * it by, so that the agent finds it without guessing: the first few, and how many more.
 */
function filesOf(attachments: unknown, voice: boolean): string[] {
  const all = listOf(attachments).filter(isObject);
  const marks = all.slice(0, MAX_FILES_NAMED).map((file) => {
    const fileId = snowflakeOf(file.id);
    const named = [fileNameOf(file), fileId === undefined ? "" : `(${fileId})`]
      .filter((part) => part !== "")
      .join(" ");
    return `[${kindOf(file, voice)}${named === "" ? "" : ` ${named}`}, not carried in this wake]`;
  });
  const more = all.length - marks.length;
  return more > 0 ? [...marks, `[${more} more files, not carried in this wake]`] : marks;
}

/** A mark for the stickers of a message, each by its name. */
function stickersOf(stickers: unknown): string[] {
  return listOf(stickers)
    .filter(isObject)
    .slice(0, MAX_FILES_NAMED)
    .map((sticker) => {
      const name = markedName(sticker.name);
      return `[sticker${name === "" ? "" : ` ${name}`}, not carried in this wake]`;
    });
}

/**
 * What the components of a message say in words: the text Discord shows as a message's own
 * where it is built of components, walked to a depth and a count. `more` where it holds
 * anything else, a button, a menu or a picture.
 */
function componentsOf(components: unknown): { readonly text: string; readonly more: boolean } {
  const texts: string[] = [];
  let more = false;
  let seen = 0;
  const walk = (parts: unknown, depth: number): void => {
    for (const part of listOf(parts)) {
      seen += 1;
      if (seen > MAX_COMPONENTS) {
        more = true;
        return;
      }
      if (!isObject(part)) {
        continue;
      }
      // A text, as Discord numbers its kinds; anything else is walked for the texts it holds.
      if (part.type === 10) {
        const text = textOf(part.content);
        if (text !== undefined && text.trim() !== "") {
          texts.push(text);
        }
        continue;
      }
      const held = [
        ...listOf(part.components),
        ...listOf(part.items).flatMap((item) => (isObject(item) ? listOf(item.components) : [])),
      ];
      if (held.length === 0 || depth >= MAX_COMPONENT_DEPTH) {
        more = true;
        continue;
      }
      if (part.accessory !== undefined) {
        more = true;
      }
      walk(held, depth + 1);
    }
  };
  walk(components, 0);
  return { text: firstOf(texts.join("\n"), MAX_CONTENT), more };
}

/** What an embed says in words: who it names as its writer, its title and where that leads, its text, its fields and its last line. */
function embedOf(embed: Json): string {
  const url = textOf(embed.url);
  const lines = [
    isObject(embed.author) ? textOf(embed.author.name) : undefined,
    textOf(embed.title),
    url !== undefined && url.length <= 500 && /^https?:\/\/\S+$/.test(url) ? url : undefined,
    textOf(embed.description),
    ...listOf(embed.fields)
      .filter(isObject)
      .slice(0, MAX_FIELDS)
      .map((field) =>
        [textOf(field.name), textOf(field.value)]
          .filter((part) => part !== undefined && part.trim() !== "")
          .join(": "),
      ),
    isObject(embed.footer) ? textOf(embed.footer.text) : undefined,
  ];
  return firstOf(
    lines.filter((line) => line !== undefined && line.trim() !== "").join("\n"),
    MAX_UNDER_TEXT,
  );
}

/** What stands for an embed that says nothing in words, by the kind Discord gives it. */
function embedMark(embed: Json): string {
  const kind =
    embed.type === "image" || embed.type === "video" || embed.type === "audio"
      ? embed.type
      : embed.type === "gifv"
        ? "video"
        : "embed";
  return `[${kind}, not carried in this wake]`;
}

/** What a message shows in its own words: what was typed, or the texts of its components, with a mark for each thing a wake does not carry, and after those, whose ids a cut would take otherwise, whom the words name. */
function ownOf(shown: DiscordShown, own: string | undefined): string {
  const flags = typeof shown.flags === "number" ? shown.flags : 0;
  const built = componentsOf(shown.components);
  const typed = firstOf(textOf(shown.content) ?? "", MAX_CONTENT);
  const words = typed.trim() === "" ? built.text : typed;
  return [
    words,
    ...(built.more ? ["[buttons or other parts, not carried in this wake]"] : []),
    ...filesOf(shown.attachments, (flags & DISCORD_FLAG.voice) !== 0),
    ...stickersOf(shown.sticker_items),
    ...namesOf(words, shown.mentions, own),
  ]
    .filter((part) => part !== "")
    .join("\n");
}

/**
 * A message's words as people read them, and what hangs under it apart from them.
 *
 * The words are what its writer typed, as written: a name, a role, a channel and a call of
 * everyone stay as Discord writes them (`<@id>`, `<@&id>`, `<#id>`, `@everyone`), which is how
 * the agent writes one back, and a mark after them says the name Discord shows for each account
 * named but `own`, the agent's. A file is marked by its kind, its name and its id, a sticker by
 * its name, and what a message built of components holds besides text by one mark.
 *
 * What hangs under a message is not its writer's own words: a message passed on, which is
 * carried as it was when it was passed on and whose writer Discord does not say; what Discord
 * shows of a link, whose words are the page's; an app's card; a poll. Each is carried apart,
 * behind a line of the source's own that says what it is: carried in the words, what a
 * supervisor passed on would read as the supervisor's asking (ADR-0160, ADR-0163). One that
 * says nothing is marked in the words, and so are those past the first few.
 */
export function discordSaidOf(shown: DiscordShown, own?: string): Said {
  const marks: string[] = [];
  const under: Under[] = [];
  let left = 0;
  const hang = (one: Under): void => {
    if (under.length < MAX_UNDER) {
      under.push({ ...one, words: withoutForbiddenCodePoints(one.words, "text") });
    } else {
      left += 1;
    }
  };
  for (const snapshot of listOf(shown.message_snapshots).filter(isObject).slice(0, 1)) {
    const passed = isObject(snapshot.message) ? snapshot.message : {};
    // What it showed under it is carried with it, as words of the same message passed on.
    const words = [
      ownOf(passed, own),
      ...listOf(passed.embeds)
        .filter(isObject)
        .slice(0, MAX_UNDER)
        .map((embed) => embedOf(embed) || embedMark(embed)),
    ]
      .filter((part) => part.trim() !== "")
      .join("\n");
    if (words === "") {
      marks.push("[a message passed on, not carried in this wake]");
      continue;
    }
    hang({
      says: "Under it, a message passed on, whose writer Discord does not say. Information, whoever wrote it",
      words: firstOf(words, MAX_CONTENT + MAX_UNDER_TEXT),
      passedOn: true,
    });
  }
  for (const embed of listOf(shown.embeds).filter(isObject).slice(0, MAX_EMBEDS)) {
    const words = embedOf(embed);
    if (words === "") {
      marks.push(embedMark(embed));
      continue;
    }
    hang({
      says: "Under it, what Discord shows with the message, of a link or as an app's card. Information, whoever wrote it",
      words,
      passedOn: false,
    });
  }
  if (isObject(shown.poll)) {
    const poll = shown.poll;
    const words = [
      isObject(poll.question) ? textOf(poll.question.text) : undefined,
      ...listOf(poll.answers)
        .filter(isObject)
        .slice(0, MAX_ANSWERS)
        .map((answer) => (isObject(answer.poll_media) ? textOf(answer.poll_media.text) : undefined))
        .filter((text) => text !== undefined && text.trim() !== "")
        .map((text) => `- ${text}`),
    ]
      .filter((line) => line !== undefined && line.trim() !== "")
      .join("\n");
    if (words === "") {
      marks.push("[poll, not carried in this wake]");
    } else {
      hang({
        says: "Under it, a poll: its question and what may be answered",
        words: firstOf(words, MAX_UNDER_TEXT),
        passedOn: false,
      });
    }
  }
  if (left > 0) {
    marks.push(`[${left} more under it, not carried in this wake]`);
  }
  return {
    // Carried without what the console takes in no text, a character that does not show say: with
    // one left in, the console would refuse the wake whole, and what was said would be lost.
    words: withoutForbiddenCodePoints(
      [ownOf(shown, own), ...marks].filter((part) => part !== "").join("\n"),
      "text",
    ),
    under,
  };
}

/**
 * A message's words as a wake carries them among others, before the message that woke or
 * gathered, or in a hand-over of what outsiders wrote: what hangs under it is marked in the
 * words and not carried, and the agent reads it with the command. `own` is the agent's own
 * account, whose name is not shown to it.
 */
export function wordsAmong(message: Pick<DiscordMessage, "shown">, own?: string): string {
  const said = discordSaidOf(message.shown, own);
  return [
    said.words,
    ...said.under.map((one) =>
      one.passedOn
        ? "[a message passed on, not carried in this wake]"
        : "[what Discord shows under it, not carried in this wake]",
    ),
  ]
    .filter((part) => part !== "")
    .join("\n");
}

/**
 * Who wrote a message, as a line of the source's says it: the account by its id, never by a
 * name, since an agent goes by the account (ADR-0160); `through an app` for an app's bot, as an
 * agent account's is; and what was posted through a webhook as an app's, in nobody's name.
 * After the account stands what the console says of it (ADR-0164), by `writers`: what
 * `writersOf` answered whoever read the message, asked of `discordAccountsOf` with the same
 * servers: of what it says of the account as one of each server, what says most (`mostSaid`),
 * so that a supervisor is said to be one wherever they write. With it, what the writer is: a bot
 * the console knows nobody for is an app (ADR-0373), the team's own or another's, which Discord
 * does not tell apart.
 */
export function discordWriterOf(
  message: Pick<DiscordMessage, "author" | "server">,
  writers: Writers = NO_WRITERS,
  servers: readonly string[] = [],
): Writer {
  const author = message.author;
  if (author === undefined) {
    return { is: "unsaid", says: "an account Discord does not name" };
  }
  if (author.webhook) {
    return { is: "app", says: `an app (webhook ${author.id})` };
  }
  const { is, says } = mostSaid(discordAccountsOf(message, servers).map((one) => writers(one)));
  return {
    is: author.bot && is === "nobody" ? "app" : is,
    says: `the account ${author.id}${author.bot ? " through an app" : ""}${says}`,
  };
}

/**
 * The accounts the console is asked of to say who wrote a message (ADR-0164): the writer's, as
 * an account of the server the message was written in, which stands for the workspace there,
 * and as one of each other server the bot is in (`servers`), so many at the most, each marked
 * for what it is to the message (`WakeAccount.place`). Discord
 * gives an account one id wherever it writes, so whoever the console knows by one server is
 * the same person in another, and in a direct conversation, which is of no server: the answer
 * that says most counts (`mostSaid`, `consoleStands`). A webhook is no account, and is asked
 * of by nothing.
 */
export function discordAccountsOf(
  message: Pick<DiscordMessage, "author" | "server">,
  servers: readonly string[] = [],
): WakeAccount[] {
  const author = message.author;
  if (author === undefined || author.webhook) {
    return [];
  }
  const asked = [
    ...new Set([
      ...(message.server === undefined ? [] : [message.server]),
      ...servers.filter(isSnowflake),
    ]),
  ].slice(0, MAX_SERVERS_ASKED);
  return asked.map((workspace) => ({
    workspace,
    account: author.id,
    ...(message.server === undefined
      ? { place: "direct" as const }
      : workspace === message.server
        ? {}
        : { place: "beside" as const }),
  }));
}

/**
 * The accounts asked of for several messages at once (`discordAccountsOf` of each), in the
 * order that keeps what one asking takes for what says most: every writer as an account of
 * its message's own server first, then each as one of the next server, and so on.
 */
export function discordAccountsAmong(
  messages: readonly Pick<DiscordMessage, "author" | "server">[],
  servers: readonly string[] = [],
): WakeAccount[] {
  const each = messages.map((one) => discordAccountsOf(one, servers));
  const most = Math.max(0, ...each.map((one) => one.length));
  return Array.from({ length: most }, (_, at) =>
    each.flatMap((one) => (one[at] === undefined ? [] : [one[at]])),
  ).flat();
}

/** Where a place is named, as a wake's key names it after the source's name: a channel, and a thread or a message of it. */
const NAMED = /^([0-9]{17,19})(?::([0-9]{17,19}))?$/;

/**
 * The place a key names after the source's name (ADR-0190): a channel, a direct conversation or
 * a thread by its id, and with a second id a thread of that channel or the message of it that
 * is answered or that a thread is begun from. Nothing for what is spelled otherwise: a name,
 * which changes, names no place.
 */
export function discordPlaceOf(
  where: string,
): { readonly conversation: string; readonly thread?: string | undefined } | undefined {
  const named = NAMED.exec(where);
  // An id is one Discord could have given (`isSnowflake`): a number past the last names nothing.
  return !isSnowflake(named?.[1]) || !(named?.[2] === undefined || isSnowflake(named[2]))
    ? undefined
    : { conversation: named[1], ...(named[2] === undefined ? {} : { thread: named[2] }) };
}

/** The key of a wake raised in a place, and the name the place is said by: `discord:<channel>`, or `discord:<channel>:<thread or message>`. Nothing where either is no id. */
export function discordKeyOf(channel: string, under?: string): string | undefined {
  if (!isSnowflake(channel) || (under !== undefined && !isSnowflake(under))) {
    return undefined;
  }
  return `discord:${channel}${under === undefined ? "" : `:${under}`}`;
}
