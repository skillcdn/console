import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// What keeps a request in its own workspace is that nothing but this directory can reach
// another's (ADR-0360, ADR-0363): the control database's handle and queries, the registry, and
// the units a process keeps are imported here and nowhere else, so that no route, job or query
// of a board is ever written with a way to another board in its hands. This reads the sources
// for an import that crosses that line.

const SOURCES = fileURLToPath(new URL("..", import.meta.url));

function sourcesUnder(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      return sourcesUnder(path);
    }
    return entry.name.endsWith(".ts") ? [path] : [];
  });
}

/** A path under the sources, written with `/` whatever the machine. */
const named = (path: string): string => relative(SOURCES, path).split(sep).join("/");

/** Every module a source names: imported, imported when needed, or handed on. */
const NAMED = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)["'`]([^"'`]+)["'`]/g;

/** The sources a file names among this app's own, as paths under the sources. */
function importsOf(path: string, text: string): string[] {
  return [...text.matchAll(NAMED)]
    .map((match) => match[1] ?? "")
    .filter((name) => name.startsWith("."))
    .map((name) => named(resolve(dirname(path), name)).replace(/\.js$/, ".ts"));
}

/** A source without the imports that are types alone, which carry nothing into the process. */
const valuesOf = (text: string): string => text.replace(/\b(?:import|export)\s+type\s[^;]*;/g, "");

/** Whether a source is of the set a test or its support is: it serves nobody. */
const isTestOnly = (file: string): boolean =>
  file.startsWith("testing/") || file.endsWith(".test.ts");

/** What only this directory holds: the control database, and the modules that keep every workspace at once. */
const HELD = (file: string): boolean =>
  file.startsWith("db/control/") ||
  ["tenancy/registry.ts", "tenancy/units.ts", "tenancy/front.ts", "tenancy/serve.ts"].includes(
    file,
  );

/** Whether a source is on this side of the line. */
const isWithin = (file: string): boolean =>
  file.startsWith("tenancy/") || file.startsWith("db/control/") || file.startsWith("operator/");

/** The names of what holds every workspace, however a file comes by them. */
const OF_THEM_ALL =
  /\b(?:WorkspacesConfig|ControlConfig|ControlDatabase|createControlDatabase|WorkspaceRegistry|openRegistry|WorkspaceRow|createUnits|UnitsOptions|createFront|listWorkspaceRows)\b/;

/** What the operator's code may take of what is held (ADR-0367): the registry's rows, and the rules a word is read by. */
const OPERATORS_MAY = (imported: string): boolean =>
  imported.startsWith("db/control/") ||
  [
    "tenancy/half-made.ts",
    "tenancy/host.ts",
    "tenancy/limits.ts",
    "tenancy/names.ts",
    "tenancy/standing.ts",
  ].includes(imported);

function crossings(): string[] {
  return sourcesUnder(SOURCES).flatMap((path) => {
    const file = named(path);
    if (isWithin(file) || isTestOnly(file)) {
      return [];
    }
    return importsOf(path, readFileSync(path, "utf8"))
      .filter((imported) => HELD(imported) || imported.startsWith("tenancy/"))
      .map((imported) => `${file} -> ${imported}`);
  });
}

/** Every source is read, which was seen to take over a minute on a machine that does much else. */
const READING = { timeout: 300_000 } as const;

describe("the line around what holds every workspace", READING, () => {
  it("is crossed by the process's entry alone, into the roles", () => {
    expect(crossings().sort()).toEqual(["main.ts -> tenancy/roles.ts"]);
  });

  it("keeps a board's tables out of the control database's queries", () => {
    const control = sourcesUnder(join(SOURCES, "db", "control")).flatMap((path) =>
      importsOf(path, readFileSync(path, "utf8"))
        .filter((imported) => imported === "db/schema.ts")
        .map((imported) => `${named(path)} -> ${imported}`),
    );
    expect(control).toEqual([]);
  });

  it("is not named beyond it: no file a unit is built from says a word of what holds them all", () => {
    // Every source but this directory's, by a rule and not a list: a type is enough to hand a
    // route the registry through its options, with no import that crosses the line.
    const speaking = sourcesUnder(SOURCES)
      .map((path) => ({ file: named(path), path }))
      .filter(({ file }) => !isWithin(file) && !isTestOnly(file))
      .filter(({ path }) => OF_THEM_ALL.test(readFileSync(path, "utf8")))
      .map(({ file }) => file);
    // The configuration is read in one place, a deployment's of several workspaces with it.
    expect(speaking).toEqual(["config/config.ts"]);
  });

  it("is where a database is opened, beside the roles of one console: nothing else asks for a way in", () => {
    const opening = sourcesUnder(SOURCES)
      .map((path) => ({ file: named(path), path }))
      .filter(({ file }) => !isWithin(file) && !isTestOnly(file) && !file.startsWith("db/"))
      .filter(({ path }) => {
        const text = readFileSync(path, "utf8");
        return /\bcreateDatabase\(|\bfrom\s*["']pg["']/.test(text);
      })
      .map(({ file }) => file);
    expect(opening.sort()).toEqual([
      // A plugin's own role, over the one database its console has (ADR-0133).
      "plugins/sql.ts",
      "roles/admin.ts",
      "roles/api.ts",
      "roles/migrate.ts",
      "roles/reseal.ts",
      "roles/runner.ts",
      "roles/verify.ts",
      "roles/worker.ts",
    ]);
  });

  it("hands the operator's code no workspace's board: numbers through a port, and the registry's rows", () => {
    // Everything it stands on of this app's own, however far down: one that reached a board's
    // queries by way of another module would show here as the same.
    const reached = new Map<string, string>();
    const follow = (path: string, by: string): void => {
      const file = named(path);
      if (reached.has(file) || !file.endsWith(".ts")) {
        return;
      }
      if (file === "db/client.ts" || file === "db/migrate.ts") {
        // What opens a pool at the address it is given, and names the board's tables for whoever
        // reads one; and what brings a database to its schema, and says who holds a lock: the
        // control database is opened and moved with them, and nothing else here is.
        expect(by.startsWith("db/control/"), by).toBe(true);
        return;
      }
      reached.set(file, by);
      for (const imported of importsOf(path, valuesOf(readFileSync(path, "utf8")))) {
        follow(join(SOURCES, imported), file);
      }
    };
    const own = sourcesUnder(join(SOURCES, "operator")).filter((path) => !isTestOnly(named(path)));
    expect(own.length).toBeGreaterThan(2);
    for (const path of own) {
      follow(path, "the operator's code");
      const crossed = importsOf(path, readFileSync(path, "utf8")).filter(
        (imported) =>
          (HELD(imported) || imported.startsWith("tenancy/")) && !OPERATORS_MAY(imported),
      );
      expect(crossed, named(path)).toEqual([]);
    }
    const board = [...reached].filter(
      ([file]) =>
        file.startsWith("db/queries/") ||
        ["db/schema.ts", "tenancy/units.ts", "tenancy/registry.ts", "tenancy/keys.ts"].includes(
          file,
        ),
    );
    expect(board).toEqual([]);
  });

  it("reads an import however it is written", () => {
    const at = join(SOURCES, "http", "rest.ts");
    expect(
      importsOf(
        at,
        [
          'import { a } from "../tenancy/units.js";',
          "import type { b } from '../db/control/client.js';",
          'const c = await import("../tenancy/registry.js");',
          'import "../tenancy/serve.js";',
          'export { d } from "../tenancy/front.js";',
          'import { e } from "@skillcdn/console/api";',
          'import { f } from "./app.js";',
        ].join("\n"),
      ),
    ).toEqual([
      "tenancy/units.ts",
      "db/control/client.ts",
      "tenancy/registry.ts",
      "tenancy/serve.ts",
      "tenancy/front.ts",
      "http/app.ts",
    ]);
  });
});
