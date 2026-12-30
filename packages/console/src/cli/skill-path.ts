import { parseAddress, parseSkillUri } from "@skillcdn/core/address";
import { lineToRun } from "./to-run.js";

// How a skill of a pack is named on the command line: by the path of its `SKILL.md`, by its
// folder, or by the URI the pack names it by. Apart from the pack the command prints
// (`pack.ts`), since a note on a skill names one too and reads no pack: this module takes the
// address scheme alone of the main repository's library, which loads next to nothing
// (ADR-0179).

/**
 * The `SKILL.md` a path names: the path itself where it names one, else the one in the folder
 * it names, since a skill is its folder and a listing cut short shows the folder alone; the
 * root's own for the dot, as the root is everywhere.
 */
function skillFileOf(given: string): string {
  const path = given.replace(/\/+$/, "");
  if (path === "" || path === ".") {
    return "SKILL.md";
  }
  return path === "SKILL.md" || path.endsWith("/SKILL.md") ? path : `${path}/SKILL.md`;
}

/**
 * A skill's path as given, or taken out of the URI the listing names it by
 * (`skill://<host>/<owner>/<name>/<path>`); a URI of another pack would read this pack's skill
 * at the same path, or nothing, so it is said instead.
 */
export function skillPathIn(
  given: string,
  packAddress: string | null,
): { readonly path: string } | { readonly error: string } {
  const uri = parseSkillUri(given);
  if (uri === undefined) {
    return given.startsWith("skill://")
      ? {
          error: `Not a skill's URI the console knows: ${given}. Say the path of its SKILL.md from the repository's root, or the URI ${lineToRun("console skills")} lists.`,
        }
      : { path: skillFileOf(given) };
  }
  const pack = packAddress === null ? undefined : parseAddress(packAddress);
  if (
    pack?.ok === true &&
    (uri.address.host !== pack.value.host ||
      uri.address.owner !== pack.value.owner ||
      uri.address.repo !== pack.value.repo)
  ) {
    return {
      error: `That URI is of another pack, /${uri.address.host}/${uri.address.owner}/${uri.address.repo}; this project's pack is at ${packAddress}. Say the path of the SKILL.md, or a URI ${lineToRun("console skills")} lists.`,
    };
  }
  return { path: uri.path };
}
