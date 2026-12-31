import * as z from "zod/mini";
import { lineToRun } from "../cli/to-run.js";
import { MAX_SIGNAL_LENGTH } from "../limits.js";
import { isWriterId } from "../schemas.js";
import { firstOf, withoutForbiddenCodePoints } from "../text.js";
import type { WakeSourceReason } from "../vocabulary.js";
import { wakeTextOf } from "./message.js";
import {
  clockAheadOf,
  clocksApart,
  GAP_AGAIN_MS,
  GAP_CLOCKS_MOST_MS,
  GAP_OWED,
  GAP_SAID,
  GAP_WAKES,
  type GapPass,
  type GapTold,
  type GapWatch,
  gapKept,
  gapKeptFits,
  gapMark,
  gapPaced,
  gapSince,
  gapSpan,
  gapWatch,
  gapWoke,
  lateLine,
  raisedInTurn,
  saidLatest,
  saidTooOf,
  saidTooUnfit,
  sharedOut,
} from "./messenger-gap.js";
import {
  fewOf,
  firstNotedAfter,
  type GatheredPlace as Gathered,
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
import { keep as keepLatest, type ToldSpan, toldBy } from "./messenger-kept.js";
import {
  askedOnce,
  consoleStands,
  lineBy,
  type OutsideGap,
  type OutsideQuiet,
  type OutsiderRead,
  type OutsiderShape,
  type Outsiders,
  type OutsiderTaken,
  type OutsideWakes,
  outsiderBounds,
  outsidersKept,
  outsidersKeptFits,
  outsidersOf,
  patientOf,
  quietSaid,
  type WriterStands,
  wakesAmong,
  writerBy,
} from "./messenger-outsiders.js";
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
  asItIs,
  asksFor,
  carriedOf,
  cutSaid,
  earlierWithin,
  everyWords,
  furtherBackOf,
  furtherThan,
  leadOf,
  MAX_BEFORE,
  MAX_BEFORE_ANEW,
  MAX_BEFORE_MOST,
  MAX_BEFORE_TEXT,
  partsOf,
  roomBefore,
  type Said,
  stretchOf,
  type Under,
} from "./messenger-words.js";
import {
  NO_MEMBER,
  saidOr,
  UNSAID,
  type Writer,
  type WriterKind,
  type Writers,
  writersOf,
} from "./messenger-writers.js";
import {
  KEPT_STATUS,
  keptStatusFits,
  SLACK_PASSING,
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
/** The longest a message at Slack is, in characters: what is printed of one where whole messages are asked for. */
const SLACK_MESSAGE_MOST = 40_000;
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
/** The key of a gathered wake: it names no place, since it is of several. */
const GATHERED_KEY = "slack:gathered";
/** Where the conversations a member is in are listed. */
const LIST_URL = "https://slack.com/api/users.conversations";
/**
 * What one sweep of a gap reads at the most (ADR-0325), over all its passes: so many
 * conversations, listed so many a page over so many pages, of each the latest so many messages
 * written in the gap, and so many threads. Of the conversations, so many direct ones and so
 * many group conversations, the channels the rest, and what one kind leaves goes to the others:
 * no kind of place is left unread for the number of another.
 */
export const SLACK_GAP_CONVERSATIONS = 200;
export const SLACK_GAP_DIRECT = 120;
export const SLACK_GAP_GROUPS = 40;
const GAP_LIST_PAGE = 200;
const GAP_LIST_PAGES = 5;
export const SLACK_GAP_MESSAGES = 200;
export const SLACK_GAP_THREADS = 40;
/**
 * How a pass of a sweep keeps to the messenger's limit on requests: one request after another,
 * so long apart, a page of a thread among them, which leaves the reads of a wake their share of
 * what a minute allows. Where the messenger says to wait (`Retry-After`), a read is held for
 * as long as it says and asked again: up to so long at a time, so many times a read, and so
 * long a pass in all. Past any of them the pass asks no more, and neither does it once so many
 * reads in a row went unanswered: what it did not read is the next pass's.
 */
export const SLACK_GAP_PACE_MS = 1500;
export const SLACK_GAP_HOLDS = 3;
export const SLACK_GAP_HELD_S = 300;
export const SLACK_GAP_UNANSWERED = 3;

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
  /** Why the source ended, by the name the account's page has words for, where it is the token. */
  readonly reason: WakeSourceReason | undefined;
  constructor(code: string) {
    super(code);
    this.name = `slack.${/^[a-z_]{1,60}$/.test(code) ? code : "refused"}`;
    // One of another kind is refused too, as the member's token put in for the app's is.
    this.reason =
      TOKEN_REFUSED.includes(code) || code === "not_allowed_token_type"
        ? "token_refused"
        : undefined;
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
      "text",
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
      "text",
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
 * with its member's token, and an app that posts in a member's name; of a supervisor's, that
 * it is their word all the same (ADR-0160): said alone, a product asked them to say it again
 * themselves (ADR-0373). An app that posted in nobody's name is said as an app. The agent's own is the workspace the event was delivered
 * for, and the organization that workspace is one of several of, either of which an
 * installation may leave out. Where the message names no workspace for its writer, or nothing
 * is known of the agent's own, nothing is said of it: a line that names no workspace is no
 * proof of a colleague. With it, what the writer is: of another organization where that is
 * said and the console knows nobody for them, and otherwise what `who` says.
 */
function writerOf(
  message: Written,
  own: readonly (string | undefined)[],
  who: Who = NOBODY,
): Writer {
  const theirs = teamOf(message);
  const elsewhere =
    theirs === undefined || own.includes(theirs) || own.every((one) => one === undefined)
      ? undefined
      : theirs;
  const of = elsewhere === undefined ? "" : ` of another workspace (${elsewhere})`;
  if (message.user === undefined) {
    const app = workspaceOf(message.bot_id);
    return {
      is: elsewhere === undefined ? "app" : "foreign",
      says: `an app${app === undefined ? "" : ` (${app})`}${of}`,
    };
  }
  const { is, says } = who(message);
  const app = is === "supervisor" ? " through an app, their word all the same" : " through an app";
  return {
    is: elsewhere !== undefined && (is === "nobody" || is === "unsaid") ? "foreign" : is,
    says: `the member ${message.user}${of}${message.bot_id === undefined ? "" : app}${says}`,
  };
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
type Who = (message: Written) => Writer;
const NOBODY: Who = () => UNSAID;

/** The workspace a message says its writer is of, where it says one. */
const teamOf = (message: Written): string | undefined =>
  workspaceOf(message.user_team) ?? workspaceOf(message.team);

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
  const workspace = teamOf(message) ?? home;
  return message.user === undefined || workspace === undefined
    ? undefined
    : { workspace, account: message.user };
}

/** What a line says besides of an account of the agent's own workspace the console knows nobody for, by what the messenger answers of it (ADR-0373). */
const SLACK_SAYS: Readonly<Partial<Record<WriterKind, string>>> = {
  colleague: "a colleague: a full member of your Slack workspace",
  guest: "a guest of your Slack workspace",
  app: "an app of your Slack workspace",
};

/**
 * What is said of a writer nobody is known for, with what the messenger answers they are. A
 * full member is a colleague where the agent's own console is told of that workspace, and not
 * where another alone is (ADR-0394): that workspace is of whoever keeps that console.
 */
function withSlack(said: Writer, is: WriterKind | undefined): Writer {
  const more = said.is !== "nobody" || is === undefined ? undefined : SLACK_SAYS[is];
  return is === undefined ||
    more === undefined ||
    (is === "colleague" && said.says !== NO_MEMBER.says)
    ? said
    : { is, says: said.says.replace("(", `(${more}, `) };
}

/** Of how many writers the console knows nobody for the messenger is asked who they are, for one wake or one reading: the latest to write. */
const MAX_WHO_ASKS = 5;

/** Where messages were written, as far as who wrote them goes by it: the agent's own workspace and organization, and the workspace of a writer whose message names none (`accountOf`). */
interface Beside {
  readonly own: readonly (string | undefined)[];
  readonly home?: string | undefined;
}

/**
 * What a line says of each writer after the account, of so many messages at once: what the
 * console says of them (`writers`), and of an account of the agent's own workspace it knows
 * nobody for, what the messenger answers besides (ADR-0373): a full member, who is a colleague
 * and was taken for a stranger, a guest, or an app, whose words may be anybody's. `known` is
 * what it answered before, and `ask` asks it, of the latest few alone (`messages`, the oldest
 * first). Where it was not asked or did not say (`unsaid`), the line is as the console has it.
 */
async function whoSaid(
  writers: Writers,
  messages: readonly Written[],
  { own, home }: Beside,
  until: AbortSignal,
  known: (writer: string) => WriterKind | undefined,
  ask: (writer: string) => Promise<WriterKind>,
): Promise<Who> {
  /** The account that wrote, where it is one of the agent's own workspace that the console knows nobody for. */
  const nobody = (message: Written): string | undefined => {
    const account = accountOf(message, home);
    return account !== undefined &&
      own.includes(account.workspace) &&
      writers(account).is === "nobody"
      ? account.account
      : undefined;
  };
  const is = new Map<string, WriterKind | undefined>();
  for (const writer of messages.toReversed().map(nobody)) {
    if (writer !== undefined) {
      is.set(writer, known(writer));
    }
  }
  const unknown = [...is].flatMap(([writer, one]) => (one === undefined ? [writer] : []));
  await Promise.all(
    (until.aborted ? [] : unknown.slice(0, MAX_WHO_ASKS)).map(async (writer) => {
      is.set(writer, await ask(writer));
    }),
  );
  return (message) => {
    const writer = nobody(message);
    return withSlack(
      writers(accountOf(message, home)),
      writer === undefined ? undefined : is.get(writer),
    );
  };
}

/**
 * Asks the console who wrote (ADR-0164), of so many messages at once, and answers what a line
 * says of each writer after the account, as every messenger's source says it (`writersOf`):
 * the member it is and whether they supervise the agent, that it is no member the console
 * knows, or nothing. The account asked of is the one a message names as its writer
 * (`accountOf`). Of whom the console knows nobody for, the messenger says the rest (`whoSaid`):
 * what it answered of a writer is gone by for a day, so that a wake after a wake asks nothing.
 * `asks` is the console as it is asked, where it answered of the same writer a moment ago
 * (`askedOnce`).
 */
async function whoOf(
  host: Pick<WakeHost, "writers" | "secret" | "fetch" | "kept" | "now" | "log">,
  messages: readonly Written[],
  beside: Beside,
  until: AbortSignal,
  asks: Pick<WakeHost, "writers"> = host,
): Promise<Who> {
  return whoSaid(
    await writersOf(
      asks,
      messages.map((message) => accountOf(message, beside.home)),
      until,
    ),
    messages,
    beside,
    until,
    (writer) => outsidersOf(host, OUTSIDE).is(writer),
    (writer) => isOf(host, writer, until),
  );
}

/** Who wrote, as a wake says it, and whether people outside read the conversation it was said in. */
interface Leading {
  readonly who: Who;
  readonly outside: boolean;
}

/** What a wake's first line says after the messenger's name of a channel that people outside read. */
const READ_OUTSIDE = ", read by people outside your organization";

/** Whether people outside read the conversation a message was said in, as far as the source knows by itself: one of them wrote to the account there (ADR-0373), and is known to nobody still. */
const readOutside = (host: WakeHost, heard: Heard, until: AbortSignal): Promise<boolean> =>
  outsidersOf(host, OUTSIDE).outsideReads(heard.channel, async (writers) => {
    const who = await whoOf(
      host,
      writers.map((user) => ({ user })),
      heard,
      until,
      askedOnce(host),
    );
    return (user) => who({ user }).is;
  });

/** What an event of the messenger means to the agent: the wake's key, its parts with nothing read of the conversation, and where it was said. */
interface Heard {
  readonly key: string;
  /**
   * The line of the source's own, with what the console says of who wrote, then the message and
   * what hangs under it. `outside` says that people outside read the conversation, as far as the
   * source knows by itself (`readOutside`): the line says it where the messenger does not.
   */
  readonly saying: (who: Who, outside?: boolean) => readonly WakePart[];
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
  /** The message's own words, with a mark for what hangs under it, of which a hand-over of what outsiders wrote carries the beginning (ADR-0354): nothing where a read holds the message without them (`bareOf`). */
  readonly words: string | undefined;
}

/** What a read holds of a message past the latest few of a place (`saidLatest`): who wrote, where and when, without the words. */
const bareOf = (heard: Heard): Heard => ({ ...heard, words: undefined, saying: () => [] });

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
 * A message a read found (`read`), a read after a gap or a gather's, is a reply in a thread the
 * account follows only where it was written after the following began (`Hears.follows`): one
 * written before it was said to nobody. An event heard on the connection is judged by whether
 * the thread is followed, and by nothing else.
 * A message that is an edit, a join or anything else than someone's words wakes nobody. The
 * wake's first line names the account that wrote by its id, and its workspace where the event
 * says it is another than the agent's own; and it says that a conversation is shared with
 * another organization where the messenger says so: an agent goes by the account and never by
 * a name (ADR-0160), and the same name at another organization is another account.
 */
function heardOf(payload: unknown, hears: Hears, read = false): Heard | undefined {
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
  const followed =
    anothers &&
    replied !== undefined &&
    hears.follows(event.channel, replied, read ? event.ts : undefined);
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
    ? ` (let it go: ${lineToRun(`console agent listen slack:${event.channel}:${thread} --off`)})`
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
  const saying = (who: Who, outside = false): readonly WakePart[] => {
    const by = writerOf(event, own, who);
    const from = `from ${by.says}${naming}`;
    const read = outside && shared === "" && !direct ? READ_OUTSIDE : "";
    // A message of a channel that is in no thread is said to be in none (ADR-0166), with the
    // thread a reply to it goes in, which is its own: named as a thread alone, it read as a
    // reply in one.
    const first =
      where === undefined
        ? `${mentioned ? "A mention" : called !== undefined ? `A call of everyone (@${called})` : calledGroup ? "A call of a group of members that may include you" : mayName ? "A message that may name you" : following ? "A reply in a thread you follow" : "A message"} in the ${shared}channel ${event.channel} at Slack${read}, ${from}, ${event.thread_ts === undefined ? `outside any thread: a reply begins the thread ${thread}` : `in the thread ${thread}${letGo}`}`
        : event.thread_ts === undefined
          ? `${where}${read}, ${from}, in the ${shared}conversation ${event.channel}`
          : `${where}${read}, ${from}, in the thread ${thread} of the ${shared}conversation ${event.channel}${letGo}`;
    // A cut is said in the source's own line, with the message to read whole by its moment: said
    // after the words, it would read as theirs.
    const carried = (most: number): WakePart[] => {
      const said = carriedOf(whole, most);
      const cut =
        said.length > most
          ? ` (cut in this wake after ${most} of its ${said.length} characters: read the message ${event.ts} whole with the messenger's own tool)`
          : "";
      return [lineBy(OUTSIDE, by, `${first}${cut}`), ...partsOf(said)];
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
    words: wordsAmong(whole),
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
  | {
      readonly ok: true;
      readonly messages: readonly HeardMessage[];
      readonly more: boolean;
      /** Who joined the conversation and left it meanwhile, as its page shows (`movesOf`): nothing of a thread's, which shows none. */
      readonly moves?: readonly Move[];
    }
  | Unread;

/**
 * Why a read came to nothing, in a short name, and where the messenger limits requests (`429`),
 * for how many seconds it says to wait (`Retry-After`), where it says. `unasked` where nothing
 * was asked at all, a pass having asked no more (`pacedOf`).
 */
interface Unread {
  readonly ok: false;
  readonly why: string;
  readonly after?: number | undefined;
  readonly unasked?: true | undefined;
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

/** For how many seconds a messenger that limits requests (`429`) says to wait: its `Retry-After`, read as digits and as nothing else. */
function heldFor(answered: Awaited<ReturnType<WakeHost["fetch"]>>): number | undefined {
  const after = answered.headers?.get("retry-after") ?? "";
  return /^[0-9]{1,6}$/.test(after) ? Number(after) : undefined;
}

/**
 * Asks the messenger something it answers by reading, with the member's own token in the
 * `authorization` header and what is asked in the address, where no token ever is. Waited for
 * until the signal ends and no longer: a wake is not held back for a messenger that does not
 * answer. Where the messenger limits requests (`429`), that is the answer, with for how long it
 * says to wait (`heldFor`).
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
            return { ok: false, why: "ratelimited", after: heldFor(answered) };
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

/** A member's joining of a conversation, or its leaving, as a channel shows one among its messages. */
interface Move {
  readonly user: string;
  readonly ts: string;
  readonly joined: boolean;
}

/** The kinds of message a channel shows a joining by, and a leaving, a private one among them under names of its own. */
const JOINS: readonly unknown[] = ["channel_join", "group_join"];
const LEAVES: readonly unknown[] = ["channel_leave", "group_leave"];

/** The joinings and leavings among the messages of a page, in whatever order it has them. */
function movesOf(messages: readonly unknown[]): Move[] {
  return messages.flatMap((raw) => {
    if (!isObject(raw)) {
      return [];
    }
    const joined = JOINS.includes(raw.subtype);
    const { user, ts } = raw;
    return (joined || LEAVES.includes(raw.subtype)) &&
      typeof user === "string" &&
      typeof ts === "string" &&
      KEPT_MOMENT.test(ts)
      ? [{ user, ts, joined }]
      : [];
  });
}

/**
 * Whether a member was in a conversation as a message there was written, so that an event of
 * it would have come: where the first move of its own after that moment is a joining, it was
 * not, and so the latest joining counts for what stands before it, back to a leaving before
 * that. By the moves a page showed, and by the joining the agent was told of (`joinedAs`),
 * which may be later than the page goes. Where nothing says of a move, it was there.
 */
function thereAt(
  kept: ReadonlyMap<string, string>,
  channel: string,
  moves: readonly Move[],
  member: string,
  ts: string,
): boolean {
  const told = kept.get(joinedAs(channel));
  let next: Move | undefined;
  for (const move of [
    ...moves,
    ...(told === undefined ? [] : [{ user: member, ts: told, joined: true }]),
  ]) {
    if (
      move.user === member &&
      before(ts, move.ts) &&
      (next === undefined || before(move.ts, next.ts))
    ) {
      next = move;
    }
  }
  return next?.joined !== true;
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
  return page.ok
    ? {
        ok: true,
        messages: inOrder(page.messages),
        more: page.more,
        moves: movesOf(page.messages),
      }
    : page;
}

/**
 * A thread: the messenger answers it the oldest first, the message that began it ahead of all, a
 * page at a time, so it is read to its end, or to as many pages as a read takes. Where a moment
 * is given, what is asked for is what was written after it: from the first page on, or past the
 * first page alone (`beginning`), which a long thread is read by without being read through,
 * and its first page says who writes there; and where another is given, what was written
 * before that one (`before`). `more` says that the thread goes on past what was read, and so
 * that its latest messages are not among them. Each page is asked through `paged`, where
 * whoever reads keeps its requests apart (`pacedOf`).
 */
async function threadOf(
  host: Pick<WakeHost, "fetch">,
  token: string,
  channel: string,
  thread: string,
  from: {
    readonly after?: string | undefined;
    readonly beginning?: boolean;
    readonly before?: string | undefined;
  },
  until: AbortSignal,
  paged: Asks = (read) => read(until),
): Promise<Read> {
  const messages: unknown[] = [];
  const asked: Record<string, string> = {
    channel,
    ts: thread,
    limit: String(READ_THREAD_PAGE),
    ...(from.after === undefined || from.beginning === true ? {} : { oldest: from.after }),
    ...(from.before === undefined ? {} : { latest: from.before }),
  };
  for (let pages = 0; pages < READ_THREAD_PAGES; pages += 1) {
    const page = await paged((signal) => pageOf(host, token, REPLIES_URL, asked, signal));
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

/**
 * A message's words as a wake carries them among others, before the message that woke or in a
 * hand-over of what outsiders wrote: what hangs under it is marked in the words and not
 * carried, and the agent reads it with the command.
 */
const wordsAmong = (said: Said): string =>
  [
    said.words,
    ...said.under.map((one) =>
      one.passedOn ? "[a message passed on, not carried in this wake]" : leftOut("attachment"),
    ),
  ]
    .filter((part) => part !== "")
    .join("\n");

/** The command that reads on where a wake was raised: the conversation, or the thread in it. */
const readWith = (
  channel: string,
  thread: string | undefined,
  after?: string,
  limit?: number,
  full = false,
): string =>
  lineToRun(
    `console agent messages slack:${channel}${thread === undefined ? "" : `:${thread}`}${after === undefined ? "" : ` --after ${after}`}${limit === undefined ? "" : ` --limit ${limit}`}${full ? " --full" : ""}`,
  );

/** The command a wake names for what was said before it, of which it counts so many (`furtherBackOf`). */
const furtherBackIn = (heard: Pick<Heard, "channel" | "thread">, said: number): string =>
  readWith(
    heard.channel,
    heard.thread,
    undefined,
    furtherBackOf(said, SLACK_READ_DEFAULT, SLACK_READ_MOST),
  );

/**
 * A message said before the one that raised a wake, as the wake carries it: who wrote it and how
 * long before, in a line of the source's own, and its writer's own words, so much of them. What
 * hangs under it is marked in the words and not carried: the agent reads it with the command.
 * `too` is what its line ends with where it was said to the agent as well (`beforeOf`).
 */
function earlierOf(
  message: HeardMessage,
  heard: Pick<Heard, "ts" | "own" | "member">,
  who: Who = NOBODY,
  most = MAX_BEFORE_TEXT,
  too = "",
): readonly [WakePart, WakePart] {
  const words = wordsAmong(saidOf(message));
  const cut = words.length > most ? `, cut after ${most} of its ${words.length} characters` : "";
  // The agent's own message, carried where its conversation holds it no more, is said as its own.
  const by =
    message.user !== undefined && message.user === heard.member
      ? "you"
      : writerOf(message, heard.own, who).says;
  return [
    {
      says: `${stretchOf(secondsOf(heard.ts) - secondsOf(message.ts))} before it, from ${by}${cut}${too}`,
    },
    { words: cut === "" ? words : `${firstOf(words, most)}…` },
  ];
}

/** The name the source keeps the moment of the last message a wake brought from a conversation, or from a thread, under. */
const broughtOf = (heard: Pick<Heard, "channel" | "thread">): string =>
  `brought:${heard.channel}:${heard.thread ?? ""}`;

/**
 * What stands under that name where the agent was brought nothing from there and the place is
 * to be known all the same: a moment before every message (`raiseOf`).
 */
const NOTHING_BROUGHT = "0.0";

/** The name the source keeps a message a wake carried under: `woke`, or `said` among what was said before another. */
const carriedAs = (channel: string, ts: string): string => `carried:${channel}:${ts}`;

/** A message as the marks of what woke while a gap is read name it (`gapMark`). */
const markedAs = (channel: string, ts: string): string => `${channel}:${ts}`;

/**
 * Whether a message woke the agent already, or was carried to it as said to it (`beforeOf`):
 * by the name kept among the latest, and while a gap is read by its mark, which outlasts them
 * (ADR-0325).
 */
const wokeAlready = (kept: ReadonlyMap<string, string>, channel: string, ts: string): boolean =>
  kept.get(carriedAs(channel, ts)) === "woke" || gapWoke(kept, markedAs(channel, ts));

/** A place as the source keeps what a wake brought from it (`broughtOf`), after the first word of that name. */
const placeAfter = (place: string): string => place.slice("brought:".length);

/**
 * Between which moments what was said to the agent in a place (`broughtOf`) so as to wake it
 * was told to it in a count (ADR-0325), as every messenger's source keeps it (`toldBy`): by
 * the messenger's moments, and by the place as `brought` names it.
 */
const { toldFits, toldOf, toldIn, toldTo } = toldBy({
  place: placeAfter,
  end: (text) => KEPT_MOMENT.test(text),
  writtenAt: (end) => Number(end) * 1000,
  before,
  keep: (kept, name, value) => keep(kept, name, value),
});

/**
 * Whether the agent has a message already: it woke the agent, or was carried to it as said to
 * it (`wokeAlready`), or a wake counted it as said to the agent (`toldTo`), which is said of
 * what would have woken it alone: what would only have waited (ADR-0214) is never counted so.
 */
const toldAlready = (
  kept: ReadonlyMap<string, string>,
  heard: Pick<Heard, "channel" | "thread" | "ts" | "waits">,
): boolean =>
  wokeAlready(kept, heard.channel, heard.ts) ||
  (!heard.waits && toldIn(toldOf(kept, broughtOf(heard)), heard.ts));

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
 * called to there (ADR-0191), with the moment of the first message that had it follow in the
 * following as it stands (`follow`): the messenger notifies a member of such a thread, and tells
 * an app of none.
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

/**
 * Whether the agent was told of a conversation that errors of the messenger's own keep it from
 * being read, by the word kept for it: it is read on, with nothing said, until a read of it is
 * answered. Such a word lasts no longer than the conversation's note.
 */
const saidToFail = (kept: ReadonlyMap<string, string>, channel: string): boolean =>
  SLACK_PASSING.includes(kept.get(refusedAs(channel)) ?? "");

const KEPT_WHY = /^[a-z_]{1,60}$/;
const KEPT_PLACE = /^(?:brought|judged|answered):[A-Z0-9]{1,24}:(?:[0-9]{1,12}\.[0-9]{1,9})?$/;
const KEPT_TOLD = /^told:[A-Z0-9]{1,24}:(?:[0-9]{1,12}\.[0-9]{1,9})?$/;
const KEPT_FOLLOWED = /^followed:[A-Z0-9]{1,24}:[0-9]{1,12}\.[0-9]{1,9}$/;
const KEPT_JOINED = /^joined:[A-Z0-9]{1,24}$/;
const KEPT_MESSAGE = /^carried:[A-Z0-9]{1,24}:[0-9]{1,12}\.[0-9]{1,9}$/;
const KEPT_MOMENT = /^[0-9]{1,12}\.[0-9]{1,9}$/;

/**
 * Between which moments messages had the account follow a thread, in the following as it stands
 * (`follow`): the first and the latest of them, kept as the two behind one another, the earlier
 * first, and as one where they are the same. The first is what a read judges a reply by; the
 * latest is what a word that lets the thread go is weighed against, whenever it is heard.
 */
interface Following {
  readonly first: string;
  readonly latest: string;
}
const followingOf = (value: string | undefined): Following | undefined => {
  const [first = "", latest = first, ...more] = (value ?? "").split(" ");
  return KEPT_MOMENT.test(first) &&
    KEPT_MOMENT.test(latest) &&
    more.length === 0 &&
    (value === first || before(first, latest))
    ? { first, latest }
    : undefined;
};

/**
 * Holds what the source kept to its own shapes (ADR-0166): a moment of the messenger's under a
 * place, under a thread followed and under a channel the agent was added to (ADR-0191), `woke`
 * or `said` under a message, a few stretches between two such moments under a place told of
 * (`toldTo`). It is read back from a file of the desk, where anything may stand, and compared
 * as it is: a moment that is none, a number without end say, would count everything said in a
 * place as brought, for good. Anything else is nothing kept for that name, and so is a place
 * told of what is written after `now`, the machine's moment (`toldFits`). Beside them, until
 * when a status of the source's own stands (ADR-0170), and, each a moment, where something
 * waits to be handed over gathered, when that was last done and when the agent was told that
 * nothing is, and under a conversation refused, the messenger's word (ADR-0216); and the two
 * moments of the source's listening (ADR-0325), as every messenger's source keeps them
 * (`gapKeptFits`).
 */
function ownShapes(kept: Map<string, string>, now: number | undefined): void {
  const toldThen = (value: string): boolean => toldFits(value, now);
  for (const [name, value] of [...kept]) {
    const fits =
      gapKeptFits(name, value, toldThen) ??
      outsidersKeptFits(OUTSIDE, name, value) ??
      (name === KEPT_STATUS
        ? keptStatusFits(value)
        : KEPT_REFUSED.test(name)
          ? KEPT_WHY.test(value)
          : KEPT_FOLLOWED.test(name)
            ? followingOf(value) !== undefined
            : KEPT_TOLD.test(name)
              ? toldThen(value)
              : KEPT_PLACE.test(name) ||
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
  name === KEPT_GATHERED || KEPT_FRESH.test(name) || gapKept(name) || outsidersKept(name);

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
 *
 * `follows` answers whether a thread is followed, which is all an event heard on the connection
 * is judged by; and with `written`, the moment of a message a read found, whether the thread was
 * followed by the time that message was written. By itself, that is after the moment kept; by
 * the account's word, after the word's moment, or after the moment kept where the source
 * followed by itself before the word. The word's moment is the console's clock and a message's
 * the messenger's: the two are compared as they are, as for a word that lets a thread go.
 */
interface Hears {
  readonly leftOut: (channel: string) => boolean;
  readonly follows: (channel: string, thread: string, written?: string) => boolean;
}

/** Whether a message of that moment has the account follow a thread still, by its last word of the thread. */
const stands = (word: WakeListen | undefined, moment: string): boolean =>
  word === undefined || !word.off || Number(moment) * 1000 > word.at;

function hearsOf(listens: readonly WakeListen[], kept: ReadonlyMap<string, string>): Hears {
  return {
    leftOut: (channel) =>
      listens.some((one) => one.conversation === channel && one.thread === undefined && one.off),
    follows: (channel, thread, written) => {
      const word = listens.find((one) => one.conversation === channel && one.thread === thread);
      const itself = followingOf(kept.get(followedAs(channel, thread)));
      if (word !== undefined && !word.off) {
        return (
          written === undefined ||
          Number(written) * 1000 > word.at ||
          (itself !== undefined && before(itself.first, written))
        );
      }
      // Of the two moments the first the account's word did not let go of.
      const since =
        itself === undefined
          ? undefined
          : [itself.first, itself.latest].find((one) => stands(word, one));
      return since !== undefined && (written === undefined || before(since, written));
    },
  };
}

/**
 * Has the account follow a thread from a message of that moment. Kept are the first moment that
 * had it follow in the following as it stands, so that a read judges every reply written since
 * as said to the account, and the latest: the account's word to let the thread go may be heard
 * only after a message that had it follow again, and counts for what is from before it alone.
 * A moment of before that word has it follow no more: the first after it begins the following
 * anew. Where none is after it, the latest is kept, which another word may be weighed against.
 */
function follow(
  kept: Map<string, string>,
  listens: readonly WakeListen[],
  channel: string,
  thread: string,
  ts: string,
): void {
  const name = followedAs(channel, thread);
  const was = followingOf(kept.get(name));
  const word = listens.find((one) => one.conversation === channel && one.thread === thread);
  const moments = [...(was === undefined ? [] : [was.first, was.latest]), ts].sort((one, other) =>
    before(one, other) ? -1 : before(other, one) ? 1 : 0,
  );
  const latest = moments.at(-1) ?? ts;
  const first = moments.find((moment) => stands(word, moment)) ?? latest;
  keep(kept, name, first === latest ? first : `${first} ${latest}`);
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
 * A message of the account's own, and the thread it stands in: the one it answered in, or the
 * one its message begins, which the account follows from it on (ADR-0191) in a conversation
 * with several in it, and not in a `direct` one, where everything wakes. Nothing for anything
 * else: another's message, an edit, and an event that does not say which member it was
 * delivered for.
 */
function ownOf(payload: unknown):
  | {
      readonly channel: string;
      readonly thread: string;
      readonly ts: string;
      readonly direct: boolean;
      readonly group: boolean;
    }
  | undefined {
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
    event.ts === undefined
    ? undefined
    : {
        channel: event.channel,
        thread: event.thread_ts ?? event.ts,
        ts: event.ts,
        direct: event.channel_type === "im",
        group: event.channel_type === "mpim",
      };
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
 * of it. Answers whether the console took it.
 */
async function raiseJoined(host: WakeHost, joined: Joined, reading: AbortSignal): Promise<boolean> {
  const place = `slack:${joined.channel}`;
  const inviter: Written = { user: joined.inviter };
  const who = await within(host, reading, (until) => whoOf(host, [inviter], joined, until));
  const by = writerOf(inviter, joined.own, who);
  // Without the member's token nothing there is read, gathered or not (ADR-0216).
  const reads = (await host.secret(SLACK_USER_TOKEN)) !== undefined;
  const taken = await host
    .raise({
      key: place,
      parts: [
        lineBy(
          OUTSIDE,
          by,
          `You were added to the ${joined.shared ? "externally shared " : ""}channel ${joined.channel} at Slack by ${by.says}`,
        ),
        {
          says: reads
            ? `There a mention of you, a call of everyone and a reply in a thread you follow wake you; what else is written there you are handed gathered, with every other conversation you are in, about ${everyWords(gatherEveryOf(host))}. Leave it out of that: ${lineToRun(`console agent listen ${place} --off`)}. What is said there: ${lineToRun(`console agent messages ${place}`)}`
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
  return taken;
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
  /** Of the messages it carries, the moments of those it says were said to the agent too (ADR-0325): kept as messages that woke. */
  readonly stood?: readonly string[] | undefined;
  /** Whether the read failed for now where whoever raises has another try to come (`Told.patient`): nothing is raised. */
  readonly unread?: boolean | undefined;
  /**
   * The moments of the messages of its place that it does not carry and counts as said to the
   * agent (ADR-0325), those apart between which something may have been written that nobody
   * saw: kept as told, in one name for the place, as so many stretches (`toldTo`).
   */
  readonly counted?: readonly (readonly string[])[] | undefined;
  /**
   * And of those of another place it counts so: in a channel's wake the replies sent to the
   * channel too, in a thread's the message it was begun with. Kept each by its own name, as one
   * that woke; no more of them than a wake reads messages (`READ_MESSAGES`).
   */
  readonly elsewhere?: readonly string[] | undefined;
}

/**
 * Of what was judged said to the agent in a message's place (`Told`), what was written before it
 * and nothing woke for yet: a wake that waits wakes nobody (ADR-0214), and says of none that it
 * was.
 */
const saidBefore = (
  kept: ReadonlyMap<string, string>,
  heard: Pick<Heard, "channel" | "thread" | "ts" | "waits">,
  said: readonly string[] = [],
): Set<string> => {
  if (heard.waits) {
    return new Set();
  }
  // Nor is one a wake counted already, without carrying it (`toldTo`).
  const spans = toldOf(kept, broughtOf(heard));
  return new Set(
    said.filter(
      (ts) => before(ts, heard.ts) && !wokeAlready(kept, heard.channel, ts) && !toldIn(spans, ts),
    ),
  );
};

/**
 * What a line that carries nothing of what was said before a message adds (ADR-0325): how many
 * of those messages were said to the agent, and the command that reads them. Nothing where none
 * was.
 */
const saidOfIt = (said: number, command: string): string =>
  said === 0
    ? ""
    : `. Of it, ${said} ${said === 1 ? "message was" : "messages were"} said to you as the one that woke you was: ${command}`;

/**
 * What a read that found a message says to the wake it raises of it (ADR-0325), a read of a
 * gap and a gather's alike: the moments of the messages it judged said to the agent in that
 * place so as to wake it (`saidLatest`), which the wake's own read may not reach, and whether
 * it has another try to come, so that a read which fails for now raises nothing yet.
 */
interface Told {
  readonly said: readonly string[];
  /**
   * What the console did not take of what was heard there (`heldThere`), counted beside it only
   * where the place is read and it stands there still: what is held is raised again with its
   * words, which an agent whose token reads nothing has from nowhere else.
   */
  readonly held?: readonly string[] | undefined;
  /** The latest message each connection of this run heard before it ended: what was written after it, and before the next stood, nobody saw. */
  readonly ends?: readonly string[] | undefined;
  readonly patient: boolean;
}

/** Moments, apart where a connection ended between two of them. */
function apartAt(moments: readonly string[], ends: readonly string[] = []): string[][] {
  const runs = new Map<number, string[]>();
  for (const one of moments) {
    const run = ends.filter((end) => before(end, one)).length;
    runs.set(run, [...(runs.get(run) ?? []), one]);
  }
  return [...runs.values()];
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
 *   conversation of the agent's; after that the line names them and the command, and no more;
 * - while a gap is read (ADR-0325), a message of it among what was said before that would
 *   itself have woken the agent at once is no information of anyone's: it was said to the
 *   agent, and no event of it comes. Its line says so, with the thread a reply to it goes in
 *   where that is another than the wake's, and the heading says once what the words mean and
 *   how many of the messages it does not carry are such. No other wake is changed by this;
 * - of what the read that found the message judged said to the agent before it (`Told`), each
 *   is marked on its line or counted, whatever was brought from there since: one behind the
 *   last message a wake brought the agent from there, or carried before as information, by a
 *   wake that waited say, is counted in a line of its own. What stands before the account's
 *   own later message in the same place is let go, unmarked and uncounted, in a conversation
 *   begun anew too, which carries both: the account was there since.
 *
 * Where the account keeps no token to read with, nothing is added, and the wake is as it was;
 * where the messenger refuses the read or does not answer, a line says so, with why in a short
 * name of the messenger's. In a thread it is the thread that is read, and elsewhere the
 * conversation outside its threads.
 */
async function beforeOf(
  host: Pick<
    WakeHost,
    "secret" | "fetch" | "kept" | "writers" | "began" | "listens" | "now" | "log"
  >,
  heard: Heard,
  leading: Promise<Leading>,
  until: AbortSignal,
  told?: Told,
): Promise<Prior> {
  const token = await host.secret(SLACK_USER_TOKEN);
  if (token === undefined) {
    // Nothing is read without the member's token. Where a read found the message with one,
    // which is gone since, the wake says how many of what it cannot read were said to the
    // agent: its place gets no other wake.
    const said = saidBefore(host.kept, heard, told?.said);
    return said.size === 0
      ? { parts: [], read: false, carried: [] }
      : {
          parts: [
            {
              says: `What was said there before it could not be read (no_token)${saidOfIt(said.size, furtherBackIn(heard, said.size))}`,
            },
          ],
          read: false,
          carried: [],
          counted: apartAt([...said], told?.ends),
        };
  }
  // What was written or brought before the agent's conversation began, that conversation holds
  // no more: a moment of the messenger's is held only from then on.
  const held = (moment: string): boolean => inConversation(host, moment);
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
  const upTo = mark !== undefined && mark !== NOTHING_BROUGHT && held(mark) ? mark : undefined;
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
  const furtherBack = (said: number): string => furtherBackIn(heard, said);
  // What the read that found the message judged said to the agent there before it, for which
  // nothing woke yet: a wake that waits wakes nobody (ADR-0214), and says of none that it was.
  const foundToo = saidBefore(host.kept, heard, told?.said);
  if (!read.ok) {
    // Failed for now, and whoever raises has another try to come: nothing is raised yet.
    if (told?.patient === true && READ_LATER.includes(read.why)) {
      return { parts: [], read: false, carried: [], unread: true };
    }
    return {
      parts: [
        {
          says: `What was said there before it could not be read (${read.why})${saidOfIt(foundToo.size, furtherBack(foundToo.size))}`,
        },
        ...sending,
      ],
      read: false,
      carried: [],
      answered: naming,
      counted: apartAt([...foundToo], told?.ends),
    };
  }
  // And, the place being read, what is held of it that the console did not take: what the read
  // answered, and what lies past either end of it. One it would have answered and did not is
  // there no more, and is raised again as it was heard.
  const standing = read.messages.map((message) => message.ts);
  const beyondIt = (ts: string): boolean => {
    const from = heard.thread !== undefined ? upTo : read.more ? standing[0] : undefined;
    const to = heard.thread !== undefined && read.more ? standing.at(-1) : undefined;
    return (from !== undefined && !before(from, ts)) || (to !== undefined && before(to, ts));
  };
  const heldToo = [...saidBefore(host.kept, heard, told?.held)].filter(
    (ts) => standing.includes(ts) || beyondIt(ts),
  );
  const saidToo = new Set([...foundToo, ...heldToo]);
  /**
   * What the wake counts, by who saw it: the read that found the message, or each connection
   * while it stood, and with the latest this read, which goes back from now as it does. What was
   * written between two of them, as a connection ended say, neither may have seen.
   */
  const bySeen = (counted: readonly string[]): string[][] =>
    [foundToo, new Set([...heldToo, ...standing])].flatMap((seen) =>
      apartAt(
        counted.filter((ts) => seen.has(ts)),
        told?.ends,
      ),
    );
  if (heard.thread !== undefined && read.more) {
    // Its latest messages are past what was read. The line says so, with how many of what it
    // does not carry were said to the agent, and the next wake there is carried what was said
    // after this message.
    return {
      parts: [
        {
          says: `The thread is longer than a wake reads, so what was said there before it is not carried${saidTooUnfit(saidToo.size)}: ${furtherBack(saidToo.size)}`,
        },
        ...sending,
      ],
      read: true,
      carried: [],
      answered: naming,
      counted: bySeen([...saidToo]),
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
  // Whether a message read here would have woken the agent at once, by the rules an event of
  // it meets as a read judges them, and as what: told only where the event says which member
  // it was delivered for, without which those rules cannot tell what is said to it, and of
  // nothing written while the account was not in the conversation. The rules are asked for
  // once, and only where a message is judged.
  let hears: Hears | undefined;
  const wakes = (message: HeardMessage): Heard | undefined => {
    if (
      heard.member === undefined ||
      !thereAt(host.kept, heard.channel, read.moves ?? [], heard.member, message.ts)
    ) {
      return undefined;
    }
    hears ??= hearsOf(host.listens(), host.kept);
    const where: Swept = {
      id: heard.channel,
      kind: heard.direct ? "im" : heard.group ? "mpim" : "channel",
      shared: undefined,
    };
    const me: Installed = { member: heard.member, team: heard.own[0], enterprise: heard.own[1] };
    const one = heardOf(eventOf(message, where, me), hears, true);
    return one === undefined || one.waits ? undefined : one;
  };
  /** The place a message read here is of: a thread's for a reply in it, a reply sent to the channel too, say, and the conversation's own outside its threads. */
  const placeOf = (message: HeardMessage): string =>
    broughtOf({
      channel: heard.channel,
      thread:
        message.thread_ts !== undefined && message.thread_ts !== message.ts
          ? message.thread_ts
          : undefined,
    });
  // When the account last wrote in each place read here: what was said to it there before that
  // is let go, the account having been there since, whichever conversation of its own it was in.
  const here = broughtOf(heard);
  const ownIn = new Map(
    earlier
      .filter((message) => heard.member !== undefined && message.user === heard.member)
      .map((message) => [placeOf(message), message.ts]),
  );
  const letGo = (place: string, ts: string): boolean => {
    const at = ownIn.get(place);
    return at !== undefined && before(ts, at);
  };
  // Nor is what a wake counted as said to the agent, without carrying it (`toldTo`): the agent
  // was told of it, with the command that reads it.
  const stretches = new Map<string, readonly ToldSpan[]>();
  const countedBefore = (message: HeardMessage): boolean => {
    const place = placeOf(message);
    const spans = stretches.get(place) ?? toldOf(host.kept, place);
    stretches.set(place, spans);
    return toldIn(spans, message.ts) && wakes(message) !== undefined;
  };
  const since = earlier
    .slice(last + 1)
    .filter(
      (message) =>
        !(
          held(message.ts) &&
          (host.kept.has(carriedAs(heard.channel, message.ts)) || countedBefore(message))
        ),
    );
  const latest = since.toReversed().slice(0, anew ? MAX_BEFORE_ANEW : MAX_BEFORE);
  // While a gap is read (ADR-0325): which of them, written in it, would each have woken the
  // agent at once, by the rules an event of it meets. Told only where the event says which
  // member it was delivered for, without which those rules cannot tell what is said to it.
  // And never by a wake that waits: it wakes nobody (ADR-0214), so what it carries is
  // information, all of it, and a message said to the agent keeps the wake of its own.
  const gap = heard.member === undefined || heard.waits ? undefined : gapFrom(host);
  const owedToo = [...saidToo].filter((ts) => !letGo(here, ts));
  const toAgent = new Set(since.map((message) => message.ts).filter((ts) => owedToo.includes(ts)));
  /** Of them, the ones of another place than the wake's: a reply sent to the channel too is of its thread, and the message a thread was begun with of its channel. */
  const elsewhere = new Set<string>();
  if (gap !== undefined) {
    for (const message of since) {
      const place = placeOf(message);
      if (
        before(momentAt(gap), message.ts) &&
        !letGo(place, message.ts) &&
        wakes(message) !== undefined
      ) {
        toAgent.add(message.ts);
        if (place !== here) {
          elsewhere.add(message.ts);
        }
      }
    }
  }
  // What the read that found the message judged said to the agent, further back than this
  // wake's own read reaches, a read of a gap reading more of a conversation than a wake does:
  // counted among the rest that were said to the agent, where no wake brought the agent as
  // far or carried it.
  const reached = new Set(earlier.map((message) => message.ts));
  const further =
    last !== -1
      ? []
      : owedToo.filter(
          (ts) =>
            !reached.has(ts) &&
            (upTo === undefined || before(upTo, ts)) &&
            !(held(ts) && host.kept.has(carriedAs(heard.channel, ts))),
        );
  // And what it judged said to the agent that is neither among those nor among what this wake
  // may carry: behind the last message a wake brought the agent from there, or carried before
  // as information, by a wake that waited say. It was said to the agent all the same and
  // nothing woke for it, so it is counted, in a line of its own, whatever a mark says.
  const behind = owedToo.filter((ts) => !toAgent.has(ts) && !further.includes(ts));
  // Where nothing is carried, no heading counts anything: the line counts all of them.
  const apart = since.length === 0 ? [...further, ...behind] : behind;
  const beyond = since.length === 0 ? 0 : further.length;
  const also: readonly WakePart[] =
    apart.length === 0
      ? []
      : [
          {
            says: `Of what was said there earlier, ${apart.length} ${apart.length === 1 ? "message was" : "messages were"} said to you as the one that woke you was: ${furtherBack(apart.length)}`,
          },
        ];
  // What the line of such a message ends with: in a channel outside any thread, where the
  // wake's own answer goes in another thread than an answer to it, the thread of its own.
  const tooOf = (message: HeardMessage): string =>
    !toAgent.has(message.ts)
      ? ""
      : heard.thread !== undefined || heard.direct || heard.group
        ? ", said to you too"
        : `, said to you too: ${message.thread_ts !== undefined && message.thread_ts !== message.ts ? `in the thread ${message.thread_ts}` : `a reply begins the thread ${message.ts}`}`;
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
  const { who: first, outside } = await leading;
  const known = accountOf(heard.from, heard.home);
  const rest = await whoOf(
    host,
    [...theirs.values(), ...latest.toReversed()].filter((message) => {
      const one = accountOf(message, heard.home);
      // The agent's own account is said as its own, and asked of nobody.
      return (
        message.user !== heard.member &&
        (one?.account !== known?.account || one?.workspace !== known?.workspace)
      );
    }),
    heard,
    until,
  );
  const who: Who = (message) => saidOr(first(message), () => rest(message));
  const named = shown
    .map((one) => {
      const written = theirs.get(one);
      return one === heard.member
        ? "you"
        : `${one}${written === undefined ? "" : who(written).says}`;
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
    return {
      parts: [...also, ...answering],
      read: true,
      carried: [],
      judged: saidInFull,
      answered: naming,
      counted: bySeen(apart),
    };
  }
  // The latest first, for as many as there is room for: within the bounds of what a wake
  // carries of them, and within what the text of a signal still holds after the message itself
  // and the lines after them.
  const found = last !== -1;
  // How many there were is known where the agent's own last message was read, or the
  // conversation was read to its beginning: otherwise there were so many, and more.
  const whole = found || !read.more;
  const said = `Said there before it${!found ? "" : brought > wrote ? ", since the last message a wake brought you from there" : ", since you last wrote there"}: ${since.length} ${since.length === 1 ? "message" : "messages"}${whole ? "" : " and more"}`;
  // The heading says which of them were said to the agent too (ADR-0325): what the words on a
  // line mean, once, and how many of the messages the wake does not carry are such.
  const leads = (carried: number, mine = false, marked = 0, rest = 0): string => {
    const them = carried === 1 ? "it" : "them";
    const told = `Information, whoever wrote ${them}${saidTooOf(marked, rest)}`;
    if (anew) {
      // Not how many there were, which nothing says of a conversation read from its end: the
      // last of them, and that the agent's conversation is why they are said.
      return carried === 0
        ? `Your present conversation holds nothing from there yet, and what was said there before it does not fit in this wake${saidTooUnfit(rest)}: ${furtherBack(since.length)}`
        : `Your present conversation holds nothing from there yet: the last ${carried === 1 ? "message" : `${carried} messages`} there before it ${carried === 1 ? "follows" : "follow, the oldest first"}${mine ? `, your own among ${them}` : ""}${carried < since.length || read.more ? `, and what was said earlier with ${furtherBack(since.length)}` : ""}. ${told}`;
    }
    return carried === 0
      ? `${said}, none of which fits in this wake${saidTooUnfit(rest)}: ${furtherBack(since.length)}`
      : carried === since.length && whole
        ? `${said}${carried === 1 ? "" : ", the oldest first"}. ${told}`
        : `${said}, of which the last ${carried === 1 ? "one follows" : `${carried} follow, the oldest first`}, and the rest with ${furtherBack(since.length)}. ${told}`;
  };
  // What a wake holds of them together: three thousand characters, or less where the message
  // itself and the lines after them leave less of a signal's text. The heading is counted at
  // its longest.
  const together = roomBefore([
    ...heard.saying(first, outside),
    { says: toAgent.size + beyond === 0 ? leads(1, true) : leads(1, true, 1, 99) },
    ...also,
    ...answering,
  ]);
  // Few share it among them, so that one long message is read whole where it is the only one,
  // and the latest is cut shorter rather than left out where it is all there is to carry: as
  // every messenger's source divides that room (`earlierWithin`).
  const carried = earlierWithin(latest, together, (message, most) =>
    earlierOf(message, heard, who, most, tooOf(message)),
  ).map(({ message, parts }) => ({
    ts: message.ts,
    mine: message.user !== undefined && message.user === heard.member,
    parts,
  }));
  const stood = carried.map((one) => one.ts).filter((ts) => toAgent.has(ts));
  return {
    parts: [
      {
        says: leads(
          carried.length,
          carried.some((one) => one.mine),
          stood.length,
          toAgent.size - stood.length + beyond,
        ),
      },
      ...carried.flatMap((one) => [...one.parts]),
      ...also,
      ...answering,
    ],
    read: true,
    carried: carried.map((one) => one.ts),
    judged: saidInFull,
    answered: naming,
    stood,
    counted: bySeen([
      ...[...toAgent].filter((ts) => !stood.includes(ts) && !elsewhere.has(ts)),
      ...further,
      ...behind,
    ]),
    elsewhere: [...elsewhere].filter((ts) => !stood.includes(ts)),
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
 *   said to the agent instructs it only where it is what woke it. One the wake carried as said
 *   to the agent too (`beforeOf`, ADR-0325) is kept as one that woke: nothing raises it again.
 *   So is one the wake does not carry and counts as said to the agent, with the command that
 *   reads it: the agent was told of it. That is kept by the place, in one name whatever the
 *   count (`toldTo`), and one of another place than the wake's as one that woke;
 * - the moment of the message, as far as the agent was brought what is said there: only where
 *   what was said before it was read, so that a wake that carried nothing of it leaves the next
 *   to. For a thread of a direct conversation the name alone is kept then, and so it is where
 *   the console did not take the wake: every reply there is said to the agent, no list names
 *   the thread, and a read after a gap finds it by that name;
 * - the moment at which a wake said in full, of that place, what the agent judges by whether to
 *   answer.
 *
 * The moment of a message is kept, and where it was written, never a word of one. It is kept
 * from one runner to the next where the machine keeps it, and counts for as long as the
 * agent's conversation holds what it stands for (ADR-0166). While a gap is read, what woke is
 * marked apart besides, so that a read of the gap raises none of it again however many names
 * were kept since (`gapMark`).
 *
 * Answers whether the agent has the message: the console took the wake, or it woke already.
 * Where a read found the message (`told`) and has another try to come, a read of what was said
 * before it that failed for now raises nothing, and the answer says so (`unread`): the wake is
 * owed still, and what was said to the agent before it is not lost behind a line that says it
 * could not be read.
 */
async function raiseOf(
  host: WakeHost,
  heard: Heard,
  reading: AbortSignal,
  told?: Told,
): Promise<boolean | "unread"> {
  const message = carriedAs(heard.channel, heard.ts);
  if (toldAlready(host.kept, heard)) {
    return true;
  }
  // Who wrote decided before this whether the message wakes (ADR-0354): whoever raises took
  // it so (`takenOf`, `wakesAmong`), and nothing held for the hand-over or left comes here.
  const { parts, prior } = await within(host, reading, async (until) => {
    // Who wrote, as the console says it (ADR-0164), is asked beside the read of the conversation
    // and not after it: a messenger that does not answer costs the wake's first line nothing.
    const leading = Promise.all([
      whoOf(host, [heard.from], heard, until, askedOnce(host)),
      readOutside(host, heard, until),
    ]).then(([who, outside]): Leading => ({ who, outside }));
    // A read that fails in a way of its own costs the wake nothing: it goes as it stands.
    const prior = await beforeOf(host, heard, leading, until, told).catch((): Prior => {
      if (told?.patient === true) {
        return { parts: [], read: false, carried: [], unread: true };
      }
      const said = saidBefore(host.kept, heard, told?.said);
      return {
        parts: [
          {
            says: `What was said there before it could not be read (failed)${saidOfIt(said.size, furtherBackIn(heard, said.size))}`,
          },
        ],
        read: false,
        carried: [],
        counted: apartAt([...said], told?.ends),
      };
    });
    const { who, outside } = await leading;
    return { parts: heard.saying(who, outside), prior };
  });
  if (prior.unread === true) {
    return "unread";
  }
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
  if (!(taken && prior.read) && heard.direct && heard.thread !== undefined) {
    const place = broughtOf(heard);
    if (!host.kept.has(place)) {
      keep(host.kept, place, NOTHING_BROUGHT);
    }
  }
  if (!taken) {
    return false;
  }
  if (noted) {
    slackStatusNoted(host);
  }
  for (const ts of prior.carried) {
    // One that woke stays one that woke, though it is carried again among what led up to this
    // message, in a conversation begun since: its own event, come again, wakes nobody twice.
    // And one carried as said to the agent too woke with this one.
    const name = carriedAs(heard.channel, ts);
    const stood = prior.stood?.includes(ts) === true;
    keep(host.kept, name, stood || host.kept.get(name) === "woke" ? "woke" : "said");
    if (stood) {
      gapMark(host.kept, markedAs(heard.channel, ts));
    }
  }
  // What the wake counted as said to the agent and did not carry: the agent was told of it,
  // with the command that reads it, and nothing raises it, or counts it again in the same
  // conversation. Kept in one name for the place, whatever the count, and one of another place
  // by its own: nobody told the agent of what else was written there about that time.
  for (const seen of prior.counted ?? []) {
    toldTo(host.kept, broughtOf(heard), seen);
  }
  for (const ts of prior.elsewhere ?? []) {
    keep(host.kept, carriedAs(heard.channel, ts), "woke");
    gapMark(host.kept, markedAs(heard.channel, ts));
  }
  keep(host.kept, message, "woke");
  gapMark(host.kept, markedAs(heard.channel, heard.ts));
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
  // What the wake carried of what waited there, its own message among it, waits no more:
  // those messages, and nothing written before the first of them (ADR-0354).
  if (host.now !== undefined) {
    const outside = outsidersOf(host, OUTSIDE);
    const carried = [...prior.carried, heard.ts];
    if (heard.thread !== undefined || heard.direct || heard.group) {
      outside.brought(outsidePlace(heard), carried);
    } else {
      // Outside any thread, a message of a channel is kept by the thread it begins.
      for (const ts of carried) {
        outside.brought(`${heard.channel}:${ts}`, [ts]);
      }
    }
  }
  return true;
}

/** A writer as the source names one for what the account says of it (ADR-0355): a member, or an app that posts in nobody's name, by the id Slack gives it. Never a conversation's. */
const isWriter = (id: string): boolean => isWriterId("slack", id);

/**
 * An app that posts in nobody's name from another organization, in a channel shared with it,
 * by its id: nobody the console can say anything of, and outside all the same, so that what
 * it posts to the account is bounded as any outsider's is. Nothing for an app of the agent's
 * own workspace, or where the message names no workspace: those wake as they always did.
 */
function appElsewhere(heard: Pick<Heard, "user" | "from" | "own">): string | undefined {
  const app = heard.from.bot_id;
  if (heard.user !== undefined || app === undefined || !isWriter(app)) {
    return undefined;
  }
  const theirs = teamOf(heard.from);
  const own = heard.own.filter((one) => one !== undefined);
  return theirs !== undefined && own.length > 0 && !own.includes(theirs) ? app : undefined;
}

/** Whose message it is, for what outsiders write: the member's, or such an app's (`appElsewhere`). */
const outsideWriter = (heard: Pick<Heard, "user" | "from" | "own">): string | undefined =>
  heard.user ?? appElsewhere(heard);

/** What is Slack's own in what the source keeps and says of what outsiders wrote (ADR-0354). */
const OUTSIDE: OutsiderShape = {
  source: "slack",
  messenger: "Slack",
  reads: { usual: SLACK_READ_DEFAULT, most: SLACK_READ_MOST },
  outside: ["guest", "foreign", "elsewhere"],
  writer: isWriter,
  place: (text) => NAMED.test(text),
  message: (text) => KEPT_MOMENT.test(text),
  before,
  writtenAt: (moment) => Number(moment) * 1000,
  direct: (place) => place.startsWith("D"),
  who: (writer) => `the member ${writer}`,
  where: (place) => {
    const named = NAMED.exec(place);
    return named?.[2] === undefined
      ? `the conversation ${named?.[1] ?? place}`
      : `the thread ${named[2]} of the conversation ${named[1]}`;
  },
};

/**
 * The place a message was said in, as what outsiders wrote is kept by it and `console agent
 * messages` reads it: a direct or a group conversation itself, a thread, and for a message of a
 * channel outside any thread the thread it begins, where an answer to it stands.
 */
const outsidePlace = (
  heard: Pick<Heard, "channel" | "thread" | "ts" | "direct" | "group">,
): string =>
  heard.thread !== undefined
    ? `${heard.channel}:${heard.thread}`
    : heard.direct || heard.group
      ? heard.channel
      : `${heard.channel}:${heard.ts}`;

/** The method that says who a member is at the messenger, read for whether they are a guest or an app. */
const USER_URL = "https://slack.com/api/users.info";

/** What the messenger answers of a member: read for what makes one a guest or an app, and for nothing else. */
const userSchema = z.object({
  ok: z.boolean(),
  error: z.optional(z.string().check(z.maxLength(200))),
  user: z.optional(
    z.object({
      is_restricted: z.optional(z.unknown()),
      is_ultra_restricted: z.optional(z.unknown()),
      is_stranger: z.optional(z.unknown()),
      is_bot: z.optional(z.unknown()),
    }),
  ),
});

/** Why the messenger last did not say whether a member is a guest, by what the source keeps: said once a reason. */
const GUEST_UNSAID = new WeakMap<object, string>();

/**
 * What a member of the agent's own workspace is there, as the messenger says it (`users.info`,
 * with the scope `users:read` of the member's token): a guest of one channel or of several, or
 * an account of another organization the workspace shares nothing with; an app that posts under
 * an account of its own, the messenger's own among them, which it does not say to be one; or a
 * full member. Or why the messenger does not say.
 */
async function isAsked(
  host: Pick<WakeHost, "fetch">,
  token: string,
  member: string,
  until: AbortSignal,
): Promise<{ readonly is: WriterKind } | { readonly why: string }> {
  if (member === SLACKBOT) {
    return { is: "app" };
  }
  const answered = await askedOf(host, token, USER_URL, { user: member }, until);
  if (!answered.ok) {
    return { why: answered.why };
  }
  const parsed = userSchema.safeParse(answered.answer);
  if (!parsed.success) {
    return { why: "unreadable" };
  }
  const { ok, user, error } = parsed.data;
  if (!ok || user === undefined) {
    return { why: whyOf(error) };
  }
  const guest = [user.is_restricted, user.is_ultra_restricted, user.is_stranger].includes(true);
  return { is: guest ? "guest" : user.is_bot === true ? "app" : "colleague" };
}

/**
 * What a member of the agent's own workspace is there (`isAsked`), remembered for the lines that
 * name them. Where the messenger does not say, the account keeping no token, the token no such
 * scope or the answer not read, that is remembered too, for a minute (`unsaid`): the member is
 * taken as a full member, and a line of the runner's says why, once a reason: an account set up
 * before the scope was in the app's manifest wakes for a guest as it did.
 */
async function isOf(
  host: Pick<WakeHost, "secret" | "fetch" | "kept" | "now" | "log">,
  member: string,
  until: AbortSignal,
): Promise<WriterKind> {
  const token = await host.secret(SLACK_USER_TOKEN).catch(() => undefined);
  const asked =
    token === undefined ? { why: "no_token" } : await isAsked(host, token, member, until);
  const is = "is" in asked ? asked.is : "unsaid";
  outsidersOf(host, OUTSIDE).told(member, is);
  if ("is" in asked) {
    GUEST_UNSAID.delete(host.kept);
    return is;
  }
  const { why } = asked;
  if (GUEST_UNSAID.get(host.kept) !== why) {
    GUEST_UNSAID.set(host.kept, why);
    host.log(
      `the slack wake source could not ask whether a member is a guest of the workspace (${why}): it takes each as a full member until the account's token reads users.info`,
    );
  }
  return is;
}

/** The accounts of the agent's own workspaces, asked for whether the console is told the accounts of those at all. */
const besideOf = (heard: Heard, writer: string): WakeAccount[] =>
  heard.own.flatMap((workspace) =>
    workspace === undefined ? [] : [{ workspace, account: heard.member ?? writer }],
  );

/** Every account the console is asked of to say who wrote a message, or none where it is not asked (`standsOf`). */
function askedOfWriter(heard: Heard): WakeAccount[] {
  const account = heard.user === undefined ? undefined : accountOf(heard.from, heard.home);
  return account === undefined ? [] : [account, ...besideOf(heard, account.account)];
}

/**
 * Who a writer is to the agent, for whether their word wakes it at once (ADR-0354). What the
 * console says first (`consoleStands`): a supervisor, a member, or nothing, where it is told the
 * accounts of neither the writer's workspace nor the agent's own, which wakes as it always did.
 * Of an account the console knows nobody for, the messenger says the rest: one of another
 * workspace than the agent's own, and a guest of its own (`isOf`), is outside; anyone else is
 * of the workspace, an app of it among them, and wakes at once. An app that posts in nobody's name is nobody the console
 * can say anything of, and wakes as it did, but for one of another organization in a channel
 * shared with it (`appElsewhere`), which is outside as a person of that organization is.
 * Where the console did not answer, that is said apart (`unanswered`): it wakes as well, and
 * the account's word leaves nothing of it. Remembered for a while, so that a writer's next
 * message asks nothing.
 */
async function standsOf(
  host: WakeHost,
  heard: Heard,
  outside: Outsiders,
  until: AbortSignal,
): Promise<WriterStands> {
  const writer = outsideWriter(heard);
  if (writer === undefined) {
    return "unknown";
  }
  if (heard.user === undefined) {
    return "outsider";
  }
  const was = outside.stood(writer);
  if (was !== undefined) {
    return was;
  }
  if (until.aborted) {
    return "unanswered";
  }
  const account = accountOf(heard.from, heard.home);
  const own = heard.own.filter((one) => one !== undefined);
  const said = await consoleStands(
    host,
    account === undefined ? [] : [account],
    besideOf(heard, writer),
    until,
  );
  const other = said === "elsewhere" || said === "unasked";
  if (said !== "stranger" && !other) {
    outside.stands(writer, said);
    return said;
  }
  const theirs = teamOf(heard.from);
  const elsewhere = theirs !== undefined && own.length > 0 && !own.includes(theirs);
  // What the messenger did not say is asked again soon: a guest is not a full member for long.
  const is = elsewhere ? "guest" : await isOf(host, writer, until);
  // A full member of the workspace is one whatever another console says of them (ADR-0394): of a
  // guest or an account of another workspace, that they are a member there says more. One that
  // did not say is asked again soon.
  const stands: WriterStands =
    is !== "guest" ? "colleague" : said === "elsewhere" ? "elsewhere" : "outsider";
  outside.stands(writer, stands, is !== "unsaid" && !(stands === "outsider" && other));
  return stands;
}

/**
 * How a message said to the agent is taken (ADR-0354), by who wrote it and what the account
 * said of them: it wakes, at once or once its writer is done; it is held for the hand-over of
 * what outsiders wrote; or it is left, with a count. A host that says no moment hands nothing
 * over, so everything wakes there as it did. Who wrote is asked within one wait of its own,
 * whatever waits behind this message: a writer nothing is known of would wake at once. `found`
 * says how a read hands it on, where one found it.
 */
async function takenOf(
  host: WakeHost,
  heard: Heard,
  reading: AbortSignal,
  found: OutsiderRead = {},
): Promise<OutsiderTaken> {
  const writer = outsideWriter(heard);
  if (writer === undefined || host.now === undefined) {
    return "wake";
  }
  const outside = outsidersOf(host, OUTSIDE);
  const stands = await within(host, patientOf(reading), (until) =>
    standsOf(host, heard, outside, until),
  );
  const where = heard.direct
    ? `the direct conversation ${heard.channel}`
    : heard.group
      ? `the group conversation ${heard.channel}`
      : `the thread ${heard.thread ?? heard.ts} of the channel ${heard.channel}`;
  const from = writerOf(heard.from, heard.own);
  return outside.take({
    writer,
    place: outsidePlace(heard),
    message: heard.ts,
    stands,
    waits: heard.waits,
    direct: heard.direct,
    // Of a channel the messenger says is shared with another organization its line says so itself.
    channel: heard.direct || heard.home === undefined ? undefined : heard.channel,
    app: heard.from.bot_id !== undefined,
    who:
      stands === "outsider" && from.is === "foreign"
        ? from
        : writerOf(heard.from, heard.own, () => withSlack(writerBy(stands), outside.is(writer))),
    where,
    words: heard.words,
    ...found,
  });
}

/**
 * Of what a read found said to the agent in a place and a wake is owed still, the one that
 * wakes, by who wrote each (`wakesAmong`).
 */
const slackWakesAmong = (
  host: WakeHost,
  ones: readonly Heard[],
  reading: AbortSignal,
  quiet: OutsideQuiet,
  gap?: OutsideGap,
  behind?: boolean,
): Promise<OutsideWakes<Heard> | undefined> =>
  wakesAmong(
    host,
    OUTSIDE,
    ones,
    (heard) => ({
      writer: outsideWriter(heard),
      place: outsidePlace(heard),
      within: `${heard.channel}${heard.thread === undefined ? "" : `:${heard.thread}`}`,
      message: heard.ts,
      waits: heard.waits,
      whole: heard.words !== undefined,
      name: carriedAs(heard.channel, heard.ts),
      accounts: () => askedOfWriter(heard),
    }),
    (heard, found) => takenOf(host, heard, reading, found),
    quiet,
    { signal: reading, gap, behind },
  );

/**
 * The command that sends an answer to what a wake carried (ADR-0192): to the thread of a message
 * of a channel, and to a group conversation or a direct one itself where the message began no
 * thread; with the moment of the message that woke, but in a direct conversation, where nobody
 * else answers and nothing is checked.
 */
const sayWith = (heard: Pick<Heard, "channel" | "thread" | "ts" | "group" | "direct">): string => {
  const thread = heard.thread ?? (heard.group || heard.direct ? undefined : heard.ts);
  return lineToRun(
    `console agent say slack:${heard.channel}${thread === undefined ? "" : `:${thread}`}${heard.direct ? "" : ` --seen ${heard.ts}`}`,
  );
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
  const { own, who } = await whoReads(host, token, latest, options.signal);
  const most = options.most ?? SLACK_MESSAGE_MOST;
  // The newest first, for as long as there is room: the oldest are what is left out.
  const shown: WakePart[][] = [];
  let length = 0;
  for (const message of latest.toReversed()) {
    const carried = carriedOf(saidOf(message), most);
    const parts: WakePart[] = [
      {
        says: `${stretchOf(Math.max(0, now - secondsOf(message.ts)))} ago, from ${writerOf(message, own, who).says}, the message ${message.ts}${
          carried.length > most ? cutSaid(most, carried.length, options.most === undefined) : ""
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
  const further = furtherThan(limit, SLACK_READ_DEFAULT, SLACK_READ_MOST);
  const rest =
    thread !== undefined && read.more
      ? // A thread that goes on past what was read is said so: its latest are not these.
        "; the thread is longer than a read takes, and goes on after these"
      : more
        ? `; more was said before${further === undefined ? "" : `: ${(options.line ?? asItIs)(readWith(channel, thread, after, further, options.most === undefined))}`}`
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
  /**
   * The account's own message, where whoever takes remembers when it last wrote in a place:
   * the place as a wake's read keeps it, the moment, and `live`, the place as what outsiders
   * write is kept by it (`outsidePlace`) with whether the account's word lets go of what
   * waited there, which it does in a direct conversation and in a thread.
   */
  readonly own?: (
    place: string,
    moment: string,
    live: { readonly place: string; readonly lets: boolean },
  ) => void;
}

/**
 * What an event means, handed to whoever takes it, in the one order of the source's rules: the
 * account's own message, which wakes nobody and has it follow the thread it wrote in; that it
 * was added to a channel; what is said to it; and everything else written where it is a member,
 * which is gathered unless the account left its conversation out (ADR-0216). An event the
 * socket brought and a message a read found (`read`), of a gap (ADR-0325) or a gather's, meet
 * these, and nothing else: the one difference is since when a thread must have been followed
 * for a reply a read found to be said to the account (`heardOf`).
 */
function meet(
  host: Pick<WakeHost, "kept" | "listens">,
  payload: unknown,
  to: Takes,
  read = false,
): void {
  const mine = ownOf(payload);
  if (mine !== undefined) {
    to.own?.(
      broughtOf({
        channel: mine.channel,
        thread: mine.thread === mine.ts ? undefined : mine.thread,
      }),
      mine.ts,
      {
        place: outsidePlace({
          channel: mine.channel,
          thread: mine.thread === mine.ts ? undefined : mine.thread,
          ts: mine.ts,
          direct: mine.direct,
          group: mine.group,
        }),
        lets: mine.direct || mine.thread !== mine.ts,
      },
    );
    if (!mine.direct) {
      follow(host.kept, host.listens(), mine.channel, mine.thread, mine.ts);
      return;
    }
  }
  const joined = joinedOf(payload);
  if (joined !== undefined) {
    to.join(joined);
    return;
  }
  const hears = hearsOf(host.listens(), host.kept);
  const heard = heardOf(payload, hears, read);
  if (heard !== undefined) {
    // Named in a thread, the account follows it, whether this wake goes up or not.
    if (heard.follows !== undefined) {
      follow(host.kept, host.listens(), heard.channel, heard.follows, heard.ts);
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
 * Where the messenger limits requests (`429`), that stands beside the answer (`limited`),
 * with for how long it says to wait (`heldFor`): the status is read before the body, so a limit
 * is one whatever its body reads as. With the answer, how far the messenger's clock is ahead of
 * the machine's, where the answer says its moment and the host says one (`clockAheadOf`), and
 * whether the two are further apart than a read corrects for (`clocksApart`).
 */
async function callOf(
  host: Pick<WakeHost, "fetch" | "now">,
  token: string,
  url: string,
  body: Readonly<Record<string, string>>,
  until: AbortSignal,
): Promise<
  | {
      readonly ok: true;
      readonly answer: unknown;
      readonly limited?: { readonly after: number | undefined } | undefined;
      readonly ahead?: number | undefined;
      readonly apart?: boolean | undefined;
    }
  | { readonly ok: false; why: string }
> {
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
        .then(async (one) => {
          const limited = one.status === 429 ? { after: heldFor(one) } : undefined;
          return {
            answer:
              limited === undefined
                ? await one.json()
                : await one.json().catch((): undefined => undefined),
            limited,
            ahead: host.now === undefined ? undefined : clockAheadOf(one.headers, host.now()),
            apart: host.now !== undefined && clocksApart(one.headers, host.now()),
          };
        }),
    );
    return answered === ENDED ? { ok: false, why: endedBy(until) } : { ok: true, ...answered };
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

/**
 * Who wrote (`whoSaid`), for what the account's own command shows, and the agent's own workspace
 * and organization, by which a line says that somebody is of another one: a wake that said who
 * wrote is not told otherwise by the conversation it came from (ADR-0373). That command runs
 * apart from the runner and reaches nothing the runner remembers, so the messenger is asked
 * here, and whose the token is besides (`own`), where the caller has not asked it and a message
 * says of which workspace its writer is.
 */
async function whoReads(
  host: Pick<WakeHost, "fetch" | "writers">,
  token: string,
  messages: readonly Written[],
  until: AbortSignal,
  own?: Beside["own"],
): Promise<{ readonly own: Beside["own"]; readonly who: Who }> {
  if (messages.length === 0) {
    return { own: [], who: NOBODY };
  }
  const [writers, beside] = await Promise.all([
    writersOf(
      host,
      messages.map((message) => accountOf(message)),
      until,
    ),
    own ??
      (messages.some((message) => teamOf(message) !== undefined)
        ? ownAsked(host, token, until)
        : []),
  ]);
  const who = await whoSaid(
    writers,
    messages,
    { own: beside },
    until,
    () => undefined,
    async (writer) => {
      const asked = await isAsked(host, token, writer, until);
      return "is" in asked ? asked.is : "unsaid";
    },
  );
  return { own: beside, who };
}

/** The workspace and the organization the member of a token is of, as the messenger answers it, or neither. */
async function ownAsked(
  host: Pick<WakeHost, "fetch">,
  token: string,
  until: AbortSignal,
): Promise<Beside["own"]> {
  const asked = await callOf(host, token, WHOAMI_URL, {}, until);
  const me = asked.ok ? whoamiSchema.safeParse(asked.answer) : undefined;
  return me?.success === true && me.data.ok ? workspacesOf(me.data) : [];
}

/** The workspace and the organization of an answer to whose a token is. */
const workspacesOf = (me: z.infer<typeof whoamiSchema>): readonly (string | undefined)[] => [
  workspaceOf(me.team_id),
  workspaceOf(me.enterprise_id),
];

/** What the messenger answers of one conversation: whether it is direct, with whom, and whether they are of another organization. */
const INFO_URL = "https://slack.com/api/conversations.info";
const infoSchema = z.object({
  ok: z.literal(true),
  channel: z.object({
    id,
    is_im: z.literal(true),
    user: id,
    is_ext_shared: z.optional(z.unknown()),
  }),
});

/** The one member at the other end of a direct conversation, by the account's workspace and its organization (`WakeSource.onlyReader`). */
async function onlyReaderOf(
  host: Pick<WakeHost, "secret" | "fetch">,
  where: string,
  until: AbortSignal,
): Promise<readonly WakeAccount[]> {
  const channel = NAMED.exec(where)?.[1];
  const token = channel === undefined ? undefined : await host.secret(SLACK_USER_TOKEN);
  if (channel === undefined || token === undefined) {
    return [];
  }
  const [own, asked] = await Promise.all([
    ownAsked(host, token, until),
    askedOf(host, token, INFO_URL, { channel }, until),
  ]);
  const read = asked.ok ? infoSchema.safeParse(asked.answer) : undefined;
  const direct = read?.success === true ? read.data.channel : undefined;
  return direct?.id !== channel || (direct.is_ext_shared ?? false) !== false
    ? []
    : own.flatMap((workspace) =>
        workspace === undefined ? [] : [{ workspace, account: direct.user }],
      );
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
  host: Pick<WakeHost, "fetch" | "writers">,
  token: string,
  messages: readonly HeardMessage[],
  leads: (shown: number) => string,
  now: number,
  until: AbortSignal,
  own: Beside["own"],
): Promise<WakePart[]> {
  const latest = messages.slice(-MAX_SINCE);
  const { who } = await whoReads(host, token, latest, until, own);
  const seconds = Math.floor(now / 1000);
  return [
    { says: leads(latest.length) },
    ...latest.flatMap((message) => {
      const carried = carriedOf(saidOf(message), MAX_BEFORE_MOST);
      return [
        {
          says: `${stretchOf(Math.max(0, seconds - secondsOf(message.ts)))} ago, from ${writerOf(message, own, who).says}, the message ${message.ts}${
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
  let beside: Beside["own"] = [];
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
    beside = workspacesOf(me.data);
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
          token,
          since.others,
          (shown) =>
            `Not sent: since the message ${seen}, ${count === 1 ? "another wrote 1 message" : `others wrote ${count} messages`} ${placeSaid(place)} at Slack${shown < count ? `, of which the last ${shown} follow` : ""}${shown > 1 ? ", the oldest first" : ""}${shown < count ? `, and the rest with ${(options.line ?? asItIs)(readWith(channel, place.thread, seen))}` : ""}. A line that begins with > is what someone wrote`,
          options.now,
          until,
          beside,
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
      token,
      crossed.others,
      (shown) =>
        `While it was sent, ${count === 1 ? "another wrote 1 message" : `others wrote ${count} messages`} ${placeSaid(place)}${shown < count ? `, of which the last ${shown} follow` : ""}${shown > 1 ? ", the oldest first" : ""}: yours crossed ${count === 1 ? "it" : "them"}. A line that begins with > is what someone wrote`,
      options.now,
      until,
      beside,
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

/**
 * Why a read failed for now, and may not the next time: its conversation stays noted, and a
 * read of a gap asks again in its next pass. Among them what the messenger answers where
 * nothing of the request is wrong (`SLACK_PASSING`), which is no refusal of anything.
 */
const READ_LATER: readonly string[] = [
  "failed",
  "no_answer",
  "ratelimited",
  "stopped",
  "too_many_waiting",
  ...SLACK_PASSING,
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
  const { cut, part } = gatheredWords(words);
  const replies = countOf(message.reply_count, 9999);
  const answered =
    replies === 0 ? "" : `, with ${replies} ${replies === 1 ? "reply" : "replies"} under it`;
  const by = writerOf(message, place.own, who);
  return [
    lineBy(
      OUTSIDE,
      by,
      `${stretchOf(Math.max(0, place.now - secondsOf(message.ts)))} ago, from ${by.says}, the message ${message.ts}${answered}${cut}`,
    ),
    part,
  ];
}

/** A conversation as a gathered wake says it: with its messages, or in the one line that names it where they do not fit. */
interface GatheredPlace extends Gathered {
  readonly channel: string;
  /** The moment of the latest message read there: as far as this wake brings the agent the conversation. */
  readonly upTo: string;
  /** The moments of the messages it carries where it is said whole. */
  readonly carried: readonly string[];
  /** Whether nothing said whose the token is, so that what was said to the account there could not be told from the rest. */
  readonly unjudged: boolean;
}

/** Whose a token is, as an event names the installation it was delivered for: the member, and its workspace and organization. */
interface Installed {
  readonly member: string;
  readonly team: string | undefined;
  readonly enterprise: string | undefined;
}

/**
 * How far the messenger's clock is ahead of the machine's, in milliseconds, by the last answer
 * that said whose a token is (`installedOf`): asked by every read of a gap before it reads, so
 * that a wake says of a gap, and of how long ago its message was written, what the read goes by.
 * By what the source keeps, which is the same map for every run of the source, and nothing
 * where that answer named no moment, or one further off than a read corrects for.
 */
const AHEAD = new WeakMap<object, number>();

/** A moment of the machine's clock by the messenger's, in milliseconds since the epoch, as far as an answer said how the two stand (`AHEAD`): what a moment of the messenger's is held against. */
const slackTime = (host: Pick<WakeHost, "kept">, at: number): number =>
  at + (AHEAD.get(host.kept) ?? 0);

/** Whether the agent's present conversation holds what was written, or brought to it, at a moment of the messenger's: it began no later (`WakeHost.began`). */
const inConversation = (host: Pick<WakeHost, "kept" | "began">, moment: string): boolean =>
  Number(moment) * 1000 >= slackTime(host, host.began?.() ?? 0);

/**
 * From when a message that would have woken the agent is one of the gap being read, in
 * milliseconds since the epoch by the messenger's clock, as the read of the gap goes
 * (`gapSpan`); nothing where no gap is being read.
 */
function gapFrom(host: Pick<WakeHost, "kept" | "now">): number | undefined {
  const since = gapSince(host.kept, host.now?.() ?? 0);
  return since === undefined
    ? undefined
    : gapSpan({ since, stood: since }, AHEAD.get(host.kept)).from;
}

/** Whose a token is, as the messenger answers, with how far its clock is ahead of the machine's where the answer says (`AHEAD`), and whether the two are further apart than a read corrects for (`callOf`); or why it does not say. */
async function installedOf(
  host: Pick<WakeHost, "fetch" | "now" | "kept">,
  token: string,
  until: AbortSignal,
): Promise<
  | ({ readonly ok: true; readonly ahead: number | undefined; readonly apart: boolean } & Installed)
  | Unread
> {
  const asked = await callOf(host, token, WHOAMI_URL, {}, until);
  if (!asked.ok) {
    return asked;
  }
  if (asked.limited !== undefined) {
    return { ok: false, why: "ratelimited", after: asked.limited.after };
  }
  const me = whoamiSchema.safeParse(asked.answer);
  if (!me.success) {
    return { ok: false, why: "unreadable" };
  }
  if (!me.data.ok || me.data.user_id === undefined) {
    return { ok: false, why: me.data.ok ? "unreadable" : whyOf(me.data.error) };
  }
  if (asked.ahead === undefined) {
    AHEAD.delete(host.kept);
  } else {
    AHEAD.set(host.kept, asked.ahead);
  }
  return {
    ok: true,
    member: me.data.user_id,
    team: workspaceOf(me.data.team_id),
    enterprise: workspaceOf(me.data.enterprise_id),
    ahead: asked.ahead,
    apart: asked.apart === true,
  };
}

/** What else reads the messenger beside a gather, which it asks before it reads a conversation and before it raises what a read found said to the agent. */
interface Among {
  /** Whether a read after a gap still owes a place of the conversation its wake (ADR-0325). */
  readonly owed: (channel: string) => boolean;
  /** Whether a wake of the message is on its way from the connection, heard and not yet raised. */
  readonly awaited: (channel: string, ts: string) => boolean;
  /** What the console did not take of what the connection heard in a place (`heldThere`). */
  readonly held: (place: string) => readonly string[];
  readonly ends: readonly string[];
}

/**
 * What a gathering remembers from one hand-over to the next, in memory and for as long as the
 * runner goes (`gatherHeldOf`): what it judged said to the agent in a place and did not get
 * raised (`HeldBack`), and when the account last wrote in one. For how many hand-overs in a row
 * a conversation answered an error of the messenger's own that passes is remembered beside it,
 * as every source remembers it (`gatherCount`).
 */
interface GatherHeld {
  readonly unread: Map<string, HeldBack>;
  /**
   * When the account last wrote in a place, as the connection heard it (`Takes.own`): a gather
   * reads a channel's history, where the account's reply in a thread does not stand, so what
   * was said to it in that thread before its own word is let go by this.
   */
  readonly own: Map<string, string>;
}

/** By what the source keeps, which a runner hands every run of the source as the same map. */
const GATHER_HELD = new WeakMap<object, GatherHeld>();

/**
 * What a gathering holds for this runner: one for all the runs of the source, so that a
 * connection which breaks between two hand-overs, and the run that ends with it, costs no wake
 * held back. A runner started again holds nothing.
 */
function gatherHeldOf(kept: object): GatherHeld {
  const was = GATHER_HELD.get(kept);
  if (was !== undefined) {
    return was;
  }
  const held: GatherHeld = { unread: new Map(), own: new Map() };
  GATHER_HELD.set(kept, held);
  return held;
}

/**
 * What a hand-over judged said to the agent in a place so as to wake it, and did not get raised
 * (ADR-0325): the messages, as many and with as much of each as a read holds (`saidLatest`), and
 * the moments of all of them, which the wake raised later marks or counts by. Held in memory because
 * a wake of the conversation meanwhile, from the connection or of another place of it, brings
 * the agent past them, and the next read of the conversation begins after them. `unread` where
 * the wake's own read of what was said before failed for now (`Told.patient`): the next
 * hand-over raises it as it stands. Otherwise the console did not take the wake, or the
 * hand-over ended before its turn.
 */
interface HeldBack {
  readonly ones: readonly Heard[];
  readonly said: readonly string[];
  readonly unread: boolean;
}

/** How many places a gathering remembers so, the latest. */
export const SLACK_GATHER_HELD = 200;

/** Remembers a name as the latest, and lets go of the oldest past the most. */
function heldLatest<Value>(
  held: Map<string, Value>,
  name: string,
  value: Value,
  most = SLACK_GATHER_HELD,
): void {
  held.delete(name);
  held.set(name, value);
  for (const oldest of [...held.keys()].slice(0, Math.max(0, held.size - most))) {
    held.delete(oldest);
  }
}

/**
 * Hands over what was gathered (ADR-0216): one wake for every conversation in which something
 * was written that woke nobody, each read with the member's own token from the last message a
 * wake brought the agent from there, or where its conversation holds none from the oldest
 * message noted, or from the beginning of a gap that is still to be read, if that is earlier.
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
 * carried again. Nor is what a read answers that would have woken the agent at once
 * (ADR-0325), which was said to it and whose event never came, or came to a wake the console
 * did not take: it is left out, and raised first as a message of a gap is, one wake a place,
 * with the line that says it comes late where it was written a minute ago or longer (`raiseOf`,
 * `LATE_FROM_MS`). The wake is for the latest such message there that is owed one: not one that
 * woke already, nor one whose wake is on its way from the connection. Where the console does
 * not take one, nothing is handed over this time and every note stays; where its own read of
 * what was said before failed for now, it is not raised this time and its conversation alone is
 * not handed over. Either way what was judged said to the agent there is held (`HeldBack`), and
 * the next hand-over raises it from that, whether or not a read finds it then and whatever was
 * brought from its conversation meanwhile: one wake for the latest that is owed still, a later
 * message a read found there among them, not patient a second time. A conversation in which a
 * read after a gap still owes a place its wake is not read at all until that read is through
 * (`Among`). Once the console took the wake, the moment of the latest message read is kept for
 * each conversation, and each message carried, as a wake of a message keeps them, and the
 * conversation is noted no more, unless something was noted there while it was read and after
 * what was read (`meanwhile`): it then waits on from the first such message. A read that failed
 * for now leaves its conversation noted for the next time, and where none was answered nothing
 * is raised at all; one the messenger refused is said in the wake, once for the messenger's
 * word, and noted no more, once a wake that says so was taken, until something is written there
 * again. One that answered an error of the messenger's own that passes at `MAX_GATHER_PASSING`
 * hand-overs in a row is said once too, as a conversation that could not be read, and its note
 * stays: it is read on, after the others and with nothing said, until a read of it is answered
 * or refused, so that nothing written there meanwhile is lost. A conversation neither read nor
 * named waits for the next interval. Where the account keeps no
 * token to read with, nothing is gathered at all, and the agent is told so once.
 */
async function raiseGathered(
  host: WakeHost,
  seen: ReadonlyMap<string, Noted>,
  meanwhile: NotedMeanwhile,
  now: number,
  reading: AbortSignal,
  among: Among = { owed: () => false, awaited: () => false, held: () => [], ends: [] },
  again: GatherHeld = { unread: new Map(), own: new Map() },
): Promise<void> {
  const hears = hearsOf(host.listens(), host.kept);
  // What a read answers that would have woken the agent at once is no news (ADR-0325): it was
  // said to the agent. It is left out of what is gathered and raised as a message of a gap is,
  // one wake a place, the latest, which carries what was said before it: where nothing woke
  // for it, and no wake of it is on its way from the connection.
  const said = saidLatest<Heard>(
    before,
    (one) => toldAlready(host.kept, one),
    outsideWriter,
    bareOf,
  );
  const tell = (heard: Heard): void => said.said(broughtOf(heard), heard.ts, heard, heard.waits);
  // What the hand-over before this one judged said to the agent and did not get raised is told
  // again from what was held of it, whether or not a read of this time finds it.
  for (const held of again.unread.values()) {
    for (const one of held.ones) {
      tell(one);
    }
  }
  // Whether a wake is owed a message still: nothing woke for it, and none is on its way.
  const owed = (one: Heard): boolean =>
    !toldAlready(host.kept, one) && !among.awaited(one.channel, one.ts);
  /** The conversations a place of which came back unread this time: not handed over. */
  const waiting = new Set<string>();
  /** When the account last wrote in a place, as far as this hand-over knows. */
  const wrote = new Map<string, string>();
  const mine = (place: string, moment: string): void => {
    said.own(place, moment);
    const was = wrote.get(place);
    wrote.set(place, was !== undefined && before(moment, was) ? was : moment);
  };
  /**
   * The moments of all that was judged said to the agent in a place so as to wake it, by the
   * hand-over that held something back there and by this one, and none of before the
   * account's own last message there.
   */
  const saidIn = (place: string): string[] => {
    const since = wrote.get(place);
    return [...new Set([...(again.unread.get(place)?.said ?? []), ...said.woke(place)])]
      .filter((moment) => since === undefined || !before(moment, since))
      .slice(-GAP_SAID);
  };
  /** Holds what was judged said to the agent in a place for the next hand-over, each by who wrote it. */
  const hold = (place: string, unread: boolean): void => {
    const ones = said.owed(place, () => true);
    if (ones.length > 0) {
      heldLatest(again.unread, place, { ones, said: saidIn(place), unread });
    }
  };
  /**
   * Raises the one wake of each place something was said to the agent in, and answers whether
   * the hand-over goes on: not where the console did not take one.
   */
  const raiseSaid = async (): Promise<boolean> => {
    // Where the account wrote since, as the connection heard it: what stands before that is
    // let go, as before a message of its own that a read finds.
    for (const [place, moment] of again.own) {
      mine(place, moment);
    }
    const places = said.places();
    /** The places a wake went up of in this hand-over, and that are looked at once more. */
    const twice = new Set<string>();
    for (const [index, place] of places.entries()) {
      // The latest there that is owed one: where the latest woke already, or is on its way, an
      // earlier one that nothing woke for is not lost behind it.
      const latest = said.of(place, owed);
      if (latest === undefined || latest.waits) {
        // Nothing is owed there: it woke meanwhile, is on its way, or the account wrote since.
        again.unread.delete(place);
        continue;
      }
      // Each owed one there is taken by who wrote it, and the latest that wakes is raised.
      const taken = await slackWakesAmong(
        host,
        said.owed(place, owed),
        reading,
        new Map(),
        undefined,
        twice.has(place),
      );
      const heard =
        taken !== undefined ? taken.wakes : latest.words === undefined ? undefined : latest;
      if (heard === undefined) {
        // Held for the hand-over of what outsiders wrote, or left by the account's word.
        again.unread.delete(place);
        continue;
      }
      const written = Math.round(Number(heard.ts) * 1000);
      const late = slackTime(host, host.now?.() ?? now) - written >= LATE_FROM_MS;
      // Whoever wrote sees that the agent has the message now, as with an event's (ADR-0170).
      const over = host.heard?.();
      let has: boolean | "unread";
      try {
        has = await raiseOf(host, late ? lateOf(host, heard, false) : heard, reading, {
          said: saidIn(place),
          held: among.held(place),
          ends: among.ends,
          // Patient once: a read of what was said before that failed the last time too does
          // not hold the wake back again.
          patient: again.unread.get(place)?.unread !== true,
        });
      } finally {
        over?.();
      }
      if (has === "unread") {
        // What was said before it could not be read for now: held, and raised the next time as
        // it stands. Its conversation is not handed over this time; the others go.
        hold(place, true);
        waiting.add(heard.channel);
        continue;
      }
      if (!has) {
        // The console did not take it: nothing is handed over and every note stays. What was
        // judged said to the agent, there and in the places after it, is held for the next
        // time, since a wake from the connection may bring the agent past it meanwhile.
        for (const rest of places.slice(index)) {
          const one = said.of(rest, owed);
          if (one !== undefined && !one.waits) {
            hold(rest, again.unread.get(rest)?.unread === true);
          }
        }
        return false;
      }
      again.unread.delete(place);
      if (taken?.again !== undefined) {
        twice.add(place);
        places.splice(index + 1, 0, place);
      }
    }
    return true;
  };
  const noted: { readonly channel: string; readonly since: string }[] = [];
  /** Noted no more, though nothing was read. */
  const unnoted = (channel: string): void => {
    host.kept.delete(freshAs(channel));
    if (saidToFail(host.kept, channel)) {
      host.kept.delete(refusedAs(channel));
    }
  };
  for (const [name, since] of [...host.kept]) {
    if (!KEPT_FRESH.test(name)) {
      continue;
    }
    const channel = name.slice("fresh:".length);
    // Left out by the account's word since it was noted: read no more.
    if (hears.leftOut(channel)) {
      unnoted(channel);
    } else if (!among.owed(channel)) {
      // A read after a gap that owes a place there its wake still has the conversation first
      // (ADR-0325): it is not read here, and its note stays.
      noted.push({ channel, since });
    }
  }
  if (noted.length === 0) {
    // Nothing waits to be read: what the last hand-over held back is raised all the same.
    await raiseSaid();
    return;
  }
  const token = await host.secret(SLACK_USER_TOKEN);
  if (token === undefined) {
    // So is it with no token to read with: a wake goes as it stands.
    await raiseSaid();
    for (const one of noted) {
      unnoted(one.channel);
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
  // One the agent was told of as answering errors that pass is read on until a read of it is
  // answered, after the others and in no other's place, and named no more. Of several, the one
  // read longest ago is first, whose word stands first among what is kept.
  const others = noted.filter((one) => !saidToFail(host.kept, one.channel));
  const words = [...host.kept.keys()].filter((name) => KEPT_REFUSED.test(name));
  const turnOf = (one: { readonly channel: string }): number =>
    words.indexOf(refusedAs(one.channel));
  const failing = noted
    .filter((one) => saidToFail(host.kept, one.channel))
    .sort((one, other) => turnOf(one) - turnOf(other));
  const asked = [...others, ...failing].slice(0, MAX_GATHER_READ);
  const unread = others.slice(MAX_GATHER_READ);
  // From the moment a conversation's read is asked until the hand-over is through, what is
  // noted there is remembered: whoever asks for a hand-over lets go of it all after.
  for (const one of asked) {
    meanwhile.set(one.channel, []);
  }
  const held = (moment: string): boolean => inConversation(host, moment);
  // What a gap holds that is still to be read stands before what was noted since: this read
  // brings the agent past it, and the read of the gap then notes none of it.
  const gap = gapFrom(host);
  const readsFrom = (noted: string): string =>
    gap !== undefined && before(momentAt(gap), noted) ? momentAt(gap) : noted;
  const [whose, reads] = await within(host, reading, async (until) => {
    // Whose the token is, where no event of this run said it: the account's own messages are
    // told by it, in a conversation a runner before this one noted.
    const known = asked.every((one) => seen.get(one.channel)?.member !== undefined);
    return Promise.all([
      known ? undefined : installedOf(host, token, until),
      Promise.all(
        asked.map(async (one) => {
          const mark = host.kept.get(broughtOf({ channel: one.channel, thread: undefined }));
          const upTo = mark !== undefined && held(mark) ? mark : undefined;
          const read = await conversationOf(
            host,
            token,
            one.channel,
            upTo === undefined
              ? { limit: READ_MESSAGES, from: readsFrom(one.since) }
              : { limit: READ_MESSAGES, after: upTo },
            until,
          ).catch((): Read => ({ ok: false, why: "failed" }));
          return { ...one, read, found: upTo !== undefined };
        }),
      ),
    ]);
  });
  // A conversation that answers an error of the messenger's own that passes, hand-over after
  // hand-over, is said after so many in a row as one that could not be read, once: from then
  // on, whichever of those errors it answers, nothing is said of it and its note stays.
  const count = gatherCount(host.kept);
  const lasting = new Set<string>();
  for (const one of reads) {
    const told = host.kept.get(refusedAs(one.channel));
    if (one.read.ok || !READ_LATER.includes(one.read.why)) {
      count.anew(one.channel);
    } else if (told !== undefined && saidToFail(host.kept, one.channel)) {
      // Kept once more, behind the words of the others: its turn comes after theirs.
      keep(host.kept, refusedAs(one.channel), told);
    } else if (SLACK_PASSING.includes(one.read.why) && count.passing(one.channel)) {
      lasting.add(one.channel);
    }
  }
  /** Whether a read failed for now, and is asked again the next time. */
  const later = (one: { readonly channel: string; readonly read: Read }): boolean =>
    !one.read.ok && READ_LATER.includes(one.read.why) && !lasting.has(one.channel);
  const me = whose?.ok === true ? whose : undefined;
  const toAgent = new Set<string>();
  for (const one of reads) {
    const about = seen.get(one.channel);
    const member = about?.member ?? me?.member;
    if (!one.read.ok || member === undefined) {
      continue;
    }
    const where: Swept = {
      id: one.channel,
      kind: about?.group === true ? "mpim" : "channel",
      shared:
        about === undefined || (!about.shared && about.home === undefined)
          ? undefined
          : about.shared,
    };
    const installed: Installed = {
      member,
      team: about === undefined ? me?.team : about.own[0],
      enterprise: about === undefined ? me?.enterprise : about.own[1],
    };
    for (const message of one.read.messages) {
      if (message.user !== undefined && message.user === member) {
        const replied =
          message.thread_ts !== undefined && message.thread_ts !== message.ts
            ? message.thread_ts
            : undefined;
        mine(broughtOf({ channel: one.channel, thread: replied }), message.ts);
        continue;
      }
      if (!thereAt(host.kept, one.channel, one.read.moves ?? [], member, message.ts)) {
        // Written while the account was not in the channel: said to nobody there, and news.
        continue;
      }
      meet(
        host,
        eventOf(message, where, installed),
        {
          join: () => undefined,
          note: () => undefined,
          hear: (heard) => {
            tell(heard);
            if (!heard.waits) {
              toAgent.add(markedAs(one.channel, message.ts));
            }
          },
        },
        true,
      );
    }
  }
  // What was said to the agent goes first, a wake a place. No read was answered, with messages
  // or with a refusal: nothing is known of any conversation, nothing is handed over, and
  // every note stays.
  if (!(await raiseSaid()) || reads.every(later)) {
    return;
  }
  const gathered = await within(host, reading, async (until) => {
    const news = reads.flatMap((one) => {
      const latest = one.read.ok ? one.read.messages.at(-1) : undefined;
      if (!one.read.ok || latest === undefined || waiting.has(one.channel)) {
        return [];
      }
      const about = seen.get(one.channel);
      const member = about?.member ?? me?.member;
      const fresh = one.read.messages.filter(
        (message) =>
          !(member !== undefined && message.user === member) &&
          !(held(message.ts) && host.kept.has(carriedAs(one.channel, message.ts))) &&
          !toAgent.has(markedAs(one.channel, message.ts)),
      );
      // A few of them: a person's rather than an app's, and of either the latest.
      const picked = fewOf(fresh, byPerson, inTime);
      return [{ ...one, about, fresh, picked, upTo: latest.ts, more: one.read.more }];
    });
    // Who wrote each, as the console says it (ADR-0164): asked once for each workspace a
    // conversation's own messages are taken to be of, of the messages the wake may carry.
    const homes = [...new Set(news.map((one) => one.about?.home))];
    // The agent's own workspace, as its events name it, or as whose its token is says it.
    const own = news.find((one) => one.about !== undefined)?.about?.own ?? [
      me?.team,
      me?.enterprise,
    ];
    const whos = new Map(
      await Promise.all(
        homes.map(
          async (home) =>
            [
              home,
              await whoOf(
                host,
                news.filter((one) => one.about?.home === home).flatMap((one) => one.picked),
                { own, home },
                until,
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
      const command = readWith(one.channel, undefined, undefined, asksFor(count, SLACK_READ_MOST));
      const here = hereSaid(one.fresh, one.picked, one.more);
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
              { own, now: Math.floor(slackTime(host, now) / 1000) },
              whos.get(one.about?.home) ?? NOBODY,
            ),
          ]),
        ],
        brief: {
          says: `In the ${kind} ${one.channel}, ${counted}${since}, none of them here. Read there: ${command}`,
        },
        upTo: one.upTo,
        carried: one.picked.map((message) => message.ts),
        unjudged: (one.about?.member ?? me?.member) === undefined,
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
        one.read.ok || later(one)
          ? []
          : [{ channel: one.channel, why: one.read.why, passing: lasting.has(one.channel) }],
      ),
    };
  });
  const inMoments = (moment: string, other: string): number =>
    before(moment, other) ? -1 : before(other, moment) ? 1 : 0;
  /**
   * Brought as far as it was read, and noted no more, unless something was noted there
   * meanwhile that was not read: the conversation then waits on from the first such message.
   */
  const settle = (those: readonly { readonly channel: string; readonly upTo: string }[]): void => {
    for (const one of those) {
      const place = broughtOf({ channel: one.channel, thread: undefined });
      const was = host.kept.get(place);
      keep(host.kept, place, was !== undefined && before(one.upTo, was) ? was : one.upTo);
      const next = firstNotedAfter(meanwhile, one.channel, one.upTo, inMoments);
      meanwhile.delete(one.channel);
      if (next === undefined) {
        host.kept.delete(freshAs(one.channel));
      } else {
        keep(host.kept, freshAs(one.channel), next);
      }
    }
  };
  /**
   * Noted no more, where nothing of the conversation was read: unless something was noted
   * there while it was read, which no read of this time holds. It then waits on from the
   * first such message.
   */
  const letGo = (channel: string): void => {
    const next = firstNotedAfter(meanwhile, channel, "0.000000", inMoments);
    meanwhile.delete(channel);
    if (next === undefined) {
      host.kept.delete(freshAs(channel));
    } else {
      keep(host.kept, freshAs(channel), next);
    }
  };
  settle(gathered.nothing);
  for (const one of gathered.empty) {
    letGo(one.channel);
  }
  // Read since it was refused: a refusal after this is said again.
  for (const one of gathered.read) {
    host.kept.delete(refusedAs(one));
  }
  // A refusal is said once, by its reason: written in again, the conversation is read again,
  // and said again only where the messenger answers otherwise. One still to be said keeps its
  // note until a wake that says it is taken: a wake the console did not take says nothing. An
  // error that passes is said once a spell, and keeps its note after it too.
  const refused = gathered.refused.filter(
    (one) => host.kept.get(refusedAs(one.channel)) !== one.why,
  );
  for (const one of gathered.refused) {
    if (!refused.includes(one)) {
      letGo(one.channel);
    }
  }
  if (refused.length > 0) {
    host.log(
      `the slack wake source could not read ${refused.length === 1 ? "a conversation" : `${refused.length} conversations`} it gathers (${[...new Set(refused.map((one) => one.why))].join(", ")})`,
    );
  }
  if (gathered.places.length === 0 && unread.length === 0 && refused.length === 0) {
    return;
  }
  // Where nothing said whose the token is, what was said to the account could not be told
  // from the rest, and the wake does not claim that none of it was.
  const first: WakePart = {
    says: `Gathered from Slack: what was written in conversations you are a member of since you were last handed them, ${
      gathered.places.some((one) => one.unjudged)
        ? "what was said to you by name not told apart from the rest this time. Read it, and answer where it was said to you or your word is needed"
        : "none of which woke you. It is news: read it, and answer only where your word is needed"
    }, in the message's thread: ${lineToRun("console agent say slack:<conversation>:<message> --seen <message>")}`,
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
        )}${unread.length > named.length ? ` and ${unread.length - named.length} more, left for the next` : ""}. Read one: ${readWith("<conversation>", undefined, undefined, SLACK_READ_DEFAULT)}`,
    });
  }
  const named_ = (those: typeof refused): string =>
    those
      .slice(0, MAX_GATHER_NAMED)
      .map((one) => `${one.channel} (${one.why})`)
      .join(", ");
  const denied = refused.filter((one) => !one.passing);
  if (denied.length > 0) {
    rest.push({
      says: `Written in too, and refused to this account's token by the messenger: ${named_(denied)}`,
    });
  }
  const passing = refused.filter((one) => one.passing);
  if (passing.length > 0) {
    rest.push({
      says: `Written in too, and not read, the messenger having answered an error of its own there ${MAX_GATHER_PASSING} times in a row: ${named_(passing)}. Read one: ${readWith("<conversation>", undefined, undefined, SLACK_READ_DEFAULT)}`,
    });
  }
  // The conversations a person wrote in first, whole for as many as fit, and a line for each
  // of the others (`gatheredWithin`).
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
  for (const one of named) {
    host.kept.delete(freshAs(one.channel));
  }
  for (const one of refused) {
    keep(host.kept, refusedAs(one.channel), one.why);
    count.anew(one.channel);
    if (!one.passing) {
      letGo(one.channel);
    }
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

/** Why a read went unanswered, the messenger or the way to it not being there for now: its own passing errors among them. */
const UNANSWERED: readonly string[] = ["failed", "no_answer", ...SLACK_PASSING];

/**
 * The answers by which the messenger says that it does not take the token itself, whatever was
 * asked with it: the token's and not a place's, so that a read of a gap asks nothing more with
 * that token and counts no place as refused for it (`sweepOf`). An answer that says what the
 * token may not do, `missing_scope` say, is none of these: the token is taken.
 */
const TOKEN_REFUSED: readonly string[] = [
  "invalid_auth",
  "not_authed",
  "token_revoked",
  "token_expired",
  "account_inactive",
];

/**
 * The reads of one pass of a sweep, one after another and within the messenger's limit on
 * requests (`gapPaced`). Where the messenger names a wait longer than a pass holds for, whoever
 * paces the passes is told (`limited`).
 */
const pacedOf = (
  host: Pick<WakeHost, "wait">,
  until: AbortSignal,
  limited?: (seconds: number) => void,
): Asks =>
  gapPaced<Unread>(host, until, {
    apart: SLACK_GAP_PACE_MS,
    holds: SLACK_GAP_HOLDS,
    held: SLACK_GAP_HELD_S,
    unanswered: SLACK_GAP_UNANSWERED,
    silent: (why) => UNANSWERED.includes(why),
    unasked: (why) => ({ ok: false, why, unasked: true }),
    ...(limited === undefined ? {} : { limited }),
  });

/**
 * The conversations the member is in, as the messenger lists them a page at a time: each once,
 * however often it is listed, over so many pages and no more, with whether there are more than
 * these. A page the messenger did not answer for is no list: the next pass asks again. One it
 * refuses after the first leaves what was listed before it.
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
      const unread: Unread = !page.ok
        ? page
        : { ok: false, why: parsed?.success === true ? whyOf(parsed.data.error) : "unreadable" };
      // Refused after the first page: what was listed before it stands. Not answered for
      // now, by an error of the messenger's own that passes too: no list, and asked again.
      if (listed.size > 0 && !READ_LATER.includes(unread.why)) {
        break;
      }
      return unread;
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
  isObject(raw) && JOINS.includes(raw.subtype)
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

/** What a sweep held as a pass of it could not ask, and why the runner's line said so (`no_token`, or the messenger's word for a token it does not take): said once for each, until a pass asks again. */
const TOKENLESS = new WeakMap<object, string>();

/**
 * A message that reaches the agent late as its wake says it (ADR-0325): the line after its first
 * says how long ago it was written, by the messenger's clock where it is known (`AHEAD`), and
 * why it comes late where `unheard` says that nothing listened as it was written
 * (`GapTold.unheard`).
 */
const lateOf = (host: Pick<WakeHost, "now" | "kept">, heard: Heard, unheard: boolean): Heard => ({
  ...heard,
  saying: (who, outside) => {
    const [first, ...rest] = heard.saying(who, outside);
    const ago = Math.floor(slackTime(host, host.now?.() ?? 0) / 1000) - secondsOf(heard.ts);
    return first === undefined
      ? rest
      : [first, { says: lateLine(ago, unheard ? "Slack" : undefined) }, ...rest];
  },
});

/** A thread a name of the source's own names, where it names one: what was brought from a thread, and a thread followed. */
const KEPT_BROUGHT_THREAD = /^brought:([A-Z0-9]{1,24}):([0-9]{1,12}\.[0-9]{1,9})$/;
const KEPT_FOLLOWED_THREAD = /^followed:([A-Z0-9]{1,24}):([0-9]{1,12}\.[0-9]{1,9})$/;

/**
 * How a sweep stands after a pass (ADR-0325), held in memory from one run of the source to its
 * next (`gapWatch`): what the next pass goes on from, so that nothing read is read again and
 * one wake a place holds for the whole sweep. A place is named as the source keeps what a wake
 * brought from it (`broughtOf`).
 */
interface SlackLeft {
  /**
   * Whose the token is and the conversations of this sweep, as the messenger listed them once;
   * nothing while no pass could list them. With them, the token they were asked with, held in
   * memory and nowhere else, since what a sweep holds is the member's it was read as, and for
   * no longer than the account keeps one: a pass that finds none lets it go, so that the pass
   * which finds one again asks whose it is, as for a token changed. And how far the
   * messenger's clock was ahead of the machine's as it said whose the token is
   * (`clockAheadOf`), nothing where its answer named no moment.
   */
  listed:
    | {
        readonly me: Installed;
        readonly token: string | undefined;
        readonly ahead: number | undefined;
        readonly conversations: readonly Swept[];
        readonly known: ReadonlyMap<string, Swept>;
      }
    | undefined;
  /** The places read, and those the messenger refused: no pass reads one again. */
  readonly done: Set<string>;
  /** The threads taken among those one sweep reads, and those past that. */
  readonly threads: Set<string>;
  readonly past: Set<string>;
  /**
   * The threads the conversations read named: those begun in the gap that have answers, and
   * those a reply of which was sent to the conversation too, where what is said there is said
   * to the agent by then.
   */
  readonly found: { readonly where: Swept; readonly thread: string }[];
  /** Who joined the conversations read and left them in the gap, as their pages show (`thereAt`): by conversation. */
  readonly moves: Map<string, readonly Move[]>;
  /** What was said to the agent, by place (`saidLatest`), and the places that are owed no wake any more: raised, or nothing to raise. */
  readonly places: ReturnType<typeof saidLatest<Heard>>;
  readonly handed: Set<string>;
  /** The messages it raised no wake for by who wrote them (ADR-0354), each by its name: what the runner's line counts. */
  readonly quiet: OutsideQuiet;
  /** The places it was told of from what a run heard and the console did not take (`heardInto`): their wake waits for no read of the sweep's. */
  readonly heard: Set<string>;
  /** The joinings read in the gap that the agent is still to be told, by channel. */
  readonly joined: Map<string, Joined>;
  /** What the runner's line says, in counts. */
  readonly counts: {
    conversations: number;
    threads: number;
    raised: number;
    /** Places of which there was more than a sweep reads of one. */
    longer: number;
    /** Conversations past what one sweep reads, and whether there are more than it lists. */
    past: number;
    more: boolean;
    /** Places refused, by the messenger's word. */
    readonly refused: Map<string, number>;
  };
  /**
   * The places a pass asked and was not answered for, for now (`READ_LATER`): why, by the short
   * name of the last answer, which the last line says in counts, and how many times the
   * messenger or the way to it was not there (`UNANSWERED`). A place it was not there for is
   * asked after the others by the next pass, since so many such answers in a row end a pass.
   */
  readonly lasting: Map<string, { readonly times: number; readonly why: string }>;
  /**
   * Whether the read is for wakes the console did not take alone, each of something this run of
   * the source heard (`GapPass.missed`, `Unraised`): nothing is listed and nothing read.
   */
  only: boolean;
  /**
   * The token the messenger answered that it does not take, and its word for that
   * (`TOKEN_REFUSED`), in memory and nowhere else: a pass that finds the account keeping that
   * one still asks nothing with it, and one that finds another goes on as for a token changed.
   */
  barred: { readonly token: string; readonly why: string } | undefined;
}

/** A sweep that holds nothing yet. */
const leftAnew = (kept: ReadonlyMap<string, string>): SlackLeft => ({
  listed: undefined,
  done: new Set(),
  threads: new Set(),
  past: new Set(),
  found: [],
  moves: new Map(),
  places: saidLatest<Heard>(before, (one) => toldAlready(kept, one), outsideWriter, bareOf),
  handed: new Set(),
  quiet: new Map(),
  heard: new Set(),
  joined: new Map(),
  counts: {
    conversations: 0,
    threads: 0,
    raised: 0,
    longer: 0,
    past: 0,
    more: false,
    refused: new Map(),
  },
  lasting: new Map(),
  only: false,
  barred: undefined,
});

/**
 * What the console did not take of what a run of the source heard on its connection (ADR-0325),
 * by place (`broughtOf`), in memory for that run: the messages, the latest so many a place, with
 * the moments of those before them, and a joining. A read such wakes begin is handed their
 * places (`GapPass.missed`) and raises them again from here, since no list names every place a
 * message is heard in: a reply in a thread nothing was brought from say.
 */
interface Unraised {
  readonly heard: Map<string, HeardThere>;
  readonly joined: Map<string, Joined>;
}

/** The messages of a place whose wake was not taken, the latest `GAP_OWED`, and the moments of those before them that would have woken at once: what the one wake of the place counts beside them, `GAP_SAID` in all. */
interface HeardThere {
  readonly ones: readonly Heard[];
  readonly past: readonly string[];
}

/** Of how many places it holds something, the latest: a read is handed fewer (`GAP_MISSED`), and reads everything past them. */
const MAX_UNRAISED = 100;

/** Holds a message whose wake the console did not take, and answers its place. */
function unraisedOf(unraised: Unraised, heard: Heard): string {
  const place = broughtOf(heard);
  const was = unraised.heard.get(place);
  const ones = [...(was?.ones ?? []).filter((one) => one.ts !== heard.ts), heard];
  const past = ones
    .slice(0, -GAP_OWED)
    .filter((one) => !one.waits)
    .map((one) => one.ts);
  heldLatest(
    unraised.heard,
    place,
    {
      ones: ones.slice(-GAP_OWED),
      past: [...(was?.past ?? []), ...past].slice(-(GAP_SAID - GAP_OWED)),
    },
    MAX_UNRAISED,
  );
  return place;
}

/**
 * The moments of what is held of a place that would have woken the agent at once, and none of
 * before the account's own word there since (`wrote`): what the wake of the next event there
 * counts as said to the agent, though its own read reaches less far (`Told.held`). The read
 * that would have raised it again finds it told.
 */
function heldThere(unraised: Unraised, place: string, wrote: string | undefined): string[] {
  const { ones, past } = unraised.heard.get(place) ?? { ones: [], past: [] };
  return [...past, ...ones.filter((one) => !one.waits).map((one) => one.ts)].filter(
    (moment) => wrote === undefined || !before(moment, wrote),
  );
}

/**
 * Tells a read all that is held (`held`), as a read of those places would have told it: a read
 * is for every wake the console did not take before it began, whether or not it was handed the
 * place (`GAP_MISSED`). A place told of is owed a wake again, whatever was raised there.
 *
 * With `from`, what the run holds, that is let go of what was told. A read that begins is told
 * what was held as its pass began, and what was heard since stays held: the watch begins the
 * next read for it, which then finds it held and reads nothing to find it. With none, nothing
 * is let go: a read that cannot go on for want of a token is told what the run heard since,
 * at each look, and the read the watch begins for it later finds it held, and raised.
 */
function heardInto(left: SlackLeft, held: Unraised, from?: Unraised): void {
  for (const place of new Set([...held.heard.keys(), ...held.joined.keys()])) {
    const { ones, past } = held.heard.get(place) ?? { ones: [], past: [] };
    for (const moment of past) {
      left.places.counts(place, moment);
    }
    for (const one of ones) {
      left.places.said(place, one.ts, one, one.waits);
    }
    if (ones.length > 0) {
      left.heard.add(place);
      left.handed.delete(place);
    }
    const joined = held.joined.get(place);
    if (joined !== undefined) {
      left.joined.set(joined.channel, joined);
    }
    if (from === undefined) {
      continue;
    }
    // Where something was heard there since, all of the place stays held beside it: what was
    // told by then is raised and counted once.
    if (from.heard.get(place) === held.heard.get(place)) {
      from.heard.delete(place);
    }
    if (from.joined.get(place) === joined) {
      from.joined.delete(place);
    }
  }
}

/**
 * Whether nothing listened at a moment of the messenger's clock, as far as the watch knows
 * (`GapTold.unheard`), by how far that clock was ahead of the machine's as the read asked
 * whose the token is: what the line of a wake that comes late names its cause by.
 */
const unheardBy =
  (told: GapTold, left: SlackLeft) =>
  (at: number): boolean =>
    told.unheard(at, left.listed?.ahead ?? 0);

/** So many of something, as a line of the runner's counts it. */
const soMany = (count: number, one: string, many = `${one}s`): string =>
  `${count} ${count === 1 ? one : many}`;

/**
 * The wakes a pass of a read raises (ADR-0325): the one wake of a place (`saidLatest`) and the
 * telling of a joining, each in its turn among the wakes (`raisedInTurn`), so many a pass, and
 * none after one the console did not take. What comes of them is kept in what the read holds.
 * `unheard` says of a moment of the messenger's clock whether nothing listened then, as far as
 * the watch knows (`GapTold.unheard`): the line of a wake that comes late names that as why
 * only there, and a wake raised again from what was heard names none.
 */
function raisesOf(
  host: WakeHost,
  pass: Pick<GapPass<SlackLeft>, "last">,
  queue: Pick<WakeQueue, "after">,
  until: AbortSignal,
  left: SlackLeft,
  unheard: (at: number) => boolean = () => false,
): { handOver(place: string): Promise<void>; tellJoined(channel: string): Promise<void> } {
  const counts = left.counts;
  let tried = 0;
  let untaken = false;
  /** The places whose wake came back unread in this pass: each is tried once a pass. */
  const unreadNow = new Set<string>();
  /** The places a wake went up of, and that are looked at once more (`OutsideWakes.again`). */
  const twice = new Map<string, OutsideGap>();
  /**
   * Whether a wake is owed a message still: nothing woke for it, nor was it, said to others,
   * carried since among what was said before another, which is read already.
   */
  const owes = (one: Heard): boolean =>
    !toldAlready(host.kept, one) &&
    !(one.waits && host.kept.get(carriedAs(one.channel, one.ts)) === "said");
  /** Raises the one wake of a place, where one is owed it and this pass still raises. */
  const handOver = async (place: string): Promise<void> => {
    if (left.handed.has(place) || unreadNow.has(place) || until.aborted) {
      return;
    }
    // Where the account wrote there since, as the connection heard it: what stands before that
    // is let go, as before a message of its own that the read finds.
    const wrote = gatherHeldOf(host.kept).own.get(place);
    if (wrote !== undefined) {
      left.places.own(place, wrote);
    }
    // The latest there that is owed one: a message that woke already, by an event that came
    // after all say, leaves the wake to the latest before it that nothing woke for.
    const heard = left.places.of(place, owes);
    if (heard === undefined) {
      left.handed.add(place);
      return;
    }
    if (untaken || tried >= GAP_WAKES) {
      return;
    }
    tried += 1;
    const outcome: {
      late: boolean | "unread";
      quiet: boolean;
      again?: OutsideGap | undefined;
    } = { late: false, quiet: false };
    const has = await raisedInTurn(
      host,
      queue,
      until,
      async (reading) => {
        // Heard on the connection meanwhile, and raised as that.
        if (!owes(heard)) {
          return true;
        }
        // Who wrote decides which message of the place wakes (ADR-0354): each owed one is
        // taken as an event of it would have been, and the latest that wakes is raised. Where
        // only what waited stands there, said to others in a thread, that one is taken so.
        const owed = left.places.owed(place, owes);
        const among = await slackWakesAmong(
          host,
          owed.length > 0 ? owed : [heard],
          reading,
          left.quiet,
          twice.get(place) ?? { more: left.places.more(place) },
          twice.has(place),
        );
        outcome.again = among?.again;
        const wakes =
          among !== undefined ? among.wakes : heard.words === undefined ? undefined : heard;
        if (wakes === undefined) {
          outcome.quiet = true;
          return true;
        }
        // With what this sweep judged said to the agent there, which the wake's own read may
        // not reach; and patient while a pass is to come, so that a read of what was said
        // before which fails for now raises nothing yet.
        // The message's moment to the thousandth, as the watch is told it of a wake the
        // console did not take (`GapWatch.missed`): a message heard is known by it.
        const written = Math.floor(Number(wakes.ts) * 1000);
        outcome.late = await raiseOf(host, lateOf(host, wakes, unheard(written)), reading, {
          said: left.places.woke(place),
          patient: !pass.last,
        });
        return outcome.late === true;
      },
      // Whoever wrote sees that the agent has the message now, as with an event's (ADR-0170).
      () => !heard.waits && owes(heard),
    );
    if (has && outcome.quiet) {
      // Every message owed there is held for the hand-over of what outsiders wrote, or left
      // by the account's word: the place is owed no wake, and none was raised.
      left.handed.add(place);
      tried -= 1;
    } else if (has && outcome.late === true) {
      counts.raised += 1;
      if (outcome.again === undefined) {
        left.handed.add(place);
      } else {
        // Somebody the console did not answer for wrote there after it.
        twice.set(place, outcome.again);
        await handOver(place);
      }
    } else if (has) {
      // It woke by its own event meanwhile, which is no try of this pass: the place's wake is
      // the latest before it that is owed one, where any is.
      tried -= 1;
      await handOver(place);
    } else if (outcome.late === "unread") {
      // What was said before it could not be read for now: owed still, and the next pass's.
      unreadNow.add(place);
    } else if (!until.aborted) {
      // The console did not take it: nothing more is raised in this pass, and the next tries.
      untaken = true;
    }
  };
  /** Tells a joining read in the gap, as a wake of the pass: once, whichever way the messenger said it, and kept for the next pass where the console did not take it. */
  const tellJoined = async (channel: string): Promise<void> => {
    const joined = left.joined.get(channel);
    if (joined === undefined || until.aborted) {
      return;
    }
    const name = joinedAs(channel);
    const toldAlready = (): boolean => {
      const was = host.kept.get(name);
      return (
        was !== undefined && Math.abs(secondsOf(joined.moment) - secondsOf(was)) < JOINED_ONCE_S
      );
    };
    if (toldAlready()) {
      left.joined.delete(channel);
      return;
    }
    if (untaken || tried >= GAP_WAKES) {
      return;
    }
    tried += 1;
    const has = await raisedInTurn(
      host,
      queue,
      until,
      async (reading) => {
        // Its event came on the connection meanwhile, and was told as that.
        if (toldAlready()) {
          return true;
        }
        keep(host.kept, name, joined.moment);
        return raiseJoined(host, joined, reading);
      },
      () => false,
    );
    if (has) {
      left.joined.delete(channel);
      counts.raised += 1;
    } else if (!until.aborted) {
      untaken = true;
    }
  };
  return { handOver, tellJoined };
}

/**
 * One pass of a read that only wakes the console did not take began (`GapPass.missed`), each of
 * something this run of the source heard: nothing is listed and nothing read to find it. What
 * was heard is raised again by the rules that stand: one wake a place, so many a pass, none
 * after one the console did not take, and the wake's own read of what was said before it the
 * only request. It needs no token of the member's, as a wake of an event needs none. What a
 * pass leaves is the next pass's, and the runner's line says it in counts.
 */
async function raisedAgain(
  host: WakeHost,
  pass: Pick<GapPass<SlackLeft>, "last">,
  left: SlackLeft,
  queue: Pick<WakeQueue, "after">,
  until: AbortSignal,
): Promise<SlackLeft | undefined> {
  const { handOver, tellJoined } = raisesOf(host, pass, queue, until, left);
  for (const channel of [...left.joined.keys()]) {
    await tellJoined(channel);
  }
  for (const place of left.places.places()) {
    await handOver(place);
  }
  if (until.aborted) {
    return left;
  }
  const wakeless = left.places.places().filter((place) => !left.handed.has(place)).length;
  const untold = left.joined.size;
  const through = wakeless === 0 && untold === 0;
  host.log(
    `the slack wake source raised again what the console did not take of what it heard: ${soMany(left.counts.raised, "wake")} raised${quietSaid(left.quiet)}${
      through
        ? ""
        : pass.last
          ? `${wakeless === 0 ? "" : `; ${soMany(wakeless, "place")} said to the agent got no wake`}${untold === 0 ? "" : `; ${soMany(untold, "joining")} not told`}`
          : `; it tries again in ${stretchOf(GAP_AGAIN_MS / 1000)}: ${soMany(wakeless + untold, "wake")} not raised yet`
    }`,
  );
  return through ? undefined : left;
}

/**
 * One pass of a sweep (ADR-0325): reads what was written between a moment at which the source
 * stopped listening and the one at which a connection stood again, with the member's own token,
 * and hands each message to the rules an event of it meets (`meet`). It answers what it leaves
 * for the next pass, or nothing where the sweep is through.
 *
 * - The conversations the member is in, as the messenger lists them once a sweep, of each the
 *   latest messages written in the gap: the direct ones first, then the group conversations,
 *   then the channels, those the account left out of what is gathered last, since what is
 *   said to the account there wakes it all the same. So many in all, each kind its share
 *   (`sharedOut`).
 * - Threads: after the direct and group conversations, the threads of a direct conversation a
 *   wake brought the agent from and those found there, then the threads the account followed as
 *   the gap began, the latest kept first; after the channels, the threads found in a group
 *   conversation or a channel (`SlackLeft.found`) that the account follows by then, the others
 *   it follows, and those found that it does not follow. One it follows from a later moment
 *   alone waits for its channel, whose page may say that it followed it before.
 * - A thread the account did not follow as the gap began, as far as the source knew, is read up
 *   to now: the connection judged a reply there by what was known then, and woke for none.
 * - In each place where something was said to the agent, one message is raised for the whole
 *   sweep (`saidLatest`), in its turn among the wakes and one at a time (`raisedInTurn`), with
 *   the line that says it comes late: once the place was read, and for a thread this sweep
 *   does not read, a reply sent to its conversation too say, at the end of the pass. A message
 *   that woke already is raised by nothing here, nor is one whose wake would wait that another
 *   wake carried since: the place's wake is for the latest there that is owed one still, so one
 *   that woke leaves it to the latest before it that nothing woke for.
 * - So many wakes a pass. A place past that keeps its wake for the next pass, and so does
 *   every place after a wake the console did not take, which is not counted as raised: what
 *   was said to the agent is never handed to the gather, which reads no conversation a place
 *   of which is owed its wake still (`SlackLeft`, `Among`). A wake whose own read of what was
 *   said before failed for now is not raised in a pass that has another to come: the place is
 *   owed still, tried once a pass, and the try counts among the pass's wakes.
 * - What wakes nobody is noted for the gather as an event of it is, but for what a wake
 *   brought the agent already. A joining read there is told as a wake of the pass, among its
 *   so many, and kept for the next pass where the console did not take it.
 *
 * Between two moments of the messenger's (`gapSpan`): its clock is measured against the
 * machine's by the moment its answer to whose the token is says it was sent at, and where
 * that answer names none, no upper moment is put on the read.
 *
 * Within bounds, the requests one after another (`pacedOf`). A place the messenger refuses
 * costs that place alone, for the whole sweep; one it did not answer for, or answered with an
 * error of its own that passes (`READ_LATER`), is the next pass's, and so is the list where it
 * did not answer for that. Where it names a wait longer than a pass holds for, the next pass
 * begins no sooner (`GapTold.limited`). What a pass left is said in one line of the runner's,
 * in counts, and never to the agent; after the last pass that line says what was never read
 * and which places got no wake, and those reach the agent with the next message there, as
 * what was said before it. Without the member's token nothing is read, what the gather says
 * of that being enough; where it is gone between two passes, what was read is kept for the
 * next pass, the line says what is owed, and what needs no token is raised all the same (the
 * telling of a joining, the wake of a place the sweep read, the wake of a message heard since
 * that the console did not take). What a sweep holds is the member's it was read as: with the
 * token of another member the read begins anew.
 *
 * A read for wakes the console did not take (`GapPass.missed`) is told what the run heard in
 * their places (`Unraised`), so that each is raised whether or not a list names its place.
 * Where nothing else began the read and every such place is held, or the account keeps no
 * token to read with, nothing is listed and nothing read: what was heard is raised again
 * (`raisedAgain`). Otherwise the threads among those places are read by their own read, after
 * the direct conversations, whether or not a list or a name kept says them. A place the
 * messenger was not there for in a pass before this one is asked after the others, the ones
 * that failed least often first: a few places that keep failing end a pass's asking, and
 * would otherwise keep those behind them from ever being asked.
 */
async function sweepOf(
  host: WakeHost,
  pass: GapPass<SlackLeft>,
  queue: Pick<WakeQueue, "after">,
  to: Pick<Takes, "note">,
  until: AbortSignal,
  told: GapTold,
  unraised: Unraised = { heard: new Map(), joined: new Map() },
): Promise<SlackLeft | undefined> {
  if (pass.left?.only === true) {
    return raisedAgain(host, pass, pass.left, queue, until);
  }
  /** A read that holds nothing yet, which the wakes of what is heard meanwhile are told of. */
  const anew = (): SlackLeft => {
    const begun = leftAnew(host.kept);
    told.holds(begun);
    return begun;
  };
  // What this run heard and the console did not take before the pass began: a read that begins
  // is for that. What comes while it asks for the account's token is the next read's.
  const heardBy: Unraised = { heard: new Map(unraised.heard), joined: new Map(unraised.joined) };
  if (pass.left === undefined && pass.missed !== undefined) {
    const held = pass.missed.places.filter(
      (place) => heardBy.heard.has(place) || heardBy.joined.has(place),
    );
    if (
      held.length > 0 &&
      ((pass.missed.only && held.length === pass.missed.places.length) ||
        (await host.secret(SLACK_USER_TOKEN)) === undefined)
    ) {
      const heardLeft = anew();
      heardLeft.only = true;
      heardInto(heardLeft, heardBy, unraised);
      return raisedAgain(host, pass, heardLeft, queue, until);
    }
  }
  const counted = soMany;
  /** What a sweep that cannot go on owes still, in counts, for the runner's line. */
  const owedBy = (held: SlackLeft): string => {
    const unread =
      held.listed === undefined
        ? undefined
        : held.listed.conversations.filter(
            (one) => !held.done.has(broughtOf({ channel: one.id, thread: undefined })),
          ).length;
    const wakes =
      held.places.places().filter((place) => !held.handed.has(place)).length + held.joined.size;
    return `; left: ${unread === undefined ? "the conversations, not listed yet" : `${counted(unread, "conversation")} not read`}, ${counted(wakes, "wake")} not raised`;
  };
  const token = await host.secret(SLACK_USER_TOKEN);
  /**
   * A pass that cannot ask with what the account keeps: no token, or one the messenger
   * answered that it does not take (`TOKEN_REFUSED`). Such a pass is none of the read's
   * passes, at the last either (`GapTold.unasked`): what was left stays, and the read goes on
   * once the account keeps a token to ask with. Said once for each such word.
   */
  const holds = async (held: SlackLeft, why: string): Promise<SlackLeft> => {
    told.unasked();
    if (TOKENLESS.get(held) !== why) {
      TOKENLESS.set(held, why);
      host.log(
        `the slack wake source cannot go on reading what was written while nothing listened for now (${why}): it reads on once the account keeps ${why === "no_token" ? "a" : "another"} token${owedBy(held)}`,
      );
    }
    // What needs no token is raised all the same, by the rules that stand and patiently, the
    // pass being none of the read's: the telling of a joining, the wake of a place this run
    // heard something in that the console did not take, and the wake of a place the sweep
    // read. Any other place keeps its wake for the pass that reads it, or that ends the
    // reading: raised now, it would leave a later message there, which its own read finds,
    // with no wake.
    heardInto(held, unraised);
    const before = held.counts.raised;
    const { handOver, tellJoined } = raisesOf(
      host,
      { last: false },
      queue,
      until,
      held,
      unheardBy(told, held),
    );
    for (const channel of [...held.joined.keys()]) {
      await tellJoined(channel);
    }
    for (const place of held.places.places()) {
      if (held.heard.has(place) || held.done.has(place)) {
        await handOver(place);
      }
    }
    // Said where something was raised, in counts: a look that raised nothing says nothing.
    if (held.counts.raised > before) {
      host.log(
        `the slack wake source raised what it holds that needs no token, while it cannot go on reading: ${counted(held.counts.raised - before, "wake")} raised`,
      );
    }
    return held;
  };
  if (token === undefined) {
    // An account that keeps no token reads nothing, and nothing is owed. Where a pass before
    // this one read with one, what it left is owed still: kept for the next pass.
    if (pass.left === undefined) {
      return undefined;
    }
    // The read holds no token the account keeps no more: the pass that finds one asks whose.
    if (pass.left.listed !== undefined) {
      pass.left.listed = { ...pass.left.listed, token: undefined };
    }
    pass.left.barred = undefined;
    return holds(pass.left, "no_token");
  }
  if (pass.left?.barred?.token === token) {
    // The token the messenger did not take in a pass before this one, kept still: nothing is
    // asked with it again, a request every look for as long as a read is held otherwise.
    return holds(pass.left, pass.left.barred.why);
  }
  if (pass.left !== undefined) {
    TOKENLESS.delete(pass.left);
    pass.left.barred = undefined;
  }
  // Whether this pass is the read's last: not where it begins the read anew, for another
  // member's token (below), since that read has its passes from this one.
  let last = pass.last;
  // When the next pass begins, where this one leaves something: later where the messenger
  // named a wait longer than a pass holds for.
  let again = GAP_AGAIN_MS;
  const paced = pacedOf(host, until, (seconds) => {
    again = told.limited(seconds);
  });
  // The messenger's word for a token it does not take, once an answer of this pass said it:
  // the answer is the token's and not the place's, and nothing more is asked with that token.
  let barred: string | undefined;
  const ask: Asks = async (read) => {
    if (barred !== undefined) {
      return { ok: false, why: barred, unasked: true };
    }
    const answer = await paced(read);
    if (!answer.ok && TOKEN_REFUSED.includes(answer.why)) {
      barred = answer.why;
    }
    return answer;
  };
  /** Holds the read for a token the messenger does not take, as for one gone (`holds`), and remembers which. */
  const bars = (held: SlackLeft, why: string): Promise<SlackLeft> => {
    held.barred = { token, why };
    return holds(held, why);
  };
  let left: SlackLeft = pass.left ?? anew();
  // What this run heard and the console did not take is told by place as what a read answers
  // is, so that its wake is raised though no list names the place.
  if (pass.left === undefined) {
    heardInto(left, heardBy, unraised);
  }
  // Whose the token is, asked once more where the messenger did not answer: without it nothing
  // tells the account's own messages from another's, and nothing is read.
  const whose = async (): Promise<ReturnType<typeof installedOf>> => {
    const first = await ask((signal) => installedOf(host, token, signal));
    return first.ok || !READ_LATER.includes(first.why)
      ? first
      : ask((signal) => installedOf(host, token, signal));
  };
  /** The pass could not say whose the token is, or list its conversations: what it leaves, with the runner's line. */
  const unlisted = async (why: string): Promise<SlackLeft | undefined> => {
    // A read that listed its conversations is held for a token the messenger does not take,
    // as for one gone; one that listed nothing yet ends, nothing being owed.
    if (left.listed !== undefined && TOKEN_REFUSED.includes(why)) {
      return bars(left, why);
    }
    const owed = left.listed === undefined ? "" : owedBy(left);
    // Not answered for now: the next pass asks again. Refused: no pass is answered otherwise.
    if (READ_LATER.includes(why) && !last) {
      host.log(
        `the slack wake source could not read what was written while nothing listened (${why}): it reads again in ${stretchOf(again / 1000)}${owed}`,
      );
      return left;
    }
    host.log(
      `the slack wake source read nothing ${left.listed === undefined ? "" : "more "}of what was written while nothing listened (${why})${owed}`,
    );
    // Nothing is read, now or in a later pass. What this run heard and the console did not
    // take needs no read: it is raised again all the same, as for an account with no token.
    if (left.listed === undefined && left.places.places().length + left.joined.size > 0) {
      left.only = true;
      return raisedAgain(host, { last }, left, queue, until);
    }
    return undefined;
  };
  let installed: Awaited<ReturnType<typeof installedOf>> | undefined;
  if (left.listed !== undefined && left.listed.token !== token) {
    // Another token than the passes before this one read with: the same member's, the read
    // goes on; another's, what was read is that member's and not this one's.
    installed = await whose();
    if (until.aborted) {
      return left;
    }
    if (!installed.ok) {
      return unlisted(installed.why);
    }
    if (
      installed.member === left.listed.me.member &&
      installed.team === left.listed.me.team &&
      installed.enterprise === left.listed.me.enterprise
    ) {
      left.listed = { ...left.listed, token };
    } else {
      host.log(
        "the slack wake source reads what was written while nothing listened anew: the token the account keeps is another member's than the read began with",
      );
      left = anew();
      // The read begun anew counts its passes from this one (`GapTold.anew`), which is its
      // first whatever the count before said: patient, and dropping nothing it cannot read.
      told.anew();
      last = false;
    }
  }
  const counts = left.counts;
  if (left.listed === undefined) {
    installed ??= await whose();
    const listed = installed.ok ? await listedOf(host, token, ask) : installed;
    if (until.aborted) {
      return left;
    }
    if (!installed.ok || !listed.ok) {
      return unlisted(!installed.ok ? installed.why : !listed.ok ? listed.why : "unreadable");
    }
    if (installed.apart) {
      // No read corrects for clocks that far apart (`clockAheadOf`): it goes by the machine's
      // alone, and what was written meanwhile may lie outside what it asks for.
      host.log(
        `the slack wake source finds the machine's clock and Slack's more than ${stretchOf(GAP_CLOCKS_MOST_MS / 1000)} apart: it reads what was written while nothing listened by the machine's clock alone, and may not find it`,
      );
    }
    const hears = hearsOf(host.listens(), host.kept);
    const channels = listed.conversations.filter((one) => one.kind !== "im" && one.kind !== "mpim");
    const conversations = sharedOut(
      [
        listed.conversations.filter((one) => one.kind === "im"),
        listed.conversations.filter((one) => one.kind === "mpim"),
        [
          ...channels.filter((one) => !hears.leftOut(one.id)),
          ...channels.filter((one) => hears.leftOut(one.id)),
        ],
      ],
      [
        SLACK_GAP_DIRECT,
        SLACK_GAP_GROUPS,
        SLACK_GAP_CONVERSATIONS - SLACK_GAP_DIRECT - SLACK_GAP_GROUPS,
      ],
      SLACK_GAP_CONVERSATIONS,
    ).flat();
    left.listed = {
      me: { member: installed.member, team: installed.team, enterprise: installed.enterprise },
      token,
      ahead: installed.ahead,
      conversations,
      known: new Map(listed.conversations.map((one) => [one.id, one])),
    };
    counts.past = listed.conversations.length - conversations.length;
    counts.more = listed.more;
  }
  const { me, conversations, known } = left.listed;
  // Between which moments of the messenger's the pass reads: what was written after the
  // connection stood is that connection's own to bring, so the read ends a margin past that
  // moment by the messenger's clock, where an answer of its said how the clocks stand.
  const span = gapSpan(pass, left.listed.ahead);
  const from = momentAt(span.from);
  const upTo = span.upTo === undefined ? undefined : momentAt(span.upTo);
  // What wakes nobody is noted for the gather as an event of it is, but for what the agent
  // was handed already: a message a wake carried, or one of before the last a wake brought it
  // from there, which a gather would read for nothing.
  const note = (noted: Noted): void => {
    const mark = host.kept.get(broughtOf({ channel: noted.channel, thread: undefined }));
    if (
      inConversation(host, noted.ts) &&
      ((mark !== undefined && inConversation(host, mark) && !before(mark, noted.ts)) ||
        host.kept.has(carriedAs(noted.channel, noted.ts)))
    ) {
      return;
    }
    to.note(noted);
  };
  /** The places this pass was not answered for: the next pass's. */
  const pending = new Set<string>();
  const unread = (place: string, read: Unread): void => {
    if (TOKEN_REFUSED.includes(read.why)) {
      // The token's answer, and no word on the place: it stands as it stood, neither read
      // nor refused, for the pass that asks with a token the messenger takes.
      return;
    }
    if (READ_LATER.includes(read.why)) {
      pending.add(place);
      // Asked, and not answered for now: the last line says why, and where the messenger or
      // the way to it was not there, the next pass asks the place after the others. One the
      // pass did not ask at all, having asked no more, stands as it stood.
      if (read.unasked !== true) {
        left.lasting.set(place, {
          times: (left.lasting.get(place)?.times ?? 0) + (UNANSWERED.includes(read.why) ? 1 : 0),
          why: read.why,
        });
      }
    } else {
      left.done.add(place);
      left.lasting.delete(place);
      counts.refused.set(read.why, (counts.refused.get(read.why) ?? 0) + 1);
    }
  };
  /** The reads put off to the end of this pass: of the places the messenger was not there for in a pass before it. */
  const putOff: { readonly times: number; readonly read: () => Promise<void> }[] = [];
  let asksLast = false;
  const lastOf = (place: string, read: () => Promise<void>): boolean => {
    const lasting = left.lasting.get(place);
    if (asksLast || lasting === undefined || lasting.times === 0) {
      return false;
    }
    putOff.push({ times: lasting.times, read });
    return true;
  };
  const { handOver, tellJoined } = raisesOf(
    host,
    { last },
    queue,
    until,
    left,
    unheardBy(told, left),
  );
  /** Whether the account follows a thread by now, or did by a moment. */
  const follows = (channel: string, thread: string, by?: string): boolean =>
    hearsOf(host.listens(), host.kept).follows(channel, thread, by);
  /** What a read answered of one place, or of a conversation and the threads shown in it, before the moment it was asked up to: met as events are, and what is said to the agent told by place. */
  const take = (
    where: Swept,
    messages: readonly HeardMessage[],
    thread: string | undefined,
    latest: string | undefined,
  ): void => {
    for (const message of messages) {
      const replied =
        message.thread_ts !== undefined && message.thread_ts !== message.ts
          ? message.thread_ts
          : undefined;
      // Written in the gap, and in a thread's read, a reply of that thread: the message a
      // thread begins with is its conversation's, and read there.
      if (
        !before(from, message.ts) ||
        (latest !== undefined && !before(message.ts, latest)) ||
        (thread !== undefined && replied !== thread) ||
        // Written while the account was not there: no event of it would have come.
        !thereAt(host.kept, where.id, left.moves.get(where.id) ?? [], me.member, message.ts)
      ) {
        continue;
      }
      if (message.user !== undefined && message.user === me.member) {
        left.places.own(broughtOf({ channel: where.id, thread: replied }), message.ts);
      }
      meet(
        host,
        eventOf(message, where, me),
        {
          note,
          join: () => undefined,
          hear: (heard) => {
            // Told of something, a place is owed a wake again, whatever was raised there before
            // its own read, for a message heard in a pass with no token say (`owes`).
            left.places.said(broughtOf(heard), heard.ts, heard, heard.waits);
            left.handed.delete(broughtOf(heard));
          },
        },
        true,
      );
    }
  };
  /**
   * Whether the account was added to a channel since the gap began, as the source was told. It
   * was out of it before that: until when it was there, the channel's page alone says, and what
   * is said in a thread there is judged by it.
   */
  const addedSince = (channel: string): boolean =>
    before(from, host.kept.get(joinedAs(channel)) ?? NOTHING_BROUGHT);
  const readThread = async (channel: string, thread: string): Promise<void> => {
    const where = known.get(channel);
    const place = broughtOf({ channel, thread });
    const page = broughtOf({ channel, thread: undefined });
    if (addedSince(channel) && left.lasting.has(page) && !(last && asksLast)) {
      // Once the messenger answered for that page, or no pass asks for it any more.
      return;
    }
    // Of a conversation the member is in, as far as the list says, and each thread once.
    if (where === undefined || left.done.has(place) || pending.has(place)) {
      return;
    }
    if (lastOf(place, () => readThread(channel, thread))) {
      return;
    }
    if (!left.threads.has(place)) {
      if (left.threads.size >= SLACK_GAP_THREADS) {
        left.past.add(place);
        return;
      }
      left.threads.add(place);
    }
    // What was written after the connection stood is its own to bring, but in a thread it did
    // not know the account to follow: a reply heard there before the read came to the mention
    // that has the account follow it woke for nothing.
    const latest = where.kind === "im" || follows(channel, thread, from) ? upTo : undefined;
    const read = await threadOf(
      host,
      token,
      channel,
      thread,
      { after: from, before: latest },
      until,
      ask,
    );
    if (!read.ok) {
      unread(place, read);
      return;
    }
    left.done.add(place);
    left.lasting.delete(place);
    counts.threads += 1;
    counts.longer += read.more ? 1 : 0;
    if (read.more) {
      left.places.longer(place);
    }
    take(where, read.messages, thread, latest);
    await handOver(place);
  };
  const readConversation = async (where: Swept): Promise<void> => {
    const place = broughtOf({ channel: where.id, thread: undefined });
    if (left.done.has(place)) {
      return;
    }
    if (lastOf(place, () => readConversation(where))) {
      return;
    }
    const page = await ask((signal) =>
      pageOf(
        host,
        token,
        HISTORY_URL,
        {
          channel: where.id,
          limit: String(SLACK_GAP_MESSAGES),
          oldest: from,
          ...(upTo === undefined ? {} : { latest: upTo }),
          inclusive: "false",
        },
        signal,
      ),
    );
    if (!page.ok) {
      unread(place, page);
      return;
    }
    left.done.add(place);
    left.lasting.delete(place);
    counts.conversations += 1;
    counts.longer += page.more ? 1 : 0;
    if (page.more) {
      left.places.longer(place);
    }
    for (const raw of page.messages) {
      const joined = joinOf(raw, where, me);
      if (joined !== undefined) {
        meet(host, joined, {
          note: () => undefined,
          hear: () => undefined,
          join: (one) => left.joined.set(where.id, one),
        });
      }
    }
    await tellJoined(where.id);
    left.moves.set(where.id, movesOf(page.messages));
    const messages = inOrder(page.messages);
    const followedFrom = (thread: string): string | undefined =>
      followingOf(host.kept.get(followedAs(where.id, thread)))?.first;
    const threads = messages.toReversed().map((message) => {
      const thread = message.thread_ts ?? message.ts;
      return { message, thread, was: followedFrom(thread) };
    });
    take(where, messages, undefined, upTo);
    for (const { message, thread, was } of threads) {
      const its = broughtOf({ channel: where.id, thread });
      if (followedFrom(thread) !== was) {
        // Followed from an earlier moment than was known. Read before this page, which the
        // messenger did not answer for then, the thread is read again and judged by that one.
        left.done.delete(its);
      }
      if (message.thread_ts === undefined) {
        // Nobody answered it: followed or not, there is no thread to read.
        left.done.add(its);
      } else if (
        message.ts === thread
          ? message.latest_reply !== undefined && before(from, message.latest_reply)
          : // A reply that was sent here too, which may be all the page shows of its thread:
            // read where what is said there is said to the agent, and for no other reason.
            where.kind === "im" || follows(where.id, thread)
      ) {
        left.found.push({ where, thread });
      }
    }
    await handOver(place);
  };
  // What an earlier pass read and could not raise goes first.
  for (const channel of [...left.joined.keys()]) {
    await tellJoined(channel);
  }
  for (const place of left.places.places()) {
    if (left.done.has(place)) {
      await handOver(place);
    }
  }
  const direct = (one: Swept): boolean => one.kind === "im" || one.kind === "mpim";
  for (const where of conversations.filter(direct)) {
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
  for (const one of left.found.filter((one) => one.where.kind === "im")) {
    await readThread(one.where.id, one.thread);
  }
  // The threads of the wakes the console did not take that this read is for: by their own
  // read, whether or not anything was brought from them or the account follows them.
  for (const place of pass.missed?.places ?? []) {
    const missed = KEPT_BROUGHT_THREAD.exec(place);
    if (missed?.[1] !== undefined && missed[2] !== undefined) {
      await readThread(missed[1], missed[2]);
    }
  }
  /** Whether the account followed a thread all through the gap, and nothing says that it was out of the channel meanwhile (`addedSince`). */
  const followedThrough = (channel: string, thread: string): boolean =>
    follows(channel, thread, from) && !addedSince(channel);
  /** Reads the threads the account follows, by its word and by itself: those it followed all through the gap, or the others. */
  const readFollowed = async (through: boolean): Promise<void> => {
    const threads = [
      ...host.listens().map((one) => [one.conversation, one.thread]),
      ...names.map((name) => KEPT_FOLLOWED_THREAD.exec(name)?.slice(1) ?? []),
    ];
    for (const [channel, thread] of threads) {
      if (
        channel !== undefined &&
        thread !== undefined &&
        follows(channel, thread) &&
        followedThrough(channel, thread) === through
      ) {
        await readThread(channel, thread);
      }
    }
  };
  await readFollowed(true);
  for (const where of conversations.filter((one) => !direct(one))) {
    await readConversation(where);
  }
  // What was said in a thread found in the gap wakes where the account follows the thread,
  // which a mention of it in the message that began it brought about, or where a reply names
  // it. One it follows from a moment in the gap alone, by a mention heard since say, is read
  // no sooner than here: the page of its channel may say that it followed it before.
  for (const one of left.found.filter((one) => follows(one.where.id, one.thread))) {
    await readThread(one.where.id, one.thread);
  }
  await readFollowed(false);
  for (const one of left.found) {
    await readThread(one.where.id, one.thread);
  }
  // What the messenger was not there for in a pass before this one is asked now, the places it
  // failed for least often first, and then the threads found in a conversation read so late.
  asksLast = true;
  for (const one of putOff.toSorted((one, other) => one.times - other.times)) {
    await one.read();
  }
  if (putOff.length > 0) {
    for (const one of left.found) {
      await readThread(one.where.id, one.thread);
    }
  }
  // And the threads that waited for such a page.
  await readFollowed(false);
  if (barred !== undefined && !until.aborted) {
    // The messenger does not take the token: the read is held as for a token gone, with what
    // this pass read and raised before that answer kept, and nothing dropped.
    return bars(left, barred);
  }
  // What was said in a thread this sweep does not read, in a reply sent to its conversation too
  // say; a thread whose own read is the next pass's is handed over after that.
  for (const place of left.places.places()) {
    if (last || !pending.has(place)) {
      await handOver(place);
    }
  }
  if (until.aborted) {
    return left;
  }
  const owed = left.places.places().filter((place) => !left.handed.has(place));
  const wakeless = owed.filter((place) => !pending.has(place)).length;
  const untold = left.joined.size;
  const through = pending.size === 0 && owed.length === 0 && untold === 0;
  const more = !through && !last;
  const refused = [...counts.refused.values()].reduce((sum, count) => sum + count, 0);
  const past = counts.past + left.past.size;
  // Why, for the last line: each place by the short name of the last answer it was given, in
  // counts, and the ones no pass came to ask (`not_asked`).
  const unanswered = new Map<string, number>();
  for (const place of pending) {
    const why = left.lasting.get(place)?.why ?? "not_asked";
    unanswered.set(why, (unanswered.get(why) ?? 0) + 1);
  }
  const whys = [...unanswered]
    .slice(0, MAX_NAMED)
    .map(([why, count]) => `${count} ${why}`)
    .join(", ");
  const leftovers = [
    ...(past > 0 ? [`${past} past what one sweep reads`] : []),
    ...(counts.more ? ["the conversations past what one sweep lists"] : []),
    ...(pending.size > 0 && !more
      ? [`${pending.size} the messenger did not answer for (${whys})`]
      : []),
    ...(refused > 0
      ? [`${refused} it refused (${[...counts.refused.keys()].slice(0, MAX_NAMED).join(", ")})`]
      : []),
  ];
  const next = [
    ...(pending.size > 0 ? [`${counted(pending.size, "place")} it was not answered for`] : []),
    ...(wakeless + untold > 0 ? [`${counted(wakeless + untold, "wake")} not raised yet`] : []),
  ];
  host.log(
    `the slack wake source read what was written in the last ${stretchOf(Math.max(0, (host.now?.() ?? 0) - pass.since) / 1000)}, after nothing listened for a while: ${counted(counts.conversations, "conversation")} and ${counted(counts.threads, "thread")}, ${counted(counts.raised, "wake")} raised${quietSaid(left.quiet)}${
      leftovers.length === 0 ? "" : `; not read: ${leftovers.join(", ")}`
    }${counts.longer === 0 ? "" : `; ${counts.longer} longer than a sweep reads`}${
      more
        ? `; it reads again in ${stretchOf(again / 1000)}: ${next.join(", ")}`
        : `${wakeless === 0 ? "" : `; ${counted(wakeless, "place")} said to the agent got no wake`}${untold === 0 ? "" : `; ${counted(untold, "joining")} not told`}`
    }`,
  );
  return through ? undefined : left;
}

export const slack: WakeSource = {
  name: "slack",
  async run(host: WakeHost, signal: AbortSignal): Promise<void> {
    // What a runner before this one kept comes from a file: held to the source's own shapes
    // before anything is compared with it.
    ownShapes(host.kept, host.now?.());
    const token = await host.secret(SLACK_APP_TOKEN);
    if (token === undefined) {
      host.log(`the slack wake source finds no ${SLACK_APP_TOKEN} in the account's store`);
      host.stands("waiting", `no ${SLACK_APP_TOKEN} in the account's store`, "no_token");
      await host.wait(NO_TOKEN_WAIT_MS, signal);
      return;
    }
    // What is raised, one wake after another in the order the events arrived: the conversation
    // is read for each before it is raised, and the socket is not kept waiting for that, since
    // an event that is not acknowledged within a few seconds is sent again. Where too many
    // wait, the one whose turn it is goes with nothing read: the latest say what was said before.
    const queue = wakeQueue(host);
    // The messages heard on the connection whose wake is on its way, by channel and moment: a
    // gather that reads one of them leaves its wake to the connection.
    const onTheWay = new Set<string>();
    // What the console did not take of what this run heard, for the read that raises it again.
    const unraised: Unraised = { heard: new Map(), joined: new Map() };
    const held = (place: string): string[] => heldThere(unraised, place, gatherHeld.own.get(place));
    const ends: string[] = [];
    let latest = NOTHING_BROUGHT;
    // What people outside the console write is taken by who wrote it (ADR-0354), where the
    // host says a moment: without one nothing is handed over, and everything wakes as it did.
    const outside = host.now === undefined ? undefined : outsidersOf(host, OUTSIDE);
    const hear = (heard: Heard): void => {
      latest = before(latest, heard.ts) ? heard.ts : latest;
      // Whoever wrote sees that the agent has the message from this moment (ADR-0170), and not
      // once the wake went up: before that the conversation is read and the console asked who
      // wrote, for as long as five seconds, behind the wakes heard before this one. Not for a
      // message that woke already and whose event came again, nor for one whose wake waits,
      // which is on its way to nobody's turn (ADR-0214).
      const awaited = markedAs(heard.channel, heard.ts);
      onTheWay.add(awaited);
      const raise = async (reading: AbortSignal): Promise<void> => {
        try {
          // A wake the console did not take leaves the agent nothing of the message: a gap
          // begins at its moment, and the read after it raises it again, from what is held
          // of it here or from what it reads (ADR-0325).
          // It counts what a read of a gap judged said to the agent there, further back
          // than its own read reaches, and what the console did not take of what was heard.
          const place = broughtOf(heard);
          const said = watch.left()?.places.woke(place) ?? [];
          const told = { said, held: held(place), ends: [...ends], patient: false };
          if (!(await raiseOf(host, heard, reading, told))) {
            watch.missed(Math.floor(Number(heard.ts) * 1000), unraisedOf(unraised, heard));
          }
        } finally {
          onTheWay.delete(awaited);
        }
      };
      const shown = !(heard.waits || toldAlready(host.kept, heard));
      const talks = outsideWriter(heard);
      queue.hear(
        async (reading) => {
          // Who wrote decides whether it wakes (ADR-0354): what is held for the hand-over or
          // left by the account's word goes no further, and an outsider's wake at once waits
          // for its writer to be done, a later message of the place taking its turn.
          const how =
            outside === undefined || toldAlready(host.kept, heard)
              ? "wake"
              : await takenOf(host, heard, reading).catch(() => "wake" as const);
          if (how === "held" || how === "left") {
            onTheWay.delete(awaited);
            return;
          }
          if (how === "settle" && outside !== undefined) {
            outside.settle(
              host,
              {
                place: outsidePlace(heard),
                writer: outsideWriter(heard) ?? "",
                message: heard.ts,
              },
              () => queue.hear(raise, shown),
              () => onTheWay.delete(awaited),
            );
            return;
          }
          await raise(reading);
        },
        // Nothing shows that the agent has a message of a writer whose last one was held.
        shown && !(talks !== undefined && outside?.quiet(talks) === true),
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
      queue.after(async (reading) => {
        // Not taken by the console: told again as what a gap held is, from what is held of
        // the joining here or from what a read of its moment finds.
        if (!(await raiseJoined(host, joined, reading))) {
          const place = broughtOf({ channel: joined.channel, thread: undefined });
          heldLatest(unraised.joined, place, joined, MAX_UNRAISED);
          watch.missed(Math.floor(Number(joined.moment) * 1000), place);
        }
      });
    };
    // What wakes nobody is noted by its conversation, with the moment of the oldest such message
    // there, which a read after a gap may note after a newer one the connection brought, and
    // handed over gathered at an interval (ADR-0216), in the one order of wakes. What the latest
    // event said of a conversation is remembered for the wake's own lines. A host that says no
    // moment gathers nothing.
    const gathers = host.now !== undefined;
    const now = (): number => host.now?.() ?? 0;
    const seen = new Map<string, Noted>();
    // What is noted in a conversation while a hand-over reads it, so that it is not let go
    // with what was read.
    const meanwhile: NotedMeanwhile = new Map();
    // What a gathering remembers from one hand-over to the next (`GatherHeld`), whichever run
    // of the source each is in.
    const gatherHeld = gatherHeldOf(host.kept);
    // When the account last wrote in a place, as the connection hears it, the latest so many.
    const own = (
      place: string,
      moment: string,
      live: { readonly place: string; readonly lets: boolean },
    ): void => {
      const was = gatherHeld.own.get(place);
      heldLatest(gatherHeld.own, place, was !== undefined && before(moment, was) ? was : moment);
      // What a read after a gap holds of there from before it is let go at once, so that no
      // wake counts it: the account was there since.
      watch.left()?.places.own(place, moment);
      // Whoever wrote there before is answered: what they write next wakes at once for a
      // while. A message of a channel outside any thread makes the thread it begins live,
      // where an answer to it stands; and only in a direct conversation or a thread does the
      // account's word let go of what waited there before it.
      outside?.own(live.place, Number(moment) * 1000, live.lets);
    };
    const note = (noted: Noted): void => {
      if (!gathers) {
        return;
      }
      seen.set(noted.channel, noted);
      noteMeanwhile(meanwhile, noted.channel, noted.ts);
      const name = freshAs(noted.channel);
      const was = host.kept.get(name);
      keep(host.kept, name, was !== undefined && before(was, noted.ts) ? was : noted.ts);
    };
    // When the source last handed over what it gathered, or first listened, by the runner's clock.
    const gatheredAt = (): number | undefined => {
      const last = host.kept.get(KEPT_GATHERED);
      return last === undefined ? undefined : Math.round(Number(last) * 1000);
    };
    // How the gathering stands, for whoever asks the console of the account: counts and a
    // moment, said each time the source looks whether it is time and once it gathered. A
    // conversation left out by the account's word is counted nowhere: nothing reads it.
    const tell = async (): Promise<void> => {
      if (host.gathers === undefined) {
        return;
      }
      let waiting = 0;
      let refused = 0;
      const hears = hearsOf(host.listens(), host.kept);
      for (const name of host.kept.keys()) {
        const channel = name.slice(name.indexOf(":") + 1);
        if (KEPT_FRESH.test(name) && !hears.leftOut(channel)) {
          // One that was said to fail is counted by the word kept for it, and once.
          waiting += saidToFail(host.kept, channel) ? 0 : 1;
        } else if (KEPT_REFUSED.test(name) && !hears.leftOut(channel)) {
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
    // The moment the source last knew itself to listen is kept while a connection stands, and
    // what was written in a gap is read once one stands again, in the background of the
    // listening and in the one order of wakes (ADR-0325, `gapWatch`).
    const watch: GapWatch<SlackLeft> = gapWatch<SlackLeft>(host, {
      name: "slack",
      keep: (name, value) => keep(host.kept, name, value),
      sweep: (pass, until, told) => sweepOf(host, pass, queue, { note }, until, told, unraised),
    });
    // Whether a connection stands, as the source's listening says it to the watch.
    let up = false;
    const listening: Pick<GapWatch, "stands" | "ended"> = {
      stands: (caught) => {
        up = true;
        watch.stands(caught);
      },
      ended: (heard) => {
        up = false;
        // Fifty connections back is days: what the console did not take then is long raised again.
        if (ends.at(-1) !== latest) {
          ends.push(latest);
          ends.splice(0, ends.length - 50);
        }
        watch.ended(heard);
      },
    };
    // What else reads the messenger beside a gather (`Among`): a read after a gap that owes a
    // place of a conversation its wake still, and the connection, for a message heard on it.
    // Nothing is owed to a read while no connection stands, since no pass of it begins then: the
    // gather reads the conversation and raises what was said to the agent itself, which the
    // read that goes on later finds woken.
    const among: Among = {
      owed: (channel) => {
        const left = watch.left();
        if (left === undefined || !up) {
          return false;
        }
        return left.places
          .places()
          .some((place) => place.startsWith(`brought:${channel}:`) && !left.handed.has(place));
      },
      awaited: (channel, ts) => onTheWay.has(markedAs(channel, ts)),
      held,
      ends,
    };
    // Once a minute the source looks whether the interval has passed since it last handed over,
    // and hands over in the one order of wakes (`gatherClock`): not while a pass of a sweep
    // reads, which the two would share the messenger's limit on requests with.
    const clock = gatherClock(
      host,
      queue,
      {
        name: "slack",
        last: gatheredAt,
        mark: (at) => keep(host.kept, KEPT_GATHERED, momentAt(at)),
        gather: async (reading) => {
          try {
            await raiseGathered(host, seen, meanwhile, now(), reading, among, gatherHeld);
          } finally {
            meanwhile.clear();
          }
        },
        tell,
        holds: () => watch.reads(),
      },
      signal,
    );
    // What outsiders wrote is handed over at an interval of its own (ADR-0354), in the one
    // order of wakes, and each look says the day's counts and looks after a hand-over that
    // waited for the agent's turn.
    const outsideClock =
      outside === undefined
        ? undefined
        : gatherClock(
            host,
            queue,
            {
              name: "slack, of people outside the console,",
              every: () => outsiderBounds(host).every,
              last: outside.handedAt,
              mark: outside.mark,
              gather: () => outside.handOver(host),
              tell: async () => {
                await outside.look(host);
                host.outside?.(outside.counts());
              },
            },
            signal,
          );
    try {
      // The messenger asks for a new connection now and then: it is opened with what is still
      // being raised carried over, which nothing of it waits for.
      while (await listen(host, token, { hear, join, note, own }, listening, signal)) {
        host.stands("waiting");
        await host.wait(REOPEN_WAIT_MS, signal);
        if (signal.aborted) {
          return;
        }
      }
    } finally {
      await clock.end();
      await outsideClock?.end();
      // A wake that waited for its writer to be done goes up now.
      outside?.end();
      // A pass under way reads no further: what it has not read or raised, the next goes on from.
      await watch.end();
      // What was heard before the source ended is raised still, with nothing more read for it:
      // neither the next connection nor a stop of the runner waits for a messenger to answer.
      await queue.end();
    }
  },
  // Where an account listens is a conversation, and an account's id is none: whom to hear is
  // said of the writer (`writer`).
  place: (where) => {
    const named = placeOf(where);
    return named === undefined || isWriter(named.conversation) ? undefined : named;
  },
  writer: (named) => (isWriter(named) ? named : undefined),
  read: (host, where, options) => readOf(host, where, options),
  say: (host, where, options) => sayOf(host, where, options),
  onlyReader: (host, where, { signal }) => onlyReaderOf(host, where, signal),
  show: (host, status, options) => showSlackStatus(host, SLACK_USER_TOKEN, status, options),
};
