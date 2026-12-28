import { describe, expect, it } from "vitest";
import {
  hasForbiddenCodePoint,
  hasHiddenCharacter,
  hasUnseenCharacter,
  hasVisibleCharacter,
} from "./text.js";

describe("hasForbiddenCodePoint", () => {
  it("lets ordinary text through, in any script", () => {
    for (const text of ["Ship it", "배포하기", "Déjà vu", "emoji 🚀", ""]) {
      expect(hasForbiddenCodePoint(text), text).toBe(false);
    }
  });

  it("refuses control characters and the ones that hide", () => {
    for (const codePoint of [
      0x00, 0x1b, 0x7f, 0x85, 0x200b, 0x200f, 0x2028, 0x202e, 0x2066, 0xfeff,
    ]) {
      expect(hasForbiddenCodePoint(`a${String.fromCodePoint(codePoint)}b`), String(codePoint)).toBe(
        true,
      );
    }
  });

  it("allows line breaks and tabs only where a body is expected", () => {
    expect(hasForbiddenCodePoint("a\nb")).toBe(true);
    expect(hasForbiddenCodePoint("a\nb", true)).toBe(false);
    expect(hasForbiddenCodePoint("a\tb\r\n", true)).toBe(false);
    expect(hasForbiddenCodePoint(`a${String.fromCodePoint(0x0b)}b`, true)).toBe(true);
  });

  it("refuses malformed UTF-16", () => {
    expect(hasForbiddenCodePoint("\ud800")).toBe(true);
  });
});

describe("what a reader sees of a text", () => {
  // Written as escapes: a source holds none of these as it is.
  const unseen = ["\u3164", "\u2800", "\u00ad", "\u115f", "\u1160", "\uffa0", "\u034f", "\ufe0f"];

  it("is nothing where it is spaces, fillers, soft hyphens or blanks alone", () => {
    for (const text of ["", " ", "\u00a0\u3000", ...unseen, unseen.join(" ")]) {
      expect(hasVisibleCharacter(text), JSON.stringify(text)).toBe(false);
    }
  });

  it("is something with one letter, digit, mark or picture in it, in any script", () => {
    for (const text of ["a", "7", "배", "…", "🚀", "\u2764\ufe0f", "\u3164a\u3164"]) {
      expect(hasVisibleCharacter(text), JSON.stringify(text)).toBe(true);
    }
  });

  it("names a character nobody sees among others, a plain space aside", () => {
    for (const one of [...unseen, "\t", "\u00a0", "\u200b"]) {
      expect(hasUnseenCharacter(`a${one}b`), JSON.stringify(one)).toBe(true);
    }
    for (const text of ["", "a b", "https://chat.example/join", "배포하기 🚀"]) {
      expect(hasUnseenCharacter(text), text).toBe(false);
    }
  });

  it("names a character that hides among words, but for a variation selector right after a character one sees", () => {
    // Tag characters, a filler, a soft hyphen, a mark of direction, a joiner, a tab: each says
    // to an agent what a person is not shown.
    const selector = "\ufe0f";
    for (const one of [
      ...unseen.filter((one) => one !== selector),
      "\u{E0073}",
      "\u061c",
      "\u200d",
      "\t",
    ]) {
      expect(hasHiddenCharacter(`a${one}b`), JSON.stringify(one)).toBe(true);
    }
    // A selector chooses how the character before it is drawn: a heart, a keycap, an ideograph.
    for (const text of ["", "a b", "\u2764\ufe0f", "1\ufe0f\u20e3 first", "\u845b\u{E0100}"]) {
      expect(hasHiddenCharacter(text), JSON.stringify(text)).toBe(false);
    }
    // A space of another width is a space between words, as it is drawn: one that does not
    // break, one as wide as an ideograph.
    for (const text of ["a\u00a0b", "a\u3000b", "a\u2009b"]) {
      expect(hasHiddenCharacter(text), JSON.stringify(text)).toBe(false);
    }
    // After nothing, after a space, or after another selector, it stands by itself and hides.
    for (const text of ["\ufe0fa", "a \ufe0f", "a\u3000\ufe0f", "a\ufe0f\ufe0f"]) {
      expect(hasHiddenCharacter(text), JSON.stringify(text)).toBe(true);
    }
  });
});
