import { describe, expect, it } from "vitest";
import { listenKindOf } from "./listen-kind.js";

describe("what a row of where an account listens is (ADR-0323)", () => {
  it("is a thread's after a colon, followed or let go, whatever the source", () => {
    for (const source of ["slack", "discord", "chat"]) {
      expect(listenKindOf({ source, place: "C0OPS:1762800000.000100", off: false })).toBe(
        "followed",
      );
      expect(listenKindOf({ source, place: "C0OPS:1762800000.000100", off: true })).toBe("letGo");
    }
  });

  it("is a conversation's with no colon, followed or left out", () => {
    for (const source of ["slack", "chat", "<b>chat</b>", "constructor", "Discord", ""]) {
      expect(listenKindOf({ source, place: "C0OPS", off: false })).toBe("conversationFollowed");
      expect(listenKindOf({ source, place: "C0OPS", off: true })).toBe("leftOut");
    }
  });

  it("is either at Discord, where a thread is named by its own id as a channel is", () => {
    // The console keeps the name and cannot tell which: the row says both.
    const place = "1234567890123456789";
    expect(listenKindOf({ source: "discord", place, off: false })).toBe("eitherFollowed");
    expect(listenKindOf({ source: "discord", place, off: true })).toBe("eitherLeftOut");
    // Named after its channel, a thread is told apart as anywhere.
    expect(
      listenKindOf({ source: "discord", place: `1122334455667788990:${place}`, off: true }),
    ).toBe("letGo");
  });
});
