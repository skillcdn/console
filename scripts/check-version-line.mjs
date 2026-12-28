// The version of @skillcdn/console is SkillCDN's line with a patch of its own (ADR-0034): its
// major and minor are those of the one version of the main repository's packages, as the
// manifests declare it and the lockfile resolves it, and the lines are adopted in order, one
// `minor` changeset each, so a package one line behind is allowed while that changeset is
// pending. With it, what a release keeps (docs/specs/stability.md, ADR-0339): the floors of the
// compat module stay within what the rule of two lines takes, and a changeset that says
// `Breaking:` waits for a line's first release. Part of `pnpm check`. Reads the manifests, the
// lockfile and the pending changesets; no network. The rules are exported for their test,
// scripts/check-version-line.test.mjs.
import { readdirSync, readFileSync } from "node:fs";
import process from "node:process";

const PACKAGE = "packages/console/package.json";
/** Every manifest that may declare a package of the main repository. */
const MANIFESTS = ["package.json", "apps/console/package.json", "packages/console/package.json"];
const FIELDS = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"];
const LOCKFILE = "pnpm-lock.yaml";
const CHANGESETS = ".changeset";
const SCOPE = "@skillcdn/";
/** The package itself, which the app takes from the workspace; it is not one of them. */
const SELF = "@skillcdn/console";
/** The version before the first release, of which no line is asked. */
const UNRELEASED = "0.0.0";
/** What moves the packages together, within their ranges. */
const MOVE = 'pnpm -r update "@skillcdn/*"';
const COMPAT = "packages/console/src/compat.ts";
const PROMISE = "docs/specs/stability.md";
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

const read = (path) => JSON.parse(readFileSync(path, "utf8"));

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

const AHEAD = /^[ \t]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)?(?:\*\*)?([A-Z][a-z]+:)/;
const FENCE = /^[ \t]*(?:`{3,}|~{3,})/;

/**
 * A changeset as its file says it: the bump it asks of the package, and the marks its words
 * begin a paragraph or a list item with. What stands in a block of code is an example, and
 * marks nothing.
 */
export function changesetOf(name, text) {
  const lines = text.replaceAll("\r\n", "\n").split("\n");
  const end = lines[0] === "---" ? lines.indexOf("---", 1) : -1;
  const front = end < 0 ? [] : lines.slice(1, end);
  const bump = front
    .map((line) => /^"@skillcdn\/console":\s*(major|minor|patch)\s*$/.exec(line)?.[1])
    .find((found) => found !== undefined);
  const marks = new Set();
  let fenced = false;
  let begins = true;
  for (const line of lines.slice(end + 1)) {
    if (FENCE.test(line)) {
      fenced = !fenced;
      begins = false;
      continue;
    }
    if (fenced) continue;
    const mark = AHEAD.exec(line)?.[1];
    const item = /^[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+/.test(line);
    if ((begins || item) && mark !== undefined && MARKS.includes(mark)) {
      marks.add(mark);
    }
    begins = line.trim() === "";
  }
  return { name, bump, marks: [...marks] };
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
 * the one a `minor` changeset makes, and a patch takes nothing away. A change that could not
 * wait is no `Breaking:` entry: it says why, with `Security:` or `Forced:`.
 */
export function markProblems(changesets) {
  const bump = highestBump(changesets);
  if (bump === "minor" || bump === "major") {
    return [];
  }
  return changesets
    .filter(({ marks }) => marks.includes("Breaking:"))
    .map(
      ({ name }) =>
        `${CHANGESETS}/${name} says \`Breaking:\`, and no pending changeset is a \`minor\`: a patch takes away nothing a release keeps (${PROMISE}). Announce it with \`Deprecated:\` and keep both ways until the next line; or, where it cannot wait, begin the entry with \`Security:\` for the mend of a fault or \`Forced:\` for what something outside ended; or leave the mark out where what changes is not covered`,
    );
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

/**
 * What is wrong with the floors of the compat module (ADR-0038): the oldest command the console
 * answers and the oldest console the command works with. Each is a version the rule of two
 * lines takes, no later than the version the pending changesets make. One raised to that very
 * version answers no command, or works with no console, of a release before it: that is said
 * as what could not wait, with `Security:` or `Forced:`. `Breaking:` says it of one version
 * only, the first of the rule, which took nothing older. A floor raised to an earlier version is
 * not seen here, having nothing to compare with: it shows in review, as the change to the compat
 * module and to the REST snapshot that it is.
 */
export function floorProblems({ floors, version, next, changesets }) {
  const problems = [];
  const lowest = lowestFloor(next);
  const says = next === TOGETHER_FROM ? ["Breaking:", ...URGENT] : URGENT;
  const said = changesets.some(({ marks }) => marks.some((mark) => says.includes(mark)));
  const quoted = says.map((mark) => `\`${mark}\``);
  const asked = `${quoted.slice(0, -1).join(", ")} or ${quoted.at(-1)}`;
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
    if (floor.value === next && next !== version && !said) {
      problems.push(
        `${COMPAT}: ${floor.name} is raised to ${next}, the version being made, which leaves nothing of a release before it going with it, and no pending changeset says ${asked} (${PROMISE}). A line's first release raises a floor to a release of the line before, the one that announced what the line takes away`,
      );
    }
  }
  return problems;
}

/** The pending changesets, each as `changesetOf` reads it. */
function pendingChangesets() {
  return readdirSync(CHANGESETS)
    .filter((name) => name.endsWith(".md") && name !== "README.md")
    .sort()
    .map((name) => changesetOf(name, readFileSync(`${CHANGESETS}/${name}`, "utf8")));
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

  // What a release keeps: the marks of the pending changesets, and the floors of the compat module.
  const compat = readFileSync(COMPAT, "utf8");
  const floors = [
    ["CLIENT_POLICY.atLeast", /CLIENT_POLICY: ClientPolicy = \{ atLeast: "(\d+\.\d+\.\d+)" \}/],
    ["CONSOLE_AT_LEAST", /CONSOLE_AT_LEAST = "(\d+\.\d+\.\d+)"/],
  ].map(([name, pattern]) => ({ name, value: pattern.exec(compat)?.[1] }));
  const together = /LINES_TOGETHER_FROM = "(\d+\.\d+\.\d+)"/.exec(compat)?.[1];
  if (together !== TOGETHER_FROM) {
    problems.push(
      `${COMPAT}: LINES_TOGETHER_FROM is ${together ?? "not named"}, and this check goes by ${TOGETHER_FROM}; the two are one version`,
    );
  }
  problems.push(...markProblems(changesets));
  problems.push(
    ...floorProblems({ floors, version, next: nextVersion(version, bump), changesets }),
  );

  if (problems.length > 0) {
    process.stderr.write(
      "the package's version does not follow SkillCDN's line (ADR-0034), or what a release keeps (ADR-0339):\n",
    );
    for (const problem of problems) process.stderr.write(`- ${problem}\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write(
    `version line: ${PACKAGE} ${version} on SkillCDN ${line}${adopting === undefined ? "" : ` (adopting it: a ${adopting} changeset is pending)`}, as ${declared
      .map((found) => `${found.name} ${found.spec}`)
      .join(
        ", ",
      )} declare it, resolved to ${versions.join(", ") || "nothing yet"}; the console answers the command from ${floors[0]?.value}, the command works with the console from ${floors[1]?.value} (ADR-0038); ${changesets.length} pending changeset(s) within what a release keeps\n`,
  );
}

// Run as the check; imported, by its test, it only lends the rules.
if (import.meta.main) main();
