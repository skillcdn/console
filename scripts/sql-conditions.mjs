// What a condition of SQL says of one row, for the check of the migrations (check-migrations.mjs):
// a constraint over the columns a release adds must hold for the row a release before writes,
// which leaves each of them empty or at its default. The condition is read and worked out as
// PostgreSQL does it, with one thing more: what this does not know is `ANY`, and stays so. A
// condition it cannot read throws `Unreadable`, and whoever asked treats it as one that may fail.
//
// The names and the quoted texts come as the check spells them (`spell`), so that nothing in
// them reads as SQL; the spelling is kept here too, beside what reads it back.

/** A name under a spelling no word of SQL has and no other name shares: what is no letter or digit is written by its number. */
export const spell = (name) =>
  [...name]
    .map((letter) => {
      if (/[A-Za-z0-9]/.test(letter)) {
        return letter;
      }
      return letter === "_" ? "__" : `_x${letter.codePointAt(0).toString(16)}_`;
    })
    .join("");

/** The name a spelling stands for. */
export const unspell = (spelled) =>
  spelled.replace(/__|_x([0-9a-f]+)_/g, (_all, number) =>
    number === undefined ? "_" : String.fromCodePoint(Number.parseInt(number, 16)),
  );

/** A name as a statement spells it: bare or quoted, with its schema before it or without. */
export const PART = String.raw`(?:"q_\w*"|[A-Za-z_][\w$]*)`;
export const NAME = String.raw`${PART}(?:\s*\.\s*${PART})*`;

/** What two spellings of one name share: a bare one is read in small letters. */
export function partOf(part) {
  const one = part.trim();
  return one.startsWith('"') ? one.slice(3, -1) : spell(one.toLowerCase());
}

/** A table as two spellings of it share it: its schema, `public` where none is written, and its name. */
export function tableOf(name) {
  const parts = name.split(".").map(partOf);
  return `${parts.at(-2) ?? "public"}.${parts.at(-1)}`;
}

/** Thrown where a condition holds what this does not read. */
export class Unreadable extends Error {}

/** A value nothing is known of, whether it is empty among it. */
export const ANY = Symbol("anything");
/** A value that is there, and no more known of it. */
export const SOME = Symbol("something");
/** What a condition comes to that is true or empty, which a constraint passes either way. */
const FINE = Symbol("true or empty");
/** A value of JSON that is there, by what `jsonb_typeof` answers for it. */
const JSON_OF = new Map(
  ["object", "array", "string", "number", "boolean", "null"].map((kind) => [kind, Symbol(kind)]),
);
/** The two that hold nothing, which are written one way alone. */
const EMPTY_JSON = new Map([
  ["{}", Symbol("object")],
  ["[]", Symbol("array")],
]);
/** Lists by how many values each holds, where that is known. */
const LISTS = new Map();
/** A list of so many values, and no more known of them. */
function listOf(count) {
  const list = LISTS.get(count) ?? Symbol(`a list of ${count}`);
  LISTS.set(count, list);
  return list;
}
/** How many values a list holds, or nothing where that is not known. */
const sizeOf = (list) => [...LISTS].find(([, one]) => one === list)?.[0];
// The rest are what they are: `null` for nothing, true and false, a number, a string.

const known = (value) => typeof value !== "symbol";
const there = (value) => value !== null && value !== ANY && value !== FINE;
/** Whether a value is empty, where that is known. */
const isEmpty = (value) => value === null || (there(value) ? false : ANY);

/** Whether a condition that came to `value` is one a constraint passes. */
export const passes = (value) => value === true || value === null || value === FINE;

function not(value) {
  return typeof value === "boolean" ? !value : value === null ? null : ANY;
}

function and(one, other) {
  if (one === false || other === false) {
    return false;
  }
  if (one === true) {
    return typeof other === "boolean" || other === null || other === FINE ? other : ANY;
  }
  if (other === true) {
    return and(true, one);
  }
  if (one === null && other === null) {
    return null;
  }
  return passes(one) && passes(other) ? FINE : ANY;
}

function or(one, other) {
  if (one === true || other === true) {
    return true;
  }
  if (one === false) {
    return typeof other === "boolean" || other === null || other === FINE ? other : ANY;
  }
  if (other === false) {
    return or(false, one);
  }
  if (one === null && other === null) {
    return null;
  }
  // Empty or anything is true or empty, but never false.
  return passes(one) || passes(other) ? FINE : ANY;
}

/** Whether a text is of a pattern, where the pattern says the same in PostgreSQL and here. */
function matched(operator, text, pattern) {
  if (
    typeof text !== "string" ||
    !/^(?:[\w ^$()|?*+.:,/@-]|\[\^?[\w ,:;/@.+-]+\]|\{\d+(?:,\d*)?\})+$/.test(pattern)
  ) {
    return ANY;
  }
  let found;
  try {
    found = new RegExp(pattern, operator.endsWith("*") ? "iu" : "u").test(text);
  } catch {
    return ANY;
  }
  return operator.startsWith("!") ? !found : found;
}

/** What an operator between two values comes to, which is empty where either is. */
function compared(operator, one, other) {
  if (one === null || other === null) {
    return null;
  }
  if (!known(one) || !known(other) || typeof one !== typeof other) {
    return ANY;
  }
  if (/^!?~\*?$/.test(operator)) {
    return matched(operator, one, other);
  }
  // The order of two texts is the database's, by its language, and their sameness is not.
  const ordered = typeof one === "number";
  switch (operator) {
    case "=":
      return one === other;
    case "<>":
    case "!=":
      return one !== other;
    case "<":
      return ordered ? one < other : ANY;
    case "<=":
      return ordered ? one <= other : ANY;
    case ">":
      return ordered ? one > other : ANY;
    case ">=":
      return ordered ? one >= other : ANY;
    default:
      return ANY;
  }
}

/** What a sum of two values comes to: nothing where either is nothing. */
function reckoned(one, other, of) {
  if (one === null || other === null) {
    return null;
  }
  if (typeof one === "number" && typeof other === "number") {
    return of(one, other);
  }
  return there(one) && there(other) ? SOME : ANY;
}

const COMPARING = new Set(["=", "<>", "!=", "<", "<=", ">", ">="]);

/** A function that answers nothing for nothing, and `of` a value that is known. */
const strict = (of) => (values) => {
  if (values.includes(null)) {
    return null;
  }
  if (values.every(known)) {
    return of(...values);
  }
  return values.every(there) ? SOME : ANY;
};
const lengthOf = strict((text) => (typeof text === "string" ? [...text].length : SOME));
const cased = (change) =>
  strict((text) => (typeof text === "string" && /^[ -~]*$/.test(text) ? change(text) : SOME));
const counted = (one) => (values) =>
  values.every((value) => value === null || there(value)) ? values.filter(one).length : ANY;

/** What a text says as JSON, which is refused where it is none; any other value is what it was. */
function jsonOf(value) {
  if (typeof value !== "string") {
    return value;
  }
  const empty = EMPTY_JSON.get(value);
  if (empty !== undefined) {
    return empty;
  }
  let said;
  try {
    said = JSON.parse(value);
  } catch {
    throw new Unreadable("a text that is no JSON");
  }
  return JSON_OF.get(said === null ? "null" : Array.isArray(said) ? "array" : typeof said);
}

/**
 * What PostgreSQL has of its own that answers nothing for nothing, by name: what else each may
 * do, fail among it, is not followed here, so that any other value it is given is unreadable.
 */
const OF_NOTHING = Object.fromEntries(
  [
    "abs btrim ceil ceiling date_part date_trunc floor initcap isfinite",
    "json_array_length json_typeof jsonb_array_length left lpad ltrim md5 regexp_replace repeat",
    "replace reverse right round rpad rtrim sign split_part starts_with strpos substr substring",
    "to_char translate trunc",
  ]
    .join(" ")
    .split(" ")
    .map((name) => [
      name,
      (values) => {
        if (values.includes(null)) {
          return null;
        }
        throw new Unreadable(name);
      },
    ]),
);

/** What a condition may call and still be worked out here. */
const CALLS = {
  ...OF_NOTHING,
  char_length: lengthOf,
  character_length: lengthOf,
  length: lengthOf,
  octet_length: strict((text) =>
    typeof text === "string" ? new TextEncoder().encode(text).length : SOME,
  ),
  lower: cased((text) => text.toLowerCase()),
  upper: cased((text) => text.toUpperCase()),
  cardinality: ([value]) => {
    const count = value === null ? null : sizeOf(value);
    if (count === undefined) {
      throw new Unreadable("cardinality");
    }
    return count;
  },
  jsonb_typeof: ([value]) => {
    const said = jsonOf(value);
    const kind = [...JSON_OF].find(([, of]) => of === said)?.[0];
    return [...EMPTY_JSON.values()].includes(said)
      ? said.description
      : (kind ?? (value === null ? null : there(value) ? SOME : ANY));
  },
  coalesce: (values) => {
    for (const value of values) {
      if (value !== null) {
        return value === FINE ? ANY : value;
      }
    }
    return null;
  },
  num_nonnulls: counted((value) => value !== null),
  num_nulls: counted((value) => value === null),
};

const NUMBERS =
  /^(?:smallint|integer|int|int2|int4|int8|bigint|numeric|decimal|real|float4|float8)$/;
const TEXTS = /^(?:text|varchar|character|char|bpchar|citext)$/;
const BUILT_IN =
  /^(?:jsonb?|bytea|date|time|timetz|timestamp|timestamptz|interval|uuid|inet|cidr|macaddr|bit|money|xml|double|name|tsvector|tsquery)$/;

/** How many values a list holds that is written as a text, where none of them is between quotes or a list itself. */
function countedIn(text) {
  const inside = /^\s*\{([^{}"\\]*)\}\s*$/.exec(text)?.[1];
  return inside === undefined ? SOME : listOf(inside.trim() === "" ? 0 : inside.split(",").length);
}

/** What a value is as another type: a text stays itself as a text or as a type of the console's own, whose values are its words. */
export function cast(value, type, isList) {
  if (value === null || !known(value)) {
    const written = [...EMPTY_JSON].find(([, empty]) => empty === value)?.[0];
    return written !== undefined && TEXTS.test(type) && !isList
      ? written
      : value === FINE
        ? ANY
        : value;
  }
  if (/^jsonb?$/.test(type) && !isList && typeof value === "string") {
    return jsonOf(value);
  }
  if (isList && typeof value === "string") {
    return countedIn(value);
  }
  if (isList || BUILT_IN.test(type)) {
    return SOME;
  }
  if (NUMBERS.test(type)) {
    const number =
      typeof value === "boolean" || /^\s*-?\d+\s*$/.test(String(value)) ? Number(value) : value;
    return typeof number === "number" && Number.isSafeInteger(number) ? number : SOME;
  }
  if (type === "boolean" || type === "bool") {
    const said = { t: true, true: true, f: false, false: false }[String(value).toLowerCase()];
    return typeof value === "boolean" ? value : (said ?? SOME);
  }
  if (typeof value === "string") {
    return value;
  }
  return TEXTS.test(type) ? SOME : ANY;
}

const TOKEN = new RegExp(
  String.raw`\s*(?:([eE]?'\w*')|(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|(${NAME})|(::|[-+*/<>=~!@#%^&|?]+|[()[\],]))`,
  "y",
);

/** The pieces of a condition: a text, a number, a name or a word, a sign. */
function piecesOf(text) {
  const pieces = [];
  TOKEN.lastIndex = 0;
  for (let at = 0; text.slice(at).trim() !== ""; at = TOKEN.lastIndex) {
    const found = TOKEN.exec(text);
    if (found === null) {
      // What follows may be no part of the condition, as behind the default of a column.
      pieces.push({ end: true, from: at });
      break;
    }
    const [, quoted, number, name, sign] = found;
    const from = at;
    if (quoted !== undefined) {
      // Behind an E a backslash writes a letter, which is not read here.
      pieces.push({
        value: /^'t_\w*'$/.test(quoted)
          ? unspell(quoted.slice(3, -1))
          : quoted === "''"
            ? ""
            : SOME,
        from,
      });
    } else if (number !== undefined) {
      pieces.push({ value: Number(number), from });
    } else if (name !== undefined) {
      const word = /["\s.]/.test(name) ? undefined : name.toLowerCase();
      pieces.push({ name, word, from });
    } else {
      pieces.push({ sign, from });
    }
  }
  return pieces;
}

class Reader {
  constructor(text, holds, calls = {}) {
    this.pieces = piecesOf(text);
    this.holds = holds;
    this.calls = { ...CALLS, ...calls };
    this.at = 0;
  }

  get next() {
    return this.pieces[this.at] ?? {};
  }

  /** Whether the next pieces are these words or signs, which are then behind. */
  takes(...words) {
    const there = words.every((word, by) => {
      const piece = this.pieces[this.at + by] ?? {};
      return piece.word === word || piece.sign === word;
    });
    this.at += there ? words.length : 0;
    return there;
  }

  must(...words) {
    if (!this.takes(...words)) {
      throw new Unreadable(words.join(" "));
    }
  }

  either() {
    let value = this.both();
    while (this.takes("or")) {
      value = or(value, this.both());
    }
    return value;
  }

  both() {
    let value = this.denied();
    while (this.takes("and")) {
      value = and(value, this.denied());
    }
    return value;
  }

  denied() {
    return this.takes("not") ? not(this.denied()) : this.asked();
  }

  /** `IS NULL` and what is like it, which answers yes or no for an empty value too. */
  asked() {
    let value = this.beside();
    for (;;) {
      let answer;
      let turned = false;
      if (this.takes("isnull")) {
        answer = isEmpty(value);
      } else if (this.takes("notnull")) {
        answer = not(isEmpty(value));
      } else if (this.takes("is")) {
        turned = this.takes("not");
        answer = this.is(value);
      } else {
        return value;
      }
      value = turned ? not(answer) : answer;
    }
  }

  is(value) {
    if (this.takes("null") || this.takes("unknown")) {
      return isEmpty(value);
    }
    for (const word of ["true", "false"]) {
      if (this.takes(word)) {
        return known(value) ? value === (word === "true") : ANY;
      }
    }
    this.must("distinct", "from");
    const other = this.beside();
    if (value === null || other === null) {
      const rest = value === null ? other : value;
      return rest === null ? false : there(rest) ? true : ANY;
    }
    return not(compared("=", value, other));
  }

  beside() {
    let value = this.among();
    while (COMPARING.has(this.next.sign)) {
      const operator = this.next.sign;
      this.at += 1;
      const all = this.next.word === "all";
      if (this.takes("any") || this.takes("some") || this.takes("all")) {
        this.must("(");
        const values = this.written();
        const list = values ?? this.either();
        this.must(")");
        if (values === undefined) {
          // An empty list answers yes or no even for nothing, and what may be one either.
          const count = list === null ? null : sizeOf(list);
          if (count === 0) {
            value = all;
          } else {
            value = count === null || (value === null && count > 0) ? null : ANY;
          }
        } else {
          const answers = values.map((one) => compared(operator, value, one));
          value = all ? answers.reduce(and, true) : answers.reduce(or, false);
        }
      } else {
        value = compared(operator, value, this.among());
      }
    }
    return value;
  }

  /** The values of a list that is written out, `ARRAY['a', 'b']::text[]`, where one is all there is up to the bracket. */
  written() {
    const from = this.at;
    if (!this.takes("array") || this.next.sign !== "[") {
      this.at = from;
      return undefined;
    }
    let values = this.list("[", "]");
    while (this.takes("::")) {
      const { type } = this.type();
      values = values.map((value) => cast(value, type, false));
    }
    if (this.next.sign !== ")") {
      this.at = from;
      return undefined;
    }
    return values;
  }

  among() {
    let value = this.worked();
    for (;;) {
      const from = this.at;
      const turned = this.takes("not");
      let answer;
      if (this.takes("between")) {
        // The two bounds in either order: what is known of them is not held against each other.
        const both = this.takes("symmetric");
        const least = this.worked();
        this.must("and");
        const most = this.worked();
        answer =
          value === null || !both
            ? and(compared(">=", value, least), compared("<=", value, most))
            : ANY;
      } else if (this.takes("in")) {
        const list = this.list("(", ")");
        answer = list.reduce((so, one) => or(so, compared("=", value, one)), false);
      } else if (this.takes("like") || this.takes("ilike") || this.takes("similar", "to")) {
        const pattern = this.worked();
        const guard = this.takes("escape") ? this.worked() : "";
        answer = [value, pattern, guard].includes(null) ? null : ANY;
      } else {
        this.at = from;
        return value;
      }
      value = turned ? not(answer) : answer;
    }
  }

  /** Every other operator, behind the sums and the products that bind their values closer. */
  worked() {
    let value = this.sum();
    while (/^[-+*/<>=~!@#%^&|?]+$/.test(this.next.sign ?? "") && !COMPARING.has(this.next.sign)) {
      const { sign } = this.next;
      this.at += 1;
      const other = this.sum();
      if (sign === "||" && (value === null) !== (other === null)) {
        // Two lists are put together though one is empty, and two texts are not.
        value = ANY;
      } else {
        value = compared(sign, value, other);
      }
    }
    return value;
  }

  sum() {
    let value = this.product();
    for (;;) {
      if (this.takes("+")) {
        value = reckoned(value, this.product(), (one, other) => one + other);
      } else if (this.takes("-")) {
        value = reckoned(value, this.product(), (one, other) => one - other);
      } else {
        return value;
      }
    }
  }

  product() {
    let value = this.single();
    while (["*", "/", "%"].includes(this.next.sign)) {
      const { sign } = this.next;
      this.at += 1;
      // A whole number divided stays whole, and how it is rounded is not kept here.
      value = reckoned(value, this.single(), (one, other) => (sign === "*" ? one * other : SOME));
    }
    return value;
  }

  single() {
    if (this.takes("-")) {
      const value = this.single();
      return typeof value === "number" ? -value : value;
    }
    if (this.takes("+")) {
      return this.single();
    }
    let value = this.first();
    for (;;) {
      if (this.takes("::")) {
        const { type, isList } = this.type();
        value = cast(value, type, isList);
      } else if (this.takes("[")) {
        this.either();
        this.must("]");
        value = value === null ? null : ANY;
      } else if (this.takes("collate")) {
        this.at += 1;
      } else {
        return value;
      }
    }
  }

  type() {
    const { name, word } = this.next;
    if (name === undefined) {
      throw new Unreadable("a type");
    }
    this.at += 1;
    // `timestamp(3) with time zone`, `double precision`, `character varying(20)`.
    let isList = false;
    for (;;) {
      if (this.takes("(")) {
        while (!this.takes(")")) {
          if (this.next.value === undefined && this.next.sign !== ",") {
            throw new Unreadable("a type");
          }
          this.at += 1;
        }
      } else if (this.takes("[")) {
        this.must("]");
        isList = true;
      } else if (
        !(
          this.takes("precision") ||
          this.takes("varying") ||
          this.takes("with", "time", "zone") ||
          this.takes("without", "time", "zone")
        )
      ) {
        return { type: word ?? "", isList };
      }
    }
  }

  list(opens, closes) {
    this.must(opens);
    const values = [];
    if (this.takes(closes)) {
      return values;
    }
    do {
      values.push(this.either());
    } while (this.takes(","));
    this.must(closes);
    return values;
  }

  first() {
    const { value, name, word } = this.next;
    if (value !== undefined) {
      this.at += 1;
      return value;
    }
    if (this.next.sign === "(") {
      const values = this.list("(", ")");
      if (values.length !== 1) {
        throw new Unreadable("a row");
      }
      return values[0];
    }
    if (name === undefined) {
      throw new Unreadable("a value");
    }
    this.at += 1;
    if (word === "null") {
      return null;
    }
    if (word === "true" || word === "false") {
      return word === "true";
    }
    if (word === "case") {
      return this.cases();
    }
    if (word === "array") {
      this.list("[", "]");
      return SOME;
    }
    if (this.next.sign === "(") {
      if (word === "cast") {
        this.must("(");
        const from = this.either();
        this.must("as");
        const { type, isList } = this.type();
        this.must(")");
        return cast(from, type, isList);
      }
      const call = Object.hasOwn(this.calls, word ?? "") ? this.calls[word] : undefined;
      if (call === undefined) {
        throw new Unreadable(name);
      }
      return call(this.list("(", ")"));
    }
    return this.holds(name);
  }

  cases() {
    // `CASE x WHEN y` compares, and `CASE WHEN x` asks.
    const against = this.next.word === "when" ? undefined : this.either();
    let answer;
    let open = true;
    const mayBe = (value) => {
      if (answer === undefined || answer === value) {
        answer = value;
      } else {
        answer = passes(answer) && passes(value) ? FINE : ANY;
      }
    };
    while (this.takes("when")) {
      const asked = this.either();
      const holds = against === undefined ? asked : compared("=", against, asked);
      this.must("then");
      const value = this.either();
      if (open && holds !== false && holds !== null) {
        mayBe(value);
        open = holds !== true;
      }
    }
    const otherwise = this.takes("else") ? this.either() : null;
    if (open) {
      mayBe(otherwise);
    }
    this.must("end");
    return answer;
  }
}

/**
 * What a condition comes to for a row, where `holds` answers what each name in it holds: a
 * value, nothing, or how little is known of it. Throws `Unreadable`.
 */
export function valueOfCondition(condition, holds) {
  const reader = new Reader(condition, holds);
  const value = reader.either();
  if (reader.at < reader.pieces.length) {
    throw new Unreadable("the rest of the condition");
  }
  return value;
}

/**
 * What the value at the front of a text comes to, and the text behind it: a default ends where
 * the next word of its column's definition begins, which is no operator. `calls` are what it may
 * call beside what a condition may. Throws `Unreadable`.
 */
export function valueAhead(text, holds, calls) {
  const reader = new Reader(text, holds, calls);
  const value = reader.worked();
  const next = reader.pieces[reader.at];
  return { value, rest: next === undefined ? "" : text.slice(next.from) };
}
