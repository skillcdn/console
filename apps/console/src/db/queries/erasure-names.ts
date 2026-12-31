import { ERASED_LOGIN, WORKSPACE_LINES, type WorkspaceLine } from "@skillcdn/console/api";
import type { CalledBy } from "../schema.js";

// Where a member's names stand in a text (ADR-0352): in the workspace's own lines, of which
// whoever erases is told, and in what was asked of a plugin's command, where they go. It finds
// letters and no person, so what it changes is held to more than what it only says.

/** A name held to what a pattern reads as nothing but itself. */
export const literally = (name: string): string => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * A letter, a mark or a digit of a script that writes its words apart: what stands beside a word
 * and makes a longer one of it. One of a script that does not is none, and neither is Hangul,
 * which puts a particle to a name of any script.
 */
const OF_A_WORD =
  "[[\\p{L}\\p{M}\\p{N}]--[\\p{sc=Hangul}\\p{sc=Han}\\p{sc=Hiragana}\\p{sc=Katakana}\\p{sc=Thai}\\p{sc=Lao}\\p{sc=Khmer}\\p{sc=Myanmar}]]";
/** What a login or a handle is written with besides. */
const OF_A_NAME = new RegExp(`${OF_A_WORD}|[_\\-]`, "v");
/** One of any script, which beside a name that has no edge there may make another of it. */
const OF_ANY_WORD = /[\p{L}\p{M}\p{N}]/v;

/** Where a name stands in a text, an `@` before it included. */
interface Place {
  readonly from: number;
  readonly to: number;
}

/**
 * Where `name` stands in `text` as a whole word: with nothing of a longer word, a login, a handle
 * or an address of the same letters before or after it. A name that begins or ends in a script
 * that writes no word apart has no edge there to ask for. A name of one character is in too many
 * words to tell anything.
 */
function placesOf(name: string | null | undefined, text: string, written = false): Place[] {
  const whole = name?.trim() ?? "";
  if ([...whole].length < 2) {
    return [];
  }
  const [first = "", last = ""] = [[...whole][0], [...whole].at(-1)];
  const before = OF_A_NAME.test(first) ? `(?<!${OF_A_WORD}|[_.@\\-])@?` : "@?";
  const after = OF_A_NAME.test(last) ? `(?!${OF_A_WORD}|[_\\-]|\\.${OF_A_WORD})` : "";
  const found = text.matchAll(
    new RegExp(`${before}${literally(whole)}${after}`, written ? "gv" : "giv"),
  );
  return [...found].map((one) => ({ from: one.index, to: one.index + one[0].length }));
}

const within = (one: Place, others: readonly Place[]): boolean =>
  others.some((other) => other.from <= one.from && one.to <= other.to);

/**
 * Which of the workspace's own lines hold one of `names`, in any case and as a whole word. What
 * stands inside a name of `shared`, which a member who is in goes by too, is a part of that and
 * none of theirs: `minji` in "Kim Minji".
 *
 * A name that is a word too, or that somebody else has whom the console does not know, is found
 * the same, so what is said of a line is to look at it.
 */
export function linesNaming(
  lines: Readonly<Partial<Record<WorkspaceLine, string | null>>>,
  names: readonly (string | null | undefined)[],
  shared: readonly (string | null | undefined)[] = [],
): WorkspaceLine[] {
  return WORKSPACE_LINES.filter((line) => {
    const text = lines[line] ?? "";
    const others = shared.flatMap((name) => placesOf(name, text));
    return names.flatMap((name) => placesOf(name, text)).some((one) => !within(one, others));
  });
}

/** What a member was called by, and the names of others that hold one of those in them. */
export interface Names {
  readonly called: readonly CalledBy[];
  readonly others: readonly string[];
}

/** What is left of something said once the member's names went from it. */
interface Unnamed<T> {
  readonly value: T;
  readonly changed: boolean;
  /** Whether a name was left that may be theirs, and that nothing tells apart. */
  readonly left: boolean;
}

/**
 * A text without the names a member was called by: each becomes `ERASED_LOGIN` where it is the
 * whole of the text, or a whole word of it. What another member goes by too is left and said; so
 * is a name that ends in a script with no edge to its words where another letter stands beside
 * it, which may make another name of it (`민지` in `민지원`). What stands inside an address that is
 * not theirs, or inside the longer name of somebody else, is none of theirs, and is left unsaid.
 */
function textUnnamed(text: string, { called, others }: Names): Unnamed<string> {
  const bare = text.trim().replace(/^@/, "");
  const alone = called.filter(({ as, written }) =>
    written ? bare === as : bare.toLowerCase() === as.toLowerCase(),
  );
  if (alone.some(({ shared }) => !shared)) {
    return { value: ERASED_LOGIN, changed: true, left: false };
  }
  const theirs: Place[] = [];
  const unsure: Place[] = [];
  const anothers = others.flatMap((name) => placesOf(name, text));
  for (const { as, shared, written } of called) {
    for (const place of placesOf(as, text, written)) {
      const rest = text.slice(place.to);
      if (within(place, anothers) || /^@[\p{L}\p{N}]/v.test(rest)) {
        continue;
      }
      const beside = [
        OF_A_NAME.test([...as][0] ?? "") ? "" : ([...text.slice(0, place.from)].at(-1) ?? ""),
        OF_A_NAME.test([...as].at(-1) ?? "") ? "" : ([...rest][0] ?? ""),
      ];
      const joined = beside.some((letter) => OF_ANY_WORD.test(letter));
      (shared || joined ? unsure : theirs).push(place);
    }
  }
  // The longest of those that begin at one place, and none that begins within another.
  theirs.sort((one, other) => one.from - other.from || other.to - one.to);
  let value = "";
  let at = 0;
  const gone: Place[] = [];
  for (const place of theirs) {
    if (place.from < at) {
      continue;
    }
    value += text.slice(at, place.from) + ERASED_LOGIN;
    at = place.to;
    gone.push(place);
  }
  return {
    value: value + text.slice(at),
    changed: gone.length > 0,
    left: alone.length > 0 || unsure.some((place) => !within(place, gone)),
  };
}

/**
 * What a plugin's command was asked with, without the names a member was called by: in every
 * text of it, however deep, and in what an object within it is keyed by; the names of the
 * arguments are the plugin's own words and stay. A key that would then stand twice is left.
 */
export function argumentsUnnamed(
  args: Readonly<Record<string, unknown>>,
  names: Names,
): Unnamed<Record<string, unknown>> {
  let changed = false;
  let left = false;
  const noted = <T>(one: Unnamed<T>): T => {
    changed ||= one.changed;
    left ||= one.left;
    return one.value;
  };
  const read = (value: unknown): unknown => {
    if (typeof value === "string") {
      return noted(textUnnamed(value, names));
    }
    if (Array.isArray(value)) {
      return value.map(read);
    }
    if (typeof value !== "object" || value === null) {
      return value;
    }
    const taken = new Set(Object.keys(value));
    return Object.fromEntries(
      Object.entries(value).map(([key, one]) => {
        const said = textUnnamed(key, names);
        if (said.changed && taken.has(said.value)) {
          left = true;
          return [key, read(one)];
        }
        taken.add(said.value);
        return [noted(said), read(one)];
      }),
    );
  };
  const value = Object.fromEntries(Object.entries(args).map(([key, one]) => [key, read(one)]));
  return { value, changed, left };
}
