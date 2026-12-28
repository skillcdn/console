import { describe, expect, it } from "vitest";
import { hasForbiddenCodePoint, hasUnseenCharacter, hasVisibleCharacter } from "./text.js";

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
});
