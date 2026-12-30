import { hasVisibleCharacter, refusedIn } from "../text.js";

// What Markdown leaves out of what it draws, drawn as it was written (ADR-0359): an agent reads
// the text as it is kept, and a person the page, so a sentence that only one of them is shown is
// a way to tell the agent something behind the person's back.

/** What the tree of a text is made of, as far as it is read here: as written, then as drawn. */
export interface TextNode {
  readonly type?: string;
  readonly tagName?: string;
  properties?: Readonly<Record<string, unknown>>;
  value?: string;
  children?: readonly TextNode[];
  url?: string;
  alt?: string | null;
  title?: string | null;
  /** Of a table, how each column is set: a cell past them is not drawn. */
  align?: readonly (string | null)[] | null;
  /** What a definition, a footnote, or what refers to one is known by, and as it was written. */
  readonly identifier?: string;
  readonly label?: string | null;
  /** How a link or a picture refers to a definition: `full` where its words are not the label. */
  readonly referenceType?: string;
  readonly data?: object | undefined;
  /** Where in the text it was read from; nothing of what was made out of another after that. */
  readonly position?:
    | {
        readonly start: { readonly offset?: number | undefined };
        readonly end: { readonly offset?: number | undefined };
      }
    | undefined;
}

/** What a definition or a footnote is found by, as what draws the tree finds it. */
const idOf = (node: TextNode): string => String(node.identifier).toUpperCase();

/** What stands behind the fence a block of code begins with: its language, and words. */
const BEHIND_FENCE = /^(`{3,}|~{3,})([^\r\n]*)/;
/** The words behind the language, the block's kind; one of no language has them all. */
const BEHIND_LANGUAGE = /^\S*\s+(\S.*)$/u;
const wordsBehind = (block: string): string | undefined =>
  BEHIND_LANGUAGE.exec((BEHIND_FENCE.exec(block)?.[2] ?? "").replace(/^[ \t]+/, "").trimEnd())?.[1];

/** The names HTML has for a character that is not shown, but for those of a sign with a selector. */
const NAMED: Readonly<Record<string, string>> = {
  ApplyFunction: "\u2061",
  InvisibleComma: "\u2063",
  InvisibleTimes: "\u2062",
  NegativeMediumSpace: "\u200B",
  NegativeThickSpace: "\u200B",
  NegativeThinSpace: "\u200B",
  NegativeVeryThinSpace: "\u200B",
  NoBreak: "\u2060",
  ZeroWidthSpace: "\u200B",
  af: "\u2061",
  ic: "\u2063",
  it: "\u2062",
  lrm: "\u200E",
  rlm: "\u200F",
  shy: "\u00AD",
  zwj: "\u200D",
  zwnj: "\u200C",
};

/** What is not shown, wherever it stands: what a character is found by, in the source and as drawn. */
const UNSHOWN = "[\\p{Default_Ignorable_Code_Point}\\p{Zl}\\p{Zp}\\uFFF9-\\uFFFB]";
const UNSHOWN_ALL = new RegExp(UNSHOWN, "gu");
/**
 * One as it stands in the source: itself, or by its number or its name; a backslash makes words
 * of what follows it.
 */
const WRITTEN = new RegExp(
  `\\\\[!-\\/:-@\\[-\`\\{-~]|&(?:#(\\d{1,7})|#[xX]([\\da-fA-F]{1,6})|([A-Za-z]{2,31}));|${UNSHOWN}`,
  "gu",
);
/** Whether any may stand in a source by its number or its name: a cheap first look. */
const REFERS = /&(?:#|[A-Za-z]{2,31};)/;

/** What is not shown in a stretch of the source, in order: each character, and how it is written. */
function* unshownIn(source: string): Generator<{ character: string; as: string }, undefined> {
  for (const [as, decimal, hex, name] of source.matchAll(WRITTEN)) {
    const number =
      decimal !== undefined ? Number(decimal) : hex !== undefined ? Number.parseInt(hex, 16) : 0;
    const character =
      name !== undefined
        ? Object.hasOwn(NAMED, name) && NAMED[name]
        : number > 0
          ? number <= 0x10ffff && String.fromCodePoint(number)
          : as;
    if (character) {
      yield { character, as };
    }
  }
}

/**
 * Words with every character of them the console takes in no text as it stands in the source,
 * `&#xE0069;` say. One that stands there as itself was kept before the rule, and is left as it is.
 */
function spelled(words: string, written: ReturnType<typeof unshownIn>): string {
  const refused = new Set([...refusedIn(words, "text")].map(({ at }) => at));
  return words.replace(UNSHOWN_ALL, (character, at: number) => {
    let next = written.next();
    while (!next.done && next.value.character !== character) {
      next = written.next();
    }
    return refused.has(at)
      ? (next.value?.as ?? `&#x${character.codePointAt(0)?.toString(16).toUpperCase()};`)
      : character;
  });
}

/** How deep a text is drawn as it is nested: fifty lists within each other, or a hundred quotes. */
const MAX_NESTING = 100;
const NESTED_BLOCKS: ReadonlySet<string | undefined> = new Set(["blockquote", "list"]);
const NESTED_WORDS: ReadonlySet<string | undefined> = new Set([
  "delete",
  "emphasis",
  "link",
  "linkReference",
  "strong",
]);

/** The marks a line begins with, each of which opens a quote or a list within the one before. */
const OPENS_DEEP = new RegExp(
  `^(?:[ \\t]*(?:>|(?:[-+*]|\\d{1,9}[.)])(?=[ \\t]))){${MAX_NESTING}}`,
  "mu",
);

/**
 * Whether a line of a text opens as many quotes and lists within each other as are drawn: asked
 * before the text is read as Markdown, which takes a minute over the ten thousand a comment may
 * hold, on the page of whoever opens it.
 */
export const opensDeep = (source: string): boolean => OPENS_DEEP.test(source);

/** How many brackets, or stretches of stars, underlines and tildes, are read as marks in one paragraph. */
const MAX_MARKS = 1000;

/** What reads a stretch of Markdown, as far as it is asked here: once for each paragraph, heading or cell. */
type Reads = (this: object, effects: unknown, ok: unknown, nok: () => undefined) => () => undefined;

/**
 * Gives a text up whose paragraph holds more marks than are read in a moment: each closing one is
 * looked for among all before it, and a comment of nothing but `]` took half a minute, a document
 * of them many, on the page of whoever opened it. A plugin of what reads Markdown: it is asked at
 * each such mark before the mark is, counts it, and leaves it to be read.
 */
export function boundMarks(this: { data(): object }): void {
  const counted = new WeakMap<object, number>();
  const tokenize: Reads = function (_effects, _ok, nok) {
    const count = (counted.get(this) ?? 0) + 1;
    if (count > MAX_MARKS) {
      throw new RangeError("a paragraph holds more marks than are read");
    }
    counted.set(this, count);
    return nok;
  };
  const mark = { name: "countedMark", tokenize };
  const data = this.data() as { micromarkExtensions?: unknown[] };
  data.micromarkExtensions = [
    ...(data.micromarkExtensions ?? []),
    { text: Object.fromEntries([..."[]*_~"].map((sign) => [sign.charCodeAt(0), mark])) },
  ];
}

/**
 * Has what a text nests past `MAX_NESTING` drawn as it was written, as plain text. Goes down
 * level by level and calls itself on none, so that every step after it may: what is nested
 * thousands deep, a tree that calls itself does not get to the end of.
 */
export function boundNesting(root: TextNode, source: string): void {
  let level: readonly TextNode[] = [root];
  for (let depth = 1; level.length > 0; depth += 1) {
    const next: TextNode[] = [];
    for (const node of level) {
      if (depth >= MAX_NESTING) {
        node.children = node.children?.map((child) => {
          const { type, position } = child;
          const block = NESTED_BLOCKS.has(type);
          if (position === undefined || !(block || NESTED_WORDS.has(type))) {
            return child;
          }
          const value = source.slice(position.start.offset, position.end.offset);
          const words: TextNode = { type: "text", value };
          return block ? { type: "paragraph", children: [words] } : words;
        });
      }
      for (const child of node.children ?? []) {
        next.push(child);
      }
    }
    level = next;
  }
}

/**
 * Has the tree of a text draw what it would leave out: a definition nothing uses, or whose label
 * is several words no link shows; a footnote nothing refers to; a link or a picture with nothing
 * seen in it; the words behind the language of a block of code; the cells past the columns of a
 * table that hold anything, in the last of them; and a character the console takes in no text, written by its number
 * or its name. Each as it was written, as plain text, where it stands. What else is left out is
 * what ADR-0359 lists.
 *
 * `shows` says whether a picture of an address, with these words beside it, is seen on the page.
 */
export function drawAsWritten(
  root: TextNode,
  source: string,
  shows: (url: string, alt: string) => boolean,
): void {
  const from = ({ position }: TextNode): number => position?.start.offset ?? 0;
  const upTo = ({ position }: TextNode): number => position?.end.offset ?? 0;
  const words = (value: string): TextNode => ({ type: "text", value });
  const written = (node: TextNode): string => source.slice(from(node), upTo(node));
  const line = (value: string): TextNode => ({ type: "paragraph", children: [words(value)] });

  /**
   * Has a table draw the cells it has: those past its columns as words in the last, and none made
   * up where they would be more than the text has characters, a few a row under a head of thousands.
   */
  const fit = (table: TextNode): void => {
    const rows = table.children ?? [];
    const columns = table.align?.length ?? 0;
    if (columns * rows.length > source.length) {
      table.align = null;
      return;
    }
    for (const row of rows) {
      const cells = row.children ?? [];
      const last = cells[columns - 1];
      const past = cells[columns];
      if (last !== undefined && past !== undefined) {
        const rest = source.slice(from(past), upTo(cells.at(-1) ?? past));
        // One bar too many is a slip, and an empty cell tells nobody anything.
        if (/[^\s|]/.test(rest)) {
          last.children = [...(last.children ?? []), words(` ${rest}`)];
        }
        row.children = cells.slice(0, columns);
      }
    }
  };

  /** The first of each name counts, wherever it stands: what draws the tree takes that one. */
  const definitions = new Map<string, TextNode>();
  const footnotes = new Map<string, TextNode>();
  const find = (node: TextNode): void => {
    if (node.type === "table") {
      fit(node);
    }
    const into =
      node.type === "definition"
        ? definitions
        : node.type === "footnoteDefinition"
          ? footnotes
          : undefined;
    if (into?.has(idOf(node)) === false) {
      into.set(idOf(node), node);
    }
    node.children?.forEach(find);
  };
  find(root);

  /** The footnotes the text leads to, itself or by another it leads to. */
  const reached = new Set<TextNode>();
  // By a list of what is still to be visited, since each of thousands may lead to the next.
  const toVisit: TextNode[] = [root];
  for (let node = toVisit.pop(); node !== undefined; node = toVisit.pop()) {
    const to = node.type === "footnoteReference" ? footnotes.get(idOf(node)) : undefined;
    const found = to !== undefined && !reached.has(to) ? to : undefined;
    if (found !== undefined) {
      reached.add(found);
    }
    const within = node.type === "footnoteDefinition" ? undefined : node.children;
    for (const next of [...(found?.children ?? []), ...(within ?? [])]) {
      toVisit.push(next);
    }
  }

  const isSeen = (node: TextNode): boolean => {
    if (node.type === "image" || node.type === "imageReference") {
      const url = node.type === "image" ? node.url : definitions.get(idOf(node))?.url;
      return shows(url ?? "", node.alt ?? "");
    }
    return node.value === undefined
      ? node.type === "footnoteReference" || (node.children ?? []).some(isSeen)
      : hasVisibleCharacter(node.value);
  };

  /**
   * Spells out the words in a node: those made out of others, with no place of their own, by what
   * stands between the nodes beside them.
   */
  const spell = (node: TextNode): void => {
    const each = (one: TextNode, by: ReturnType<typeof unshownIn>): void => {
      if (one.type === "text" && one.value !== undefined) {
        one.value = spelled(one.value, by);
      }
      one.children?.forEach((child) => {
        each(child, by);
      });
    };
    const children = node.children ?? [];
    let begins = from(node);
    let made: ReturnType<typeof unshownIn> | undefined;
    for (const [nth, child] of children.entries()) {
      if (child.position === undefined) {
        if (made === undefined) {
          const next = children.slice(nth).find(({ position }) => position !== undefined);
          made = unshownIn(source.slice(begins, next === undefined ? upTo(node) : from(next)));
        }
        each(child, made);
        continue;
      }
      made = undefined;
      begins = upTo(child);
      if (child.type === "text") {
        each(child, unshownIn(written(child)));
        continue;
      }
      // What a picture is called, and what stands after the words of a link: its title.
      const last = child.children?.at(-1);
      const by = unshownIn(
        last?.position === undefined ? written(child) : source.slice(upTo(last), upTo(child)),
      );
      if (child.alt) {
        child.alt = spelled(child.alt, by);
      }
      if (child.title) {
        child.title = spelled(child.title, by);
      }
    }
  };
  const refers = REFERS.test(source);

  /** The definitions a link or a picture that is drawn refers to: whether one shows the label. */
  const used = new Map<string, boolean>();
  const mend = (node: TextNode): void => {
    if (refers && node.position !== undefined) {
      spell(node);
    }
    const children = node.children ?? [];
    node.children = children.flatMap((child): readonly TextNode[] => {
      switch (child.type) {
        case "footnoteDefinition":
          if (!reached.has(child)) {
            return [line(written(child))];
          }
          break;
        case "code": {
          const behind = wordsBehind(written(child));
          return behind === undefined ? [child] : [line(behind), child];
        }
        case "link":
        case "image":
        case "linkReference":
        case "imageReference":
          if (child.position !== undefined && !isSeen(child)) {
            return [words(written(child))];
          }
          if (child.type.endsWith("Reference")) {
            const id = idOf(child);
            used.set(id, used.get(id) === true || child.referenceType !== "full");
          }
          break;
      }
      if (child.children !== undefined) {
        mend(child);
      }
      return [child];
    });
  };
  mend(root);

  // Those that are left, now that what nothing leads to is words.
  definitions.clear();
  find(root);
  const define = (node: TextNode): void => {
    node.children = node.children?.flatMap((child): readonly TextNode[] => {
      if (child.type === "definition") {
        const shown = used.get(idOf(child));
        const said = shown === true || !/\s/.test((child.label ?? "").trim());
        return definitions.get(idOf(child)) !== child || shown === undefined
          ? [line(written(child))]
          : said
            ? [child]
            : [child, line(written(child))];
      }
      if (child.children !== undefined) {
        define(child);
      }
      return [child];
    });
  };
  define(root);
}
