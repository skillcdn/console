import { describe, expect, it } from "vitest";
import { linesNaming } from "./erasure.js";

// Which of the workspace's own lines hold a name of a member who is erased (ADR-0352): said to
// whoever erases, who looks at them, so a name is found as a reader finds it and none is made up.

const CAROL = ["carol", null, "carol@acme.example", "Carol Reyes"];
const naming = (note: string, names: readonly (string | null | undefined)[] = CAROL) =>
  linesNaming({ signInNote: note }, names).length > 0;

describe("the workspace's lines that hold a name of a member", () => {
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

  it("are read by whole words of any script that writes them apart", () => {
    const ana = ["ana", null, null, "Ana"];
    for (const note of [
      "Anaïs, front desk",
      "Ask Anaı.",
      "Ana\u0301is",
      "Diána",
      "Ана-ana",
      "Ask ana٣",
    ]) {
      expect(naming(note, ana), note).toBe(false);
    }
    expect(naming("Ana, front desk", ana)).toBe(true);
    // A name of such a script has the same edges.
    const zoya = ["acme-z", null, null, "Зоя"];
    expect(naming("Спросите Зоя.", zoya)).toBe(true);
    expect(naming("Спросите Зоянова.", zoya)).toBe(false);
    expect(naming("Élodie lets you in", ["acme-e", null, null, "élodie"])).toBe(true);
    expect(naming("Mélodie lets you in", ["acme-e", null, null, "élodie"])).toBe(false);
  });

  it("are found where another script stands beside the name, with a particle to it", () => {
    expect(naming("계정은 carol에게 문의하세요.")).toBe(true);
    expect(naming("계정은 김하늘에게 문의하세요.", ["haneul", null, null, "김하늘"])).toBe(true);
    expect(naming("계정은 @haneul님에게 문의하세요.", ["haneul", null, null, null])).toBe(true);
    // Neither do these write a word apart.
    expect(naming("アカウントはcarolさんまで")).toBe(true);
    expect(naming("请联系carol开通")).toBe(true);
    expect(naming("请联系王小明开通", ["acme-w", null, null, "王小明"])).toBe(true);
  });

  it("are not found by a part of a name that somebody else goes by too", () => {
    const shared = (contact: string) =>
      linesNaming({ contact }, ["minji", "minji@acme.example"], ["Kim Minji", "mj"]).length > 0;
    expect(shared("Kim Minji, minji-2@acme.example")).toBe(false);
    expect(shared("MJ")).toBe(false);
    // Beside it, or around it, the name is theirs.
    expect(shared("Kim Minji, or minji")).toBe(true);
    expect(shared("Kim Minji, minji@acme.example")).toBe(true);
    expect(
      linesNaming({ contact: "minji@acme.example" }, ["minji@acme.example"], ["minji"]),
    ).toEqual(["contact"]);
  });

  it("are not looked for by a name of one letter, nor by a character of a pattern", () => {
    expect(naming("A line to ask at.", ["a", "", null, " "])).toBe(false);
    expect(naming("Ask axb.", ["a.b", null, null, null])).toBe(false);
    expect(naming("Ask a.b.", ["a.b", null, null, null])).toBe(true);
  });
});
