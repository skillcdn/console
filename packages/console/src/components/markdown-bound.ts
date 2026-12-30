import type { TextNode } from "./markdown-written.js";

// How long a page may stand still over a text somebody wrote (ADR-0359). What reads Markdown, and
// what draws it, takes the square of a text's length over many a text: it looks ahead from each
// `<` for the `>` that ends it, back from each word for a bracket left open, and through the whole
// text at each heading that is underlined. A list of those is never whole, so nothing here is one:
// what is done is counted as it is done, and past a bound the text is given up and stands as its
// source. It is counted there and not told before, since only what reads a text knows where its
// paragraphs end, and counted and not timed, so that a text is drawn the same on every machine.

/** Over half a second, in what `COST` counts: the dearest take up to twice as long as they count. */
export const MOST_WORK = 600_000_000;

/** What each thing done takes, in nanoseconds of a desk's computer: measured, and rounded up. */
const COST = {
  /** A character gone over, each time it is. */
  character: 30,
  /** A mark of what was read so far looked at again. */
  look: 120,
  /** The words of a mark read again, a star beside another's say. */
  words: 1000,
  /** A mark carried from one list of them to another. */
  carry: 20,
  /** A mark moved along as others are put before it. */
  move: 4,
  /** A mark read, and what is made of it. */
  mark: 500,
  /** A try at what may begin at a character. */
  attempt: 300,
  /** A paragraph, a heading, a cell or an item, begun. */
  begin: 10_000,
  /** The name of a definition or a footnote compared with another. */
  name: 15,
  /** A node of the tree made an element of the page. */
  node: 10_000,
  /** One of a node's neighbours passed, by all that look for the node among them. */
  neighbour: 5,
  /** An item of a list asked whether it stands apart, by each of the others. */
  item: 5,
  /** A character of an address or a title put where a link refers to it. */
  put: 50,
  /** A character gone over once more as addresses are looked for in words. */
  search: 1,
} as const;

/** How deep a text is drawn as it is nested: fifty lists within each other, or a hundred quotes. */
const MAX_NESTING = 100;

/** Counts what is done over one text, and throws once that is more than may be. */
export class Work {
  spent = 0;
  readonly most: number;

  constructor(most = MOST_WORK) {
    this.most = most;
  }

  add(cost: number): void {
    this.spent += cost;
    if (this.spent > this.most) {
      throw new RangeError("the text takes longer to draw than a page may stand still");
    }
  }
}

/** What reads Markdown, as far as it is asked here: by the names it has for its parts. */
interface Reader {
  readonly events: unknown[];
  sliceSerialize: (mark: object, tabs?: boolean) => string;
  readonly parser: {
    readonly constructs: Record<string, Record<string, Construct | Construct[]>>;
    readonly defined: string[];
    gfmFootnotes?: string[];
  };
}
interface Effects {
  consume: (code: number | null) => undefined;
  enter: (type: string, fields?: object) => object;
}
/** One thing Markdown has, a quote or a link say: what tries whether it begins at a character. */
interface Construct {
  readonly tokenize: (this: Reader, effects: Effects, ok: unknown, nok: unknown) => unknown;
}

/**
 * A mark, as what reads Markdown keeps one: a paragraph, a bracket, a stretch of words. Whoever
 * looks back over them asks each what it is, or where it begins, and so each look is counted.
 */
class Mark {
  private readonly work: Work;
  private is = "";
  private from: object | undefined = undefined;
  readonly end: object | undefined = undefined;
  /** Of a quote, an item or a footnote: that it holds others. Some say so only once it is begun. */
  readonly _container: boolean | undefined = undefined;

  constructor(work: Work) {
    this.work = work;
  }

  get type(): string {
    this.work.add(COST.look);
    return this.is;
  }
  set type(type: string) {
    this.is = type;
  }
  get start(): object | undefined {
    this.work.add(COST.look);
    return this.from;
  }
  set start(start: object | undefined) {
    this.from = start;
  }
}

const { includes, slice, splice } = Array.prototype;

/** Has what one part of a text is read with count what is done with it, once. */
function count(work: Work, reader: Reader, effects: Effects): void {
  const { consume, enter } = effects;
  const { events, sliceSerialize } = reader;
  reader.sliceSerialize = (mark, tabs) => {
    work.add(COST.words);
    return sliceSerialize(mark, tabs);
  };
  interface Held {
    readonly mark: Mark;
    readonly at: number;
  }
  /** The quotes, the items and the footnotes that are open, each with its place among the marks. */
  const open: Held[] = [];
  /** The mark begun last, of which it is known by the next whether it holds others. */
  let last: Held | undefined;
  effects.consume = (code) => {
    work.add(COST.character);
    consume(code);
  };
  effects.enter = (type, fields) => {
    work.add(COST.mark);
    if (last?.mark._container === true) {
      const isOpen = (one: Held | undefined): boolean =>
        one === undefined ||
        (one.mark.end === undefined && (events[one.at] as unknown[] | undefined)?.[1] === one.mark);
      while (!isOpen(open.at(-1))) {
        open.pop();
      }
      if (open.push(last) > MAX_NESTING) {
        throw new RangeError("the text nests deeper than one is drawn");
      }
    }
    const mark = Object.assign(new Mark(work), fields);
    last = { mark, at: events.length };
    return enter(type, mark);
  };
  Object.defineProperties(events, {
    slice: {
      value(...within: [number?, number?]) {
        const part = slice.apply(this, within);
        work.add(COST.carry * part.length);
        return part;
      },
    },
    splice: {
      value(this: unknown[], ...edit: [number, number, ...unknown[]]) {
        work.add(COST.move * (this.length - edit[0]));
        return splice.apply(this, edit);
      },
    },
  });
}

/** Where what Markdown has may begin, each by the character it begins with. */
const PLACES = ["document", "contentInitial", "flowInitial", "flow", "string", "text"];

/**
 * Asked before anything else at the first character of a text: has everything that Markdown has
 * count what it does, and then stands aside. The lists of it are made anew for each text.
 */
function countAll(work: Work): Construct {
  const tokenize: Construct["tokenize"] = function first(effects, _ok, nok) {
    const { parser } = this;
    if (Object.hasOwn(parser.defined, "includes")) {
      return nok;
    }
    const met = new WeakSet<Effects>();
    const meet = (reader: Reader, by: Effects): void => {
      if (!met.has(by)) {
        met.add(by);
        work.add(COST.begin);
        count(work, reader, by);
      }
      work.add(COST.attempt);
    };
    const counted = new Map<Construct, Construct>();
    for (const place of PLACES) {
      const lists = parser.constructs[place] ?? {};
      for (const [character, list] of Object.entries(lists)) {
        const others = [list].flat().filter((construct) => construct.tokenize !== tokenize);
        lists[character] = others.map((construct) => {
          const same = counted.get(construct) ?? {
            ...construct,
            tokenize(by, ok, no) {
              meet(this, by);
              return construct.tokenize.call(this, by, ok, no);
            },
          };
          counted.set(construct, same);
          return same;
        });
      }
    }
    // Each definition is looked for among all others, and so is each link's that refers to one.
    parser.gfmFootnotes ??= [];
    for (const names of [parser.defined, parser.gfmFootnotes]) {
      Object.defineProperty(names, "includes", {
        value(this: string[], name: string) {
          work.add(COST.name * this.length);
          return includes.call(this, name);
        },
      });
    }
    meet(this, effects);
    return nok;
  };
  return { tokenize };
}

/** What an address of a page or of a mailbox may be made of, as they are looked for in words. */
const MAILBOX = /[-.\w+@]{40,}/g;
const ADDRESS = /\S{40,}/g;
const TRAIL = /[!"&'),.:;<>?\]}]{40,}/g;

/** How often a stretch is gone over again as addresses are looked for in it: from each place one may begin. */
function searches(words: string): number {
  let over = 0;
  for (const { 0: run } of words.matchAll(MAILBOX)) {
    for (const { index } of run.matchAll(/[-.+_@]/g)) {
      over += run.length - index;
    }
  }
  for (const { 0: run } of words.matchAll(ADDRESS)) {
    over += run.length * (run.match(/https?:\/\/|www\./gi)?.length ?? 0);
  }
  for (const { 0: run } of words.matchAll(TRAIL)) {
    over += (run.length * run.length) / 2;
  }
  return over;
}

/**
 * Tells what it takes to draw the tree of a text from here on, in one pass over it, before any of
 * it is done. Goes down by a list of what is left, since the tree may be deeper than calls go.
 */
function reckon(work: Work, root: TextNode): void {
  const nameOf = (node: TextNode): string => String(node.identifier).toUpperCase();
  /** How many characters each definition puts where it is referred to, and how often it is. */
  const puts = new Map<string, number>();
  const referred = new Map<string, number>();
  let notes = 0;
  let calls = 0;
  /** With each node, how many neighbours stand before it, and before each of those it is within. */
  const left = [{ node: root, depth: 0, before: 0, past: 0 }];
  for (let next = left.pop(); next !== undefined; next = left.pop()) {
    const { node, depth, before, past } = next;
    work.add(COST.node + COST.neighbour * (node.type === "text" ? past : before));
    const children = node.children ?? [];
    if (depth > MAX_NESTING && children.length > 0) {
      throw new RangeError("the text nests deeper than one is drawn");
    }
    switch (node.type) {
      case "text":
        work.add(COST.search * searches(node.value ?? ""));
        break;
      case "list": {
        const apart =
          node.spread === true ? 0 : children.findIndex(({ spread }) => spread === true);
        work.add(COST.item * children.length * (apart < 0 ? children.length : apart));
        break;
      }
      case "definition":
        if (!puts.has(nameOf(node))) {
          puts.set(nameOf(node), (node.url ?? "").length + (node.title ?? "").length);
        }
        break;
      case "linkReference":
      case "imageReference":
        referred.set(nameOf(node), (referred.get(nameOf(node)) ?? 0) + 1);
        break;
      case "footnoteDefinition":
        notes += 1;
        break;
      case "footnoteReference":
        calls += 1;
        // Drawn as a link set above the line, with one back beside the note, set so too.
        work.add(3 * COST.node);
        break;
    }
    for (const [nth, child] of children.entries()) {
      left.push({ node: child, depth: depth + 1, before: nth, past: past + nth });
    }
  }
  for (const [name, times] of referred) {
    work.add(COST.put * times * (puts.get(name) ?? 0));
  }
  work.add(COST.name * notes * calls);
}

/**
 * Bounds what a text takes to be read as Markdown and drawn: a plugin of what does both, added
 * after all others that change how a text is read. Past the bound, or where the text nests deeper
 * than one is drawn, it throws.
 */
export const boundWork = (work: Work = new Work()) =>
  function bound(this: { data(): object }): void {
    const data = this.data() as {
      micromarkExtensions?: unknown[];
      fromMarkdownExtensions?: unknown[];
    };
    const first = countAll(work);
    const anywhere = [...Array.from({ length: 128 }, (_, code) => String(code)), "null"];
    data.micromarkExtensions = [
      ...(data.micromarkExtensions ?? []),
      { document: Object.fromEntries(anywhere.map((character) => [character, first])) },
    ];
    // Before what looks for addresses in the words of the tree, which is done as it is made.
    data.fromMarkdownExtensions = [
      {
        transforms: [
          (root: TextNode) => {
            reckon(work, root);
          },
        ],
      },
      ...(data.fromMarkdownExtensions ?? []),
    ];
  };
