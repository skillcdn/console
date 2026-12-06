// Holds the check of the files an agent is handed (scripts/check-agent-files.mjs, ADR-0212) to
// what it says: which files it measures, where it warns and where it fails.
import assert from "node:assert/strict";
import { test } from "node:test";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import * as check from "./check-agent-files.mjs";

const {
  CHAIN_BYTES,
  FAIL_BYTES,
  FAIL_LINES,
  IMPORT_DEPTH,
  importedBy,
  importsOf,
  isChecked,
  judge,
  linesOf,
  measure,
  resolveImport,
  WARN_BYTES,
} = check;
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

test("measures a text without the carriage returns a checkout on Windows adds", () => {
  assert.deepEqual(measure("one\r\ntwo\r\n"), { bytes: 8, lines: 2 });
  assert.deepEqual(measure("one\r\ntwo\r\n"), measure("one\ntwo\n"));
  assert.deepEqual(measure(`${String.fromCodePoint(0xe9)}\n`), { bytes: 3, lines: 1 });
});

test("reads an import as Claude Code does, and none in code or in an address", () => {
  const text = [
    "@AGENTS.md",
    "Read `@skillcdn/core` and @docs/agreement/gotchas.md.",
    "```",
    "packages/console  @skillcdn/console, on npm",
    "```",
    "Write to someone@example.com.",
    "  - @CONTRIBUTING.md, with the rest",
  ].join("\r\n");
  assert.deepEqual(importsOf(text), ["AGENTS.md", "docs/agreement/gotchas.md", "CONTRIBUTING.md"]);
});

test("resolves an import beside the file that names it, and none out of the repository", () => {
  assert.equal(resolveImport("CLAUDE.md", "AGENTS.md"), "AGENTS.md");
  assert.equal(resolveImport("apps/console/AGENTS.md", "../../docs/a.md"), "docs/a.md");
  assert.equal(resolveImport("apps/console/AGENTS.md", "notes.md"), "apps/console/notes.md");
  assert.equal(resolveImport("CLAUDE.md", "../elsewhere.md"), undefined);
  assert.equal(resolveImport("CLAUDE.md", "~/.claude/mine.md"), undefined);
  assert.equal(resolveImport("CLAUDE.md", "/etc/passwd"), undefined);
});

test("follows what a file imports, and what that imports, each file once", () => {
  const files = {
    "CLAUDE.md": "# CLAUDE.md\n\n@AGENTS.md\n",
    "AGENTS.md": "one\r\ntwo\r\n@docs/agreement/gotchas.md\r\n",
    "docs/agreement/gotchas.md": "gotcha\n@../../AGENTS.md and @missing.md\n",
  };
  const read = (file) => files[file];
  assert.deepEqual(importedBy("CLAUDE.md", read), {
    bytes: 35 + 40,
    lines: 3 + 2,
    files: ["AGENTS.md", "docs/agreement/gotchas.md"],
  });
  assert.deepEqual(importedBy("docs/agreement/gotchas.md", read).files, ["AGENTS.md"]);
});

test("follows imports as deep as Claude Code does and no deeper", () => {
  const read = (file) => {
    const n = Number(/^(\d+)\.md$/.exec(file)?.[1]);
    return Number.isNaN(n) ? undefined : `${n}\n@${n + 1}.md\n`;
  };
  assert.equal(importedBy("0.md", read).files.length, IMPORT_DEPTH);
});

test("names a file growing long or too long with what it imports", () => {
  const imports = (bytes, lines = 92) => ({ bytes, lines, files: ["AGENTS.md"] });
  const growing = judge(of({ "CLAUDE.md": { ...sized(11, 1), imported: imports(WARN_BYTES) } }));
  assert.deepEqual(growing.warnings, [
    `CLAUDE.md: ${WARN_BYTES + 11} bytes with what it imports (AGENTS.md), over the ${WARN_BYTES} it should stay under`,
  ]);
  assert.deepEqual(growing.failures, []);
  const long = judge(
    of({ "CLAUDE.md": { ...sized(11, 1), imported: imports(FAIL_BYTES, FAIL_LINES) } }),
  );
  assert.deepEqual(long.failures, [
    `CLAUDE.md: ${FAIL_BYTES + 11} bytes with what it imports (AGENTS.md), over the ${FAIL_BYTES} allowed`,
    `CLAUDE.md: ${FAIL_LINES + 1} lines with what it imports (AGENTS.md), over the ${FAIL_LINES} allowed`,
  ]);
  const within = judge(
    of({ "CLAUDE.md": { ...sized(11, 1), imported: imports(WARN_BYTES - 11, FAIL_LINES - 1) } }),
  );
  assert.deepEqual(within, { warnings: [], failures: [] });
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

test("reads an AGENTS.override.md in the place of the AGENTS.md beside it, where the folders are joined", () => {
  const each = Math.floor(CHAIN_BYTES / 4) + 1;
  const { failures } = judge(
    of({
      "AGENTS.md": sized(each),
      "a/AGENTS.md": sized(each),
      "a/b/AGENTS.override.md": sized(each),
      "a/b/AGENTS.md": sized(10),
      "a/b/c/AGENTS.md": sized(each),
    }),
  );
  assert.deepEqual(failures, [
    `a/b/c/AGENTS.md: ${each * 4} bytes with the AGENTS.md of the folders above it, over the ${CHAIN_BYTES} read together`,
  ]);
});
