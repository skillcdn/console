// Fails when a file an agent is handed without asking has grown past what a session should carry
// (ADR-0212): AGENTS.md at the root and in a workspace, CLAUDE.md and the rules under
// .claude/rules/. Every session that works there reads such a file whole, and the longer it is,
// the more of the session it takes and the less of it is followed. What does not fit moves to a
// page the file links, with when to read it (docs/agreement/docs.md). The index of the
// architecture is held to the same, so that it stays an index.
//
// A file is measured as an agent is handed it: with every file it imports, since an imported file
// costs every session what it would cost written in the one that imports it, and without the
// carriage returns a checkout on Windows adds to every line, so that the check says the same on
// every system.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import { ofItsFolder } from "./git-env.mjs";

export const WARN_BYTES = 8 * 1024;
export const FAIL_BYTES = 12 * 1024;
export const FAIL_LINES = 200;
// One agent joins the AGENTS.md of every folder from the root down to the one it was started in,
// and adds no further file once the total reaches this.
export const CHAIN_BYTES = 32 * 1024;
// How deep Claude Code follows an import of an imported file.
export const IMPORT_DEPTH = 5;

// A file name is matched as written. A file system that ignores case would hand an agent
// `claude.md` or `agents.md` as well, and `docs/architecture/agents.md` is a page of the
// architecture by that name, which no agent is started beside.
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

/** The bytes and lines of a text as an agent is handed it, without carriage returns before a line's end. */
export function measure(text) {
  const plain = text.replace(/\r\n/g, "\n");
  return { bytes: Buffer.byteLength(plain, "utf8"), lines: linesOf(plain) };
}

/**
 * The paths a text imports, as Claude Code reads a memory file: a word that begins with `@`, at
 * the start of a line or after a space, outside a code span and a fenced block, without the
 * punctuation of the sentence it ends.
 */
export function importsOf(text) {
  const found = [];
  let fence;
  for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
    const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker !== undefined && (fence === undefined || marker.startsWith(fence))) {
      fence = fence === undefined ? marker : undefined;
      continue;
    }
    if (fence !== undefined) continue;
    const outside = line.replace(/`[^`]*`/g, " ");
    for (const match of outside.matchAll(/(?:^|\s)@([^\s`]+)/g)) {
      const name = match[1].replace(/[.,;:!?)]+$/, "");
      if (name.length > 0) found.push(name);
    }
  }
  return found;
}

/**
 * Where an import of a file of the repository leads, as a path from the root: beside the file
 * that names it. An import from the home folder, or out of the repository, is nothing the
 * repository hands, and leads nowhere here.
 */
export function resolveImport(from, name) {
  if (name.startsWith("~") || path.posix.isAbsolute(name)) return undefined;
  const target = path.posix.normalize(path.posix.join(path.posix.dirname(from), name));
  return target.startsWith("../") || target === ".." ? undefined : target;
}

/**
 * What a file brings with it by its imports, followed as Claude Code follows them: the bytes
 * and lines of each file imported, once, and their paths. `read` gives the text of a file of
 * the repository, or nothing where there is none.
 */
export function importedBy(file, read) {
  const seen = new Set([file]);
  const imported = { bytes: 0, lines: 0, files: [] };
  const follow = (from, depth) => {
    const text = read(from);
    if (text === undefined || depth > IMPORT_DEPTH) return;
    for (const name of importsOf(text)) {
      const target = resolveImport(from, name);
      if (target === undefined || seen.has(target)) continue;
      const content = read(target);
      if (content === undefined) continue;
      seen.add(target);
      const { bytes, lines } = measure(content);
      imported.bytes += bytes;
      imported.lines += lines;
      imported.files.push(target);
      follow(target, depth + 1);
    }
  };
  follow(file, 1);
  return imported;
}

const nameOf = (file) => file.slice(file.lastIndexOf("/") + 1);

/**
 * What is said of the measured files, a path to its bytes and lines and what it imports: the
 * files growing long, and the ones too long, by themselves, with what they import, or with the
 * agreement of the folders above them.
 */
export function judge(measured) {
  const warnings = [];
  const failures = [];
  const files = [...measured.keys()].sort();
  for (const file of files) {
    const { bytes, lines, imported } = measured.get(file);
    const total = bytes + (imported?.bytes ?? 0);
    const totalLines = lines + (imported?.lines ?? 0);
    const what =
      imported !== undefined && imported.files.length > 0
        ? ` with what it imports (${imported.files.join(", ")})`
        : "";
    if (total > FAIL_BYTES)
      failures.push(`${file}: ${total} bytes${what}, over the ${FAIL_BYTES} allowed`);
    else if (total > WARN_BYTES) {
      warnings.push(`${file}: ${total} bytes${what}, over the ${WARN_BYTES} it should stay under`);
    }
    if (totalLines > FAIL_LINES)
      failures.push(`${file}: ${totalLines} lines${what}, over the ${FAIL_LINES} allowed`);
  }
  // The agent that joins the folders' files reads, in each folder, AGENTS.override.md where
  // there is one and AGENTS.md otherwise, each as it is written: it follows no import.
  const agreementOf = (folders) =>
    measured.get([...folders, "AGENTS.override.md"].join("/")) ??
    measured.get([...folders, "AGENTS.md"].join("/"));
  for (const file of files) {
    const name = nameOf(file);
    if (name !== "AGENTS.md" && name !== "AGENTS.override.md") continue;
    const folders = file.split("/").slice(0, -1);
    if (agreementOf(folders) !== measured.get(file)) continue;
    let total = 0;
    for (let depth = 0; depth <= folders.length; depth += 1) {
      total += agreementOf(folders.slice(0, depth))?.bytes ?? 0;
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
    { env: ofItsFolder(), encoding: "utf8" },
  )
    .split("\0")
    .filter((file) => file.length > 0 && isChecked(file) && existsSync(file));

  const read = (file) => (existsSync(file) ? readFileSync(file, "utf8") : undefined);
  const measured = new Map();
  for (const file of files) {
    measured.set(file, { ...measure(read(file)), imported: importedBy(file, read) });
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
  const handed = ({ bytes, imported }) => bytes + imported.bytes;
  const [largest, size] = [...measured].sort((a, b) => handed(b[1]) - handed(a[1]))[0] ?? [
    "none",
    { bytes: 0, imported: { bytes: 0 } },
  ];
  process.stdout.write(
    `agent files: ${measured.size} files within their size (the largest, ${largest}, ${handed(size)} bytes)\n`,
  );
}

if (import.meta.main) main();
