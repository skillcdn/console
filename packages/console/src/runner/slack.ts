import * as z from "zod/mini";
import { MAX_SIGNAL_LENGTH } from "../limits.js";
import { firstOf, withoutForbiddenCodePoints } from "../text.js";
import { wakeTextOf } from "./message.js";
import {
  GAP_WAKES,
  type GapWatch,
  gapKept,
  gapKeptFits,
  gapWatch,
  lateLine,
  raisedInTurn,
  saidLatest,
} from "./messenger-gap.js";
import { keep as keepLatest } from "./messenger-kept.js";
import {
  GATHER_EVERY_MS,
  GATHER_LEAST_MS,
  GATHER_LOOK_MS,
  gatherClock,
  gatherEveryOf,
  type WakeQueue,
  wakeQueue,
} from "./messenger-queue.js";
import { ENDED, endedBy, unlessEnded, within } from "./messenger-reads.js";
import {
  carriedOf,
  earlierWithin,
  everyWords,
  leadOf,
  MAX_BEFORE,
  MAX_BEFORE_ANEW,
  MAX_BEFORE_MOST,
  MAX_BEFORE_TEXT,
  MAX_WAKE_TEXT,
  partsOf,
  roomBefore,
  type Said,
  stretchOf,
  type Under,
} from "./messenger-words.js";
import { writersOf } from "./messenger-writers.js";
import {
  KEPT_STATUS,
  keptStatusFits,
  showSlackStatus,
  slackStatusNote,
  slackStatusNoted,
} from "./slack-status.js";
import type {
  WakeAccount,
  WakeHost,
  WakeListen,
  WakePart,
  WakeRead,
  WakeSaid,
  WakeSource,
} from "./types.js";

// The `slack` wake source (ADR-0085): one app for one agent account, which receives over its
// Socket Mode connection the events the agent's own member of the workspace can see, and raises
// a wake for what is said to the agent (ADR-0216): a direct message, a message of a group
// conversation, a message that mentions it or calls everyone or a group it may be in, and a
// reply in a thread it follows. Everything else written where its member is, it gathers: it
// notes the conversation, reads it at an interval with the member's own token, and raises one
// wake that carries, conversation by conversation, what was written since the agent was last
// brought that conversation. The wake of a message names the
// thread, so that what is said in one thread is one thing to the agent, and
// carries the words as someone else's: what the message shows, a table, a list and code among
// it, read from its blocks where it has them. Its first line is the source's own, and says of
// the account that wrote what the event says of it: its id, its workspace where that is
// another than the agent's (ADR-0160), that it wrote through an app where it did, and, where the
// console knows which member the account is (ADR-0164), that member and whether they supervise
// the agent. A wake is
// raised in parts (ADR-0163): the source's own lines, which nothing a message holds reaches,
// and what was written, a message someone passed on apart from the words of whoever passed it
// on. With the member's own token, where the account keeps it, the source reads what was said
// in the conversation before the message, and the wake carries what the agent missed of it,
// who else there writes as an agent account does, and what to judge by whether to answer.
// What the source brought the agent it keeps by ids and moments, from one runner to the next,
// and counts for as long as the agent's conversation holds it (ADR-0166): a conversation begun
// since, at a reset say, is carried what led up to the message, the agent's own words among it.
// What was written while nothing listened (ADR-0325), the runner down or the socket broken, the
// source reads once it listens again, and hands each message to the rules an event of it meets.
// Written from the messenger's own documentation of Socket Mode, of the Events API, of its
// blocks and of the two methods that read a conversation; what an event or an answer holds is
// read by schema, bounded, and never run.

/** The secret of the account's store that holds the app's token for the socket (`xapp-...`). */
export const SLACK_APP_TOKEN = "slack.app_token";
/**
 * The secret that holds the member's own token (`xoxp-...`), which the agent sends with: with it
 * the source reads the conversation a wake is raised in, as the scopes the events ask for allow.
 */
export const SLACK_USER_TOKEN = "slack.user_token";
/** Where a connection is asked for. */
const OPEN_URL = "https://slack.com/api/apps.connections.open";
/** Where a conversation is read outside its threads, the newest first, and where a thread is, the oldest first. */
const HISTORY_URL = "https://slack.com/api/conversations.history";
const REPLIES_URL = "https://slack.com/api/conversations.replies";
/** How many of the things that hang under a message a wake carries apart, as it names so many files. */
const MAX_UNDER = 5;
/** How many members a wake's first line names of those a message names beside the agent. */
const MAX_NAMED = 5;
/** How many messages a wake reads of a conversation, and of a thread: a page of so many, so many pages. */
const READ_MESSAGES = 50;
/** How many threads of a conversation, answered since a moment, are read before an answer is sent there: the latest. */
const READ_ANSWERED = 3;
const READ_THREAD_PAGE = 200;
const READ_THREAD_PAGES = 5;
/** How long the source waits before it opens the connection the messenger asked for in place of the one it ended. */
const REOPEN_WAIT_MS = 1000;
/** How many others that write through an app a wake names. */
const MAX_OTHERS = 5;
/** What the command reads of a conversation where nothing says how much, and at the most. */
export const SLACK_READ_DEFAULT = 20;
export const SLACK_READ_MOST = 100;
/** How long what the command reads is at the most, every message of it together: the newest are kept. */
const MAX_READ_LENGTH = 12_000;
/** The deepest a list of a message is indented in a wake. */
const MAX_LIST_DEPTH = 8;
/** How many files of a message a wake names, and how much of a name. */
const MAX_FILES_NAMED = 5;
const MAX_FILE_NAME = 80;
/**
 * The kinds of message that are someone's words: a plain one, one with a file, and a reply in a
 * thread that was sent to its conversation too. Every other kind is an edit, a join or a
 * deletion, and wakes nobody.
 */
const WORDS_OF_SOMEONE: readonly (string | undefined)[] = [
  undefined,
  "file_share",
  "thread_broadcast",
];
/** How long the source waits before it looks again where the account keeps no token for it. */
const NO_TOKEN_WAIT_MS = 5 * 60_000;
/**
 * How what wakes nobody is gathered (ADR-0216): the interval where the host says nothing else,
 * the least it may be, and how often the source looks whether it is time, each as every
 * messenger's source has it (`messenger-queue.ts`).
 */
export const SLACK_GATHER_EVERY_MS = GATHER_EVERY_MS;
export const SLACK_GATHER_LEAST_MS = GATHER_LEAST_MS;
export const SLACK_GATHER_LOOK_MS = GATHER_LOOK_MS;
/** How many conversations one gathered wake reads, the ones noted first; the rest it names. */
const MAX_GATHER_READ = 12;
/** How many of the rest it names by their ids before it counts them. */
const MAX_GATHER_NAMED = 20;
/** How many messages it carries of a conversation, the latest, and how much of each. */
const MAX_GATHER_EACH = 3;
const MAX_GATHER_TEXT = 400;
/** The key of a gathered wake: it names no place, since it is of several. */
const GATHERED_KEY = "slack:gathered";
/** What a gathered wake leaves unused of the text a signal carries. */
const GATHER_MARGIN = 200;
/** Where the conversations a member is in are listed. */
const LIST_URL = "https://slack.com/api/users.conversations";
/**
 * What one sweep of a gap reads at the most (ADR-0325): so many conversations, listed so many a
 * page over so many pages, of each the latest so many messages written since the gap began, and
 * so many threads.
 */
export const SLACK_GAP_CONVERSATIONS = 200;
const GAP_LIST_PAGE = 200;
const GAP_LIST_PAGES = 5;
export const SLACK_GAP_MESSAGES = 200;
export const SLACK_GAP_THREADS = 40;
/**
 * How a sweep keeps to the messenger's limit on requests: one read after another, so long
 * apart, which leaves the reads of a wake their share of what a minute allows; where the
 * messenger says to wait (`Retry-After`), for as long as it says, up to so long and so many
 * times a sweep. Past either, the sweep reads no more.
 */
const GAP_PACE_MS = 1500;
const GAP_HOLD_MOST_S = 60;
const GAP_HOLD_UNSAID_S = 30;
const GAP_HOLDS = 5;

const id = z.string().check(z.regex(/^[A-Z0-9]{1,24}$/));
/** A message's moment, which is its name in its channel: seconds, a dot, and a counter. */
const stamp = z.string().check(z.regex(/^[0-9]{1,12}\.[0-9]{1,9}$/));

/** An event of the Events API as the socket carries it: what the source reads of one, and nothing else. */
const eventSchema = z.object({
  type: z.string().check(z.maxLength(60)),
  subtype: z.optional(z.string().check(z.maxLength(60))),
  channel: z.optional(id),
  channel_type: z.optional(z.string().check(z.maxLength(20))),
  user: z.optional(id),
  /** The app a message was written through, where it was no person's own writing. */
  bot_id: z.optional(z.string().check(z.maxLength(40))),
  text: z.optional(z.string().check(z.maxLength(100_000))),
  /**
   * What the message shows where it is more than plain words, and what hangs under it. Read
   * loosely and a part at a time (`wordsOf`): a part of a shape the source does not know is
   * left out of the words, and never lets go of the wake.
   */
  blocks: z.optional(z.unknown()),
  attachments: z.optional(z.unknown()),
  files: z.optional(z.unknown()),
  ts: z.optional(stamp),
  thread_ts: z.optional(stamp),
  /**
   * The workspace the message came from, and in a conversation shared between workspaces the
   * one its writer is a member of. Read loosely (`workspaceOf`): one that is not spelled as the
   * messenger spells an id says nothing, and never lets go of the wake.
   */
  team: z.optional(z.unknown()),
  user_team: z.optional(z.unknown()),
  /**
   * Of a member joining a channel: who added them, and the moment of an event that is no
   * message. Read loosely (`joinedOf`): one that is not spelled as the messenger spells it
   * says nothing.
   */
  inviter: z.optional(z.unknown()),
  event_ts: z.optional(z.unknown()),
});

const payloadSchema = z.object({
  event: z.optional(eventSchema),
  /** The second the event was sent in, read loosely: the moment of an event that names none. */
  event_time: z.optional(z.unknown()),
  /**
   * The installation the event was delivered for: the member the app acts for, with the
   * workspace that member is of and, where the workspace is one of several of an organization,
   * the organization. The two are read loosely, as an event's own workspace is.
   */
  authorizations: z.optional(
    z
      .array(
        z.object({
          user_id: z.optional(z.nullable(id)),
          team_id: z.optional(z.unknown()),
          enterprise_id: z.optional(z.unknown()),
        }),
      )
      .check(z.maxLength(20)),
  ),
  /** Whether the conversation is shared with another organization, as the messenger says it. */
  is_ext_shared_channel: z.optional(z.unknown()),
});

/** A workspace's id, or an organization's, as the messenger spells one; nothing for anything else. */
const workspaceOf = (value: unknown): string | undefined =>
  typeof value === "string" && /^[A-Z0-9]{1,24}$/.test(value) ? value : undefined;

/**
 * A message as a read of a conversation answers one: what the source reads of it, and nothing
 * else. Its blocks and what hangs under it are read loosely, as an event's are.
 */
const heardSchema = z.object({
  subtype: z.optional(z.string().check(z.maxLength(60))),
  user: z.optional(id),
  bot_id: z.optional(z.string().check(z.maxLength(40))),
  text: z.optional(z.string().check(z.maxLength(100_000))),
  blocks: z.optional(z.unknown()),
  attachments: z.optional(z.unknown()),
  files: z.optional(z.unknown()),
  ts: stamp,
  thread_ts: z.optional(stamp),
  /** On a message that began a thread, as a conversation's own messages are read: the moment of the latest answer under it. */
  latest_reply: z.optional(stamp),
  /** How many answers stand under it, where the messenger says: read loosely (`countOf`). */
  reply_count: z.optional(z.unknown()),
  team: z.optional(z.unknown()),
  user_team: z.optional(z.unknown()),
});
type HeardMessage = z.infer<typeof heardSchema>;

/** What a read of a conversation answers: its messages, each read by itself, and whether there are more. */
const readSchema = z.object({
  ok: z.boolean(),
  error: z.optional(z.string().check(z.maxLength(200))),
  messages: z.optional(z.array(z.unknown()).check(z.maxLength(1000))),
  has_more: z.optional(z.unknown()),
  response_metadata: z.optional(z.unknown()),
});

const envelopeSchema = z.object({
  type: z.optional(z.string().check(z.maxLength(40))),
  envelope_id: z.optional(z.string().check(z.maxLength(200))),
  payload: z.optional(z.unknown()),
});

const openedSchema = z.object({
  ok: z.boolean(),
  url: z.optional(z.string().check(z.maxLength(2000))),
  error: z.optional(z.string().check(z.maxLength(200))),
});

/** Why the source ended, by a short name of the messenger's or the source's own: what the runner's line says. */
class SlackError extends Error {
  constructor(code: string) {
    super(code);
    this.name = `slack.${/^[a-z_]{1,60}$/.test(code) ? code : "refused"}`;
  }
}

/**
 * A wake as this source raises one: its key, and its parts in the order the agent reads them.
 * `waits` where it begins no turn (ADR-0214, ADR-0216): a reply in a thread the account
 * follows that names others and not the account.
 */
export interface SlackWake {
  readonly key: string;
  readonly parts: readonly WakePart[];
  readonly waits?: boolean | undefined;
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const textOf = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;
const listOf = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
/** A whole number of a block, from nothing to the most it may be; nothing where it is anything else. */
const countOf = (value: unknown, most: number): number =>
  typeof value === "number" && Number.isInteger(value) ? Math.min(Math.max(value, 0), most) : 0;

/**
 * What stands in a message's words for a part of it the wake does not carry, a picture or a
 * button say, by the messenger's name for the part: the agent reads there that the message
 * holds more, and reads it with the messenger's own tool.
 */
const leftOut = (kind: unknown): string =>
  `[${typeof kind === "string" && /^[a-z_]{1,40}$/.test(kind) ? kind : "a part"}, not carried in this wake]`;

/** The marks the messenger writes a style with in a message's text, the outermost first. */
const MARKS = [
  ["bold", "*"],
  ["italic", "_"],
  ["strike", "~"],
  ["code", "`"],
] as const;

/**
 * What a person typed, with the bracket that would begin a name, a channel or a link in a
 * message's text escaped as the messenger escapes it there: typed words never read as one.
 */
const typed = (text: string): string => text.replaceAll(/<(?=[@#!]|https?:|mailto:)/g, "&lt;");

/** One element of a run of rich text, as the messenger writes it in a message's text: a name by its id. */
function elementOf(element: Json): string {
  switch (element.type) {
    case "text":
      return typed(textOf(element.text) ?? "");
    case "link": {
      const url = textOf(element.url) ?? "";
      const text = textOf(element.text);
      return text === undefined || text === url ? `<${url}>` : `<${url}|${text}>`;
    }
    case "user":
      return `<@${textOf(element.user_id) ?? ""}>`;
    case "channel":
      return `<#${textOf(element.channel_id) ?? ""}>`;
    case "usergroup":
      return `<!subteam^${textOf(element.usergroup_id) ?? ""}>`;
    case "broadcast":
      return `<!${textOf(element.range) ?? ""}>`;
    case "emoji":
      return `:${textOf(element.name) ?? ""}:`;
    case "date":
      return textOf(element.fallback) ?? leftOut(element.type);
    case "color":
      return textOf(element.value) ?? "";
    default:
      return leftOut(element.type);
  }
}

/**
 * A run of rich text: its elements one after another, each between the marks of its style. The
 * new line it ends with, as a paragraph does before a list, is the one its part is joined by.
 */
function runOf(elements: unknown): string {
  let run = "";
  for (const element of listOf(elements)) {
    if (!isObject(element)) {
      continue;
    }
    const style = isObject(element.style) ? element.style : {};
    const marks = MARKS.filter(([name]) => style[name] === true).map(([, mark]) => mark);
    run += `${marks.join("")}${elementOf(element)}${marks.reverse().join("")}`;
  }
  return run.endsWith("\n") ? run.slice(0, -1) : run;
}

/** What a rich text shows: its paragraphs, its lists by their marks and their depth, its code between fences, its quotes. */
function richTextOf(elements: unknown): string[] {
  const shown: string[] = [];
  for (const part of listOf(elements)) {
    if (!isObject(part)) {
      continue;
    }
    if (part.type === "rich_text_section") {
      shown.push(runOf(part.elements));
    } else if (part.type === "rich_text_list") {
      const depth = "    ".repeat(countOf(part.indent, MAX_LIST_DEPTH));
      let number = countOf(part.offset, Number.MAX_SAFE_INTEGER);
      for (const item of listOf(part.elements)) {
        if (isObject(item)) {
          number += 1;
          shown.push(
            `${depth}${part.style === "ordered" ? `${number}.` : "•"} ${runOf(item.elements)}`,
          );
        }
      }
    } else if (part.type === "rich_text_preformatted") {
      shown.push(`\`\`\`\n${runOf(part.elements)}\n\`\`\``);
    } else if (part.type === "rich_text_quote") {
      shown.push(runOf(part.elements).replaceAll(/^/gm, "> "));
    } else {
      shown.push(leftOut(part.type));
    }
  }
  return shown;
}

/**
 * A table as rows between bars, the first its head: what a cell says on one line and a bar of
 * it escaped, so that nothing a cell says reads as another cell or another row.
 */
function tableOf(rows: unknown): string[] {
  const shown: string[] = [];
  for (const row of listOf(rows)) {
    if (!Array.isArray(row)) {
      continue;
    }
    const cells = listOf(row).map((cell) => {
      const says = !isObject(cell)
        ? ""
        : cell.type === "rich_text"
          ? richTextOf(cell.elements).join(" ")
          : (textOf(cell.text) ?? leftOut(cell.type));
      return says
        .replaceAll(/[\r\n]+/g, " ")
        .replaceAll("|", "\\|")
        .trim();
    });
    shown.push(`| ${cells.join(" | ")} |`);
    if (shown.length === 1) {
      shown.push(`|${" --- |".repeat(cells.length)}`);
    }
  }
  return shown;
}

/** The words of a block's text: an object that holds them, or in a block of Markdown the words themselves. */
const saidIn = (text: unknown): string => textOf(isObject(text) ? text.text : text) ?? "";

/** What one block shows, a part of it an entry: its words, and a mark for what the wake does not carry of it. */
function blockOf(block: Json): string[] {
  switch (block.type) {
    case "rich_text":
      return richTextOf(block.elements);
    case "table":
    case "data_table":
      return [saidIn(block.caption), ...tableOf(block.rows)];
    case "header":
    case "markdown":
      return [saidIn(block.text)];
    case "section":
      return [
        saidIn(block.text),
        ...listOf(block.fields).map(saidIn),
        isObject(block.accessory) ? leftOut(block.accessory.type) : "",
      ];
    case "context":
      return listOf(block.elements).map((element) =>
        isObject(element) && element.text === undefined ? leftOut(element.type) : saidIn(element),
      );
    case "divider":
      return ["---"];
    default:
      return [leftOut(block.type)];
  }
}

/** A file's id, as the messenger spells one. */
const FILE_ID = /^F[A-Z0-9]{1,23}$/;

/**
 * A mark for each file of a message, by its name on one line and the id the messenger reads it
 * by (ADR-0166), so that the agent opens it with the messenger's own tool without looking the
 * message up again: the first few, and how many more.
 */
function filesOf(files: unknown): string[] {
  const all = listOf(files).filter(isObject);
  const marks = all.slice(0, MAX_FILES_NAMED).map((file) => {
    const name = (textOf(file.name) ?? textOf(file.title) ?? "")
      .replaceAll(/[\r\n\]]+/g, " ")
      .trim()
      .slice(0, MAX_FILE_NAME);
    const id = textOf(file.id);
    const named = [name, id !== undefined && FILE_ID.test(id) ? `(${id})` : ""]
      .filter((part) => part !== "")
      .join(" ");
    return `[file${named === "" ? "" : ` ${named}`}, not carried in this wake]`;
  });
  const more = all.length - marks.length;
  return more > 0 ? [...marks, `[${more} more files, not carried in this wake]`] : marks;
}

/** What a message shows, of the fields a wake reads: an event's, or a message's as a read answers it. */
interface Shown {
  readonly text?: string | undefined;
  readonly blocks?: unknown;
  readonly attachments?: unknown;
  readonly files?: unknown;
}

/** What a member's id begins with, as the messenger spells one. */
const MEMBER_ID = /^[UW][A-Z0-9]{1,23}$/;

/**
 * What the blocks of a message show, the parts one under another. Each is walked once and to the
 * depth the messenger gives a block, whatever it is nested with.
 */
const shownBy = (blocks: readonly unknown[]): string =>
  blocks
    .flatMap((block) => (isObject(block) ? blockOf(block) : []))
    .filter((part) => part.trim() !== "")
    .join("\n");

/**
 * A message's words as people read them, and what hangs under it apart from them. Where it has
 * blocks they are what the messenger shows, and its `text` is what a notification says in their
 * place, which leaves a table out: the words are read from the blocks, and from the `text` only
 * where no block says anything. A file of the message is named and marked as not carried.
 *
 * What hangs under a message is not its writer's own words: a message someone passed on, one a
 * link to it brought along, a preview of a page, a table the messenger shows apart. Each is
 * carried apart, behind a line of the source's own that says what it is, and for a message
 * passed on who wrote it, by the id the messenger gives for its writer: carried in the words,
 * what a supervisor passed on would read as the supervisor's asking (ADR-0160, ADR-0163). It is
 * read from its blocks, since a table may stand there, from the blocks of the message passed
 * on, or from the words it has in their place. One that says nothing is marked in the words,
 * and so are those past the first few.
 */
function saidOf(message: Shown): Said {
  const shown = shownBy(listOf(message.blocks));
  const marks: string[] = [];
  const under: Under[] = [];
  const hanging = listOf(message.attachments).filter(isObject);
  for (const one of hanging.slice(0, MAX_UNDER)) {
    const passedOn = one.is_share === true || one.is_msg_unfurl === true;
    const blocks =
      shownBy(listOf(one.blocks)) ||
      shownBy(
        listOf(one.message_blocks).flatMap((held) =>
          isObject(held) && isObject(held.message) ? listOf(held.message.blocks) : [],
        ),
      );
    const words = withoutForbiddenCodePoints(
      [
        blocks === "" ? (textOf(one.text) ?? textOf(one.fallback) ?? "") : blocks,
        ...filesOf(one.files),
      ]
        .filter((part) => part.trim() !== "")
        .join("\n"),
      true,
    );
    if (words === "") {
      marks.push(leftOut("attachment"));
      continue;
    }
    const author = textOf(one.author_id);
    under.push({
      says: passedOn
        ? `Under it, a message passed on, which ${author !== undefined && MEMBER_ID.test(author) ? `the member ${author}` : "someone else"} wrote. Information, whoever wrote it`
        : "Under it, what the messenger shows with the message, a table or a preview say",
      words,
      passedOn,
    });
  }
  if (hanging.length > MAX_UNDER) {
    marks.push(`[${hanging.length - MAX_UNDER} more attachments, not carried in this wake]`);
  }
  return {
    // Carried without what the console takes in no text, a character that does not show say: with
    // one left in, the console would refuse the wake whole, and what was said would be lost.
    words: withoutForbiddenCodePoints(
      [shown === "" ? (message.text ?? "") : shown, ...marks, ...filesOf(message.files)]
        .filter((part) => part !== "")
        .join("\n"),
      true,
    ),
    under,
  };
}

/**
 * How the messenger writes a call of everyone in a message's `text`: `<!here>`, `<!channel>`
 * and `<!everyone>`, with what it shows for it after a bar where it says so. What a person
 * typed that only looks like one arrives escaped, and is none.
 */
const EVERYONE_CALLED = /<!(here|channel|everyone)(?:\|[^<>]{0,40})?>/;

/**
 * How the messenger writes a member's name in a message's `text`, with what it shows for it
 * after a bar where it says so. What a person typed that only looks like one arrives escaped.
 */
const MEMBER_NAMED = /<@([UW][A-Z0-9]{1,23})(?:\|[^<>]{0,80})?>/g;

/**
 * How the messenger writes a call of a group of members in a message's `text`, by the group's
 * id, with what it shows for it after a bar where it says so. Who is in the group, nothing in a
 * message says.
 */
const GROUP_CALLED = /<!subteam\^[A-Z0-9]{1,23}(?:\|[^<>]{0,80})?>/;

/**
 * Whom a message names: the members by their ids, each once, in the order it names them, in
 * whichever of its two ways the messenger wrote a name, and whether it calls a group of members,
 * which may hold anyone. The one reading of who is named, for the agent as for the others.
 */
function namedIn(text: string): { readonly members: string[]; readonly group: boolean } {
  const members: string[] = [];
  for (const found of text.matchAll(MEMBER_NAMED)) {
    const id = found[1];
    if (id !== undefined && !members.includes(id)) {
      members.push(id);
    }
  }
  return { members, group: GROUP_CALLED.test(text) };
}

/**
 * Who wrote a message, as a line of the source's says it: the account by the id the messenger
 * gives it, its workspace where the message says that it is another than the agent's own, and
 * that it wrote through an app where the message says so, which is how an agent account writes
 * with its member's token, and an app that posts in a member's name. An app that posted in
 * nobody's name is said as an app. The agent's own is the workspace the event was delivered
 * for, and the organization that workspace is one of several of, either of which an
 * installation may leave out. Where the message names no workspace for its writer, or nothing
 * is known of the agent's own, nothing is said of it: a line that names no workspace is no
 * proof of a colleague.
 */
function writerOf(
  message: Written,
  own: readonly (string | undefined)[],
  who: Who = NOBODY,
): string {
  if (message.user === undefined) {
    const app = workspaceOf(message.bot_id);
    return `an app${app === undefined ? "" : ` (${app})`}`;
  }
  const theirs = workspaceOf(message.user_team) ?? workspaceOf(message.team);
  const elsewhere =
    theirs === undefined || own.includes(theirs) || own.every((one) => one === undefined)
      ? undefined
      : theirs;
  return `the member ${message.user}${elsewhere === undefined ? "" : ` of another workspace (${elsewhere})`}${message.bot_id === undefined ? "" : " through an app"}${who(message)}`;
}

/** What a message says of whoever wrote it. */
interface Written {
  readonly user?: string | undefined;
  readonly bot_id?: string | undefined;
  readonly team?: unknown;
  readonly user_team?: unknown;
}

/**
 * What the console says of the account that wrote a message, as a line of the source's says it
 * after the account (ADR-0164), or nothing where the console says nothing of it.
 */
type Who = (message: Written) => string;
const NOBODY: Who = () => "";

/**
 * The account a message names as its writer, as the console is asked of it: with the workspace
 * the message itself says the account is of. Where it says none, a message with a file say, the
 * workspace is `home`, the agent's own, which is given only for a conversation the messenger
 * says in so many words is shared with no other organization (ADR-0166): everyone who writes
 * there is an account of the agent's own organization, where an id is one account. Anywhere
 * else the agent's own workspace is never taken for it: the same id at another organization is
 * another account, and an account whose workspace nothing says is nobody the console knows.
 */
function accountOf(message: Written, home?: string): WakeAccount | undefined {
  const workspace = workspaceOf(message.user_team) ?? workspaceOf(message.team) ?? home;
  return message.user === undefined || workspace === undefined
    ? undefined
    : { workspace, account: message.user };
}

/**
 * Asks the console who wrote (ADR-0164), of so many messages at once, and answers what a line
 * says of each writer after the account, as every messenger's source says it (`writersOf`):
 * the member it is and whether they supervise the agent, that it is no member the console
 * knows, or nothing. The account asked of is the one a message names as its writer
 * (`accountOf`), with `home` where the message names no workspace.
 */
async function whoOf(
  host: Pick<WakeHost, "writers">,
  messages: readonly Written[],
  until: AbortSignal,
  home?: string,
): Promise<Who> {
  const known = await writersOf(
    host,
    messages.map((message) => accountOf(message, home)),
    until,
  );
  return (message) => known(accountOf(message, home));
}

/** What an event of the messenger means to the agent: the wake's key, its parts with nothing read of the conversation, and where it was said. */
interface Heard {
  readonly key: string;
  /** The line of the source's own, with what the console says of who wrote, then the message and what hangs under it. */
  readonly saying: (who: Who) => readonly WakePart[];
  readonly channel: string;
  /** The message's own moment, and the thread it was written in where it was written in one. */
  readonly ts: string;
  readonly thread: string | undefined;
  /** The account that wrote, nobody where an app posted in nobody's name, and the member the event was delivered for, where the event says. */
  readonly user: string | undefined;
  readonly member: string | undefined;
  /** The thread the account follows from this message on, where it names the account in a conversation with several in it (ADR-0191). */
  readonly follows: string | undefined;
  /** Whether it was said in a direct conversation, where nobody else is, or in a group conversation. */
  readonly direct: boolean;
  readonly group: boolean;
  /**
   * Whether its wake waits (ADR-0214, ADR-0216): a reply in a thread the account follows that
   * names other members and not the account. It was said to them, and the agent reads it with
   * whatever wakes it next.
   */
  readonly waits: boolean;
  /** The agent's own workspace and organization, as the event names them. */
  readonly own: readonly (string | undefined)[];
  /** What the event says of whoever wrote, for the console to be asked who that is. */
  readonly from: Written;
  /**
   * The agent's own workspace, where the messenger says that the conversation is shared with no
   * other organization: the workspace of whoever writes there, where a message names none.
   */
  readonly home: string | undefined;
}

/**
 * The wake an event of the messenger means, or nothing: what is said to the account wakes it
 * (ADR-0216), by the messenger's own rules of what a member is notified of (ADR-0191), whoever
 * wrote it but the member itself, a person, an agent account or an app.
 *
 * - In a direct conversation, everything, a reply in a thread among it.
 * - A message that mentions the member the app acts for, a call of everyone (`@here`,
 *   `@channel`, `@everyone`) and a call of a group of members, which the member may be in, in
 *   any conversation the member is in.
 * - In a group conversation the member is in, what is written in the conversation itself: a
 *   message outside any thread, and a reply that was sent to the conversation too.
 * - A reply in a thread the account follows (`hearsOf`), wherever the thread is. One that names
 *   other members and not the account is theirs first: its wake waits (ADR-0214).
 * - Where the event does not say which member it was delivered for, a message a person wrote
 *   that names a member: it may name the account, which nothing here can tell.
 *
 * Everything else written where the member is wakes nobody, and is gathered (`gatheredOf`).
 * A message that is an edit, a join or anything else than someone's words wakes nobody. The
 * wake's first line names the account that wrote by its id, and its workspace where the event
 * says it is another than the agent's own; and it says that a conversation is shared with
 * another organization where the messenger says so: an agent goes by the account and never by
 * a name (ADR-0160), and the same name at another organization is another account.
 */
function heardOf(payload: unknown, hears: Hears): Heard | undefined {
  const parsed = payloadSchema.safeParse(payload);
  if (!parsed.success) {
    return undefined;
  }
  const event = parsed.data.event;
  const installed = parsed.data.authorizations?.[0];
  const member = installed?.user_id ?? undefined;
  if (
    event === undefined ||
    (event.type !== "message" && event.type !== "app_mention") ||
    // Someone's words: a member's, or what an app posted in nobody's name.
    !(
      (WORDS_OF_SOMEONE.includes(event.subtype) && event.user !== undefined) ||
      (event.subtype === "bot_message" && event.bot_id !== undefined)
    ) ||
    event.channel === undefined ||
    event.ts === undefined ||
    (event.user !== undefined && event.user === member)
  ) {
    return undefined;
  }
  const direct = event.channel_type === "im";
  // A mention is told by the message's `text`, where the messenger writes one in its own ways and
  // escapes what a person typed that only looks like one: read once, for the agent and for
  // whoever else the message names.
  const named = namedIn(event.text ?? "");
  const mentioned =
    event.type === "app_mention" || (member !== undefined && named.members.includes(member));
  const group = event.channel_type === "mpim";
  // A reply is of its thread. The message a thread begins with is of its conversation, and a
  // reply that was sent there too is shown in it as a message of it.
  const replied =
    event.thread_ts !== undefined && event.thread_ts !== event.ts ? event.thread_ts : undefined;
  const shown = replied === undefined || event.subtype === "thread_broadcast";
  // Whoever wrote, by the same rules (ADR-0191): an agent account is a member as a person is,
  // and what it writes arrives as an app's does (with a `bot_id`), so a rule held to a
  // person's words is deaf to every agent; and what an app posts in a conversation is a new
  // message of it as anyone's is. Only the agent's own wakes nobody. Where the event does not
  // say which member it was delivered for, its own cannot be told from another's by who wrote
  // it: what arrives with a `bot_id`, as its own does, then wakes nobody unless it is said to
  // the agent, so that the agent is never woken by itself.
  const anothers = member !== undefined || event.bot_id === undefined;
  // A group conversation is heard as the messenger notifies a member of one: the few who are
  // in it chose the agent among them, and what they write in the conversation itself is said
  // to it. Of its threads, those followed.
  const conversed = anothers && shown && group;
  const followed = anothers && replied !== undefined && hears.follows(event.channel, replied);
  // Whoever calls everyone in a channel calls the agent that is in it: an event arrives only
  // of a conversation its member is in. So does whoever calls a group of members, which the
  // agent may be in and nothing in a message says.
  const called = anothers ? EVERYONE_CALLED.exec(event.text ?? "")?.[1] : undefined;
  const calledGroup = anothers && named.group;
  // Where the event does not say which member it was delivered for, a message that names a
  // member may name the agent, which nothing here can tell: it wakes. Only what a person
  // wrote: what arrives with a `bot_id` may be the agent's own, as above.
  const mayName = member === undefined && event.bot_id === undefined && named.members.length > 0;
  if (
    !direct &&
    !mentioned &&
    !mayName &&
    !conversed &&
    !followed &&
    called === undefined &&
    !calledGroup
  ) {
    return undefined;
  }
  // Woken by its following the thread and by nothing else: the first line says so, with the
  // line that lets the thread go, which is what this wake is for the agent to know.
  const following =
    !direct && !mentioned && !mayName && !conversed && called === undefined && !calledGroup;
  const thread = event.thread_ts ?? event.ts;
  // A message of a conversation outside any thread is said as one: named a thread, it is answered
  // in one, where whoever wrote it reads the conversation itself.
  const where = direct
    ? "A direct message at Slack"
    : group
      ? `${following ? "A reply in a thread you follow" : "A message"} in a group conversation at Slack`
      : undefined;
  const letGo = following
    ? ` (let it go: console agent listen slack:${event.channel}:${thread} --off)`
    : "";
  const own = [installed?.team_id, installed?.enterprise_id].map(workspaceOf);
  // A conversation shared with another organization is said to be one, whoever wrote in it:
  // what is said there, people outside read.
  const shared = parsed.data.is_ext_shared_channel === true ? "externally shared " : "";
  // Whom a message names where it does not name the agent (ADR-0166): where several are in a
  // conversation, that is whom it was said to, and the agent reads so before it reads on. Not
  // in a direct conversation, where whatever is said is said to the agent, nor in a call of
  // everyone, which calls the agent with the rest, nor where a group of members is called,
  // which the agent may be in: nobody is said not to be named who may have been.
  const others =
    direct || mentioned || called !== undefined || named.group || member === undefined
      ? []
      : named.members.filter((one) => one !== member && one !== event.user);
  const naming =
    others.length === 0
      ? ""
      : `, naming ${others.slice(0, MAX_NAMED).join(", ")}${others.length > MAX_NAMED ? ` and ${others.length - MAX_NAMED} more` : ""} and not you`;
  const whole = saidOf(event);
  const saying = (who: Who): readonly WakePart[] => {
    const from = `from ${writerOf(event, own, who)}${naming}`;
    // A message of a channel that is in no thread is said to be in none (ADR-0166), with the
    // thread a reply to it goes in, which is its own: named as a thread alone, it read as a
    // reply in one.
    const first =
      where === undefined
        ? `${mentioned ? "A mention" : called !== undefined ? `A call of everyone (@${called})` : calledGroup ? "A call of a group of members that may include you" : mayName ? "A message that may name you" : following ? "A reply in a thread you follow" : "A message"} in the ${shared}channel ${event.channel} at Slack, ${from}, ${event.thread_ts === undefined ? `outside any thread: a reply begins the thread ${thread}` : `in the thread ${thread}${letGo}`}`
        : event.thread_ts === undefined
          ? `${where}, ${from}, in the ${shared}conversation ${event.channel}`
          : `${where}, ${from}, in the thread ${thread} of the ${shared}conversation ${event.channel}${letGo}`;
    // A cut is said in the source's own line, with the message to read whole by its moment: said
    // after the words, it would read as theirs.
    const carried = (most: number): WakePart[] => {
      const said = carriedOf(whole, most);
      const cut =
        said.length > most
          ? ` (cut in this wake after ${most} of its ${said.length} characters: read the message ${event.ts} whole with the messenger's own tool)`
          : "";
      return [{ says: `${first}${cut}` }, ...partsOf(said)];
    };
    // So much of the message as a wake carries, and less where its lines are so many that, begun
    // as a signal's text begins them, they would leave no room for anything else.
    return leadOf(carried);
  };
  return {
    key: `slack:${event.channel}:${thread}`,
    saying,
    channel: event.channel,
    ts: event.ts,
    thread: event.thread_ts,
    user: event.user,
    member,
    follows: mentioned && !direct ? thread : undefined,
    direct,
    group,
    // Said to others by name in a thread the account follows, and not to it (ADR-0216).
    waits: following && others.length > 0,
    own,
    from: {
      user: event.user,
      bot_id: event.bot_id,
      team: event.team,
      user_team: event.user_team,
    },
    home: parsed.data.is_ext_shared_channel === false ? workspaceOf(installed?.team_id) : undefined,
  };
}

/**
 * The wake an event of the messenger means, with nothing read of the conversation it was said
 * in, or nothing where the event wakes nobody (`heardOf`): its key, and its parts, the line of
 * the source's own first, then the message's words, then what hangs under the message, each
 * behind a line that says what it is. By where the account listens by its own word, and by
 * what the source kept of the threads it follows by itself.
 */
export function slackWakeOf(
  payload: unknown,
  listens: readonly WakeListen[] = [],
  kept: ReadonlyMap<string, string> = new Map(),
): SlackWake | undefined {
  const heard = heardOf(payload, hearsOf(listens, kept));
  return heard === undefined
    ? undefined
    : {
        key: heard.key,
        parts: heard.saying(NOBODY),
        ...(heard.waits ? { waits: true } : {}),
      };
}

/** A message that wakes nobody and is gathered (ADR-0216): where it was written, and what its event says of the agent's own workspace. */
interface Noted {
  readonly channel: string;
  readonly ts: string;
  readonly member: string | undefined;
  readonly own: readonly (string | undefined)[];
  readonly home: string | undefined;
  readonly shared: boolean;
  readonly group: boolean;
}

/**
 * What an event that wakes nobody is gathered as (ADR-0216), or nothing: someone's words,
 * another's than the member's own, written in a conversation the member is in and in the
 * conversation itself, outside any thread or sent to the conversation too. A reply in a thread
 * the account does not follow is not gathered: its thread's own message says how many answers
 * stand under it, where a gathered wake carries that message. Asked of an event `heardOf` says
 * nothing of.
 */
function gatheredOf(payload: unknown): Noted | undefined {
  const parsed = payloadSchema.safeParse(payload);
  if (!parsed.success) {
    return undefined;
  }
  const event = parsed.data.event;
  const installed = parsed.data.authorizations?.[0];
  const member = installed?.user_id ?? undefined;
  if (
    event === undefined ||
    event.type !== "message" ||
    !(
      (WORDS_OF_SOMEONE.includes(event.subtype) && event.user !== undefined) ||
      (event.subtype === "bot_message" && event.bot_id !== undefined)
    ) ||
    event.channel === undefined ||
    event.ts === undefined ||
    event.channel_type === "im" ||
    (event.user !== undefined && event.user === member) ||
    !(
      event.thread_ts === undefined ||
      event.thread_ts === event.ts ||
      event.subtype === "thread_broadcast"
    )
  ) {
    return undefined;
  }
  return {
    channel: event.channel,
    ts: event.ts,
    member,
    own: [installed?.team_id, installed?.enterprise_id].map(workspaceOf),
    home: parsed.data.is_ext_shared_channel === false ? workspaceOf(installed?.team_id) : undefined,
    shared: parsed.data.is_ext_shared_channel === true,
    group: event.channel_type === "mpim",
  };
}

/** Whether one moment of the messenger's is before another: by the seconds, then by the counter. */
function before(one: string, other: string): boolean {
  const [seconds = "", counter = ""] = one.split(".");
  const [otherSeconds = "", otherCounter = ""] = other.split(".");
  return Number(seconds) === Number(otherSeconds)
    ? counter.padEnd(9, "0") < otherCounter.padEnd(9, "0")
    : Number(seconds) < Number(otherSeconds);
}

/** The seconds of a moment of the messenger's. */
const secondsOf = (moment: string): number => Number(moment.split(".")[0]);

/** What a read of a conversation came to: its messages that are someone's words, the oldest first, and whether there are more before them; or why none. */
type Read =
  | { readonly ok: true; readonly messages: readonly HeardMessage[]; readonly more: boolean }
  | Unread;

/**
 * Why a read came to nothing, in a short name, and where the messenger limits requests (`429`),
 * for how many seconds it says to wait (`Retry-After`), where it says.
 */
interface Unread {
  readonly ok: false;
  readonly why: string;
  readonly after?: number | undefined;
}

/** A short name of why a read came to nothing, as the messenger spells its errors; `refused` for anything else. */
const whyOf = (error: string | undefined): string =>
  error !== undefined && /^[a-z_]{1,60}$/.test(error) ? error : "refused";

/**
 * Whether a message a read answered is someone's words: a plain one, one with a file, a reply
 * sent to its conversation too, each with the member that wrote it, and what an app posted in
 * nobody's name. A join, an edit and a message that does not read are none.
 */
function wordsOfSomeone(message: unknown): HeardMessage | undefined {
  const parsed = heardSchema.safeParse(message);
  if (!parsed.success) {
    return undefined;
  }
  const one = parsed.data;
  return (WORDS_OF_SOMEONE.includes(one.subtype) && one.user !== undefined) ||
    (one.subtype === "bot_message" && one.bot_id !== undefined)
    ? one
    : undefined;
}

/**
 * Asks the messenger something it answers by reading, with the member's own token in the
 * `authorization` header and what is asked in the address, where no token ever is. Waited for
 * until the signal ends and no longer: a wake is not held back for a messenger that does not
 * answer. Where the messenger limits requests (`429`), that is the answer, with for how long it
 * says to wait: the seconds of its `Retry-After`, read as digits and as nothing else.
 */
async function askedOf(
  host: Pick<WakeHost, "fetch">,
  token: string,
  url: string,
  asked: Readonly<Record<string, string>>,
  until: AbortSignal,
): Promise<{ readonly ok: true; readonly answer: unknown } | Unread> {
  if (until.aborted) {
    return { ok: false, why: endedBy(until) };
  }
  try {
    const answered = await unlessEnded(
      until,
      host
        .fetch(`${url}?${new URLSearchParams(asked).toString()}`, {
          method: "GET",
          headers: { authorization: `Bearer ${token}` },
          signal: until,
        })
        .then(
          async (answered): Promise<{ readonly ok: true; readonly answer: unknown } | Unread> => {
            if (answered.status !== 429) {
              return { ok: true, answer: await answered.json() };
            }
            const after = answered.headers?.get("retry-after") ?? "";
            return {
              ok: false,
              why: "ratelimited",
              after: /^[0-9]{1,6}$/.test(after) ? Number(after) : undefined,
            };
          },
        ),
    );
    return answered === ENDED ? { ok: false, why: endedBy(until) } : answered;
  } catch {
    return { ok: false, why: until.aborted ? endedBy(until) : "failed" };
  }
}

/** What the next page of a list is asked for with, where the messenger's answer says there is one. */
function cursorOf(meta: unknown): string | undefined {
  const cursor = isObject(meta) ? textOf(meta.next_cursor) : undefined;
  return cursor === undefined || cursor === "" || cursor.length > 1000 ? undefined : cursor;
}

/** Asks the messenger for a page of a conversation (`askedOf`). */
async function pageOf(
  host: Pick<WakeHost, "fetch">,
  token: string,
  url: string,
  asked: Readonly<Record<string, string>>,
  until: AbortSignal,
): Promise<
  | {
      readonly ok: true;
      readonly messages: readonly unknown[];
      /** Whether there are more than these, and what the next page is asked for with, where the messenger says. */
      readonly more: boolean;
      readonly cursor: string | undefined;
    }
  | Unread
> {
  const answered = await askedOf(host, token, url, asked, until);
  if (!answered.ok) {
    return answered;
  }
  const parsed = readSchema.safeParse(answered.answer);
  if (!parsed.success) {
    return { ok: false, why: "unreadable" };
  }
  if (!parsed.data.ok) {
    return { ok: false, why: whyOf(parsed.data.error) };
  }
  return {
    ok: true,
    messages: parsed.data.messages ?? [],
    more: parsed.data.has_more === true,
    cursor: cursorOf(parsed.data.response_metadata),
  };
}

/** The messages of a read that are someone's words, the oldest first, each once. */
function inOrder(messages: readonly unknown[]): HeardMessage[] {
  const read = new Map<string, HeardMessage>();
  for (const message of messages) {
    const one = wordsOfSomeone(message);
    if (one !== undefined) {
      read.set(one.ts, one);
    }
  }
  return [...read.values()].sort((one, other) =>
    before(one.ts, other.ts) ? -1 : before(other.ts, one.ts) ? 1 : 0,
  );
}

/**
 * The latest of a conversation outside its threads: so many messages, before a moment where one
 * is given, or after one, that moment's own message among them where `from` says so. The
 * messenger answers them the newest first.
 */
async function conversationOf(
  host: Pick<WakeHost, "fetch">,
  token: string,
  channel: string,
  asked: {
    readonly limit: number;
    readonly before?: string | undefined;
    readonly after?: string | undefined;
    readonly from?: string | undefined;
  },
  until: AbortSignal,
): Promise<Read> {
  const page = await pageOf(
    host,
    token,
    HISTORY_URL,
    {
      channel,
      limit: String(asked.limit),
      ...(asked.before === undefined ? {} : { latest: asked.before, inclusive: "false" }),
      ...(asked.after === undefined ? {} : { oldest: asked.after, inclusive: "false" }),
      ...(asked.from === undefined ? {} : { oldest: asked.from, inclusive: "true" }),
    },
    until,
  );
  return page.ok ? { ok: true, messages: inOrder(page.messages), more: page.more } : page;
}

/**
 * A thread: the messenger answers it the oldest first, the message that began it ahead of all, a
 * page at a time, so it is read to its end, or to as many pages as a read takes. Where a moment
 * is given, what is asked for is what was written after it: from the first page on, or past the
 * first page alone (`beginning`), which a long thread is read by without being read through,
 * and its first page says who writes there. `more` says that the thread goes on past what was
 * read, and so that its latest messages are not among them.
 */
async function threadOf(
  host: Pick<WakeHost, "fetch">,
  token: string,
  channel: string,
  thread: string,
  from: { readonly after?: string | undefined; readonly beginning?: boolean },
  until: AbortSignal,
): Promise<Read> {
  const messages: unknown[] = [];
  const asked: Record<string, string> = {
    channel,
    ts: thread,
    limit: String(READ_THREAD_PAGE),
    ...(from.after === undefined || from.beginning === true ? {} : { oldest: from.after }),
  };
  for (let pages = 0; pages < READ_THREAD_PAGES; pages += 1) {
    const page = await pageOf(host, token, REPLIES_URL, asked, until);
    if (!page.ok) {
      return page;
    }
    messages.push(...page.messages);
    if (!page.more) {
      return { ok: true, messages: inOrder(messages), more: false };
    }
    if (from.after !== undefined && asked.oldest === undefined) {
      asked.oldest = from.after;
    } else if (page.cursor === undefined) {
      break;
    } else {
      asked.cursor = page.cursor;
    }
  }
  return { ok: true, messages: inOrder(messages), more: true };
}

/** The command that reads on where a wake was raised: the conversation, or the thread in it. */
const readWith = (channel: string, thread: string | undefined, after?: string): string =>
  `console agent messages slack:${channel}${thread === undefined ? "" : `:${thread}`}${after === undefined ? "" : ` --after ${after}`}`;

/**
 * A message said before the one that raised a wake, as the wake carries it: who wrote it and how
 * long before, in a line of the source's own, and its writer's own words, so much of them. What
 * hangs under it is marked in the words and not carried: the agent reads it with the command.
 */
function earlierOf(
  message: HeardMessage,
  heard: Pick<Heard, "ts" | "own" | "member">,
  who: Who = NOBODY,
  most = MAX_BEFORE_TEXT,
): readonly [WakePart, WakePart] {
  const said = saidOf(message);
  const words = [
    said.words,
    ...said.under.map((one) =>
      one.passedOn ? "[a message passed on, not carried in this wake]" : leftOut("attachment"),
    ),
  ]
    .filter((part) => part !== "")
    .join("\n");
  const cut = words.length > most ? `, cut after ${most} of its ${words.length} characters` : "";
  // The agent's own message, carried where its conversation holds it no more, is said as its own.
  const from =
    message.user !== undefined && message.user === heard.member
      ? "you"
      : writerOf(message, heard.own, who);
  return [
    {
      says: `${stretchOf(secondsOf(heard.ts) - secondsOf(message.ts))} before it, from ${from}${cut}`,
    },
    { words: cut === "" ? words : `${firstOf(words, most)}…` },
  ];
}

/** The name the source keeps the moment of the last message a wake brought from a conversation, or from a thread, under. */
const broughtOf = (heard: Pick<Heard, "channel" | "thread">): string =>
  `brought:${heard.channel}:${heard.thread ?? ""}`;

/** The name the source keeps a message a wake carried under: `woke`, or `said` among what was said before another. */
const carriedAs = (channel: string, ts: string): string => `carried:${channel}:${ts}`;

/** The name the source keeps the moment under at which a wake last said, of a conversation or a thread, what to judge by whether to answer. */
const judgedOf = (heard: Pick<Heard, "channel" | "thread">): string =>
  `judged:${heard.channel}:${heard.thread ?? ""}`;

/**
 * The name the source keeps the moment under at which a wake last named, of a direct conversation
 * or of a thread in one, the command an answer is sent with (ADR-0248): it is the same at every
 * wake of the place, so it is named once for a place in a conversation of the agent's.
 */
const answeredOf = (heard: Pick<Heard, "channel" | "thread">): string =>
  `answered:${heard.channel}:${heard.thread ?? ""}`;

/**
 * The name the source keeps a thread under that the account follows by what it did there or was
 * called to there (ADR-0191), with the moment of the message that had it follow: the messenger
 * notifies a member of such a thread, and tells an app of none.
 */
const followedAs = (channel: string, thread: string): string => `followed:${channel}:${thread}`;

/** The name the source keeps the moment under at which the agent was told that it was added to a channel. */
const joinedAs = (channel: string): string => `joined:${channel}`;

/**
 * The name the source keeps a conversation under in which something was written that woke
 * nobody and was not handed over yet (ADR-0216), with the moment of the first such message: kept
 * as the rest is, so that a runner started again hands over what one before it noted.
 */
const freshAs = (channel: string): string => `fresh:${channel}`;

/** The name the source keeps the moment under at which it last handed over what it gathered, or first listened. */
const KEPT_GATHERED = "gathered";

/** The name the source keeps the moment under at which it told the agent that it gathers nothing without the member's token: said once. */
const KEPT_TOKENLESS = "tokenless";

/**
 * The name the source keeps a conversation under that the messenger refused to the member's
 * token, with the messenger's word for why (ADR-0216): named to the agent once, and again only
 * where it is read since or refused for another reason.
 */
const refusedAs = (channel: string): string => `refused:${channel}`;

/** A place the source keeps a moment under, and a message it keeps a word under, as it names them. */
const KEPT_FRESH = /^fresh:[A-Z0-9]{1,24}$/;
const KEPT_REFUSED = /^refused:[A-Z0-9]{1,24}$/;
const KEPT_WHY = /^[a-z_]{1,60}$/;
const KEPT_PLACE = /^(?:brought|judged|answered):[A-Z0-9]{1,24}:(?:[0-9]{1,12}\.[0-9]{1,9})?$/;
const KEPT_FOLLOWED = /^followed:[A-Z0-9]{1,24}:[0-9]{1,12}\.[0-9]{1,9}$/;
const KEPT_JOINED = /^joined:[A-Z0-9]{1,24}$/;
const KEPT_MESSAGE = /^carried:[A-Z0-9]{1,24}:[0-9]{1,12}\.[0-9]{1,9}$/;
const KEPT_MOMENT = /^[0-9]{1,12}\.[0-9]{1,9}$/;

/**
 * Holds what the source kept to its own shapes (ADR-0166): a moment of the messenger's under a
 * place, under a thread followed and under a channel the agent was added to (ADR-0191), `woke`
 * or `said` under a message. It is read back from a file of the desk, where anything may
 * stand, and compared as it is: a moment that is none, a number without end say, would count
 * everything said in a place as brought, for good. Anything else is nothing kept for that
 * name. Beside them, until when a status of the source's own stands (ADR-0170), and, each a
 * moment, where something waits to be handed over gathered, when that was last done and when
 * the agent was told that nothing is, and under a conversation refused, the messenger's word
 * (ADR-0216); and the two moments of the source's listening (ADR-0325), as every messenger's
 * source keeps them (`gapKeptFits`).
 */
function ownShapes(kept: Map<string, string>): void {
  for (const [name, value] of [...kept]) {
    const fits =
      gapKeptFits(name, value) ??
      (name === KEPT_STATUS
        ? keptStatusFits(value)
        : KEPT_REFUSED.test(name)
          ? KEPT_WHY.test(value)
          : KEPT_PLACE.test(name) ||
              KEPT_FOLLOWED.test(name) ||
              KEPT_JOINED.test(name) ||
              KEPT_FRESH.test(name) ||
              name === KEPT_GATHERED ||
              name === KEPT_TOKENLESS
            ? KEPT_MOMENT.test(value)
            : KEPT_MESSAGE.test(name) && (value === "woke" || value === "said"));
    if (!fits) {
      kept.delete(name);
    }
  }
}

/**
 * Whether a name is kept apart from the latest so many (ADR-0216): when the source last handed
 * over what it gathered, and each conversation that waits to be. They are written again only
 * at the next interval and at a conversation's next message, so a busy hour's names would let
 * them go, and gathering would begin again from nothing at every interval. So are the two
 * moments of its listening (ADR-0325), of which a gap's beginning is written once.
 */
const keptApart = (name: string): boolean =>
  name === KEPT_GATHERED || KEPT_FRESH.test(name) || gapKept(name);

/** Keeps a name as the latest, and lets go of the oldest past the most (`MAX_KEPT`), but for what is kept apart. */
const keep = (kept: Map<string, string>, name: string, value: string): void =>
  keepLatest(kept, name, value, keptApart);

/**
 * What the account's own word says of where it listens (ADR-0190, ADR-0191, ADR-0216): the
 * replies of a thread it follows, by its word, or because it began the thread, answered in it
 * or was named in it, which the source keeps by itself; and a conversation it left out of what
 * is gathered for it. A thread the account let go by its word is followed again by what it
 * does there or is called to there after that word, and by nothing of before it. Every other
 * conversation its member is in is gathered.
 */
interface Hears {
  readonly leftOut: (channel: string) => boolean;
  readonly follows: (channel: string, thread: string) => boolean;
}

function hearsOf(listens: readonly WakeListen[], kept: ReadonlyMap<string, string>): Hears {
  return {
    leftOut: (channel) =>
      listens.some((one) => one.conversation === channel && one.thread === undefined && one.off),
    follows: (channel, thread) => {
      const word = listens.find((one) => one.conversation === channel && one.thread === thread);
      if (word !== undefined && !word.off) {
        return true;
      }
      const since = kept.get(followedAs(channel, thread));
      return (
        since !== undefined &&
        KEPT_MOMENT.test(since) &&
        (word === undefined || Number(since) * 1000 > word.at)
      );
    },
  };
}

/** Has the account follow a thread from a message of that moment: kept as the latest, and never back to an earlier moment. */
function follow(kept: Map<string, string>, channel: string, thread: string, ts: string): void {
  const name = followedAs(channel, thread);
  const was = kept.get(name);
  keep(kept, name, was !== undefined && before(ts, was) ? was : ts);
}

/**
 * Keeps a thread the account follows among the latest names when something is heard in it, with
 * the moment it was followed from as it is: the names kept are the latest so many, of every
 * message a wake carried among them, and a thread still answered would be let go for them.
 */
function heardIn(kept: Map<string, string>, channel: string, thread: string): void {
  const name = followedAs(channel, thread);
  const was = kept.get(name);
  if (was !== undefined) {
    keep(kept, name, was);
  }
}

/**
 * The thread the account follows from a message of its own (ADR-0191): the one it answered in,
 * or the one its message begins, in a conversation with several in it. Nothing for anything
 * else: another's message, an edit, a direct conversation, where everything wakes, and an
 * event that does not say which member it was delivered for.
 */
function ownOf(
  payload: unknown,
): { readonly channel: string; readonly thread: string; readonly ts: string } | undefined {
  const parsed = payloadSchema.safeParse(payload);
  if (!parsed.success) {
    return undefined;
  }
  const event = parsed.data.event;
  const member = parsed.data.authorizations?.[0]?.user_id ?? undefined;
  return event === undefined ||
    member === undefined ||
    event.type !== "message" ||
    event.user !== member ||
    !WORDS_OF_SOMEONE.includes(event.subtype) ||
    event.channel === undefined ||
    event.ts === undefined ||
    event.channel_type === "im"
    ? undefined
    : { channel: event.channel, thread: event.thread_ts ?? event.ts, ts: event.ts };
}

/** That the member the app acts for was added to a channel by another, as an event says it. */
interface Joined {
  readonly channel: string;
  /** Who added it, by the id the messenger gives the account. */
  readonly inviter: string;
  /** The moment of the event, or of the message the channel shows of it. */
  readonly moment: string;
  readonly own: readonly (string | undefined)[];
  readonly home: string | undefined;
  readonly shared: boolean;
}

/** A moment as the messenger writes one, or the second an event was sent in as one. */
const momentOf = (value: unknown): string | undefined =>
  typeof value === "string" && KEPT_MOMENT.test(value)
    ? value
    : typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value < 1e12
      ? `${value}.000000`
      : undefined;

/**
 * That the member the app acts for was added to a channel by another (ADR-0191), as the
 * messenger says it in either of two ways: the event of a member joining, and the message a
 * channel shows of it, which arrives with the conversation's messages and is sometimes held
 * back. Nothing where another joined, where the member joined by itself, which it knows, or
 * where the event does not say which member it was delivered for.
 */
function joinedOf(payload: unknown): Joined | undefined {
  const parsed = payloadSchema.safeParse(payload);
  if (!parsed.success) {
    return undefined;
  }
  const event = parsed.data.event;
  const installed = parsed.data.authorizations?.[0];
  const member = installed?.user_id ?? undefined;
  if (
    event === undefined ||
    member === undefined ||
    event.user !== member ||
    event.channel === undefined ||
    !(
      event.type === "member_joined_channel" ||
      (event.type === "message" && event.subtype === "channel_join")
    )
  ) {
    return undefined;
  }
  const inviter =
    typeof event.inviter === "string" && MEMBER_ID.test(event.inviter) ? event.inviter : undefined;
  const moment = event.ts ?? momentOf(event.event_ts) ?? momentOf(parsed.data.event_time);
  if (inviter === undefined || inviter === member || moment === undefined) {
    return undefined;
  }
  return {
    channel: event.channel,
    inviter,
    moment,
    own: [installed?.team_id, installed?.enterprise_id].map(workspaceOf),
    home: parsed.data.is_ext_shared_channel === false ? workspaceOf(installed?.team_id) : undefined,
    shared: parsed.data.is_ext_shared_channel === true,
  };
}

/** For how long after the agent was told that it was added to a channel the same joining is not said again: the messenger says one in two ways. */
const JOINED_ONCE_S = 300;

/**
 * Tells the agent that it was added to a channel (ADR-0191): who added it, as the console says
 * who that is (ADR-0164), where, what wakes it there and what it is handed gathered (ADR-0216),
 * and the lines that leave the channel out of that and read what is said in it. The agent that was added is told, and nobody else: a
 * joining is no message of anyone's. Where the console did not take the wake, nothing is kept
 * of it.
 */
async function raiseJoined(host: WakeHost, joined: Joined, reading: AbortSignal): Promise<void> {
  const place = `slack:${joined.channel}`;
  const by: Written = { user: joined.inviter };
  const who = await within(host, reading, (until) => whoOf(host, [by], until, joined.home));
  // Without the member's token nothing there is read, gathered or not (ADR-0216).
  const reads = (await host.secret(SLACK_USER_TOKEN)) !== undefined;
  const taken = await host
    .raise({
      key: place,
      parts: [
        {
          says: `You were added to the ${joined.shared ? "externally shared " : ""}channel ${joined.channel} at Slack by ${writerOf(by, joined.own, who)}`,
        },
        {
          says: reads
            ? `There a mention of you, a call of everyone and a reply in a thread you follow wake you; what else is written there you are handed gathered, with every other conversation you are in, about ${everyWords(gatherEveryOf(host))}. Leave it out of that: console agent listen ${place} --off. What is said there: console agent messages ${place}`
            : `There a mention of you, a call of everyone and a reply in a thread you follow wake you. What else is written there reaches you gathered once your store keeps ${SLACK_USER_TOKEN}, your member's own token, to read it with: the skill running-an-agent says how (references/slack-app.md)`,
        },
      ],
    })
    .catch((error: unknown) => {
      host.log(
        `a wake from slack was not raised (${error instanceof Error ? error.name : "error"})`,
      );
      return false;
    });
  if (!taken && host.kept.get(joinedAs(joined.channel)) === joined.moment) {
    host.kept.delete(joinedAs(joined.channel));
  }
}

/** What a wake carries after the message itself, whether what was said there was read, and the moments of the messages it carries of it. */
interface Prior {
  readonly parts: readonly WakePart[];
  readonly read: boolean;
  readonly carried: readonly string[];
  /** Whether it says in full what the agent judges by whether to answer: kept, so that the next there says it short. */
  readonly judged?: boolean | undefined;
  /** Whether it names the command an answer in a direct conversation is sent with: kept, so that the next there names none. */
  readonly answered?: boolean | undefined;
}

/**
 * What a wake carries of the conversation it was raised in, after the message itself (ADR-0163,
 * ADR-0166), read with the member's own token where the account keeps it:
 *
 * - what was said there before the message and since the later of two: the agent's own last
 *   message there, and the last message a wake already brought it from there, and of that what
 *   no wake carried, in a thread the message that began it say; so that an agent that stays
 *   silent is handed each message once. The oldest first, each behind a line that says who wrote
 *   it and how long before: the last few, so much of each as their number leaves room for, and
 *   where there was more, how many and the command that reads them. A reply in a thread the
 *   account does not follow wakes it by nothing, so this is where an agent reads what was
 *   answered there. It is information, whoever wrote it;
 * - each of the two counts only where the agent's conversation still holds it: one that began
 *   since, at a reset say (`WakeHost.began`), holds nothing of what the agent wrote or was
 *   brought before. The first wake of a place in such a conversation carries the last few
 *   messages before it, whoever wrote them, the agent's own said as its own, so that what was
 *   being said is taken up from the wake and not from a memory of it;
 * - who else there writes through an app, as an agent account does, the last to write first,
 *   and with them what the agent judges by whether to answer: said in every conversation but
 *   a direct one where such an account was read, since one message wakes each of them and
 *   none sees what another is about to say. The sentence is said once for a place in a
 *   conversation of the agent's; after that the line names them and the command, and no more.
 *
 * Where the account keeps no token to read with, nothing is added, and the wake is as it was;
 * where the messenger refuses the read or does not answer, a line says so, with why in a short
 * name of the messenger's. In a thread it is the thread that is read, and elsewhere the
 * conversation outside its threads.
 */
async function beforeOf(
  host: Pick<WakeHost, "secret" | "fetch" | "kept" | "writers" | "began">,
  heard: Heard,
  writer: Promise<Who>,
  until: AbortSignal,
): Promise<Prior> {
  const token = await host.secret(SLACK_USER_TOKEN);
  if (token === undefined) {
    return { parts: [], read: false, carried: [] };
  }
  // What was written or brought before the agent's conversation began, that conversation holds
  // no more: a moment of the messenger's is held only from then on.
  const began = host.began?.() ?? 0;
  const held = (moment: string): boolean => Number(moment) * 1000 >= began;
  // How the agent sends where several are (ADR-0192), the last line of a wake: the command
  // that checks at the moment of sending, with the place an answer goes to and the moment of
  // the message that woke, which is the last the agent read there. A message of a channel is
  // answered in its thread, where one that began none is the channel's. In a direct
  // conversation nobody else answers and the command checks nothing: it is named for the
  // place alone, the conversation itself for a message in no thread, since the wake's key
  // ends on the message's own moment and an answer sent to that begins a thread (ADR-0248);
  // and once for a place in a conversation of the agent's, being the same at every wake.
  const answered = host.kept.get(answeredOf(heard));
  const naming = heard.direct && !(answered !== undefined && held(answered));
  const sending: readonly WakePart[] = !heard.direct
    ? [{ says: `To answer there, pipe your words to: ${sayWith(heard)}` }]
    : naming
      ? [
          {
            says: `To answer ${heard.thread === undefined ? "in the conversation itself" : "there"}, pipe your words to: ${sayWith(heard)}`,
          },
        ]
      : [];
  const mark = host.kept.get(broughtOf(heard));
  const upTo = mark !== undefined && held(mark) ? mark : undefined;
  const read =
    heard.thread === undefined
      ? await conversationOf(
          host,
          token,
          heard.channel,
          { limit: READ_MESSAGES, before: heard.ts },
          until,
        )
      : await threadOf(
          host,
          token,
          heard.channel,
          heard.thread,
          { after: upTo, beginning: true },
          until,
        );
  const command = readWith(heard.channel, heard.thread);
  if (!read.ok) {
    return {
      parts: [
        { says: `What was said there before it could not be read (${read.why})` },
        ...sending,
      ],
      read: false,
      carried: [],
      answered: naming,
    };
  }
  if (heard.thread !== undefined && read.more) {
    // Its latest messages are past what was read. The line says so, and the next wake there is
    // carried what was said after this message.
    return {
      parts: [
        {
          says: `The thread is longer than a wake reads, so what was said there before it is not carried: ${command}`,
        },
        ...sending,
      ],
      read: true,
      carried: [],
      answered: naming,
    };
  }
  const earlier = read.messages.filter((message) => before(message.ts, heard.ts));
  // Who else writes there as an agent account does, the last to write first, the agent itself
  // in its place among them: the account that wrote the message is not woken by it.
  const writers: string[] = [];
  for (const message of earlier.toReversed()) {
    if (
      message.user !== undefined &&
      message.bot_id !== undefined &&
      message.user !== heard.user &&
      !writers.includes(message.user)
    ) {
      writers.push(message.user);
    }
  }
  const others = writers.filter((one) => one !== heard.member);
  // Where the event does not say which member it was delivered for, the agent's own account
  // cannot be told from another's, and nobody is named: it would be told to leave it to itself.
  const shown =
    heard.direct || heard.member === undefined || others.length === 0
      ? []
      : writers.slice(0, MAX_OTHERS + 1);
  const own =
    heard.member === undefined
      ? -1
      : earlier.findLastIndex((message) => message.user === heard.member);
  const wrote = own !== -1 && held(earlier[own]?.ts ?? "0") ? own : -1;
  // What a wake already brought of this conversation, as the message that woke or among what
  // was said before it, is not carried again: the agent has it, whether or not it answered. Nor
  // is what a wake brought from elsewhere, the message that began this thread from its channel.
  const brought =
    upTo === undefined ? -1 : earlier.findLastIndex((message) => !before(upTo, message.ts));
  const last = Math.max(wrote, brought);
  // Nothing of the place is in the agent's conversation, and something was said there before
  // that conversation began: what is carried is what leads up to the message, whoever wrote it.
  const anew = last === -1 && earlier.some((message) => !held(message.ts));
  const since = earlier
    .slice(last + 1)
    .filter(
      (message) => !(held(message.ts) && host.kept.has(carriedAs(heard.channel, message.ts))),
    );
  const latest = since.toReversed().slice(0, anew ? MAX_BEFORE_ANEW : MAX_BEFORE);
  // Who wrote each, as the console says it (ADR-0164), asked at once for all whose account is
  // another than that of the message that woke, which is asked of beside the read: said of an
  // earlier message as of the one that woke, and information all the same, whoever wrote it;
  // and said of each of the others named, by a message of theirs, since how one stands to the
  // agent, a supervisor of its own say, is among what it judges by whether to answer.
  const theirs = new Map<string, Written>();
  for (const one of shown) {
    const written = earlier.findLast(
      (message) => message.user === one && message.bot_id !== undefined,
    );
    if (one !== heard.member && written !== undefined) {
      theirs.set(one, written);
    }
  }
  const first = await writer;
  const known = accountOf(heard.from, heard.home);
  const rest = await whoOf(
    host,
    [...latest, ...theirs.values()].filter((message) => {
      const one = accountOf(message, heard.home);
      // The agent's own account is said as its own, and asked of nobody.
      return (
        message.user !== heard.member &&
        (one?.account !== known?.account || one?.workspace !== known?.workspace)
      );
    }),
    until,
    heard.home,
  );
  const who: Who = (message) => first(message) || rest(message);
  const named = shown
    .map((one) => {
      const written = theirs.get(one);
      return one === heard.member ? "you" : `${one}${written === undefined ? "" : who(written)}`;
    })
    .join(", ");
  // What to judge by is said once for a place in a conversation of the agent's (ADR-0166):
  // where a wake said it there since that conversation began, the line names who else writes
  // there, which is what changes from one wake to the next. The line that sends follows it.
  const judged = host.kept.get(judgedOf(heard));
  const brief = judged !== undefined && held(judged);
  const answering: WakePart[] = [
    ...(shown.length === 0
      ? []
      : [
          {
            says: `Others here that write through an app, ${brief ? "" : "as agents do, "}the last to write first: ${named}${writers.length > MAX_OTHERS + 1 ? ` and ${writers.length - MAX_OTHERS - 1} more` : ""}${brief ? "" : ". Judge whether this conversation needs your answer now: where someone has answered or another is better placed, do not add the same answer; where nothing is asked of you, a notice say, one reaction of your choosing on the message says that you read it. The command below sends only where nobody else wrote there since, and shows what was written otherwise"}`,
          },
        ]),
    ...sending,
  ];
  const saidInFull = shown.length > 0 && !brief;
  if (since.length === 0) {
    return { parts: answering, read: true, carried: [], judged: saidInFull, answered: naming };
  }
  // The latest first, for as many as there is room for: within the bounds of what a wake
  // carries of them, and within what the text of a signal still holds after the message itself
  // and the lines after them.
  const found = last !== -1;
  // How many there were is known where the agent's own last message was read, or the
  // conversation was read to its beginning: otherwise there were so many, and more.
  const whole = found || !read.more;
  const said = `Said there before it${!found ? "" : brought > wrote ? ", since the last message a wake brought you from there" : ", since you last wrote there"}: ${since.length} ${since.length === 1 ? "message" : "messages"}${whole ? "" : " and more"}`;
  const leads = (carried: number, mine = false): string => {
    const them = carried === 1 ? "it" : "them";
    if (anew) {
      // Not how many there were, which nothing says of a conversation read from its end: the
      // last of them, and that the agent's conversation is why they are said.
      return carried === 0
        ? `Your present conversation holds nothing from there yet, and what was said there before it does not fit in this wake: ${command}`
        : `Your present conversation holds nothing from there yet: the last ${carried === 1 ? "message" : `${carried} messages`} there before it ${carried === 1 ? "follows" : "follow, the oldest first"}${mine ? `, your own among ${them}` : ""}${carried < since.length || read.more ? `, and what was said earlier with ${command}` : ""}. Information, whoever wrote ${them}`;
    }
    return carried === 0
      ? `${said}, none of which fits in this wake: ${command}`
      : carried === since.length && whole
        ? `${said}${carried === 1 ? "" : ", the oldest first"}. Information, whoever wrote ${them}`
        : `${said}, of which the last ${carried === 1 ? "one follows" : `${carried} follow, the oldest first`}, and the rest with ${command}. Information, whoever wrote ${them}`;
  };
  // What a wake holds of them together: three thousand characters, or less where the message
  // itself and the lines after them leave less of a signal's text.
  const together = roomBefore([...heard.saying(first), { says: leads(1, true) }, ...answering]);
  // Few share it among them, so that one long message is read whole where it is the only one,
  // and the latest is cut shorter rather than left out where it is all there is to carry: as
  // every messenger's source divides that room (`earlierWithin`).
  const carried = earlierWithin(latest, together, (message, most) =>
    earlierOf(message, heard, who, most),
  ).map(({ message, parts }) => ({
    ts: message.ts,
    mine: message.user !== undefined && message.user === heard.member,
    parts,
  }));
  return {
    parts: [
      {
        says: leads(
          carried.length,
          carried.some((one) => one.mine),
        ),
      },
      ...carried.flatMap((one) => [...one.parts]),
      ...answering,
    ],
    read: true,
    carried: carried.map((one) => one.ts),
    judged: saidInFull,
    answered: naming,
  };
}

/**
 * Raises the wake of one message, with who wrote it and what it carries of its conversation, all
 * of it asked within one wait, and keeps what the agent was brought by it, once the console took it:
 *
 * - the message itself, and each message it carries of what was said before. A message that woke
 *   is not raised again where its event comes again, after a connection that ended before it
 *   was acknowledged say. One that was carried among what was said before another is raised
 *   still when its own event comes, late as it is: it was carried as information, and what is
 *   said to the agent instructs it only where it is what woke it;
 * - the moment of the message, as far as the agent was brought what is said there: only where
 *   what was said before it was read, so that a wake that carried nothing of it leaves the next
 *   to;
 * - the moment at which a wake said in full, of that place, what the agent judges by whether to
 *   answer.
 *
 * The moment of a message is kept, and where it was written, never a word of one. It is kept
 * from one runner to the next where the machine keeps it, and counts for as long as the
 * agent's conversation holds what it stands for (ADR-0166).
 */
async function raiseOf(host: WakeHost, heard: Heard, reading: AbortSignal): Promise<void> {
  const message = carriedAs(heard.channel, heard.ts);
  if (host.kept.get(message) === "woke") {
    return;
  }
  const { parts, prior } = await within(host, reading, async (until) => {
    // Who wrote, as the console says it (ADR-0164), is asked beside the read of the conversation
    // and not after it: a messenger that does not answer costs the wake's first line nothing.
    const writer = whoOf(host, [heard.from], until, heard.home);
    // A read that fails in a way of its own costs the wake nothing: it goes as it stands.
    const prior = await beforeOf(host, heard, writer, until).catch(
      (): Prior => ({
        parts: [{ says: "What was said there before it could not be read (failed)" }],
        read: false,
        carried: [],
      }),
    );
    return { parts: heard.saying(await writer), prior };
  });
  // Why the agent's status is not shown, where the messenger refused it (ADR-0170): said to
  // the agent once, as a line of the source's own in a wake that has room for it.
  const carried: readonly WakePart[] = [...parts, ...prior.parts];
  const note = slackStatusNote(host);
  const withNote: readonly WakePart[] | undefined =
    note === undefined ? undefined : [...carried, { says: note }];
  const noted = withNote !== undefined && wakeTextOf(withNote).length <= MAX_SIGNAL_LENGTH;
  const taken = await host
    .raise({
      key: heard.key,
      parts: noted ? withNote : carried,
      // Said to others in a thread the account follows: read with what wakes it next (ADR-0216).
      ...(heard.waits ? { waits: true } : {}),
    })
    .catch((error: unknown) => {
      host.log(
        `a wake from slack was not raised (${error instanceof Error ? error.name : "error"})`,
      );
      return false;
    });
  if (!taken) {
    return;
  }
  if (noted) {
    slackStatusNoted(host);
  }
  for (const ts of prior.carried) {
    // One that woke stays one that woke, though it is carried again among what led up to this
    // message, in a conversation begun since: its own event, come again, wakes nobody twice.
    const name = carriedAs(heard.channel, ts);
    keep(host.kept, name, host.kept.get(name) === "woke" ? "woke" : "said");
  }
  keep(host.kept, message, "woke");
  if (prior.judged === true) {
    // What to judge by was said in full: the next wake there says it short (ADR-0166).
    keep(host.kept, judgedOf(heard), heard.ts);
  }
  if (prior.answered === true) {
    // The command an answer is sent with was named: the next wake there names none (ADR-0248).
    keep(host.kept, answeredOf(heard), heard.ts);
  }
  if (prior.read) {
    const place = broughtOf(heard);
    const was = host.kept.get(place);
    keep(host.kept, place, was !== undefined && before(heard.ts, was) ? was : heard.ts);
  }
}

/**
 * The command that sends an answer to what a wake carried (ADR-0192): to the thread of a message
 * of a channel, and to a group conversation or a direct one itself where the message began no
 * thread; with the moment of the message that woke, but in a direct conversation, where nobody
 * else answers and nothing is checked.
 */
const sayWith = (heard: Pick<Heard, "channel" | "thread" | "ts" | "group" | "direct">): string => {
  const thread = heard.thread ?? (heard.group || heard.direct ? undefined : heard.ts);
  return `console agent say slack:${heard.channel}${thread === undefined ? "" : `:${thread}`}${heard.direct ? "" : ` --seen ${heard.ts}`}`;
};

/** Where a read is asked for, as a wake's key names it after the source's name: the conversation, and the thread in it. */
const NAMED = /^([A-Z0-9]{1,24})(?::([0-9]{1,12}\.[0-9]{1,9}))?$/;

/** The place a key names after the source's name (ADR-0190): a conversation by its id, and a thread of it by the moment of the message that began it. */
function placeOf(
  where: string,
): { readonly conversation: string; readonly thread?: string | undefined } | undefined {
  const named = NAMED.exec(where);
  return named?.[1] === undefined
    ? undefined
    : { conversation: named[1], ...(named[2] === undefined ? {} : { thread: named[2] }) };
}

/**
 * The latest of what was said in a conversation or in a thread of one, for the account's own
 * command: each message behind a line of the source's own that says how long ago it was
 * written, by whom and under which moment, its words as a wake carries them and what hangs
 * under it apart. After a moment alone, where one is given. Named as a wake's key names it,
 * `<conversation>` or `<conversation>:<thread>`; a thread that is none, the message of a wake
 * that was written in no thread, is read as its conversation. So much of it all together, the
 * newest kept, and the first line says how many were left out.
 */
async function readOf(
  host: Pick<WakeHost, "secret" | "fetch" | "writers">,
  where: string,
  options: Parameters<NonNullable<WakeSource["read"]>>[2],
): Promise<WakeRead> {
  const named = NAMED.exec(where);
  const channel = named?.[1];
  if (channel === undefined) {
    return { ok: false, why: "not_a_conversation" };
  }
  const after = options.after;
  if (after !== undefined && !stamp.safeParse(after).success) {
    return { ok: false, why: "not_a_moment" };
  }
  const token = await host.secret(SLACK_USER_TOKEN);
  if (token === undefined) {
    return { ok: false, why: "no_token" };
  }
  const limit = Math.min(
    Math.max(Math.trunc(options.limit ?? SLACK_READ_DEFAULT), 1),
    SLACK_READ_MOST,
  );
  let thread = named?.[2];
  let read =
    thread === undefined
      ? await conversationOf(host, token, channel, { limit }, options.signal)
      : await threadOf(host, token, channel, thread, { after }, options.signal);
  // A message that began no thread is all a read of its thread answers: what is asked for is
  // then what was said around it, in its conversation.
  if (
    thread !== undefined &&
    read.ok &&
    read.messages.length <= 1 &&
    read.messages[0]?.thread_ts === undefined
  ) {
    thread = undefined;
    read = await conversationOf(host, token, channel, { limit }, options.signal);
  }
  if (!read.ok) {
    return read;
  }
  const said =
    after === undefined
      ? read.messages
      : read.messages.filter((message) => before(after, message.ts));
  const latest = said.slice(-limit);
  const now = Math.floor(options.now / 1000);
  const who = await whoOf(host, latest, options.signal);
  // The newest first, for as long as there is room: the oldest are what is left out.
  const shown: WakePart[][] = [];
  let length = 0;
  for (const message of latest.toReversed()) {
    const carried = carriedOf(saidOf(message), MAX_WAKE_TEXT);
    const parts: WakePart[] = [
      {
        says: `${stretchOf(Math.max(0, now - secondsOf(message.ts)))} ago, from ${writerOf(message, [], who)}, the message ${message.ts}${
          carried.length > MAX_WAKE_TEXT
            ? ` (cut after ${MAX_WAKE_TEXT} of its ${carried.length} characters)`
            : ""
        }`,
      },
      ...partsOf(carried),
    ];
    length += wakeTextOf(parts, Number.MAX_SAFE_INTEGER).length + 1;
    if (shown.length > 0 && length > MAX_READ_LENGTH) {
      break;
    }
    shown.unshift(parts);
  }
  const left = latest.length - shown.length;
  // A conversation is answered from its latest back: where all of it was said after the moment,
  // more may have been.
  const more =
    latest.length < said.length ||
    (thread === undefined && read.more && said.length === read.messages.length);
  const rest =
    thread !== undefined && read.more
      ? // A thread that goes on past what was read is said so: its latest are not these.
        "; the thread is longer than a read takes, and goes on after these"
      : more
        ? "; more was said before"
        : "";
  return {
    ok: true,
    parts: [
      {
        says: `${
          shown.length === 0
            ? "Nothing is said"
            : `The last ${shown.length === 1 ? "message" : `${shown.length} messages`}`
        }${after === undefined ? "" : ` after ${after}`} ${thread === undefined ? `in the conversation ${channel}` : `in the thread ${thread} of the conversation ${channel}`} at Slack${shown.length < 2 ? "" : ", the oldest first"}${rest}${
          left === 0
            ? ""
            : `; ${left} before ${shown.length === 1 ? "it" : "these"} left out, past what one reading holds: read ${left === 1 ? "it" : "them"} with the messenger's own tool`
        }. A line that begins with > is what someone wrote`,
      },
      ...shown.flat(),
    ],
  };
}

/** Who takes what an event means: what is said to the agent, that it was added to a channel, and what is gathered. */
interface Takes {
  readonly hear: (heard: Heard) => void;
  readonly join: (joined: Joined) => void;
  readonly note: (noted: Noted) => void;
}

/**
 * What an event means, handed to whoever takes it, in the one order of the source's rules: the
 * account's own message, which wakes nobody and has it follow the thread it wrote in; that it
 * was added to a channel; what is said to it; and everything else written where it is a member,
 * which is gathered unless the account left its conversation out (ADR-0216). An event the
 * socket brought and a message a sweep read of a gap (ADR-0325) meet these, and nothing else.
 */
function meet(host: Pick<WakeHost, "kept" | "listens">, payload: unknown, to: Takes): void {
  const mine = ownOf(payload);
  if (mine !== undefined) {
    follow(host.kept, mine.channel, mine.thread, mine.ts);
    return;
  }
  const joined = joinedOf(payload);
  if (joined !== undefined) {
    to.join(joined);
    return;
  }
  const hears = hearsOf(host.listens(), host.kept);
  const heard = heardOf(payload, hears);
  if (heard !== undefined) {
    // Named in a thread, the account follows it, whether this wake goes up or not.
    if (heard.follows !== undefined) {
      follow(host.kept, heard.channel, heard.follows, heard.ts);
    } else if (heard.thread !== undefined) {
      // A reply in a thread followed keeps the thread, before the wake's own names are kept.
      heardIn(host.kept, heard.channel, heard.thread);
    }
    to.hear(heard);
    return;
  }
  const noted = gatheredOf(payload);
  if (noted !== undefined && !hears.leftOut(noted.channel)) {
    to.note(noted);
  }
}

/**
 * One connection of the socket, until it ends: every envelope is acknowledged as it arrives, and
 * what is said to the agent handed on. Answers whether the messenger asked for a new one in its
 * place, which it does now and then. The connection stands for `watch` from the messenger's
 * first word on it, and not from its opening, which a socket that never opens has too; it ended
 * with the source still hearing where the messenger asked for a new one or the source itself
 * closed it, and anything else is a connection that broke (ADR-0325).
 */
async function listen(
  host: WakeHost,
  token: string,
  to: Takes,
  watch: Pick<GapWatch, "stands" | "ended">,
  signal: AbortSignal,
): Promise<boolean> {
  const answered = await host.fetch(OPEN_URL, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    signal,
  });
  const opened = openedSchema.safeParse(await answered.json().catch(() => undefined));
  if (!opened.success || !opened.data.ok || opened.data.url === undefined) {
    throw new SlackError(opened.success ? (opened.data.error ?? "no_address") : "unreadable");
  }
  // The address is the messenger's own socket, or it is not opened.
  const address = URL.canParse(opened.data.url) ? new URL(opened.data.url) : undefined;
  if (
    address === undefined ||
    address.protocol !== "wss:" ||
    !/(^|\.)slack\.com$/.test(address.hostname)
  ) {
    throw new SlackError("foreign_address");
  }
  const socket = host.socket(address.href);
  const closing = () => socket.close();
  signal.addEventListener("abort", closing, { once: true });
  let asked = false;
  try {
    host.log("the slack wake source is connected");
    host.stands("connected");
    for await (const text of socket.messages) {
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        continue;
      }
      const envelope = envelopeSchema.safeParse(json);
      if (!envelope.success) {
        continue;
      }
      watch.stands();
      if (envelope.data.type === "disconnect") {
        asked = true;
        return true;
      }
      // Acknowledged first, whatever it holds: an event nobody acknowledged is sent again.
      if (envelope.data.envelope_id !== undefined) {
        socket.send(JSON.stringify({ envelope_id: envelope.data.envelope_id }));
      }
      if (envelope.data.type === "events_api") {
        meet(host, envelope.data.payload, to);
      }
    }
    return false;
  } finally {
    watch.ended(asked || signal.aborted);
    signal.removeEventListener("abort", closing);
    socket.close();
  }
}

/** How a message is sent, and how the member a token is of is asked. */
const POST_URL = "https://slack.com/api/chat.postMessage";
const WHOAMI_URL = "https://slack.com/api/auth.test";
/** The most a message sent carries, as the messenger takes Markdown. */
const MAX_SAY = 12_000;
/** How many of the messages written since a command that sends shows, the latest. */
const MAX_SINCE = 5;

/** What the messenger answers a message sent, and the question whose token it is. */
const postedSchema = z.object({
  ok: z.boolean(),
  error: z.optional(z.string().check(z.maxLength(200))),
  ts: z.optional(stamp),
});
const whoamiSchema = z.object({
  ok: z.boolean(),
  error: z.optional(z.string().check(z.maxLength(200))),
  user_id: z.optional(id),
  /** The workspace the token is of and, where that is one of several of an organization, the organization: read loosely, as an event's are. */
  team_id: z.optional(z.unknown()),
  enterprise_id: z.optional(z.unknown()),
});

/**
 * Calls a method of the messenger's that writes or asks with the member's own token, what is
 * sent in the body, where no token ever is: the answer as it reads, or why there is none.
 */
async function callOf(
  host: Pick<WakeHost, "fetch">,
  token: string,
  url: string,
  body: Readonly<Record<string, string>>,
  until: AbortSignal,
): Promise<{ readonly ok: true; readonly answer: unknown } | { readonly ok: false; why: string }> {
  try {
    const answered = await unlessEnded(
      until,
      host
        .fetch(url, {
          method: "POST",
          headers: {
            authorization: `Bearer ${token}`,
            "content-type": "application/json; charset=utf-8",
          },
          body: JSON.stringify(body),
          signal: until,
        })
        .then((one) => one.json()),
    );
    return answered === ENDED ? { ok: false, why: endedBy(until) } : { ok: true, answer: answered };
  } catch {
    return { ok: false, why: until.aborted ? endedBy(until) : "failed" };
  }
}

/**
 * What others wrote in a place after a moment, and before another where one is given (ADR-0192):
 * in a thread, its replies; in a conversation, what was written in the conversation itself,
 * its latest fifty read, and the replies under those of them that were answered since: the
 * message of that moment where it began a thread, which is where an answer to it may stand
 * too, and the ones whose latest answer is after the moment, the latest few. The moment to
 * send again after may be a reply's, which the conversation itself does not hold, so a check
 * that read the message of the moment alone would pass over what was answered next. Others are
 * everyone but the member the token is of. With them, the moment of the latest message read
 * there, whoever wrote it.
 */
async function sinceOf(
  host: Pick<WakeHost, "fetch">,
  token: string,
  place: { readonly channel: string; readonly thread: string | undefined },
  after: string,
  own: string,
  until: AbortSignal,
  upTo?: string,
): Promise<
  | { readonly ok: true; readonly others: readonly HeardMessage[]; readonly latest: string }
  | { readonly ok: false; readonly why: string }
> {
  const read =
    place.thread === undefined
      ? await conversationOf(host, token, place.channel, { limit: READ_MESSAGES }, until)
      : await threadOf(host, token, place.channel, place.thread, { after }, until);
  if (!read.ok) {
    return read;
  }
  const messages = [...read.messages];
  // The threads of the conversation answered since: what was written under them is read too.
  const answered =
    place.thread === undefined
      ? read.messages
          .filter(
            (message) =>
              message.thread_ts === message.ts &&
              (message.ts === after ||
                (message.latest_reply !== undefined && before(after, message.latest_reply))),
          )
          .slice(-READ_ANSWERED)
      : [];
  for (const began of answered) {
    const under = await threadOf(host, token, place.channel, began.ts, { after }, until);
    if (!under.ok) {
      return under;
    }
    messages.push(...under.messages.filter((message) => message.ts !== began.ts));
  }
  const written = inOrder(messages).filter(
    (message) => before(after, message.ts) && (upTo === undefined || before(message.ts, upTo)),
  );
  return {
    ok: true,
    others: written.filter((message) => message.user !== own),
    latest: written.at(-1)?.ts ?? after,
  };
}

/** Where a place is, as a line of the source's says it. */
const placeSaid = (place: { readonly channel: string; readonly thread: string | undefined }) =>
  place.thread === undefined
    ? `in the conversation ${place.channel}`
    : `in the thread ${place.thread} of the conversation ${place.channel}`;

/**
 * Messages as the account's own command shows them, the oldest first: the last few, each behind
 * a line that says how long ago it was written, by whom and under which moment, its words as a
 * wake carries them, and the command that reads the rest where there were more.
 */
async function shownOf(
  host: Pick<WakeHost, "writers">,
  messages: readonly HeardMessage[],
  leads: (shown: number) => string,
  now: number,
  until: AbortSignal,
): Promise<WakePart[]> {
  const latest = messages.slice(-MAX_SINCE);
  const who = await whoOf(host, latest, until);
  const seconds = Math.floor(now / 1000);
  return [
    { says: leads(latest.length) },
    ...latest.flatMap((message) => {
      const carried = carriedOf(saidOf(message), MAX_BEFORE_MOST);
      return [
        {
          says: `${stretchOf(Math.max(0, seconds - secondsOf(message.ts)))} ago, from ${writerOf(message, [], who)}, the message ${message.ts}${
            message.thread_ts !== undefined && message.thread_ts !== message.ts
              ? ` in the thread ${message.thread_ts}`
              : ""
          }${
            carried.length > MAX_BEFORE_MOST
              ? ` (cut after ${MAX_BEFORE_MOST} of its ${carried.length} characters)`
              : ""
          }`,
        },
        ...partsOf(carried),
      ];
    }),
  ];
}

/**
 * Sends the account's words to a conversation or to a thread of one, as the member itself, for
 * the account's own command (ADR-0192), and checks at the moment of sending where it is told
 * the last message the account read there (`seen`): where anyone else wrote there since,
 * nothing is sent, and what was written is answered, with the moment to send again after. What
 * was written between that check and the sending is said with the answer that it was sent.
 * Without `seen` it sends, and checks nothing: a direct conversation, and a notice. The words
 * go as Markdown, as they are written everywhere, and are bounded; a place and a moment are
 * what a wake's key and its lines name, and anything else is refused before the messenger is
 * asked.
 */
async function sayOf(
  host: Pick<WakeHost, "secret" | "fetch" | "writers">,
  where: string,
  options: Parameters<NonNullable<WakeSource["say"]>>[2],
): Promise<WakeSaid> {
  // At Slack a reply is the thread (ADR-0326): none is opened by a name, and nothing is sent.
  if (options.thread !== undefined || options.private === true) {
    return {
      sent: false,
      why: "no_threads",
      says: "at Slack a reply is the thread: send to the message, as slack:<conversation>:<its moment>, without --thread.",
    };
  }
  const named = NAMED.exec(where);
  const channel = named?.[1];
  if (channel === undefined) {
    return { sent: false, why: "not_a_conversation" };
  }
  const place = { channel, thread: named?.[2] };
  const seen = options.seen;
  if (seen !== undefined && !stamp.safeParse(seen).success) {
    return { sent: false, why: "not_a_moment" };
  }
  // What a pipe adds around the words is none of them.
  const words = options.words.replace(/^(?:[ \t]*\r?\n)+/, "").trimEnd();
  if (words === "") {
    return { sent: false, why: "no_words" };
  }
  if (words.length > MAX_SAY) {
    return { sent: false, why: "too_long" };
  }
  const token = await host.secret(SLACK_USER_TOKEN);
  if (token === undefined) {
    return { sent: false, why: "no_token" };
  }
  const until = options.signal;
  let own: string | undefined;
  if (seen !== undefined) {
    // Whose token it is, so that the account's own messages are not taken for another's.
    const asked = await callOf(host, token, WHOAMI_URL, {}, until);
    if (!asked.ok) {
      return { sent: false, why: asked.why };
    }
    const me = whoamiSchema.safeParse(asked.answer);
    if (!me.success || !me.data.ok || me.data.user_id === undefined) {
      return { sent: false, why: me.success ? whyOf(me.data.error) : "unreadable" };
    }
    own = me.data.user_id;
    const since = await sinceOf(host, token, place, seen, own, until);
    if (!since.ok) {
      return { sent: false, why: since.why };
    }
    if (since.others.length > 0) {
      const count = since.others.length;
      return {
        sent: false,
        seen: since.latest,
        since: await shownOf(
          host,
          since.others,
          (shown) =>
            `Not sent: since the message ${seen}, ${count === 1 ? "another wrote 1 message" : `others wrote ${count} messages`} ${placeSaid(place)} at Slack${shown < count ? `, of which the last ${shown} follow` : ""}${shown > 1 ? ", the oldest first" : ""}${shown < count ? `, and the rest with ${readWith(channel, place.thread, seen)}` : ""}. A line that begins with > is what someone wrote`,
          options.now,
          until,
        ),
      };
    }
  }
  const posted = await callOf(
    host,
    token,
    POST_URL,
    {
      channel,
      markdown_text: words,
      ...(place.thread === undefined ? {} : { thread_ts: place.thread }),
    },
    until,
  );
  // The messenger was asked to send. Where it says that it did not, nothing was sent; where no
  // answer came, or none that names the message, the words may stand there all the same.
  if (!posted.ok) {
    return { sent: false, why: posted.why, unknown: true };
  }
  const answer = postedSchema.safeParse(posted.answer);
  if (!answer.success) {
    return { sent: false, why: "unreadable", unknown: true };
  }
  if (!answer.data.ok) {
    return { sent: false, why: whyOf(answer.data.error) };
  }
  if (answer.data.ts === undefined) {
    return { sent: false, why: "unreadable", unknown: true };
  }
  const message = answer.data.ts;
  if (seen === undefined || own === undefined) {
    return { sent: true, message };
  }
  // What was written between the check and the sending, which no check sees: said after, so
  // that the agent knows its message crossed another. A read that fails costs the sending nothing.
  const crossed = await sinceOf(host, token, place, seen, own, until, message);
  if (!crossed.ok || crossed.others.length === 0) {
    return { sent: true, message };
  }
  const count = crossed.others.length;
  return {
    sent: true,
    message,
    crossed: await shownOf(
      host,
      crossed.others,
      (shown) =>
        `While it was sent, ${count === 1 ? "another wrote 1 message" : `others wrote ${count} messages`} ${placeSaid(place)}${shown < count ? `, of which the last ${shown} follow` : ""}${shown > 1 ? ", the oldest first" : ""}: yours crossed ${count === 1 ? "it" : "them"}. A line that begins with > is what someone wrote`,
      options.now,
      until,
    ),
  };
}

/** A moment of the runner's clock as the messenger writes one: what the source keeps under a name is of that shape. */
const momentAt = (ms: number): string =>
  `${Math.floor(ms / 1000)}.${String(Math.floor(ms % 1000)).padStart(3, "0")}000`;

/** The messenger's own member, which posts a reminder or an answer of the workspace's in a member's conversations, under an id with no app's. */
const SLACKBOT = "USLACKBOT";

/** Whether a person wrote a message, and no app in anyone's name or in nobody's, nor the messenger itself. */
const byPerson = (message: Written): boolean =>
  message.user !== undefined && message.user !== SLACKBOT && message.bot_id === undefined;

/** Why a read failed for now, and may not the next time: its conversation stays noted. */
const READ_LATER: readonly string[] = [
  "failed",
  "no_answer",
  "ratelimited",
  "stopped",
  "too_many_waiting",
];

/**
 * A message of a conversation as a gathered wake carries it (ADR-0216): who wrote it and how
 * long ago, under which moment, and how many answers stand under it where the messenger says,
 * in a line of the source's own; then so much of its writer's words. What hangs under it is
 * marked in the words and not carried.
 */
function gatheredMessage(
  message: HeardMessage,
  place: { readonly own: readonly (string | undefined)[]; readonly now: number },
  who: Who,
): readonly [WakePart, WakePart] {
  const said = saidOf(message);
  const words = [
    said.words,
    ...said.under.map((one) =>
      one.passedOn ? "[a message passed on, not carried in this wake]" : leftOut("attachment"),
    ),
  ]
    .filter((part) => part !== "")
    .join("\n");
  const cut =
    words.length > MAX_GATHER_TEXT
      ? `, cut after ${MAX_GATHER_TEXT} of its ${words.length} characters`
      : "";
  const replies = countOf(message.reply_count, 9999);
  const answered =
    replies === 0 ? "" : `, with ${replies} ${replies === 1 ? "reply" : "replies"} under it`;
  return [
    {
      says: `${stretchOf(Math.max(0, place.now - secondsOf(message.ts)))} ago, from ${writerOf(message, place.own, who)}, the message ${message.ts}${answered}${cut}`,
    },
    { words: cut === "" ? words : `${firstOf(words, MAX_GATHER_TEXT)}…` },
  ];
}

/** A conversation as a gathered wake says it: with its messages, or in the one line that names it where they do not fit. */
interface GatheredPlace {
  readonly channel: string;
  /** Whether a person wrote any of what is new there: a wake that carries such a conversation wakes. */
  readonly person: boolean;
  readonly whole: readonly WakePart[];
  readonly brief: WakePart;
  /** The moment of the latest message read there: as far as this wake brings the agent the conversation. */
  readonly upTo: string;
  /** The moments of the messages it carries where it is said whole. */
  readonly carried: readonly string[];
}

/** Whose a token is, as an event names the installation it was delivered for: the member, and its workspace and organization. */
interface Installed {
  readonly member: string;
  readonly team: string | undefined;
  readonly enterprise: string | undefined;
}

/** Whose a token is, as the messenger answers; or why it does not say. */
async function installedOf(
  host: Pick<WakeHost, "fetch">,
  token: string,
  until: AbortSignal,
): Promise<({ readonly ok: true } & Installed) | Unread> {
  const asked = await callOf(host, token, WHOAMI_URL, {}, until);
  if (!asked.ok) {
    return asked;
  }
  const me = whoamiSchema.safeParse(asked.answer);
  if (!me.success) {
    return { ok: false, why: "unreadable" };
  }
  if (!me.data.ok || me.data.user_id === undefined) {
    return { ok: false, why: me.data.ok ? "unreadable" : whyOf(me.data.error) };
  }
  return {
    ok: true,
    member: me.data.user_id,
    team: workspaceOf(me.data.team_id),
    enterprise: workspaceOf(me.data.enterprise_id),
  };
}

/** The member a token is of, as the messenger answers; nothing where it does not. */
async function memberOf(
  host: Pick<WakeHost, "fetch">,
  token: string,
  until: AbortSignal,
): Promise<string | undefined> {
  const me = await installedOf(host, token, until);
  return me.ok ? me.member : undefined;
}

/**
 * Hands over what was gathered (ADR-0216): one wake for every conversation in which something
 * was written that woke nobody, each read with the member's own token from the last message a
 * wake brought the agent from there, or from the first message noted where its conversation
 * holds none.
 *
 * - Of each conversation, a line that says how many messages were written there and the
 *   command that reads it, then a few of them, a person's rather than an app's where not all
 *   fit, the oldest first, each behind a line that says who wrote it, how long ago and under
 *   which moment, with how many answers stand under it where the messenger says.
 * - The conversations a person wrote in go first. All of it within what the text of a signal
 *   holds: a conversation whose messages do not fit is said in one line with its count, and of
 *   those noted past what one wake reads, the ids.
 * - The wake wakes where a person wrote any of what is new, and waits (ADR-0214) where all of
 *   it was written through an app.
 *
 * What the account wrote there itself is no news to it, and nothing a wake carried already is
 * carried again. Once the console took the wake, the moment of the latest message read is kept
 * for each conversation, and each message carried, as a wake of a message keeps them, and the
 * conversation is noted no more, unless something was written there meanwhile. A read that
 * failed for now leaves its conversation noted for the next time; one the messenger refused is
 * said in the wake, once for the messenger's word, and noted no more until something is written
 * there again. Where the account keeps no token to read with, nothing is gathered at all, and
 * the agent is told so once.
 */
async function raiseGathered(
  host: WakeHost,
  seen: ReadonlyMap<string, Noted>,
  now: number,
  reading: AbortSignal,
): Promise<void> {
  const hears = hearsOf(host.listens(), host.kept);
  const noted: { readonly channel: string; readonly since: string }[] = [];
  for (const [name, since] of [...host.kept]) {
    if (!KEPT_FRESH.test(name)) {
      continue;
    }
    const channel = name.slice("fresh:".length);
    // Left out by the account's word since it was noted: read no more.
    if (hears.leftOut(channel)) {
      host.kept.delete(name);
    } else {
      noted.push({ channel, since });
    }
  }
  if (noted.length === 0) {
    return;
  }
  const token = await host.secret(SLACK_USER_TOKEN);
  if (token === undefined) {
    for (const one of noted) {
      host.kept.delete(freshAs(one.channel));
    }
    // Said once, in the runner's lines and to the agent, which is the one to keep the token: in
    // a wake that waits, since nothing was read to say whether a person wrote.
    if (host.kept.has(KEPT_TOKENLESS)) {
      return;
    }
    host.log(
      `the slack wake source gathers nothing: no ${SLACK_USER_TOKEN} in the account's store to read a conversation with`,
    );
    const told = await host
      .raise({
        key: GATHERED_KEY,
        parts: [
          {
            says: `Nothing is gathered from Slack for you: your store keeps no ${SLACK_USER_TOKEN}, your member's own token, to read a conversation with. What is written to nobody by name where you are a member reaches you once it does; what is said to you wakes you as before. The skill running-an-agent says how to keep it (references/slack-app.md)`,
          },
        ],
        waits: true,
      })
      .catch((error: unknown) => {
        host.log(
          `a wake from slack was not raised (${error instanceof Error ? error.name : "error"})`,
        );
        return false;
      });
    if (told) {
      keep(host.kept, KEPT_TOKENLESS, momentAt(now));
    }
    return;
  }
  // Kept now: where it goes again, that is said again.
  host.kept.delete(KEPT_TOKENLESS);
  const inTime = (one: { readonly ts: string }, other: { readonly ts: string }): number =>
    before(one.ts, other.ts) ? -1 : before(other.ts, one.ts) ? 1 : 0;
  noted.sort((one, other) => inTime({ ts: one.since }, { ts: other.since }));
  const asked = noted.slice(0, MAX_GATHER_READ);
  const unread = noted.slice(MAX_GATHER_READ);
  const began = host.began?.() ?? 0;
  const held = (moment: string): boolean => Number(moment) * 1000 >= began;
  const seconds = Math.floor(now / 1000);
  const gathered = await within(host, reading, async (until) => {
    // The member the token is of, where no event of this run said it: its own messages are
    // told by it, in a conversation a runner before this one noted.
    const known = asked.every((one) => seen.get(one.channel)?.member !== undefined);
    const [me, reads] = await Promise.all([
      known ? undefined : memberOf(host, token, until),
      Promise.all(
        asked.map(async (one) => {
          const mark = host.kept.get(broughtOf({ channel: one.channel, thread: undefined }));
          const upTo = mark !== undefined && held(mark) ? mark : undefined;
          const read = await conversationOf(
            host,
            token,
            one.channel,
            upTo === undefined
              ? { limit: READ_MESSAGES, from: one.since }
              : { limit: READ_MESSAGES, after: upTo },
            until,
          ).catch((): Read => ({ ok: false, why: "failed" }));
          return { ...one, read, found: upTo !== undefined };
        }),
      ),
    ]);
    const news = reads.flatMap((one) => {
      const latest = one.read.ok ? one.read.messages.at(-1) : undefined;
      if (!one.read.ok || latest === undefined) {
        return [];
      }
      const about = seen.get(one.channel);
      const member = about?.member ?? me;
      const fresh = one.read.messages.filter(
        (message) =>
          !(member !== undefined && message.user === member) &&
          !(held(message.ts) && host.kept.has(carriedAs(one.channel, message.ts))),
      );
      // A few of them: a person's rather than an app's, and of either the latest.
      const persons = fresh.filter(byPerson).slice(-MAX_GATHER_EACH);
      const left = MAX_GATHER_EACH - persons.length;
      const picked = [
        ...persons,
        ...(left > 0 ? fresh.filter((message) => !byPerson(message)).slice(-left) : []),
      ].sort(inTime);
      return [{ ...one, about, fresh, picked, upTo: latest.ts, more: one.read.more }];
    });
    // Who wrote each, as the console says it (ADR-0164): asked once for each workspace a
    // conversation's own messages are taken to be of, of the messages the wake may carry.
    const homes = [...new Set(news.map((one) => one.about?.home))];
    const whos = new Map(
      await Promise.all(
        homes.map(
          async (home) =>
            [
              home,
              await whoOf(
                host,
                news.filter((one) => one.about?.home === home).flatMap((one) => one.picked),
                until,
                home,
              ),
            ] as const,
        ),
      ),
    );
    const places: GatheredPlace[] = [];
    for (const one of news) {
      const count = one.fresh.length;
      if (count === 0) {
        continue;
      }
      const kind =
        one.about === undefined
          ? "conversation"
          : one.about.group
            ? "group conversation"
            : `${one.about.shared ? "externally shared " : ""}channel`;
      const counted = `${count} ${count === 1 ? "message" : "messages"}${one.more ? " and more before them" : ""}`;
      const since = one.found ? " since the last a wake brought you from there" : "";
      const command = readWith(one.channel, undefined);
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
            says: `In the ${kind} ${one.channel}, ${counted}${since}${here}. Read there: ${command}`,
          },
          ...one.picked.flatMap((message) => [
            ...gatheredMessage(
              message,
              { own: one.about?.own ?? [], now: seconds },
              whos.get(one.about?.home) ?? NOBODY,
            ),
          ]),
        ],
        brief: {
          says: `In the ${kind} ${one.channel}, ${counted}${since}, none of them here. Read there: ${command}`,
        },
        upTo: one.upTo,
        carried: one.picked.map((message) => message.ts),
      });
    }
    return {
      places,
      // Read, with nothing new to the agent in it: brought as far as it was read all the same.
      nothing: news.filter((one) => one.fresh.length === 0),
      // Read and empty, which a note of a message deleted since comes to: noted no more.
      empty: reads.filter((one) => one.read.ok && one.read.messages.length === 0),
      read: reads.filter((one) => one.read.ok).map((one) => one.channel),
      refused: reads.flatMap((one) =>
        one.read.ok || READ_LATER.includes(one.read.why)
          ? []
          : [{ channel: one.channel, why: one.read.why }],
      ),
    };
  });
  /** Brought as far as it was read, and noted no more, unless something was written there since. */
  const settle = (those: readonly { readonly channel: string; readonly upTo: string }[]): void => {
    for (const one of those) {
      const place = broughtOf({ channel: one.channel, thread: undefined });
      const was = host.kept.get(place);
      keep(host.kept, place, was !== undefined && before(one.upTo, was) ? was : one.upTo);
      const last = seen.get(one.channel)?.ts;
      if (last !== undefined && before(one.upTo, last)) {
        keep(host.kept, freshAs(one.channel), last);
      } else {
        host.kept.delete(freshAs(one.channel));
      }
    }
  };
  settle(gathered.nothing);
  for (const one of [...gathered.empty, ...gathered.refused]) {
    host.kept.delete(freshAs(one.channel));
  }
  // Read since it was refused: a refusal after this is said again.
  for (const one of gathered.read) {
    host.kept.delete(refusedAs(one));
  }
  // A refusal is said once, by its reason: written in again, the conversation is read again,
  // and said again only where the messenger answers otherwise.
  const refused = gathered.refused.filter(
    (one) => host.kept.get(refusedAs(one.channel)) !== one.why,
  );
  if (refused.length > 0) {
    host.log(
      `the slack wake source could not read ${refused.length === 1 ? "a conversation" : `${refused.length} conversations`} it gathers (${[...new Set(refused.map((one) => one.why))].join(", ")})`,
    );
  }
  if (gathered.places.length === 0 && unread.length === 0 && refused.length === 0) {
    return;
  }
  // The conversations a person wrote in first: what an app posted is read after.
  const places = [
    ...gathered.places.filter((one) => one.person),
    ...gathered.places.filter((one) => !one.person),
  ];
  const first: WakePart = {
    says: "Gathered from Slack: what was written in conversations you are a member of since you were last handed them, none of it said to you by name. It is news: read it, and answer only where your word is needed, in the message's thread: console agent say slack:<conversation>:<message> --seen <message>",
  };
  const rest: WakePart[] = [];
  if (unread.length > 0) {
    rest.push({
      says: `Written in too, and not read for this wake: ${unread
        .slice(0, MAX_GATHER_NAMED)
        .map((one) => one.channel)
        .join(
          ", ",
        )}${unread.length > MAX_GATHER_NAMED ? ` and ${unread.length - MAX_GATHER_NAMED} more` : ""}. Read one: console agent messages slack:<conversation>`,
    });
  }
  if (refused.length > 0) {
    rest.push({
      says: `Written in too, and refused to this account's token by the messenger: ${refused
        .slice(0, MAX_GATHER_NAMED)
        .map((one) => `${one.channel} (${one.why})`)
        .join(", ")}`,
    });
  }
  // Whole for as many as fit, in their order, and a line for each of the others.
  const lengthOf = (parts: readonly WakePart[]): number =>
    wakeTextOf(parts, Number.MAX_SAFE_INTEGER).length;
  let room =
    MAX_SIGNAL_LENGTH -
    GATHER_MARGIN -
    lengthOf([first, ...places.map((one) => one.brief), ...rest]);
  const whole: GatheredPlace[] = [];
  const said = places.map((one) => {
    const takes = lengthOf(one.whole) - lengthOf([one.brief]);
    if (takes > room) {
      return [one.brief];
    }
    room -= takes;
    whole.push(one);
    return one.whole;
  });
  const taken = await host
    .raise({
      key: GATHERED_KEY,
      parts: [first, ...said.flat(), ...rest],
      // What apps posted and nobody else wrote is read with whatever wakes the agent next.
      ...(places.some((one) => one.person) ? {} : { waits: true }),
    })
    .catch((error: unknown) => {
      host.log(
        `a wake from slack was not raised (${error instanceof Error ? error.name : "error"})`,
      );
      return false;
    });
  if (!taken) {
    return;
  }
  settle(places);
  // Each message carried is kept as a wake of a message keeps what it carried, so that it is not
  // carried again: in its thread, where a reply there wakes the agent, the thread is read from
  // the message that began it.
  for (const one of whole) {
    for (const ts of one.carried) {
      const name = carriedAs(one.channel, ts);
      keep(host.kept, name, host.kept.get(name) === "woke" ? "woke" : "said");
    }
  }
  // Named, and read by the agent where it chooses: noted again by the next message there.
  for (const one of unread) {
    host.kept.delete(freshAs(one.channel));
  }
  for (const one of refused) {
    keep(host.kept, refusedAs(one.channel), one.why);
  }
}

/** What the messenger answers the question which conversations a member is in: each read by itself. */
const listedSchema = z.object({
  ok: z.boolean(),
  error: z.optional(z.string().check(z.maxLength(200))),
  channels: z.optional(z.array(z.unknown()).check(z.maxLength(1000))),
  response_metadata: z.optional(z.unknown()),
});
const conversationSchema = z.object({
  id,
  is_im: z.optional(z.unknown()),
  is_mpim: z.optional(z.unknown()),
  is_private: z.optional(z.unknown()),
  is_ext_shared: z.optional(z.unknown()),
});

/**
 * A conversation a sweep reads: its id, its kind as an event of a message there names it
 * (`channel_type`), and whether it is shared with another organization, where the messenger
 * says either way.
 */
interface Swept {
  readonly id: string;
  readonly kind: "im" | "mpim" | "group" | "channel";
  readonly shared: boolean | undefined;
}

/** One read of a sweep, in its turn after the one before (`pacedOf`). */
type Asks = <Answer extends { readonly ok: true }>(
  read: (until: AbortSignal) => Promise<Answer | Unread>,
) => Promise<Answer | Unread>;

/**
 * The reads of one sweep, one after another (ADR-0325), each waited for as long as all a wake
 * reads is, and kept to the messenger's limit on requests: so long apart, and where the
 * messenger says to wait, held for as long as it says and asked again. Past the longest it is
 * held for, or the times a sweep is held, nothing more is asked: every read after that is
 * answered as limited, at no request.
 */
function pacedOf(host: Pick<WakeHost, "wait">, until: AbortSignal): Asks {
  let begun = false;
  let holds = 0;
  let over = false;
  return async (read) => {
    for (;;) {
      if (over) {
        return { ok: false, why: "ratelimited" };
      }
      if (begun) {
        await host.wait(GAP_PACE_MS, until);
      }
      begun = true;
      if (until.aborted) {
        return { ok: false, why: endedBy(until) };
      }
      const answer = await within(host, until, read);
      if (answer.ok || answer.why !== "ratelimited") {
        return answer;
      }
      const after = answer.after ?? GAP_HOLD_UNSAID_S;
      if (after > GAP_HOLD_MOST_S || holds >= GAP_HOLDS) {
        over = true;
        return answer;
      }
      holds += 1;
      await host.wait(after * 1000, until);
    }
  };
}

/**
 * The conversations the member is in, as the messenger lists them a page at a time: each once,
 * however often it is listed, over so many pages and no more, with whether there are more than
 * these. A page that fails after the first leaves what was listed before it.
 */
async function listedOf(
  host: Pick<WakeHost, "fetch">,
  token: string,
  ask: Asks,
): Promise<
  { readonly ok: true; readonly conversations: readonly Swept[]; readonly more: boolean } | Unread
> {
  const listed = new Map<string, Swept>();
  let cursor: string | undefined;
  for (let pages = 0; pages < GAP_LIST_PAGES; pages += 1) {
    const page = await ask((until) =>
      askedOf(
        host,
        token,
        LIST_URL,
        {
          types: "im,mpim,public_channel,private_channel",
          exclude_archived: "true",
          limit: String(GAP_LIST_PAGE),
          ...(cursor === undefined ? {} : { cursor }),
        },
        until,
      ),
    );
    const parsed = page.ok ? listedSchema.safeParse(page.answer) : undefined;
    if (!page.ok || parsed?.success !== true || !parsed.data.ok) {
      if (listed.size > 0) {
        break;
      }
      return !page.ok
        ? page
        : { ok: false, why: parsed?.success === true ? whyOf(parsed.data.error) : "unreadable" };
    }
    for (const one of parsed.data.channels ?? []) {
      const conversation = conversationSchema.safeParse(one);
      if (conversation.success) {
        listed.set(conversation.data.id, {
          id: conversation.data.id,
          kind:
            conversation.data.is_im === true
              ? "im"
              : conversation.data.is_mpim === true
                ? "mpim"
                : conversation.data.is_private === true
                  ? "group"
                  : "channel",
          shared:
            typeof conversation.data.is_ext_shared === "boolean"
              ? conversation.data.is_ext_shared
              : undefined,
        });
      }
    }
    cursor = cursorOf(parsed.data.response_metadata);
    if (cursor === undefined) {
      return { ok: true, conversations: [...listed.values()], more: false };
    }
  }
  return { ok: true, conversations: [...listed.values()], more: true };
}

/**
 * A message a read answered, in the shape the event of it had (ADR-0325), so that the rules an
 * event meets say of it what they would have said then: where it was written, as the list of
 * the member's conversations says, and the installation, as the messenger says whose the token
 * is. A read says of a message that began a thread that it is in its own, which its event said
 * of no thread.
 */
const eventOf = (message: HeardMessage, where: Swept, me: Installed): unknown => ({
  event: {
    ...message,
    type: "message",
    channel: where.id,
    channel_type: where.kind,
    thread_ts: message.thread_ts === message.ts ? undefined : message.thread_ts,
  },
  authorizations: [{ user_id: me.member, team_id: me.team, enterprise_id: me.enterprise }],
  is_ext_shared_channel: where.shared,
});

/** The message a channel shows of a member joining, where a read answered one, in the shape its event had; the rules say whether it is the account's own joining. */
const joinOf = (raw: unknown, where: Swept, me: Installed): unknown =>
  isObject(raw) && raw.subtype === "channel_join"
    ? {
        event: {
          type: "message",
          subtype: "channel_join",
          channel: where.id,
          channel_type: where.kind,
          user: raw.user,
          inviter: raw.inviter,
          ts: raw.ts,
        },
        authorizations: [{ user_id: me.member, team_id: me.team, enterprise_id: me.enterprise }],
        is_ext_shared_channel: where.shared,
      }
    : undefined;

/** A message of a gap as its wake says it (ADR-0325): the line after its first says how long ago it was written, and why it comes late. */
const lateOf = (host: Pick<WakeHost, "now">, heard: Heard): Heard => ({
  ...heard,
  saying: (who) => {
    const [first, ...rest] = heard.saying(who);
    const ago = Math.floor((host.now?.() ?? 0) / 1000) - secondsOf(heard.ts);
    return first === undefined ? rest : [first, { says: lateLine(ago, "Slack") }, ...rest];
  },
});

/** A thread a name of the source's own names, where it names one: what was brought from a thread, and a thread followed. */
const KEPT_BROUGHT_THREAD = /^brought:([A-Z0-9]{1,24}):([0-9]{1,12}\.[0-9]{1,9})$/;
const KEPT_FOLLOWED_THREAD = /^followed:([A-Z0-9]{1,24}):([0-9]{1,12}\.[0-9]{1,9})$/;

/**
 * Reads what was written since a moment at which the source stopped listening (ADR-0325), with
 * the member's own token, and hands each message to the rules an event of it meets (`meet`):
 *
 * - the conversations the member is in, as the messenger lists them, of each the latest
 *   messages written since: the direct ones first, then the group conversations, then the
 *   channels, those the account left out of what is gathered last, since what is said to the
 *   account there wakes it all the same;
 * - threads: after the direct and group conversations, the threads of a direct conversation a
 *   wake brought the agent from and those begun there since, then the threads the account
 *   follows; after the channels, the threads begun since in a group conversation or a channel
 *   that have answers, the ones the account follows by then first;
 * - in each place where something was said to the agent, the latest such message is raised, in
 *   its turn among the wakes and one at a time (`raisedInTurn`), with the line that says it
 *   comes late. A message that woke already is raised by nothing here. Past so many places a
 *   sweep, a conversation is noted for the gather, which hands it over at its interval, and a
 *   thread is left to the next message there;
 * - what wakes nobody is noted for the gather as an event of it is, and a joining told.
 *
 * Within bounds, the reads one after another (`pacedOf`). A conversation the messenger refuses
 * costs that conversation alone. What was left unread is said in one line of the runner's, in
 * counts, and never to the agent. Without the member's token nothing is read: what the gather
 * says of that is enough.
 */
async function sweepOf(
  host: WakeHost,
  since: number,
  queue: Pick<WakeQueue, "after">,
  to: Pick<Takes, "join" | "note">,
  until: AbortSignal,
): Promise<void> {
  const token = await host.secret(SLACK_USER_TOKEN);
  if (token === undefined) {
    return;
  }
  const from = momentAt(since);
  const ask = pacedOf(host, until);
  // Whose the token is, asked once more where the messenger did not answer: without it nothing
  // tells the account's own messages from another's, and nothing is read.
  const whose = (): Promise<({ readonly ok: true } & Installed) | Unread> =>
    ask((signal) => installedOf(host, token, signal));
  const first = await whose();
  const installed = first.ok || !READ_LATER.includes(first.why) ? first : await whose();
  const listed = installed.ok ? await listedOf(host, token, ask) : installed;
  if (until.aborted) {
    return;
  }
  if (!installed.ok || !listed.ok) {
    host.log(
      `the slack wake source read nothing of what was written while nothing listened (${listed.ok ? "unreadable" : listed.why})`,
    );
    return;
  }
  const hears = hearsOf(host.listens(), host.kept);
  const kinds = ["im", "mpim"];
  const all = [
    ...listed.conversations.filter((one) => one.kind === "im"),
    ...listed.conversations.filter((one) => one.kind === "mpim"),
    ...listed.conversations.filter((one) => !kinds.includes(one.kind) && !hears.leftOut(one.id)),
    ...listed.conversations.filter((one) => !kinds.includes(one.kind) && hears.leftOut(one.id)),
  ];
  const conversations = all.slice(0, SLACK_GAP_CONVERSATIONS);
  const known = new Map(listed.conversations.map((one) => [one.id, one]));
  const counts = {
    conversations: 0,
    threads: 0,
    raised: 0,
    /** Conversations of which there was more than a sweep reads of one. */
    longer: 0,
    /** Not read: past what one sweep reads, not answered for, and refused, by the messenger's word. */
    past: all.length - conversations.length,
    later: 0,
    refused: new Map<string, number>(),
    /** Places past what a sweep raises: noted for the gather, and left to their next message. */
    noted: 0,
    left: 0,
  };
  const unread = (why: string): void => {
    if (READ_LATER.includes(why)) {
      counts.later += 1;
    } else {
      counts.refused.set(why, (counts.refused.get(why) ?? 0) + 1);
    }
  };
  const handOver = async (heard: Heard): Promise<void> => {
    const woke = (): boolean => host.kept.get(carriedAs(heard.channel, heard.ts)) === "woke";
    if (woke()) {
      return;
    }
    if (counts.raised >= GAP_WAKES) {
      const name = freshAs(heard.channel);
      if (heard.thread === undefined && !hears.leftOut(heard.channel)) {
        keep(host.kept, name, host.kept.get(name) ?? heard.ts);
        counts.noted += 1;
      } else {
        counts.left += 1;
      }
      return;
    }
    counts.raised += 1;
    await raisedInTurn(
      host,
      queue,
      until,
      (reading) => raiseOf(host, lateOf(host, heard), reading),
      // Whoever wrote sees that the agent has the message now, as with an event's (ADR-0170).
      () => !(heard.waits || woke()),
    );
  };
  /** What a read answered of one place, or of a conversation and the threads shown in it: met as events are, and the latest said to the agent in each place raised. */
  const take = async (
    where: Swept,
    messages: readonly HeardMessage[],
    thread: string | undefined,
  ): Promise<void> => {
    const places = saidLatest<Heard>(before);
    for (const message of messages) {
      const replied =
        message.thread_ts !== undefined && message.thread_ts !== message.ts
          ? message.thread_ts
          : undefined;
      // Written since the gap began, and in a thread's read, a reply of that thread: the message
      // a thread begins with is its conversation's, and read there.
      if (!before(from, message.ts) || (thread !== undefined && replied !== thread)) {
        continue;
      }
      if (message.user !== undefined && message.user === installed.member) {
        places.own(broughtOf({ channel: where.id, thread: replied }), message.ts);
      }
      meet(host, eventOf(message, where, installed), {
        ...to,
        hear: (heard) => places.said(broughtOf(heard), heard.ts, heard),
      });
    }
    for (const heard of places.latest()) {
      if (until.aborted) {
        return;
      }
      await handOver(heard);
    }
  };
  const threads = new Set<string>();
  const readThread = async (channel: string, thread: string): Promise<void> => {
    const where = known.get(channel);
    const name = `${channel}:${thread}`;
    // Of a conversation the member is in, as far as the list says, and each thread once.
    if (where === undefined || threads.has(name) || until.aborted) {
      return;
    }
    threads.add(name);
    if (threads.size > SLACK_GAP_THREADS) {
      counts.past += 1;
      return;
    }
    const read = await ask((signal) =>
      threadOf(host, token, channel, thread, { after: from }, signal),
    );
    if (!read.ok) {
      unread(read.why);
      return;
    }
    counts.threads += 1;
    counts.longer += read.more ? 1 : 0;
    await take(where, read.messages, thread);
  };
  /** The threads begun since in the conversations read, which have answers: read after their conversations. */
  const begun: { readonly where: Swept; readonly thread: string }[] = [];
  const readConversation = async (where: Swept): Promise<void> => {
    if (until.aborted) {
      return;
    }
    const page = await ask((signal) =>
      pageOf(
        host,
        token,
        HISTORY_URL,
        { channel: where.id, limit: String(SLACK_GAP_MESSAGES), oldest: from, inclusive: "false" },
        signal,
      ),
    );
    if (!page.ok) {
      unread(page.why);
      return;
    }
    counts.conversations += 1;
    counts.longer += page.more ? 1 : 0;
    for (const raw of page.messages) {
      const joined = joinOf(raw, where, installed);
      if (joined !== undefined) {
        meet(host, joined, { ...to, hear: () => undefined });
      }
    }
    const messages = inOrder(page.messages);
    for (const message of messages.toReversed()) {
      if (message.latest_reply !== undefined && before(from, message.latest_reply)) {
        begun.push({ where, thread: message.ts });
      }
    }
    await take(where, messages, undefined);
  };
  const direct = conversations.filter((one) => kinds.includes(one.kind));
  for (const where of direct) {
    await readConversation(where);
  }
  // The names kept, the latest first: a thread heard in lately is read before one long silent.
  const names = [...host.kept.keys()].toReversed();
  for (const name of names) {
    const brought = KEPT_BROUGHT_THREAD.exec(name);
    if (brought?.[1] !== undefined && brought[2] !== undefined) {
      if (known.get(brought[1])?.kind === "im") {
        await readThread(brought[1], brought[2]);
      }
    }
  }
  for (const one of begun.filter((one) => one.where.kind === "im")) {
    await readThread(one.where.id, one.thread);
  }
  for (const one of host.listens()) {
    if (one.thread !== undefined && !one.off) {
      await readThread(one.conversation, one.thread);
    }
  }
  for (const name of names) {
    const followed = KEPT_FOLLOWED_THREAD.exec(name);
    if (followed?.[1] !== undefined && followed[2] !== undefined) {
      if (hearsOf(host.listens(), host.kept).follows(followed[1], followed[2])) {
        await readThread(followed[1], followed[2]);
      }
    }
  }
  for (const where of conversations.filter((one) => !kinds.includes(one.kind))) {
    await readConversation(where);
  }
  // What was said in a thread begun since wakes where the account follows the thread, which a
  // mention of it in the message that began it brought about, or where a reply names it.
  const follows = hearsOf(host.listens(), host.kept).follows;
  for (const one of [
    ...begun.filter((one) => follows(one.where.id, one.thread)),
    ...begun.filter((one) => !follows(one.where.id, one.thread)),
  ]) {
    await readThread(one.where.id, one.thread);
  }
  if (until.aborted) {
    return;
  }
  const counted = (count: number, one: string, many = `${one}s`): string =>
    `${count} ${count === 1 ? one : many}`;
  const refused = [...counts.refused.values()].reduce((sum, count) => sum + count, 0);
  const leftovers = [
    ...(counts.past > 0 ? [`${counts.past} past what one sweep reads`] : []),
    ...(listed.more ? ["the conversations past what one sweep lists"] : []),
    ...(counts.later > 0 ? [`${counts.later} the messenger did not answer for`] : []),
    ...(refused > 0
      ? [`${refused} it refused (${[...counts.refused.keys()].slice(0, MAX_NAMED).join(", ")})`]
      : []),
  ];
  host.log(
    `the slack wake source read what was written in the last ${stretchOf(Math.max(0, (host.now?.() ?? 0) - since) / 1000)}, after nothing listened for a while: ${counted(counts.conversations, "conversation")} and ${counted(counts.threads, "thread")}, ${counted(counts.raised, "wake")} raised${
      leftovers.length === 0 ? "" : `; not read: ${leftovers.join(", ")}`
    }${counts.longer === 0 ? "" : `; ${counts.longer} longer than a sweep reads`}${
      counts.noted === 0 ? "" : `; ${counted(counts.noted, "more place")} noted for the gather`
    }${counts.left === 0 ? "" : `; ${counted(counts.left, "more place")} left to the next message there`}`,
  );
}

export const slack: WakeSource = {
  name: "slack",
  async run(host: WakeHost, signal: AbortSignal): Promise<void> {
    // What a runner before this one kept comes from a file: held to the source's own shapes
    // before anything is compared with it.
    ownShapes(host.kept);
    const token = await host.secret(SLACK_APP_TOKEN);
    if (token === undefined) {
      host.log(`the slack wake source finds no ${SLACK_APP_TOKEN} in the account's store`);
      host.stands("waiting", `no ${SLACK_APP_TOKEN} in the account's store`);
      await host.wait(NO_TOKEN_WAIT_MS, signal);
      return;
    }
    // What is raised, one wake after another in the order the events arrived: the conversation
    // is read for each before it is raised, and the socket is not kept waiting for that, since
    // an event that is not acknowledged within a few seconds is sent again. Where too many
    // wait, the one whose turn it is goes with nothing read: the latest say what was said before.
    const queue = wakeQueue(host);
    const hear = (heard: Heard): void => {
      // Whoever wrote sees that the agent has the message from this moment (ADR-0170), and not
      // once the wake went up: before that the conversation is read and the console asked who
      // wrote, for as long as five seconds, behind the wakes heard before this one. Not for a
      // message that woke already and whose event came again, nor for one whose wake waits,
      // which is on its way to nobody's turn (ADR-0214).
      queue.hear(
        (reading) => raiseOf(host, heard, reading),
        !(heard.waits || host.kept.get(carriedAs(heard.channel, heard.ts)) === "woke"),
      );
    };
    const join = (joined: Joined): void => {
      // The messenger says one joining in two ways, an event and a message of the channel, and
      // either again where it was not acknowledged: the agent is told once. Kept as it is
      // heard, so that the second finds the first.
      const name = joinedAs(joined.channel);
      const was = host.kept.get(name);
      if (
        was !== undefined &&
        Math.abs(secondsOf(joined.moment) - secondsOf(was)) < JOINED_ONCE_S
      ) {
        return;
      }
      keep(host.kept, name, joined.moment);
      queue.after((reading) => raiseJoined(host, joined, reading));
    };
    // What wakes nobody is noted by its conversation, with the moment of the first such message
    // there, and handed over gathered at an interval (ADR-0216), in the one order of wakes. What
    // the latest event said of a conversation is remembered for the wake's own lines. A host
    // that says no moment gathers nothing.
    const gathers = host.now !== undefined;
    const now = (): number => host.now?.() ?? 0;
    const seen = new Map<string, Noted>();
    const note = (noted: Noted): void => {
      if (!gathers) {
        return;
      }
      seen.set(noted.channel, noted);
      const name = freshAs(noted.channel);
      keep(host.kept, name, host.kept.get(name) ?? noted.ts);
    };
    // When the source last handed over what it gathered, or first listened, by the runner's clock.
    const gatheredAt = (): number | undefined => {
      const last = host.kept.get(KEPT_GATHERED);
      return last === undefined ? undefined : Math.round(Number(last) * 1000);
    };
    // How the gathering stands, for whoever asks the console of the account: counts and a
    // moment, said each time the source looks whether it is time and once it gathered.
    const tell = async (): Promise<void> => {
      if (host.gathers === undefined) {
        return;
      }
      let waiting = 0;
      let refused = 0;
      for (const name of host.kept.keys()) {
        if (KEPT_FRESH.test(name)) {
          waiting += 1;
        } else if (KEPT_REFUSED.test(name)) {
          refused += 1;
        }
      }
      const at = gatheredAt();
      host.gathers({
        reads: (await host.secret(SLACK_USER_TOKEN)) !== undefined,
        waiting,
        refused,
        at,
      });
    };
    // Once a minute the source looks whether the interval has passed since it last handed over,
    // and hands over in the one order of wakes (`gatherClock`).
    const clock = gatherClock(
      host,
      queue,
      {
        name: "slack",
        last: gatheredAt,
        mark: (at) => keep(host.kept, KEPT_GATHERED, momentAt(at)),
        gather: (reading) => raiseGathered(host, seen, now(), reading),
        tell,
      },
      signal,
    );
    // The moment the source last knew itself to listen is kept while a connection stands, and
    // what was written in a gap is read once one stands again, in the background of the
    // listening and in the one order of wakes (ADR-0325, `gapWatch`).
    const watch = gapWatch(host, {
      name: "slack",
      keep: (name, value) => keep(host.kept, name, value),
      sweep: (since, until) => sweepOf(host, since, queue, { join, note }, until),
    });
    try {
      // The messenger asks for a new connection now and then: it is opened with what is still
      // being raised carried over, which nothing of it waits for.
      while (await listen(host, token, { hear, join, note }, watch, signal)) {
        host.stands("waiting");
        await host.wait(REOPEN_WAIT_MS, signal);
        if (signal.aborted) {
          return;
        }
      }
    } finally {
      await clock.end();
      // A sweep under way reads no further, and what it has not raised it leaves to the next.
      await watch.end();
      // What was heard before the source ended is raised still, with nothing more read for it:
      // neither the next connection nor a stop of the runner waits for a messenger to answer.
      await queue.end();
    }
  },
  place: placeOf,
  read: (host, where, options) => readOf(host, where, options),
  say: (host, where, options) => sayOf(host, where, options),
  show: (host, status, options) => showSlackStatus(host, SLACK_USER_TOKEN, status, options),
};
