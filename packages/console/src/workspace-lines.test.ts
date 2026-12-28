import { describe, expect, it } from "vitest";
import { restWorkspacePatchSchema } from "./schemas.js";
import {
  outsideHref,
  WORKSPACE_ADDRESSES,
  WORKSPACE_LINES,
  workspaceLineProblem,
} from "./workspace-lines.js";

// What a workspace says to whoever is not in (ADR-0346, ADR-0347): one rule for what the console
// takes of a line and what its pages show, asked by the schema, the form, the command and the
// pages. Characters a reader does not see are written as escapes here, as everywhere.

/** Addresses the console takes: a browser reads each as it is written. */
const TAKEN = [
  "https://chat.example/join",
  "HTTPS://Chat.Example/Join?room=1#top",
  "https://chat.example:8443/a%20b",
  "https://chat.example",
  "https://한국.example/가입",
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

  it("is refused by the API where it holds nothing a reader sees", () => {
    expect(words).toEqual(["signInNote", "contact"]);
    for (const field of words) {
      for (const line of UNSEEN) {
        expect(
          restWorkspacePatchSchema.safeParse({ [field]: line }).success,
          `${field} ${JSON.stringify(line)}`,
        ).toBe(false);
      }
      // Words in any script are taken, with a filler among them or not.
      for (const line of ["Ask Dana.", "문의: 다나", "Ask\u3164Dana", "\u2764\ufe0f"]) {
        expect(restWorkspacePatchSchema.safeParse({ [field]: line }).success, line).toBe(true);
      }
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
