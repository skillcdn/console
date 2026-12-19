// Where the documentation of the installed version is (ADR-0294): in the package itself, which
// carries its skills and its specifications beside the command, and whole, the decisions among
// it, as the repository's pack at the tag of the release. The default branch describes what is
// next, and an agent that meets the package in `node_modules` reads what is in front of it:
// so the command says both places, the files first, since they need no network.

/** The address of the repository the package is built from, at the public service. */
const DOCUMENTATION_PACK = "https://skillcdn.ai/gh/skillcdn/console";

/** A version as a release is numbered: the tag of one is `@skillcdn/console@<version>`. */
const RELEASED = /^\d+\.\d+\.\d+$/;

/**
 * The address of the documentation as it was when this version was released: the repository at
 * the tag of the release, which holds a `/`, so the ref ends with `:` (the address scheme). A
 * version that is no release's, or none, gets the address without a ref, which is the
 * documentation as it is now.
 */
export function documentationAddress(version: string | undefined): string {
  return version !== undefined && RELEASED.test(version)
    ? `${DOCUMENTATION_PACK}@@skillcdn/console@${version}:`
    : DOCUMENTATION_PACK;
}

/**
 * The folder a folder is in, by the separators it came with: the package's, from where its skills
 * are. The machine's own rule for paths is not asked, so a path of Windows reads alike anywhere.
 */
function folderOf(directory: string): string {
  return directory.replace(/[\\/]+$/, "").replace(/[\\/][^\\/]*$/, "");
}

/**
 * The line that says so, beside the version: the folder of the package where its skills are
 * shipped with it, which is where its specifications and its changelog are too, then the pack.
 */
export function documentationLine(
  version: string | undefined,
  skillsDir: string | undefined,
): string {
  const carried =
    skillsDir === undefined
      ? ""
      : `in the package, ${folderOf(skillsDir)}: docs/start.md, skills/, docs/specs/ and CHANGELOG.md; whole, `;
  return `The documentation of this version is ${carried}a pack for an MCP client or skillcdn find: ${documentationAddress(version)}\n`;
}
