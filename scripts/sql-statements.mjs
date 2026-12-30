// What a statement of a migration takes from a release that runs on the database it leaves, for
// the check of the migrations (check-migrations.mjs), whose head says what is asked of one. Here
// a file is cut into its statements, and each is read by the forms that are known to be harmless
// to that release, with what the release that is being made has made so far: what no form is
// known for is an answer of its own (`unread`), and nothing is passed over.
import {
  ANY,
  NAME,
  PART,
  partOf,
  passes,
  SOME,
  spell,
  tableOf,
  Unreadable,
  valueOfCondition,
  // biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
} from "./sql-conditions.mjs";
import {
  columnOf,
  fitTogether,
  groupAt,
  indexOf,
  isLittle,
  keyOf,
  mentions,
  namesOf,
  neverFails,
  partsOf,
  shown,
  // biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
} from "./sql-definitions.mjs";

/** Where the migrator cuts a file into what it sends, wherever the words stand (drizzle-orm). */
const BREAKPOINT = "--> statement-breakpoint";

const takes = (what) => ({ what, kind: "takes" });
const rows = (what) => ({ what, kind: "rows" });
export const unread = (what) => ({ what, kind: "unread" });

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

/** The first words of a statement, for a line that says which one is meant. */
const headOf = (text, words = 2) =>
  shown(text.split(/\s+/).slice(0, words).join(" ")).toUpperCase();

/**
 * What a release has made so far, which is its own to change: the names of the `types` it made,
 * and its `tables`, with those of before it adds something to. Of each table: whether the release
 * made it (`own`); its `columns`, of a table of before those the release adds, each with what it
 * holds in a row written without it (`holds`), whether it must be filled (`must`) and whether a
 * constraint or a unique index is on it (`bound`); its `rules`, the conditions laid on its rows,
 * and its `uniques`; the columns another table points to (`pointed`); what the keys of the table
 * do to its rows, as a row they point to goes or changes, each with the columns and the value it
 * gives them (`touched`); whether its rows go with those of another (`goes`), and whether a key
 * onto it holds them (`held`).
 */
export const nothingYet = () => ({ tables: new Map(), types: new Set() });

const newTable = (on, own) => ({
  name: on.split(".").at(-1),
  own,
  columns: new Map(),
  rules: [],
  uniques: [],
  pointed: [],
  touched: [],
  goes: false,
  held: false,
});

/** A table to try something on that is not written down. */
const copyOf = (table) => ({
  ...table,
  columns: new Map([...table.columns].map(([name, column]) => [name, { ...column }])),
  rules: [...table.rules],
  uniques: [...table.uniques],
  pointed: [...table.pointed],
  touched: [...table.touched],
});

const OVER_OLD = takes("adds a constraint over what a release before writes");
const UNIQUE_OVER_OLD = takes("adds a unique index over what a release before writes");
const UNIQUE_UNSURE = unread(
  "adds a unique index over new columns, and cannot tell that the rows of a release before differ there, which leaves each of them empty or at its default",
);
const BESIDE_OLD = unread(
  "adds a unique index or constraint over a column a release before writes beside a new one: that release changes its own column in a row the later one filled, and may meet another row",
);
const PINS = unread(
  "adds a foreign key that keeps a release before from changing what it points to: point it at an id, or say ON UPDATE cascade",
);
const HOLDS = unread(
  "adds a foreign key that keeps a release before from deleting what it points to: say ON DELETE cascade or set null",
);
const TAKES_ALONG = unread(
  "adds a foreign key that deletes rows of a table a release before has as another's row goes (ON DELETE cascade), which that release does not know of: say ON DELETE set null",
);
const GIVES_DEFAULT = unread(
  "adds a foreign key that gives a column its default as the row it points to goes or changes, and cannot tell that the row the default names is there",
);
/** What a key that empties a column, or gives it another value, meets there: the statement of a release before that set it off fails. */
const MEETS = {
  must: "lets a foreign key empty a column that must be filled (ON DELETE set null), which stops the delete of a release before",
  strange:
    "lets a foreign key empty or change a column of a type that may refuse it, which may stop the delete or the change of a release before",
  rule: "lets a foreign key empty or change a column under a condition that may then fail, which stops the delete or the change of a release before",
  unique:
    "lets a foreign key empty or change a column of a unique index in which the row may then meet another, which stops the delete or the change of a release before",
  pointed:
    "lets a foreign key empty or change a column that another key points to, which stops the delete or the change of a release before",
};

/** Whether a condition over a table lets a row be, once a key has given some of its columns a value. */
function stands({ condition, worked }, { columns, value }, table) {
  if (!mentions(condition, [...columns, table.name])) {
    return true;
  }
  if (worked) {
    return false;
  }
  try {
    return passes(
      valueOfCondition(condition, (name) => {
        const column = partOf(name.split(".").at(-1));
        return columns.includes(column) ? value : table.columns.get(column)?.must ? SOME : ANY;
      }),
    );
  } catch (error) {
    if (error instanceof Unreadable) {
      return false;
    }
    throw error;
  }
}

/** What an expression comes to for a row that `holds` answers for, and `ANY` where it cannot be read. */
function cameTo(text, holds) {
  try {
    return valueOfCondition(text, holds);
  } catch (error) {
    if (error instanceof Unreadable) {
      return ANY;
    }
    throw error;
  }
}

/** Whether a unique index keeps a row apart from every other, once a key has given some of its columns a value. */
function apart(index, { columns, value }, table) {
  const any = [...columns, table.name];
  const given = (name) => (columns.includes(partOf(name.split(".").at(-1))) ? value : ANY);
  const asked = index.where !== undefined && mentions(index.where, any);
  if (asked && [false, null].includes(cameTo(index.where, given))) {
    return true;
  }
  const values = index.keys.map(({ name, worked }) =>
    name === undefined ? cameTo(worked, given) : columns.includes(name) ? value : ANY,
  );
  // Nothing equals nothing: a row with one of the keys empty is unlike every other.
  if (!index.alike && values.includes(null)) {
    return true;
  }
  // The other value is one no other row pointed to has, so it is as unlike the others as before.
  return (
    !asked &&
    !index.keys.some(({ name, worked }) =>
      name === undefined ? mentions(worked, any) : value === null && columns.includes(name),
    )
  );
}

/** What a key that touches columns meets, of what stands in the table: `there` holds as much of it as is asked about. */
function metBy(touch, table, there) {
  const named = (names = []) => names.some((name) => touch.columns.includes(name));
  const columns = there.columns ?? new Map();
  const of = (asked) =>
    named([...columns].filter(([, column]) => asked(column)).map(([name]) => name));
  return [
    ...(touch.value === null && of(({ must }) => must) ? [MEETS.must] : []),
    // A value of another type may be longer than one of so many letters takes.
    ...(of(({ strange, type }) => strange || (touch.value === SOME && type?.includes("(")))
      ? [MEETS.strange]
      : []),
    ...((there.rules ?? []).every((rule) => stands(rule, touch, table)) ? [] : [MEETS.rule]),
    ...((there.uniques ?? []).every((index) => apart(index, touch, table)) ? [] : [MEETS.unique]),
    ...(named(there.pointed) ? [MEETS.pointed] : []),
  ].map(unread);
}

/** Writes down what a key does to columns of a table, and answers what that meets there. */
function touching(table, columns, value) {
  const touch = { columns, value };
  table.touched.push(touch);
  return metBy(touch, table, table);
}

/** Writes down more of what stands in a table, and answers what of it a key meets that is there already. */
function standing(table, more) {
  table.rules.push(...(more.rules ?? []));
  table.uniques.push(...(more.uniques ?? []));
  table.pointed.push(...(more.pointed ?? []));
  return table.touched.flatMap((touch) => metBy(touch, table, more));
}

/** Makes columns of a table such as must be filled. */
function filling(table, names) {
  const columns = new Map();
  for (const name of names) {
    const column = table.columns.get(name) ?? { holds: ANY };
    column.must = true;
    table.columns.set(name, column);
    columns.set(name, { must: true });
  }
  return standing(table, { columns });
}

/** Thrown where a condition names what a release before writes, or what the check does not know. */
class NamesOther extends Error {}

/** What a column the release added to a table of before holds in that release's row; throws `NamesOther` for any other. */
const heldIn = (on, table) => (name) => {
  const parts = name.split(".");
  const column = table.columns.get(partOf(parts.at(-1)));
  if (column === undefined || (parts.length > 1 && tableOf(parts.slice(0, -1).join(".")) !== on)) {
    throw new NamesOther(name);
  }
  return column.holds;
};

/** Marks the columns of a table that a text names as such a constraint or a unique index is on. */
function bind(table, text) {
  for (const [name, column] of table.columns) {
    column.bound ||= mentions(text, [name]);
  }
}

/**
 * What a condition over a table a release before has takes from that release. One that names a
 * column the release has may refuse what it writes there. One over nothing but the columns
 * added since is worked out for the row the release writes, which leaves each of them empty or
 * at its default: PostgreSQL refuses the row where the condition is false of it, whether the
 * constraint is `NOT VALID` or not.
 */
function takenByCondition(condition, on, table) {
  let value;
  try {
    value = valueOfCondition(condition, heldIn(on, table));
  } catch (error) {
    if (error instanceof NamesOther) {
      return [OVER_OLD];
    }
    if (!(error instanceof Unreadable)) {
      throw error;
    }
    value = ANY;
  }
  bind(table, condition);
  const met = standing(table, { rules: [{ condition }] });
  if (passes(value)) {
    return met;
  }
  return [
    value === false
      ? takes(
          "adds a check that the row of a release before fails, which leaves the new column empty or at its default",
        )
      : unread(
          "adds a check, and cannot tell that the row of a release before passes it, which leaves the new column empty or at its default",
        ),
    ...met,
  ];
}

/**
 * What a foreign key takes from a release that runs beside it: a row of the table it points to
 * can no longer be deleted while a row points there, unless the key says that the row goes too
 * (`cascade`) or lets go (`set null`), and a release before deletes with no word of a key it
 * does not know. The same goes for a change of what the key points to, where that is no id. What
 * lets go must be able to, whatever else is laid on its columns; a table the release made is held
 * to it where its own rows go with those of another; and the rows of a table a release before has
 * go with nothing it does not know of.
 */
function takenByKey(key, keys, on, table, made) {
  if (key === undefined) {
    return [unread("adds a foreign key the check cannot read")];
  }
  const found = [];
  if (key.odd !== undefined) {
    found.push(
      unread(`adds a foreign key in words the check does not know (${headOf(key.odd, 3)})`),
    );
  }
  const target = made.tables.get(key.target);
  const parent = target?.own ? target : undefined;
  const lets = key.over ?? keys;
  const empty = (names) => names.every((name) => table.columns.get(name)?.holds === null);
  // An id is never given anew; any other column a release before has, it may change.
  if (key.names.length === 0 || key.names.some((name) => name !== "id")) {
    if (key.changed === "cascade") {
      found.push(...touching(table, keys, SOME));
    } else if (key.changed === "set null" || (key.changed === "set default" && empty(keys))) {
      found.push(...touching(table, keys, null));
    } else if (key.changed === "set default") {
      found.push(GIVES_DEFAULT);
    } else if (parent === undefined) {
      found.push(PINS);
    }
  }
  if (key.gone === "set null" || (key.gone === "set default" && empty(lets))) {
    found.push(...touching(table, lets, null));
  } else if (key.gone === "set default") {
    found.push(GIVES_DEFAULT);
  } else if (key.gone === "cascade") {
    if (!table.own) {
      found.push(TAKES_ALONG);
    } else if (key.target !== on) {
      table.goes = true;
      if (table.held) {
        table.held = false;
        found.push(HOLDS);
      }
    }
  } else if (parent === undefined || parent.goes) {
    found.push(HOLDS);
  } else {
    parent.held = true;
  }
  if (parent !== undefined) {
    found.push(...standing(parent, { pointed: key.names }));
  }
  return found;
}

/** The kind of a constraint and what stands behind it, where a part of a table is one and no column. */
const constraintIn = (part) =>
  new RegExp(
    String.raw`^(?:CONSTRAINT\s+${PART}\s+)?(CHECK|FOREIGN\s+KEY|UNIQUE|PRIMARY\s+KEY|EXCLUDE|LIKE|NOT\s+NULL)\b(.*)$`,
    "is",
  ).exec(part) ?? /^(CONSTRAINT)\b(.*)$/is.exec(part);
/** What may stand behind a constraint and say nothing more of the rows it is of. */
const NO_MORE = /^(?:(?:NOT\s+VALID|NO\s+INHERIT|NOT\s+DEFERRABLE|INITIALLY\s+IMMEDIATE)\s*)*$/i;

/** What a constraint added to a table a release before has takes from that release. */
function takenByConstraint(kind, rest, on, table, made) {
  const group = rest.trimStart().startsWith("(") ? groupAt(rest, rest.indexOf("(")) : undefined;
  if (group === undefined) {
    return [OVER_OLD];
  }
  const after = rest.slice(group.end).trim();
  if (/^CHECK$/i.test(kind)) {
    return NO_MORE.test(after) ? takenByCondition(group.inside, on, table) : [OVER_OLD];
  }
  const keys = namesOf(group.inside);
  if (keys === undefined || !/^(?:UNIQUE|FOREIGN\s+KEY)$/i.test(kind)) {
    return [OVER_OLD];
  }
  // Nothing equals nothing, and nothing points nowhere: a row with one of the columns empty is
  // unlike every other and is asked for no parent. A release before leaves them so.
  const free = keys.some((key) => table.columns.get(key)?.holds === null);
  const added = keys.every((key) => table.columns.has(key));
  bind(table, group.inside);
  if (/^FOREIGN/i.test(kind)) {
    // The release before changes a column it has, in a row the later release gave a key.
    return free && added ? takenByKey(keyOf(after), keys, on, table, made) : [OVER_OLD];
  }
  if (!free || !NO_MORE.test(after)) {
    return [OVER_OLD];
  }
  const index = { keys: keys.map((name) => ({ name })), alike: false };
  return [...(added ? [] : [BESIDE_OLD]), ...standing(table, { uniques: [index] })];
}

/** What adding one column to a table a release before has takes from that release. */
function takenByColumn(name, definition, on, table, made) {
  const column = columnOf(definition, made.types);
  const found = [];
  if (column.odd !== undefined) {
    found.push(unread(`adds a column in words the check does not know (${headOf(column.odd, 4)})`));
  }
  if (column.strange !== undefined) {
    found.push(
      unread(
        `adds a column of a type the check does not know, which may refuse to be left empty (${column.strange})`,
      ),
    );
  }
  if (column.must && column.holds === null && column.worked === undefined) {
    found.push(takes("adds a column that must be filled and has no default"));
  }
  if (column.ends) {
    found.push(
      unread(
        "adds a column that numbers the rows in a smallint, whose numbers end at 32767: from then on a release before writes no row",
      ),
    );
  }
  if (column.worked !== undefined) {
    found.push(
      unread(
        "adds a column worked out of what a release before writes, which fails its write where that fails",
      ),
    );
  } else if (column.unique && (column.holds !== null || column.alike) && !column.drawn) {
    found.push(
      typeof column.holds === "symbol"
        ? unread(
            "adds a column that must differ from row to row, and cannot tell that its default does",
          )
        : takes("adds a column that must differ from row to row and gives every row the same"),
    );
  }
  const holds = column.holds === ANY && column.must ? SOME : column.holds;
  const { type, must, strange, unique, alike = false, drawn, key } = column;
  table.columns.set(name, {
    type,
    holds,
    must,
    strange,
    drawn,
    bound: unique || key !== undefined,
  });
  if (unique) {
    found.push(...standing(table, { uniques: [{ keys: [{ name }], alike }] }));
  }
  found.push(...column.checks.flatMap((condition) => takenByCondition(condition, on, table)));
  if (key !== undefined || /\bREFERENCES\b/i.test(column.odd ?? "")) {
    found.push(
      ...(holds === null
        ? takenByKey(key, [name], on, table, made)
        : [takes("adds a column that points to another table and gives every row the same")]),
    );
  }
  return found;
}

const NOT_KNOWN = (words) =>
  unread(`makes a table in words the check does not know (${headOf(words, 3)})`);

/**
 * What a part of a table the release made takes from a release before, a column or a constraint:
 * nothing but what its keys hold or change elsewhere, and whatever the check has no word for.
 */
function takenByOwnPart(part, on, table, made) {
  const constraint = constraintIn(part);
  if (constraint !== null) {
    const [, kind, rest] = constraint;
    const alike = /^\s*NULLS\s+NOT\s+DISTINCT\b/i.test(rest);
    const at = rest.indexOf("(");
    const group =
      alike || rest.trimStart().startsWith("(") ? groupAt(rest, Math.max(at, 0)) : undefined;
    const after = rest.slice(group?.end ?? 0).trim();
    if (group === undefined) {
      return [NOT_KNOWN(part)];
    }
    if (/^CHECK$/i.test(kind) && NO_MORE.test(after)) {
      return standing(table, { rules: [{ condition: group.inside }] });
    }
    const keys = namesOf(group.inside);
    if (keys !== undefined && /^FOREIGN/i.test(kind)) {
      return takenByKey(keyOf(after), keys, on, table, made);
    }
    if (keys !== undefined && /^PRIMARY/i.test(kind) && NO_MORE.test(after)) {
      return filling(table, keys);
    }
    if (keys !== undefined && /^UNIQUE$/i.test(kind) && NO_MORE.test(after)) {
      return standing(table, { uniques: [{ keys: keys.map((name) => ({ name })), alike }] });
    }
    return [NOT_KNOWN(part)];
  }
  const named = new RegExp(String.raw`^(${PART})(?:\s+(.*))?$`, "is").exec(part);
  if (named === null) {
    return [NOT_KNOWN(part)];
  }
  const name = partOf(named[1]);
  const {
    type,
    holds,
    must,
    strange,
    unique,
    alike = false,
    checks,
    worked,
    key,
    odd,
  } = columnOf(named[2] ?? "", made.types);
  table.columns.set(name, { type, holds, must, strange });
  const rules = checks.map((condition) => ({ condition }));
  return [
    ...(odd === undefined ? [] : [NOT_KNOWN(odd)]),
    ...standing(table, {
      rules: worked === undefined ? rules : [...rules, { condition: worked, worked: true }],
      uniques: unique ? [{ keys: [{ name }], alike }] : [],
    }),
    ...(key === undefined ? [] : takenByKey(key, [name], on, table, made)),
  ];
}

/** What an action on a table the release made takes from a release before. */
function takenByOwnAction(action, on, table, made) {
  const added = /^ADD\s+(?:COLUMN\s+)?(?:IF\s+NOT\s+EXISTS\s+)?(.*)$/is.exec(action);
  if (added !== null) {
    return takenByOwnPart(added[1], on, table, made);
  }
  const change = new RegExp(String.raw`^ALTER\s+(?:COLUMN\s+)?(${PART})\s+(.*)$`, "is").exec(
    action,
  );
  if (change !== null) {
    const name = partOf(change[1]);
    const column = table.columns.get(name) ?? { holds: ANY };
    if (/^SET\s+NOT\s+NULL$/i.test(change[2])) {
      return filling(table, [name]);
    }
    if (/^DROP\s+(?:NOT\s+NULL|DEFAULT)$/i.test(change[2])) {
      const kept = /DEFAULT$/i.test(change[2]) ? { holds: null } : { must: false };
      table.columns.set(name, { ...column, ...kept });
      return [];
    }
    if (/^SET\s+DEFAULT\b/i.test(change[2])) {
      table.columns.set(name, { ...column, holds: ANY });
      return [];
    }
    const type = /^(?:SET\s+DATA\s+)?TYPE\s+(.*?)(?:\s+USING\b.*)?$/is.exec(change[2]);
    if (type !== null) {
      const is = columnOf(type[1], made.types);
      table.columns.set(name, { ...column, type: is.type, strange: is.strange });
      return standing(table, { columns: new Map([[name, is]]) });
    }
  }
  const dropped = new RegExp(
    String.raw`^DROP\s+(CONSTRAINT\s+)?(?:COLUMN\s+)?(?:IF\s+EXISTS\s+)?(${PART})(?:\s+(?:CASCADE|RESTRICT))?$`,
    "i",
  ).exec(action);
  if (dropped !== null) {
    // Which constraint a name is of is not known here: what it said is held to still.
    if (dropped[1] === undefined) {
      const name = partOf(dropped[2]);
      table.columns.delete(name);
      table.rules = table.rules.filter(({ condition }) => !mentions(condition, [name]));
    }
    return [];
  }
  return [unread(`changes a table in a way the check does not know (${headOf(action, 3)})`)];
}

/** Whether a default is a value of a type as it stands, one that is no longer or greater than the type takes. */
function isOf(type, value, said) {
  switch (typeof value) {
    case "string":
      return type === "text";
    case "number":
      return (
        Math.abs(value) < 2 ** 15 && /^(?:smallint|integer|int[248]?|bigint|numeric)$/.test(type)
      );
    case "boolean":
      return /^bool(?:ean)?$/.test(type);
    default:
      return (
        value === null ||
        (/^(?:now|clock_timestamp)\(\)$/i.test(said) && /^timestamp/.test(type)) ||
        (/^(?:gen_random_uuid|uuidv[47])\(\)$/i.test(said) && type === "uuid")
      );
  }
}

/** What changing one column of a table a release before has takes from that release. */
function takenByChange(name, change, table) {
  const known = table.columns.get(partOf(name));
  if (/^SET\s+DEFAULT\b/i.test(change)) {
    if (known === undefined) {
      return [unread("changes what a column holds where a release before leaves it out")];
    }
    const given = columnOf(`text ${change.replace(/^SET\s+/i, "")}`);
    const said = change.replace(/^SET\s+DEFAULT\s+/i, "");
    // The rows before it hold what they held, and those after it the default.
    Object.assign(known, { holds: ANY, drawn: false });
    return [
      ...(given.odd === undefined && isOf(known.type, given.given, said)
        ? []
        : [
            unread(
              `gives a column a default, which is tried first as a release before writes, and cannot tell that it is one of its type (${headOf(said, 4)})`,
            ),
          ]),
      ...(known.bound
        ? [
            unread(
              "gives a column a default behind a constraint or a unique index it was laid under",
            ),
          ]
        : []),
    ];
  }
  if (/^DROP\s+NOT\s+NULL\b/i.test(change)) {
    if (known === undefined) {
      return [unread("lets a column be empty that every release before reads as filled")];
    }
    known.must = false;
    return [];
  }
  if (/^SET\s+NOT\s+NULL\b/i.test(change)) {
    // Added in this release, with a default: the row of a release before is filled by it.
    if (known?.holds === null || known === undefined) {
      return [takes("makes a column one that must be filled")];
    }
    known.must = true;
    return known.holds === ANY
      ? [unread("makes a column one that must be filled, and cannot tell that its default does")]
      : [];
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
function takenByAction(action, on, table, made) {
  const constraint = /^ADD\s/i.test(action) ? constraintIn(action.replace(/^ADD\s+/i, "")) : null;
  if (constraint !== null) {
    return takenByConstraint(constraint[1], constraint[2], on, table, made);
  }
  const added = new RegExp(
    String.raw`^ADD\s+(?:COLUMN\s+)?(IF\s+NOT\s+EXISTS\s+)?(${PART})(?:\s+(.*))?$`,
    "is",
  ).exec(action);
  if (added !== null) {
    // A column that may have been there is no column this release added.
    const to = added[1] === undefined ? table : copyOf(table);
    return takenByColumn(partOf(added[2]), added[3] ?? "", on, to, made);
  }
  const column = new RegExp(String.raw`^ALTER\s+(?:COLUMN\s+)?(${PART})\s+(.*)$`, "is").exec(
    action,
  );
  if (column !== null) {
    return takenByChange(column[1], column[2], table);
  }
  if (new RegExp(String.raw`^VALIDATE\s+CONSTRAINT\s+${PART}$`, "i").test(action)) {
    // It asks the rows that are there; the ones that are written were held to it before.
    return [];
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

/** What an `ALTER TABLE` takes, action by action. */
function takenByTable(on, actions, made, record) {
  const there = made.tables.get(on) ?? newTable(on, false);
  const table = record ? there : copyOf(there);
  if (record) {
    made.tables.set(on, table);
  }
  return partsOf(actions).flatMap((action) =>
    table.own ? takenByOwnAction(action, on, table, made) : takenByAction(action, on, table, made),
  );
}

/** What a query may call and do nothing beside answering. */
const ANSWERS = new RegExp(
  `^(?:${[
    "array_agg|avg|btrim|cast|char_length|coalesce|concat|concat_ws|count|date_trunc|encode|extract",
    "gen_random_uuid|generate_series|greatest|jsonb?_agg|jsonb?_array_elements(?:_text)?",
    "jsonb?_build_array|jsonb?_build_object|jsonb?_each(?:_text)?|jsonb?_object_agg|jsonb?_typeof",
    "least|left|length|lower|max|md5|min|now|nullif|num_nonnulls|num_nulls|octet_length|position",
    "replace|right|row_number|sha256|string_agg|substr|substring|sum|to_char|to_jsonb?|trim|unnest",
    "upper|uuidv4|uuidv7",
  ].join("|")})$`,
  "i",
);
/** The words of a query that a bracket follows and that call nothing. */
const OF_A_QUERY =
  /^(?:all|and|any|array|as|by|conflict|distinct|else|except|exists|filter|from|in|intersect|is|join|lateral|like|limit|materialized|not|offset|on|or|over|row|select|some|then|union|using|values|when|where)$/i;

/** What a query inside a statement calls that the check does not know. */
function callsIn(text) {
  const plain = text.replace(
    new RegExp(
      String.raw`\bINSERT\s+INTO\s+${NAME}|\bAS\s+(?!MATERIALIZED\b)${PART}\s*(?=\()`,
      "gi",
    ),
    " ",
  );
  const calls = plain.matchAll(new RegExp(String.raw`(${NAME})\s*\(`, "g"));
  const strange = [...calls].find(([, name]) => !ANSWERS.test(name) && !OF_A_QUERY.test(name));
  return strange === undefined
    ? []
    : [unread(`calls what the check does not read (${shown(strange[1])})`)];
}

/** What a query inside a statement takes, wherever in it the words stand: rows deleted, changed, or added where a release before reads them. */
function takenByQuery(text, made) {
  // What a row is set to when its parent goes, and a row held for an update, change no row.
  const does = text.replace(/\bON\s+(?:DELETE|UPDATE)\b|\bFOR\s+(?:NO\s+KEY\s+)?UPDATE\b/gi, " ");
  const into = [...does.matchAll(new RegExp(String.raw`\bINSERT\s+INTO\s+(${NAME})`, "gi"))];
  return [
    ...(/\b(?:DELETE|TRUNCATE)\b/i.test(does) ? [takes("deletes rows")] : []),
    ...(/\b(?:UPDATE|MERGE)\b/i.test(does) ? [rows("changes rows")] : []),
    ...(into.every(([, name]) => made.tables.get(tableOf(name))?.own)
      ? []
      : [rows("adds rows to a table a release before reads")]),
    ...(into.length > 0 ? callsIn(text) : []),
  ];
}

/** What a block between dollar marks does, statement by statement, behind the words of its language. */
function takenByBody(body, made, schema) {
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
    found.push(...takenBy(text, { made, bodies: inner.bodies, record: false, schema }));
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

/** The words of what an index works out that name no column. */
const NO_COLUMN = /^(?:and|any|array|between|distinct|false|from|in|is|like|not|null|or|true)$/i;

/** Whether everything an index works something out of is a column the release added. */
function overAdded(text, table) {
  const words = text
    .replace(new RegExp(String.raw`::\s*${NAME}`, "g"), " ")
    .matchAll(new RegExp(String.raw`'\w*'|(${NAME})(\s*\()?`, "g"));
  return [...words].every(
    ([, name, called]) =>
      name === undefined ||
      called !== undefined ||
      NO_COLUMN.test(name) ||
      table.columns.has(partOf(name.split(".").at(-1))),
  );
}

/** Whether what an index holds of a table a release before has is of a length it holds, as far as `types`, of that table's columns, says. */
function fits({ method, keys, beside }, table, types) {
  const added = (name) => table.columns.has(name);
  if (method === "gin") {
    return keys.every(({ name, by }) => {
      const type = types.get(name) ?? "";
      return (
        name !== undefined &&
        (added(name) ||
          type === "jsonb" ||
          by === "gin_trgm_ops" ||
          (type.endsWith("[]") && fitTogether([type.slice(0, -2)])))
      );
    });
  }
  const names = [...keys.map(({ name }) => name).filter((name) => name !== undefined), ...beside];
  const worked = keys.filter(({ name, worked }) => name === undefined && !isLittle(worked));
  return (
    method === "hash" ||
    (method === "btree" &&
      worked.every((key) => overAdded(key.worked, table)) &&
      // What is worked out in little is as a number is; what else, as a text of any length.
      fitTogether(
        [
          ...names.filter((name) => !added(name)).map((name) => types.get(name)),
          ...keys
            .filter(({ name }) => name === undefined)
            .flatMap(({ worked: one }) => (isLittle(one) ? ["uuid", "uuid"] : [])),
        ],
        [
          ...names.filter(added).map((name) => table.columns.get(name).type),
          ...worked.map(() => "text"),
        ],
      ))
  );
}

/** What a unique index over a table a release before has takes from that release. */
function takenByUnique(index, on, table) {
  const texts = [...index.keys.map(({ worked }) => worked), index.where].filter(Boolean);
  const all =
    index.keys.every(({ name }) => name === undefined || table.columns.has(name)) &&
    texts.every((text) => overAdded(text, table));
  const held = (text) => {
    try {
      return cameTo(text, heldIn(on, table));
    } catch (error) {
      if (error instanceof NamesOther) {
        return ANY;
      }
      throw error;
    }
  };
  const values = index.keys.map(({ name, worked }) =>
    name === undefined ? held(worked) : (table.columns.get(name)?.holds ?? null),
  );
  const empty = index.keys.some(
    ({ name }, at) => values[at] === null && (name === undefined || table.columns.has(name)),
  );
  // The row of the release before is in no index whose condition it does not meet.
  const out = index.where !== undefined && [false, null].includes(held(index.where));
  if (out || (empty && !index.alike)) {
    return all ? [] : [BESIDE_OLD];
  }
  const drawn = index.keys.some(({ name }) => table.columns.get(name)?.drawn);
  const unsure = all && values.some((value) => typeof value === "symbol");
  return drawn && all ? [] : [unsure ? UNIQUE_UNSURE : UNIQUE_OVER_OLD];
}

/** What an index takes from a release before that has its table, or none of it. */
function takenByIndex(on, unique, definition, made, record, schema) {
  const index = indexOf(definition);
  if (index === undefined) {
    return [unread("adds an index the check cannot read")];
  }
  const odd = index.odd ?? index.keys.find((key) => key.odd !== undefined)?.odd;
  const found =
    odd === undefined
      ? []
      : [unread(`adds an index in words the check does not know (${headOf(odd, 3)})`)];
  const there = made.tables.get(on) ?? newTable(on, false);
  const table = record ? there : copyOf(there);
  const worked = [...index.keys.map((key) => key.worked), index.where].filter(Boolean);
  bind(table, [...index.keys.map(({ name }) => `"q_${name ?? ""}"`), ...worked].join(" "));
  if (!table.own) {
    if (!worked.every(neverFails)) {
      found.push(
        unread(
          "adds an index that works something out of what a release before writes, which fails its write where that fails",
        ),
      );
    } else if (!fits(index, table, schema.get(on) ?? new Map())) {
      found.push(
        unread(
          "adds an index, and cannot tell that it holds whatever a release before writes: a value longer than an index holds fails the write",
        ),
      );
    }
    found.push(...(unique ? takenByUnique(index, on, table) : []));
  }
  return [...found, ...(unique ? standing(table, { uniques: [index] }) : [])];
}

/** What a `CREATE` takes: nothing where it makes what was not there, and holds no query that does. */
function takenByCreate(text, made, record, schema) {
  const table = new RegExp(
    String.raw`^CREATE\s+(?:UNLOGGED\s+)?TABLE\s+(IF\s+NOT\s+EXISTS\s+)?(${NAME})`,
    "i",
  ).exec(text);
  if (table !== null) {
    if (/\b(?:INHERITS|PARTITION\s+OF)\b/i.test(text)) {
      return [unread("makes a table that is part of another")];
    }
    const on = tableOf(table[2]);
    const own = newTable(on, true);
    // A table that may have been there is no table this release made.
    if (record && table[1] === undefined) {
      made.tables.set(on, own);
    }
    const rest = text.slice(table[0].length);
    const group = /^\s*\(/.test(rest) ? groupAt(rest, rest.indexOf("(")) : undefined;
    const found = [
      ...partsOf(group?.inside ?? "").flatMap((part) => takenByOwnPart(part, on, own, made)),
      ...takenByQuery(text, made),
    ];
    const more = rest.slice(group?.end ?? 0).trim();
    return found.length > 0 || (group !== undefined && more === "") ? found : [NOT_KNOWN(more)];
  }
  const index = new RegExp(
    String.raw`^CREATE\s+(UNIQUE\s+)?INDEX\s+(?:CONCURRENTLY\s+)?(?:IF\s+NOT\s+EXISTS\s+)?(?:(?!ON\b)${PART}\s+)?ON\s+(?:ONLY\s+)?(${NAME})\s*(?=\(|USING\b)`,
    "i",
  ).exec(text);
  if (index !== null) {
    const definition = text.slice(index[0].length);
    return takenByIndex(
      tableOf(index[2]),
      index[1] !== undefined,
      definition,
      made,
      record,
      schema,
    );
  }
  if (/^CREATE\s+VIEW\b/i.test(text)) {
    return takenByQuery(text, made);
  }
  if (/^CREATE\s+MATERIALIZED\s+VIEW\b/i.test(text)) {
    return [...takenByQuery(text, made), ...callsIn(text)];
  }
  const type = new RegExp(String.raw`^CREATE\s+TYPE\s+(${NAME})\s+AS\s+ENUM\s*\(`, "i").exec(text);
  if (type !== null && record) {
    made.types.add(tableOf(type[1]));
  }
  if (
    /^CREATE\s+(?:TYPE|SEQUENCE|DOMAIN|COLLATION)\b/i.test(text) ||
    new RegExp(
      String.raw`^CREATE\s+SCHEMA\s+(?:IF\s+NOT\s+EXISTS\s+)?${NAME}(?:\s+AUTHORIZATION\s+${NAME})?$`,
      "i",
    ).test(text)
  ) {
    return [];
  }
  return [unread(`is no statement the check knows to only add (${headOf(text)})`)];
}

/**
 * What a statement takes from a release that runs on the database, each with its kind: `takes`
 * for what goes or binds, `rows` for rows changed or added, `unread` for what the check cannot
 * prove to be harmless, whatever it has no word for among it. Nothing for a statement it knows to
 * only add. `made` is what the release has made so far, which the statement adds to unless
 * `record` says not to; `schema` is the type of every column that is there; `bodies` are the texts
 * between dollar marks the statement holds.
 */
export function takenBy(
  text,
  { made = nothingYet(), bodies = [], record = true, schema = new Map() } = {},
) {
  if (/^DO\b/i.test(text)) {
    const plain = /^DO\s+(?:LANGUAGE\s+plpgsql\s+)?''(?:\s+LANGUAGE\s+plpgsql)?$/i.test(text);
    return plain && bodies.length === 1
      ? takenByBody(bodies[0], made, schema)
      : [unread("runs a block the check cannot read")];
  }
  if (bodies.length > 0) {
    return [unread(`holds a body the check does not read (${headOf(text)})`)];
  }
  if (/^CREATE\b/i.test(text)) {
    return takenByCreate(text, made, record, schema);
  }
  const table = ALTER_TABLE.exec(text);
  if (table !== null) {
    return takenByTable(tableOf(table[1]), table[2], made, record);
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
    return takenByQuery(text, made);
  }
  if (/^WITH\b/i.test(text)) {
    const found = takenByQuery(text, made);
    return found.length > 0 || /\bINSERT\b/i.test(text)
      ? found
      : [unread("calls what the check does not read (WITH ... SELECT)")];
  }
  if (/^(?:GRANT|COMMENT\s+ON)\b/i.test(text)) {
    return [];
  }
  // How long the migration itself waits, and nobody else.
  if (
    /^SET\s+(?:LOCAL\s+)?(?:lock_timeout|statement_timeout)\s*(?:=|TO)\s*(?:'\w*'|\d+)$/i.test(text)
  ) {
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

const ALTER_TABLE = new RegExp(
  String.raw`^ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(${NAME})\s*\*?\s+(.+)$`,
  "is",
);

/** The names of the tables a block speaks of, each as PostgreSQL reads it. */
const NAMED_IN_BLOCK =
  /\bTABLE\s+(?:IF\s+(?:NOT\s+)?EXISTS\s+)?(?:ONLY\s+)?((?:"[^"]+"|\w+)(?:\s*\.\s*(?:"[^"]+"|\w+))?)/gi;

/**
 * Writes the types of the columns a statement leaves into `schema`, a table's by its name: what
 * an index over them is held to. A column whose type is not known has none there.
 */
export function learn(schema, { text, bodies }) {
  // What a block changes, or may not have, is not known behind it; one that builds its statements may change any.
  if (/^DO\b/i.test(text)) {
    const block = bodies.join("\n");
    if (/\bEXECUTE\b/i.test(block)) {
      schema.clear();
    }
    for (const [, name] of block.matchAll(NAMED_IN_BLOCK)) {
      schema.delete(tableOf(statementsOf(name)[0].text));
    }
    return;
  }
  const typeOf = (definition) => columnOf(definition).type;
  const made = new RegExp(
    String.raw`^CREATE\s+(?:UNLOGGED\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(${NAME})\s*(?=\()`,
    "i",
  ).exec(text);
  if (made !== null) {
    const columns = new Map();
    for (const part of partsOf(groupAt(text, made[0].length)?.inside ?? "")) {
      const column = new RegExp(String.raw`^(${PART})\s+(.*)$`, "is").exec(part);
      if (constraintIn(part) === null && column !== null) {
        columns.set(partOf(column[1]), typeOf(column[2]));
      }
    }
    const there = /\bIF\s+NOT\s+EXISTS\b/i.test(made[0]) ? schema.get(tableOf(made[1])) : undefined;
    schema.set(tableOf(made[1]), there ?? columns);
    return;
  }
  const dropped = /^DROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?(.*?)(?:\s+(?:CASCADE|RESTRICT))?$/i.exec(
    text,
  );
  for (const name of partsOf(dropped?.[1] ?? "")) {
    schema.delete(tableOf(name));
  }
  const table = ALTER_TABLE.exec(text);
  if (table === null) {
    return;
  }
  const on = tableOf(table[1]);
  const columns = schema.get(on) ?? new Map();
  schema.set(on, columns);
  if (/^(?:RENAME\s+TO|SET\s+SCHEMA)\b/i.test(table[2])) {
    schema.delete(on);
    return;
  }
  for (const action of partsOf(table[2])) {
    const [, does, name, rest = ""] =
      new RegExp(
        String.raw`^(ADD|ALTER|DROP|RENAME)\s+(?:COLUMN\s+)?(?:IF\s+(?:NOT\s+)?EXISTS\s+)?(${PART})(?:\s+(.*))?$`,
        "is",
      ).exec(action) ?? [];
    const type = /^(?:SET\s+DATA\s+)?TYPE\s+(.*?)(?:\s+USING\b.*)?$/is.exec(rest)?.[1];
    if (does === undefined || constraintIn(action.replace(/^\w+\s+/, "")) !== null) {
      continue;
    }
    if (/^ADD$/i.test(does)) {
      columns.set(partOf(name), typeOf(rest));
    } else if (type !== undefined) {
      columns.set(partOf(name), typeOf(type));
    } else if (/^(?:DROP|RENAME)$/i.test(does)) {
      columns.delete(partOf(name));
    }
  }
}

/** The types of the columns some migrations leave, as they run: a table's by its name, a column's by its own. */
export function schemaOf(files, schema = new Map()) {
  for (const statement of files.flatMap(statementsOf)) {
    learn(schema, statement);
  }
  return schema;
}
