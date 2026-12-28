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
 * The keys of a file as its schema takes them, one a line by its path: a key that must be there
 * is marked, a key of a list's items stands under `[]`, one of a map under `*` and the map's own
 * keys as `<name>`. A key that takes one of a few words has a line for each, and one for each
 * bound of its value. `free` says of a path that its values are not kept, only its name. What a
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
        ...boundsOf(one, path),
      ]) {
        lines.add(line);
      }
    }
    for (const member of one.anyOf ?? []) {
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
