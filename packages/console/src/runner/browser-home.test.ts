import { describe, expect, it } from "vitest";
import {
  BROWSER_HOME_READY_MS,
  downloadsTold,
  type HomeEntry,
  type HomeFiles,
  prepareBrowserHome,
  readyBrowserHome,
} from "./browser-home.js";
import { ownClock } from "./testing/runner.js";

// The browser's own home on a Mac (ADR-0283), made ready before the browser starts: its folder,
// and the link by which downloads go to the desk's `work/downloads` (ADR-0288), with nothing
// looked at inside the account's own folders, and a folder with files left as it was.

ownClock();

type Played = { kind: "folder" } | { kind: "file" } | { kind: "link"; to: string };

/** Files played in memory, by whole paths, with what was done to them in order and what was looked at. */
function played(
  start: Readonly<Record<string, Played>> = {},
  refuse: {
    readonly link?: () => Error | undefined;
    readonly makeFolder?: Error;
    /** What the system says where an empty folder is taken away, with what happened there in the meantime. */
    readonly remove?: (files: Map<string, Played>) => Error;
    /** A look that never answers, as one inside a folder macOS guards. */
    readonly hangs?: boolean;
  } = {},
) {
  const files = new Map<string, Played>(Object.entries(start));
  const done: string[] = [];
  const looked: string[] = [];
  const refusal = (code: string): Error => Object.assign(new Error(code), { code });
  const holds = (path: string): boolean =>
    [...files.keys()].some((other) => other.startsWith(`${path}/`));
  const home: HomeFiles = {
    async look(path): Promise<HomeEntry> {
      looked.push(path);
      if (refuse.hangs === true) {
        return new Promise<never>(() => undefined);
      }
      const found = files.get(path);
      if (found === undefined) {
        return { kind: "none" };
      }
      if (found.kind === "link") {
        return { kind: "link", to: found.to };
      }
      return found.kind === "folder" ? { kind: "folder", empty: !holds(path) } : { kind: "other" };
    },
    async makeFolder(path) {
      if (refuse.makeFolder !== undefined) {
        throw refuse.makeFolder;
      }
      done.push(`folder ${path}`);
      const parts = path.split("/");
      for (let end = 2; end <= parts.length; end += 1) {
        const at = parts.slice(0, end).join("/");
        if (!files.has(at)) {
          files.set(at, { kind: "folder" });
        }
      }
    },
    async removeEmptyFolder(path) {
      if (refuse.remove !== undefined) {
        throw refuse.remove(files);
      }
      if (holds(path)) {
        throw refusal("ENOTEMPTY");
      }
      done.push(`remove ${path}`);
      files.delete(path);
    },
    async link(to, path) {
      const refused = refuse.link?.();
      if (refused !== undefined) {
        throw refused;
      }
      if (files.has(path)) {
        throw refusal("EEXIST");
      }
      done.push(`link ${path} -> ${to}`);
      files.set(path, { kind: "link", to });
    },
    async relink(to, path) {
      if (files.get(path)?.kind === "folder") {
        throw refusal("EISDIR");
      }
      done.push(`relink ${path} -> ${to}`);
      files.set(path, { kind: "link", to });
    },
  };
  return { home, files, done, looked, refusal };
}

const HOME = "/Users/agent";
const DESK = "/Users/agent/desk";
const OWN = "/Users/agent/.cache/chrome-devtools-mcp/home";
const PLACE = `${OWN}/Downloads`;
const DOWNLOADS = `${DESK}/work/downloads`;
const ACCOUNTS = "/Users/agent/Downloads";

describe("the browser's own home on a Mac (ADR-0283, ADR-0288)", () => {
  it("is made with a link to the desk's downloads, and made again changes nothing", async () => {
    const machine = played({ [HOME]: { kind: "folder" }, [DESK]: { kind: "folder" } });
    expect(await prepareBrowserHome(HOME, DESK, machine.home)).toEqual({
      said: [],
      downloads: DOWNLOADS,
    });
    expect(machine.done).toEqual([
      `folder ${OWN}`,
      `folder ${DOWNLOADS}`,
      `link ${PLACE} -> ${DOWNLOADS}`,
    ]);
    expect(machine.files.get(PLACE)).toEqual({ kind: "link", to: DOWNLOADS });
    // The next session finds it as it was left, and only looks.
    machine.done.length = 0;
    expect(await prepareBrowserHome(`${HOME}/`, `${DESK}/`, machine.home)).toEqual({
      said: [],
      downloads: DOWNLOADS,
    });
    expect(machine.done).toEqual([`folder ${OWN}`, `folder ${DOWNLOADS}`]);
    // Nothing of the account's own folders is looked at: macOS guards them.
    expect(machine.looked.every((path) => path.startsWith(`${OWN}/`))).toBe(true);
  });

  it("points the link the account's downloads had to the desk's, in one step, and never looks inside the account's", async () => {
    // What 0.7.1 made, in an account whose ~/Downloads waits for an approval at a screen.
    const earlier = played({
      [ACCOUNTS]: { kind: "folder" },
      [`${ACCOUNTS}/private.pdf`]: { kind: "file" },
      [PLACE]: { kind: "link", to: ACCOUNTS },
    });
    expect(await prepareBrowserHome(HOME, DESK, earlier.home)).toEqual({
      said: [],
      downloads: DOWNLOADS,
    });
    expect(earlier.done).toEqual([
      `folder ${OWN}`,
      `folder ${DOWNLOADS}`,
      `relink ${PLACE} -> ${DOWNLOADS}`,
    ]);
    expect(earlier.looked).toEqual([PLACE]);
    expect(earlier.files.get(`${ACCOUNTS}/private.pdf`)).toEqual({ kind: "file" });
    // A link a session of another desk made is pointed here too: a link holds no file.
    const other = played({
      [PLACE]: { kind: "link", to: "/Users/agent/other-desk/work/downloads" },
    });
    expect((await prepareBrowserHome(HOME, DESK, other.home)).downloads).toBe(DOWNLOADS);
    expect(other.files.get(PLACE)).toEqual({ kind: "link", to: DOWNLOADS });
  });

  it("puts the link in the place of an empty folder, and leaves one with files in it as it is, downloads going there", async () => {
    const empty = played({ [PLACE]: { kind: "folder" } });
    expect(await prepareBrowserHome(HOME, DESK, empty.home)).toEqual({
      said: [],
      downloads: DOWNLOADS,
    });
    expect(empty.done).toEqual([
      `folder ${OWN}`,
      `folder ${DOWNLOADS}`,
      `remove ${PLACE}`,
      `link ${PLACE} -> ${DOWNLOADS}`,
    ]);
    // A browser started with its own home before there was a link downloaded into it: nothing
    // of that is removed or moved, the line says where downloads go, and so is the agent told.
    const full = played({
      [PLACE]: { kind: "folder" },
      [`${PLACE}/report.pdf`]: { kind: "file" },
    });
    const ready = await prepareBrowserHome(HOME, DESK, full.home);
    expect(ready.downloads).toBe(PLACE);
    expect(ready.said).toHaveLength(1);
    expect(ready.said[0]).toContain(PLACE);
    expect(ready.said[0]).toContain(`not to ${DOWNLOADS}`);
    expect(full.done).toEqual([`folder ${OWN}`, `folder ${DOWNLOADS}`]);
    expect(full.files.get(`${PLACE}/report.pdf`)).toEqual({ kind: "file" });
    // A file in the link's place leaves downloads nowhere, and names no place to the agent.
    const blocked = played({ [PLACE]: { kind: "file" } });
    expect(await prepareBrowserHome(HOME, DESK, blocked.home)).toEqual({
      said: [
        `${PLACE} is no folder and is left as it is: what the browser downloads has no place to go.`,
      ],
      downloads: undefined,
    });
  });

  it("takes the link another session made at the same moment, and says a folder made there instead", async () => {
    // Two relays started at once: the other made the link between this one's look and its link.
    let other: ReturnType<typeof played> | undefined;
    const race = played(
      {},
      {
        link: () => {
          other?.files.set(PLACE, { kind: "link", to: DOWNLOADS });
          return other?.refusal("EEXIST");
        },
      },
    );
    other = race;
    expect(await prepareBrowserHome(HOME, DESK, race.home)).toEqual({
      said: [],
      downloads: DOWNLOADS,
    });
    expect(race.files.get(PLACE)).toEqual({ kind: "link", to: DOWNLOADS });
    // Chrome, started by another, made its folder of downloads there first.
    let chrome: ReturnType<typeof played> | undefined;
    const first = played(
      {},
      {
        link: () => {
          chrome?.files.set(PLACE, { kind: "folder" });
          chrome?.files.set(`${PLACE}/a.zip`, { kind: "file" });
          return chrome?.refusal("EEXIST");
        },
      },
    );
    chrome = first;
    const ready = await prepareBrowserHome(HOME, DESK, first.home);
    expect(ready.said).toHaveLength(1);
    expect(ready.said[0]).toContain(`not to ${DOWNLOADS}`);
  });

  it("looks again at a folder that was not empty any more, or gone, as it took it away, and throws where the system refused that", async () => {
    const at = (code: string, meanwhile: (files: Map<string, Played>) => void = () => undefined) =>
      played(
        { [PLACE]: { kind: "folder" } },
        {
          remove: (files) => {
            meanwhile(files);
            return Object.assign(new Error(code), { code });
          },
        },
      );
    // A file came into it: it is left as it is.
    const filled = at("ENOTEMPTY", (files) => files.set(`${PLACE}/a.zip`, { kind: "file" }));
    expect((await prepareBrowserHome(HOME, DESK, filled.home)).downloads).toBe(PLACE);
    expect(filled.files.get(`${PLACE}/a.zip`)).toEqual({ kind: "file" });
    // Another took it away: the link is made.
    const gone = at("ENOENT", (files) => files.delete(PLACE));
    expect((await prepareBrowserHome(HOME, DESK, gone.home)).downloads).toBe(DOWNLOADS);
    expect(gone.files.get(PLACE)).toEqual({ kind: "link", to: DOWNLOADS });
    await expect(prepareBrowserHome(HOME, DESK, at("EACCES").home)).rejects.toThrow("EACCES");
  });

  it("throws what the system refused otherwise, for whoever starts the browser to say", async () => {
    const denied = Object.assign(new Error("EACCES"), { code: "EACCES" });
    await expect(
      prepareBrowserHome(HOME, DESK, played({}, { makeFolder: denied }).home),
    ).rejects.toBe(denied);
    const linkDenied = played(
      {},
      { link: () => Object.assign(new Error("EPERM"), { code: "EPERM" }) },
    );
    await expect(prepareBrowserHome(HOME, DESK, linkDenied.home)).rejects.toMatchObject({
      code: "EPERM",
    });
  });
});

describe("the browser's home made ready in time (ADR-0288)", () => {
  it("answers what was made, what the system refused said with its code, and never throws", async () => {
    expect(await readyBrowserHome(HOME, DESK, played().home)).toEqual({
      said: [],
      downloads: DOWNLOADS,
    });
    const denied = Object.assign(new Error("EACCES"), { code: "EACCES" });
    expect(await readyBrowserHome(HOME, DESK, played({}, { makeFolder: denied }).home)).toEqual({
      said: [
        `The browser's home ${OWN} could not be made ready (EACCES): the browser is started all the same.`,
      ],
      downloads: undefined,
    });
    expect(
      (await readyBrowserHome(HOME, DESK, played({}, { makeFolder: new Error("no code") }).home))
        .said,
    ).toEqual([
      `The browser's home ${OWN} could not be made ready: the browser is started all the same.`,
    ]);
  });

  it("stops waiting for a making ready that does not end, says so, and names no place of downloads", async () => {
    const hung = played({}, { hangs: true });
    const began = Date.now();
    expect(await readyBrowserHome(HOME, DESK, hung.home, 20)).toEqual({
      said: [
        `The browser's home ${OWN} could not be made ready in time: the browser is started all the same.`,
      ],
      downloads: undefined,
    });
    expect(Date.now() - began).toBeLessThan(BROWSER_HOME_READY_MS);
    // Well within the thirty seconds a product waits for its server's first answer.
    expect(BROWSER_HOME_READY_MS).toBeLessThanOrEqual(10_000);
  });

  it("tells the agent where downloads land in one line", () => {
    expect(downloadsTold(DOWNLOADS)).toBe(
      "Files this browser downloads are saved in /Users/agent/desk/work/downloads.",
    );
  });
});
