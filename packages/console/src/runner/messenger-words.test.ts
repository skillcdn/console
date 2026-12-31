import { describe, expect, it } from "vitest";
import { asksFor, furtherBackOf, MESSAGES_UNLESS_SAID, readLine } from "./messenger-words.js";

// How many messages a line of a wake's asks for, so that the command it names reads what the
// line counts and is not run twice.

describe("the command a wake names for what it counts", () => {
  it("asks for as many as were counted, up to what a source reads, and says no number where the command reads as many unasked", () => {
    expect(asksFor(MESSAGES_UNLESS_SAID, 50)).toBeUndefined();
    expect(asksFor(7, 50)).toBe(7);
    expect(asksFor(230, 50)).toBe(50);
    expect(readLine("discord:7", asksFor(7, 50))).toBe(
      "console agent messages discord:7 --limit 7",
    );
    expect(readLine("discord:7", asksFor(1, 50))).toBe("console agent messages discord:7");
  });

  it("asks for what was said before the message that woke and that one with it, never as few as the wake has itself", () => {
    expect(furtherBackOf(0, 20, 100)).toBe(20);
    expect(furtherBackOf(19, 20, 100)).toBe(20);
    expect(furtherBackOf(23, 20, 100)).toBe(24);
    expect(furtherBackOf(199, 20, 100)).toBe(100);
  });
});
