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

/** What joins two pictures into one: a family, a profession, a flag; and what words of some languages are spelled with. */
const JOINER = 0x200d;
/** What keeps two letters apart that would join, which words of other languages are spelled with. */
const NON_JOINER = 0x200c;
/** Where a line may end between two words: the space bar of a keyboard of Khmer writes it, and Thai, Lao and Burmese are typeset by it. */
const WORD_BREAK = 0x200b;
/** What sets the last vowel of a word of Mongolian apart from the letters before it. */
const VOWEL_SEPARATOR = 0x180e;
/** All of these: what a language spells or parts its words with, and nobody sees. */
const JOINERS: ReadonlySet<number> = new Set([JOINER, NON_JOINER, WORD_BREAK, VOWEL_SEPARATOR]);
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

/**
 * The scripts whose words are spelled with a joiner, each with its virama, the sign that takes
 * the vowel from the letter before it (Unicode, chapters 12 and 13): the scripts of India and Sri
 * Lanka in use today. A joiner beside the sign says which form the letter takes, a half one or a
 * whole one, and without it the word is another or is misspelled.
 */
const VIRAMAS: readonly (readonly [script: string, virama: string])[] = [
  ["Devanagari", "\u094D"],
  ["Bengali", "\u09CD"],
  ["Gurmukhi", "\u0A4D"],
  ["Gujarati", "\u0ACD"],
  ["Oriya", "\u0B4D"],
  ["Tamil", "\u0BCD"],
  ["Telugu", "\u0C4D"],
  ["Kannada", "\u0CCD"],
  ["Malayalam", "\u0D4D"],
  ["Sinhala", "\u0DCA"],
];

/**
 * The scripts in use today whose letters join to the next as they are written: U+200C beside one
 * keeps it apart from what is on its other side, as a plural or a verb of Persian is spelled, and
 * a word of another language or a number with a Persian ending.
 */
const JOINING_SCRIPTS = [
  "Arabic",
  "Syriac",
  "Nko",
  "Mongolian",
  "Mandaic",
  "Adlam",
  "Hanifi_Rohingya",
];

/**
 * The scripts whose words are written with no space between them, those a line of which is broken
 * by a dictionary (Unicode, chapters 16 and 17): U+200B says where a word ends.
 */
const UNSPACED_SCRIPTS = [
  ...["Thai", "Lao", "Khmer", "Myanmar", "Tai_Le", "New_Tai_Lue", "Tai_Tham", "Tai_Viet"],
  ...["Javanese", "Balinese"],
];

const oneOf = (scripts: readonly string[]): string =>
  `[${scripts.map((script) => `\\p{Script=${script}}`).join("")}]`;
const letterOf = (script: string): string => `(?=\\p{L})\\p{Script=${script}}`;
/** A letter or a digit of any script, and none of the fillers, which nobody sees. */
const LETTER_OR_DIGIT = "(?:(?!\\p{Default_Ignorable_Code_Point})[\\p{L}\\p{Nd}])";
const JOINING_LETTER = `(?:(?=\\p{L})${oneOf(JOINING_SCRIPTS)})`;
/** A letter, a digit or a sign of a script that writes no space between words, one that is seen. */
const UNSPACED = `(?:(?!\\p{Default_Ignorable_Code_Point})${oneOf(UNSPACED_SCRIPTS)})`;
/** A mark on a letter, a vowel or a dot say, and none that is refused: what a joiner is taken by stays when a text is cleaned. */
const MARK = "(?:(?!\\p{Default_Ignorable_Code_Point})\\p{M})";

/**
 * A joiner or a break where a language is written with one. All are told by what is directly
 * beside them, so one between letters of English is none, and neither is any of two in a run:
 * no other character that may be refused stands beside one, or it would be left alone where a
 * text is cleaned of that. In a line a tab and a line break are such ones.
 *
 * - Directly after a virama, and U+200D directly before one, which Bengali spells a common
 *   syllable with and Sinhala its touching letters (RFC 5892, appendix A, takes the first).
 * - U+200C directly after a letter of a script whose letters join, or directly before one:
 *   between two letters, as Persian spells a plural and a verb, wider than that standard, since it
 *   does so after a letter that joins to none as well; before an ending set behind a word in code, in
 *   quotes or in brackets, or a percentage; and at a word's end, as Kurdish has it.
 * - U+200D directly after such a letter where no other follows, which has it drawn as it stands
 *   within a word: the heh of a year in Persian.
 * - U+200B directly beside a character of a script that writes no space between words, whatever is
 *   on its other side, a digit, a full stop, a word of English, a space or nothing: it is what the
 *   space bar writes there.
 * - U+180E between two letters of Mongolian, and U+200C or U+200D beside a sign of Khmer that
 *   says the register of a letter (Unicode, chapters 13 and 16).
 *
 * What stands directly beside it is asked first, and the letter it belongs to only then: a text
 * of joiners alone costs little.
 */
const wordJoinerOf = (refused: string): string => {
  const noneAfter = `(?!${refused})`;
  // A selector is none of its own: what it is on is what stands before.
  const noneBefore = (joiner: string): string =>
    `(?:(?<!${refused}${joiner})|(?<=(?!${refused})[^][\\uFE00-\\uFE0F]${joiner}))`;
  return [
    `[\\u200C\\u200D](?:${VIRAMAS.map(
      ([script, virama]) => `(?<=${letterOf(script)}${MARK}?${virama}[\\u200C\\u200D])`,
    ).join("|")})`,
    `\\u200D(?:${VIRAMAS.map(
      ([script, virama]) => `(?=${virama})(?<=${letterOf(script)}${MARK}?\\u200D)`,
    ).join("|")})`,
    `\\u200C${noneAfter}(?:(?<=${JOINING_LETTER}${MARK}{0,3}\\u200C)|(?=${JOINING_LETTER})${noneBefore("\\u200C")})`,
    `\\u200D${noneAfter}(?!${LETTER_OR_DIGIT})(?<=${JOINING_LETTER}${MARK}{0,3}\\u200D)`,
    `\\u200B${noneAfter}(?:(?<=${UNSPACED}\\u200B)|(?=${UNSPACED})${noneBefore("\\u200B")})`,
    `\\u180E(?=${letterOf("Mongolian")})(?<=${letterOf("Mongolian")}[\\u180B-\\u180D\\u180F]?\\u180E)`,
    `[\\u200C\\u200D]${noneAfter}(?:(?<=(?<![\\u200C\\u200D])[\\u17C9\\u17CA][\\u200C\\u200D])|(?=[\\u17C9\\u17CA])(?<=${letterOf("Khmer")}[\\u200C\\u200D]))`,
  ].join("|");
};
const IGNORED = "\\p{Cs}\\p{Zl}\\p{Zp}\\p{Default_Ignorable_Code_Point}\\uFFF9-\\uFFFB";
/** The controls but for a tab and the ends of a line, which a text holds. */
const CONTROLS = "\\x00-\\x08\\x0B\\x0C\\x0E-\\x1F\\x7F-\\x9F";
const WORD_JOINER_IN_A_TEXT = new RegExp(wordJoinerOf(`[${IGNORED}${CONTROLS}]`), "uy");
const WORD_JOINER_IN_A_LINE = new RegExp(wordJoinerOf(`[${IGNORED}\\p{Cc}]`), "uy");

/** Whether what stands at a place is a joiner a word is spelled with, or a break between two words. */
function joinsWord(value: string, at: number, kind: TextKind): boolean {
  // Each is set to the place by its own name: what is written to at the top of a module is told by it.
  if (kind === "text") {
    WORD_JOINER_IN_A_TEXT.lastIndex = at;
    return WORD_JOINER_IN_A_TEXT.test(value);
  }
  WORD_JOINER_IN_A_LINE.lastIndex = at;
  return WORD_JOINER_IN_A_LINE.test(value);
}

/** Several of them in a run: the space bar pressed twice, a key that was held. */
const RUN_OF_JOINERS = /[\u200B-\u200D]{2,}/g;
/** How far back what a joiner stands behind may begin: a letter and its marks. */
const BEFORE_A_JOINER = 24;

/**
 * Words with one joiner, or one break between two, where they have several in a run and a
 * language is written with one there: nobody sees the others, and whoever typed them has nothing
 * to look for. A run anywhere else stays as it is, and is refused.
 */
export function withoutRepeatedJoiners(value: string, kind: TextKind = "text"): string {
  if (kind === "key" || kind === "address") {
    return value;
  }
  return value.replace(RUN_OF_JOINERS, (run, at: number) => {
    const before = value.slice(Math.max(0, at - BEFORE_A_JOINER), at);
    const after = value.slice(at + run.length, at + run.length + 2);
    const taken = [...new Set(run)].find((one) =>
      joinsWord(`${before}${one}${after}`, before.length, kind),
    );
    return taken ?? run;
  });
}

/** A break between words that stands before or after all of a line, with the space around it, as an end of it that no trim takes. */
function trimmedOfBreaks(value: string): string {
  const spare = (at: number): boolean => value[at] === "\u200B" || value[at]?.trim() === "";
  let from = 0;
  let upTo = value.length;
  while (from < upTo && spare(from)) {
    from += 1;
  }
  while (upTo > from && spare(upTo - 1)) {
    upTo -= 1;
  }
  return value.slice(from, upTo);
}

/** The flag of a region: a black flag, three to six letters and digits written in tags, and the tag that ends them. */
const BLACK_FLAG = "\u{1F3F4}";
const REGION_TAGS = /^[\u{E0030}-\u{E0039}\u{E0061}-\u{E007A}]{3,6}\u{E007F}/u;

/** A variation selector: it says how the character before it is drawn, and is none of its own. */
const SELECTOR = /^\p{Variation_Selector}$/u;

/** The signs of Unicode's StandardizedVariants that have another form with U+FE00: of mathematics, of a script capital, of Chinese and Japanese typesetting, and zero. */
const SIGNS_WITH_A_FORM =
  "0\\u2018\\u2019\\u201C\\u201D\\u2205\\u2229\\u222A\\u223D\\u2242\\u2243\\u2248\\u2268\\u2269\\u2272\\u2273\\u228A\\u228B\\u2293-\\u2295\\u2297\\u229C\\u22CD\\u22DA-\\u22DD\\u29B7\\u2A3C\\u2A3D\\u2A6C\\u2A9D\\u2A9E\\u2AAC\\u2AAD\\u2ACB\\u2ACC\\u31C0\\u31C6\\u31C9\\u31CF-\\u31D2\\u31D4\\u31D5\\u31D7\\u31DB-\\u31DD\\u31E5\\uFF10\\u{10AC5}\\u{10AC6}\\u{10AD6}\\u{10AD7}\\u{10AE1}\\u{1DB10}";
/** Those that have a second one with U+FE01 as well. */
const SIGNS_WITH_TWO =
  "\\u210B\\u2110\\u2112\\u211B\\u212C\\u2130\\u2131\\u2133\\u3001\\u3002\\uFF01\\uFF0C\\uFF0E\\uFF1A\\uFF1B\\uFF1F\\u{1D49C}\\u{1D49E}\\u{1D49F}\\u{1D4A2}\\u{1D4A5}\\u{1D4A6}\\u{1D4A9}-\\u{1D4AC}\\u{1D4AE}-\\u{1D4B5}";
/** The letters that have one: of Myanmar the dotted forms Khamti and Aiton are written with, and of Phags-pa. */
const LETTERS_WITH_A_FORM =
  "\\u1000\\u1002\\u1004\\u1010\\u1011\\u1015\\u1019\\u101A\\u101C\\u101D\\u1022\\u1031\\u1075\\u1078\\u107A\\u1080\\uAA60-\\uAA66\\uAA6B\\uAA6C\\uAA6F\\uAA7A\\uA856\\uA85C\\uA85E-\\uA860\\uA868";

/**
 * A selector where Unicode gives it a meaning, at the end of a text: the two that choose between
 * a picture and its plain form after an emoji, the pictographs held for later among them; those of
 * an ideograph's forms after an ideograph; Mongolian's own after its letters; and U+FE00 and the
 * few after it on the signs, letters and hieroglyphs that have a form with one. There are 260 of
 * them, so one taken after any character at all would carry a byte beside each, which nobody
 * sees; and a second one follows none of these.
 *
 * Of the forms of ideographs, those that name one: U+FE00 to U+FE02 in Unicode's
 * StandardizedVariants, and up to U+E011F, the highest in its Ideographic Variation Database
 * (2025-07-14). A form registered past it is refused until this says so, and so is one of a sign
 * past the StandardizedVariants of Unicode 18 (2026-07-29).
 */
const SELECTS = new RegExp(
  [
    "(?![0-9#*])[\\p{Emoji}\\p{Extended_Pictographic}][\\uFE0E\\uFE0F]",
    "\\p{Unified_Ideograph}[\\uFE00-\\uFE02\\u{E0100}-\\u{E011F}]",
    "(?=\\p{L})\\p{Script=Mongolian}[\\u180B-\\u180D\\u180F]",
    `[${SIGNS_WITH_A_FORM}${SIGNS_WITH_TWO}${LETTERS_WITH_A_FORM}]\\uFE00`,
    `[\\u2018\\u2019\\u201C\\u201D\\u31C6\\u31CF\\u31DD${SIGNS_WITH_TWO}]\\uFE01`,
    "[\\u2018\\u2019\\u201C\\u201D\\u{1D4CF}]\\uFE02",
    "[\\u{13000}-\\u{143FF}][\\uFE00-\\uFE06]",
  ]
    .map((each) => `(?:${each})$`)
    .join("|"),
  "u",
);

/**
 * The selector of a keycap: a digit, `#` or `*` is an emoji under one and nowhere else, and looks
 * the same with a selector as without.
 */
const KEYCAP = /^[0-9#*][\uFE0E\uFE0F]\u20E3/;

/** Whether the selector at a place is one that means something there. */
const selects = (value: string, at: number, selector: string): boolean =>
  SELECTS.test(value.slice(Math.max(0, at - 2), at) + selector) ||
  (at > 0 && KEYCAP.test(value.slice(at - 1, at + 2)));

/**
 * What a reader does not see where it stands: a space of any kind, a control or a format
 * character, whatever Unicode has a reader leave out, the fillers and the soft hyphen among
 * them, and the blank of the braille patterns, which is drawn as nothing.
 */
const UNSEEN = /[\p{White_Space}\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/u;
const UNSEEN_ALL = new RegExp(UNSEEN.source, "gu");
/** What no address holds: whatever a reader does not see, but for a plain space, and half of a character. */
const NOT_IN_AN_ADDRESS =
  /(?! )[\p{White_Space}\p{Cc}\p{Cf}\p{Cs}\p{Default_Ignorable_Code_Point}\u2800]/gu;

/**
 * Whether what stands directly before a place is a character one sees: never another that is not
 * shown, so that none stands in a run.
 */
function followsSeen(value: string, at: number): boolean {
  const before = [...value.slice(Math.max(0, at - 2), at)].at(-1);
  return before?.isWellFormed() === true && !UNSEEN.test(before);
}

/**
 * What a text is, which says what it may hold: an `address` of the web, which holds nothing a
 * reader does not see; a `key`, which a program compares or opens, a handle, a path or a file's
 * name; a `line` of words, a title or a person's name; or a `text` somebody reads, of as many
 * lines as it has. Each takes what the one before it takes.
 */
export type TextKind = "address" | "key" | "line" | "text";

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
 * for; the tags of a region's flag; in words, a line of them or a text, a joiner where a language
 * is spelled with one and a break where one writes no space (`wordJoinerOf`); and in a text, line
 * breaks, tabs, and the joiner between two emoji. An address takes none of all these. Linear in
 * the text.
 */
export function* refusedIn(value: string, kind: TextKind): Generator<Refused> {
  if (kind === "address") {
    for (const { 0: character, index: at } of value.matchAll(NOT_IN_AN_ADDRESS)) {
      yield { at, codePoint: character.codePointAt(0) ?? 0 };
    }
    return;
  }
  /** Up to where the tags belong to a flag. */
  let ofFlag = 0;
  for (const { 0: character, index: at } of value.matchAll(SUSPECT)) {
    const codePoint = character.codePointAt(0) ?? 0;
    if (at < ofFlag || FILLERS.has(codePoint)) {
      continue;
    }
    if (codePoint === 0x09 || codePoint === 0x0a || codePoint === 0x0d) {
      if (kind === "text") {
        continue;
      }
    } else if (JOINERS.has(codePoint)) {
      if (kind !== "key" && joinsWord(value, at, kind)) {
        continue;
      }
      if (kind === "text" && codePoint === JOINER && joinsPictures(value, at)) {
        continue;
      }
    } else if (codePoint === SOFT_HYPHEN) {
      if (followsSeen(value, at)) {
        continue;
      }
    } else if (SELECTOR.test(character)) {
      if (selects(value, at, character)) {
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
 * True when a text of this kind holds a character the console does not take: `refusedIn` says
 * which those are. A `key` where nothing is said, which takes the least.
 */
export function hasForbiddenCodePoint(value: string, kind: TextKind = "key"): boolean {
  return refusedIn(value, kind).next().done !== true;
}

/** The character a text was refused for, and its place as a reader counts. */
export interface TextProblem {
  /** The character, as Unicode writes a code point: `U+200B`. */
  readonly codePoint: string;
  /** The line it stands on, from one. */
  readonly line: number;
  /** Which character of that line it is or belongs to, from one, each counted once however many code points it is made of. */
  readonly at: number;
  /** Which field of what was sent it is in, by its path (`options.1.label`), where the console says so. */
  readonly field?: string | undefined;
}

const GLYPHS = new Intl.Segmenter("en", { granularity: "grapheme" });
/** What stands as a character of its own though nobody sees it: a break between words, a soft hyphen. */
const TAKEN_ALONE = /^[\u200B\u180E\u00AD]$/;

/**
 * The first character of a text the console does not take, and where it stands, or nothing for a
 * text it takes: what every refusal of a text is made of, so that whoever wrote it finds the
 * place. One that belongs to the character before it, a joiner say, is said at that one's place.
 */
export function textProblem(value: string, kind: TextKind = "key"): TextProblem | undefined {
  const first = refusedIn(value, kind).next();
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
  const upTo = value.slice(begins, at + (codePoint > 0xffff ? 2 : 1));
  let counted = 0;
  for (const { segment, index } of GLYPHS.segment(upTo)) {
    // One that is taken and not shown, a break between two words say, is no character to a reader.
    counted += TAKEN_ALONE.test(segment) && index + 1 < upTo.length ? 0 : 1;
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

/**
 * Whether nothing of a text is refused yet. A schema asks a check after its bounds even where a
 * bound was not kept, and a text of any length is not looked through to say more of it: every
 * check that reads a text character by character asks this first.
 */
export const notRefused = (text: { readonly issues: readonly unknown[] }): boolean =>
  text.issues.length === 0;

/** What a check of a schema is given to refuse with: the part of zod's that `takenText` uses. */
interface RefusesWith {
  value: unknown;
  readonly issues: readonly unknown[];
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
 * (`params.character`), for a page that says it in its reader's language. One refused already,
 * for its length say, is refused for that alone. What is taken has one joiner where it was typed
 * with several (`withoutRepeatedJoiners`).
 */
export const takenText =
  (kind: TextKind) =>
  (value: string, refused: RefusesWith): void => {
    if (!notRefused(refused)) {
      return;
    }
    const kept = withoutRepeatedJoiners(value, kind);
    refuseFor(textProblem(kept, kind), value, refused);
    refused.value = kept;
  };

const refuseFor = (
  character: TextProblem | undefined,
  input: string,
  refused: RefusesWith,
): void => {
  if (character !== undefined) {
    const message = textProblemWords(character);
    refused.addIssue({ code: "custom", message, input, params: { character } });
  }
};

/**
 * The same check for a text that is trimmed, asked before the trim: what is kept is judged, and
 * the place said is the one it has in what was written, with the lines and the spaces before it.
 * One longer than `most` when it is trimmed is refused by its bound, and is not looked through.
 * A break between words at an end of it goes with the space there: it is what the space bar
 * writes on a keyboard of Khmer.
 */
export const takenTrimmed =
  (kind: TextKind, most: number) =>
  (value: string, refused: RefusesWith): void => {
    const ofWords = kind === "line" || kind === "text";
    const written = ofWords ? trimmedOfBreaks(value) : value.trim();
    if (written.length > most) {
      return;
    }
    const kept = withoutRepeatedJoiners(written, kind);
    const found = textProblem(kept, kind);
    if (found === undefined) {
      refused.value = kept;
      return;
    }
    const spaces = value.slice(0, value.indexOf(written)).replaceAll("\u200B", "");
    const before = spaces.split(/\r\n?|\n/);
    const line = found.line + before.length - 1;
    const at = found.at + (found.line === 1 ? (before.at(-1)?.length ?? 0) : 0);
    refuseFor({ ...found, line, at }, value, refused);
  };

/**
 * Whether a text has something in it a reader sees. A line of spaces, fillers or soft hyphens
 * alone is accepted by {@link hasForbiddenCodePoint}, which refuses what misleads, and is drawn
 * as an empty line: where a line is shown to anyone under the console's name, ask this too.
 */
export function hasVisibleCharacter(value: string): boolean {
  return value.replace(UNSEEN_ALL, "") !== "";
}

/** A space of any width: it stands between words, and is drawn as the gap it is. */
const SPACE = /^\p{Zs}$/u;

/**
 * Whether a text holds a character that hides: one a reader does not see, a space between words
 * aside, of whatever width, a variation selector where it has a meaning, and a joiner or a break
 * where words are written with one, by the rule every line of words is held to. For words shown to
 * anyone under the console's name, which an agent reads whole and a person as drawn, and stricter
 * than what the console takes in any other line (`hasForbiddenCodePoint`): a filler or a soft
 * hyphen is refused here too, and the tags of any flag.
 */
export function hasHiddenCharacter(value: string): boolean {
  for (const { 0: character, index: at } of value.matchAll(UNSEEN_ALL)) {
    const shows =
      SPACE.test(character) ||
      (SELECTOR.test(character)
        ? selects(value, at, character)
        : JOINERS.has(character.charCodeAt(0)) && joinsWord(value, at, "line"));
    if (!shows) {
      return true;
    }
  }
  return false;
}

/**
 * The string with what the console accepts of it and nothing else: well-formed, and without the
 * characters it does not take, or with `instead` in the place of each. For words that came from
 * elsewhere and are carried on as someone's, a message of a messenger say, where refusing the
 * whole for one character that does not show would lose what was said. What stays is what a text
 * of its kind may hold, so what this answers is taken as it is: a character is kept by what stands
 * directly beside it, and that is kept too. Of several joiners in a run where a language is
 * written with one, that one is kept: without it the word would be misspelled.
 */
export function withoutForbiddenCodePoints(
  value: string,
  kind: TextKind = "key",
  instead = "",
): string {
  const text = withoutRepeatedJoiners(value.toWellFormed(), kind);
  let kept = "";
  let from = 0;
  for (const { at, codePoint } of refusedIn(text, kind)) {
    kept += `${text.slice(from, at)}${instead}`;
    from = at + (codePoint > 0xffff ? 2 : 1);
  }
  return kept + text.slice(from);
}

/** The end of a text cut within a region's flag: its tags without the one that ends them. */
const CUT_FLAG = /\u{1F3F4}[\u{E0030}-\u{E0039}\u{E0061}-\u{E007A}]+$/u;

/** The end of one cut within a keycap: its selector, without the cap. */
const CUT_KEYCAP = /(?<=[0-9#*])[\uFE0E\uFE0F]$/;

/**
 * A text cut from one the console takes, without what the cut left open at its end: a flag's tags
 * without their end, a keycap's selector without the cap, and a joiner or a break whose second
 * picture or letter went with what was cut off. One after a virama needs nothing behind it.
 */
function closed(cut: string): string {
  const whole = cut.replace(CUT_FLAG, "").replace(CUT_KEYCAP, "");
  const last = whole.length - 1;
  return JOINERS.has(whole.charCodeAt(last)) && !joinsWord(whole, last, "line")
    ? whole.slice(0, -1)
    : whole;
}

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
    return closed(text.slice(0, whole));
  }
  const last = text.charCodeAt(most - 1);
  return closed(text.slice(0, last >= 0xd800 && last <= 0xdbff ? most - 1 : most));
}
