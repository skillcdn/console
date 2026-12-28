// The rules of scripts/check-version-line.mjs that hold what a release keeps
// (docs/specs/stability.md, ADR-0339): which marks a changeset carries, that `Breaking:` waits
// for a line's first release, and where the floors of the compat module may stand. Run with
// Node's own runner, as part of `pnpm check`; reads no file.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import * as check from "./check-version-line.mjs";

const { changesetOf, floorProblems, highestBump, lowestFloor, markProblems, nextVersion } = check;

/** A changeset as its file is written: the bump, then its words. */
const changeset = (name, bump, words) =>
  changesetOf(name, `---\n"@skillcdn/console": ${bump}\n---\n\n${words}\n`);

describe("the marks of a changeset", () => {
  it("reads the bump and the mark its words begin with", () => {
    assert.deepEqual(changeset("a.md", "patch", "Breaking: `console foo` is gone."), {
      name: "a.md",
      bump: "patch",
      marks: ["Breaking:"],
    });
    assert.deepEqual(
      changeset("b.md", "minor", "The console is built on the next line.").marks,
      [],
    );
    assert.equal(changeset("b.md", "minor", "Words.").bump, "minor");
  });

  it("reads a mark that begins a later paragraph, a list item or bold words, and a file with CRLF", () => {
    const words = [
      "Something new.",
      "",
      "Deprecated: `--old` goes in 0.10.0; `--new` takes its place.",
      "",
      "- **Breaking: the form is gone.**",
      "- A plain item.",
      "",
      "  Security: a token was read from the address.",
      "",
      "1. Forced: the host ended the route.",
    ].join("\r\n");
    assert.deepEqual(changeset("c.md", "patch", words).marks, [
      "Deprecated:",
      "Breaking:",
      "Security:",
      "Forced:",
    ]);
  });

  it("reads none in the middle of a paragraph, in a block of code, or of another word", () => {
    const fence = "`".repeat(3);
    const words = [
      "An entry that takes something away begins with the mark, as",
      "Breaking: does here in the middle of a paragraph.",
      "",
      `${fence}md`,
      "",
      "Breaking: an example of an entry.",
      fence,
      "",
      "Agent accounts: add the scope.",
      "",
      "Why: it is asked for.",
      "",
      "Nonbreaking: no mark at all.",
    ].join("\n");
    assert.deepEqual(changeset("d.md", "patch", words).marks, []);
  });

  it("reads a file with no front-matter as words with no bump", () => {
    assert.deepEqual(changesetOf("e.md", "Breaking: all of it.\n"), {
      name: "e.md",
      bump: undefined,
      marks: ["Breaking:"],
    });
  });
});

describe("what a patch may not say", () => {
  const breaking = changeset("gone.md", "patch", "Breaking: `console foo` is gone.");

  it("refuses Breaking: where no pending changeset is a minor, and names the file", () => {
    const problems = markProblems([breaking, changeset("new.md", "patch", "Something new.")]);
    assert.equal(problems.length, 1);
    assert.match(problems[0], /\.changeset\/gone\.md says `Breaking:`/);
    assert.match(problems[0], /Deprecated:.*Security:.*Forced:/);
  });

  it("passes it beside the minor that begins a line, whichever file holds the minor", () => {
    assert.deepEqual(markProblems([breaking, changeset("line.md", "minor", "The next line.")]), []);
    assert.deepEqual(markProblems([changeset("both.md", "minor", "Breaking: gone.")]), []);
  });

  it("passes what could not wait, an announcement, and a patch with no mark", () => {
    assert.deepEqual(
      markProblems([
        changeset("a.md", "patch", "Security: a token is no longer read from the address."),
        changeset("b.md", "patch", "Forced: the host ended the route the command read."),
        changeset("c.md", "patch", "Deprecated: `--old` goes in 0.10.0."),
        changeset("d.md", "patch", "A page shows more."),
      ]),
      [],
    );
    assert.deepEqual(markProblems([]), []);
  });

  it("takes the highest bump of the changesets", () => {
    assert.equal(highestBump([]), undefined);
    assert.equal(highestBump([changeset("a.md", "patch", "x")]), "patch");
    assert.equal(
      highestBump([changeset("a.md", "patch", "x"), changeset("b.md", "minor", "y")]),
      "minor",
    );
    assert.equal(nextVersion("0.9.4", "patch"), "0.9.5");
    assert.equal(nextVersion("0.9.4", "minor"), "0.10.0");
    assert.equal(nextVersion("0.9.4", undefined), "0.9.4");
  });
});

describe("where a floor may stand", () => {
  const floors = (client, server) => [
    { name: "CLIENT_POLICY.atLeast", value: client },
    { name: "CONSOLE_AT_LEAST", value: server },
  ];
  const minor = changeset("line.md", "minor", "The next line.");

  it("is, from 0.9.0, the first version of the line before at the lowest, and never below 0.9.0", () => {
    assert.equal(lowestFloor("0.8.4"), "0.8.0");
    assert.equal(lowestFloor("0.9.0"), "0.9.0");
    assert.equal(lowestFloor("0.9.7"), "0.9.0");
    assert.equal(lowestFloor("0.10.0"), "0.9.0");
    assert.equal(lowestFloor("0.11.3"), "0.10.0");
    assert.equal(lowestFloor("1.0.0"), "1.0.0");
    assert.equal(lowestFloor("1.3.1"), "1.2.0");
  });

  it("passes the floors a line begins with, said with Breaking: beside its minor", () => {
    const changesets = [minor, changeset("floors.md", "patch", "Breaking: 0.8 is taken no more.")];
    assert.deepEqual(
      floorProblems({
        floors: floors("0.9.0", "0.9.0"),
        version: "0.8.3",
        next: "0.9.0",
        changesets,
      }),
      [],
    );
  });

  it("passes floors left in the line before when the next line is adopted, and through its patches", () => {
    for (const [version, next, changesets] of [
      ["0.9.6", "0.10.0", [minor]],
      ["0.10.0", "0.10.0", []],
      ["0.10.3", "0.10.4", [changeset("a.md", "patch", "A page shows more.")]],
    ]) {
      assert.deepEqual(
        floorProblems({ floors: floors("0.9.0", "0.9.4"), version, next, changesets }),
        [],
        `${version} to ${next}`,
      );
    }
  });

  it("refuses a floor below what the rule takes, and one later than the version being made", () => {
    const below = floorProblems({
      floors: floors("0.8.2", "0.9.0"),
      version: "0.9.1",
      next: "0.9.2",
      changesets: [],
    });
    assert.equal(below.length, 1);
    assert.match(below[0], /CLIENT_POLICY\.atLeast is 0\.8\.2, below 0\.9\.0/);
    const two = floorProblems({
      floors: floors("0.9.9", "0.9.0"),
      version: "0.11.0",
      next: "0.11.1",
      changesets: [],
    });
    assert.match(two[0], /below 0\.10\.0/);
    const later = floorProblems({
      floors: floors("0.9.0", "0.9.5"),
      version: "0.9.1",
      next: "0.9.2",
      changesets: [],
    });
    assert.equal(later.length, 1);
    assert.match(later[0], /CONSOLE_AT_LEAST is 0\.9\.5, later than 0\.9\.2/);
  });

  it("refuses a floor raised to the version being made that no changeset says", () => {
    const raised = {
      floors: floors("0.9.2", "0.9.0"),
      version: "0.9.1",
      next: "0.9.2",
    };
    const silent = floorProblems({
      ...raised,
      changesets: [changeset("a.md", "patch", "A page shows more.")],
    });
    assert.equal(silent.length, 1);
    assert.match(silent[0], /raised to 0\.9\.2, the version being made/);
    assert.match(silent[0], /no pending changeset says `Security:` or `Forced:`/);
    // In a patch it is said as what could not wait; `Breaking:` there is refused by its own rule.
    for (const words of [
      "Security: a command below it sends a token where a log keeps it.",
      "Forced: the host ended what an older command asks.",
    ]) {
      assert.deepEqual(
        floorProblems({ ...raised, changesets: [changeset("a.md", "patch", words)] }),
        [],
      );
    }
    // Once released, the floor is the version itself and asks for nothing more.
    assert.deepEqual(
      floorProblems({ ...raised, version: "0.9.2", next: "0.9.2", changesets: [] }),
      [],
    );
  });

  it("refuses a floor raised to a line's first version, which takes nothing of the line before, unless it could not wait", () => {
    const raised = { floors: floors("0.10.0", "0.9.0"), version: "0.9.6", next: "0.10.0" };
    const breaking = changeset("a.md", "patch", "Breaking: a command of 0.9 is taken no more.");
    const told = floorProblems({ ...raised, changesets: [minor, breaking] });
    assert.equal(told.length, 1);
    assert.match(told[0], /CLIENT_POLICY\.atLeast is raised to 0\.10\.0/);
    assert.match(told[0], /raises a floor to a release of the line before/);
    assert.deepEqual(
      floorProblems({
        ...raised,
        changesets: [
          minor,
          changeset("a.md", "patch", "Security: a command of 0.9 sends a token in the clear."),
        ],
      }),
      [],
    );
    // To the release of the line before that announced it: nothing more is asked.
    assert.deepEqual(
      floorProblems({ ...raised, floors: floors("0.9.4", "0.9.0"), changesets: [minor, breaking] }),
      [],
    );
  });

  it("says of a floor that is no version that it is none", () => {
    const problems = floorProblems({
      floors: floors(undefined, "0.9.0"),
      version: "0.9.0",
      next: "0.9.0",
      changesets: [],
    });
    assert.deepEqual(problems, [
      "packages/console/src/compat.ts does not name CLIENT_POLICY.atLeast as a version",
    ]);
  });
});
