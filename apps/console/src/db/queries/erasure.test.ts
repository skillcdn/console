import { describe, expect, it } from "vitest";
import { linesNaming } from "./erasure.js";

// Which of the workspace's own lines name a member who is erased (ADR-0352): said to whoever
// erases, who changes them, so a name is found as a reader finds it and none is made up.

const CAROL = ["carol", null, "carol@acme.example", "Carol Reyes"];
const naming = (note: string, names: readonly (string | null | undefined)[] = CAROL) =>
  linesNaming({ signInNote: note }, names).length > 0;

describe("the workspace's lines that name a member", () => {
  it("are found by the login, the handle, the address and the name, in any case", () => {
    expect(
      linesNaming(
        {
          signInNote: "Ask Carol for an account.",
          signInLink: "https://acme.example/people/carol",
          contact: "The office, carol@acme.example",
          policyLink: "https://acme.example/privacy",
        },
        CAROL,
      ),
    ).toEqual(["signInNote", "signInLink", "contact"]);
    expect(naming("Write to @carol.")).toBe(true);
    expect(naming("CAROL REYES lets you in")).toBe(true);
    expect(naming("Ask @reviewer-7", ["acme-rev", "reviewer-7", null, "Reviewer"])).toBe(true);
    expect(linesNaming({ signInNote: null, contact: undefined }, CAROL)).toEqual([]);
  });

  it("are read by whole words: a longer name or another's address is not theirs", () => {
    for (const note of [
      "Ask caroline.",
      "Ask carol-ann or carol_2.",
      "Write to not-carol, or old.carol",
      "Write to carol.reyes@acme.example",
      "Write to office@carol.example",
    ]) {
      expect(naming(note), note).toBe(false);
    }
    expect(naming("Ask carol.")).toBe(true);
    expect(naming("(carol)")).toBe(true);
  });

  it("are found where another script stands beside the name, with a particle to it", () => {
    expect(naming("계정은 carol에게 문의하세요.")).toBe(true);
    expect(naming("계정은 김하늘에게 문의하세요.", ["haneul", null, null, "김하늘"])).toBe(true);
    expect(naming("계정은 @haneul님에게 문의하세요.", ["haneul", null, null, null])).toBe(true);
  });

  it("are not looked for by a name of one letter, nor by a character of a pattern", () => {
    expect(naming("A line to ask at.", ["a", "", null, " "])).toBe(false);
    expect(naming("Ask axb.", ["a.b", null, null, null])).toBe(false);
    expect(naming("Ask a.b.", ["a.b", null, null, null])).toBe(true);
  });
});
