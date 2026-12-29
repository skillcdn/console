// What the console takes in a text, said in one place (ADR-0358): its schemas ask it of what is
// sent, and what a messenger carries is cleaned by it before it is carried on.

/**
 * Where a text may hold something the console does not take: a control character, half of a
 * character, a separator of lines or of an annotation, and whatever Unicode has a program leave
 * out of what it shows: joiners, marks of direction, selectors and tags among them.
 */
const SUSPECT = /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\uFFF9-\uFFFB]/gu;

/**
 * Of those, what is taken wherever it stands: the fillers of Hangul, which hold the place of a
 * letter in a syllable written in parts, and are drawn as the gap they leave.
 */
const FILLERS: ReadonlySet<number> = new Set([0x115f, 0x1160, 0x3164, 0xffa0]);

/** Where a word may be broken, which shows only where it is. */
const SOFT_HYPHEN = 0xad;

/** What joins two pictures into one: a family, a profession, a flag. */
const JOINER = 0x200d;
const PICTURE_BEFORE = /\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?$/u;
const PICTURE_AFTER = /^\p{Extended_Pictographic}/u;

/**
 * Whether a joiner stands where Unicode joins two emoji: after a pictograph, with the selector
 * or the skin tone it has, and before another. By what the characters are and not by a list of
 * the pictures there are, since a phone newer than the console makes ones no list has.
 */
const joinsPictures = (value: string, at: number): boolean =>
  PICTURE_BEFORE.test(value.slice(Math.max(0, at - 5), at)) &&
  PICTURE_AFTER.test(value.slice(at + 1, at + 3));

/** The flag of a region: a black flag, three to six letters and digits written in tags, and the tag that ends them. */
const BLACK_FLAG = "\u{1F3F4}";
const REGION_TAGS = /^[\u{E0030}-\u{E0039}\u{E0061}-\u{E007A}]{3,6}\u{E007F}/u;

/** A variation selector: it says how the character before it is drawn, and is none of its own. */
const SELECTOR = /^\p{Variation_Selector}$/u;

/**
 * A selector where Unicode gives it a meaning, at the end of a text: the two that choose between
 * a picture and its plain form after an emoji, the bases of a keycap and the pictographs held for
 * later among them; those of an ideograph's forms after an ideograph; Mongolian's own after its
 * letters. There are 260 of them, so one taken after any character at all would carry a byte
 * beside each, which nobody sees; and a second one follows none of these.
 *
 * Of the forms of ideographs, those that name one: U+FE00 to U+FE02 in Unicode's
 * StandardizedVariants, and up to U+E011F, the highest in its Ideographic Variation Database
 * (2025-07-14). A form registered past it is refused until this says so.
 */
const SELECTS = new RegExp(
  [
    "[\\p{Emoji}\\p{Extended_Pictographic}][\\uFE0E\\uFE0F]",
    "\\p{Unified_Ideograph}[\\uFE00-\\uFE02\\u{E0100}-\\u{E011F}]",
    "(?=\\p{L})\\p{Script=Mongolian}[\\u180B-\\u180D\\u180F]",
  ]
    .map((each) => `(?:${each})$`)
    .join("|"),
  "u",
);

/**
 * What a reader does not see where it stands: a space of any kind, a control or a format
 * character, whatever Unicode has a reader leave out, the fillers and the soft hyphen among
 * them, and the blank of the braille patterns, which is drawn as nothing.
 */
const UNSEEN = /[\p{White_Space}\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/u;
const UNSEEN_ALL = new RegExp(UNSEEN.source, "gu");
/** As {@link UNSEEN}, but for a plain space, which words have between them. */
const UNSEEN_BUT_SPACE =
  /(?! )[\p{White_Space}\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/u;

/**
 * Whether what stands directly before a place is a character one sees: never another that is not
 * shown, so that none stands in a run.
 */
function followsSeen(value: string, at: number): boolean {
  const before = [...value.slice(Math.max(0, at - 2), at)].at(-1);
  return before?.isWellFormed() === true && !UNSEEN.test(before);
}

/** A character the console does not take in a text: where it stands in the string, and what it is. */
interface Refused {
  readonly at: number;
  readonly codePoint: number;
}

/**
 * The characters of a text the console does not take, in order (ADR-0358): every control
 * character, half of a character, and every character that is not shown and hides or misleads by
 * it. What is not shown and taken all the same: the fillers of Hangul; one soft hyphen, directly
 * after a character one sees; one variation selector, directly after a character it has a meaning
 * for; the tags of a region's flag; and with `multiline`, which is a text somebody reads, line
 * breaks, tabs, and the joiner between two emoji. A line, which is compared with others as a name
 * or a title is, holds none of these last. Linear in the text.
 */
function* refusedIn(value: string, multiline: boolean): Generator<Refused> {
  /** Up to where the tags belong to a flag. */
  let ofFlag = 0;
  for (const { 0: character, index: at } of value.matchAll(SUSPECT)) {
    const codePoint = character.codePointAt(0) ?? 0;
    if (at < ofFlag || FILLERS.has(codePoint)) {
      continue;
    }
    if (codePoint === 0x09 || codePoint === 0x0a || codePoint === 0x0d) {
      if (multiline) {
        continue;
      }
    } else if (codePoint === JOINER) {
      if (multiline && joinsPictures(value, at)) {
        continue;
      }
    } else if (codePoint === SOFT_HYPHEN) {
      if (followsSeen(value, at)) {
        continue;
      }
    } else if (SELECTOR.test(character)) {
      if (SELECTS.test(value.slice(Math.max(0, at - 2), at) + character)) {
        continue;
      }
    } else if (value.slice(Math.max(0, at - 2), at) === BLACK_FLAG) {
      const tags = REGION_TAGS.exec(value.slice(at, at + 14));
      if (tags !== null) {
        ofFlag = at + tags[0].length;
        continue;
      }
    }
    yield { at, codePoint };
  }
}

/**
 * True when a text holds a character the console does not take: `refusedIn` says which those
 * are. With `multiline` the text is one a reader reads, a body or a comment, which keeps its line
 * breaks and tabs and an emoji joined from several.
 */
export function hasForbiddenCodePoint(value: string, multiline = false): boolean {
  return refusedIn(value, multiline).next().done !== true;
}

/** The character a text was refused for, and its place as a reader counts. */
export interface TextProblem {
  /** The character, as Unicode writes a code point: `U+200B`. */
  readonly codePoint: string;
  /** The line it stands on, from one. */
  readonly line: number;
  /** Which character of that line it is or belongs to, from one, each counted once however many code points it is made of. */
  readonly at: number;
}

const GLYPHS = new Intl.Segmenter("en", { granularity: "grapheme" });

/**
 * The first character of a text the console does not take, and where it stands, or nothing for a
 * text it takes: what every refusal of a text is made of, so that whoever wrote it finds the
 * place. One that belongs to the character before it, a joiner say, is said at that one's place.
 */
export function textProblem(value: string, multiline = false): TextProblem | undefined {
  const first = refusedIn(value, multiline).next();
  if (first.done === true) {
    return undefined;
  }
  const { at, codePoint } = first.value;
  let line = 1;
  let begins = 0;
  for (const end of value.slice(0, at).matchAll(/\r\n?|\n/g)) {
    line += 1;
    begins = end.index + end[0].length;
  }
  let counted = 0;
  const upTo = value.slice(begins, at + (codePoint > 0xffff ? 2 : 1));
  for (const _ of GLYPHS.segment(upTo)) {
    counted += 1;
  }
  return {
    codePoint: `U+${codePoint.toString(16).toUpperCase().padStart(4, "0")}`,
    line,
    at: counted,
  };
}

/** What a refusal says of a text's character, after the name of the field: in English, for a program and whoever runs it. */
export function textProblemWords(problem: TextProblem): string {
  const place = problem.line === 1 ? "" : ` of line ${problem.line}`;
  return `holds a character that does not show, ${problem.codePoint}, at character ${problem.at}${place}`;
}

/** What a check of a schema is given to refuse with: the part of zod's that `takenText` uses. */
interface RefusesWith {
  addIssue(issue: {
    code: "custom";
    message: string;
    input: unknown;
    params: { readonly character: TextProblem };
  }): void;
}

/**
 * The check every schema of a text the console takes asks, given to `superRefine`: a character
 * it does not take is refused by its name and its place, in words, and beside them as they are
 * (`params.character`), for a page that says it in its reader's language.
 */
export const takenText =
  (multiline = false) =>
  (value: string, refused: RefusesWith): void => {
    const character = textProblem(value, multiline);
    if (character !== undefined) {
      refused.addIssue({
        code: "custom",
        message: textProblemWords(character),
        input: value,
        params: { character },
      });
    }
  };

/**
 * Whether a text has something in it a reader sees. A line of spaces, fillers or soft hyphens
 * alone is accepted by {@link hasForbiddenCodePoint}, which refuses what misleads, and is drawn
 * as an empty line: where a line is shown to anyone under the console's name, ask this too.
 */
export function hasVisibleCharacter(value: string): boolean {
  return value.replace(UNSEEN_ALL, "") !== "";
}

/**
 * Whether a text holds a character a reader does not see, a plain space aside. For an address,
 * which has no use for one and reads as another address with one in it.
 */
export function hasUnseenCharacter(value: string): boolean {
  return UNSEEN_BUT_SPACE.test(value);
}

/** A space of any width: it stands between words, and is drawn as the gap it is. */
const SPACE = /^\p{Zs}$/u;

/**
 * Whether a text holds a character that hides: one a reader does not see, a space between words
 * aside, of whatever width, and a variation selector aside where it has a meaning, by the rule
 * every text is held to. For words shown to anyone under the console's name, which an agent reads
 * whole and a person as drawn, and stricter than what the console takes in any text
 * (`hasForbiddenCodePoint`): a filler or a soft hyphen is refused here too, the tags of any flag,
 * and a joiner, so an emoji joined from several is not taken where this is asked.
 */
export function hasHiddenCharacter(value: string): boolean {
  let before = "";
  for (const character of value) {
    const hides = SELECTOR.test(character)
      ? !SELECTS.test(before + character)
      : UNSEEN.test(character) && !SPACE.test(character);
    if (hides) {
      return true;
    }
    before = character;
  }
  return false;
}

/**
 * The string with what the console accepts of it and nothing else: well-formed, and without the
 * characters it does not take, or with `instead` in the place of each. For words that came from
 * elsewhere and are carried on as someone's, a message of a messenger say, where refusing the
 * whole for one character that does not show would lose what was said. With `multiline`, line
 * breaks and tabs stay, and an emoji joined from several stays one picture. What it answers is
 * taken as it is: a character is kept by what stands directly beside it, and that is kept too.
 */
export function withoutForbiddenCodePoints(value: string, multiline = false, instead = ""): string {
  const text = value.toWellFormed();
  let kept = "";
  let from = 0;
  for (const { at, codePoint } of refusedIn(text, multiline)) {
    kept += `${text.slice(from, at)}${instead}`;
    from = at + (codePoint > 0xffff ? 2 : 1);
  }
  return kept + text.slice(from);
}

/**
 * The end of a text cut within one character: a joiner with nothing after it, or a flag's tags
 * without their end, with the joiner that joined the flag to a picture before it.
 */
const CUT_OPEN = /(?:\u200D|\u200D?\u{1F3F4}[\u{E0030}-\u{E0039}\u{E0061}-\u{E007A}]+)$/u;

/**
 * The first `most` characters of a text, and never half of one, as a reader counts them: an emoji
 * joined from several, a letter with its marks and a flag stay whole or are left out, so that a
 * text the console takes is one it takes when it is cut. Where the first alone is longer than
 * `most`, as much of it as is taken.
 */
export function firstOf(text: string, most: number): string {
  if (text.length <= most) {
    return text;
  }
  // The character at the cut is judged by what stands before it and by itself.
  const whole = GLYPHS.segment(text.slice(0, most + 2)).containing(most)?.index ?? 0;
  if (whole > 0) {
    return text.slice(0, whole);
  }
  const last = text.charCodeAt(most - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? most - 1 : most).replace(CUT_OPEN, "");
}
