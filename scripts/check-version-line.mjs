// The version of @skillcdn/console is SkillCDN's line with a patch of its own (ADR-0034): its
// major and minor are those of the one version of the main repository's packages, as the
// manifests declare it and the lockfile resolves it, and the lines are adopted in order, one
// `minor` changeset each, so a package one line behind is allowed while that changeset is
// pending. With it, what a release keeps (docs/specs/stability.md, ADR-0339, ADR-0341):
//
// - a changeset that says `Breaking:` waits for a line's first release, names the release that
//   announced it, and that release's changelog holds a `Deprecated:` entry;
// - a `minor` changeset stands only where the next line of SkillCDN is adopted, and no line is
//   skipped: the package's version, the first version of the line before and both floors are
//   releases the changelog names;
// - the floors of the compat module stay within what the rule of two lines takes, and where the
//   last release had them, unless a pending changeset says why one is raised;
// - a line that the surface records held at the last release (scripts/surface-baseline.json)
//   is still in them, unless scripts/taken-away.json names it under a pending changeset whose
//   mark lets it go, and the snapshot of the REST schemas is the one that release took.
//
// Part of `pnpm check`. Reads the manifests, the lockfile, the pending changesets, the changelog,
// the records and their baseline; no network, no history. With --record, which the step that
// versions a release runs (`pnpm version-packages`) and nobody by hand, it writes the records
// and the floors as they stand into the baseline, once a version, and empties the lists. Before
// 0.9.0 is versioned there is no release to compare with, and nothing of the records is refused.
// The rules are exported for their test, scripts/check-version-line.test.mjs; that the check asks
// them is tested by scripts/release-checks.test.mjs, which runs it.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import process from "node:process";
// The runner's own reader of a changelog's form, as it is written: where a block of code ends,
// and what a release writes ahead of an entry. One rule for the marks an account is handed and
// for the marks this check reads.
// biome-ignore lint/correctness/useImportExtensions: the module is read as it is written, before any build
import { fenceEnd, firstLineOf } from "../packages/console/src/runner/changelog-form.ts";

const PACKAGE = "packages/console/package.json";
/** Every manifest that may declare a package of the main repository. */
const MANIFESTS = ["package.json", "apps/console/package.json", "packages/console/package.json"];
const FIELDS = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];
const LOCKFILE = "pnpm-lock.yaml";
const CHANGESETS = ".changeset";
const CHANGELOG = "packages/console/CHANGELOG.md";
const SCOPE = "@skillcdn/";
/** The package itself, which the app takes from the workspace; it is not one of them. */
const SELF = "@skillcdn/console";
/** The version before the first release, of which no line is asked. */
const UNRELEASED = "0.0.0";
/** What moves the packages together, within their ranges. */
const MOVE = 'pnpm -r update "@skillcdn/*"';
const COMPAT = "packages/console/src/compat.ts";
const PROMISE = "docs/specs/stability.md";
/** Where it says how a changeset raises a floor. */
const SHARING = "docs/agreement/sharing-main.md";
const GUIDE = ".changeset/README.md";
/** Where the records of the names a release keeps are, a workspace each (ADR-0340). */
const SURFACES = ["packages/console/surface", "apps/console/surface"];
/**
 * The lines that say something else since the last release and take all they took, where this
 * check cannot see it for itself: a line of the baseline and one sentence of why. Read beside
 * the baseline, and emptied by the step that writes it.
 */
const WIDENED = "scripts/surface-widened.json";
/**
 * What a pending changeset takes away, by the changeset's file name: each line of the baseline
 * that goes with it, each new line that asks for more than was asked, and each change to the
 * REST contract that scripts/check-rest-compat.mjs refuses, as either check prints it. Emptied
 * by the step that writes the baseline.
 */
export const TAKEN = "scripts/taken-away.json";
/** The records as the last release left them, written by the step that versions a release. */
const BASELINE = "scripts/surface-baseline.json";
const RECORD = "node scripts/check-version-line.mjs --record";
/** The REST schemas as the last release left them, compared with the code by scripts/check-rest-compat.mjs. */
const SNAPSHOT = "scripts/rest-schemas.snapshot.json";
/** The first version of the rule of two lines, as the compat module has it (`LINES_TOGETHER_FROM`). */
export const TOGETHER_FROM = "0.9.0";

/**
 * What a changeset's words begin a paragraph or a list item with (.changeset/README.md):
 * `Breaking:` takes away or changes something a release keeps, `Deprecated:` announces it a
 * line ahead, and `Security:` and `Forced:` say why a change of that kind could not wait.
 */
export const MARKS = ["Breaking:", "Deprecated:", "Security:", "Forced:"];
/** The marks a floor raised to the version being made is said with: what could not wait. */
const URGENT = ["Security:", "Forced:"];
/** The marks under which something a release keeps may go. */
const TAKES_AWAY = ["Breaking:", ...URGENT];

const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const listIn = (path) => (existsSync(path) ? read(path) : {});
const linesOf = (text) => text.replaceAll("\r\n", "\n").split("\n");

/** `major.minor` of a version, or of the lowest version a range admits (`^0.3.0`, `~0.3.0`, `>=0.3.0 <0.5`). */
function lineOf(spec) {
  const match = /(\d+)\.(\d+)\.\d+/.exec(spec);
  return match === null ? undefined : `${match[1]}.${match[2]}`;
}

function partsOf(line) {
  const [major, minor] = line.split(".").map(Number);
  return { major, minor };
}

export const compareVersions = (a, b) => {
  const [x, y] = [a, b].map((text) => text.split(".").map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
};

/** The version the pending changesets make of `current`: the next patch, minor or major, or `current` with none pending. */
export function nextVersion(current, bump) {
  const [major, minor, patch] = current.split(".").map(Number);
  if (bump === "major") return `${major + 1}.0.0`;
  if (bump === "minor") return `${major}.${minor + 1}.0`;
  if (bump === "patch") return `${major}.${minor}.${patch + 1}`;
  return current;
}

/** Whether a version is the first of a major: the one release that takes nothing of the major before. */
const beginsMajor = (version) => /^[1-9]\d*\.0\.0$/.test(version);

const ITEM = /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+/;
const AHEAD = /^[ \t]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)?(?:\*\*)?([A-Z][a-z]+:)/;
const HEADING = /^[ \t]{0,3}#{1,6}(?:[ \t]|$)/;
/**
 * A line whose first word is a mark's in any casing, or the noun of an announcement, whatever
 * stands before it that is no word: a quotation, a heading, a number or a box of a list,
 * emphasis, a link, a tag, a picture character or its name between colons. Where such a line is
 * not the mark itself it was meant as one, or reads as one, and is refused instead of being
 * passed over. A tag and a name between colons are read whole or not at all, so that no line is
 * read in more ways than one.
 */
const LOOKS_MARKED =
  /^(?:\d{1,9}[.)]|\[[xX]\]|<[^<>]*>|:[\w+-]+:|(?!<[^<>]*>|:[\w+-]+:)[^\p{L}\p{N}])*(breaking|deprecat(?:ed|ion)|security|forced)(?!\p{L})/iu;
/** The mark a word of such a line was meant as. */
const markOf = (word) => MARKS.find((mark) => mark.toLowerCase().startsWith(word.slice(0, 6)));
/** The line of a changeset's front matter that says the bump of the package, as YAML lets it be written. */
const BUMP = /^(["'])@skillcdn\/console\1\s*:\s*(["']?)(major|minor|patch)\2\s*(?:#.*)?$/;
const ANNOUNCED = /\bAnnounced in (\d+\.\d+\.\d+)(?!\d)/;
/** How an entry says that it raises a floor, and to what: `The oldest command is 0.9.5.`, in words for whoever installs the release. */
const RAISES = /\boldest\s+(command|console)\s+is\s+`?(\d+\.\d+\.\d+)(?!\d)/gi;
/** The two floors by the word such a sentence has for each: the oldest command a console answers, and the oldest console a command works with. */
const FLOORS = { command: "CLIENT_POLICY.atLeast", console: "CONSOLE_AT_LEAST" };

/**
 * A changeset as its file says it: the bump it asks of the package, the marks its words begin
 * a paragraph or a list item with, for each `Breaking:` the release its paragraph names as the
 * one that announced it (`Announced in 0.9.4.`), the floors the paragraph of a mark that takes
 * something away says it raises (`RAISES`), and every line that begins with the word of a mark
 * and is not the mark. `front` says whether it has the front matter that says the bump, found
 * as the tool that versions a release finds it: after nothing but blank space, between two lines
 * of dashes. `unread` is a line that names the package with a bump this check cannot read. A paragraph begins the words, or follows an empty line, a heading or a block of code; what
 * stands in a block of code is an example, and marks nothing.
 */
export function changesetOf(name, text) {
  const lines = linesOf(text);
  const dashes = (line) => line.trim() === "---";
  const first = lines.findIndex((line) => line.trim() !== "");
  const end =
    first >= 0 && dashes(lines[first])
      ? lines.findIndex((line, at) => at > first && dashes(line))
      : -1;
  const front = end < 0 ? [] : lines.slice(first + 1, end);
  const bump = front.map((line) => BUMP.exec(line)?.[3]).find((found) => found !== undefined);
  const unread =
    bump === undefined ? front.find((line) => line.includes("@skillcdn/console")) : undefined;
  const body = lines.slice(end + 1);
  const marks = new Set();
  const announced = [];
  const raises = [];
  const miswritten = [];
  let begins = true;
  for (let at = 0; at < body.length; ) {
    const closed = fenceEnd(body, at);
    if (closed !== undefined) {
      at = closed;
      begins = true;
      continue;
    }
    const line = body[at];
    const mark = AHEAD.exec(line)?.[1];
    if ((begins || ITEM.test(line)) && mark !== undefined && MARKS.includes(mark)) {
      marks.add(mark);
      const words = paragraphAt(body, at);
      const named = mark === "Breaking:" ? (ANNOUNCED.exec(words)?.[1] ?? null) : undefined;
      if (named !== undefined) announced.push(named);
      for (const [, which, value] of TAKES_AWAY.includes(mark) ? words.matchAll(RAISES) : []) {
        raises.push({ mark, floor: FLOORS[which.toLowerCase()], value, announced: named });
      }
    } else if (LOOKS_MARKED.test(line)) {
      miswritten.push(line.trim());
    }
    begins = line.trim() === "" || HEADING.test(line);
    at += 1;
  }
  const said = { marks: [...marks], announced, raises, miswritten };
  return { name, front: end >= 0, bump, unread, ...said };
}

/** The words of the paragraph or the list item that begins at a line: to the next empty line, heading, block of code or item. */
function paragraphAt(lines, at) {
  let end = at + 1;
  while (
    end < lines.length &&
    lines[end].trim() !== "" &&
    !HEADING.test(lines[end]) &&
    !ITEM.test(lines[end]) &&
    fenceEnd(lines, end) === undefined
  ) {
    end += 1;
  }
  return lines.slice(at, end).join(" ");
}

/**
 * The releases a changelog names, newest first as it is written, and of each whether an entry
 * of it begins a paragraph or a list item with `Deprecated:`: the announcement a `Breaking:`
 * entry of the next line names.
 */
export function changelogOf(text) {
  const lines = linesOf(text);
  const releases = new Map();
  let release;
  let begins = true;
  for (let at = 0; at < lines.length; ) {
    const closed = fenceEnd(lines, at);
    if (closed !== undefined) {
      at = closed;
      begins = true;
      continue;
    }
    const line = lines[at];
    const version = /^## (\d+\.\d+\.\d+)[ \t]*$/.exec(line)?.[1];
    if (version !== undefined) {
      release = { deprecated: false };
      releases.set(version, release);
    } else if (release !== undefined) {
      const entry = line.startsWith("- ");
      const mark = AHEAD.exec(entry ? firstLineOf(line) : line)?.[1];
      if ((entry || begins || ITEM.test(line)) && mark === "Deprecated:") {
        release.deprecated = true;
      }
    }
    begins = line.trim() === "" || HEADING.test(line);
    at += 1;
  }
  return releases;
}

/** The highest bump the changesets ask of the package, or nothing. */
export function highestBump(changesets) {
  const rank = { patch: 1, minor: 2, major: 3 };
  let highest;
  for (const { bump } of changesets) {
    if (bump !== undefined && (highest === undefined || rank[bump] > rank[highest])) {
      highest = bump;
    }
  }
  return highest;
}

/**
 * What the pending changesets say that a release may not do (docs/specs/stability.md,
 * "Changing something covered"): something covered is taken away at a line's first release,
 * and a patch takes nothing away. A change that could not wait is no `Breaking:` entry: it says
 * why, with `Security:` or `Forced:`. A line that begins with the word of a mark and is not the
 * mark is refused in any release, since it is read as none: an announcement nobody finds is one
 * that was not made, and what it was to announce stays a line longer.
 */
export function markProblems(changesets) {
  const unread = changesets
    .filter((one) => one.unread !== undefined)
    .map(
      ({ name, unread: line }) =>
        `${CHANGESETS}/${name} names the package with a bump this check cannot read: \`${line.slice(0, 80)}\`. Write it \`"${SELF}": patch\``,
    );
  const bare = changesets
    .filter((one) => !one.front)
    .map(
      ({ name }) =>
        `${CHANGESETS}/${name} has no front matter, two lines of dashes with the bump between them (${GUIDE}): the tool that versions a release cannot read it and ends there`,
    );
  const miswritten = changesets.flatMap(({ name, miswritten: lines }) =>
    lines.map((line) => {
      const word = (LOOKS_MARKED.exec(line)?.[1] ?? "").toLowerCase();
      const mark = markOf(word);
      return `${CHANGESETS}/${name} has a line that begins with "${word}" and is not the mark: \`${line.slice(0, 80)}\`. The mark is written \`${mark}\`, plain or in bold (\`**${mark}**\`), as the first word of a paragraph or of a list item (${GUIDE}); written another way it is read as no mark. Write it so, or begin the line with another word where it marks nothing`;
    }),
  );
  const problems = [...bare, ...unread, ...miswritten];
  const bump = highestBump(changesets);
  if (bump === "minor" || bump === "major") {
    return problems;
  }
  return [
    ...problems,
    ...changesets
      .filter(({ marks }) => marks.includes("Breaking:"))
      .map(
        ({ name }) =>
          `${CHANGESETS}/${name} says \`Breaking:\`, and the release being made is a patch, which takes away nothing a release keeps (${PROMISE}). A \`Breaking:\` entry stands in a line's first release alone, the one that adopts the next line of SkillCDN, and adding a \`minor\` changeset does not begin one. Announce it with \`Deprecated:\` and keep both ways until the next line; or, where it cannot wait, begin the entry with \`Security:\` for the mend of a fault or \`Forced:\` for what something outside ended; or leave the mark out where what changes is not covered`,
      ),
  ];
}

/**
 * A `minor` or `major` changeset where no line begins: the manifests still name the package's
 * own line. A line of versions is SkillCDN's (ADR-0034), so it begins in the change that moves
 * the `@skillcdn/*` packages to the next one and nowhere else; a `minor` beside anything else
 * would make a version the check then refuses on the release's own pull request.
 */
export function beginProblems({ changesets, own, line }) {
  if (own === undefined || line === undefined || own !== line) {
    return [];
  }
  return changesets
    .filter(({ bump }) => bump === "minor" || bump === "major")
    .map(
      ({ name, bump }) =>
        `${CHANGESETS}/${name} asks a \`${bump}\` of the package, and the manifests name the line ${line}, which is the package's own. A \`${bump}\` begins a line of versions, and a line begins only in the change that adopts SkillCDN's next one, by moving the \`@skillcdn/*\` packages to it (ADR-0034). Within a line every changeset is a \`patch\`; what takes something away is announced with \`Deprecated:\` and waits for the next line's first release (${PROMISE})`,
    );
}

/**
 * Whether each `Breaking:` entry of a line's first release was announced (docs/specs/stability.md,
 * "Changing something covered"): its paragraph names a release, `Announced in 0.9.4.`, which is
 * one of the line before, and the changelog holds an entry under that release that begins with
 * `Deprecated:`. The first version of the rule takes away what no release promised, and names
 * none. That the two entries speak of the same thing is not read here: a person reads that.
 */
export function announcementProblems({ changesets, version, next, releases }) {
  const bump = highestBump(changesets);
  if ((bump !== "minor" && bump !== "major") || compareVersions(next, TOGETHER_FROM) <= 0) {
    return [];
  }
  const before = lineOf(version);
  const problems = [];
  for (const { name, announced } of changesets) {
    for (const named of announced) {
      const file = `${CHANGESETS}/${name}`;
      if (named === null) {
        problems.push(
          `${file} says \`Breaking:\` and names no release that announced it. The entry's own paragraph says \`Announced in <version>.\`, a release of the line before (${before}) whose changelog holds the \`Deprecated:\` entry of it (${PROMISE}); what could not be announced a line ahead begins with \`Security:\` or \`Forced:\` instead and says why`,
        );
      } else if (lineOf(named) !== before || !releases.has(named)) {
        problems.push(
          `${file} says \`Breaking:\`, announced in ${named}, and ${named} is no release of the line before (${before}) that ${CHANGELOG} names: what a line's first release takes away was announced in the line before it (${PROMISE})`,
        );
      } else if (!releases.get(named).deprecated) {
        problems.push(
          `${file} says \`Breaking:\`, announced in ${named}, and ${CHANGELOG} holds no entry under ${named} that begins with \`Deprecated:\`: name the release that announced it, or announce it now and take it away a line later (${PROMISE})`,
        );
      }
    }
  }
  return problems;
}

/**
 * The lowest version a floor may name in a package about to be `next`: the first version of the
 * line before, since a line next to another goes with it (ADR-0038), and never below the first
 * version of that rule; before the rule, the first version of the line.
 */
export function lowestFloor(next) {
  const [major, minor] = next.split(".").map(Number);
  if (compareVersions(next, TOGETHER_FROM) < 0) {
    return `${major}.${minor}.0`;
  }
  const before = `${major}.${Math.max(0, minor - 1)}.0`;
  return compareVersions(before, TOGETHER_FROM) < 0 ? TOGETHER_FROM : before;
}

/** The two floors as the compat module names them, each with its version or with none where it names none. */
export function floorsOf(compat) {
  return [
    ["CLIENT_POLICY.atLeast", /CLIENT_POLICY: ClientPolicy = \{\s*atLeast: "(\d+\.\d+\.\d+)"/],
    ["CONSOLE_AT_LEAST", /CONSOLE_AT_LEAST = "(\d+\.\d+\.\d+)"/],
  ].map(([name, pattern]) => ({ name, value: pattern.exec(compat)?.[1] }));
}

/**
 * What is wrong with the floors of the compat module (ADR-0038): the oldest command the console
 * answers and the oldest console the command works with. Each is a version the rule of two
 * lines takes, no later than the version the pending changesets make. One raised to that very
 * version answers no command, or works with no console, of a release before it: that is said
 * as what could not wait, with `Security:` or `Forced:`. `Breaking:` says it of two kinds of
 * version only, which take nothing older by the rule itself: the first of the rule, and the
 * first of a major. One raised since the last release to a version between, as `was` has the
 * floors of that release, leaves commands or consoles in use refused: a patch raises none but
 * for what could not wait, and a line's first release raises one no further than the newest
 * release that announced something the line takes away. The lowest version the rule takes needs no
 * mark: from the line after the next one on, the rule itself leaves a line behind, whether or not
 * anything was taken away. And the other way round: a pending entry that says of a floor what it
 * does not stand at would tell whoever installs the release that something is refused which is
 * not, so it is refused, whether or not a floor is raised.
 */
export function floorProblems({ floors, version, next, changesets, was = {} }) {
  const problems = [];
  const lowest = lowestFloor(next);
  for (const floor of floors) {
    if (floor.value === undefined) {
      problems.push(`${COMPAT} does not name ${floor.name} as a version`);
      continue;
    }
    if (compareVersions(floor.value, lowest) < 0) {
      problems.push(
        `${COMPAT}: ${floor.name} is ${floor.value}, below ${lowest}, the oldest version a package of ${next} goes with`,
      );
    }
    if (compareVersions(floor.value, next) > 0) {
      problems.push(
        `${COMPAT}: ${floor.name} is ${floor.value}, later than ${next}, the version the pending changesets make`,
      );
    }
    // To the version being made, or beyond where the last release had it.
    const made = floor.value === next && next !== version;
    const before = was[floor.name];
    const raised = before !== undefined && compareVersions(floor.value, before) > 0;
    if (!made && (!raised || floor.value === lowest)) {
      continue;
    }
    const whole = !made || next === TOGETHER_FROM || beginsMajor(next);
    const marks = whole ? ["Breaking:", ...URGENT] : URGENT;
    const entries = changesets
      .flatMap((set) => set.raises)
      .filter(
        (one) => marks.includes(one.mark) && one.floor === floor.name && one.value === floor.value,
      );
    if (entries.length === 0) {
      const why = made
        ? `the version being made, which leaves nothing of a release before it going with it. A line's first release raises a floor to a release of the line before, the one that announced what the line takes away`
        : `and ${version} was released with ${before}: what went with that release is refused by the next. A floor stays through the patches of a line. At a line's first release it moves with the rule of two lines, no further than ${lowest} with no mark, and further under \`Breaking:\`; or, where it cannot wait, under \`Security:\` or \`Forced:\``;
      problems.push(
        `${COMPAT}: ${floor.name} is raised to ${floor.value}, ${why} (${PROMISE}). No pending changeset says that it is raised, whatever else is pending: ${raisedBy(marks, floor)}`,
      );
      continue;
    }
    const late = ({ announced }) =>
      typeof announced === "string" && compareVersions(floor.value, announced) > 0;
    if (!made && entries.every(late)) {
      problems.push(
        `${COMPAT}: ${floor.name} is raised to ${floor.value}, and the newest release the \`Breaking:\` entry that says so names as its announcement is ${entries
          .map((one) => one.announced)
          .sort(compareVersions)
          .at(-1)}: a line's first release asks for nothing newer than that (${PROMISE})`,
      );
    }
  }
  const stray = changesets.flatMap((set) =>
    set.raises.flatMap(({ floor, value }) => {
      const stands = floors.find((one) => one.name === floor)?.value;
      return stands === undefined || stands === value
        ? []
        : [
            `${CHANGESETS}/${set.name} says "${saidOf(floor, value)}", and ${floor} is ${stands} (${COMPAT}): the changelog would tell whoever installs ${next} what is not so. Take the sentence out of the entry, or have the floor stand where it says (${SHARING})`,
          ];
    }),
  );
  return [...problems, ...new Set(stray)];
}

/** The sentence that says where a floor stands (`RAISES`). */
function saidOf(name, value) {
  return `The oldest ${Object.keys(FLOORS).find((word) => FLOORS[word] === name)} is ${value}.`;
}

/** What the entry that raises a floor has to look like. */
function raisedBy(marks, { name, value }) {
  const quoted = marks.map((mark) => `\`${mark}\``);
  return `an entry that begins ${quoted.slice(0, -1).join(", ")} or ${quoted.at(-1)} and says in the same paragraph "${saidOf(name, value)}" (${SHARING})`;
}

/**
 * Whether a line was skipped (docs/agreement/sharing-main.md): from the first version of the
 * rule of two lines, the package's version is a release the changelog names, and so are the
 * first version of the line before the one being made and both floors, unless one is the
 * version being made. A console takes the commands of the line before, so a line nobody
 * released, reached by a version set by hand, would leave every command in use refused.
 */
export function skippedProblems({ version, next, floors, releases }) {
  if (compareVersions(next, TOGETHER_FROM) < 0) {
    return [];
  }
  const rule = `From ${TOGETHER_FROM} a line is never skipped: a console takes the commands of the line before, and a line nobody released leaves it none, so a release of the line between is published first, however short its life (docs/agreement/sharing-main.md)`;
  if (!releases.has(version)) {
    return [
      `${PACKAGE} is ${version}, which ${CHANGELOG} does not name as a release: the version is written by the step that versions a release, never by hand. ${rule}`,
    ];
  }
  const problems = [];
  const lowest = lowestFloor(next);
  if (lowest !== next && !releases.has(lowest)) {
    problems.push(
      `the line before ${next} begins with ${lowest}, which ${CHANGELOG} does not name as a release. ${rule}`,
    );
  }
  for (const floor of floors) {
    if (floor.value !== undefined && floor.value !== next && !releases.has(floor.value)) {
      problems.push(
        `${COMPAT}: ${floor.name} is ${floor.value}, which ${CHANGELOG} does not name as a release: a floor stands at a version that was published, or at the one being made`,
      );
    }
  }
  return problems;
}

/** What a record names: its lines but the empty ones and those of its heading, which begin with `#`. */
export const namesOf = (text) =>
  linesOf(text).filter((line) => line.trim() !== "" && !line.startsWith("#"));

/** What a line says of a name beside that it is there: that it must be, the kind of its value, a word it takes, a bound, a pattern, what stands where it is left out. */
const REQUIRED = / \(required\)$/;
const BOUND = /^(.+) (at least|at most|above) (-?\d+(?:\.\d+)?)( [a-z]+)?$/;
const MATCHES = /^(.+?) matches (.+)$/;
const WORD = /^(\S+(?: \S+)*?) = /;
const KIND =
  /^(.+) is (a text|a number|a whole number|true or false|a list|an object|a map|bytes)$/;
/** What stands where a name is left out. */
const LEFT_OUT = /^(\S+(?: \S+)*?) left out = /;
/** A line about what the console says to a plugin, whose author reads it by what it was: there one kind or one word more is a change, as one less is for whoever writes to the console. */
const SAID_TO_A_PLUGIN = /^(?:bridge to frame |definePlugin \S+\((?:request|event)\)\.)/;
/** The kinds of value a bound speaks of, by what it counts. */
const COUNTED = {
  " characters": ["a text"],
  " entries": ["a list"],
  "": ["a number", "a whole number"],
};

/** The kinds of value a record says a name takes; none where it says none, of what may be anything or is one of a few words. */
const kindsOf = (name, lines) =>
  [...lines].map((line) => KIND.exec(line)).flatMap((one) => (one?.[1] === name ? [one[2]] : []));

/** Whether a name took values before and none of these kinds: what is asked of such a value now is asked of nobody who wrote one before. */
function takesAnew(name, kinds, kept) {
  const before = kindsOf(name, kept);
  return before.length > 0 && !kinds.some((kind) => before.includes(kind));
}

/** Whether a record has a line for a name: the name, or the key whose items, names or values it speaks of. */
function stands(name, lines) {
  let key = name;
  while (!lines.has(key) && !lines.has(`${key} (required)`)) {
    const shorter = key.replace(/(?:\[\]|\.\*|\.<name>)$/, "");
    if (shorter === key) {
      return false;
    }
    key = shorter;
  }
  return true;
}

/** The numbers a pattern counts by, and the pattern without them. */
function countsOf(pattern) {
  const counts = [];
  const rest = pattern.replace(/\{(\d+),(\d*)\}/g, (_, least, most) => {
    counts.push([Number(least), most === "" ? Number.POSITIVE_INFINITY : Number(most)]);
    return "{}";
  });
  return { counts, rest };
}

/** Whether a pattern takes all that one before took, as far as is seen: it differs in counts alone, none of them narrower. */
function patternTakes(now, before) {
  const [a, b] = [countsOf(now), countsOf(before)];
  return (
    a.rest === b.rest &&
    a.counts.every(([least, most], at) => least <= b.counts[at][0] && most >= b.counts[at][1])
  );
}

/**
 * Whether a line gone from a record took nothing away with it: a key that had to be there and
 * may be left out now, a whole number that may be any now, a bound or a pattern that takes all
 * it took, or one no longer set.
 */
export function widened(line, now) {
  if (REQUIRED.test(line)) {
    return now.has(line.replace(REQUIRED, ""));
  }
  if (KIND.test(line)) {
    return (
      !SAID_TO_A_PLUGIN.test(line) && now.has(line.replace(/ is a whole number$/, " is a number"))
    );
  }
  const bound = BOUND.exec(line);
  if (bound !== null) {
    const [, name, kind, value, unit = ""] = bound;
    const same = [...now]
      .map((one) => BOUND.exec(one))
      .filter(
        (one) => one !== null && one[1] === name && one[2] === kind && (one[4] ?? "") === unit,
      );
    return same.length === 0
      ? stands(name, now)
      : same.every((one) =>
          kind === "at most" ? Number(one[3]) >= Number(value) : Number(one[3]) <= Number(value),
        );
  }
  const matches = MATCHES.exec(line);
  if (matches !== null) {
    const same = [...now].map((one) => MATCHES.exec(one)).filter((one) => one?.[1] === matches[1]);
    return same.length === 0
      ? stands(matches[1], now)
      : same.every((one) => patternTakes(one[2], matches[2]));
  }
  return false;
}

/**
 * Whether a line that is new in a record takes something away by being there: a key or a
 * variable that must be there now where whoever wrote before could not know it, or a kind, a
 * bound, a pattern or a closed list on a name that had none; or gives whoever left a name out
 * what they had nothing of. What a value of one more kind is held to asks nothing of whoever
 * wrote one of another.
 */
export function narrows(line, kept) {
  if (REQUIRED.test(line)) {
    const name = line.replace(REQUIRED, "");
    const path = name.split(" ").at(-1) ?? "";
    if (path.startsWith("?")) {
      // A parameter of a route's query: asked for anew where the route itself is not new.
      return !kept.has(name) && stands(name.slice(0, -path.length).trim(), kept);
    }
    // With the name itself kept, its line without the mark is gone, which is said of that line.
    if (kept.has(name) || !path.includes(".")) {
      return !kept.has(name);
    }
    const parent = `${name.slice(0, -path.length)}${path.slice(0, path.lastIndexOf("."))}`;
    return stands(parent, kept) && !takesAnew(parent, ["an object", "a map"], kept);
  }
  const left = LEFT_OUT.exec(line)?.[1];
  if (left !== undefined) {
    // One that stood for something else is gone from the record, which is said of that line.
    return kept.has(left) && ![...kept].some((one) => LEFT_OUT.exec(one)?.[1] === left);
  }
  const kind = KIND.exec(line);
  const bound = BOUND.exec(line);
  const name = (kind ?? bound ?? MATCHES.exec(line) ?? WORD.exec(line))?.[1];
  if (name === undefined || !stands(name, kept)) {
    return false;
  }
  if (kind !== null || (bound === null && !MATCHES.test(line))) {
    // One kind or one word more, unless there was none: what might be anything is that now.
    if (SAID_TO_A_PLUGIN.test(line)) {
      return true;
    }
    return ![...kept].some((one) => (KIND.exec(one) ?? WORD.exec(one))?.[1] === name);
  }
  const counted = bound === null ? ["a text"] : COUNTED[bound[4] ?? ""];
  if (counted !== undefined && takesAnew(name, counted, kept)) {
    return false;
  }
  const form = bound === null ? `${name} matches ` : `${name} ${bound[2]} `;
  return ![...kept].some((one) => one.startsWith(form));
}

/** Whether a version is one whose release keeps what the page says: 0.9.0, and every one after it. */
export const keeps = (version) => compareVersions(version, TOGETHER_FROM) >= 0;

/** Whether a pending changeset says that something a release keeps goes, by a mark that lets it. */
export const takesAway = (changesets) =>
  changesets.some(({ marks }) => marks.some((mark) => TAKES_AWAY.includes(mark)));

/** What a file of JSON says, in one word, however its lines end and are set. */
export const digestOf = (text) =>
  createHash("sha256")
    .update(JSON.stringify(JSON.parse(text)))
    .digest("hex");

/**
 * Whether the snapshot of the REST schemas is the one the last release took: taken again beside
 * a change that breaks something, it would hold the break for what was released. What a change
 * takes away of the contract is named instead (`TAKEN`).
 */
export function snapshotProblems({ baseline, digest, version }) {
  return baseline?.version !== version || baseline.rest === undefined || baseline.rest === digest
    ? []
    : [
        `${SNAPSHOT} is not the one ${version} was released with: put it back as it was. The step that versions a release takes it, and nobody by hand; what a change takes away of the contract is named in ${TAKEN}`,
      ];
}

/** Whether a line named as taken away is one of the REST contract, which scripts/check-rest-compat.mjs asks about: a schema's, or `*.` and the end of one, for a field that stands in several. */
export const ofRest = (line) => /^(?:rest[A-Za-z]+Schema\b|\*\.)/.test(line);

/** The lines named as taken away, each with the changeset it goes with. */
export const namedIn = (taken) =>
  new Map(
    Object.entries(taken).flatMap(([name, lines]) =>
      (Array.isArray(lines) ? lines : []).map((line) => [line, name]),
    ),
  );

/**
 * What is wrong with the list of what goes, whatever it names: a changeset that is not pending,
 * one whose marks let nothing go, and one with no line under it.
 */
export function takenProblems({ taken, changesets }) {
  return Object.entries(taken).flatMap(([name, lines]) => {
    const changeset = changesets.find((one) => one.name === name);
    if (changeset === undefined) {
      return [`${TAKEN} names ${name}, which is no pending changeset in ${CHANGESETS}/`];
    }
    if (!takesAway([changeset])) {
      return [
        `${TAKEN} names what goes with ${name}, and ${CHANGESETS}/${name} begins none of its words with \`Breaking:\`, \`Security:\` or \`Forced:\`, which alone let something go (${PROMISE})`,
      ];
    }
    const named = Array.isArray(lines) && lines.length > 0;
    return named && lines.every((line) => typeof line === "string" && line.trim() !== "")
      ? []
      : [`${TAKEN} names no line under ${name}: a list of the lines that go with it, or no entry`];
  });
}

/** Lines as the lists beside the baseline are written, one under the other, to be copied into one. */
export const listed = (lines) => lines.map((line) => `\n    ${JSON.stringify(line)}`).join(",");

/** What goes with which changeset, one under the other, for the last words of a check that passes. */
export function goesWith(lines, named) {
  const names = [...new Set(lines.map((line) => named.get(line)))].sort();
  const what = lines.map((line) => `\n  - ${line}`).join("");
  return `with ${names.join(", ")}:${what}`;
}

/**
 * What the records lost since the last release (ADR-0342): the baseline holds every record as
 * that release left it. A line of it that a record no longer holds is something a release keeps
 * taken away, or named anew, unless it was a bound that is wider now; and a new line that asks
 * for more than was asked, a variable that must be set, a bound where there was none, takes
 * something away as well. Each passes where it is named, line by line, under the changeset it
 * goes with (`takenProblems` holds that one to its mark): a mark alone lets nothing go, since it
 * is pending for whatever else is changed meanwhile. Whether the changeset speaks of the line is
 * not read here, and a person reads that. `records` holds the names of each record as it stands,
 * by its path; `noted` the lines said to take all they took, or to write down for the first time
 * what stood where a name was left out; `taken` those that go. Before the first version of the
 * promise there is no release to hold anything to.
 */
export function surfaceProblems({ baseline, records, version, noted = {}, taken = {} }) {
  const from = baseline?.from ?? TOGETHER_FROM;
  if (compareVersions(version, from) < 0) {
    return [
      ...(baseline?.version === undefined
        ? []
        : [
            `${BASELINE} holds the records of ${baseline.version}, and ${PACKAGE} is ${version}, before ${from}: the step that versions a release writes them, and nothing before`,
          ]),
      ...(Object.keys(taken).length === 0
        ? []
        : [
            `${TAKEN} names what goes, and no release before ${from} is written down for anything to go from: leave it empty until ${from} is out`,
          ]),
    ];
  }
  if (baseline?.version !== version) {
    return [
      `${BASELINE} holds the records of ${baseline?.version ?? "no release"}, and ${PACKAGE} is ${version}: the step that versions a release writes them (${RECORD}), and nobody by hand`,
    ];
  }
  const how = `What a release keeps is taken away, named anew or narrowed at a line's first release under \`Breaking:\`, announced a line ahead with \`Deprecated:\`, or at once under \`Security:\` or \`Forced:\` where it could not wait (${PROMISE}). Each line that goes so is named in ${TAKEN}, under the file name of the pending changeset that says why. \`pnpm surface:write\` writes a record again and does not make this pass`;
  const problems = [];
  const named = namedIn(taken);
  const { changes, wider, same } = changesSince({ baseline, records, noted });
  for (const { path, gone, asked } of changes) {
    const lost = gone.filter((line) => !named.has(line));
    if (lost.length > 0) {
      problems.push(
        `${path} no longer holds ${lost.length === 1 ? "a line" : `${lost.length} lines`} that ${version} was released with:${listed(lost)}\n  ${how}. Put the line back, keeping the name of before beside the new one; or, where what stands in its place takes all it took, say so in ${WIDENED}, the line with one sentence of why`,
      );
    }
    const more = asked.filter((line) => !named.has(line));
    if (more.length > 0) {
      problems.push(
        `${path} asks for more than ${version} did, and who has what that release took would be refused:${listed(more)}\n  ${how}. Let the new one be left out, with what stood before as its default; what the console says to a plugin in a new form is said under a name of its own. A line \`left out =\` that only writes down what stood there in ${version} is said so in ${WIDENED}, with one sentence of why`,
      );
    }
  }
  for (const line of Object.keys(noted).filter((one) => !wider.has(one) && !same.has(one))) {
    problems.push(
      `${WIDENED} names \`${line}\`, and no such line of ${version} is gone from its record, nor does a new one say what stands where a name is left out: take the entry out`,
    );
  }
  const goes = new Set(changes.flatMap(({ gone, asked }) => [...gone, ...asked]));
  for (const [line, name] of named) {
    if (!ofRest(line) && !goes.has(line)) {
      problems.push(
        `${TAKEN} names \`${line}\`, and no such line of ${version} is gone from its record, nor does a new one ask for more so: take it out from under ${name}`,
      );
    }
  }
  return problems;
}

/**
 * How the records differ from the baseline where it matters: of each, the lines gone and the new
 * ones that ask for more; and of them all, the lines that something wider stands for, by what
 * they say or by `noted`, and the new ones that `noted` says to write down what stood before.
 */
function changesSince({ baseline, records, noted }) {
  const wider = new Set();
  const same = new Set();
  const changes = [];
  for (const [path, lines] of Object.entries(baseline.records ?? {})) {
    const now = new Set(records.get(path) ?? []);
    const kept = new Set(lines);
    const gone = [];
    for (const line of lines.filter((one) => !now.has(one))) {
      if (Object.hasOwn(noted, line) || widened(line, now)) wider.add(line);
      else gone.push(line);
    }
    const asked = [];
    for (const line of [...now].filter((one) => !kept.has(one) && narrows(one, kept))) {
      if (LEFT_OUT.test(line) && Object.hasOwn(noted, line)) same.add(line);
      else asked.push(line);
    }
    changes.push({ path, gone, asked });
  }
  return { changes, wider, same };
}

/** What a check that passes says of the records, as they are: held whole, held in a wider form, or but for what goes, line by line. */
export function heldOf({ baseline, records, noted = {}, taken = {} }) {
  if (baseline?.version === undefined) {
    return `no release since ${baseline?.from ?? TOGETHER_FROM} to hold the records to yet`;
  }
  const { changes, wider } = changesSince({ baseline, records, noted });
  const goes = changes.flatMap(({ gone, asked }) => [...gone, ...asked]);
  const count = (number, one, many) => (number === 1 ? `1 line ${one}` : `${number} lines ${many}`);
  const all = wider.size === 0 && goes.length === 0 ? "all that" : "what";
  const form =
    wider.size === 0
      ? ""
      : `, ${count(wider.size, "of it", "of it")} in a form that takes all it took`;
  const but =
    goes.length === 0
      ? ""
      : `, but for ${count(goes.length, "that goes", "that go")} ${goesWith(goes, namedIn(taken))}`;
  return `the records hold ${all} ${baseline.version} was released with${form}${but}`;
}

/** The pending changesets, each as `changesetOf` reads it. */
export function pendingChangesets() {
  return readdirSync(CHANGESETS)
    .filter((name) => name.endsWith(".md") && name !== "README.md")
    .sort()
    .map((name) => changesetOf(name, readFileSync(`${CHANGESETS}/${name}`, "utf8")));
}

/** Every record as it stands, by its path: the names it holds. */
function recordsNow() {
  const records = new Map();
  for (const folder of SURFACES) {
    const names = existsSync(folder) ? readdirSync(folder) : [];
    for (const name of names.filter((found) => found.endsWith(".txt")).sort()) {
      records.set(`${folder}/${name}`, namesOf(readFileSync(`${folder}/${name}`, "utf8")));
    }
  }
  return records;
}

/** Writes the records as they stand into the baseline, as those of the version the package now has. */
function record() {
  const { version } = read(PACKAGE);
  const last = existsSync(BASELINE) ? read(BASELINE) : {};
  const from = last.from ?? TOGETHER_FROM;
  if (compareVersions(version, from) < 0) {
    process.stdout.write(
      `version line: ${PACKAGE} is ${version}, before ${from}: no records to hold a release to yet\n`,
    );
    return;
  }
  const floors = Object.fromEntries(
    floorsOf(readFileSync(COMPAT, "utf8")).map(({ name, value }) => [name, value]),
  );
  const records = Object.fromEntries(recordsNow());
  const rest = digestOf(readFileSync(SNAPSHOT, "utf8"));
  const text = `${JSON.stringify({ from, version, floors, rest, records }, null, 2)}\n`;
  // Written once a version: a second writing would take what changed since for what was released.
  if (last.version === version && readFileSync(BASELINE, "utf8") !== text) {
    process.stderr.write(
      `version line: ${BASELINE} holds what ${version} was released with, and the records, the floors or ${SNAPSHOT} changed since: it is written once a version, by the step that makes it\n`,
    );
    process.exitCode = 1;
    return;
  }
  writeFileSync(BASELINE, text);
  writeFileSync(WIDENED, "{}\n");
  writeFileSync(TAKEN, "{}\n");
  process.stdout.write(
    `version line: ${BASELINE} holds the ${Object.keys(records).length} records and the floors of ${version}\n`,
  );
}

function main() {
  const { version } = read(PACKAGE);
  if (version === UNRELEASED) {
    process.stdout.write(`version line: ${PACKAGE} is ${UNRELEASED}, not released yet\n`);
    return;
  }

  // What the manifests declare, wherever they declare it.
  const declared = MANIFESTS.flatMap((path) => {
    const manifest = read(path);
    return FIELDS.flatMap((field) =>
      Object.entries(manifest[field] ?? {})
        .filter(([name]) => name.startsWith(SCOPE) && name !== SELF)
        .map(([name, spec]) => ({ path, name, spec, line: lineOf(spec) })),
    );
  });
  if (declared.length === 0) {
    process.stderr.write(
      `version line: no manifest declares a ${SCOPE}* package, which the console is built on\n`,
    );
    process.exitCode = 1;
    return;
  }
  const problems = [];
  const lines = [...new Set(declared.map((found) => found.line))].sort();
  if (lines.length > 1) {
    const list = declared.map((found) => `${found.path}: ${found.name} ${found.spec}`).join("; ");
    problems.push(
      `the manifests name more than one line of SkillCDN (${list}); they move together, with ${MOVE}`,
    );
  }
  const line = lines[0];

  // What the lockfile resolved: every `@skillcdn/<name>@<version>` it holds, the nested ones too.
  const resolved = new Map();
  const lockfile = readFileSync(LOCKFILE, "utf8");
  for (const match of lockfile.matchAll(/^ {2}'?(@skillcdn\/[a-z-]+)@(\d+\.\d+\.\d+)/gm)) {
    const [, name, found] = match;
    resolved.set(name, (resolved.get(name) ?? new Set()).add(found));
  }
  const versions = [...new Set([...resolved.values()].flatMap((set) => [...set]))].sort();
  if (versions.length > 1) {
    const list = [...resolved].map(([name, set]) => `${name} ${[...set].join(", ")}`).join("; ");
    problems.push(
      `${LOCKFILE} resolves the packages to more than one version (${list}); they move together, with ${MOVE}`,
    );
  } else if (versions.length === 1 && line !== undefined && lineOf(versions[0]) !== line) {
    problems.push(
      `${LOCKFILE} resolves the packages to ${versions[0]} (line ${lineOf(versions[0])}), but the manifests name the line ${line}`,
    );
  }

  // The package's own line: the manifests' line, or one behind it while the changeset that adopts
  // the next line is pending.
  const changesets = pendingChangesets();
  const bump = highestBump(changesets);
  const own = lineOf(version);
  let adopting;
  if (own !== undefined && line !== undefined && own !== line) {
    const from = partsOf(own);
    const to = partsOf(line);
    const nextMinor = from.major === to.major && from.minor + 1 === to.minor && bump === "minor";
    const nextMajor = from.major + 1 === to.major && bump === "major";
    if (nextMinor || nextMajor) {
      adopting = bump;
    } else {
      problems.push(
        `${PACKAGE} is ${version} (line ${own}), but the manifests name the line ${line}; a line is adopted in order, with a \`minor\` changeset pending (${bump === undefined ? "none is" : `a ${bump} is`})`,
      );
    }
  }
  problems.push(...beginProblems({ changesets, own, line }));

  // What a release keeps: the marks of the pending changesets, the floors of the compat module,
  // the lines in order, and the names the last release was made with.
  const compat = readFileSync(COMPAT, "utf8");
  const floors = floorsOf(compat);
  const together = /LINES_TOGETHER_FROM = "(\d+\.\d+\.\d+)"/.exec(compat)?.[1];
  if (together !== TOGETHER_FROM) {
    problems.push(
      `${COMPAT}: LINES_TOGETHER_FROM is ${together ?? "not named"}, and this check goes by ${TOGETHER_FROM}; the two are one version`,
    );
  }
  const next = nextVersion(version, bump);
  const releases = changelogOf(readFileSync(CHANGELOG, "utf8"));
  const baseline = existsSync(BASELINE) ? read(BASELINE) : undefined;
  problems.push(...markProblems(changesets));
  problems.push(...announcementProblems({ changesets, version, next, releases }));
  problems.push(...floorProblems({ floors, version, next, changesets, was: baseline?.floors }));
  problems.push(...skippedProblems({ version, next, floors, releases }));
  const [records, noted, taken] = [recordsNow(), listIn(WIDENED), listIn(TAKEN)];
  problems.push(...surfaceProblems({ baseline, records, version, noted, taken }));
  problems.push(...takenProblems({ taken, changesets }));
  const digest = digestOf(readFileSync(SNAPSHOT, "utf8"));
  problems.push(...snapshotProblems({ baseline, digest, version }));

  if (problems.length > 0) {
    process.stderr.write(
      "the package's version does not follow SkillCDN's line (ADR-0034), or what a release keeps (ADR-0339):\n",
    );
    for (const problem of problems) process.stderr.write(`- ${problem}\n`);
    process.exitCode = 1;
    return;
  }
  const held = heldOf({ baseline, records, noted, taken });
  process.stdout.write(
    `version line: ${PACKAGE} ${version} on SkillCDN ${line}${adopting === undefined ? "" : ` (adopting it: a ${adopting} changeset is pending)`}, as ${declared
      .map((found) => `${found.name} ${found.spec}`)
      .join(
        ", ",
      )} declare it, resolved to ${versions.join(", ") || "nothing yet"}; the console answers the command from ${floors[0]?.value}, the command works with the console from ${floors[1]?.value} (ADR-0038); ${changesets.length} pending changeset(s) within what a release keeps; ${held}\n`,
  );
}

// Run as the check, or as the step that records a release; imported, by its test, it only lends the rules.
if (import.meta.main) {
  if (process.argv.includes("--record")) record();
  else main();
}
