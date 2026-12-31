import { MAX_COMMENT_MENTIONS } from "./limits.js";

// Whom a comment names (ADR-0338): `@` and what a member is called by, an agent account's handle,
// a login, the part of an address before its `@`, or the name people know them by. Read against
// the names there are, the longest first, and never by a grammar of its own, since a name has
// spaces and is of any script. The console reads it as a comment is written and keeps whom it
// named and where; the pages mark what was kept in the words they draw, reading nothing anew, and
// offer the names to whoever types an `@`; the command says which call named nobody. Pure: no I/O.

/** What is read of a member to know whether a comment names them. */
export interface NameableMember {
  readonly id: string;
  readonly login: string;
  readonly handle?: string | null | undefined;
  readonly name: string | null;
}

/** Whom a comment named, as the comment keeps it: the member, and how the text calls them. */
export interface CommentMention {
  readonly id: string;
  /** What was written after the `@`, one space where its words are parted. */
  readonly as: string;
  /** Where in the text each call by it begins, at its `@`. */
  readonly at: readonly number[];
}

/** The names a call is looked for among, made once for a text, whatever it holds. */
export interface MentionNames<T> {
  /** What each name stands for, by the name without regard to case; nothing where it may be for two. */
  readonly held: ReadonlyMap<string, T | undefined>;
  /** How long the names are that begin with a character, the longest first. */
  readonly lengths: ReadonlyMap<string, readonly number[]>;
}

/** A name found in a text: where its `@` stands, in the text as `normalize` has it. */
export interface MentionPlace<T> {
  readonly start: number;
  /** The name as it is written there, without the `@`, one space where its words are parted. */
  readonly as: string;
  readonly of: T;
}

/** What looks like a call in a text and names nobody: where its `@` stands, and the word after it. */
export interface UnknownPlace {
  readonly start: number;
  /** As written; a name that may be for two whole, and else the one word, without a particle told from it by its script. */
  readonly word: string;
  /** Whether it is a name that may be for two of those there are, and so names neither. */
  readonly shared: boolean;
}

export interface MentionsRead<T> {
  readonly named: readonly MentionPlace<T>[];
  readonly unknown: readonly UnknownPlace[];
  /** Where the `@` stands of what begins with a figure and names nobody: a name, or a time (`@3pm`). */
  readonly doubtful: readonly number[];
}

/**
 * How many calls of one text are looked at: more than any comment makes, so that one made of
 * nothing but `@` asks for no more work than another.
 */
const CALLS_READ_AT_MOST = 1000;
/** The longest word that is taken for a call which names nobody. */
const WORD_AT_MOST = 100;

const LETTER = /[\p{L}\p{N}\p{M}]/u;
/**
 * The scripts that put no space between a word and what goes with it: a particle stands right
 * after a name (`@io에게`), and after a name of one of them nothing says where it ends.
 */
const RUN_ON =
  /[\p{scx=Hangul}\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Thai}\p{scx=Lao}\p{scx=Khmer}\p{scx=Myanmar}]/u;

/** What an emoji ends with that is a sign over another character: the selector (U+FE0F) that makes an emoji of `⚠` and of `ℹ`, and the keycap (U+20E3) around a `1`, whose letter and figure are of no word. */
const DRAWN = /^(?:\ufe0e|\ufe0f|\u20e3)$/;
/** A figure in a circle, or the like, which numbers what stands after it: `①@mira`. */
const NUMBERS = /\p{No}/u;
/** Such a figure, or a `2` in its keycap (U+FE0F, U+20E3), right before a call, which is of no word before it: the `②` of `①@mira②@bob`. */
const NUMBERS_NEXT = /(?:\p{No}|\p{N}\ufe0f?\u20e3)[*_~]*@/uy;
/** The marks of emphasis. */
const MARK = /[*_~]/;
/** The word after an `@`, up to what numbers the next call. */
const WORD = new RegExp(
  `^[\\p{L}\\p{N}](?:(?!${NUMBERS_NEXT.source})[\\p{L}\\p{N}\\p{M}_.@-])*`,
  "u",
);

/** A text without regard to case, every character where it was. */
function folded(text: string): string {
  const lower = text.toLowerCase();
  return lower.length === text.length
    ? lower
    : Array.from(text, (one) => {
        const small = one.toLowerCase();
        return small.length === one.length ? small : one;
      }).join("");
}

const charAt = (text: string, at: number): string => {
  const point = text.codePointAt(at);
  return point === undefined ? "" : String.fromCodePoint(point);
};
const charBefore = (text: string, at: number): string => {
  const last = text.charCodeAt(at - 1);
  return last >= 0xdc00 && last <= 0xdfff && at > 1 ? charAt(text, at - 2) : text.charAt(at - 1);
};

/** Whether a character is of a word whose script parts it from the next. */
const parted = (char: string): boolean => LETTER.test(char) && !RUN_ON.test(char);

/** Whether a word goes on at a place. A `_` goes on with it where a letter follows, and is a mark of emphasis where none does. */
function goesOnAt(text: string, at: number): boolean {
  let marks = at;
  while (text.charAt(marks) === "_") {
    marks += 1;
  }
  const next = charAt(text, marks);
  NUMBERS_NEXT.lastIndex = marks;
  if (NUMBERS_NEXT.test(text)) {
    return false;
  }
  return marks > at
    ? LETTER.test(next)
    : parted(next) && !DRAWN.test(text.charAt(marks + next.length));
}

/** Whether a name that is written up to a place ends there, and is not the beginning of another word. */
function endsAt(text: string, end: number): boolean {
  const last = charBefore(text, end);
  return (
    (last !== "_" && !parted(last)) ||
    // A call begins right after such a sign, and so the name that ends in it is over there.
    (text.charAt(end) === "@" && (NUMBERS.test(last) || DRAWN.test(last))) ||
    !goesOnAt(text, /^[-./@]$/.test(text.charAt(end)) ? end + 1 : end)
  );
}

/**
 * Where a call ends with what goes with its name, a particle and the marks of its emphasis, so
 * that one after a `/` there is read: `@io님/@mira`, `**@io**님/@mira`.
 */
function pastCall(text: string, end: number): number {
  let at = end;
  for (const goes of [LETTER, MARK, RUN_ON]) {
    for (let char = charAt(text, at); goes.test(char); char = charAt(text, at)) {
      at += char.length;
    }
  }
  return at;
}

/** Whether the `@` at a place begins a word; `ended` is where the call before it did (`pastCall`), whether or not it names anyone. */
function beginsAt(text: string, at: number, ended: number): boolean {
  // A `_` before it is a mark of emphasis where no letter stands before that.
  let marks = at;
  while (text.charAt(marks - 1) === "_") {
    marks -= 1;
  }
  const before = charBefore(text, marks);
  if (before === "/" && marks - 1 === ended) {
    return true;
  }
  if (
    /^[./@-]$/.test(before) ||
    (LETTER.test(before) && !DRAWN.test(before) && !NUMBERS.test(before))
  ) {
    return false;
  }
  if (marks < at) {
    return true;
  }
  // `\@` is an `@` that calls nobody, and `\\@` a backslash and a call.
  let slashes = 0;
  while (text.charAt(at - 1 - slashes) === "\\") {
    slashes += 1;
  }
  return slashes % 2 === 0;
}

/** A name with one space between its words and none around them. */
const nameOf = (name: string): string => name.normalize().replaceAll(/\s+/g, " ").trim();

/** The names of a listing, each with what it stands for; the first of two that are the same holds. */
export function mentionNames<T>(
  entries: Iterable<readonly [name: string, of: T | undefined]>,
): MentionNames<T> {
  const held = new Map<string, T | undefined>();
  const lengths = new Map<string, Set<number>>();
  for (const [name, of] of entries) {
    const key = folded(nameOf(name));
    if (held.has(key) || !LETTER.test(key)) {
      continue;
    }
    held.set(key, of);
    const first = key.charAt(0);
    lengths.set(first, (lengths.get(first) ?? new Set()).add(key.length));
  }
  return {
    held,
    lengths: new Map(
      [...lengths].map(([first, among]) => [first, [...among].sort((one, other) => other - one)]),
    ),
  };
}

/**
 * The names some members are called by. A handle stands for its agent account and a login for its
 * member, whoever else goes by the word. The part of an address before its `@` and the name
 * people know a member by stand for them only where nobody else among the members has it: a call
 * that may be for two is for nobody, and is never guessed, nor read as a shorter name.
 */
export function namesOfMembers<T extends NameableMember>(members: readonly T[]): MentionNames<T> {
  const logins = new Map<string, T | undefined>();
  const others = new Map<string, T | undefined>();
  const put = (among: Map<string, T | undefined>, name: string, member: T) => {
    const key = folded(nameOf(name));
    among.set(key, among.has(key) && among.get(key)?.id !== member.id ? undefined : member);
  };
  for (const member of members) {
    put(logins, member.login, member);
    const at = member.login.indexOf("@");
    if (at > 0) {
      put(others, member.login.slice(0, at), member);
    }
    put(others, member.name ?? "", member);
  }
  return mentionNames([
    ...members.flatMap((member) =>
      typeof member.handle === "string" ? [[member.handle, member] as const] : [],
    ),
    ...logins,
    ...others,
  ]);
}

/**
 * A word without the particle at its end, where its script tells the one from the other:
 * `everyone` of `everyone은`. Never one that would have been read as a name there, so `io_에게`
 * stays whole, nor of a word that holds both otherwise: `개발1팀`.
 */
function calledIn(word: string): string {
  const all = Array.from(word);
  const from = all.findIndex((char) => RUN_ON.test(char));
  return LETTER.test(all[from - 1] ?? "") && all.slice(from).every((char) => RUN_ON.test(char))
    ? all.slice(0, from).join("")
    : word;
}

/**
 * The word after an `@` that names nobody, where it looks like a call, and where what is written
 * together with it ends: not `@types/node`, nor a word without end. One that begins with a figure
 * may be a name or a time.
 */
function wordAt(
  text: string,
  at: number,
): { word: string; end: number; doubtful: boolean } | undefined {
  const word = WORD.exec(text.slice(at, at + WORD_AT_MOST + 1))?.[0] ?? "";
  if (word === "" || word.length > WORD_AT_MOST) {
    return undefined;
  }
  const next = at + word.length;
  if (text.charAt(next) === "/" && goesOnAt(text, next + 1)) {
    return undefined;
  }
  const bare = word.replace(/[_.@-]+$/, "");
  return { word: calledIn(bare), end: at + bare.length, doubtful: /^\p{N}/u.test(word) };
}

/**
 * A text with one space for each run of white space, as a name is held, so that a name is found
 * over the end of a line; and where each character of it stood. A blank line parts what is around
 * it, and no name goes over one.
 */
function spaced(text: string): { readonly source: string; readonly stood: readonly number[] } {
  let source = "";
  const stood: number[] = [];
  let from = 0;
  const take = (end: number) => {
    source += text.slice(from, end);
    for (; from < end; from += 1) {
      stood.push(from);
    }
  };
  for (const { 0: run, index } of text.matchAll(/\s+/g)) {
    take(index);
    source += run.split("\n").length > 2 ? "\n" : " ";
    stood.push(index);
    from = index + run.length;
  }
  take(text.length);
  return { source, stood };
}

/** The names in a text that is read as it is, with no Markdown in it. */
function mentionsInText<T>(text: string, names: MentionNames<T>): MentionsRead<T> {
  const { source, stood } = spaced(text);
  const low = folded(source);
  const named: MentionPlace<T>[] = [];
  const unknown: UnknownPlace[] = [];
  const doubtful: number[] = [];
  let ended = -1;
  let looked = 0;
  let from = 0;
  while (looked < CALLS_READ_AT_MOST) {
    const start = low.indexOf("@", from);
    if (start === -1) {
      break;
    }
    from = start + 1;
    if (!beginsAt(low, start, ended)) {
      continue;
    }
    looked += 1;
    const length = names.lengths.get(low.charAt(from))?.find((one) => {
      const end = from + one;
      return end <= low.length && names.held.has(low.slice(from, end)) && endsAt(low, end);
    });
    const place = stood[start] ?? start;
    if (length === undefined) {
      const called = wordAt(source, from);
      if (called !== undefined) {
        ended = pastCall(source, called.end);
        if (called.doubtful) {
          doubtful.push(place);
        } else {
          unknown.push({ start: place, word: called.word, shared: false });
        }
      }
      continue;
    }
    const end = from + length;
    const as = source.slice(from, end);
    const of = names.held.get(low.slice(from, end));
    if (of === undefined) {
      unknown.push({ start: place, word: as, shared: true });
    } else {
      named.push({ start: place, as, of });
    }
    from = end;
    ended = pastCall(source, end);
  }
  return { named, unknown, doubtful };
}

// What a comment holds that calls nobody: code, what someone else said, an address. Left blank
// where it stands, by a character no name has, so that what is around it is read as it was.

/** The mark an item of a list begins with, which is never longer than is looked at for it. */
const ITEM = /^(?:[-*+]|\d{1,9}[.)])(?=[ \t]|$)/;
const ITEM_AT_MOST = 11;
/** An item that may begin under a paragraph which goes on: one with words, that counts from 1. */
const ITEM_UNDER = /^(?:[-*+]|1[.)])[ \t]+\S/;
const FENCE = /^(`{3,}(?=[^`]*$)|~{3,})/;
/** A line that is a block of its own, which no paragraph goes on from: a heading, a rule. */
const ALONE = /^(?:#{1,6}(?:[ \t]|$)|([-*_])[ \t]*(?:\1[ \t]*){2,}$)/;
/** The line under a paragraph that makes a heading of it. */
const UNDER = /^(?:=+|-+)$/;
/** The line under the head of a table, which has a bar or a colon in it. */
const TABLE = /^(?=.*[|:])\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?$/;
/** How many columns further in than what it stands in a line is code. */
const CODE_FROM = 4;
/** What a quoted line begins with, before its words: the marks of quotations and of items in them. */
const QUOTED = /^(?:[ \t]{0,4}(?:>|(?:[-*+]|\d{1,9}[.)])(?=[ \t]|$)))+[ \t]?/;
/** What a quoted line holds that is no paragraph's: nothing, a block of its own, code. */
const quotedAlone = (words: string, open: boolean): boolean => {
  const said = words.trimStart();
  return (
    said === "" || FENCE.test(said) || ALONE.test(said) || (!open && /^(?: {4}|\t)/.test(words))
  );
};
/** An address as it is, and what a link's words lead to: a place with no space in it, or in brackets of its own, and a title. */
const ADDRESS =
  /(?:[a-z][a-z0-9+.-]{0,30}:\/\/|www\.)[^\s<>\0]+|\]\(\s*(?:(?:<[^<>\n\0]*>|(?!<)(?:[^\s()\0]|\([^\s()\0]*\))+)(?:\s+(?:"(?:[^"\\\0]|\\[^\0])*"|'(?:[^'\\\0]|\\[^\0])*'|\((?:[^()\\\0]|\\[^\0])*\)))?\s*)?\)/gi;

const blank = (text: string): string => "\0".repeat(text.length);

/** A paragraph without its code and its addresses. A span of code ends at as many backticks as it began with. */
function paragraphRead(text: string): string {
  const runs = [...text.matchAll(/`+/g)].map((run) => {
    let slashes = 0;
    while (text.charAt(run.index - 1 - slashes) === "\\") {
      slashes += 1;
    }
    // A backslash takes the first backtick of what would begin a span, and none of what ends one.
    const taken = slashes % 2;
    const { length } = run[0];
    return { opens: run.index + taken, asks: length - taken, length, ends: run.index + length };
  });
  // Where the span each run would begin ends, found from the last run back, each asked for once.
  const next = new Map<number, number>();
  const ends = new Array<number | undefined>(runs.length);
  for (let at = runs.length - 1; at >= 0; at -= 1) {
    const run = runs[at];
    if (run !== undefined) {
      ends[at] = next.get(run.asks);
      next.set(run.length, at);
    }
  }
  let read = "";
  let from = 0;
  for (let at = 0; at < runs.length; at += 1) {
    const run = runs[at];
    const last = ends[at];
    const until = last === undefined ? undefined : runs[last]?.ends;
    if (run === undefined || last === undefined || until === undefined) {
      continue;
    }
    read += text.slice(from, run.opens) + blank(text.slice(run.opens, until));
    from = until;
    at = last;
  }
  return (read + text.slice(from)).replaceAll(ADDRESS, blank);
}

/** Where the bars stand that part the cells of a table's row: one behind a backslash is a cell's own. */
const barsIn = (row: string): number[] =>
  [...row.matchAll(/\\[\\|]|\|/g)].flatMap(({ 0: found, index }) => (found === "|" ? [index] : []));

/** How many cells a table's row has, those of the bars around it not among them. */
function cellsIn(row: string): number {
  const said = row.trim();
  const bars = barsIn(said);
  const around = Number(bars[0] === 0) + Number(bars.at(-1) === said.length - 1);
  return bars.length + 1 - around;
}

/** A table's row, whose cells are each read alone: neither code nor an address goes on over a bar. */
function rowRead(row: string): string {
  let from = 0;
  const cells = [...barsIn(row), row.length].map((bar) => {
    const cell = paragraphRead(row.slice(from, bar));
    from = bar + 1;
    return cell;
  });
  return cells.join("\0");
}

/** Where a line goes on after the white space at a place, and in which column: a tab ends at each fourth. */
function wordsFrom(line: string, from: number, start: number): { at: number; column: number } {
  let at = from;
  let column = start;
  for (; line.charAt(at) === " " || line.charAt(at) === "\t"; at += 1) {
    column += line.charAt(at) === " " ? 1 : 4 - (column % 4);
  }
  return { at, column };
}

/** A line of a paragraph, and whether it is quoted: read with the others, and naming nobody. */
interface ParagraphLine {
  readonly line: string;
  readonly quoted: boolean;
}

/**
 * The lines of one paragraph, read as one: what is code or an address may go on over their ends.
 * From `head` on they are the rows of a table.
 */
function linesRead(lines: readonly ParagraphLine[], head = lines.length): string {
  let whole = "";
  for (const [at, { line }] of lines.slice(0, head).entries()) {
    const over = lines[at - 1]?.line;
    // A line with a bar may be a table's row, and no name goes on from one row into the next.
    const end = over === undefined ? "" : (over + line).includes("|") ? "\0" : "\n";
    whole += end + line;
  }
  const read = [
    ...(head > 0 ? [paragraphRead(whole)] : []),
    ...lines.slice(head).map(({ line }) => rowRead(line)),
  ].join("\0");
  let said = "";
  for (const { line, quoted } of lines) {
    const part = read.slice(said.length, said.length + line.length + 1);
    said += quoted ? blank(part) : part;
  }
  return said;
}

/** A comment's Markdown with nothing in it that calls nobody, every character of the rest where it was. */
function callsRead(markdown: string): string {
  let read = "";
  const put = (said: string, end = "\n") => {
    read += said + end;
  };
  let paragraph: ParagraphLine[] = [];
  /** Which line of the paragraph is the head of a table, under whose rows any item may begin. */
  let table: number | undefined;
  /** What the line over this one says, without what it stands in, where it may be the head of a table. */
  let over: string | undefined;
  let fence: string | undefined;
  /** The items of lists a line stands in, the innermost last, by the column their words begin at. */
  const items: number[] = [];
  /** Whether the line over this one began an item and said nothing in it. */
  let bare = false;
  const close = (end?: string) => {
    if (paragraph.length > 0) {
      put(linesRead(paragraph, table), end);
      paragraph = [];
      table = undefined;
    }
  };
  // A line end of two characters is one here, with a space before it, so that all stays in its place.
  for (const line of markdown.replaceAll("\r\n", " \n").split("\n")) {
    let { at, column } = wordsFrom(line, 0, 0);
    if (bare && at === line.length) {
      // An item holds one empty line before its words, its own, and ends at a second.
      items.pop();
    }
    bare = false;
    // From the outside in, each item standing further in than the one before: no more of them are
    // looked at than the line has white space for, however many are open over it.
    let depth = 0;
    while ((items[depth] ?? Number.POSITIVE_INFINITY) <= column) {
      depth += 1;
    }
    // A fence stands in its item, and ends with it where nothing closed it before.
    if (fence !== undefined && (depth === items.length || line.trim() === "")) {
      const mark = /^(`{3,}|~{3,})\s*$/.exec(line.slice(at))?.[1];
      if (mark?.startsWith(fence) === true && column - (items.at(-1) ?? 0) < CODE_FROM) {
        fence = undefined;
      }
      put(blank(line));
      continue;
    }
    // No line goes on with a table's words from further out, nor from as far in as code stands.
    const left = table !== undefined && depth < items.length;
    if (left || (table !== undefined && column - (items[depth - 1] ?? 0) >= CODE_FROM)) {
      close();
    }
    const open = paragraph.length > 0;
    // Whether the line stands in all that the paragraph over it does, and so may be a part of it
    // alone: one that stands further out goes on with its words, or begins what comes after it.
    const quoting = paragraph[0]?.quoted === true;
    const within = open && !quoting && depth === items.length;
    // Further in, a line is code, but where a paragraph goes on: no block begins in one there.
    const deep = column - (items[depth - 1] ?? 0) >= CODE_FROM;
    let code = deep && !open;
    if (!open && line.trim() !== "") {
      items.length = depth;
    }
    const itemAt = () => ITEM.exec(line.slice(at, at + ITEM_AT_MOST));
    const rest = line.slice(at);
    let item: RegExpExecArray | null =
      deep || ALONE.test(rest) || (within && table === undefined && !ITEM_UNDER.test(rest))
        ? null
        : itemAt();
    const begun: boolean = item !== null;
    if (begun) {
      close();
      items.length = depth;
    }
    while (item !== null) {
      const marked = column + item[0].length;
      const words = wordsFrom(line, at + item[0].length, marked);
      code = words.column - marked > CODE_FROM;
      items.push(code || words.at === line.length ? marked + 1 : words.column);
      ({ at, column } = words);
      item = code ? null : itemAt();
    }
    const said = line.slice(at).trimEnd();
    bare = begun && said === "";
    fence = deep || code ? undefined : FENCE.exec(said)?.[1];
    const quoted = !deep && !code && said.startsWith(">");
    const alone = !deep && !code && ALONE.test(said);
    const marks = quoted ? (QUOTED.exec(said)?.[0] ?? "") : "";
    const words = said.slice(marks.length);
    // A quoted line goes on with the quotation over it, but where it begins an item.
    if (alone || (quoted && (!quoting || depth < items.length || /[^> \t]/.test(marks)))) {
      close();
    }
    if (!begun && (fence !== undefined || quoted || alone)) {
      // A block that begins under an item's words, and not in the item, ends it.
      items.length = depth;
    }
    if (
      fence !== undefined ||
      code ||
      (quoted ? quotedAlone(words, paragraph.length > 0) : said === "")
    ) {
      close();
      put(blank(line));
      continue;
    }
    paragraph.push({ line, quoted });
    if (
      within &&
      !begun &&
      !deep &&
      TABLE.test(said) &&
      over !== undefined &&
      cellsIn(over) === cellsIn(said)
    ) {
      table ??= paragraph.length - 2;
    }
    // As far in as code stands is no head, nor is the line that left a table as the pages draw it,
    // but where that begins an item.
    over = deep || (left && !begun) ? undefined : said;
    if (alone) {
      // A heading is one line, and no name goes on from it into what stands under it.
      close("\0");
    } else if (within && !deep && UNDER.test(said)) {
      close();
    }
  }
  close();
  return read.slice(0, -1);
}

/**
 * The names in what a member wrote, as Markdown (ADR-0338): each `@` that begins a word, with the
 * longest name that stands after it. Nothing is a call in code, in a quoted line or in an address,
 * nor after a backslash; a line under a quoted one that has no mark of its own is the writer's,
 * though it is drawn in the quote. The work grows with the text and with how many lengths the
 * names have, and never with how many names there are.
 */
export const mentionsIn = <T>(markdown: string, names: MentionNames<T>): MentionsRead<T> =>
  mentionsInText(callsRead(markdown.normalize()), names);

/** Where each `@` of a text stands, as it came and once its letters are composed: the same ones in both. */
function signsOf(markdown: string): { readonly came: number; readonly composed: number }[] {
  const signs = (text: string) => Array.from(text.matchAll(/@/g), ({ index }) => index);
  const composed = signs(markdown.normalize());
  return signs(markdown).map((came, nth) => ({ came, composed: composed[nth] ?? came }));
}

/** Where the calls a comment keeps stand as `mentionsIn` says it, in the text once it is composed. */
export function keptPlaces(
  markdown: string,
  mentions: readonly Pick<CommentMention, "at">[],
): ReadonlySet<number> {
  const kept = new Set(mentions.flatMap(({ at }) => at));
  return new Set(
    signsOf(markdown)
      .filter(({ came }) => kept.has(came))
      .map(({ composed }) => composed),
  );
}

/**
 * Whom a comment names among some members, as the comment keeps it: each spelling once, in the
 * order they come, `MAX_COMMENT_MENTIONS` at the most, with where each call by it begins.
 */
export function mentionsKept(
  markdown: string,
  members: readonly NameableMember[],
): readonly CommentMention[] {
  // Read as its letters are composed and said as it came.
  const placeOf = new Map(signsOf(markdown).map(({ came, composed }) => [composed, came]));
  const kept = new Map<string, { id: string; as: string; at: number[] }>();
  for (const { start, as, of } of mentionsIn(markdown, namesOfMembers(members)).named) {
    const key = folded(as);
    if (!kept.has(key) && kept.size < MAX_COMMENT_MENTIONS) {
      kept.set(key, { id: of.id, as, at: [] });
    }
    kept.get(key)?.at.push(placeOf.get(start) ?? start);
  }
  return [...kept.values()];
}

/**
 * Where a call that was kept ends in words the pages draw, whose `@` stands at a place: after what
 * is kept of it, in any case and with any white space between its words. Nothing where those are
 * not the words there.
 */
export function callEnd(text: string, at: number, as: string): number | undefined {
  let end = at + 1;
  for (const [nth, word] of as.split(" ").entries()) {
    const from = end;
    while (nth > 0 && /\s/.test(text.charAt(end))) {
      end += 1;
    }
    const parted = nth === 0 || end > from;
    if (!parted || folded(text.slice(end, end + word.length)) !== folded(word)) {
      return undefined;
    }
    end += word.length;
  }
  return end;
}

/**
 * What to write after an `@` so that it names a member: an agent account by its handle, a person
 * by the name people know them by where it names them and nobody else, or by their login. Nothing
 * where none of them does: a member whose login is another's handle, with no name of their own.
 */
export function writtenFor<T extends NameableMember>(
  member: T,
  names: MentionNames<T>,
): string | undefined {
  const called = [member.handle, member.name, member.login].map((name) => nameOf(name ?? ""));
  return called.find((as) => {
    const [first] = mentionsIn(`@${as}`, names).named;
    return first?.of.id === member.id && first.as.length === as.length;
  });
}

/**
 * The call being typed where a text's caret stands: the last `@` before it on its line that begins
 * a word, with what is typed after it, spaces among it, or nothing. For the list that offers the
 * members to name.
 */
export function callBeing(
  text: string,
  caret: number,
): { readonly start: number; readonly typed: string } | undefined {
  if (caret === 0) {
    return undefined;
  }
  const line = text.lastIndexOf("\n", caret - 1) + 1;
  for (let at = text.lastIndexOf("@", caret - 1); at >= line; at = text.lastIndexOf("@", at - 1)) {
    if (caret - at > WORD_AT_MOST) {
      return undefined;
    }
    if (beginsAt(text, at, -1)) {
      return { start: at, typed: text.slice(at + 1, caret) };
    }
    if (at === 0) {
      return undefined;
    }
  }
  return undefined;
}
