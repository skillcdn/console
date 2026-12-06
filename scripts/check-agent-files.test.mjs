// Holds the check of the files an agent is handed (scripts/check-agent-files.mjs, ADR-0212) to
// what it says: which files it measures, where it warns and where it fails.
import assert from "node:assert/strict";
import { test } from "node:test";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import * as check from "./check-agent-files.mjs";

const { CHAIN_BYTES, FAIL_BYTES, FAIL_LINES, isChecked, judge, linesOf, WARN_BYTES } = check;
const of = (entries) => new Map(Object.entries(entries));
const sized = (bytes, lines = 10) => ({ bytes, lines });

test("measures the agreement at the root and in a folder, the rules given by path and the index", () => {
  for (const file of [
    "AGENTS.md",
    "CLAUDE.md",
    "apps/console/AGENTS.md",
    "packages/console/src/styles/AGENTS.md",
    "deploy/AGENTS.override.md",
    ".claude/rules/workspaces.md",
    "docs/architecture.md",
  ]) {
    assert.equal(isChecked(file), true, file);
  }
});

test("leaves alone a page that is opened when asked for, and what a desk is set up with", () => {
  for (const file of [
    "README.md",
    "docs/agreement/gotchas.md",
    "docs/architecture/vocabulary.md",
    "apps/console/README.md",
    ".claude/rules/notes.txt",
    ".claude/settings.json",
    "examples/agent-desk/AGENTS.md",
    "examples/person-desk/CLAUDE.md",
    "packages/console/template/desk/AGENTS.md",
    "docs/MY-AGENTS.md",
  ]) {
    assert.equal(isChecked(file), false, file);
  }
});

test("counts a last line with or without its newline", () => {
  assert.equal(linesOf("one\ntwo\n"), 2);
  assert.equal(linesOf("one\ntwo"), 2);
  assert.equal(linesOf("one\n\n"), 2);
});

test("says nothing of files within their size, at the bounds themselves too", () => {
  const { warnings, failures } = judge(
    of({ "AGENTS.md": sized(WARN_BYTES, FAIL_LINES), "apps/console/AGENTS.md": sized(100) }),
  );
  assert.deepEqual(warnings, []);
  assert.deepEqual(failures, []);
});

test("names a file past eight kibibytes as growing long, and does not fail on it", () => {
  const { warnings, failures } = judge(of({ "AGENTS.md": sized(WARN_BYTES + 1) }));
  assert.deepEqual(warnings, [
    `AGENTS.md: ${WARN_BYTES + 1} bytes, over the ${WARN_BYTES} it should stay under`,
  ]);
  assert.deepEqual(failures, []);
  assert.deepEqual(judge(of({ "AGENTS.md": sized(FAIL_BYTES) })).failures, []);
});

test("fails on a file past twelve kibibytes, or past two hundred lines, and says both", () => {
  const { warnings, failures } = judge(
    of({
      "CLAUDE.md": sized(FAIL_BYTES + 1, FAIL_LINES + 1),
      "docs/architecture.md": sized(500, FAIL_LINES + 1),
    }),
  );
  assert.deepEqual(warnings, []);
  assert.deepEqual(failures, [
    `CLAUDE.md: ${FAIL_BYTES + 1} bytes, over the ${FAIL_BYTES} allowed`,
    `CLAUDE.md: ${FAIL_LINES + 1} lines, over the ${FAIL_LINES} allowed`,
    `docs/architecture.md: ${FAIL_LINES + 1} lines, over the ${FAIL_LINES} allowed`,
  ]);
});

test("fails where the agreement from the root down to a folder passes what is read together", () => {
  const each = Math.floor(CHAIN_BYTES / 4) + 1;
  const { failures } = judge(
    of({
      "AGENTS.md": sized(each),
      "packages/AGENTS.md": sized(each),
      "packages/console/AGENTS.md": sized(each),
      "packages/console/src/styles/AGENTS.md": sized(each),
      "apps/console/AGENTS.md": sized(each),
      "CLAUDE.md": sized(each),
    }),
  );
  // Each file is within its own size; the folder four files deep is the one line too long, and a
  // folder with no file of its own between two that have one adds nothing.
  assert.deepEqual(failures, [
    `packages/console/src/styles/AGENTS.md: ${each * 4} bytes with the AGENTS.md of the folders above it, over the ${CHAIN_BYTES} read together`,
  ]);
});
