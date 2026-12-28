import { fileURLToPath } from "node:url";
import { expect } from "vitest";
import type * as z from "zod";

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

/**
 * What a schema says a value may be, a line each as the records write them: the words of a
 * closed list, the bounds of a number, the lengths of a text, its pattern. A check the schema
 * makes by a function of its own is in none of them.
 */
export function limitsOf(name: string, said: z.core.JSONSchema.BaseSchema): string[] {
  // The most a whole number may be is said of every one, and bounds none of them.
  const line = (kind: string, value: unknown, unit = "") =>
    typeof value !== "number" || value === Number.MAX_SAFE_INTEGER
      ? []
      : [`${name} ${kind} ${value}${unit}`];
  return [
    ...(said.enum ?? []).map((word) => `${name} = ${JSON.stringify(word)}`),
    ...line("at least", said.minimum),
    ...line("above", said.exclusiveMinimum),
    ...line("at most", said.maximum),
    ...line("at least", said.minLength, " characters"),
    ...line("at most", said.maxLength, " characters"),
    ...(said.pattern === undefined ? [] : [`${name} matches ${said.pattern}`]),
  ];
}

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
