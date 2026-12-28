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

/** Whether a source is of the set a test or its support is: it serves nobody. */
const isTestOnly = (file: string): boolean =>
  file.startsWith("testing/") || file.endsWith(".test.ts");

/** What only this directory holds: the control database, and the modules that keep every workspace at once. */
const HELD = (file: string): boolean =>
  file.startsWith("db/control/") ||
  ["tenancy/registry.ts", "tenancy/units.ts", "tenancy/front.ts", "tenancy/serve.ts"].includes(
    file,
  );

function crossings(): string[] {
  return sourcesUnder(SOURCES).flatMap((path) => {
    const file = named(path);
    if (file.startsWith("tenancy/") || file.startsWith("db/control/") || isTestOnly(file)) {
      return [];
    }
    return importsOf(path, readFileSync(path, "utf8"))
      .filter((imported) => HELD(imported) || imported.startsWith("tenancy/"))
      .map((imported) => `${file} -> ${imported}`);
  });
}

describe("the line around what holds every workspace", () => {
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

  it("hands a unit nothing of the control database: the roles a unit is built from name none of it", () => {
    for (const file of ["roles/api.ts", "roles/worker.ts", "http/app.ts"]) {
      const text = readFileSync(join(SOURCES, file), "utf8");
      expect(importsOf(join(SOURCES, file), text).filter(HELD), file).toEqual([]);
      expect(text, file).not.toMatch(/WorkspacesConfig|ControlDatabase|ControlConfig/);
    }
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
