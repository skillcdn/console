// What a definition of SQL says, for the check of the migrations (check-migrations.mjs): a column
// behind its name, a foreign key behind `REFERENCES`, an index behind its table. Each is read
// piece by piece by the words that are known here, and what no word is known for is handed back
// as `odd`, so that whoever asks can refuse it: nothing is passed over. The names and the texts
// come as the check spells them (sql-conditions.mjs).
import {
  ANY,
  cast,
  NAME,
  PART,
  partOf,
  SOME,
  tableOf,
  Unreadable,
  unspell,
  valueAhead,
  // biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
} from "./sql-conditions.mjs";

/** What stands between the bracket at `at` and the one that closes it, and where that one ends; nothing where none closes it. */
export function groupAt(text, at) {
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

/** The parts of a list, which commas part where no bracket of either kind is open. */
export function partsOf(text) {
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

/** The names of a list of columns, or nothing where it holds more than names. */
export function namesOf(text) {
  const parts = partsOf(text);
  return parts.length > 0 && parts.every((part) => new RegExp(`^${PART}$`).test(part))
    ? parts.map(partOf)
    : undefined;
}

/** A text as it was written, its names and its texts among it. */
export const shown = (text) =>
  text
    .replace(/"q_(\w*)"/g, (_all, spelled) => `"${unspell(spelled)}"`)
    .replace(/'t_(\w*)'/g, (_all, spelled) => `'${unspell(spelled)}'`);

/** Whether a text names a column, or any of several, outside what it quotes; the name of the table alone stands for all of them. */
export function mentions(text, columns) {
  const names = text.matchAll(new RegExp(String.raw`'\w*'|(${NAME})`, "g"));
  return [...names].some(
    ([, name]) => name !== undefined && columns.includes(partOf(name.split(".").at(-1))),
  );
}

/** Reads a text from its front, a word of the language at a time. */
class Words {
  constructor(text) {
    this.text = text.trimStart();
  }

  get over() {
    return this.text === "";
  }

  /** What `pattern` finds at the front, which is then behind. */
  takes(pattern) {
    const found = new RegExp(`^(?:${pattern})(?![\\w$])`, "i").exec(this.text);
    if (found !== null) {
      this.text = this.text.slice(found[0].length).trimStart();
    }
    return found;
  }

  /** What stands between the brackets at the front, which is then behind. */
  group() {
    const found = this.text.startsWith("(") ? groupAt(this.text, 0) : undefined;
    if (found !== undefined) {
      this.text = this.text.slice(found.end).trimStart();
    }
    return found?.inside;
  }
}

/** The types a column may be of and be left empty: none is a type of somebody's own, which may refuse that. */
const TYPES = [
  String.raw`(?:character\s+varying|varchar|character|char|bit\s+varying|bit)(?:\s*\(\s*\d+\s*\))?`,
  String.raw`(?:numeric|decimal)(?:\s*\(\s*\d+\s*(?:,\s*\d+\s*)?\))?`,
  String.raw`(?:timestamp|time)(?:\s*\(\s*\d\s*\))?(?:\s+with(?:out)?\s+time\s+zone)?`,
  String.raw`double\s+precision`,
  "text|uuid|boolean|bool|smallint|integer|int|int2|int4|int8|bigint|real|float4|float8",
  "smallserial|serial|bigserial|date|timestamptz|timetz|interval|bytea|jsonb|json|inet|cidr|tsvector",
].join("|");
/** Those whose values are all of a size, and a small one. */
const FIXED =
  /^(?:uuid|bool(?:ean)?|smallint|integer|int[248]?|bigint|real|float[48]|double precision|(?:small|big)?serial|date|time.*|interval|inet|cidr)$/;
/** The bytes one of them takes in an index at most, beside the next one. */
const FIXED_WIDTH = 24;
/** What an index holds of one row, all its columns together, in bytes: a third of a page, less its header. */
const ROW_AT_MOST = 2688;

/** One of them between quotes, by the name PostgreSQL itself has for it, which no type of somebody's own stands before. */
const NAMED_TYPE =
  /^"q_(bool|bytea|cidr|date|float[48]|inet|int[248]|interval|jsonb?|numeric|text|time(?:stamp)?(?:tz)?|tsvector|uuid|varchar)"/;

/** How many bytes a value of the type takes in an index at most: a letter takes four. */
function widthOf(type = "") {
  if (FIXED.test(type)) {
    return FIXED_WIDTH;
  }
  const letters = /^(?:character varying|varchar|character|char) ?\( ?(\d+) ?\)$/.exec(type)?.[1];
  return letters === undefined ? Number.POSITIVE_INFINITY : Number(letters) * 4 + 8;
}

/**
 * Whether an index holds a row whatever a release before writes into the columns of these types,
 * beside those of `others`, which it does not write: where none of its own can grow, what the
 * others hold is what the later release got in.
 */
export function fitTogether(types, others = []) {
  const own = types.map(widthOf);
  return (
    own.every((width) => width === FIXED_WIDTH) ||
    [...own, ...others.map(widthOf)].reduce((all, width) => all + width, 0) <= ROW_AT_MOST
  );
}

/** What a default may call: each answers every time, with something. */
const DEFAULTS = Object.fromEntries(
  [
    "clock_timestamp",
    "gen_random_uuid",
    "now",
    "statement_timestamp",
    "transaction_timestamp",
    "uuidv4",
    "uuidv7",
  ].map((name) => [name, () => SOME]),
);
const NOW = /^current_(?:date|time|timestamp)$/i;

/** What a column that numbers its rows may say of its numbers, which then go on as far as anybody counts, but for those of a smallint: where they end, no row is written any more. */
const NUMBERED = new RegExp(
  String.raw`^(?:(?:SEQUENCE\s+NAME\s+${NAME}|INCREMENT\s+(?:BY\s+)?1|MINVALUE\s+1|MAXVALUE\s+(?:2147483647|9223372036854775807)|START\s+(?:WITH\s+)?\d{1,9}|CACHE\s+\d{1,3}|NO\s+CYCLE)(?![\w$])\s*)*$`,
  "i",
);

/** What stands behind the `DEFAULT` of a column of a type: what it comes to (`value`), what that is in the column (`holds`), and the rest of the text; nothing where it cannot be read. */
function defaultAt(text, type, isList) {
  try {
    const { value, rest } = valueAhead(
      text,
      (name) => {
        if (NOW.test(name)) {
          return SOME;
        }
        throw new Unreadable(name);
      },
      DEFAULTS,
    );
    return { value, rest, holds: cast(value, type, isList) };
  } catch (error) {
    if (error instanceof Unreadable) {
      return undefined;
    }
    throw error;
  }
}

const ACTION = String.raw`CASCADE|RESTRICT|NO\s+ACTION|SET\s+NULL|SET\s+DEFAULT`;
const actionOf = (said) => said.toLowerCase().replace(/\s+/g, " ");

/**
 * A foreign key from its `REFERENCES` on: the table it points to and that one's columns (none
 * where they are not said, which are then what names its rows, by whatever name), what it
 * does as the row there goes (`gone`, over the columns `over` where it names some) or is given
 * another value (`changed`), and `odd` where it says more than that. Nothing where it cannot be read.
 */
function keyIn(words) {
  const onto = words.takes(String.raw`REFERENCES\s+(${NAME})`);
  if (onto === null) {
    return undefined;
  }
  const named = words.group();
  const key = {
    target: tableOf(onto[1]),
    names: named === undefined ? [] : namesOf(named),
    gone: "no action",
    changed: "no action",
  };
  for (;;) {
    const gone = words.takes(String.raw`ON\s+DELETE\s+(${ACTION})`);
    const changed = gone === null ? words.takes(String.raw`ON\s+UPDATE\s+(${ACTION})`) : null;
    if (gone !== null) {
      key.gone = actionOf(gone[1]);
      const over = words.group();
      key.over = over === undefined ? undefined : namesOf(over);
      key.odd ??= over !== undefined && key.over === undefined ? over : undefined;
    } else if (changed !== null) {
      key.changed = actionOf(changed[1]);
    } else if (
      words.takes(String.raw`NOT\s+VALID|NOT\s+DEFERRABLE|INITIALLY\s+IMMEDIATE`) === null
    ) {
      const more = words.takes(String.raw`MATCH\s+\w+|DEFERRABLE|INITIALLY\s+\w+`);
      if (more === null) {
        return key.names === undefined ? undefined : key;
      }
      key.odd ??= more[0];
    }
  }
}

/** A foreign key given alone, behind the columns it is of. */
export function keyOf(text) {
  const words = new Words(text);
  const key = keyIn(words);
  return key === undefined || words.over ? key : { ...key, odd: key.odd ?? words.text };
}

/**
 * A column behind its name: its `type`, one of those above or of `own`, the types this release
 * made; what a row written without it holds (`holds`); whether it must be filled (`must`), is
 * unlike in every row (`unique`), and by a value it is given each time (`drawn`), which ends
 * after 32,767 rows (`ends`); its default as it is written (`given`); the conditions
 * laid on it (`checks`), what it is worked out of (`worked`), and its foreign key (`key`).
 * `strange` is a type that is not known, and `odd` whatever else is not.
 */
export function columnOf(definition, own = new Set()) {
  const words = new Words(definition.trimStart().replace(NAMED_TYPE, "$1"));
  const column = { holds: null, must: false, unique: false, drawn: false, checks: [] };
  const type = words.takes(`(?:${TYPES})`) ?? words.takes(NAME);
  if (type === null) {
    return { ...column, odd: words.text === "" ? "no type" : words.text };
  }
  const list = /^(?:\s*\[\s*\d*\s*\])+/.exec(words.text)?.[0] ?? "";
  words.text = words.text.slice(list.length).trimStart();
  const said = type[0].toLowerCase().replace(/\s+/g, " ");
  if (new RegExp(`^(?:${TYPES})$`, "i").test(type[0])) {
    column.type = `${said}${list === "" ? "" : "[]"}`;
  } else if (!own.has(tableOf(type[0]))) {
    column.strange = shown(type[0]);
  }
  if (/serial$/.test(said)) {
    Object.assign(column, { holds: SOME, must: true, drawn: true, ends: said === "smallserial" });
  }
  while (!words.over) {
    if (words.takes(String.raw`CONSTRAINT\s+${PART}`) !== null) {
      continue;
    }
    if (words.takes(String.raw`NOT\s+NULL`) !== null) {
      column.must = true;
    } else if (words.takes("NULL") !== null) {
      // Which it is unless something else says more.
    } else if (words.takes("DEFAULT") !== null) {
      const drawn = /^gen_random_uuid\s*\(|^uuidv[47]\s*\(/i.test(words.text);
      const found = defaultAt(words.text, said.split(/[\s(]/)[0], list !== "");
      if (found === undefined) {
        return { ...column, holds: ANY, odd: `DEFAULT ${words.text}` };
      }
      words.text = found.rest.trimStart();
      Object.assign(column, { holds: found.holds, given: found.value, drawn });
    } else if (words.takes(String.raw`PRIMARY\s+KEY`) !== null) {
      Object.assign(column, { must: true, unique: true });
    } else if (words.takes("UNIQUE") !== null) {
      column.unique = true;
      column.alike = words.takes(String.raw`NULLS\s+NOT\s+DISTINCT`) !== null;
      words.takes(String.raw`NULLS\s+DISTINCT`);
    } else if (/^CHECK\s*\(/i.test(words.text)) {
      words.text = words.text.replace(/^CHECK\s*/i, "");
      const condition = words.group();
      if (condition === undefined) {
        return { ...column, odd: words.text };
      }
      column.checks.push(condition);
      words.takes(String.raw`NO\s+INHERIT`);
    } else if (
      words.takes(String.raw`GENERATED\s+(?:ALWAYS|BY\s+DEFAULT)\s+AS\s+IDENTITY`) !== null
    ) {
      const ends = /^(?:smallint|int2)$/.test(said);
      Object.assign(column, { holds: SOME, must: true, drawn: true, ends });
      const bounds = words.group() ?? "";
      column.odd ??= NUMBERED.test(bounds) ? undefined : `IDENTITY (${bounds})`;
    } else if (/^GENERATED\s+ALWAYS\s+AS\s*\(/i.test(words.text)) {
      words.text = words.text.replace(/^GENERATED\s+ALWAYS\s+AS\s*/i, "");
      column.worked = words.group();
      column.holds = ANY;
      words.takes("STORED|VIRTUAL");
    } else if (/^REFERENCES\b/i.test(words.text)) {
      column.key = keyIn(words);
      if (column.key === undefined) {
        return { ...column, odd: words.text };
      }
    } else if (words.takes(String.raw`COLLATE\s+${NAME}`) === null) {
      return { ...column, odd: words.text };
    }
  }
  return column;
}

const ORDER = String.raw`(?:\s+(?:ASC|DESC))?(?:\s+NULLS\s+(?:FIRST|LAST))?`;

/** A key of an index: the name of a column, or what is worked out of some. */
function indexKeyOf(text) {
  const plain = new RegExp(
    String.raw`^(${PART})(?:\s+COLLATE\s+${NAME})?(?:\s+(?!(?:ASC|DESC|NULLS)\b)(${NAME}))?${ORDER}$`,
    "i",
  ).exec(text);
  if (plain !== null) {
    return { name: partOf(plain[1]), by: plain[2]?.toLowerCase() };
  }
  const call = new RegExp(String.raw`^${NAME}\s*(?=\()`).exec(text);
  const from = call?.[0].length ?? 0;
  const group = text[from] === "(" ? groupAt(text, from) : undefined;
  if (group === undefined) {
    return { worked: text, odd: text };
  }
  const rest = text.slice(group.end);
  const ends = new RegExp(String.raw`^(?:\s+(?!(?:ASC|DESC|NULLS)\b)${NAME})?${ORDER}$`, "i");
  const worked = from === 0 ? group.inside : text.slice(0, group.end);
  return ends.test(rest) ? { worked } : { worked: text, odd: rest.trim() };
}

/**
 * An index behind the name of its table: how it is kept (`method`), its `keys`, what it carries
 * beside them (`beside`), whether two empty ones are alike in it (`alike`), the condition of the
 * rows it holds (`where`), and what else it says (`odd`). Nothing where it cannot be read.
 */
export function indexOf(text) {
  const words = new Words(text);
  const method = words.takes(String.raw`USING\s+(\w+)`)?.[1].toLowerCase() ?? "btree";
  const keys = words.group();
  if (keys === undefined) {
    return undefined;
  }
  const index = { method, keys: partsOf(keys).map(indexKeyOf), beside: [], alike: false };
  while (!words.over) {
    if (words.takes("INCLUDE") !== null) {
      index.beside = namesOf(words.group() ?? "") ?? [];
      if (index.beside.length === 0) {
        return undefined;
      }
    } else if (words.takes(String.raw`NULLS\s+NOT\s+DISTINCT`) !== null) {
      index.alike = true;
    } else if (words.takes(String.raw`NULLS\s+DISTINCT`) !== null) {
      // Which it is unless something else says more.
    } else if (words.takes("WHERE") !== null) {
      index.where = words.text;
      return index;
    } else {
      return { ...index, odd: words.text };
    }
  }
  return index;
}

/** What may be called and fail no write, whatever it is given; those named first answer with little. */
const LITTLE = /^(?:char_length|character_length|jsonb_typeof|length|md5|octet_length)$/i;
const NEVER_FAILS = /^(?:coalesce|lower|upper)$/i;
const BESIDE_BRACKETS = /^(?:and|any|array|in|is|like|not|or|when|then|else)$/i;
const SIGNS = new Set([
  ..."()[],=<>?",
  ...["<>", "!=", "<=", ">=", "->", "->>", "#>", "#>>", "@>", "<@", "?|", "?&", "||"],
]);

/** Whether what an index asks or works out answers for whatever it is given: by the words and the signs that are known to. */
export function neverFails(text) {
  // A text written there is read as its type once, as the index is made.
  const plain = text
    .replace(
      new RegExp(String.raw`('\w*'|\])\s*::\s*(?:${TYPES}|${NAME})(?:\s*\[\s*\])*`, "gi"),
      "$1",
    )
    .replace(/::\s*(?:text|varchar)\b(?!\s*[([])/gi, " ");
  const pieces = new RegExp(
    String.raw`\s*(?:'\w*'|\d+(?:\.\d+)?|(${NAME})(\s*\()?|([-+*/<>=~!@#%^&|?:]+|[()[\],]))`,
    "y",
  );
  for (let at = 0; plain.slice(at).trim() !== ""; at = pieces.lastIndex) {
    pieces.lastIndex = at;
    const found = pieces.exec(plain);
    if (found === null) {
      return false;
    }
    const [, name, called, sign] = found;
    if (sign !== undefined && !SIGNS.has(sign)) {
      return false;
    }
    if (
      called !== undefined &&
      ![LITTLE, NEVER_FAILS, BESIDE_BRACKETS].some((known) => known.test(name))
    ) {
      return false;
    }
    if (/^(?:cast|case|collate)$/i.test(name ?? "")) {
      return false;
    }
  }
  return true;
}

/** Whether what an index works out is little whatever it is given. */
export const isLittle = (text) =>
  LITTLE.test(new RegExp(String.raw`^(${NAME})\s*\(`).exec(text)?.[1] ?? "") &&
  groupAt(text, text.indexOf("("))?.end === text.length;
