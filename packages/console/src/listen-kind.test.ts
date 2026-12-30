import { describe, expect, it } from "vitest";
import { listenKindOf, listensInOrder, OF_CONSOLES } from "./listen-kind.js";
import { CONSOLES } from "./runner/consoles.js";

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

  it("is a console's under the source of the account's other consoles (ADR-0394)", () => {
    expect(OF_CONSOLES).toBe(CONSOLES);
    const row = { source: CONSOLES, place: "console.example.com_8443" };
    expect(listenKindOf({ ...row, off: false })).toBe("consoleAsked");
    expect(listenKindOf({ ...row, off: true })).toBe("consoleLeftOut");
  });
});

describe("the order a page lists where an account listens in", () => {
  const said = (source: string, place: string, day: number, off = false) => ({
    source,
    place,
    off,
    at: `2026-12-${String(day).padStart(2, "0")}T09:00:00.000Z`,
  });
  const names = (rows: readonly { readonly source: string; readonly place: string }[]) =>
    rows.map((one) => `${one.source}:${one.place}`);

  it("has what it follows apart from what it left, conversations before threads, the latest first", () => {
    const { followed, left } = listensInOrder([
      said("discord", "1300000000000000001", 3),
      said("discord", "1300000000000000001:1300000000000000009", 24),
      said("discord", "1300000000000000002", 9, true),
      said("slack", "C0AAA", 20),
      said("slack", "C0AAA:1762800000.000100", 22),
      said("slack", "C0BBB", 1, true),
      said("slack", "C0BBB:1762800000.000200", 24, true),
    ]);
    expect(names(followed)).toEqual([
      "slack:C0AAA",
      "discord:1300000000000000001",
      "discord:1300000000000000001:1300000000000000009",
      "slack:C0AAA:1762800000.000100",
    ]);
    expect(names(left)).toEqual([
      "discord:1300000000000000002",
      "slack:C0BBB",
      "slack:C0BBB:1762800000.000200",
    ]);
  });

  it("keeps two said at one moment in the order of their names, however they came", () => {
    const rows = [said("slack", "C0B", 5), said("slack", "C0A", 5), said("discord", "17", 5)];
    const order = ["discord:17", "slack:C0A", "slack:C0B"];
    expect(names(listensInOrder(rows).followed)).toEqual(order);
    expect(names(listensInOrder([...rows].reverse()).followed)).toEqual(order);
    // What it is handed stays as it was: the page's own read.
    expect(names(rows)).toEqual(["slack:C0B", "slack:C0A", "discord:17"]);
  });
});
