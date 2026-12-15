import { BROWSER_HOME, DOWNLOADS, underHome } from "./browser.js";

// The browser's own home on a Mac (ADR-0283), made ready by the command's relay before it starts
// the program: the folder, for its owner alone, and in it the link by which what the browser
// downloads goes where the account's downloads are, as it went before the browser had a home of
// its own. What is there already is left as it is: a folder with files in it, or a link someone
// made, is theirs, and nothing of it is removed or moved.

/** What a path holds, looked at without following a link. */
export type HomeEntry =
  | { readonly kind: "none" }
  | { readonly kind: "folder"; readonly empty: boolean }
  | { readonly kind: "link"; readonly to: string }
  | { readonly kind: "other" };

/** The few things the making ready does with the files of the machine: what a test plays. */
export interface HomeFiles {
  look(path: string): Promise<HomeEntry>;
  /** Makes a folder and those above it that are not there, each for its owner alone; one that is there is left as it is. */
  makeFolder(path: string): Promise<void>;
  /** Removes a folder that holds nothing; one that holds something is refused with `ENOTEMPTY`. */
  removeEmptyFolder(path: string): Promise<void>;
  /** Makes a link at `path` to `to`; where something is there already, refused with `EEXIST`. */
  link(to: string, path: string): Promise<void>;
}

const codeOf = (error: unknown): unknown =>
  typeof error === "object" && error !== null && "code" in error ? error.code : undefined;

/**
 * What is said of the place of the link where something other than a link is there: nothing is
 * said of a link, which is either the one made here before or one someone made in its place.
 */
function spokenOf(entry: HomeEntry, place: string, downloads: string): readonly string[] {
  if (entry.kind === "folder") {
    return [
      `${place} is a folder of its own and is left as it is, with what it holds: what the browser downloads goes there, not to ${downloads}.`,
    ];
  }
  if (entry.kind === "other") {
    return [
      `${place} is no folder and is left as it is: what the browser downloads has no place to go.`,
    ];
  }
  return [];
}

/**
 * Makes the browser's home ready under the OS account's `home`, and answers what is to be said
 * of it, a sentence a line: nothing where it is as it should be. A refusal of the system's other
 * than those it meets on purpose is thrown, for whoever starts the browser to say.
 */
export async function prepareBrowserHome(
  home: string,
  files: HomeFiles,
): Promise<readonly string[]> {
  const own = underHome(home, BROWSER_HOME);
  const downloads = underHome(home, DOWNLOADS);
  const place = underHome(own, DOWNLOADS);
  await files.makeFolder(own);
  const real = await files.look(downloads);
  if (real.kind === "other") {
    return [
      `${downloads} is no folder, so no link is made to it: what the browser downloads goes to ${place}.`,
    ];
  }
  // An account that was never logged in at a screen may have no folder of downloads: a link to
  // one that is not there would leave every download with nowhere to go.
  if (real.kind === "none") {
    await files.makeFolder(downloads);
  }
  const there = await files.look(place);
  if (there.kind === "link" || there.kind === "other") {
    return spokenOf(there, place, downloads);
  }
  if (there.kind === "folder") {
    if (!there.empty) {
      return spokenOf(there, place, downloads);
    }
    try {
      await files.removeEmptyFolder(place);
    } catch (error) {
      // A file came into it in the meantime, or it went: either is looked at again below.
      if (
        codeOf(error) !== "ENOTEMPTY" &&
        codeOf(error) !== "EEXIST" &&
        codeOf(error) !== "ENOENT"
      ) {
        throw error;
      }
    }
  }
  try {
    await files.link(downloads, place);
  } catch (error) {
    if (codeOf(error) !== "EEXIST") {
      throw error;
    }
    // Two sessions started at once, or Chrome wrote there first: what is there now is taken as
    // anything that was there before, the link the other made among it.
    return spokenOf(await files.look(place), place, downloads);
  }
  return [];
}
