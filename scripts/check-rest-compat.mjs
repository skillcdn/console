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
//   `Forced:` at once, where it could not wait.
// - What a request gains and an older console refuses: a word in a closed list, a `null`, a
//   wider bound, a field that may be left out now. It waits for a line's first release, or it is
//   sent only to a console that takes it, and scripts/rest-gains.json says so with one sentence
//   of who sends it and when.
//
// What only adds passes: a new field of an answer, and one of a request that may be left out,
// which a console of before passes over. Before 0.9.0 is versioned no console is out that a
// command of now works with, and what a request gains is not asked about.
//
// The step that versions a release (`pnpm version-packages`) takes the snapshot, with --record,
// so what a patch added is held from that release on. By hand it is taken with `pnpm
// snapshot:rest`, --write, only in a change that takes something away, and is refused where no
// pending changeset says so. Reads the built package, the snapshot and the pending changesets;
// no network. The comparison is exported for its test, scripts/check-rest-compat.test.mjs, which
// needs no build.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import { keeps, pendingChangesets, takesAway } from "./check-version-line.mjs";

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
  /^restAgentSettings(?:Input|MovedInput)?Schema\.settings\.cloud\.[a-z]+: (?!removed|added as required|required now|no longer always there|may be left out)/;
/** The findings of a comparison that are of something a release keeps. */
export const ofThePromise = (lines) => lines.filter((line) => !YOUNG.test(line));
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
  if (Array.isArray(schema.anyOf)) {
    const rest = schema.anyOf.filter((member) => !same(member, { type: "null" }));
    if (rest.length < schema.anyOf.length) {
      const inner = rest.length === 1 ? rest[0] : { ...schema, anyOf: rest };
      return { schema: inner, nullable: true };
    }
  }
  return { schema, nullable: false };
}

/** What kind of value a schema is, as far as the comparison tells kinds apart. */
function kindOf(schema) {
  if (schema.$ref !== undefined) {
    return `ref ${schema.$ref}`;
  }
  if (schema.const !== undefined) {
    return "const";
  }
  if (Array.isArray(schema.enum)) {
    return "enum";
  }
  if (Array.isArray(schema.anyOf)) {
    return "union";
  }
  if (typeof schema.type === "string") {
    return schema.type;
  }
  return "any";
}

/**
 * What `after` breaks of `before` at `path`, written into `found`. An answer (`output`) is read
 * by an older command with the schema it has: it breaks when a field goes or is no longer
 * always there, may be null where it was not, changes its kind, gains a value of an enum or a
 * member of a union, or admits what the older reader's bounds refuse. An input (`input`) is
 * sent by an older command as its schema allows: it breaks when a field goes or becomes
 * required, stops taking null, changes its kind, loses a value or a member, or narrows its
 * bounds. A field more passes, since the other side passes it over. With `both`, an answer is held
 * the other way too, as this command reads it of a console of before: it breaks where a field is
 * required now, one with no default, that was not there at the snapshot or not always. A union's
 * members are matched without it: a member with a field more is still the member it was.
 *
 * What an input takes now and a console of before refuses is written into `gained`, which breaks
 * nobody by itself: whoever sends it to such a console is refused.
 */
export function breaksOf(before, after, io, path, found, both = true, gained = []) {
  const b = unnull(before);
  const a = unnull(after);
  if (io === "output" && !b.nullable && a.nullable) {
    found.push(`${path}: may be null now, which a reader of before refuses`);
  }
  if (io === "input" && b.nullable && !a.nullable) {
    found.push(`${path}: takes no null any more, which a sender of before may send`);
  }
  if (io === "input" && !b.nullable && a.nullable) {
    gained.push(`${path}: null taken`);
  }
  const kind = kindOf(b.schema);
  if (kind === "any") {
    return;
  }
  if (kind !== kindOf(a.schema)) {
    found.push(`${path}: ${kind} became ${kindOf(a.schema)}`);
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
      compareBounds(b.schema, a.schema, io, path, found, gained);
      break;
    case "enum":
      compareValues(b.schema.enum, a.schema.enum, io, path, found, gained);
      break;
    case "const":
      if (!same(b.schema.const, a.schema.const)) {
        found.push(
          `${path}: ${JSON.stringify(b.schema.const)} became ${JSON.stringify(a.schema.const)}`,
        );
      }
      break;
    case "union":
      compareMembers(b.schema.anyOf, a.schema.anyOf, io, path, found, both, gained);
      break;
    case "string":
      compareBounds(b.schema, a.schema, io, path, found, gained);
      for (const key of ["pattern", "format"]) {
        if (b.schema[key] !== undefined && b.schema[key] !== a.schema[key]) {
          found.push(`${path}: ${key} changed`);
        }
        if (io === "input" && b.schema[key] === undefined && a.schema[key] !== undefined) {
          found.push(`${path}: ${key} asked for now, which a sender of before may not meet`);
        }
      }
      break;
    case "number":
    case "integer":
      compareBounds(b.schema, a.schema, io, path, found, gained);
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
    }
    if (io === "output" && both && needed(key)) {
      found.push(`${path}.${key}: added as required, which a console of before does not send`);
    }
  }
  const bAdditional = before.additionalProperties;
  const aAdditional = after.additionalProperties;
  if (typeof bAdditional === "object" && typeof aAdditional === "object") {
    breaksOf(bAdditional, aAdditional, io, `${path}[*]`, found, both, gained);
  }
}

/** Enum values: a reader has a fixed set, so an answer may not gain one; a sender may not lose one, and what it gains is noted. */
function compareValues(before, after, io, path, found, gained) {
  const was = new Set(before.map((value) => JSON.stringify(value)));
  const is = new Set(after.map((value) => JSON.stringify(value)));
  if (io === "output") {
    for (const value of is) {
      if (!was.has(value)) {
        found.push(`${path}: value ${value} added, which a reader of before refuses`);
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
  if (io === "output") {
    for (const member of after) {
      const older = before.find((candidate) => fits(candidate, member));
      if (older === undefined) {
        found.push(`${path}: a member of the union was added, which a reader of before refuses`);
      } else if (both) {
        breaksOf(older, member, io, path, found, both);
      }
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

/** Bounds: a sender may not be narrowed, a reader may not be widened past what it refuses; what a sender is widened by is noted. */
function compareBounds(older, newer, io, path, found, gained) {
  const before = wholeBounds(older);
  const after = wholeBounds(newer);
  const moved = (key, was, is, narrowed, widened) => {
    const line = `${path}: ${key} ${was ?? "none"} became ${is ?? "none"}`;
    if (io === "input" ? narrowed : widened) {
      found.push(line);
    } else if (io === "input" && widened) {
      gained.push(line);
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

  const recording = process.argv.includes("--record");
  if (recording || process.argv.includes("--write")) {
    // By hand the snapshot is taken only where something goes, and a changeset says so: taken
    // again beside any other change it would pass what the check is there to refuse.
    if (!recording && existsSync(SNAPSHOT) && !takesAway(pendingChangesets())) {
      process.stderr.write(
        `rest contract: the step that versions a release takes the snapshot, and nobody by hand but in a change that takes something away: at a line's first release under a changeset that begins \`Breaking:\`, or under \`Security:\` or \`Forced:\` where it could not wait (${PROMISE}). No pending changeset says any of the three, so ${SNAPSHOT} stays as it is\n`,
      );
      process.exit(1);
    }
    writeFileSync(SNAPSHOT, `${JSON.stringify(current, null, 2)}\n`);
    writeFileSync(GAINS, "{}\n");
    process.stdout.write(
      `rest contract: ${count} schemas written to ${SNAPSHOT} at the floors (${floorsOf(floors)})${recording ? "" : `; by hand, for what a pending changeset takes away. The step that versions the release takes it again: nobody does ahead of it`}\n`,
    );
    process.exit(0);
  }

  if (!existsSync(SNAPSHOT)) {
    process.stderr.write(`rest contract: no snapshot at ${SNAPSHOT}; take it with ${RETAKE}\n`);
    process.exit(1);
  }
  const snapshot = JSON.parse(readFileSync(SNAPSHOT, "utf8"));
  if (!same(snapshot.floors, floors)) {
    process.stderr.write(
      `rest contract: the floors moved (${floorsOf(snapshot.floors)} -> ${floorsOf(floors)}) in ${COMPAT}: the snapshot is of the contract at the old floors. Take it again in the same change: ${RETAKE}\n`,
    );
    process.exit(1);
  }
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
  const shown = (lines) => lines.map((line) => `  - ${line}`).join("\n");
  if (found.length > 0) {
    process.stderr.write(
      `rest contract: ${found.length} change(s) break what passes between the command and the console:\n${shown(found)}\nWhat a release keeps of the REST API goes as ${PROMISE} says. Keep the old way beside the new, and announce it in a changeset that begins \`Deprecated:\`. Take it away at a line's first release, under \`Breaking:\`, with the floor of the side it breaks for at the release that announced it: in ${COMPAT}, CLIENT_POLICY.atLeast for what an older command cannot read or send, CONSOLE_AT_LEAST for what the command needs of the console. Only what cannot wait goes at once, under \`Security:\` or \`Forced:\`. The change that takes it away takes the snapshot again: ${RETAKE}. A field an answer gains is read as optional, and breaks nothing.\n`,
    );
  }
  // Before the first release that keeps its contract there is no console out that a command of
  // now works with, and so none that would refuse it.
  const { version } = JSON.parse(readFileSync(`${PACKAGE}/package.json`, "utf8"));
  const released = keeps(version);
  const noted = existsSync(GAINS) ? JSON.parse(readFileSync(GAINS, "utf8")) : {};
  const unsaid = released ? gainProblems(gained, noted) : [];
  if (unsaid.length > 0) {
    process.stderr.write(
      `rest contract: ${unsaid.length} thing(s) a request may say now that a console of before refuses:\n${shown(unsaid)}\nA command works with the consoles of its own line and of the lines next to it (ADR-0038), those that do not know this change among them. There are two ways on. It waits for a line's first release, whose command may ask for the console that takes it (CONSOLE_AT_LEAST in ${COMPAT}). Or it is sent only to a console that takes it, by the version every answer names (\`console-version\`), and ${GAINS} says so: the line above as the key, and one sentence of who sends it, and when.\n`,
    );
  }
  if (found.length > 0 || unsaid.length > 0) {
    process.exit(1);
  }
  process.stdout.write(
    `rest contract: ${count} schemas, within the snapshot at the floors (${floorsOf(floors)})${released && gained.length > 0 ? `; ${gained.length} thing(s) a request gained, each with who sends it` : ""}\n`,
  );
}

// Run as the check; imported, by its test, it only lends the comparison.
if (import.meta.main) {
  await main();
}
