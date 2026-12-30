// Holds the migrations to what an installation is promised from 0.9.0 on (ADR-0344): a release
// runs on the database a later release of its own line, or of the next line, migrated, which is
// what lets a rollout serve meanwhile and lets an operator move back (deploy/README.md, "Rollout
// contract"). So a migration only adds, and what is not proved here to be harmless to a release
// before is refused: the check knows the forms that are, and every other one, a form it has no
// word for among them, answers for itself in a comment of its own, above the statement or in it.
//
//   -- backfill: every row gets the day its task was made, which no release reads before 0.9.2
//   UPDATE "tasks" SET "made_on" = "created_at"::date;
//
//   -- harmless: every release before takes a title of 200 letters at most, which an index holds
//   CREATE INDEX "tasks_title_idx" ON "tasks" ("title");
//
//   -- contract: since 0.9.0, no release reads the column: its text moved to "documents"
//   ALTER TABLE "tasks" DROP COLUMN "old";
//
// A statement that changes or adds rows a release before reads says why that release runs on them
// (`backfill:`). One that takes something away, a table, a column, a constraint, an index, a
// type, rows, a right, or that binds what a release before writes, a constraint or a unique index
// over its columns, a column that must be filled, a type or a name changed, is a break
// (`contract:`): it comes only with the first release of a line, and it names the release that
// stopped needing what goes, which is the first release of the line before at the latest. Within
// a line every migration only adds. Whatever else is not known to be harmless, a block whose
// statements are built as it runs, a function's body, a word or a type that is not known, says why
// it is (`harmless:`), with any release.
//
// What a release adds is its own: a table it makes may be changed by its later statements, and a
// constraint over nothing but the columns it adds to an older table binds no release before,
// which leaves each of them empty or at its default, where the row it writes so passes: a check
// is worked out for that row (sql-conditions.mjs), and one the row fails is as a column that
// must be filled. A unique index is such an addition where one of its columns is empty there;
// with a column beside it that the release before writes it is none, since that one is changed in
// rows the later release filled.
//
// A foreign key binds the table it points to: a release before deletes with no word of a key it
// does not know, so the key says `on delete cascade`, of a table the release makes, or `set null`,
// or a mark says why no release before deletes such a row. And what it does then has to succeed:
// a column it empties must not be one that has to be filled, nor be under a condition or a unique
// index that may refuse the row, in whatever order the statements come.
//
// The check reads statements, split where the migrator splits them. An index over an older table
// is held to the types of its columns, read out of the migrations before (`schemaOf`): one over a
// text of any length fails the write of a text longer than an index holds.
//
// The migrations of every release up to 0.9.0 are free, in the database of a workspace and in
// the control database alike. Which migrations a release holds is written down by the step that
// versions it: `pnpm run version-packages`, which the release workflow runs, calls this with
// --record, and scripts/migrations-baseline.json then names the last migration of each folder
// for that release. Before 0.9.0 nothing is read and no change has a record to keep. Part of
// `pnpm check`. Reads the files, their journals and the pending changesets; no database. What it
// reads in a text, and which files it reads as of which release, are exported for its test,
// scripts/check-migrations.test.mjs.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import process from "node:process";
import {
  learn,
  nothingYet,
  schemaOf,
  statementsOf,
  takenBy,
  unread,
  // biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
} from "./sql-statements.mjs";

const FOLDERS = ["apps/console/migrations", "apps/console/drizzle-control"];
const RECORD = "scripts/migrations-baseline.json";
const PACKAGE = "packages/console/package.json";
const CHANGELOG = "packages/console/CHANGELOG.md";
const CHANGESETS = ".changeset";
/** A reason is a sentence, not a word that waves the check through. */
const LEAST_REASON = 20;
const LEAST_WORDS = 4;

/** The three numbers of a version. */
const numbers = (version) => version.split("-")[0].split(".").map(Number);

/** Which of two versions is the later: above 0 for the first, below for the second. */
export function byVersion(one, other) {
  const [a, b] = [numbers(one), numbers(other)];
  for (let at = 0; at < 3; at += 1) {
    if (a[at] !== b[at]) {
      return a[at] - b[at];
    }
  }
  return 0;
}

/** Whether a version is one the promise holds at: `from` itself or any after it. */
export const promisedAt = (version, from) => byVersion(version, from) >= 0;

/** The version the pending changesets make of `current`: with none pending, the next patch. */
export function nextVersion(current, bump) {
  const [major, minor, patch] = numbers(current);
  if (bump === "major") {
    return `${major + 1}.0.0`;
  }
  return bump === "minor" ? `${major}.${minor + 1}.0` : `${major}.${minor}.${patch + 1}`;
}

/** Whether a reason says something: a sentence, not a word that waves the check through. */
const sentence = (reason) =>
  reason.length >= LEAST_REASON && (reason.match(/[A-Za-z]{2,}/g) ?? []).length >= LEAST_WORDS;

/**
 * The answers a statement's comments give, each with what is wrong with it where it says too
 * little. An answer runs on over the comments behind it, to the statement or the next answer.
 */
function answersOf(comments) {
  const said = {};
  let last;
  for (const comment of comments) {
    const mark = /^(backfill|contract|harmless):(.*)$/is.exec(comment);
    if (mark !== null) {
      last = mark[1].toLowerCase();
      said[last] = mark[2].trim();
    } else if (last !== undefined) {
      said[last] += ` ${comment}`;
    }
  }
  const answers = {};
  for (const mark of ["backfill", "harmless"]) {
    if (said[mark] !== undefined) {
      answers[mark] = sentence(said[mark])
        ? {}
        : { fault: `says "${mark}:" and no reason beside it` };
    }
  }
  if (said.contract !== undefined) {
    const named = /^since\s+(\d+\.\d+\.\d+)\s*[,:;]?\s*(.*)$/is.exec(said.contract);
    answers.contract =
      named !== null && sentence(named[2].trim())
        ? { since: named[1] }
        : { fault: 'says "contract:" and not "since <release>, <reason>" beside it' };
  }
  return answers;
}

/**
 * Why a break may not come with a release, or nothing where it may (ADR-0344): it comes only
 * with the first release of a line, and takes only what no release of the line before needs,
 * so the release it names is the first of that line at the latest, and is one that was made
 * where `known` lists them.
 */
export function breakFault(since, release, before, known) {
  const [made, was] = [numbers(release), numbers(before)];
  // The first release of a line is the one whose last number is 0: the release before it is of another line.
  if (made[2] !== 0) {
    return `is answered for as a break, and a break comes only with the first release of a line, which ${release} is not`;
  }
  const first = `${was[0]}.${was[1]}.0`;
  if (byVersion(since, first) > 0) {
    return `names ${since}, and the first release of a line takes only what no release of the line before needs: ${first} at the latest`;
  }
  return known === undefined || known.includes(since)
    ? undefined
    : `names ${since}, and no release has that number`;
}

/**
 * What a migration does and does not answer for: each finding with its line and what the
 * statement does, the count of what was answered by each mark, and how many statements were
 * read. `release` is the release the migration is of and `before` the one before it, which
 * decide whether a break may come; left out, a break is held to its words alone. `made` is what
 * the release made before this migration, and `schema` the types of the columns that are there as
 * it begins (`schemaOf`), both written on as this one is read.
 */
export function readingOf(
  sql,
  { made = nothingYet(), release, before, known, schema = new Map() } = {},
) {
  const findings = [];
  const answered = { backfill: 0, harmless: 0, contract: 0 };
  const statements = statementsOf(sql);
  for (const { text, line, comments, bodies, open } of statements) {
    const taken =
      open === undefined
        ? takenBy(text, { made, bodies, schema })
        : [unread(`holds ${open} that does not end`)];
    learn(schema, { text, bodies });
    if (taken.length === 0) {
      continue;
    }
    const answers = answersOf(comments);
    for (const { what, kind } of taken) {
      const marks = {
        rows: ["backfill"],
        takes: ["contract"],
        unread: ["harmless", "contract", "backfill"],
      };
      const mark = marks[kind].find((name) => answers[name] !== undefined);
      if (mark === undefined) {
        findings.push({ line, what });
        continue;
      }
      const fault =
        answers[mark].fault ??
        (mark === "contract" && release !== undefined && before !== undefined
          ? breakFault(answers.contract.since, release, before, known)
          : undefined);
      if (fault === undefined) {
        answered[mark] += 1;
      } else {
        findings.push({ line, what: `${fault} (${what})` });
      }
    }
  }
  return { findings, answered, statements: statements.length };
}

/** What a migration does not answer for, by line. */
export const findingsOf = (sql, context) => readingOf(sql, context).findings;

/**
 * The migrations of a folder in the order they run, which its journal keeps and not their
 * names: `entries` are the journal's, `there` the files the folder holds. An error where one
 * has what the other has not, since a file the journal does not name never runs, and where one was
 * made before the one ahead of it: the migrator runs what is later than the last it ran, by `when`,
 * so a database that has the later of the two passes over the earlier for good, and says nothing.
 */
export function orderOf(entries, there) {
  const inOrder = [...entries].sort((one, other) => one.idx - other.idx);
  const files = inOrder.map(({ tag }) => `${tag}.sql`);
  const stray = there.find((file) => !files.includes(file));
  if (stray !== undefined) {
    return { error: `holds ${stray}, which its journal does not name: it never runs` };
  }
  const gone = files.find((file) => !there.includes(file));
  if (gone !== undefined) {
    return { error: `has no ${gone}, which its journal names` };
  }
  const early = inOrder.findIndex(({ when }, at) => at > 0 && !(when > inOrder[at - 1].when));
  return early === -1
    ? { files }
    : {
        error: `runs ${files[early]} after ${files[early - 1]}, and its journal says it was made no later: a database that ran the one ahead never runs it. Generate it anew behind the other`,
      };
}

/** The record with the migrations of a release written in: the last of each folder that has one, as they run. */
export function recordAt(record, version, folders) {
  const last = {};
  for (const [folder, files] of Object.entries(folders)) {
    if (files.length > 0) {
      last[folder] = files.at(-1);
    }
  }
  return { ...record, releases: { ...record.releases, [version]: last } };
}

/**
 * The migrations to read, each with its folder, the release it is of and the release before
 * that one: none before the promise begins; from then on every one after those of the release
 * the promise begins with. A migration after the last release written down is of the release
 * the pending changesets make (`bump`). `folders` gives each folder's files in the order they
 * run. An error where the record cannot say.
 */
export function planOf(record, version, folders, bump) {
  const releases = Object.keys(record.releases ?? {}).sort(byVersion);
  if (!promisedAt(version, record.from)) {
    return releases.length === 0
      ? { read: [] }
      : {
          error: `names the migrations of a release, and ${record.from} is not versioned yet: the step that versions a release writes them, and nothing before`,
        };
  }
  if (!releases.includes(version)) {
    return {
      error: `does not name the migrations of ${version}, which the step that versions a release writes: node scripts/check-migrations.mjs --record`,
    };
  }
  if (releases[0] !== record.from || releases.at(-1) !== version) {
    return {
      error: `names the migrations of ${releases[0]} to ${releases.at(-1)}, and holds those of every release from ${record.from} to ${version}, no other`,
    };
  }
  const next = nextVersion(version, bump);
  const read = [];
  for (const [folder, files] of Object.entries(folders)) {
    // Where each release's migrations end in the folder: where the release before ended, unless it names a later one.
    const ends = [];
    for (const release of releases) {
      const named = record.releases[release][folder];
      const ended = ends.at(-1) ?? -1;
      const at = named === undefined ? ended : files.indexOf(named);
      if (at < 0 ? named !== undefined : at < ended) {
        return {
          error: `names ${named} as the last of ${release} in ${folder}, which holds no such migration behind those of the release before`,
        };
      }
      ends.push(at);
    }
    for (const [index, file] of files.entries()) {
      const at = ends.findIndex((end) => end >= index);
      if (at !== 0) {
        read.push({
          path: `${folder}/${file}`,
          folder,
          release: at < 0 ? next : releases[at],
          before: at < 0 ? version : releases[at - 1],
        });
      }
    }
  }
  return { read };
}

/** The highest bump the pending changesets ask of the package, or nothing (as check-version-line reads it). */
function pendingBump() {
  const rank = { patch: 1, minor: 2, major: 3 };
  let highest;
  for (const name of readdirSync(CHANGESETS)) {
    if (!name.endsWith(".md") || name === "README.md") {
      continue;
    }
    const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(readFileSync(`${CHANGESETS}/${name}`, "utf8"));
    const bump =
      front === null
        ? undefined
        : /^"@skillcdn\/console":\s*(major|minor|patch)\s*$/m.exec(front[1])?.[1];
    if (bump !== undefined && (highest === undefined || rank[bump] > rank[highest])) {
      highest = bump;
    }
  }
  return highest;
}

/** The record with the migrations of the version being made written in, once: what every versioning runs. */
function writeDown(written, version, folders, say) {
  if (!promisedAt(version, written.from)) {
    say(`${version} is before ${written.from}, and nothing is written down`);
  } else if (written.releases?.[version] === undefined) {
    const next = recordAt(written, version, folders);
    writeFileSync(RECORD, `${JSON.stringify(next, null, 2)}\n`);
    say(
      `${RECORD} names ${Object.values(next.releases[version]).join(" and ")}, the last of ${version}`,
    );
  } else {
    say(`${RECORD} names the migrations of ${version} already`);
  }
}

function main() {
  const fail = (message) => {
    process.stderr.write(`migrations: ${message}\n`);
    process.exitCode = 1;
  };
  const say = (message) => process.stdout.write(`migrations: ${message}\n`);
  const written = JSON.parse(readFileSync(RECORD, "utf8"));
  const version = JSON.parse(readFileSync(PACKAGE, "utf8")).version;
  const folders = {};
  for (const folder of FOLDERS) {
    const { entries } = JSON.parse(readFileSync(`${folder}/meta/_journal.json`, "utf8"));
    const { files, error } = orderOf(
      entries,
      readdirSync(folder).filter((file) => file.endsWith(".sql")),
    );
    if (error !== undefined) {
      fail(`${folder} ${error}`);
      return;
    }
    folders[folder] = files;
  }
  if (process.argv.includes("--record")) {
    writeDown(written, version, folders, say);
    return;
  }
  const { read, error } = planOf(written, version, folders, pendingBump());
  if (error !== undefined) {
    fail(`${RECORD} ${error}`);
    return;
  }
  if (!promisedAt(version, written.from)) {
    const count = Object.values(folders).reduce((sum, files) => sum + files.length, 0);
    say(
      `${count} files, all of before ${written.from}: none is read until ${written.from} is versioned`,
    );
    return;
  }
  const known = [...readFileSync(CHANGELOG, "utf8").matchAll(/^## (\d+\.\d+\.\d+)\s*$/gm)].map(
    (heading) => heading[1],
  );
  // What a release made so far, in each database by itself: a table made in one migration and changed in the next.
  const made = new Map();
  // And the types of the columns that are there, by all the migrations before.
  const schemas = new Map();
  for (const [folder, files] of Object.entries(folders)) {
    const first = read.find((one) => one.folder === folder)?.path;
    const before = files.slice(
      0,
      Math.max(
        0,
        files.findIndex((file) => `${folder}/${file}` === first),
      ),
    );
    schemas.set(folder, schemaOf(before.map((file) => readFileSync(`${folder}/${file}`, "utf8"))));
  }
  const found = [];
  const answered = { backfill: 0, harmless: 0, contract: 0 };
  let statements = 0;
  for (const { path, folder, release, before } of read) {
    const whose = `${folder} ${release}`;
    made.set(whose, made.get(whose) ?? nothingYet());
    const sql = readFileSync(path, "utf8");
    const schema = schemas.get(folder);
    const reading = readingOf(sql, { made: made.get(whose), release, before, known, schema });
    found.push(...reading.findings.map(({ line, what }) => `${path}:${line} ${what}`));
    for (const mark of Object.keys(answered)) {
      answered[mark] += reading.answered[mark];
    }
    statements += reading.statements;
  }
  if (found.length > 0) {
    fail(
      `a migration takes nothing from a release that may run on the database it leaves (apps/console/README.md, "Working on the schema"). Each of these answers for itself in a comment above its statement, or goes:\n  ${found.join("\n  ")}\nA statement that changes rows says why the release before runs on them: "-- backfill: <reason>". One that takes something away, or binds what a release before writes, comes with the first release of a line and names the release that stopped needing it: "-- contract: since <release>, <reason>". What the check has no word for, or cannot prove to be harmless to the release before, says why it is, with any release: "-- harmless: <reason>".`,
    );
    return;
  }
  say(
    `${read.length} ${read.length === 1 ? "file" : "files"} after those of ${written.from}, ${statements} statements read. Each is known to be harmless to the release before, or answers for itself (${answered.backfill} as a backfill, ${answered.harmless} as harmless, ${answered.contract} as a break)`,
  );
}

if (import.meta.main) main();
