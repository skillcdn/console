// What the page of a release on the git host says: the release's entry of the package's
// changelog. The host takes no more than 125,000 characters, and refused 0.9.0's after the
// package was out, which ended the release before its image (ADR-0007): a longer entry is cut
// after a whole change, and says where the rest is.
//
//   node scripts/release-notes.mjs      prints the notes of the version in packages/console
//
// Its test is scripts/release-notes.test.mjs.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

/** The most the notes may be, in bytes, which are never fewer than the characters the host counts. */
export const NOTES_AT_MOST = 120_000;

/** The entry of a version in a changelog, without its heading; nothing where there is none. */
export function entryOf(changelog, version) {
  const lines = changelog.split("\n");
  const from = lines.indexOf(`## ${version}`);
  if (from === -1) {
    return undefined;
  }
  const to = lines.findIndex((line, at) => at > from && line.startsWith("## "));
  return lines
    .slice(from + 1, to === -1 ? undefined : to)
    .join("\n")
    .trim();
}

/** The entry whole where it fits, else as many of its changes as do, and where all of them are. */
export function notesOf(entry, whole, most = NOTES_AT_MOST) {
  if (Buffer.byteLength(entry) <= most) {
    return entry;
  }
  const rest = `\n\nThe other changes of this release are in [the changelog](${whole}).`;
  let notes = "";
  // A change begins at its bullet, and a heading goes with the change after it.
  for (const change of entry.split(/\n(?=- |### )/)) {
    const more = notes === "" ? change : `${notes}\n${change}`;
    if (Buffer.byteLength(more + rest) > most) {
      break;
    }
    notes = more;
  }
  return `${notes.replace(/\n+(?:### .*\s*)?$/, "")}${rest}`;
}

if (import.meta.main) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "packages", "console");
  const { name, version, repository } = JSON.parse(
    readFileSync(join(root, "package.json"), "utf8"),
  );
  const entry = entryOf(readFileSync(join(root, "CHANGELOG.md"), "utf8"), version);
  if (entry === undefined) {
    process.stderr.write(`The changelog has no entry of ${version}.\n`);
    process.exitCode = 1;
  } else {
    const host = repository.url.replace(/^git\+/, "").replace(/\.git$/, "");
    const whole = `${host}/blob/${name}@${version}/${repository.directory}/CHANGELOG.md`;
    process.stdout.write(`${notesOf(entry, whole)}\n`);
  }
}
