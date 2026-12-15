import { BROWSER_HOME, DESK_DOWNLOADS, DOWNLOADS, underHome } from "./browser.js";

// The browser's own home on a Mac (ADR-0283), made ready by the command's relay before it starts
// the program: the folder, for its owner alone, and in it the link by which what the browser
// downloads goes to the desk's `work/downloads` (ADR-0288). Nothing is looked at inside the
// account's own folders: macOS guards `~/Downloads`, `~/Documents` and `~/Desktop` against every
// process of an account with no screen session, root's among them, and a look inside one waits
// for an approval nobody can give. The link is the relay's own and is put right where it points
// elsewhere; a folder with files in its place is someone's, and nothing of it is removed or moved.

/** What a path holds, looked at without following a link. */
export type HomeEntry =
  | { readonly kind: "none" }
  | { readonly kind: "folder"; readonly empty: boolean }
  | { readonly kind: "link"; readonly to: string }
  | { readonly kind: "other" };

/** The few things the making ready does with the files of the machine: what a test plays. */
export interface HomeFiles {
  /** What a path holds; a folder's files are listed to say whether it is empty, so only a folder of the browser's own home is looked at. */
  look(path: string): Promise<HomeEntry>;
  /** Makes a folder and those above it that are not there, each for its owner alone; one that is there is left as it is. */
  makeFolder(path: string): Promise<void>;
  /** Removes a folder that holds nothing; one that holds something is refused with `ENOTEMPTY`. */
  removeEmptyFolder(path: string): Promise<void>;
  /** Makes a link at `path` to `to`; where something is there already, refused with `EEXIST`. */
  link(to: string, path: string): Promise<void>;
  /** Puts a link at `path` to `to` in the place of the link there, in one step: never a moment with none. */
  relink(to: string, path: string): Promise<void>;
}

/** The browser's home as it was made ready. */
export interface BrowserHome {
  /** What is said of it on standard error, a sentence a line: nothing where it is as it should be. */
  readonly said: readonly string[];
  /** Where what the browser downloads lands, where that is known: what the agent is told. */
  readonly downloads: string | undefined;
}

/**
 * How long the making ready may take before the browser is started without waiting for it: a
 * product waits thirty seconds for its server's first answer (Claude Code), and the making
 * ready takes a few milliseconds where nothing holds it.
 */
export const BROWSER_HOME_READY_MS = 5000;

const codeOf = (error: unknown): unknown =>
  typeof error === "object" && error !== null && "code" in error ? error.code : undefined;

/** What the agent is told of the place where what its browser downloads lands, in every session there is one. */
export function downloadsTold(path: string): string {
  return `Files this browser downloads are saved in ${path}.`;
}

/**
 * Makes the browser's home ready under the OS account's `home`, its downloads going to the
 * `desk`'s, and answers what is to be said of it and where downloads land. A refusal of the
 * system's other than those it meets on purpose is thrown, for whoever starts the browser to say.
 */
export async function prepareBrowserHome(
  home: string,
  desk: string,
  files: HomeFiles,
): Promise<BrowserHome> {
  const own = underHome(home, BROWSER_HOME);
  const downloads = underHome(desk, DESK_DOWNLOADS);
  const place = underHome(own, DOWNLOADS);
  await files.makeFolder(own);
  await files.makeFolder(downloads);
  const settle = async (again: boolean): Promise<BrowserHome> => {
    const there = await files.look(place);
    if (there.kind === "link") {
      // The link made before, to the account's own downloads by 0.7.1 among them, or by a
      // session of another desk: a link holds no file, and is pointed here.
      if (there.to !== downloads) {
        await files.relink(downloads, place);
      }
      return { said: [], downloads };
    }
    if (there.kind === "other") {
      return {
        said: [
          `${place} is no folder and is left as it is: what the browser downloads has no place to go.`,
        ],
        downloads: undefined,
      };
    }
    if (there.kind === "folder") {
      if (!there.empty) {
        return {
          said: [
            `${place} is a folder of its own and is left as it is, with what it holds: what the browser downloads goes there, not to ${downloads}.`,
          ],
          downloads: place,
        };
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
      if (codeOf(error) !== "EEXIST" || again) {
        throw error;
      }
      // Two sessions started at once, or Chrome wrote there first: what is there now is taken
      // as anything that was there before, the link the other made among it.
      return settle(true);
    }
    return { said: [], downloads };
  };
  return settle(false);
}

/**
 * Makes the browser's home ready within `ms`, and answers what is to be said of it whatever
 * happened, never throwing: a refusal of the system's is said with its code, and a making ready
 * that takes longer goes on by itself while the browser is started all the same, its downloads
 * named to nobody.
 */
export async function readyBrowserHome(
  home: string,
  desk: string,
  files: HomeFiles,
  ms: number = BROWSER_HOME_READY_MS,
): Promise<BrowserHome> {
  const own = underHome(home, BROWSER_HOME);
  const made = prepareBrowserHome(home, desk, files).then(
    (ready) => ready,
    (error: unknown): BrowserHome => {
      const code = codeOf(error);
      return {
        said: [
          `The browser's home ${own} could not be made ready${code === undefined || code === "" ? "" : ` (${String(code)})`}: the browser is started all the same.`,
        ],
        downloads: undefined,
      };
    },
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<BrowserHome>((resolve) => {
    timer = setTimeout(() => {
      resolve({
        said: [
          `The browser's home ${own} could not be made ready in time: the browser is started all the same.`,
        ],
        downloads: undefined,
      });
    }, ms);
  });
  try {
    return await Promise.race([made, late]);
  } finally {
    // A timer left running would hold the relay's process for as long once its product is gone.
    clearTimeout(timer);
  }
}
