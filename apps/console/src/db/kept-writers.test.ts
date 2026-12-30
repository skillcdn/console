import { describe, expect, it } from "vitest";
import { HELD, tablesKept, writersOfKept } from "../testing/kept-writers.js";

// A member who was erased keeps no row but their own (ADR-0352), and a request, a job or a
// plugin that was decided before may write one after. Each writer refuses it, and which ones
// there are is read out of the sources here: whoever adds one says how it is held.

describe("the writers of a row that is kept for a member", () => {
  it("each say how one for a member who was erased is held off", () => {
    expect([...new Set(writersOfKept())]).toEqual(Object.keys(HELD).sort());
  });

  it("are looked for in every table an erasure empties, each of which has one", () => {
    const written = new Set(writersOfKept().map((one) => one.split(" ").at(-1)));
    expect(tablesKept().filter((table) => !written.has(table))).toEqual([]);
    expect(tablesKept()).toEqual(
      expect.arrayContaining(["agentProductSignIns", "agentWriters", "notifications", "sessions"]),
    );
  });
});
