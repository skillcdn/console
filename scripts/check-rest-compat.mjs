// The REST contract between the command and the console, held to the last release (ADR-0043,
// ADR-0130). Every `rest*Schema` of the package, as the console answers it (`output`) or takes
// it (`input`), stands as JSON Schema in scripts/rest-schemas.snapshot.json, with the floors it
// was taken at. Part of `pnpm check`, after the build: the schemas as built are compared with
// it, and two kinds of change fail here, instead of on the machine of somebody who moved one
// side and not the other.
//
// - What breaks the other side: something gone, narrowed or of another kind that an older
//   command reads or sends, or a field this command requires that an older console leaves out.
//   It is taken away as docs/specs/stability.md says: the old way stays beside the new, a
//   changeset that begins `Deprecated:` announces it, and it goes at a line's first release
//   under `Breaking:`, with the floor at the release that announced it; under `Security:` or
//   `Forced:` at once, where it could not wait. Each change that goes so is named, as this
//   check prints it, in scripts/taken-away.json under that changeset.
// - What a request gains and an older console refuses: a word in a closed list, a `null`, a
//   wider bound, a field that may be left out now, a key of an object that refuses the ones it
//   does not know. The console takes it from its next release on, and scripts/rest-gains.json
//   says with one sentence who sends it, and to which console.
//
// What only adds passes: a new field of an answer, and one of a request that may be left out,
// where a console of before passes over what it does not know.
//
// The step that versions a release (`pnpm version-packages`) takes the snapshot, with --record,
// so what a patch added is held from that release on, and nobody takes it by hand. Before 0.9.0
// is versioned the snapshot is of no release and no console is out that a command of now works
// with: a change that breaks something takes it again with `pnpm snapshot:rest`, --write, beside
// a changeset that says so, and what a request gains is not asked about. Reads the built package,
// the snapshot, the lists and the pending changesets; no network. The comparison is exported for
// its test, scripts/check-rest-compat.test.mjs, which needs no build; that the check asks it is
// tested by scripts/release-checks.test.mjs, which runs it.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import * as line from "./check-version-line.mjs";

const { goesWith, keeps, listed, namedIn, ofRest, pendingChangesets, TAKEN, takesAway } = line;

const SNAPSHOT = "scripts/rest-schemas.snapshot.json";
/**
 * What a request gained since the last release that a console of before refuses, each as this
 * check says it, with one sentence of who sends it and to which console. Emptied by the step
 * that takes the snapshot, which holds it from then on.
 */
const GAINS = "scripts/rest-gains.json";
const PACKAGE = "packages/console";
const COMPAT = `${PACKAGE}/src/compat.ts`;
const PROMISE = "docs/specs/stability.md";
const RETAKE = "pnpm snapshot:rest";
const NAME = /^rest[A-Za-z]+Schema$/;
/** What the command sends and the console takes; everything else is what the console answers. */
const INPUT = /(Input|Patch)Schema$/;
/**
 * What a key takes that sets up one of the two young drivers, `cloud` of an agent account's
 * settings: outside the promise (docs/specs/stability.md), as the runner's record has it. The
 * keys themselves are kept, so one that goes, or must be there now, is found as any other is.
 */
const YOUNG =
  /^restAgentSettings(?:Input|MovedInput)?Schema\.settings\.cloud\.[a-z]+: (?!removed|added as required|required now|no longer always there|may be left out|a key more)/;
/** The findings of a comparison that are of something a release keeps. */
export const ofThePromise = (lines) => lines.filter((line) => !YOUNG.test(line));
/** The words of JSON Schema that the comparison reads, and those that hold a value to nothing. Any other one that comes, goes or changes is said, since what it does is not known here. */
const READ = new Set(
  "$schema $id $comment title description examples deprecated readOnly writeOnly $defs $ref type const enum anyOf oneOf properties required additionalProperties propertyNames items minItems maxItems minLength maxLength pattern format minimum maximum exclusiveMinimum exclusiveMaximum default".split(
    " ",
  ),
);
/** The bounds a schema narrows or widens by: the lower ones and the upper ones. */
const LOWER = ["minLength", "minimum", "exclusiveMinimum", "minItems"];
const UPPER = ["maxLength", "maximum", "exclusiveMaximum", "maxItems"];

const built = (file) => import(pathToFileURL(resolve(PACKAGE, "dist", file)).href);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const ioOf = (name) => (INPUT.test(name) ? "input" : "output");

/** The schema without its `null` alternative, and whether it had one. */
function unnull(schema) {
  if (Array.isArray(schema.type) && schema.type.includes("null")) {
    const types = schema.type.filter((type) => type !== "null");
    return { schema: { ...schema, type: types.length === 1 ? types[0] : types }, nullable: true };
  }
  const members = schema.anyOf ?? schema.oneOf;
  if (Array.isArray(members)) {
    const rest = members.filter((member) => !same(member, { type: "null" }));
    if (rest.length < members.length) {
      return { schema: rest.length === 1 ? rest[0] : { anyOf: rest }, nullable: true };
    }
  }
  return { schema, nullable: false };
}

/**
 * A schema with what it says once and names (`$defs`) put where it is named, so that the names,
 * which are the writer's, are not compared. One named within itself is said there by how many
 * steps out it stands, and is compared where it began.
 */
function unrolled({ $defs = {}, ...schema }) {
  const put = (at, open) => {
    if (Array.isArray(at)) {
      return at.map((one) => put(one, open));
    }
    if (typeof at !== "object" || at === null) {
      return at;
    }
    if (typeof at.$ref !== "string") {
      return Object.fromEntries(Object.entries(at).map(([key, value]) => [key, put(value, open)]));
    }
    const { $ref, ...beside } = at;
    const name = $ref.replace("#/$defs/", "");
    const within = open.indexOf(name);
    if (within >= 0 || !Object.hasOwn($defs, name)) {
      return { $ref: within >= 0 ? `${within} out` : $ref };
    }
    return { ...put($defs[name], [name, ...open]), ...beside };
  };
  return put(schema, []);
}

/** What kind of value a schema is, as far as the comparison tells kinds apart. */
function kindOf(schema) {
  if (schema.$ref !== undefined) {
    return `ref ${schema.$ref}`;
  }
  if (schema.const !== undefined || Array.isArray(schema.enum)) {
    return "enum";
  }
  if (Array.isArray(schema.anyOf) || Array.isArray(schema.oneOf)) {
    return "union";
  }
  if (typeof schema.type === "string") {
    return schema.type;
  }
  return "any";
}

/** The words of a closed list, or the one of a value that is always the same. */
const wordsOf = (schema) => schema.enum ?? [schema.const];
/** The schemas a value may be of, one or several: a choice told apart by a word (`oneOf`) is one as any other. */
const membersOf = (schema) => schema.anyOf ?? schema.oneOf ?? [schema];

/** Whether what may be sent now holds all a schema of another kind held: anything at all, a number where it was a whole one, a text where it was one of a few that it takes. */
function takesAll(now, before) {
  const [is, was] = [kindOf(now), kindOf(before)];
  if (is === "string" && was === "enum") {
    return wordsOf(before).every(
      (word) =>
        typeof word === "string" &&
        word.length >= (now.minLength ?? 0) &&
        word.length <= (now.maxLength ?? Number.POSITIVE_INFINITY) &&
        (now.pattern === undefined || new RegExp(now.pattern, "u").test(word)),
    );
  }
  return is === "any" || (is === "number" && was === "integer");
}

/**
 * What `after` breaks of `before` at `path`, written into `found`. An answer (`output`) is read
 * by an older command with the schema it has: it breaks when a field goes or is no longer
 * always there, may be null where it was not, changes its kind, gains a value of an enum or a
 * member of a union, or admits what the older reader's bounds refuse. An input (`input`) is
 * sent by an older command as its schema allows: it breaks when a field goes or becomes
 * required, stops taking null, changes its kind, loses a value or a member, or narrows its
 * bounds, or refuses keys it passed over. A field more passes where the other side passes over
 * what it does not know. With `both`, an answer is held
 * the other way too, as this command reads it of a console of before: it breaks where a value, a
 * member, null or a bound that console may send is read no longer, and where a field is
 * required now, one with no default, that was not there at the snapshot or not always. A union's
 * members are matched without it: a member with a field more is still the member it was.
 *
 * What an input takes now and a console of before refuses is written into `gained`, which breaks
 * nobody by itself: whoever sends it to such a console is refused.
 */
export function breaksOf(before, after, io, path, found, both = true, gained = []) {
  if (before.$defs !== undefined || after.$defs !== undefined) {
    breaksOf(unrolled(before), unrolled(after), io, path, found, both, gained);
    return;
  }
  for (const word of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (!READ.has(word) && !same(before[word], after[word])) {
      found.push(`${path}: ${word} changed, which this check does not read further`);
    }
  }
  if (io === "input" && before.default !== undefined && !same(before.default, after.default)) {
    found.push(
      `${path}: left out it was ${JSON.stringify(before.default)} and is ${JSON.stringify(after.default) ?? "nothing"}, which a sender of before does not know`,
    );
  }
  const b = unnull(before);
  const a = unnull(after);
  if (io === "output" && !b.nullable && a.nullable) {
    found.push(`${path}: may be null now, which a reader of before refuses`);
  }
  if (io === "output" && both && b.nullable && !a.nullable) {
    found.push(`${path}: read as null no longer, which a console of before may send`);
  }
  if (io === "input" && b.nullable && !a.nullable) {
    found.push(`${path}: takes no null any more, which a sender of before may send`);
  }
  if (io === "input" && !b.nullable && a.nullable) {
    gained.push(`${path}: null taken`);
  }
  const kind = kindOf(b.schema);
  const now = kindOf(a.schema);
  if (kind === "any") {
    if (now !== "any" && (io === "input" || both)) {
      found.push(`${path}: held to ${now} now, where it was anything`);
    }
    return;
  }
  if (now !== "any" && (kind === "union" || now === "union")) {
    compareMembers(membersOf(b.schema), membersOf(a.schema), io, path, found, both, gained);
    return;
  }
  if (kind !== now) {
    if (io === "input" && takesAll(a.schema, b.schema)) {
      gained.push(`${path}: ${now} taken where it was ${kind}`);
      if (now === "number") {
        compareBounds(b.schema, a.schema, io, path, found, both, []);
      }
    } else {
      found.push(`${path}: ${kind} became ${now}`);
    }
    return;
  }
  switch (kind) {
    case "object":
      compareObjects(b.schema, a.schema, io, path, found, both, gained);
      break;
    case "array":
      if (b.schema.items !== undefined && a.schema.items !== undefined) {
        breaksOf(b.schema.items, a.schema.items, io, `${path}[]`, found, both, gained);
      }
      compareBounds(b.schema, a.schema, io, path, found, both, gained);
      break;
    case "enum":
      compareValues(wordsOf(b.schema), wordsOf(a.schema), io, path, found, both, gained);
      break;
    case "string":
      compareBounds(b.schema, a.schema, io, path, found, both, gained);
      for (const key of ["pattern", "format"]) {
        if (b.schema[key] !== undefined && b.schema[key] !== a.schema[key]) {
          found.push(`${path}: ${key} changed`);
        }
        if (
          (io === "input" || both) &&
          b.schema[key] === undefined &&
          a.schema[key] !== undefined
        ) {
          const who = io === "input" ? "a sender" : "a console";
          found.push(`${path}: ${key} asked for now, which ${who} of before may not meet`);
        }
      }
      break;
    case "number":
    case "integer":
      compareBounds(b.schema, a.schema, io, path, found, both, gained);
      break;
    default:
      break;
  }
}

function compareObjects(before, after, io, path, found, both, gained) {
  const bp = before.properties ?? {};
  const ap = after.properties ?? {};
  const br = new Set(before.required ?? []);
  const ar = new Set(after.required ?? []);
  /** A field this command refuses an answer without: required, and no default to fill it. */
  const needed = (key) => ar.has(key) && ap[key]?.default === undefined;
  for (const key of Object.keys(bp)) {
    const at = `${path}.${key}`;
    if (!(key in ap)) {
      found.push(`${at}: removed`);
      continue;
    }
    if (io === "output" && br.has(key) && !ar.has(key)) {
      found.push(`${at}: no longer always there, which a reader of before expects`);
    }
    if (io === "output" && both && !br.has(key) && needed(key)) {
      found.push(`${at}: required now, which a console of before may leave out`);
    }
    if (io === "input" && !br.has(key) && ar.has(key)) {
      found.push(`${at}: required now, which a sender of before leaves out`);
    }
    if (io === "input" && br.has(key) && !ar.has(key)) {
      gained.push(`${at}: may be left out`);
    }
    breaksOf(bp[key], ap[key], io, at, found, both, gained);
  }
  for (const key of Object.keys(ap)) {
    if (key in bp) {
      continue;
    }
    if (io === "input" && ar.has(key)) {
      found.push(`${path}.${key}: added as required, which a sender of before leaves out`);
    } else if (io === "input" && before.additionalProperties === false) {
      gained.push(
        `${path}.${key}: a key more, where a console of before refuses the keys it does not know`,
      );
    }
    if (io === "output" && both && needed(key)) {
      found.push(`${path}.${key}: added as required, which a console of before does not send`);
    }
  }
  // What it does with the keys it has no name for: each held to one schema, as a map's are,
  // refused, or passed over.
  const was = before.additionalProperties;
  const is = after.additionalProperties;
  if (typeof was === "object" && typeof is === "object") {
    breaksOf(was, is, io, `${path}[*]`, found, both, gained);
  } else if (typeof was === "object") {
    found.push(`${path}[*]: removed`);
  } else if (io === "input" && was !== false && is === false) {
    found.push(`${path}: refuses the keys it does not know, which a sender of before may send`);
  } else if (io === "input" && was === false && is !== false) {
    gained.push(`${path}: keys it does not know passed over, which a console of before refuses`);
  }
  if (before.propertyNames !== undefined || after.propertyNames !== undefined) {
    const names = (schema) => schema.propertyNames ?? { type: "string" };
    breaksOf(names(before), names(after), io, `${path}.<name>`, found, both, gained);
  }
}

/** Enum values: a reader has a fixed set, so an answer may not gain one, nor lose one that a console of before sends; a sender may not lose one, and what it gains is noted. */
function compareValues(before, after, io, path, found, both, gained) {
  const was = new Set(before.map((value) => JSON.stringify(value)));
  const is = new Set(after.map((value) => JSON.stringify(value)));
  if (io === "output") {
    for (const value of is) {
      if (!was.has(value)) {
        found.push(`${path}: value ${value} added, which a reader of before refuses`);
      }
    }
    for (const value of both ? was : []) {
      if (!is.has(value)) {
        found.push(`${path}: value ${value} read no longer, which a console of before may send`);
      }
    }
  } else {
    for (const value of was) {
      if (!is.has(value)) {
        found.push(`${path}: value ${value} removed, which a sender of before may send`);
      }
    }
    gained.push(
      ...[...is].filter((value) => !was.has(value)).map((v) => `${path}: value ${v} added`),
    );
  }
}

/**
 * Members of a union, each compared as a field is: an answer may not gain a member that no
 * member of before reads, and a sender may not lose one that no member of now takes. A member
 * that only gained what the other side ignores, an object with a field more, is still the
 * member it was; one with another value, another kind or a field gone is not. Held the other
 * way, a member of now is held to the member of before it is: a field it requires now is one
 * this command refuses that member without, as the console of before sends it. A member a
 * sender may send now that is none of before is noted, as is what one of them gained.
 */
function compareMembers(before, after, io, path, found, both, gained) {
  const fits = (older, newer) => {
    const broken = [];
    breaksOf(older, newer, io, path, broken, false);
    return broken.length === 0;
  };
  const gone = before.filter((older) => !after.some((newer) => fits(older, newer)));
  const come = after.filter((newer) => !before.some((older) => fits(older, newer)));
  if (gone.length === 1 && come.length === 1) {
    // One left over on either side is one member that changed: what changed of it is said.
    breaksOf(gone[0], come[0], io, path, found, both, gained);
    const others = (members, one) => members.filter((member) => member !== one);
    compareMembers(others(before, gone[0]), others(after, come[0]), io, path, found, both, gained);
    return;
  }
  if (io === "output") {
    for (const member of after) {
      const older = before.find((candidate) => fits(candidate, member));
      if (older === undefined) {
        found.push(`${path}: a member of the union was added, which a reader of before refuses`);
      } else if (both) {
        breaksOf(older, member, io, path, found, both);
      }
    }
    if (both && gone.length > 0) {
      found.push(`${path}: a member of the union was removed, which a console of before may send`);
    }
  } else {
    const known = new Set();
    for (const member of before) {
      const [nearest] = after
        .filter((newer) => fits(member, newer))
        .map((newer) => {
          const more = [];
          breaksOf(member, newer, io, path, [], false, more);
          return { newer, more };
        })
        .sort((a, b) => a.more.length - b.more.length);
      if (nearest === undefined) {
        found.push(`${path}: a member of the union was removed, which a sender of before may send`);
      } else {
        known.add(nearest.newer);
        gained.push(...nearest.more);
      }
    }
    if (after.some((newer) => !known.has(newer) && !before.some((older) => same(older, newer)))) {
      gained.push(`${path}: a member of the union added`);
    }
  }
}

/** A whole number's bounds in one word each: above 0 is from 1 on, and is written both ways. */
function wholeBounds(schema) {
  if (schema.type !== "integer") {
    return schema;
  }
  const { exclusiveMinimum: above, exclusiveMaximum: below, ...rest } = schema;
  return {
    ...rest,
    ...(above === undefined ? {} : { minimum: Math.max(above + 1, rest.minimum ?? above + 1) }),
    ...(below === undefined ? {} : { maximum: Math.min(below - 1, rest.maximum ?? below - 1) }),
  };
}

/** Bounds: a sender may not be narrowed, a reader may not be widened past what it refuses, nor narrowed below what a console of before sends; what a sender is widened by is noted. */
function compareBounds(older, newer, io, path, found, both, gained) {
  const before = wholeBounds(older);
  const after = wholeBounds(newer);
  const moved = (key, was, is, narrowed, widened) => {
    const line = `${path}: ${key} ${was ?? "none"} became ${is ?? "none"}`;
    if (io === "input" ? narrowed : widened) {
      found.push(line);
    } else if (io === "input" && widened) {
      gained.push(line);
    } else if (io === "output" && both && narrowed) {
      found.push(`${line}, which a console of before may not meet`);
    }
  };
  for (const key of LOWER) {
    const was = before[key];
    const is = after[key];
    const narrowed = is !== undefined && (was === undefined || is > was);
    const widened = was !== undefined && (is === undefined || is < was);
    moved(key, was, is, narrowed, widened);
  }
  for (const key of UPPER) {
    const was = before[key];
    const is = after[key];
    const narrowed = is !== undefined && (was === undefined || is < was);
    const widened = was !== undefined && (is === undefined || is > was);
    moved(key, was, is, narrowed, widened);
  }
}

/** Every REST schema of the package as JSON Schema, by name, in a stable order. */
function contractOf(z, schemas) {
  const contract = {};
  for (const name of Object.keys(schemas).sort()) {
    const schema = schemas[name];
    if (NAME.test(name) && typeof schema === "object" && schema !== null && "_zod" in schema) {
      contract[name] = z.toJSONSchema(schema, { io: ioOf(name), unrepresentable: "any" });
    }
  }
  return contract;
}

/**
 * What is wrong with what a request gained since the last release: a gain nobody wrote down, one
 * written down without a word of who sends it, and one written down that is none.
 */
export function gainProblems(gained, noted) {
  const known = new Set(gained);
  return [
    ...[...known].filter((line) => !Object.hasOwn(noted, line)),
    ...Object.entries(noted)
      .filter(([line, why]) => known.has(line) && !/\S+\s+\S+/.test(String(why)))
      .map(([line]) => `${line}: ${GAINS} names it and does not say who sends it, and when`),
    ...Object.keys(noted)
      .filter((line) => !known.has(line))
      .map((line) => `${line}: ${GAINS} names it, and no request gained it: take the entry out`),
  ];
}

/**
 * What of a comparison's findings goes by its name, and what does not: the findings nobody named,
 * those that are named, each with the changeset it goes with, and the names that fit no finding.
 * One that begins `*.` names a field by the end of its line, in every schema it stands in.
 */
export function namedOf(found, taken) {
  const names = [...namedIn(taken)].filter(([name]) => ofRest(name));
  const fits = (name, line) =>
    name === line || (name.startsWith("*.") && line.endsWith(name.slice(1)));
  const of = (line) => names.find(([name]) => fits(name, line));
  return {
    unnamed: found.filter((line) => of(line) === undefined),
    goes: new Map(found.flatMap((line) => (of(line) === undefined ? [] : [[line, of(line)[1]]]))),
    idle: names.filter(([name]) => !found.some((line) => fits(name, line))),
  };
}

const floorsOf = (taken) =>
  `console takes commands from ${taken.client}, command takes consoles from ${taken.console}`;

async function main() {
  const [{ z }, schemas, compat] = await Promise.all([
    import(pathToFileURL(resolve(PACKAGE, "node_modules/zod/index.js")).href),
    built("schemas.js"),
    built("compat.js"),
  ]);
  /** The floors as the package holds them: the console's on the command, and the command's on the console. */
  const floors = {
    client: compat.CLIENT_POLICY.atLeast ?? "0.0.0",
    console: compat.CONSOLE_AT_LEAST,
  };
  const current = { floors, schemas: contractOf(z, schemas) };
  const count = Object.keys(current.schemas).length;
  // Before the first release that keeps its contract there is no console out that a command of
  // now works with, and so none that would refuse it, and nothing to hold a change to.
  const { version } = JSON.parse(readFileSync(`${PACKAGE}/package.json`, "utf8"));
  const released = keeps(version);

  const recording = process.argv.includes("--record");
  if (recording || process.argv.includes("--write")) {
    // Taken by hand it would hold a break for what was released, and nobody would be shown it.
    if (!recording && (released || !takesAway(pendingChangesets()))) {
      process.stderr.write(
        `rest contract: the step that versions a release takes the snapshot, and nobody by hand${released ? `: what a change takes away of the contract is named in ${TAKEN}, under the changeset that says why (${PROMISE})` : " but, before 0.9.0 is out, in a change that takes something away, and no pending changeset begins `Breaking:`, `Security:` or `Forced:`"}. ${SNAPSHOT} stays as it is\n`,
      );
      process.exit(1);
    }
    writeFileSync(SNAPSHOT, `${JSON.stringify(current, null, 2)}\n`);
    writeFileSync(GAINS, "{}\n");
    process.stdout.write(
      `rest contract: ${count} schemas written to ${SNAPSHOT} at the floors (${floorsOf(floors)})\n`,
    );
    process.exit(0);
  }

  if (!existsSync(SNAPSHOT)) {
    process.stderr.write(
      `rest contract: no snapshot at ${SNAPSHOT}: put it back as the last release took it\n`,
    );
    process.exit(1);
  }
  const snapshot = JSON.parse(readFileSync(SNAPSHOT, "utf8"));
  const differs = [];
  const more = [];
  for (const [name, before] of Object.entries(snapshot.schemas)) {
    const after = current.schemas[name];
    if (after === undefined) {
      differs.push(`${name}: removed`);
      continue;
    }
    breaksOf(before, after, ioOf(name), name, differs, true, more);
  }
  const found = ofThePromise(differs);
  const gained = ofThePromise(more);
  const listIn = (path) => (existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {});
  const { unnamed, goes, idle } = namedOf(found, released ? listIn(TAKEN) : {});
  if (unnamed.length > 0) {
    const last = released
      ? `The change that takes it away names it in ${TAKEN}, under the file name of the pending changeset that says why, as it stands above; one that begins \`*.\` names a field by the end of its line, in every schema it stands in.`
      : `Until 0.9.0 is out the change that takes it away takes the snapshot again: ${RETAKE}.`;
    process.stderr.write(
      `rest contract: ${unnamed.length} change(s) break what passes between the command and the console:${listed(unnamed)}\nWhat a release keeps of the REST API goes as ${PROMISE} says. Keep the old way beside the new, and announce it in a changeset that begins \`Deprecated:\`. Take it away at a line's first release, under \`Breaking:\`, with the floor of the side it breaks for at the release that announced it: in ${COMPAT}, CLIENT_POLICY.atLeast for what an older command cannot read or send, CONSOLE_AT_LEAST for what the command needs of the console. Only what cannot wait goes at once, under \`Security:\` or \`Forced:\`. ${last} A field an answer gains is read as optional, and breaks nothing.\n`,
    );
  }
  for (const [name, changeset] of idle) {
    process.stderr.write(
      `rest contract: ${TAKEN} names \`${name}\`, and nothing of the contract changed so: take it out from under ${changeset}\n`,
    );
  }
  const noted = listIn(GAINS);
  const unsaid = released ? gainProblems(gained, noted) : [];
  if (unsaid.length > 0) {
    process.stderr.write(
      `rest contract: ${unsaid.length} thing(s) a request may say now that a console of before refuses:${listed(unsaid)}\nA command works with the consoles of its own line and of the lines next to it (ADR-0038), those that do not know this change among them. So the console takes it from its next release on, and nothing sends it to one of before: ${GAINS} says so, the line above as the key and one sentence of who sends it, and to which console. A command sends it by the version every answer names (\`console-version\`), or to every console once each it works with takes it, which is where CONSOLE_AT_LEAST in ${COMPAT} is a release that did.\n`,
    );
  }
  if (unnamed.length > 0 || idle.length > 0 || unsaid.length > 0) {
    process.exit(1);
  }
  process.stdout.write(
    `rest contract: ${count} schemas, within the snapshot at the floors (${floorsOf(floors)})${released && gained.length > 0 ? `; ${gained.length} thing(s) a request gained, each with who sends it` : ""}${goes.size === 0 ? "" : `, but for ${goes.size === 1 ? "1 change that goes" : `${goes.size} changes that go`} ${goesWith([...goes.keys()], goes)}`}\n`,
  );
}

// Run as the check; imported, by its test, it only lends the comparison.
if (import.meta.main) {
  await main();
}
