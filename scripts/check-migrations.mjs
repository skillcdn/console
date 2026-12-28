// Holds the migrations to what an installation is promised from 0.9.0 on (ADR-0344): the
// release before keeps running on the database the new one migrated, which is what lets a
// rollout serve meanwhile and lets an operator move back (deploy/README.md, "Rollout contract").
// So a migration only adds. One that takes something away, a table or a column dropped, a
// column that must now be filled and has no default, a default taken away, a type changed, a
// table or a column named anew, is refused here unless the statement says, in a comment of its
// own, why the release before does not miss it:
//
//   -- contract: the column left the schema in 0.9.1, and no release reads it since
//   ALTER TABLE "tasks" DROP COLUMN "old";
//
// The migrations of every release up to 0.9.0 are free, in the database of a workspace and in
// the control database alike. Which they are is written down once, by the step that versions
// 0.9.0: `pnpm run version-packages`, which the release workflow runs, calls this with --freeze,
// and scripts/migrations-baseline.json then names the last migration of each folder and never
// moves. Before that nothing is read, and no change has a record to keep; from then on every
// file after the named one is read, and every file of a folder that began later. Part of
// `pnpm check`. Reads the files; no database. What it finds in a text, and which files it
// reads, are exported for its test, scripts/check-migrations.test.mjs.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import process from "node:process";

const FOLDERS = ["apps/console/migrations", "apps/console/drizzle-control"];
const RECORD = "scripts/migrations-baseline.json";
const PACKAGE = "packages/console/package.json";
const MARK = /^contract:(.*)$/is;
/** A reason is a sentence, not a word that waves the check through. */
const LEAST_REASON = 20;

// A comment to its line's end or between its marks, a quoted text, a quoted name, a text
// between dollar marks, the end of a statement, or any one character.
const PIECE =
  /--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|'(?:[^']|'')*'?|"(?:[^"]|"")*"?|\$([A-Za-z_]*)\$[\s\S]*?(?:\$\1\$|$)|;|[\s\S]/y;

/**
 * The statements of a migration: each with its text, the comments and the quoted texts taken
 * out so that nothing in them reads as SQL, the line it begins on, and the comments that stand
 * before it or in it. A statement ends at its semicolon; what drizzle-kit writes between two,
 * `--> statement-breakpoint`, is a comment like any other.
 */
export function statementsOf(sql) {
  const statements = [];
  let text = "";
  let comments = [];
  let line = 1;
  let begins;
  const end = () => {
    if (text.trim() !== "") {
      statements.push({ text: text.replace(/\s+/g, " ").trim(), line: begins, comments });
      comments = [];
    }
    text = "";
    begins = undefined;
  };
  PIECE.lastIndex = 0;
  for (let piece = PIECE.exec(sql); piece !== null; piece = PIECE.exec(sql)) {
    const [taken] = piece;
    let kept = " ";
    if (taken.startsWith("--")) {
      comments.push(taken.slice(2).trim());
    } else if (taken.startsWith("/*")) {
      comments.push(taken.replace(/^\/\*|\*\/$/g, "").trim());
    } else if (taken.startsWith("'") || (taken.startsWith("$") && taken.length > 1)) {
      kept = "''";
    } else if (taken.startsWith('"')) {
      // A name keeps its place and loses its spelling: none is read for what it says.
      kept = '"name"';
    } else if (taken === ";") {
      end();
      continue;
    } else {
      kept = taken;
    }
    if (kept.trim() !== "" && begins === undefined) {
      begins = line;
    }
    text += kept;
    line += taken.split("\n").length - 1;
  }
  end();
  return statements;
}

/** What each column a statement adds says of itself, up to the next thing the statement does. */
function addedColumns(actions) {
  return actions
    .split(/\bADD\s+(?!CONSTRAINT\b|PRIMARY\b|UNIQUE\b|CHECK\b|FOREIGN\b|EXCLUDE\b)/i)
    .slice(1)
    .map((clause) => clause.split(/,\s*(?:ADD|DROP|ALTER|RENAME)\b/i)[0]);
}

/** What a statement takes from the release before, each in a few words; nothing for one that only adds. */
export function takenBy(statement) {
  const found = [];
  if (/\bDROP\s+TABLE\b/i.test(statement)) {
    found.push("drops a table");
  }
  const table = /^ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?\S+\s+/i.exec(statement);
  if (table === null) {
    return found;
  }
  const actions = statement.slice(table[0].length);
  if (/\bDROP\s+(?!CONSTRAINT\b|DEFAULT\b|NOT\b|EXPRESSION\b|IDENTITY\b)/i.test(actions)) {
    found.push("drops a column");
  }
  if (/\bRENAME\s+(?!CONSTRAINT\b)/i.test(actions)) {
    found.push("names a table or a column anew");
  }
  if (/\bALTER\s+(?:COLUMN\s+)?\S+\s+(?:SET\s+DATA\s+)?TYPE\b/i.test(actions)) {
    found.push("changes the type of a column");
  }
  if (/\bALTER\s+(?:COLUMN\s+)?\S+\s+SET\s+NOT\s+NULL\b/i.test(actions)) {
    found.push("makes a column one that must be filled");
  }
  if (/\bALTER\s+(?:COLUMN\s+)?\S+\s+DROP\s+DEFAULT\b/i.test(actions)) {
    found.push("takes the default from a column");
  }
  for (const column of addedColumns(actions)) {
    const filled = /\b(?:DEFAULT|GENERATED)\b|\b(?:small|big)?serial\b/i.test(column);
    if (/\bNOT\s+NULL\b/i.test(column) && !filled) {
      found.push("adds a column that must be filled and has no default");
    }
  }
  return found;
}

/**
 * What a migration takes from the release before and does not answer for: each with its line
 * and what the statement does. A statement answers with a comment `contract: <reason>` before
 * it or in it.
 */
export function findingsOf(sql) {
  const findings = [];
  for (const { text, line, comments } of statementsOf(sql)) {
    const taken = takenBy(text);
    if (taken.length === 0) {
      continue;
    }
    const reason = comments
      .map((comment) => MARK.exec(comment)?.[1])
      .find((said) => said !== undefined);
    if (reason === undefined) {
      findings.push(...taken.map((what) => ({ line, what })));
    } else if (reason.trim().length < LEAST_REASON) {
      findings.push({ line, what: `says "contract:" and no reason beside it (${taken[0]})` });
    }
  }
  return findings;
}

/** The migrations after the one the record names, in their order; undefined where none has its name. */
export function since(files, last) {
  const sorted = [...files].sort();
  const at = sorted.indexOf(last);
  return at < 0 ? undefined : sorted.slice(at + 1);
}

/** Whether a version is one the promise holds at: `from` itself or any after it. */
export function promisedAt(version, from) {
  const parts = (text) => text.split("-")[0].split(".").map(Number);
  const [a, b] = [parts(version), parts(from)];
  for (let at = 0; at < 3; at += 1) {
    if (a[at] !== b[at]) {
      return a[at] > b[at];
    }
  }
  return true;
}

/** The record once the promise begins: the newest migration of each folder that has one. */
export function frozenAt(record, folders) {
  const last = {};
  for (const [folder, files] of Object.entries(folders)) {
    if (files.length > 0) {
      last[folder] = [...files].sort().at(-1);
    }
  }
  return { ...record, last };
}

/**
 * The migrations to read, by their paths: none before the promise begins; from then on those
 * after the one the record names of each folder, and every one of a folder it does not name,
 * which began after the record was written. An error where the record cannot say.
 */
export function readAt(record, version, folders) {
  if (!promisedAt(version, record.from)) {
    return record.last === undefined
      ? { read: [] }
      : {
          error: `names the last migrations of ${record.from}, which is not versioned yet: the step that versions it writes them, and nothing before`,
        };
  }
  if (record.last === undefined) {
    return {
      error: `does not name the last migrations of ${record.from}, which the step that versions it writes: node scripts/check-migrations.mjs --freeze`,
    };
  }
  const read = [];
  for (const [folder, files] of Object.entries(folders)) {
    const last = record.last[folder];
    const later = last === undefined ? [...files].sort() : since(files, last);
    if (later === undefined) {
      return { error: `names ${last}, and ${folder} has no such file` };
    }
    read.push(...later.map((file) => `${folder}/${file}`));
  }
  return { read };
}

function main() {
  const fail = (message) => {
    process.stderr.write(`migrations: ${message}\n`);
    process.exitCode = 1;
  };
  const say = (message) => process.stdout.write(`migrations: ${message}\n`);
  const record = JSON.parse(readFileSync(RECORD, "utf8"));
  const version = JSON.parse(readFileSync(PACKAGE, "utf8")).version;
  const folders = Object.fromEntries(
    FOLDERS.map((folder) => [folder, readdirSync(folder).filter((file) => file.endsWith(".sql"))]),
  );
  const promised = promisedAt(version, record.from);
  if (process.argv.includes("--freeze")) {
    // Run by every versioning, and it writes once: at the first version the promise holds at.
    if (!promised) {
      say(`${version} is before ${record.from}, and nothing is recorded`);
    } else if (record.last === undefined) {
      const frozen = frozenAt(record, folders);
      writeFileSync(RECORD, `${JSON.stringify(frozen, null, 2)}\n`);
      say(
        `${RECORD} names ${Object.values(frozen.last).join(" and ")}, the last of ${record.from}`,
      );
    } else {
      say(`${RECORD} names the last migrations of ${record.from} already, and never moves`);
    }
    return;
  }
  const { read, error } = readAt(record, version, folders);
  if (error !== undefined) {
    fail(`${RECORD} ${error}`);
    return;
  }
  if (!promised) {
    const count = Object.values(folders).reduce((sum, files) => sum + files.length, 0);
    say(`${count} files, all of before ${record.from}; a migration after it only adds`);
    return;
  }
  const found = read.flatMap((path) =>
    findingsOf(readFileSync(path, "utf8")).map(({ line, what }) => `${path}:${line} ${what}`),
  );
  if (found.length > 0) {
    fail(
      `a migration only adds, so that the release before runs on the database this one leaves (deploy/README.md, "Rollout contract"). Take the thing out of the schema in one release and out of the database in a later one, and say so above the statement, "-- contract: <which release stopped reading it>":\n  ${found.join("\n  ")}`,
    );
    return;
  }
  say(`${read.length} since the last of ${record.from}; each only adds, or says why not`);
}

if (import.meta.main) main();
