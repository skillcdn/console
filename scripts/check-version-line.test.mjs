// The rules of scripts/check-version-line.mjs that hold what a release keeps
// (docs/specs/stability.md, ADR-0339): which marks a changeset carries, that `Breaking:` waits
// for a line's first release and names the release that announced it, where a line begins and
// that none is skipped, where the floors of the compat module may stand, and that a name the
// last release was made with is still in its record. Run with Node's own runner, as part of
// `pnpm check`; reads no file but the module of the runner's that the check itself reads.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import * as check from "./check-version-line.mjs";

const {
  announcementProblems,
  beginProblems,
  changelogOf,
  changesetOf,
  digestOf,
  floorProblems,
  floorsOf,
  heldOf,
  highestBump,
  lowestFloor,
  markProblems,
  namesOf,
  narrows,
  nextVersion,
  ofRest,
  skippedProblems,
  snapshotProblems,
  surfaceProblems,
  takenProblems,
  widened,
} = check;

/** A changeset as its file is written: the bump, then its words. */
const changeset = (name, bump, words) =>
  changesetOf(name, `---\n"@skillcdn/console": ${bump}\n---\n\n${words}\n`);

describe("the marks of a changeset", () => {
  it("reads the bump and the mark its words begin with", () => {
    assert.deepEqual(changeset("a.md", "patch", "Breaking: `console foo` is gone."), {
      name: "a.md",
      front: true,
      bump: "patch",
      unread: undefined,
      marks: ["Breaking:"],
      announced: [null],
      raises: [],
      miswritten: [],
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

  it("reads none in the middle of a line, in a block of code, or of another word", () => {
    const fence = "`".repeat(3);
    const words = [
      "An entry that takes something away begins with the mark, and a line that says",
      "the word Breaking: in its middle marks nothing.",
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
      front: false,
      bump: undefined,
      unread: undefined,
      marks: ["Breaking:"],
      announced: [null],
      raises: [],
      miswritten: [],
    });
  });

  it("reads which floor an entry says it raises, and to what, in the paragraph its mark begins", () => {
    const words = [
      "- Breaking: gone. Announced in 0.9.4. The oldest command is 0.9.4, and the oldest console is",
      "  0.9.3.",
      "- Security: a mend. The oldest",
      "  command is `0.9.5`.",
      "- The oldest console is 0.9.6.",
      "",
      "Deprecated: the way of before. The oldest command is 0.9.7.",
    ].join("\n");
    assert.deepEqual(changeset("f.md", "patch", words).raises, [
      { mark: "Breaking:", floor: "CLIENT_POLICY.atLeast", value: "0.9.4", announced: "0.9.4" },
      { mark: "Breaking:", floor: "CONSOLE_AT_LEAST", value: "0.9.3", announced: "0.9.4" },
      { mark: "Security:", floor: "CLIENT_POLICY.atLeast", value: "0.9.5", announced: undefined },
    ]);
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
    const begun = (words) =>
      floorProblems({
        floors: floors("0.9.0", "0.9.0"),
        version: "0.8.3",
        next: "0.9.0",
        changesets: [minor, changeset("floors.md", "patch", words)],
      });
    assert.deepEqual(
      begun(
        "Breaking: a console and a command of 0.8 go with nothing of 0.9: the oldest command is 0.9.0, and\nthe oldest\nconsole is `0.9.0`.",
      ),
      [],
    );
    // Said of one of the two, the other is raised by nothing.
    const one = begun("Breaking: 0.8 is taken no more. The oldest command is 0.9.0.");
    assert.equal(one.length, 1);
    assert.match(
      one[0],
      /CONSOLE_AT_LEAST is raised to 0\.9\.0.*"The oldest console is 0\.9\.0\."/,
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
    // It says what the entry has to look like, and where that stands.
    assert.match(
      silent[0],
      /an entry that begins `Security:` or `Forced:` and says in the same paragraph "The oldest command is 0\.9\.2\." \(docs\/agreement\/sharing-main\.md\)/,
    );
    // In a patch it is said as what could not wait; `Breaking:` there is refused by its own rule.
    for (const words of [
      "Security: a command below it sends a token where a log keeps it. The oldest command is 0.9.2.",
      "Forced: the host ended what an older command asks.\nSo the oldest\ncommand is `0.9.2` from here on.",
      "A page shows more.\n\n- Security: a token is kept out of a log. The oldest command is 0.9.2.",
    ]) {
      assert.deepEqual(
        floorProblems({ ...raised, changesets: [changeset("a.md", "patch", words)] }),
        [],
      );
    }
    // Once released, the floor is the version itself and asks for nothing more.
    const released = { ...raised, version: "0.9.2", next: "0.9.2", changesets: [] };
    const was = { "CLIENT_POLICY.atLeast": "0.9.2", CONSOLE_AT_LEAST: "0.9.0" };
    assert.deepEqual(floorProblems({ ...released, was }), []);
    // Raised after the release, with nothing pending to say so, it is refused before anything else is.
    const after = floorProblems({
      ...released,
      was: { ...was, "CLIENT_POLICY.atLeast": "0.9.0" },
    });
    assert.equal(after.length, 1);
    assert.match(after[0], /CLIENT_POLICY\.atLeast is raised to 0\.9\.2/);
  });

  it("lets a floor be raised by the entry that names it and its new value, and by no other that is pending", () => {
    const was = { "CLIENT_POLICY.atLeast": "0.9.0", CONSOLE_AT_LEAST: "0.9.0" };
    const patch = { floors: floors("0.9.2", "0.9.0"), version: "0.9.3", next: "0.9.4", was };
    const made = { ...patch, floors: floors("0.9.4", "0.9.0") };
    const line = { ...patch, next: "0.10.0" };
    const about = (words) => [minor, changeset("why.md", "patch", words)];
    const told = "The oldest command is";
    for (const [raise, words] of [
      [patch, `Security: a token is kept out of a log. ${told} 0.9.2.`],
      [made, `Forced: the host ended what an older command asks. ${told} 0.9.4.`],
      [line, `Breaking: the way of before is gone. Announced in 0.9.2. ${told} 0.9.2.`],
    ]) {
      assert.deepEqual(floorProblems({ ...raise, changesets: about(words) }), [], words);
    }
    for (const [raise, words, beside] of [
      // Whatever it is about, it speaks of no floor.
      [patch, "Security: a log no longer holds a token."],
      [made, "Forced: the host ended a scope."],
      [line, "Breaking: a route is gone. Announced in 0.9.2."],
      // Of the other floor, of another value, of one that only begins as this one does: no floor stands there.
      [
        patch,
        "Security: a token is kept out of a log. The oldest console is 0.9.2.",
        /"The oldest console is 0\.9\.2\.", and CONSOLE_AT_LEAST is 0\.9\.0/,
      ],
      [
        patch,
        `Security: a token is kept out of a log. ${told} 0.9.1.`,
        /"The oldest command is 0\.9\.1\."/,
      ],
      [
        patch,
        `Security: a token is kept out of a log. ${told} 0.9.20.`,
        /"The oldest command is 0\.9\.20\."/,
      ],
      [
        made,
        `Security: a token is kept out of a log. ${told} 0.9.2.`,
        /"The oldest command is 0\.9\.2\."/,
      ],
      // In a paragraph the mark does not begin, and under one that takes nothing away.
      [patch, `Security: a token is kept out of a log.\n\n${told} 0.9.2.`],
      [patch, `Deprecated: the way of before goes in 0.10.0. ${told} 0.9.2.`],
      [patch, `${told} 0.9.2.`],
    ]) {
      const problems = floorProblems({ ...raise, changesets: about(words) });
      assert.equal(problems.length, beside === undefined ? 1 : 2, words);
      assert.match(
        problems[0],
        new RegExp(`"The oldest command is ${raise.floors[0].value}\\."`),
        words,
      );
      if (beside !== undefined) assert.match(problems[1], beside, words);
    }
    // Two entries, each with its half: neither says that this floor is raised for what it mends.
    const halves = [
      changeset("a.md", "patch", "Security: a log no longer holds a token."),
      changeset("b.md", "patch", `${told} 0.9.2.`),
    ];
    assert.equal(floorProblems({ ...patch, changesets: halves }).length, 1);
    // By a line's first release no further than the release that very entry was announced in.
    const early = `Breaking: a flag is gone. Announced in 0.9.1. ${told} 0.9.2.`;
    const further = floorProblems({
      ...line,
      changesets: [
        ...about(early),
        changeset("b.md", "patch", "Breaking: a route is gone. Announced in 0.9.3."),
      ],
    });
    assert.equal(further.length, 1);
    assert.match(further[0], /names as its announcement is 0\.9\.1/);
    // Unless another entry says of the same floor that it could not wait.
    const urgent = changeset(
      "b.md",
      "patch",
      `Security: a token is kept out of a log. ${told} 0.9.2.`,
    );
    assert.deepEqual(floorProblems({ ...line, changesets: [...about(early), urgent] }), []);
  });

  it("refuses a floor raised to a line's first version, which takes nothing of the line before, unless it could not wait", () => {
    const raised = { floors: floors("0.10.0", "0.9.0"), version: "0.9.6", next: "0.10.0" };
    const breaking = (version) =>
      changeset(
        "a.md",
        "patch",
        `Breaking: what an older command asks is gone. The oldest command is ${version}.`,
      );
    const told = floorProblems({ ...raised, changesets: [minor, breaking("0.10.0")] });
    assert.equal(told.length, 1);
    assert.match(told[0], /CLIENT_POLICY\.atLeast is raised to 0\.10\.0/);
    assert.match(told[0], /raises a floor to a release of the line before/);
    assert.deepEqual(
      floorProblems({
        ...raised,
        changesets: [
          minor,
          changeset(
            "a.md",
            "patch",
            "Security: a command of 0.9 sends a token in the clear. The oldest command is 0.10.0.",
          ),
        ],
      }),
      [],
    );
    // To the release of the line before that announced it: nothing more is asked.
    assert.deepEqual(
      floorProblems({
        ...raised,
        floors: floors("0.9.4", "0.9.0"),
        changesets: [minor, breaking("0.9.4")],
      }),
      [],
    );
  });

  it("refuses an entry that says of a floor what it does not stand at, whether or not one is raised", () => {
    const was = { "CLIENT_POLICY.atLeast": "0.9.0", CONSOLE_AT_LEAST: "0.9.0" };
    const patch = { floors: floors("0.9.0", "0.9.0"), version: "0.9.3", next: "0.9.4", was };
    const line = { ...patch, next: "0.10.0" };
    const about = (...words) => [
      minor,
      ...words.map((one, at) => changeset(`${at}.md`, "patch", one)),
    ];
    const page = "Security: a page no longer shows an address.";
    // Neither floor is raised, and the changelog would say that one is.
    const [stray, ...none] = floorProblems({
      ...patch,
      changesets: about(`${page} The oldest console is 0.9.1.`),
    });
    assert.deepEqual(none, []);
    assert.match(
      stray,
      /^\.changeset\/0\.md says "The oldest console is 0\.9\.1\.", and CONSOLE_AT_LEAST is 0\.9\.0 \(packages\/console\/src\/compat\.ts\)/,
    );
    for (const [raise, words] of [
      [patch, [`Forced: a scope ended.\nThe oldest\ncommand is \`0.9.2\` from here on.`]],
      [line, ["Breaking: a flag is gone. Announced in 0.9.2. The oldest command is 0.9.2."]],
      // One left behind where the floor went elsewhere under a second entry, or was put back.
      [
        { ...patch, floors: floors("0.9.2", "0.9.0") },
        [`${page} The oldest command is 0.9.1.`, `${page} The oldest command is 0.9.2.`],
      ],
      // The same words twice in one entry are said once.
      [patch, [`${page} The oldest command is 0.9.1. So the oldest command is 0.9.1.`]],
    ]) {
      const problems = floorProblems({ ...raise, changesets: about(...words) });
      assert.equal(problems.length, 1, words[0]);
      assert.match(problems[0], /^\.changeset\/0\.md says "The oldest command is 0\.9\.[12]\."/);
    }
    // What a floor does stand at may be said by whoever likes, and one that is no version is said once.
    const stands = about(`${page} The oldest console is 0.9.0.`);
    assert.deepEqual(floorProblems({ ...patch, changesets: stands }), []);
    const no = floorProblems({
      ...patch,
      floors: floors("0.9.0", undefined),
      changesets: stands,
    });
    assert.deepEqual(no, [
      "packages/console/src/compat.ts does not name CONSOLE_AT_LEAST as a version",
    ]);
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

describe("a mark written another way", () => {
  const fence = "`".repeat(3);

  it("is read as no mark and refused, each form with how the mark is written", () => {
    const forms = [
      "*Breaking:* `console foo` is gone.",
      "__Breaking:__ `console foo` is gone.",
      "### Breaking: `console foo` is gone.",
      "> Breaking: `console foo` is gone.",
      "- [ ] Breaking: `console foo` is gone.",
      "BREAKING: `console foo` is gone.",
      "BREAKING CHANGE: `console foo` is gone.",
      "breaking: `console foo` is gone.",
      "- [x] Breaking: `console foo` is gone.",
      "2. - Breaking: `console foo` is gone.",
      "[Breaking:](docs/specs/cli.md) `console foo` is gone.",
      "\u26a0 Breaking: `console foo` is gone.",
      "**Breaking**: `console foo` is gone.",
      "<b>Breaking:</b> `console foo` is gone.",
      "<!-- a note --> Breaking: `console foo` is gone.",
      ":warning: Breaking: `console foo` is gone.",
      "- :warning: **Breaking**: `console foo` is gone.",
    ];
    for (const mark of ["Breaking", "Deprecated", "Security", "Forced"]) {
      for (const written of forms) {
        const form = written
          .replaceAll("Breaking", mark)
          .replaceAll("BREAKING", mark.toUpperCase())
          .replaceAll("breaking", mark.toLowerCase());
        const read = changeset("m.md", "patch", `Words first.\n\n${form}`);
        assert.deepEqual(read.marks, [], form);
        assert.deepEqual(read.miswritten, [form], form);
        for (const beside of [[], [changeset("line.md", "minor", "The next line.")]]) {
          const problems = markProblems([read, ...beside]);
          assert.equal(problems.length, 1, form);
          assert.match(
            problems[0],
            new RegExp(`\\.changeset/m\\.md has a line that begins with "${mark}"`, "i"),
          );
          assert.ok(problems[0].includes(`is written \`${mark}:\`, plain or in bold`), form);
        }
      }
    }
    // The noun of an announcement, which is no mark either.
    const noun = changeset("n.md", "patch", "Deprecation: `console foo` goes in 0.10.0.");
    assert.match(markProblems([noun])[0], /is written `Deprecated:`/);
  });

  it("takes no longer over a line of many brackets and colons than over any other", () => {
    for (const long of ["<>".repeat(20_000), ":-".repeat(20_000), "<:->".repeat(10_000)]) {
      const began = performance.now();
      assert.deepEqual(changeset("l.md", "patch", `${long} x`).miswritten, []);
      assert.ok(performance.now() - began < 2000);
    }
  });

  it("refuses the mark's own words where they do not begin a paragraph", () => {
    const read = changeset("p.md", "patch", "Words that go on,\nBreaking: on a line of their own.");
    assert.deepEqual(read.marks, []);
    assert.equal(markProblems([read]).length, 1);
  });

  it("passes the word further into a line, and another word that begins like it", () => {
    const words = [
      "This is not breaking anything a release keeps.",
      "",
      "Nonbreaking: no mark at all.",
      "",
      "Breakingly new words.",
      "",
      "A forced sign-out is said; the security of a page is not touched, nor is anything deprecated.",
      "",
      "Insecurity, enforced: two words that hold a mark's.",
    ].join("\n");
    assert.deepEqual(changeset("w.md", "patch", words).miswritten, []);
  });

  it("reads the mark after a heading or a block of code with no empty line between", () => {
    assert.deepEqual(changeset("h.md", "patch", "## What goes\nBreaking: gone.").marks, [
      "Breaking:",
    ]);
    const after = [`${fence}sh`, "console foo", fence, "Breaking: gone."].join("\n");
    assert.deepEqual(changeset("f.md", "patch", after).marks, ["Breaking:"]);
  });

  it("ends a block of code where the runner ends it", () => {
    const four = "`".repeat(4);
    const nested = [
      `${four}md`,
      fence,
      "Breaking: an example.",
      fence,
      four,
      "",
      "Breaking: gone.",
    ];
    const read = changeset("n.md", "patch", nested.join("\n"));
    assert.deepEqual(read.marks, ["Breaking:"]);
    assert.equal(read.announced.length, 1);
    assert.deepEqual(read.miswritten, []);

    const tildes = [fence, "~~~", "Breaking: an example.", fence, "", "Breaking: gone."];
    assert.equal(changeset("t.md", "patch", tildes.join("\n")).announced.length, 1);

    const span = [`${fence}console foo${fence} is how it was run.`, "", "Breaking: gone."];
    assert.deepEqual(changeset("s.md", "patch", span.join("\n")).marks, ["Breaking:"]);
  });

  it("reads a bump however YAML writes it, and refuses one it cannot read", () => {
    const front = (line) => changesetOf("y.md", `---\n${line}\n---\n\nWords.\n`);
    for (const line of [
      '"@skillcdn/console": minor # the next line',
      '"@skillcdn/console": "minor"',
      "'@skillcdn/console' : minor",
    ]) {
      assert.equal(front(line).bump, "minor", line);
      assert.deepEqual(markProblems([front(line)]), [], line);
    }
    for (const line of ['"@skillcdn/console": Minor', '{ "@skillcdn/console": minor }']) {
      assert.equal(front(line).bump, undefined, line);
      assert.match(markProblems([front(line)])[0], /with a bump this check cannot read/, line);
    }
    // One that asks nothing of the package is no mistake.
    assert.deepEqual(markProblems([changesetOf("n.md", "---\n---\n\nWords.\n")]), []);
  });

  it("reads the front matter where the tool that versions a release reads it", () => {
    // What stands before the first line of dashes, and a space behind either, that tool passes over.
    const file = (ahead, dashes) =>
      `${ahead}${dashes}\n"@skillcdn/console": minor\n${dashes}\n\nBreaking: gone.\n`;
    for (const text of [
      file("\uFEFF", "---"),
      file("", "--- "),
      file("\n", "---"),
      file("\uFEFF\r\n", "---\t"),
    ]) {
      const read = changesetOf("f.md", text);
      assert.equal(read.bump, "minor", JSON.stringify(text));
      assert.deepEqual(read.marks, ["Breaking:"], JSON.stringify(text));
    }
    // One with none is read by that tool as no changeset at all, and ends the release there.
    const without = changesetOf("w.md", "Breaking: gone.\n");
    assert.equal(without.bump, undefined);
    assert.match(markProblems([without])[0], /w\.md has no front matter/);
  });

  it("reads a bump whose package is in single quotes", () => {
    const read = changesetOf("q.md", "---\n'@skillcdn/console': minor\n---\n\nThe next line.\n");
    assert.equal(read.bump, "minor");
    assert.equal(
      changesetOf("r.md", "---\n\"@skillcdn/console': minor\n---\n\nWords.\n").bump,
      undefined,
    );
  });
});

describe("where a line begins", () => {
  const taken = changeset("gone.md", "minor", "Breaking: `console work --mine` is gone.");

  it("refuses a minor or a major while the manifests name the package's own line", () => {
    const problems = beginProblems({ changesets: [taken], own: "0.9", line: "0.9" });
    assert.equal(problems.length, 1);
    assert.match(problems[0], /\.changeset\/gone\.md asks a `minor`/);
    assert.match(problems[0], /begins only in the change that adopts SkillCDN's next one/);
    const major = changeset("one.md", "major", "The first major.");
    assert.equal(beginProblems({ changesets: [major], own: "0.9", line: "0.9" }).length, 1);
  });

  it("passes it where the manifests name the next line, and a patch anywhere", () => {
    assert.deepEqual(beginProblems({ changesets: [taken], own: "0.9", line: "0.10" }), []);
    const patch = changeset("p.md", "patch", "A page shows more.");
    assert.deepEqual(beginProblems({ changesets: [patch], own: "0.9", line: "0.9" }), []);
  });
});

describe("the announcement of what a line takes away", () => {
  const fence = "`".repeat(3);
  const releases = changelogOf(
    [
      "# @skillcdn/console",
      "",
      "## 0.9.4",
      "",
      "### Patch Changes",
      "",
      "- [`abc1234`](https://example.test/commit/abc1234) Thanks [@someone](https://example.test/someone)! - Deprecated: `console work --mine` goes in 0.10.0.",
      "",
      "- abcdef1: A page shows more.",
      "",
      "## 0.9.3",
      "",
      "### Patch Changes",
      "",
      "- abcdef2: A page shows more.",
      "",
      "  Deprecated: `--old` goes in 0.10.0.",
      "",
      "## 0.9.2",
      "",
      "- abcdef3: How an announcement is written:",
      "",
      `  ${fence}md`,
      "  Deprecated: an example.",
      `  ${fence}`,
      "",
      "  It says no more than that, and Deprecated: further in a line marks nothing, nor does",
      "  Deprecated: where a line within a paragraph happens to begin with it.",
      "",
      "## 0.8.3",
      "",
      "- abcdef4: Deprecated: something of the line before the line before.",
    ].join("\n"),
  );
  const line = changeset("line.md", "minor", "The next line.");
  const at = (changesets, next = "0.10.0") =>
    announcementProblems({ changesets: [line, ...changesets], version: "0.9.4", next, releases });

  it("reads the releases a changelog names, and which of them announced something", () => {
    assert.deepEqual([...releases.keys()], ["0.9.4", "0.9.3", "0.9.2", "0.8.3"]);
    assert.deepEqual(
      [...releases.values()].map((release) => release.deprecated),
      [true, true, false, true],
    );
  });

  it("passes a Breaking: entry that names a release of the line before which announced something", () => {
    const words =
      "Breaking: `console work --mine` is gone; run `console work`. Announced in 0.9.4.";
    assert.deepEqual(at([changeset("a.md", "patch", words)]), []);
    const item = "- **Breaking:** `--old` is gone.\n  Announced in 0.9.3.";
    assert.deepEqual(at([changeset("b.md", "patch", item)]), []);
  });

  it("refuses one that names no release, in its own paragraph", () => {
    const none = at([changeset("a.md", "patch", "Breaking: `--old` is gone.")]);
    assert.equal(none.length, 1);
    assert.match(none[0], /\.changeset\/a\.md says `Breaking:` and names no release/);
    const elsewhere = "Breaking: `--old` is gone.\n\nAnnounced in 0.9.4.";
    assert.equal(at([changeset("b.md", "patch", elsewhere)]).length, 1);
    const two = "- Breaking: `--old` is gone. Announced in 0.9.4.\n- Breaking: `--older` is gone.";
    assert.equal(at([changeset("c.md", "patch", two)]).length, 1);
  });

  it("refuses a release of another line, one the changelog does not name, and one that announced nothing", () => {
    const named = (version) =>
      at([changeset("a.md", "patch", `Breaking: gone. Announced in ${version}.`)]);
    assert.match(named("0.8.3")[0], /0\.8\.3 is no release of the line before \(0\.9\)/);
    assert.match(named("0.9.7")[0], /0\.9\.7 is no release of the line before/);
    assert.match(named("0.9.2")[0], /holds no entry under 0\.9\.2 that begins with `Deprecated:`/);
  });

  it("asks none of the first version of the rule, of what could not wait, or of a patch", () => {
    const plain = changeset("a.md", "patch", "Breaking: gone.");
    assert.deepEqual(
      announcementProblems({
        changesets: [line, plain],
        version: "0.8.3",
        next: "0.9.0",
        releases,
      }),
      [],
    );
    assert.deepEqual(at([changeset("s.md", "patch", "Security: a token is no longer read.")]), []);
    assert.deepEqual(at([changeset("f.md", "patch", "Forced: the host ended the route.")]), []);
    assert.deepEqual(
      announcementProblems({ changesets: [plain], version: "0.9.4", next: "0.9.5", releases }),
      [],
    );
  });
});

describe("a line is never skipped", () => {
  const releases = changelogOf("## 0.9.6\n\n## 0.9.0\n\n## 0.8.3\n");
  const floors = (client, server) => [
    { name: "CLIENT_POLICY.atLeast", value: client },
    { name: "CONSOLE_AT_LEAST", value: server },
  ];

  it("passes the next patch, the next line, and a floor at the version being made", () => {
    for (const next of ["0.9.6", "0.9.7", "0.10.0"]) {
      const problems = skippedProblems({
        version: "0.9.6",
        next,
        floors: floors("0.9.0", "0.9.6"),
        releases,
      });
      assert.deepEqual(problems, [], next);
    }
    assert.deepEqual(
      skippedProblems({
        version: "0.8.3",
        next: "0.9.0",
        floors: floors("0.9.0", "0.9.0"),
        releases,
      }),
      [],
    );
  });

  it("refuses a version set by hand to a line nobody released, whose commands would all be refused", () => {
    const problems = skippedProblems({
      version: "0.10.0",
      next: "0.11.0",
      floors: floors("0.10.0", "0.10.0"),
      releases,
    });
    assert.equal(problems.length, 1);
    assert.match(problems[0], /is 0\.10\.0, which packages\/console\/CHANGELOG\.md does not name/);
    assert.match(problems[0], /a line is never skipped/);
  });

  it("refuses a line whose first version was never released, and a floor at a version never published", () => {
    const gap = changelogOf("## 0.10.3\n\n## 0.9.6\n\n## 0.9.0\n");
    const line = skippedProblems({
      version: "0.10.3",
      next: "0.11.0",
      floors: floors("0.10.3", "0.10.3"),
      releases: gap,
    });
    assert.equal(line.length, 1);
    assert.match(line[0], /the line before 0\.11\.0 begins with 0\.10\.0/);
    const floor = skippedProblems({
      version: "0.9.6",
      next: "0.10.0",
      floors: floors("0.9.7", "0.9.0"),
      releases,
    });
    assert.equal(floor.length, 1);
    assert.match(
      floor[0],
      /CLIENT_POLICY\.atLeast is 0\.9\.7, which .* does not name as a release/,
    );
  });

  it("asks nothing before the rule of two lines", () => {
    assert.deepEqual(
      skippedProblems({
        version: "0.8.0",
        next: "0.8.4",
        floors: floors("0.8.1", "0.8.1"),
        releases: changelogOf("## 0.7.9\n"),
      }),
      [],
    );
  });
});

describe("the first version of a major", () => {
  const floors = [
    { name: "CLIENT_POLICY.atLeast", value: "1.0.0" },
    { name: "CONSOLE_AT_LEAST", value: "1.0.0" },
  ];
  const releases = changelogOf("## 0.12.3\n\n- abcdef1: Deprecated: the commands of 0.x.\n");
  const major = changeset(
    "one.md",
    "major",
    "Breaking: a console of 1.0 takes no command of 0.x. Announced in 0.12.3. The oldest command is 1.0.0, and the oldest console is 1.0.0.",
  );

  it("takes nothing of the major before, so its floors are its own", () => {
    assert.equal(lowestFloor("1.0.0"), "1.0.0");
    assert.equal(lowestFloor("1.1.0"), "1.0.0");
    assert.equal(lowestFloor("1.2.4"), "1.1.0");
  });

  it("passes floors raised to it under Breaking: beside the major, announced in the last line of 0.x", () => {
    const state = { version: "0.12.3", next: "1.0.0", changesets: [major] };
    assert.deepEqual(markProblems([major]), []);
    assert.deepEqual(floorProblems({ ...state, floors }), []);
    assert.deepEqual(skippedProblems({ ...state, floors, releases }), []);
    assert.deepEqual(announcementProblems({ ...state, releases }), []);
  });

  it("refuses them where no changeset says so, and floors left in 0.x", () => {
    const silent = [changeset("one.md", "major", "The first major.")];
    const state = { version: "0.12.3", next: "1.0.0", changesets: silent };
    assert.equal(floorProblems({ ...state, floors }).length, 2);
    const left = floors.map((floor) => ({ ...floor, value: "0.12.0" }));
    assert.match(floorProblems({ ...state, floors: left })[0], /below 1\.0\.0/);
  });

  it("does not take Breaking: for a floor raised to the first version of a later line", () => {
    const line = changeset(
      "line.md",
      "minor",
      "Breaking: gone. Announced in 1.0.4. The oldest command is 1.1.0, and the oldest console is 1.1.0.",
    );
    const raised = floors.map((floor) => ({ ...floor, value: "1.1.0" }));
    const problems = floorProblems({
      floors: raised,
      version: "1.0.4",
      next: "1.1.0",
      changesets: [line],
    });
    assert.equal(problems.length, 2);
  });
});

describe("a floor raised since the last release", () => {
  const was = { "CLIENT_POLICY.atLeast": "0.9.0", CONSOLE_AT_LEAST: "0.9.0" };
  const floors = (client) => [
    { name: "CLIENT_POLICY.atLeast", value: client },
    { name: "CONSOLE_AT_LEAST", value: "0.9.0" },
  ];
  const patch = changeset("p.md", "patch", "A page shows more.");
  const line = changeset("line.md", "minor", "The next line.");
  const at = (client, next, changesets) =>
    floorProblems({ floors: floors(client), version: "0.9.6", next, changesets, was });

  it("is refused in a patch, to a version already released too, unless it could not wait", () => {
    const problems = at("0.9.3", "0.9.7", [patch]);
    assert.equal(problems.length, 1);
    assert.match(problems[0], /raised to 0\.9\.3, and 0\.9\.6 was released with 0\.9\.0/);
    assert.deepEqual(at("0.9.0", "0.9.7", [patch]), []);
    const urgent = changeset(
      "s.md",
      "patch",
      "Security: a command before 0.9.3 sends its token. The oldest command is 0.9.3.",
    );
    assert.deepEqual(at("0.9.3", "0.9.7", [patch, urgent]), []);
  });

  it("goes, at a line's first release, no further than the release that announced what the entry takes away", () => {
    const breaking = (client) =>
      changeset(
        "b.md",
        "patch",
        `Breaking: gone. Announced in 0.9.4. The oldest command is ${client}.`,
      );
    assert.deepEqual(at("0.9.4", "0.10.0", [line, breaking("0.9.4")]), []);
    assert.deepEqual(at("0.9.2", "0.10.0", [line, breaking("0.9.2")]), []);
    const past = at("0.9.6", "0.10.0", [line, breaking("0.9.6")]);
    assert.equal(past.length, 1);
    assert.match(past[0], /names as its announcement is 0\.9\.4/);
    assert.equal(at("0.9.4", "0.10.0", [line]).length, 1);
  });

  it("follows the rule of two lines with no mark, where the line being made leaves one behind, and no further", () => {
    for (const { version, next, before, lowest, further } of [
      { version: "0.10.3", next: "0.11.0", before: "0.9.0", lowest: "0.10.0", further: "0.10.2" },
      { version: "1.1.4", next: "1.2.0", before: "1.0.0", lowest: "1.1.0", further: "1.1.3" },
    ]) {
      const to = (value) =>
        floorProblems({
          floors: Object.keys(was).map((name) => ({ name, value })),
          version,
          next,
          changesets: [line],
          was: Object.fromEntries(Object.keys(was).map((name) => [name, before])),
        });
      const left = to(before);
      assert.equal(left.length, 2, next);
      assert.match(left[0], new RegExp(`below ${lowest}, the oldest version a package of ${next}`));
      assert.deepEqual(to(lowest), [], next);
      const past = to(further);
      assert.equal(past.length, 2, next);
      assert.match(past[0], new RegExp(`raised to ${further}, and ${version} was released with`));
      assert.match(past[0], /no further than .* with no mark/);
    }
    // At any other time a floor stays: a patch of the line that kept two leaves it where it was.
    const patched = floorProblems({
      floors: floors("0.10.0"),
      version: "0.10.3",
      next: "0.10.4",
      changesets: [patch],
      was,
    });
    assert.equal(patched.length, 1);
    assert.match(patched[0], /raised to 0\.10\.0, and 0\.10\.3 was released with 0\.9\.0/);
  });
});

describe("the floors as the compat module names them", () => {
  it("reads the floor of the command beside the versions it refuses, on one line or on several", () => {
    const one =
      'export const CLIENT_POLICY: ClientPolicy = { atLeast: "0.9.0", refused: ["0.9.3"] };\nexport const CONSOLE_AT_LEAST = "0.9.1";\n';
    assert.deepEqual(floorsOf(one), [
      { name: "CLIENT_POLICY.atLeast", value: "0.9.0" },
      { name: "CONSOLE_AT_LEAST", value: "0.9.1" },
    ]);
    const several =
      'export const CLIENT_POLICY: ClientPolicy = {\n  atLeast: "0.9.2",\n  refused: ["0.9.3"],\n};\n';
    assert.equal(floorsOf(several)[0].value, "0.9.2");
    assert.equal(floorsOf(several)[1].value, undefined);
    assert.equal(
      floorsOf('export const CLIENT_POLICY: ClientPolicy = { atLeast: "0.9.0" };')[0].value,
      "0.9.0",
    );
  });
});

describe("what was released is the baseline", () => {
  const image = "apps/console/surface/image.txt";
  const command = "packages/console/surface/command.txt";
  const plugin = "packages/console/surface/plugin.txt";
  const baseline = {
    from: "0.9.0",
    version: "0.9.0",
    records: {
      [image]: ["role api", "exits 70 (failure)", "RUN_ENDED_AFTER_HOURS"],
      [command]: ["console work", "console exits 3 (waiting)"],
      [plugin]: ["capability outbound:fetch", "capability outbound:webrtc"],
    },
  };
  /** The records after four changes, each written again with `pnpm surface:write`. */
  const changed = new Map([
    [image, ["role api", "exits 75 (failure)", "RUNS_END_AFTER_HOURS"]],
    [command, ["console work", "console exits 5 (waiting)"]],
    [plugin, ["capability outbound:fetch"]],
  ]);
  const kept = new Map(Object.entries(baseline.records));
  const patch = changeset("more.md", "patch", "A page shows more.");
  const at = (records, version = "0.9.0", lists = {}) =>
    surfaceProblems({ baseline, records, version, ...lists });

  it("reads of a record the lines that name something", () => {
    assert.deepEqual(
      namesOf("# What this record holds,\n# in two lines.\n\nrole api\r\n\nrole worker\n"),
      ["role api", "role worker"],
    );
  });

  it("refuses, in a patch, a variable named anew, two exit codes changed and a capability gone, though each record was written again", () => {
    const problems = at(changed);
    assert.equal(problems.length, 3);
    assert.match(problems[0], /image\.txt no longer holds 2 lines that 0\.9\.0 was released with/);
    // As the list of what goes is written, to be copied into it.
    assert.match(problems[0], /:\n {4}"exits 70 \(failure\)",\n {4}"RUN_ENDED_AFTER_HOURS"\n/);
    assert.match(problems[1], /"console exits 3 \(waiting\)"/);
    assert.match(
      problems[2],
      /plugin\.txt no longer holds a line .*\n {4}"capability outbound:webrtc"/,
    );
    assert.match(
      problems[0],
      /`pnpm surface:write` writes a record again and does not make this pass/,
    );
  });

  it("refuses each of the four by itself", () => {
    for (const [path, lines] of changed) {
      assert.equal(at(new Map([...kept, [path, lines]])).length, 1, path);
    }
  });

  it("passes those that are named, each with the changeset it goes with, and no other", () => {
    const [gone, ...more] = [
      "exits 70 (failure)",
      "RUN_ENDED_AFTER_HOURS",
      "console exits 3 (waiting)",
      "capability outbound:webrtc",
    ];
    const named = (first, others) => ({ taken: { "a.md": first, "b.md": others } });
    assert.deepEqual(at(changed, "0.9.0", named([gone], more)), []);
    const left = at(changed, "0.9.0", named([gone], more.slice(1)));
    assert.equal(left.length, 1);
    assert.match(left[0], /image\.txt no longer holds a line .*\n {4}"RUN_ENDED_AFTER_HOURS"\n/);
    // One that is still there, or was never, is named for nothing; one of the REST contract is the other check's.
    const idle = at(
      changed,
      "0.9.0",
      named([gone, "role api"], [...more, "restRunSchema.a: removed"]),
    );
    assert.equal(idle.length, 1);
    assert.match(idle[0], /names `role api`, and no such line .* take it out from under a\.md/);
    assert.deepEqual([ofRest("*.a: removed"), ofRest("./api restRunSchema")], [true, false]);
  });

  it("lets a line go with a pending changeset whose mark lets it, and with no other", () => {
    const taken = { "why.md": ["role api"] };
    const under = (words) =>
      takenProblems({ taken, changesets: [changeset("why.md", "patch", words)] });
    for (const words of [
      "Breaking: the image has no such role. Announced in 0.9.0.",
      "Security: the role let a frame read what was not its own.",
      "Forced: the product ended what the role did.",
    ]) {
      assert.deepEqual(under(words), [], words);
    }
    for (const words of ["A page shows more.", "Deprecated: the role goes in 0.10.0."]) {
      assert.match(under(words)[0], /why\.md begins none of its words with `Breaking:`/, words);
    }
    assert.match(takenProblems({ taken, changesets: [patch] })[0], /is no pending changeset/);
    const said = changeset("why.md", "patch", "Forced: gone.");
    for (const lines of [[], "role api", [""], [1]]) {
      const problems = takenProblems({ taken: { "why.md": lines }, changesets: [said] });
      assert.match(problems[0], /names no line under why\.md/, JSON.stringify(lines));
    }
    assert.deepEqual(takenProblems({ taken: {}, changesets: [] }), []);
  });

  it("says of the records what is so, and names each line that goes", () => {
    const held = (records, lists = {}) => heldOf({ baseline, records, ...lists });
    assert.equal(held(kept), "the records hold all that 0.9.0 was released with");
    const without = new Map([...kept, [plugin, ["capability outbound:fetch"]]]);
    assert.equal(
      held(without, { noted: { "capability outbound:webrtc": "The other one takes it." } }),
      "the records hold what 0.9.0 was released with, 1 line of it in a form that takes all it took",
    );
    const line = "capability outbound:webrtc";
    const asks = new Map([...without, [image, [...baseline.records[image], "REGION (required)"]]]);
    assert.equal(
      held(asks, { taken: { "b.md": [line], "a.md": ["REGION (required)"] } }),
      `the records hold what 0.9.0 was released with, but for 2 lines that go with a.md, b.md:\n  - REGION (required)\n  - ${line}`,
    );
    assert.equal(
      heldOf({ baseline: { from: "0.9.0" }, records: kept }),
      "no release since 0.9.0 to hold the records to yet",
    );
  });

  it("passes what was added: a line, and a record that is new", () => {
    const more = new Map([
      ...kept,
      [command, [...baseline.records[command], "console work --all"]],
    ]);
    more.set("packages/console/surface/exports.txt", ["./api restTaskSchema"]);
    assert.deepEqual(at(more), []);
    assert.deepEqual(at(kept), []);
  });

  it("lets a bound be widened, and refuses one narrowed", () => {
    const wider = (before, after) => widened(before, new Set(after));
    assert.equal(wider("a.json jobs at most 10 entries", ["a.json jobs at most 20 entries"]), true);
    assert.equal(wider("a.json jobs at most 10 entries", ["a.json jobs at most 5 entries"]), false);
    assert.equal(wider("a.json after at least 5", ["a.json after at least 1"]), true);
    assert.equal(wider("a.json after at least 5", ["a.json after at least 9"]), false);
    assert.equal(wider("a.json data above 5", ["a.json data above 0"]), true);
    assert.equal(wider("a.json data above 0", ["a.json data above 5"]), false);
    // No longer set, with the key still there; and gone with its key.
    assert.equal(wider("a.json args[] at most 400 characters", ["a.json args"]), true);
    assert.equal(wider("a.json args[] at most 400 characters", ["a.json other"]), false);
    // Two bounds of one name are told apart by what they count.
    assert.equal(
      wider("a.json args at most 40 entries", ["a.json args", "a.json args at most 9 characters"]),
      true,
    );
    const name = "a.json jobs[].name matches ";
    assert.equal(wider(`${name}^[a-z][a-z-]{0,31}$`, [`${name}^[a-z][a-z-]{0,63}$`]), true);
    assert.equal(wider(`${name}^[a-z][a-z-]{0,31}$`, [`${name}^[a-z][a-z-]{0,15}$`]), false);
    assert.equal(wider(`${name}^[a-z][a-z-]{0,31}$`, [`${name}^[a-z]{0,31}$`]), false);
    assert.equal(wider("a.json key (required)", ["a.json key"]), true);
    assert.equal(wider("a.json key", ["a.json key (required)"]), false);
    assert.equal(wider('LOG_LEVEL = "trace"', ["LOG_LEVEL", 'LOG_LEVEL = "info"']), false);
    assert.equal(wider("a.json wake left out = 1", ["a.json wake left out = 2"]), false);
  });

  it("holds the kind of a value, and lets one more kind be taken", () => {
    // A list that is a text now takes nothing of what stood there, though every bound it had
    // reads as one no longer set.
    const list = ["a.json channels", "a.json channels is a list", "a.json channels[] is a text"];
    const text = new Set(["a.json channels", "a.json channels is a text"]);
    assert.equal(widened(list[1], text), false);
    assert.equal(
      widened("a.json after is a whole number", new Set(["a.json after is a number"])),
      true,
    );
    assert.equal(
      widened("a.json after is a number", new Set(["a.json after is a whole number"])),
      false,
    );
    assert.equal(widened("a.json after = null", new Set(["a.json after is a number"])), false);

    const before = new Set([
      ...list,
      "a.json extra",
      "a.json tone",
      'a.json tone = "info"',
      "a.json wake (required)",
      "a.json wake is a text",
      "a.json wake matches ^P",
    ]);
    const asks = (line) => narrows(line, before);
    // One kind more, with what a value of that kind is held to, asks nothing of who wrote another.
    for (const line of [
      "a.json channels is a text",
      "a.json channels at most 40 characters",
      "a.json channels matches ^[a-z]+$",
      "a.json tone is a text",
      "a.json wake is an object",
      "a.json wake.at (required)",
      "a.json wake.at is a text",
      "a.json wake = false",
      "a.json wake = null",
      "a.json wake is a list",
      "a.json wake at least 1 entries",
      "a.json wake is a number",
      "a.json wake above 0",
    ]) {
      assert.equal(asks(line), false, line);
    }
    // What could be anything is one kind now; what was of that kind is held to more.
    for (const line of [
      "a.json extra is a text",
      'a.json extra = "a"',
      "a.json channels at most 10 entries",
      "a.json channels[] at most 40 characters",
      "a.json wake at most 40 characters",
    ]) {
      assert.equal(asks(line), true, line);
    }
  });

  it("holds what the console says to a plugin the other way: a kind or a word more is news to who reads it", () => {
    for (const at of [
      "bridge to frame init",
      "definePlugin endpoints.*.run(request)",
      "definePlugin on.*(event)",
    ]) {
      const before = new Set([
        at,
        `${at}.path`,
        `${at}.path is a text`,
        `${at}.n is a whole number`,
        `${at}.n`,
      ]);
      assert.equal(narrows(`${at}.path = null`, before), true);
      assert.equal(narrows(`${at}.path is a list`, before), true);
      assert.equal(
        widened(`${at}.n is a whole number`, new Set([`${at}.n`, `${at}.n is a number`])),
        false,
      );
      assert.equal(widened(`${at}.path`, new Set([`${at}.path (may be left out)`])), false);
      // A member it did not have says nothing to who does not know it.
      assert.equal(narrows(`${at}.more`, before), false);
      assert.equal(narrows(`${at}.more is a text`, before), false);
    }
    const asked = new Set([
      "bridge to page title",
      "bridge to page title.text (required)",
      "bridge to page title.text is a text",
    ]);
    assert.equal(narrows("bridge to page title.text = null", asked), false);
  });

  it("refuses a new line that asks for more than was asked", () => {
    const kept = new Set([
      "PORT",
      "LOG_LEVEL",
      'LOG_LEVEL = "info"',
      "a.json jobs",
      "a.json jobs[].name (required)",
      "a.json product.args at most 40 entries",
      "a.json product.args",
      "GET /api/v1/things",
      "GET /api/v1/things ?limit",
    ]);
    const asks = (line) => narrows(line, kept);
    assert.equal(asks("DATABASE_REGION (required)"), true);
    assert.equal(asks("a.json jobs[].host (required)"), true);
    assert.equal(asks("GET /api/v1/things ?since (required)"), true);
    assert.equal(asks("GET /api/v1/things ?limit at most 5"), true);
    assert.equal(asks("GET /api/v1/things ?limit matches ^x$"), true);
    assert.equal(asks("PORT at most 9000"), true);
    assert.equal(asks('PORT = "80"'), true);
    assert.equal(asks("a.json product.args[] at most 10 characters"), true);
    assert.equal(asks("a.json jobs[].name matches ^x$"), true);
    // What is new with its own parent, may be left out, or was bounded so before, asks nothing of who wrote before.
    assert.equal(asks("a.json cloud.place (required)"), false);
    assert.equal(asks("GET /api/v1/others ?since (required)"), false);
    assert.equal(asks("a.json cloud"), false);
    assert.equal(asks("a.json cloud.place at most 10 characters"), false);
    assert.equal(asks('LOG_LEVEL = "debug"'), false);
    assert.equal(asks("a.json product.args at most 50 entries"), false);
  });

  it("asks what stands where a name is left out that stood for nothing", () => {
    const kept = new Set([
      "PORT",
      "HOST",
      'HOST left out = "a"',
      "REGION (required)",
      "a.json wake",
      "a.json jobs",
      "a.json jobs[]",
    ]);
    const asks = (line) => narrows(line, kept);
    // Whoever left it out had nothing of it, and has this now.
    assert.equal(asks("PORT left out = 80"), true);
    assert.equal(asks('a.json wake left out = "it matches ^x$"'), true);
    // One that stood for something is gone from the record itself; nobody left out what had to be there, nor what is new.
    assert.equal(asks('HOST left out = "b"'), false);
    assert.equal(asks('REGION left out = "b"'), false);
    assert.equal(asks('LOG left out = "b"'), false);
    assert.equal(asks('a.json jobs[].host left out = "b"'), false);
  });

  it("refuses a name that stood for nothing where it was left out and is said to no more, once", () => {
    const name = "PROJECT_FILE_BYTES_AT_MOST";
    const nothing = `${name} left out = nothing`;
    const released = { from: "0.9.0", version: "0.9.0", records: { [image]: [name, nothing] } };
    const now = (...lines) =>
      surfaceProblems({
        baseline: released,
        records: new Map([[image, [name, ...lines]]]),
        version: "0.9.0",
      });
    assert.deepEqual(now(nothing), []);
    // What stands there now is written down, and so is a word that is not the lack of one; or it is said to be a number that is tuned, and nothing is.
    for (const lines of [[`${name} left out = 100000000`], [`${name} left out = "nothing"`], []]) {
      const problems = now(...lines);
      assert.equal(problems.length, 1, lines[0]);
      assert.match(
        problems[0],
        /image\.txt no longer holds a line that 0\.9\.0 was released with:\n {4}"PROJECT_FILE_BYTES_AT_MOST left out = nothing"\n/,
      );
    }
  });

  it("passes such a line where it is marked, or noted to write down what stood there before, and no other line so noted", () => {
    const line = "RUN_ENDED_AFTER_HOURS left out = 24";
    const more = new Map([...kept, [image, [...baseline.records[image], line]]]);
    assert.match(
      at(more)[0],
      /asks for more than 0\.9\.0 did.*\n {4}"RUN_ENDED_AFTER_HOURS left out = 24"\n/,
    );
    assert.deepEqual(at(more, "0.9.0", { taken: { "why.md": [line] } }), []);
    const noted = { [line]: "It was 24 before, which nothing said." };
    assert.deepEqual(at(more, "0.9.0", { noted }), []);
    assert.match(at(kept, "0.9.0", { noted })[0], /take the entry out/);
    const must = "REGION (required)";
    const asked = new Map([...kept, [image, [...baseline.records[image], must]]]);
    assert.match(
      at(asked, "0.9.0", { noted: { [must]: "Everybody sets it." } })[0],
      /asks for more/,
    );
  });

  it("refuses a variable that must be set now, and a line noted to take all it took passes, once", () => {
    const more = new Map([...kept, [image, [...baseline.records[image], "REGION (required)"]]]);
    const asked = at(more);
    assert.equal(asked.length, 1);
    assert.match(asked[0], /asks for more than 0\.9\.0 did.*\n {4}"REGION \(required\)"\n/);
    assert.deepEqual(at(more, "0.9.0", { taken: { "why.md": ["REGION (required)"] } }), []);

    const other = new Map([...kept, [plugin, ["capability outbound:fetch"]]]);
    const noted = { "capability outbound:webrtc": "outbound:fetch takes what it took." };
    const pass = { baseline, version: "0.9.0" };
    assert.deepEqual(surfaceProblems({ ...pass, records: other, noted }), []);
    const idle = surfaceProblems({ ...pass, records: kept, noted });
    assert.equal(idle.length, 1);
    assert.match(idle[0], /surface-widened\.json names .* is gone from its record/);
  });

  it("refuses a record that is gone whole", () => {
    const without = new Map([...kept].filter(([path]) => path !== plugin));
    const problems = at(without);
    assert.equal(problems.length, 1);
    assert.match(problems[0], /plugin\.txt no longer holds 2 lines/);
  });

  it("holds nothing before 0.9.0 is versioned, and refuses a baseline written before it", () => {
    const none = { from: "0.9.0" };
    assert.deepEqual(surfaceProblems({ baseline: none, records: changed, version: "0.8.3" }), []);
    assert.deepEqual(
      surfaceProblems({ baseline: undefined, records: changed, version: "0.8.3" }),
      [],
    );
    assert.equal(at(kept, "0.8.3").length, 1);
    const early = {
      baseline: none,
      records: changed,
      version: "0.8.3",
      taken: { "a.md": ["PORT"] },
    };
    assert.match(surfaceProblems(early)[0], /leave it empty until 0\.9\.0 is out/);
  });

  it("refuses a baseline that is not of the package's version", () => {
    const later = at(kept, "0.9.1");
    assert.equal(later.length, 1);
    assert.match(later[0], /holds the records of 0\.9\.0, and .* is 0\.9\.1/);
    const none = surfaceProblems({
      baseline: { from: "0.9.0" },
      records: kept,
      version: "0.9.0",
    });
    assert.match(none[0], /holds the records of no release/);
  });
});

describe("the snapshot of the REST schemas", () => {
  const taken = digestOf('{"floors":{"client":"0.9.0"},"schemas":{"restTaskSchema":{}}}');
  const baseline = { from: "0.9.0", version: "0.9.4", rest: taken, records: {} };
  const held = (digest, version = "0.9.4") => snapshotProblems({ baseline, digest, version });

  it("is the one the last release took, however its lines are set", () => {
    const same =
      '{\r\n  "floors": { "client": "0.9.0" },\r\n  "schemas": { "restTaskSchema": {} }\r\n}';
    assert.deepEqual(held(digestOf(same)), []);
  });

  it("is refused where it was taken again, since a change names what goes of it instead", () => {
    const again = digestOf('{"floors":{"client":"0.9.0"},"schemas":{}}');
    assert.match(held(again)[0], /is not the one 0\.9\.4 was released with/);
    assert.match(held(again)[0], /is named in scripts\/taken-away\.json/);
  });

  it("is of no release before the first that is written down", () => {
    const again = digestOf('{"schemas":{}}');
    const none = { baseline: undefined, digest: again, version: "0.8.3" };
    assert.deepEqual(snapshotProblems(none), []);
  });
});
