// Holds the migrations to what an installation is promised from 0.9.0 on (ADR-0344): a release
// runs on the database a later release of its own line, or of the next line, migrated, which is
// what lets a rollout serve meanwhile and lets an operator move back (deploy/README.md, "Rollout
// contract"). So a migration only adds, and this check fails closed: it passes the statements
// it knows to only add, and refuses every other one unless the statement answers for itself in
// a comment of its own, above it or in it.
//
//   -- backfill: every row gets the day its task was made, which no release reads before 0.9.2
//   UPDATE "tasks" SET "made_on" = "created_at"::date;
//
//   -- contract: since 0.9.0, no release reads the column: its text moved to "documents"
//   ALTER TABLE "tasks" DROP COLUMN "old";
//
// A statement that changes rows says why the release before runs on them (`backfill:`). One that
// takes something away, a table, a column, a constraint, an index, a type, rows, a right, or
// that binds what a release before writes, a constraint or a unique index over its columns, a
// column that must be filled, a type or a name changed, is a break (`contract:`): it comes only
// with the first release of a line, and it names the release that stopped needing what goes,
// which is the first release of the line before at the latest. Within a line every migration
// only adds. What the check cannot read, a block whose statements are built as it runs, a
// function's body, a statement it does not know, is refused until either mark answers for it.
//
// What a release adds is its own: a table it makes may be changed by its later statements, and a
// constraint over nothing but the columns it adds to an older table binds no release before,
// which leaves each of them empty or at its default, where the row it writes so passes: a check
// is worked out for that row (sql-conditions.mjs), and one the row fails is as a column that
// must be filled. A unique index is such an addition where one of its columns is empty there.
// A foreign key binds the table it points to: a release before deletes with no word of a key it
// does not know, so the key says `on delete cascade` or `set null`, or a mark says why no
// release before deletes such a row.
//
// The check reads statements, split where the migrator splits them, and not what a statement it
// passes computes: a function called inside an INSERT, a default or a RAISE is not followed. Nor
// does it know a column's type: an index over a text that can be longer than an index holds
// fails the write of a long one, which the move of an installation tries (deploy/README.md).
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
  ANY,
  defaultOf,
  NAME,
  PART,
  partOf,
  passes,
  SOME,
  spell,
  tableOf,
  Unreadable,
  unspell,
  valueOfCondition,
  // biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
} from "./sql-conditions.mjs";

const FOLDERS = ["apps/console/migrations", "apps/console/drizzle-control"];
const RECORD = "scripts/migrations-baseline.json";
const PACKAGE = "packages/console/package.json";
const CHANGELOG = "packages/console/CHANGELOG.md";
const CHANGESETS = ".changeset";
/** Where the migrator cuts a file into what it sends, wherever the words stand (drizzle-orm). */
const BREAKPOINT = "--> statement-breakpoint";
/** A reason is a sentence, not a word that waves the check through. */
const LEAST_REASON = 20;
const LEAST_WORDS = 4;

const takes = (what) => ({ what, kind: "takes" });
const rows = (what) => ({ what, kind: "rows" });
const unread = (what) => ({ what, kind: "unread" });

/** Where a text between dollar marks begins at `at`, as its opening mark, or nothing. */
function dollarMark(sql, at) {
  if (at > 0 && /[\w$]/.test(sql[at - 1])) {
    return undefined;
  }
  return /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(at, at + 66))?.[0];
}

/** Where what begins at `at` ends, given what closes it; a doubled closing letter stands for one, and `guarded` lets a backslash guard what follows. */
function quoteEnd(sql, at, quote, guarded) {
  let to = at + 1;
  while (to < sql.length) {
    if (guarded && sql[to] === "\\") {
      to += 2;
    } else if (sql[to] === quote && sql[to + 1] === quote) {
      to += 2;
    } else if (sql[to] === quote) {
      return { to: to + 1, closed: true };
    } else {
      to += 1;
    }
  }
  return { to: sql.length, closed: false };
}

/** Where the block comment at `at` ends. Block comments nest: one ends where as many were closed as were opened. */
function commentEnd(sql, at) {
  let depth = 0;
  let to = at;
  while (to < sql.length) {
    if (sql.startsWith("/*", to)) {
      depth += 1;
      to += 2;
    } else if (sql.startsWith("*/", to)) {
      depth -= 1;
      to += 2;
      if (depth === 0) {
        return { to, closed: true };
      }
    } else {
      to += 1;
    }
  }
  return { to: sql.length, closed: false };
}

/**
 * What stands at `at`: a comment, a text, a name, a text between dollar marks, a semicolon or a
 * letter of the statement, with where it ends, what it leaves in the statement's text and what
 * it leaves open where the text ends inside it.
 */
function pieceAt(sql, at) {
  const two = sql.slice(at, at + 2);
  if (two === "--") {
    const stop = sql.indexOf("\n", at);
    const to = stop < 0 ? sql.length : stop;
    return { to, comment: sql.slice(at + 2, to) };
  }
  if (two === "/*") {
    const { to, closed } = commentEnd(sql, at);
    return closed
      ? { to, comment: sql.slice(at + 2, to - 2) }
      : { to, kept: " ", open: "a comment" };
  }
  if (sql[at] === "'") {
    // Behind an E a backslash guards what follows, a quote among it.
    const guarded = /(?:^|[^\w$])[eE]$/.test(sql.slice(Math.max(0, at - 2), at));
    const { to, closed } = quoteEnd(sql, at, "'", guarded);
    // What it says is kept as a name is, under a spelling nothing in which reads as SQL.
    const said = guarded
      ? ""
      : spell(sql.slice(at + 1, closed ? to - 1 : to).replaceAll("''", "'"));
    return { to, kept: said === "" ? "''" : `'t_${said}'`, ...(closed ? {} : { open: "a text" }) };
  }
  if (sql[at] === '"') {
    const { to, closed } = quoteEnd(sql, at, '"', false);
    const name = sql.slice(at + 1, closed ? to - 1 : to).replaceAll('""', '"');
    return { to, kept: `"q_${spell(name)}"`, ...(closed ? {} : { open: "a name" }) };
  }
  const mark = sql[at] === "$" ? dollarMark(sql, at) : undefined;
  if (mark !== undefined) {
    const stop = sql.indexOf(mark, at + mark.length);
    return stop < 0
      ? { to: sql.length, kept: "''", open: "a text between dollar marks" }
      : { to: stop + mark.length, kept: "''", body: sql.slice(at + mark.length, stop) };
  }
  return sql[at] === ";" ? { to: at + 1, ends: true } : { to: at + 1, kept: sql[at] };
}

/**
 * The statements of a migration: each with its text, the line it begins on, the comments that
 * stand before it or in it, and the texts between dollar marks it holds. The comments are taken
 * out, and a quoted text or name keeps its place under a spelling no word of SQL has, so that
 * nothing in either reads as SQL. The file is cut first where the migrator cuts it,
 * at every `--> statement-breakpoint` wherever it stands, and a statement ends there or at its
 * semicolon. A comment on the line a statement ended on stands for nothing: it is no answer for
 * the next. `open` says what did not end, a comment, a text or a name, where a cut or the file
 * ends inside one.
 */
export function statementsOf(sql) {
  const statements = [];
  let comments = [];
  let line = 1;
  let endedOn = 0;
  for (const cut of sql.split(BREAKPOINT)) {
    let text = "";
    let bodies = [];
    let open;
    let begins;
    const end = () => {
      if (text.trim() !== "" || open !== undefined) {
        const said = { text: text.replace(/\s+/g, " ").trim(), line: begins ?? line };
        statements.push({ ...said, comments, bodies, ...(open === undefined ? {} : { open }) });
        comments = [];
        bodies = [];
        endedOn = line;
      }
      text = "";
      begins = undefined;
      open = undefined;
    };
    let at = 0;
    while (at < cut.length) {
      const piece = pieceAt(cut, at);
      // A comment behind the semicolon of the statement before, on its line, is nobody's answer.
      if (piece.comment !== undefined && !(text.trim() === "" && line === endedOn)) {
        comments.push(piece.comment.trim());
      }
      if (piece.kept !== undefined) {
        if (piece.kept.trim() !== "") {
          begins ??= line;
        }
        text += piece.kept;
      }
      if (piece.body !== undefined) {
        bodies.push(piece.body);
      }
      open = piece.open ?? open;
      if (piece.ends) {
        end();
      }
      line += cut.slice(at, piece.to).split("\n").length - 1;
      at = piece.to;
    }
    end();
  }
  return statements;
}

/** A statement's words as they were written, for a line that says which one is meant. */
const shown = (text) =>
  text
    .replace(/"q_(\w*)"/g, (_all, spelled) => `"${unspell(spelled)}"`)
    .replace(/'t_(\w*)'/g, (_all, spelled) => `'${unspell(spelled)}'`);

/** The first words of a statement, for a line that says which one is meant. */
const headOf = (text, words = 2) =>
  shown(text.split(/\s+/).slice(0, words).join(" ")).toUpperCase();

/**
 * What a release has made so far, which is its own to change: the tables it made, each with the
 * columns that must be filled (`musts`), whether its rows go with those of another table
 * (`goes`) and whether a key onto it holds them (`held`); and the columns it added to a table a
 * release before has, each with what it holds in a row written without it (`holds`), whether it
 * must be filled (`must`) and whether a constraint or a unique index was laid on it (`bound`).
 */
export const nothingYet = () => ({ tables: new Map(), columns: new Map() });

/** What stands between the bracket at `at` and the one that closes it, and where that one ends; nothing where none closes it. */
function groupAt(text, at) {
  let depth = 0;
  for (let to = at; to < text.length; to += 1) {
    if (text[to] === "(") {
      depth += 1;
    } else if (text[to] === ")") {
      depth -= 1;
      if (depth === 0) {
        return { inside: text.slice(at + 1, to), end: to + 1 };
      }
    }
  }
  return undefined;
}

/** A text without what stands between its brackets, where a word may be of a condition and not of what is defined. */
function outside(text) {
  let kept = "";
  let depth = 0;
  for (const letter of text) {
    depth -= letter === ")" ? 1 : 0;
    kept += depth === 0 ? letter : "";
    depth += letter === "(" ? 1 : 0;
  }
  return kept;
}

/** The parts of a list, which commas part where no bracket of either kind is open. */
function partsOf(text) {
  const parts = [];
  let depth = 0;
  let from = 0;
  for (let at = 0; at < text.length; at += 1) {
    if (text[at] === "(" || text[at] === "[") {
      depth += 1;
    } else if (text[at] === ")" || text[at] === "]") {
      depth -= 1;
    } else if (text[at] === "," && depth === 0) {
      parts.push(text.slice(from, at).trim());
      from = at + 1;
    }
  }
  parts.push(text.slice(from).trim());
  return parts.filter((part) => part !== "");
}

const MUST = /\bNOT\s+NULL\b|\bPRIMARY\s+KEY\b/i;
const OVER_OLD = takes("adds a constraint over what a release before writes");

/** Thrown where a condition names what a release before writes, or what the check does not know. */
class NamesOther extends Error {}

/**
 * What a condition over a table a release before has takes from that release. One that names a
 * column the release has may refuse what it writes there. One over nothing but the columns
 * added since is worked out for the row the release writes, which leaves each of them empty or
 * at its default: PostgreSQL refuses the row where the condition is false of it, whether the
 * constraint is `NOT VALID` or not.
 */
function takenByCondition(condition, table, columns) {
  const bound = [];
  const holds = (name) => {
    const parts = name.split(".");
    const column = columns.get(partOf(parts.at(-1)));
    if (
      column === undefined ||
      (parts.length > 1 && tableOf(parts.slice(0, -1).join(".")) !== table)
    ) {
      throw new NamesOther(name);
    }
    bound.push(column);
    return column.holds;
  };
  let value;
  try {
    value = valueOfCondition(condition, holds);
  } catch (error) {
    if (error instanceof NamesOther) {
      return [OVER_OLD];
    }
    if (!(error instanceof Unreadable)) {
      throw error;
    }
    value = ANY;
  }
  for (const column of bound) {
    column.bound = true;
  }
  if (passes(value)) {
    return [];
  }
  return value === false
    ? [
        takes(
          "adds a check that the row of a release before fails, which leaves the new column empty or at its default",
        ),
      ]
    : [
        unread(
          "adds a check, and cannot tell that the row of a release before passes it, which leaves the new column empty or at its default",
        ),
      ];
}

/**
 * What a foreign key takes from a release that runs beside it: a row of the table it points to
 * can no longer be deleted while a row points there, unless the key says that the row goes too
 * (`cascade`) or lets go (`set null`), and a release before deletes with no word of a key it
 * does not know. `mustOf` answers whether a column of the key must be filled, `keys` are its
 * columns. A table the release made is held to it where its own rows go with those of another.
 * The same goes for a change of what the key points to, where that is no id.
 */
function takenByKey(rest, from, keys, mustOf, made) {
  const onto = new RegExp(String.raw`\bREFERENCES\s+(${NAME})`, "i").exec(rest);
  if (onto === null) {
    return [unread("adds a foreign key the check cannot read")];
  }
  const rule = /\bON\s+DELETE\s+(CASCADE|SET\s+NULL)\b\s*(\([^)]*\))?/i.exec(rest);
  const target = tableOf(onto[1]);
  const own = made.tables.get(from);
  const parent = made.tables.get(target);
  const found = [];
  // An id is never given anew; any other column a release before has, it may change.
  const names = /^\s*\(([^)]*)\)/.exec(rest.slice(onto.index + onto[0].length))?.[1] ?? "id";
  if (
    parent === undefined &&
    partsOf(names).some((name) => partOf(name) !== "id") &&
    !/\bON\s+UPDATE\s+CASCADE\b/i.test(rest)
  ) {
    found.push(PINS);
  }
  if (rule === null) {
    if (parent === undefined || parent.goes) {
      found.push(HOLDS);
    } else {
      parent.held = true;
    }
  } else if (/^SET/i.test(rule[1])) {
    const lets = rule[2] === undefined ? keys : partsOf(rule[2].slice(1, -1)).map(partOf);
    if (lets.some(mustOf)) {
      found.push(
        unread(
          "adds a foreign key that lets go with ON DELETE set null over a column that must be filled, which stops the delete it is there for",
        ),
      );
    }
  } else if (own !== undefined && target !== from) {
    own.goes = true;
    if (own.held) {
      own.held = false;
      found.push(HOLDS);
    }
  }
  return found;
}

const PINS = unread(
  "adds a foreign key that keeps a release before from changing what it points to: point it at an id, or say ON UPDATE cascade",
);
const HOLDS = unread(
  "adds a foreign key that keeps a release before from deleting what it points to: say ON DELETE cascade or set null",
);

/** What a constraint added to a table a release before has takes from that release. */
function takenByConstraint(kind, rest, table, made) {
  const columns = made.columns.get(table) ?? new Map();
  const group = rest.trimStart().startsWith("(") ? groupAt(rest, rest.indexOf("(")) : undefined;
  if (group === undefined) {
    return [OVER_OLD];
  }
  const after = rest.slice(group.end).trim();
  if (/^CHECK$/i.test(kind)) {
    return /^(?:(?:NOT\s+VALID|NO\s+INHERIT)\s*)*$/i.test(after)
      ? takenByCondition(group.inside, table, columns)
      : [OVER_OLD];
  }
  const named = partsOf(group.inside);
  if (!named.every((name) => new RegExp(`^${PART}$`).test(name))) {
    return [OVER_OLD];
  }
  const keys = named.map(partOf);
  // Nothing equals nothing, and nothing points nowhere: a row with one of the columns empty is
  // unlike every other and is asked for no parent. A release before leaves them so.
  const free = keys.some((key) => columns.get(key)?.holds === null);
  for (const key of keys) {
    const column = columns.get(key);
    if (column !== undefined) {
      column.bound = true;
    }
  }
  if (/^FOREIGN/i.test(kind)) {
    // The release before changes a column it has, in a row the later release gave a key.
    return free && keys.every((key) => columns.has(key)) && /^REFERENCES\b/i.test(after)
      ? takenByKey(after, table, keys, (key) => columns.get(key)?.must === true, made)
      : [OVER_OLD];
  }
  return /^UNIQUE$/i.test(kind) && after === "" && free ? [] : [OVER_OLD];
}

/** What adding one column to a table a release before has takes from that release, written down in `made`. */
function takenByColumn(added, table, made, record) {
  const [, maybe, name, rest = ""] = added;
  // What a row is set to when its parent goes is no default of the column.
  const column = rest.replace(/\bON\s+(?:DELETE|UPDATE)\s+SET\s+(?:DEFAULT|NULL)\b/gi, " ");
  const must = MUST.test(outside(column));
  const worked = /\bGENERATED\b.*?\bAS\s*\(/i.test(column);
  const counted =
    (/\bGENERATED\b/i.test(column) && !worked) || /\b(?:small|big)?serial\b/i.test(column);
  const preset = /\bDEFAULT\b(?!\s+NULL\b)/i.test(column);
  const found = [];
  if (must && !(preset || counted || worked)) {
    found.push(takes("adds a column that must be filled and has no default"));
  }
  if (worked) {
    found.push(
      unread(
        "adds a column worked out of what a release before writes, which fails its write where that fails",
      ),
    );
  }
  const same = preset && !/\bDEFAULT\s+[\w".]+\s*\(/i.test(column);
  if (/\bUNIQUE\b|\bPRIMARY\s+KEY\b/i.test(column) && same) {
    found.push(
      takes("adds a column that must differ from row to row and gives every row the same"),
    );
  }
  const columns = new Map(made.columns.get(table) ?? []);
  const given = counted ? SOME : worked ? ANY : defaultOf(column);
  const held = {
    holds: given === ANY && must ? SOME : given,
    must,
    bound: /\bUNIQUE\b|\bPRIMARY\s+KEY\b|\bREFERENCES\b|\bCHECK\b/i.test(column),
  };
  columns.set(partOf(name), held);
  const check = /\bCHECK\s*\(/i.exec(column);
  if (check !== null) {
    const group = groupAt(column, check.index + check[0].length - 1);
    found.push(
      ...(group === undefined ? [OVER_OLD] : takenByCondition(group.inside, table, columns)),
    );
  }
  if (/\bREFERENCES\b/i.test(column)) {
    found.push(
      ...(held.holds === null
        ? takenByKey(rest, table, [partOf(name)], () => must, made)
        : [takes("adds a column that points to another table and gives every row the same")]),
    );
  }
  // A column that may have been there is no column this release added.
  if (record && maybe === undefined) {
    made.columns.set(table, columns);
  }
  return found;
}

/**
 * What the keys of a table the release made take from a release before, and what the table is
 * from then on: `parts` are the parts of its definition, a column or a constraint each.
 */
function takenByOwnParts(parts, table, made) {
  const own = made.tables.get(table) ?? { musts: new Set(), goes: false, held: false };
  const found = [];
  for (const part of parts) {
    const key = new RegExp(
      String.raw`^(?:CONSTRAINT\s+${PART}\s+)?(FOREIGN|PRIMARY)\s+KEY\s*(?=\()`,
      "i",
    ).exec(part);
    if (key !== null) {
      const group = groupAt(part, key[0].length);
      const keys = partsOf(group?.inside ?? "").map(partOf);
      if (/^PRIMARY$/i.test(key[1])) {
        for (const one of keys) {
          own.musts.add(one);
        }
      } else {
        const rest = part.slice(group?.end ?? part.length);
        found.push(...takenByKey(rest, table, keys, (one) => own.musts.has(one), made));
      }
      continue;
    }
    const column = new RegExp(
      String.raw`^(?!(?:CONSTRAINT|CHECK|UNIQUE|EXCLUDE|LIKE)\b)(${PART})\s+(.*)$`,
      "is",
    ).exec(part);
    if (column === null) {
      continue;
    }
    if (MUST.test(outside(column[2]))) {
      own.musts.add(partOf(column[1]));
    }
    if (/\bREFERENCES\b/i.test(column[2])) {
      found.push(
        ...takenByKey(column[2], table, [partOf(column[1])], (one) => own.musts.has(one), made),
      );
    }
  }
  return found;
}

/** What an action on a table the release made takes: nothing but what a key of it holds elsewhere. */
function takenByOwnAction(action, table, made) {
  const added = /^ADD\s+(?:COLUMN\s+)?(?:IF\s+NOT\s+EXISTS\s+)?(.*)$/is.exec(action);
  return added === null ? [] : takenByOwnParts([added[1]], table, made);
}

/** What changing one column of a table a release before has takes from that release. */
function takenByChange(name, change, table, made) {
  const known = made.columns.get(table)?.get(partOf(name));
  if (/^SET\s+DEFAULT\b/i.test(change)) {
    if (known === undefined) {
      return [unread("changes what a column holds where a release before leaves it out")];
    }
    // The rows before it hold what they held, and those after it the default.
    known.holds = ANY;
    return known.bound
      ? [unread("gives a column a default behind a constraint or a unique index it was laid under")]
      : [];
  }
  if (/^DROP\s+NOT\s+NULL\b/i.test(change)) {
    if (known === undefined) {
      return [unread("lets a column be empty that every release before reads as filled")];
    }
    known.must = false;
    return [];
  }
  if (/^SET\s+NOT\s+NULL\b/i.test(change)) {
    return [takes("makes a column one that must be filled")];
  }
  if (/^DROP\s+DEFAULT\b/i.test(change)) {
    return [takes("takes the default from a column")];
  }
  if (/^(?:SET\s+DATA\s+)?TYPE\b/i.test(change)) {
    return [takes("changes the type of a column")];
  }
  return [takes(`changes how a column is kept (${headOf(change, 3)})`)];
}

/** What one action of an `ALTER TABLE` takes from a release that has the table. */
function takenByAction(action, table, made, record) {
  const constraint = new RegExp(
    String.raw`^ADD\s+(?:CONSTRAINT\s+${PART}\s+)?(CHECK|FOREIGN\s+KEY|UNIQUE|PRIMARY\s+KEY|EXCLUDE)\b(.*)$`,
    "is",
  ).exec(action);
  if (constraint !== null) {
    return takenByConstraint(constraint[1], constraint[2], table, made);
  }
  if (/^ADD\s+CONSTRAINT\b/i.test(action)) {
    return [OVER_OLD];
  }
  const added = new RegExp(
    String.raw`^ADD\s+(?:COLUMN\s+)?(IF\s+NOT\s+EXISTS\s+)?(${PART})(?:\s+(.*))?$`,
    "is",
  ).exec(action);
  if (added !== null) {
    return takenByColumn(added, table, made, record);
  }
  const column = new RegExp(String.raw`^ALTER\s+(?:COLUMN\s+)?(${PART})\s+(.*)$`, "is").exec(
    action,
  );
  if (column !== null) {
    return takenByChange(column[1], column[2], table, made);
  }
  if (/^DROP\s+CONSTRAINT\b/i.test(action)) {
    return [takes("drops a constraint")];
  }
  if (/^DROP\b/i.test(action)) {
    return [takes("drops a column")];
  }
  if (/^RENAME\b/i.test(action)) {
    return [takes("names a table, a column or a constraint anew")];
  }
  if (/^SET\s+SCHEMA\b/i.test(action)) {
    return [takes("moves a table to another schema")];
  }
  return [unread(`changes a table in a way the check does not know (${headOf(action, 3)})`)];
}

/** What a query inside a statement takes, wherever in it the words stand: rows deleted, rows changed. */
function takenByQuery(text) {
  // What a row is set to when its parent goes, and a row held for an update, change no row.
  const does = text.replace(/\bON\s+(?:DELETE|UPDATE)\b|\bFOR\s+(?:NO\s+KEY\s+)?UPDATE\b/gi, " ");
  return [
    ...(/\b(?:DELETE|TRUNCATE)\b/i.test(does) ? [takes("deletes rows")] : []),
    ...(/\b(?:UPDATE|MERGE)\b/i.test(does) ? [rows("changes rows")] : []),
  ];
}

/** What a block between dollar marks does, statement by statement, behind the words of its language. */
function takenByBody(body, made) {
  const found = [];
  for (const inner of statementsOf(body)) {
    if (inner.open !== undefined) {
      found.push(unread(`holds ${inner.open} that does not end`));
      continue;
    }
    let text = inner.text;
    for (;;) {
      const lead =
        /^(?:BEGIN\b|ELSE\b|EXCEPTION\s+WHEN\s+[\w\s]+?\s+THEN\b|(?:IF|ELSIF)\s+(.+?)\s+THEN\b)\s*/is.exec(
          text,
        );
      if (lead === null) {
        break;
      }
      if (lead[1]?.includes("(")) {
        found.push(unread("decides by a question the check does not read"));
      }
      text = text.slice(lead[0].length);
    }
    if (text === "" || /^(?:END(?:\s+IF)?|NULL|RETURN|RAISE\b.*)$/is.test(text)) {
      continue;
    }
    // What a block makes it may not have made: nothing in it is written down as the release's own.
    found.push(...takenBy(text, { made, bodies: inner.bodies, record: false }));
  }
  return found;
}

/** What an `ALTER` of anything but a table takes. */
function takenByAlter(text) {
  if (new RegExp(String.raw`^ALTER\s+TYPE\s+${NAME}\s+ADD\s+VALUE\b`, "i").test(text)) {
    return [];
  }
  if (/^ALTER\s+TYPE\b/i.test(text)) {
    return [takes("changes a type a release before has")];
  }
  if (/\bRENAME\b/i.test(text)) {
    return [takes(`names what a release before has anew (${headOf(text)})`)];
  }
  if (/\bSET\s+SCHEMA\b/i.test(text)) {
    return [takes(`moves what a release before has to another schema (${headOf(text)})`)];
  }
  return [unread(`is no statement the check knows to only add (${headOf(text)})`)];
}

/** What an index may call and fail no write by: each answers for whatever text it is given. */
const NEVER_FAIL =
  /^(?:char_length|character_length|coalesce|jsonb_typeof|length|lower|md5|octet_length|upper)$/i;

/** Whether what an index works out may fail for a value it is given: a type made of another, a division, a function not known here. */
function mayFail(text) {
  const plain = text
    .replace(/::\s*(?:text|varchar|jsonb?)\b/gi, " ")
    .replace(/\bWITH\s*\(.*$/i, " ");
  const calls = [...plain.matchAll(new RegExp(String.raw`(${NAME})\s*\(`, "g"))].map(
    (found) => found[1],
  );
  return (
    /::|[/%]|\bCAST\b/i.test(plain) ||
    calls.some(
      (name) => !NEVER_FAIL.test(name) && !/^(?:and|any|in|include|is|not|or|where)$/i.test(name),
    )
  );
}

/** What a `CREATE` takes: nothing where it makes what was not there, and holds no query that does. */
function takenByCreate(text, made, record) {
  const table = new RegExp(
    String.raw`^CREATE\s+(?:UNLOGGED\s+)?TABLE\s+(IF\s+NOT\s+EXISTS\s+)?(${NAME})`,
    "i",
  ).exec(text);
  if (table !== null) {
    if (/\b(?:INHERITS|PARTITION\s+OF)\b/i.test(text)) {
      return [unread("makes a table that is part of another")];
    }
    const name = tableOf(table[2]);
    // A table that may have been there is no table this release made.
    if (record && table[1] === undefined) {
      made.tables.set(name, { musts: new Set(), goes: false, held: false });
    }
    const parts = partsOf(
      /^\s*\(/.test(text.slice(table[0].length))
        ? (groupAt(text, text.indexOf("(", table[0].length))?.inside ?? "")
        : "",
    );
    return [...takenByOwnParts(parts, name, made), ...takenByQuery(text)];
  }
  const index = new RegExp(
    String.raw`^CREATE\s+(UNIQUE\s+)?INDEX\s+(?:CONCURRENTLY\s+)?(?:IF\s+NOT\s+EXISTS\s+)?(?:(?!ON\b)${PART}\s+)?ON\s+(?:ONLY\s+)?(${NAME})\s*(?:USING\s+\w+\s*)?(?=\()`,
    "i",
  ).exec(text);
  if (index !== null) {
    const on = tableOf(index[2]);
    if (made.tables.has(on)) {
      return [];
    }
    const columns = made.columns.get(on) ?? new Map();
    const keys = partsOf(groupAt(text, index[0].length)?.inside ?? "");
    const failing = mayFail(text.slice(index[0].length))
      ? [
          unread(
            "adds an index that works something out of what a release before writes, which fails its write where that fails",
          ),
        ]
      : [];
    if (index[1] === undefined) {
      return failing;
    }
    // Nothing equals nothing: a row with one of the index's columns empty is unlike every other.
    const free =
      !/\bNULLS\s+NOT\s+DISTINCT\b/i.test(text) &&
      keys.some((key) => {
        const column = new RegExp(String.raw`^(${PART})(?:\s+[\w\s]+)?$`).exec(key);
        const known = column === null ? undefined : columns.get(partOf(column[1]));
        if (known?.holds !== null) {
          return false;
        }
        known.bound = true;
        return true;
      });
    return free ? failing : [takes("adds a unique index over what a release before writes")];
  }
  if (/^CREATE\s+(?:MATERIALIZED\s+)?VIEW\b/i.test(text)) {
    return takenByQuery(text);
  }
  if (/^CREATE\s+(?:SCHEMA|TYPE|SEQUENCE|EXTENSION|DOMAIN|COLLATION)\b/i.test(text)) {
    return [];
  }
  return [unread(`is no statement the check knows to only add (${headOf(text)})`)];
}

/**
 * What a statement takes from a release that runs on the database, each with its kind: `takes`
 * for what goes or binds, `rows` for rows changed, `unread` for what the check cannot read.
 * Nothing for a statement it knows to only add. `made` is what the release has made so far,
 * which the statement adds to unless `record` says not to; `bodies` are the texts between dollar
 * marks the statement holds.
 */
export function takenBy(text, { made = nothingYet(), bodies = [], record = true } = {}) {
  if (/^DO\b/i.test(text)) {
    const plain = /^DO\s+(?:LANGUAGE\s+plpgsql\s+)?''(?:\s+LANGUAGE\s+plpgsql)?$/i.test(text);
    return plain && bodies.length === 1
      ? takenByBody(bodies[0], made)
      : [unread("runs a block the check cannot read")];
  }
  if (bodies.length > 0) {
    return [unread(`holds a body the check does not read (${headOf(text)})`)];
  }
  if (/^CREATE\b/i.test(text)) {
    return takenByCreate(text, made, record);
  }
  const table = new RegExp(
    String.raw`^ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(${NAME})\s*\*?\s+(.+)$`,
    "is",
  ).exec(text);
  if (table !== null) {
    const on = tableOf(table[1]);
    return partsOf(table[2]).flatMap((action) =>
      made.tables.has(on)
        ? takenByOwnAction(action, on, made)
        : takenByAction(action, on, made, record),
    );
  }
  if (/^ALTER\b/i.test(text)) {
    return takenByAlter(text);
  }
  if (/^DROP\s+TABLE\b/i.test(text)) {
    return [takes("drops a table")];
  }
  if (/^DROP\b/i.test(text)) {
    return [takes(`drops what a release before may use (${headOf(text)})`)];
  }
  if (/^TRUNCATE\b/i.test(text)) {
    return [takes("empties a table")];
  }
  if (/^DELETE\b/i.test(text)) {
    return [takes("deletes rows")];
  }
  if (/^(?:UPDATE|INSERT|MERGE)\b/i.test(text)) {
    return takenByQuery(text);
  }
  if (/^WITH\b/i.test(text)) {
    const found = takenByQuery(text);
    return found.length > 0 || /\bINSERT\b/i.test(text)
      ? found
      : [unread("calls what the check does not read (WITH ... SELECT)")];
  }
  if (/^(?:GRANT|COMMENT\s+ON)\b/i.test(text)) {
    return [];
  }
  if (/^REVOKE\b/i.test(text)) {
    return [takes("takes a right away")];
  }
  if (/^SELECT\b/i.test(text)) {
    return [unread("calls what the check does not read (SELECT)")];
  }
  return [unread(`is no statement the check knows to only add (${headOf(text)})`)];
}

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
    const mark = /^(backfill|contract):(.*)$/is.exec(comment);
    if (mark !== null) {
      last = mark[1].toLowerCase();
      said[last] = mark[2].trim();
    } else if (last !== undefined) {
      said[last] += ` ${comment}`;
    }
  }
  const answers = {};
  if (said.backfill !== undefined) {
    answers.backfill = sentence(said.backfill)
      ? {}
      : { fault: 'says "backfill:" and no reason beside it' };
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
 * the release made before this migration, written on as this one is read.
 */
export function readingOf(sql, { made = nothingYet(), release, before, known } = {}) {
  const findings = [];
  const answered = { backfill: 0, contract: 0 };
  const statements = statementsOf(sql);
  for (const { text, line, comments, bodies, open } of statements) {
    const taken =
      open === undefined
        ? takenBy(text, { made, bodies })
        : [unread(`holds ${open} that does not end`)];
    if (taken.length === 0) {
      continue;
    }
    const answers = answersOf(comments);
    for (const { what, kind } of taken) {
      const marks = { rows: ["backfill"], takes: ["contract"], unread: ["contract", "backfill"] };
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
 * has what the other has not, since a file the journal does not name never runs.
 */
export function orderOf(entries, there) {
  const files = [...entries]
    .sort((one, other) => one.idx - other.idx)
    .map(({ tag }) => `${tag}.sql`);
  const stray = there.find((file) => !files.includes(file));
  if (stray !== undefined) {
    return { error: `holds ${stray}, which its journal does not name: it never runs` };
  }
  const gone = files.find((file) => !there.includes(file));
  return gone === undefined ? { files } : { error: `has no ${gone}, which its journal names` };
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
  const found = [];
  const answered = { backfill: 0, contract: 0 };
  let statements = 0;
  for (const { path, folder, release, before } of read) {
    const whose = `${folder} ${release}`;
    made.set(whose, made.get(whose) ?? nothingYet());
    const reading = readingOf(readFileSync(path, "utf8"), {
      made: made.get(whose),
      release,
      before,
      known,
    });
    found.push(...reading.findings.map(({ line, what }) => `${path}:${line} ${what}`));
    answered.backfill += reading.answered.backfill;
    answered.contract += reading.answered.contract;
    statements += reading.statements;
  }
  if (found.length > 0) {
    fail(
      `a migration takes nothing from a release that may run on the database it leaves (deploy/README.md, "Rollout contract"). Each of these answers for itself in a comment above its statement, or goes:\n  ${found.join("\n  ")}\nA statement that changes rows says why the release before runs on them: "-- backfill: <reason>". One that takes something away, or binds what a release before writes, comes with the first release of a line and names the release that stopped needing it: "-- contract: since <release>, <reason>".`,
    );
    return;
  }
  say(
    `${read.length} ${read.length === 1 ? "file" : "files"} after those of ${written.from}, ${statements} statements read. None drops, renames, retypes or binds what a release before has, takes a right away, changes or deletes rows, or holds what the check cannot read, without answering for it (answered: ${answered.backfill} as a backfill, ${answered.contract} as a break)`,
  );
}

if (import.meta.main) main();
