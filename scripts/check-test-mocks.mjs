// Fails when a test of the package that shares its worker with others replaces a module with
// `vi.mock`. The tests outside src/runner/ run with `isolate: false`
// (packages/console/vitest.config.ts): a worker loads the modules once for all of its files, so
// what `vi.mock` replaces reaches only what that file is the first to load. Such a test passes
// alone, and beside others as long as the files fall so. One inside a test is found too: the
// test runner refuses it, and sends its writer to the top of the file, where it does this.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import { ofItsFolder } from "./git-env.mjs";

const SOURCES = "packages/console/src/";
/** Its files each have a world of their own. */
const ISOLATED = `${SOURCES}runner/`;

/** Whether a file of the repository, by its path from the root, is a test that shares its worker, or a helper of one. */
export function isChecked(file) {
  return (
    file.startsWith(SOURCES) &&
    !file.startsWith(ISOLATED) &&
    (/\.test\.tsx?$/.test(file) || (/\.tsx?$/.test(file) && file.includes("/testing/")))
  );
}

/** The lines of a text a `vi.mock` stands in, counted from one, by either name the test runner gives `vi`; `vi.doMock` is none. */
export function mocksIn(text) {
  return [...text.matchAll(/\b(?:vi|vitest)\s*\.\s*mock\s*[(<]/g)].map(
    ({ index }) => text.slice(0, index).split("\n").length,
  );
}

function main() {
  // A file not yet committed is checked too, so that a new test is refused before its first commit.
  const files = execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard", SOURCES],
    { env: ofItsFolder(), encoding: "utf8" },
  )
    .split("\0")
    .filter((file) => isChecked(file) && existsSync(file));
  const found = files.flatMap((file) =>
    mocksIn(readFileSync(file, "utf8")).map((line) => `${file}:${line}`),
  );
  if (found.length > 0) {
    process.stderr.write(
      `test mocks: vi.mock in a test that shares its worker; replace the module inside the test, with vi.doMock, and put it back after (packages/console/AGENTS.md, Gotchas):\n  ${found.join("\n  ")}\n`,
    );
    process.exitCode = 1;
    return;
  }
  process.stdout.write(
    `test mocks: ${files.length} files that share a worker, none with vi.mock\n`,
  );
}

if (import.meta.main) main();
