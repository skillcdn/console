// Fails when a file an agent is handed without asking has grown past what a session should carry
// (ADR-0212): AGENTS.md at the root and in a workspace, CLAUDE.md and the rules under
// .claude/rules/. Every session that works there reads such a file whole, and the longer it is,
// the more of the session it takes and the less of it is followed. What does not fit moves to a
// page the file links, with when to read it (docs/agreement/docs.md). The index of the
// architecture is held to the same, so that it stays an index.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

export const WARN_BYTES = 8 * 1024;
export const FAIL_BYTES = 12 * 1024;
export const FAIL_LINES = 200;
// One agent joins the AGENTS.md of every folder from the root down to the one it was started in,
// and adds no further file once the total reaches this.
export const CHAIN_BYTES = 32 * 1024;

const HANDED = new Set(["AGENTS.md", "AGENTS.override.md", "CLAUDE.md"]);
const INDEXES = new Set(["docs/architecture.md"]);
// What a desk is set up with is data here, an example and the template it is held equal to: no
// agent working in this repository is handed it, and its bound is its own (ADR-0174).
const DATA = ["examples/", "packages/console/template/"];

/** Whether a file of the repository, by its path from the root, is one the check measures. */
export function isChecked(file) {
  if (DATA.some((folder) => file.startsWith(folder))) return false;
  if (INDEXES.has(file)) return true;
  if (file.startsWith(".claude/rules/")) return file.endsWith(".md");
  return HANDED.has(file.slice(file.lastIndexOf("/") + 1));
}

/** The lines of a text as an agent counts them: a last line needs no newline to be one. */
export function linesOf(text) {
  return text.replace(/\n$/, "").split("\n").length;
}

/**
 * What is said of the measured files, a path to its bytes and lines: the files growing long,
 * and the ones too long, by themselves or with the AGENTS.md of the folders above them.
 */
export function judge(measured) {
  const warnings = [];
  const failures = [];
  const files = [...measured.keys()].sort();
  for (const file of files) {
    const { bytes, lines } = measured.get(file);
    if (bytes > FAIL_BYTES)
      failures.push(`${file}: ${bytes} bytes, over the ${FAIL_BYTES} allowed`);
    else if (bytes > WARN_BYTES) {
      warnings.push(`${file}: ${bytes} bytes, over the ${WARN_BYTES} it should stay under`);
    }
    if (lines > FAIL_LINES)
      failures.push(`${file}: ${lines} lines, over the ${FAIL_LINES} allowed`);
  }
  for (const file of files) {
    if (file !== "AGENTS.md" && !file.endsWith("/AGENTS.md")) continue;
    const folders = file.split("/").slice(0, -1);
    let total = 0;
    for (let depth = 0; depth <= folders.length; depth += 1) {
      total += measured.get([...folders.slice(0, depth), "AGENTS.md"].join("/"))?.bytes ?? 0;
    }
    if (total > CHAIN_BYTES) {
      failures.push(
        `${file}: ${total} bytes with the AGENTS.md of the folders above it, over the ${CHAIN_BYTES} read together`,
      );
    }
  }
  return { warnings, failures };
}

function main() {
  // A file not yet committed is checked too, so that a new one is measured before its first commit.
  const files = execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    { encoding: "utf8" },
  )
    .split("\0")
    .filter((file) => file.length > 0 && isChecked(file) && existsSync(file));

  const measured = new Map();
  for (const file of files) {
    const content = readFileSync(file);
    measured.set(file, { bytes: content.length, lines: linesOf(content.toString("utf8")) });
  }
  const { warnings, failures } = judge(measured);

  const how =
    "move a part to a page the file links, and say there when it is read (docs/agreement/docs.md)";
  if (warnings.length > 0) {
    process.stderr.write(`agent files: growing long; ${how}:\n  ${warnings.join("\n  ")}\n`);
  }
  if (failures.length > 0) {
    process.stderr.write(`agent files: too long; ${how}:\n  ${failures.join("\n  ")}\n`);
    process.exitCode = 1;
    return;
  }
  const [largest, size] = [...measured].sort((a, b) => b[1].bytes - a[1].bytes)[0] ?? [
    "none",
    { bytes: 0 },
  ];
  process.stdout.write(
    `agent files: ${measured.size} files within their size (the largest, ${largest}, ${size.bytes} bytes)\n`,
  );
}

if (import.meta.main) main();
