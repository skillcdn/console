/**
 * Code points that never belong in text the console accepts, stores or shows: control
 * characters, and the invisible or direction-changing ones that make one string look like
 * another. A body keeps its line breaks and tabs; a title has no use for them.
 */
function isForbidden(codePoint: number, multiline: boolean): boolean {
  if (codePoint <= 0x1f) {
    return !(multiline && (codePoint === 0x09 || codePoint === 0x0a || codePoint === 0x0d));
  }
  return (
    (codePoint >= 0x7f && codePoint <= 0x9f) ||
    (codePoint >= 0x200b && codePoint <= 0x200f) ||
    (codePoint >= 0x2028 && codePoint <= 0x202e) ||
    (codePoint >= 0x2060 && codePoint <= 0x2069) ||
    codePoint === 0xfeff
  );
}

/**
 * True when the string is malformed UTF-16 or holds a forbidden code point. Linear in the input.
 * With `multiline`, line breaks and tabs are allowed, as a body needs them.
 */
export function hasForbiddenCodePoint(value: string, multiline = false): boolean {
  if (!value.isWellFormed()) {
    return true;
  }
  for (const character of value) {
    if (isForbidden(character.codePointAt(0) ?? 0, multiline)) {
      return true;
    }
  }
  return false;
}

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

/** A variation selector: it says how the character before it is drawn, and is none of its own. */
const VARIATION = /^[\uFE00-\uFE0F\u{E0100}-\u{E01EF}]$/u;

/** A space of any width: it stands between words, and is drawn as the gap it is. */
const SPACE = /^\p{Zs}$/u;

/**
 * Whether a text holds a character that hides: one a reader does not see, a space between words
 * aside, of whatever width, and a variation selector aside where it stands directly after a
 * character one sees, whose drawing it chooses. For words shown to anyone under the console's name, which an agent reads
 * whole and a person as drawn: tag characters, a filler, a soft hyphen or a mark of direction
 * inside them say to the one what the other never sees. A joiner is one of them, so an emoji
 * joined from several is not taken where this is asked.
 */
export function hasHiddenCharacter(value: string): boolean {
  let seen = false;
  for (const character of value) {
    if (VARIATION.test(character)) {
      if (!seen) {
        return true;
      }
      // One selector to a character: a second stands after none.
      seen = false;
    } else if (SPACE.test(character)) {
      seen = false;
    } else if (UNSEEN.test(character)) {
      return true;
    } else {
      seen = true;
    }
  }
  return false;
}

/**
 * The string with what the console accepts of it and nothing else: well-formed, and without its
 * forbidden code points. For words that came from elsewhere and are carried on as someone's,
 * a message of a messenger say, where refusing the whole for one invisible character would
 * lose what was said. With `multiline`, line breaks and tabs stay.
 */
export function withoutForbiddenCodePoints(value: string, multiline = false): string {
  if (!hasForbiddenCodePoint(value, multiline)) {
    return value;
  }
  let kept = "";
  for (const character of value.toWellFormed()) {
    if (!isForbidden(character.codePointAt(0) ?? 0, multiline)) {
      kept += character;
    }
  }
  return kept;
}

/** The first `most` characters of a text, never half of a character that takes two. */
export function firstOf(text: string, most: number): string {
  const last = text.charCodeAt(most - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? most - 1 : most);
}
