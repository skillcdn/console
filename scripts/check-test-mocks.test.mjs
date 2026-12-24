// Holds the check of the tests that share a worker (scripts/check-test-mocks.mjs) to what it
// says: which files it reads, and what it finds in them.
import assert from "node:assert/strict";
import { test } from "node:test";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import * as check from "./check-test-mocks.mjs";

const { isChecked, mocksIn } = check;

test("reads the tests of the package that share a worker, and their helpers", () => {
  for (const file of [
    "packages/console/src/client.test.ts",
    "packages/console/src/cli/unsent.test.ts",
    "packages/console/src/components/board.test.tsx",
    "packages/console/src/cli/testing/cli.ts",
    // No folder of the package but the runner's own is apart.
    "packages/console/src/cli/runner/any.test.ts",
  ]) {
    assert.equal(isChecked(file), true, file);
  }
});

test("leaves alone the runner's tests, which are each in a world of their own, and what is no test of the package", () => {
  for (const file of [
    "packages/console/src/runner/process.test.ts",
    "packages/console/src/runner/testing/runner.ts",
    "packages/console/src/cli/unsent.ts",
    "packages/console/template/src/index.test.ts",
    "apps/console/src/previews/draw.test.ts",
    "packages/console/src/cli/notes.test.md",
  ]) {
    assert.equal(isChecked(file), false, file);
  }
});

test("finds a mock wherever it stands in the file, by its line", () => {
  assert.deepEqual(
    mocksIn(
      [
        'import { it, vi } from "vitest";',
        'vi.mock("node:fs/promises");',
        'it("reads", () => {',
        '  vi.mock("./a.js", () => ({}));',
        '  vi.mock<typeof import("./b.js")>("./b.js");',
        "  vi",
        '    .mock("./c.js");',
        "});",
        'vitest.mock("./d.js");',
      ].join("\n"),
    ),
    [2, 4, 5, 6, 9],
  );
});

test("finds none in what replaces a module inside a test, or a function", () => {
  assert.deepEqual(
    mocksIn(
      [
        "vi.resetModules();",
        'vi.doMock("node:fs/promises", async (original) => original());',
        'vi.doUnmock("node:fs/promises");',
        "vi.mocked(read).mockReturnValue(1);",
        "vi.fn().mockImplementation(() => 1);",
        "envi.mock(1);",
      ].join("\n"),
    ),
    [],
  );
});
