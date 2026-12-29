import { describe, expect, it } from "vitest";
import { restWorkspacePatchSchema } from "./schemas.js";
import {
  outsideHref,
  publicWordsProblem,
  WORKSPACE_ADDRESSES,
  WORKSPACE_LINES,
  workspaceLineProblem,
} from "./workspace-lines.js";

// What a workspace says to whoever is not in (ADR-0346, ADR-0347): one rule for what the console
// takes of a line and what its pages show, asked by the schema, the form, the command and the
// pages. Characters a reader does not see are written as escapes here, as everywhere.

/** Addresses the console takes: over https, with a host written plainly. */
const TAKEN = [
  "https://chat.example/join",
  "HTTPS://Chat.Example/Join?room=1#top",
  "https://chat.example:8443/a%20b",
  "https://chat.example",
  "https://chat.example?room=1",
  "https://sub-domain.chat.example/#top",
  "https://192.0.2.7/join",
  "https://한국.example/가입",
  // Letters of any script, with the marks that belong to them: an accent, a vowel, a tone.
  "https://e\u0301cole.example/",
  "https://\u0939\u093f\u0928\u094d\u0926\u0940.example/",
  // A letter that looks like a slash or a dot is a letter: the rule tells no look-alike.
  "https://chat.example\u30cejoin.example/",
];

/** Addresses it refuses, each with why. */
const REFUSED: readonly (readonly [string, string])[] = [
  ["https:chat.example/join", "no // after the scheme: no page would show it"],
  ["https://chat.example/join us", "a space"],
  ["https://user:pass@chat.example/", "a user and a password, shown to anyone"],
  ["https://github.com@evil.example/", "a user that reads as another host"],
  ["https://user@chat.example/", "a user"],
  ["https://chat.example\\@evil.example/", "a backslash, read two ways"],
  ["https://", "no host"],
  [
    "https://github.com\u2044login.evil.example/",
    "a sign drawn like a slash, which reads as a path and is a host",
  ],
  ["https:///chat.example/join", "a third slash, which a browser drops"],
  ["https:////chat.example/join", "a fourth"],
  ["https:/chat.example/join", "one slash"],
  ["https://%67ithub.com/", "a % in the host, which a browser reads as another letter"],
  ["https://chat%2eexample/", "a % for a dot"],
  ["https://chat\uff0eexample/", "a sign drawn like a dot"],
  ["https://chat\u3002example/", "another"],
  ["https://chat_room.example/", "an underscore, no character of a host"],
  ["https://[2001:db8::1]/", "a host that is no name"],
  ["https://chat.example:port/", "a port that is no number"],
  ["https://?room=1", "no host before the question"],
  ["https://chat.example/\u3164", "a filler nobody sees"],
  ["https://chat.example/\u2800", "the blank of braille"],
  ["https://exam\u00adple.com/", "a soft hyphen"],
  ["https://chat.example/\u200bjoin", "a zero-width space"],
  ["https://chat.example/\u202ejoin", "a direction override"],
  ["https://chat.example/\tjoin", "a tab"],
  ["http://chat.example/join", "not over https"],
  ["//chat.example/join", "no scheme"],
  ["javascript:alert(1)", "what runs"],
  ["data:text/html,<p>", "what runs"],
  [" https://chat.example/join", "a space before it"],
];

/** Words the console takes: something a reader sees, and nothing that hides. */
const WORDS = [
  "Ask Dana.",
  "문의: 다나",
  "Ask Dana at privacy@acme.example, or in #help!",
  "\u2764\ufe0f",
  "Ask \u2764\ufe0f Dana",
  "1\ufe0f\u20e3 first, then ask",
  "Ask Dana \u{1F44B}\u{1F3FD}",
  "cafe\u0301",
  // A space of another width is a space: one that does not break, one as wide as an ideograph.
  "Ask\u00a0Dana",
  "Ask\u3000Dana",
  // Persian for "I want" and the Sri of Sri Lanka, each spelled with a joiner.
  "\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645",
  "\u0DC1\u0DCA\u200D\u0DBB\u0DD3",
  // Two words of Thai, with the break they are typeset by.
  "\u0E17\u0E35\u0E48\u200B\u0E19\u0E35\u0E48",
];

/** Words with a character in them that hides, each with why. */
const HIDDEN: readonly (readonly [string, string])[] = [
  ["Ask \u{1F469}\u200d\u{1F4BB}", "an emoji joined from two: the joiner hides"],
  [
    "Ask Dana.\u{E0073}\u{E0061}\u{E0079}",
    "tag characters, which an agent reads and a person does not",
  ],
  ["Ask\u3164Dana", "a filler inside"],
  ["Ask\u2800Dana", "the blank of braille inside"],
  ["Ask\u00adDana", "a soft hyphen"],
  ["Ask\u061cDana", "a mark of direction"],
  ["Ask\u202eDana", "a direction override"],
  ["Ask\u200bDana", "a zero-width space"],
  ["Ask\u200cDana", "a joiner between letters of English"],
  ["Ask\tDana", "a tab"],
  ["Ask \ufe0f Dana", "a variation selector after a space"],
  ["Ask\ufe0f Dana", "a variation selector after a letter"],
  ["Ask \u2764\ufe0f\ufe0f", "a second variation selector"],
  ["Ask\ud83dDana", "half of a pair, which is no character"],
];

/** Words with nothing in them a reader sees. */
const UNSEEN = [
  "\u3164",
  "\u2800",
  "\u00ad",
  "\u3164\u2800\u00ad",
  "\u115f\u1160\uffa0",
  "\u3164 \u3164",
];

describe("an address a workspace says to anyone", () => {
  it("is shown where a browser reads it as it is written, over https, with a host", () => {
    for (const address of TAKEN) {
      expect(outsideHref(address), address).toBe(address);
    }
  });

  it("is shown for nothing else: a user or a password, a space, what nobody sees, another scheme", () => {
    for (const [address, why] of REFUSED) {
      expect(outsideHref(address), `${JSON.stringify(address)}: ${why}`).toBeUndefined();
    }
    for (const nothing of [null, undefined, ""]) {
      expect(outsideHref(nothing)).toBeUndefined();
    }
  });

  it("is taken by the API exactly where the pages show it", () => {
    for (const field of WORKSPACE_ADDRESSES) {
      for (const address of TAKEN) {
        expect(restWorkspacePatchSchema.safeParse({ [field]: address }).success, address).toBe(
          true,
        );
      }
      for (const [address, why] of REFUSED.filter(([address]) => address.trim() === address)) {
        expect(
          restWorkspacePatchSchema.safeParse({ [field]: address }).success,
          `${field} ${JSON.stringify(address)}: ${why}`,
        ).toBe(false);
      }
      // Kept trimmed: what is written around it is no part of it.
      const trimmed = restWorkspacePatchSchema.safeParse({ [field]: "  https://chat.example/  " });
      expect(trimmed.success && trimmed.data[field]).toBe("https://chat.example/");
      expect(restWorkspacePatchSchema.safeParse({ [field]: null }).success).toBe(true);
    }
  });
});

describe("a line a workspace says to anyone", () => {
  const words = WORKSPACE_LINES.filter((line) => !WORKSPACE_ADDRESSES.includes(line));

  it("is refused by the API where it holds nothing a reader sees, or a character that hides", () => {
    expect(words).toEqual(["signInNote", "contact"]);
    for (const field of words) {
      for (const line of [...UNSEEN, ...HIDDEN.map(([line]) => line)]) {
        expect(
          restWorkspacePatchSchema.safeParse({ [field]: line }).success,
          `${field} ${JSON.stringify(line)}`,
        ).toBe(false);
      }
      // Words in any script are taken, an emoji that is one character and its selector too.
      for (const line of WORDS) {
        expect(restWorkspacePatchSchema.safeParse({ [field]: line }).success, line).toBe(true);
      }
    }
  });

  it("is taken by the API exactly where the form and the command find nothing wrong with it", () => {
    const lines = [...WORDS, ...UNSEEN, ...HIDDEN.map(([line]) => line)];
    expect(lines.length).toBeGreaterThan(20);
    for (const field of words) {
      for (const line of lines) {
        expect(
          restWorkspacePatchSchema.safeParse({ [field]: line }).success,
          `${field} ${JSON.stringify(line)}`,
        ).toBe(workspaceLineProblem(field, line) === undefined);
      }
    }
    // Each is said by its own word: nothing to see, or something that hides.
    for (const line of UNSEEN) {
      expect(publicWordsProblem(line), JSON.stringify(line)).toBe("unseen");
    }
    for (const [line, why] of HIDDEN) {
      expect(publicWordsProblem(line), `${JSON.stringify(line)}: ${why}`).toBe("hidden");
      expect(workspaceLineProblem("contact", `  ${line}  `), JSON.stringify(line)).toBe("hidden");
    }
    for (const line of WORDS) {
      expect(publicWordsProblem(line), JSON.stringify(line)).toBeUndefined();
    }
  });

  it("is said to be wrong before it is sent, by the one rule: by the form and by the command", () => {
    for (const field of WORKSPACE_ADDRESSES) {
      for (const address of TAKEN) {
        expect(workspaceLineProblem(field, address), address).toBeUndefined();
      }
      for (const [address] of REFUSED) {
        // Read trimmed, as it is kept: a space around an address is none in it.
        const written = address.trim();
        expect(workspaceLineProblem(field, address), JSON.stringify(address)).toBe(
          TAKEN.includes(written) ? undefined : "address",
        );
      }
      // Empty takes the line away, which is nothing wrong.
      expect(workspaceLineProblem(field, "   ")).toBeUndefined();
    }
    for (const field of words) {
      for (const line of UNSEEN) {
        expect(workspaceLineProblem(field, line), JSON.stringify(line)).toBe("unseen");
      }
      expect(workspaceLineProblem(field, "Ask Dana.")).toBeUndefined();
      // Words are no address: one that looks like a bad one is text, shown as text.
      expect(workspaceLineProblem(field, "http://chat.example")).toBeUndefined();
      expect(workspaceLineProblem(field, "")).toBeUndefined();
    }
  });
});
