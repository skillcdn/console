import { describe, expect, it } from "vitest";
import { argumentsUnnamed, linesNaming, type Names } from "./erasure-names.js";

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

describe("what a plugin's command was asked with, without a member's names", () => {
  const own = (as: string, more: { shared?: boolean; written?: boolean } = {}) => ({
    as,
    shared: false,
    written: false,
    ...more,
  });
  const CALLED = [own("carol"), own("carol@acme.example"), own("Carol Reyes", { written: true })];
  const unnamed = (args: Record<string, unknown>, called: Names["called"] = CALLED, others = []) =>
    argumentsUnnamed(args, { called, others });
  /** One text, as it reads afterwards; `?` before it where a name that may be theirs was left. */
  const said = (text: string, called = CALLED, others: readonly string[] = []) => {
    const { value, left } = argumentsUnnamed({ text }, { called, others });
    return `${left ? "? " : ""}${String(value.text)}`;
  };

  it("loses each of them, whole, in a longer text and in any case but the shown name's", () => {
    expect(said("carol")).toBe("removed member");
    expect(said("@Carol")).toBe("removed member");
    expect(said("Ask CAROL, or @carol: carol@acme.example.")).toBe(
      "Ask removed member, or removed member: removed member.",
    );
    expect(said("Thank Carol Reyes for it")).toBe("Thank removed member for it");
    expect(said("carol에게 물어보세요")).toBe("removed member에게 물어보세요");
    // A shown name is made of words, which its capitals tell it from.
    expect(said("a will to do it", [own("Will", { written: true })])).toBe("a will to do it");
    expect(said("Ask Will.", [own("Will", { written: true })])).toBe("Ask removed member.");
  });

  it("keeps every longer word, login and address with the same letters in it", () => {
    for (const text of [
      "caroline",
      "carol-2",
      "carol_b",
      "x.carol",
      "carol.dev",
      "carol@elsewhere.example",
      "someone@carol.example",
      "mcarol",
    ]) {
      expect(said(text), text).toBe(text);
    }
    expect(said("Carol Reyesson", [own("Carol Reyes", { written: true })])).toBe("Carol Reyesson");
  });

  it("goes through lists and objects, and what they are keyed by, and leaves the arguments' names", () => {
    const { value, changed, left } = unnamed({
      carol: ["bob", "carol", { by: "@carol", votes: { carol: 2, bob: 1 } }],
      count: 3,
      nothing: null,
    });
    expect(value).toEqual({
      carol: [
        "bob",
        "removed member",
        { by: "removed member", votes: { "removed member": 2, bob: 1 } },
      ],
      count: 3,
      nothing: null,
    });
    expect({ changed, left }).toEqual({ changed: true, left: false });
    // Two of their names as two keys of one object: what was said under each is kept.
    expect(unnamed({ votes: { carol: 1, "carol@acme.example": 2 } })).toEqual({
      value: { votes: { "removed member": 1, "carol@acme.example": 2 } },
      changed: true,
      left: true,
    });
    const args = { text: "Nobody's.", at: [1, true] };
    expect(unnamed(args)).toEqual({ value: args, changed: false, left: false });
  });

  it("leaves what nothing tells apart, and says so", () => {
    const shared = [own("carol", { shared: true }), own("Carol Reyes", { written: true })];
    expect(said("carol", shared)).toBe("? carol");
    expect(said("ask @carol", shared)).toBe("? ask @carol");
    // Within a name that is theirs alone it is theirs, as the whole is.
    expect(said("ask Carol Reyes", [...shared, own("reyes", { shared: true })])).toBe(
      "ask removed member",
    );
    // A script that writes no word apart: beside another letter it may be another name.
    const minji = [own("민지", { written: true })];
    expect(said("민지", minji)).toBe("removed member");
    expect(said("담당: 민지, 확인", minji)).toBe("담당: removed member, 확인");
    expect(said("@민지 확인", minji)).toBe("removed member 확인");
    expect(said("민지원에게", minji)).toBe("? 민지원에게");
    expect(said("김민지", minji)).toBe("? 김민지");
  });

  it("reads no name of theirs in the longer name of somebody else", () => {
    const minji = [own("minji")];
    expect(said("Kim Minji and minji", minji, ["Kim Minji"])).toBe("Kim Minji and removed member");
    expect(said("for Kim Minji", minji, ["Kim Minji"])).toBe("for Kim Minji");
  });

  it("takes a name of one letter where it is the whole of what was said, and nowhere else", () => {
    expect(said("k", [own("k")])).toBe("removed member");
    expect(said("k as in kilo", [own("k")])).toBe("k as in kilo");
  });
});
