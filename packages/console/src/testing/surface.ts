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
  "announced first and taken away at a line's first release, as docs/specs/stability.md says";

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
  readonly $ref?: string;
  readonly $defs?: Readonly<Record<string, Written>>;
}

/**
 * The keys of a file as its schema takes them, one a line by its path: a key that must be there
 * is marked, a key of a list's items stands under `[]`, one of a map under `*`, and a key that
 * takes one of a few words names them. The bounds of a value are not written: a number a
 * deployment or a release tunes is no name.
 */
export function keysOf(schema: unknown): string[] {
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
    for (const member of one.anyOf ?? []) {
      walk(member, path, within);
    }
    const words = one.enum ?? (one.const === undefined ? undefined : [one.const]);
    if (words !== undefined && path !== "") {
      lines.add(`${path} = ${words.map((word) => JSON.stringify(word)).join(" | ")}`);
    }
    for (const [key, value] of Object.entries(one.properties ?? {})) {
      const at = path === "" ? key : `${path}.${key}`;
      lines.add(one.required?.includes(key) === true ? `${at} (required)` : at);
      walk(value, at, within);
    }
    if (one.items !== undefined) {
      walk(one.items, `${path}[]`, within);
    }
    if (typeof one.additionalProperties === "object") {
      walk(one.additionalProperties, `${path}.*`, within);
    }
  };
  walk(root, "", []);
  return [...lines].sort();
}
