import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { expect } from "vitest";

// A record of what a release keeps (docs/specs/stability.md, ADR-0340): a text file in
// `surface/` of the workspace, one name a line, which a test prints from what the code declares
// and compares. A plain run writes nothing, since the workspace's Vitest configuration says
// `update: "none"`; `pnpm surface:write` writes every record again.

/** What a comparison that fails says ahead of the difference. */
const SAID =
  "What the code declares is no longer what its record says. Where the change is meant, take " +
  "the record again with `pnpm surface:write` and commit it with the change. A line added is an " +
  "addition. A line gone, renamed or narrowed takes away something a release keeps: it is " +
  "announced first and taken away at a line's first release, as docs/specs/stability.md says, and " +
  "`pnpm check` holds the record to the last release whoever wrote it again";

/** Compares `lines`, under what the record is of, with `surface/<name>.txt` of this workspace. */
export async function expectRecorded(
  name: string,
  about: readonly string[],
  lines: readonly string[],
): Promise<void> {
  const text = [...about.map((line) => `# ${line}`), "", ...lines, ""].join("\n");
  const file = fileURLToPath(new URL(`../../surface/${name}.txt`, import.meta.url));
  await expect(text, SAID).toMatchFileSnapshot(file);
}

/** A JSON Schema as zod writes one, as far as a record reads it. */
interface Written {
  readonly type?: string | readonly string[];
  readonly properties?: Readonly<Record<string, Written>>;
  readonly required?: readonly string[];
  readonly items?: Written;
  readonly additionalProperties?: Written | boolean;
  readonly propertyNames?: Written;
  readonly anyOf?: readonly Written[];
  readonly oneOf?: readonly Written[];
  readonly enum?: readonly unknown[];
  readonly const?: unknown;
  readonly default?: unknown;
  readonly pattern?: string;
  readonly minLength?: number;
  readonly maxLength?: number;
  readonly minItems?: number;
  readonly maxItems?: number;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly exclusiveMinimum?: number;
  readonly $ref?: string;
  readonly $defs?: Readonly<Record<string, Written>>;
}

/**
 * What a value is held to, a line each behind the name it is of: its bounds, the pattern it
 * matches, and what stands where it is left out. The check of what was released
 * (scripts/check-version-line.mjs) reads these forms, and lets a bound be widened.
 */
function boundsOf(one: Written, name: string): string[] {
  const lines: string[] = [];
  const bound = (words: string, value: number | undefined, of = ""): void => {
    // The largest whole number a program holds exactly is what no bound at all is written as.
    if (value !== undefined && Math.abs(value) !== Number.MAX_SAFE_INTEGER) {
      lines.push(`${name} ${words} ${value}${of}`);
    }
  };
  bound("at least", one.minLength, " characters");
  bound("at most", one.maxLength, " characters");
  bound("at least", one.minItems, " entries");
  bound("at most", one.maxItems, " entries");
  bound("at least", one.minimum);
  bound("at most", one.maximum);
  bound("above", one.exclusiveMinimum);
  if (one.pattern !== undefined) {
    lines.push(`${name} matches ${one.pattern}`);
  }
  if (one.default !== undefined) {
    lines.push(`${name} left out = ${JSON.stringify(one.default)}`);
  }
  return lines;
}

/**
 * What kind of value a schema takes, a line each behind the name it is of: a bound that goes with
 * its key's kind reads as one no longer set, so the kind is said by itself. A value that is one of
 * a few words says them instead, and `null` is such a word; what may be anything says nothing.
 */
function kindsOf(one: Written, name: string): string[] {
  if (one.enum !== undefined || one.const !== undefined) {
    return [];
  }
  return [one.type ?? []].flat().flatMap((type) => {
    switch (type) {
      case "string":
        return [`${name} is a text`];
      case "number":
        return [`${name} is a number`];
      case "integer":
        return [`${name} is a whole number`];
      case "boolean":
        return [`${name} is true or false`];
      case "array":
        return [`${name} is a list`];
      case "object":
        return [
          one.properties === undefined && typeof one.additionalProperties === "object"
            ? `${name} is a map`
            : `${name} is an object`,
        ];
      case "null":
        return [`${name} = null`];
      default:
        throw new Error(`${name}: a record has no word for a value of the kind ${type}`);
    }
  });
}

/**
 * The keys of a file as its schema takes them, one a line by its path: a key that must be there
 * is marked, a key of a list's items stands under `[]`, one of a map under `*` and the map's own
 * keys as `<name>`, which are texts. Each has a line for the kind of its value, or one for each of
 * the words it takes where they are a few, and one for each bound. `free` says of a path that its values are not kept, only its name. What a
 * schema refuses by a rule written in code has no form here, and is held by the schema's tests.
 */
export function keysOf(schema: unknown, free: (path: string) => boolean = () => false): string[] {
  const root = schema as Written;
  const lines = new Set<string>();
  const follow = (one: Written): Written => {
    const name = one.$ref?.replace("#/$defs/", "");
    return name === undefined ? one : (root.$defs?.[name] ?? one);
  };
  const walk = (written: Written, path: string, seen: readonly Written[]): void => {
    const one = follow(written);
    if (seen.includes(one)) {
      return;
    }
    const within = [...seen, one];
    if (path !== "" && !free(path)) {
      const words = one.enum ?? (one.const === undefined ? [] : [one.const]);
      for (const line of [
        ...words.map((word) => `${path} = ${JSON.stringify(word)}`),
        ...(path.endsWith(".<name>") ? [] : kindsOf(one, path)),
        ...boundsOf(one, path),
      ]) {
        lines.add(line);
      }
    }
    for (const member of [...(one.anyOf ?? []), ...(one.oneOf ?? [])]) {
      walk(member, path, within);
    }
    for (const [key, value] of Object.entries(one.properties ?? {})) {
      const at = path === "" ? key : `${path}.${key}`;
      lines.add(one.required?.includes(key) === true ? `${at} (required)` : at);
      walk(value, at, within);
    }
    if (one.items !== undefined) {
      walk(one.items, `${path}[]`, within);
    }
    if (one.propertyNames !== undefined) {
      walk(one.propertyNames, `${path}.<name>`, within);
    }
    if (typeof one.additionalProperties === "object") {
      walk(one.additionalProperties, `${path}.*`, within);
    }
  };
  walk(root, "", []);
  return [...lines].sort();
}

/** The words of a record for a value of one of TypeScript's own kinds. */
const KINDS: Readonly<Record<string, string>> = {
  string: "is a text",
  number: "is a number",
  boolean: "is true or false",
};

/**
 * What is said of a member by who reads it: the console, of what someone wrote, that it must be
 * there; anyone else, of what the console wrote, that it may be left out.
 */
const MARKS = {
  console: { must: " (required)", may: "" },
  other: { must: "", may: " (may be left out)" },
} as const;

/** A text cut at `mark` where it stands within no bracket, the empty pieces left out. */
function cut(text: string, mark: string): string[] {
  const pieces: string[] = [];
  let piece = "";
  let depth = 0;
  for (const one of `${text.replaceAll("=>", "")}${mark}`) {
    depth += "({[<".includes(one) ? 1 : ")}]>".includes(one) ? -1 : 0;
    if (one === mark && depth === 0) {
      pieces.push(piece.trim());
      piece = "";
    } else {
      piece += one;
    }
  }
  return pieces.filter((each) => each !== "");
}

/** The interfaces a module declares, as a record says their members. */
export interface Declared {
  /** The interfaces a type of the module's is one of: of `A | B`, both. */
  readonly of: (type: string) => readonly string[];
  /**
   * The members of an interface, each behind `at`, those of an object within one by their path,
   * with a line for the kind of value where the source says one of its own.
   */
  readonly members: (name: string, at: string, reader: keyof typeof MARKS) => string[];
}

/**
 * What a module declares by a type alone, which nothing that runs can list: read from the source
 * as the formatter leaves it, as `exportsOf` reads what is exported. What it cannot read it
 * refuses, so that no member is left out unsaid.
 */
export async function declaredIn(source: URL): Promise<Declared> {
  const text = (await readFile(source, "utf8"))
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
  const bodies = new Map(
    [...text.matchAll(/^(?:export )?interface (\w+)(?:<[^{]*>)? \{\n([\s\S]*?)^\}/gm)].map(
      ([, name = "", body = ""]) => [name, body],
    ),
  );
  const types = new Map(
    [...text.matchAll(/^(?:export )?type (\w+) =([^;]*);/gm)].map(([, name = "", said = ""]) => [
      name,
      cut(said, "|"),
    ]),
  );
  const refused = (what: string) =>
    new Error(`${fileURLToPath(source)}: ${what}, as far as a record reads it`);
  // `seen` are the names on the way to a member: what holds one of its own kind is said once.
  const saysOf = (
    type: readonly string[],
    at: string,
    reader: keyof typeof MARKS,
    seen: readonly string[],
  ): string[] =>
    type.flatMap((one) => {
      const body = /^\{([\s\S]*)\}$/.exec(one)?.[1] ?? bodies.get(one);
      if (body !== undefined) {
        return [
          `${at} is an object`,
          ...(seen.includes(one) ? [] : within(body, `${at}.`, reader, [...seen, one])),
        ];
      }
      const named = types.get(one);
      if (named !== undefined && !seen.includes(one)) {
        return saysOf(named, at, reader, [...seen, one]);
      }
      if (/^(?:"[^"]*"|\d+|null)$/.test(one)) {
        return [`${at} = ${one}`];
      }
      const kind = /^readonly [\s\S]*\[\]$/.test(one) ? "is a list" : KINDS[one];
      return kind === undefined ? [] : [`${at} ${kind}`];
    });
  const within = (
    body: string,
    at: string,
    reader: keyof typeof MARKS,
    seen: readonly string[],
  ): string[] =>
    cut(body, ";").flatMap((member) => {
      const said = /^(?:readonly )?(\w+)(\??)(:|\()([\s\S]*)$/.exec(member);
      if (said === null) {
        throw refused(`"${member}" is no member`);
      }
      const [, name, left, opens, type = ""] = said;
      const mark = MARKS[reader][left === "?" ? "may" : "must"];
      return opens === "("
        ? [`${at}${name}()${mark}`]
        : [`${at}${name}${mark}`, ...saysOf(cut(type, "|"), `${at}${name}`, reader, seen)];
    });
  return {
    of: (type) => {
      const said = types.get(type);
      if (said === undefined) {
        throw refused(`there is no type ${type}`);
      }
      return said;
    },
    members: (name, at, reader) => {
      const body = bodies.get(name);
      if (body === undefined) {
        throw refused(`there is no interface ${name}`);
      }
      return within(body, at, reader, [name]).sort();
    },
  };
}

/**
 * The names an entry point of the package exports, as its source lists them, a type marked as
 * one: every entry point is a list of `export { … } from`, of `export type { … } from` and of
 * `export * from`, whose module is read the same way. A module that declares what it exports is
 * read by its declarations.
 */
export async function exportsOf(source: URL): Promise<string[]> {
  const text = (await readFile(source, "utf8"))
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
  const names = new Set<string>();
  for (const [, types, list = ""] of text.matchAll(/^export (type )?\{([^}]*)\}/gm)) {
    for (const entry of list.split(",")) {
      const words = entry.trim().split(/\s+/);
      const name = words.at(-1) ?? "";
      if (name !== "") {
        names.add(types !== undefined || words[0] === "type" ? `type ${name}` : name);
      }
    }
  }
  for (const [, name = ""] of text.matchAll(/^export \* as (\w+) from/gm)) {
    names.add(name);
  }
  for (const [, from = ""] of text.matchAll(/^export \* from "([^"]+)"/gm)) {
    for (const name of await exportsOf(new URL(from.replace(/\.js$/, ".ts"), source))) {
      names.add(name);
    }
  }
  for (const [, kind, name = ""] of text.matchAll(
    /^export (?:declare |abstract |async )*(const|function|class|interface|type) (\w+)/gm,
  )) {
    names.add(kind === "interface" || kind === "type" ? `type ${name}` : name);
  }
  return [...names].sort();
}
