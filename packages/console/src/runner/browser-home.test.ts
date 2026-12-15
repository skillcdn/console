import { describe, expect, it } from "vitest";
import { type HomeEntry, type HomeFiles, prepareBrowserHome } from "./browser-home.js";

// The browser's own home on a Mac (ADR-0283), made ready before the browser starts: its folder,
// and the link by which downloads go to the account's own folder of them, with whatever was
// there already left as it was.

type Played = { kind: "folder" } | { kind: "file" } | { kind: "link"; to: string };

/** Files played in memory, by whole paths, with what was done to them in order. */
function played(
  start: Readonly<Record<string, Played>> = {},
  refuse: { readonly link?: () => Error | undefined; readonly makeFolder?: Error } = {},
) {
  const files = new Map<string, Played>(Object.entries(start));
  const done: string[] = [];
  const refusal = (code: string): Error => Object.assign(new Error(code), { code });
  const holds = (path: string): boolean =>
    [...files.keys()].some((other) => other.startsWith(`${path}/`));
  const home: HomeFiles = {
    async look(path): Promise<HomeEntry> {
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
  };
  return { home, files, done, refusal };
}

const HOME = "/Users/agent";
const OWN = "/Users/agent/.cache/chrome-devtools-mcp/home";
const PLACE = `${OWN}/Downloads`;
const DOWNLOADS = "/Users/agent/Downloads";

describe("the browser's own home on a Mac (ADR-0283)", () => {
  it("is made with a link to the account's downloads, and made again changes nothing", async () => {
    const machine = played({ [HOME]: { kind: "folder" }, [DOWNLOADS]: { kind: "folder" } });
    expect(await prepareBrowserHome(HOME, machine.home)).toEqual([]);
    expect(machine.done).toEqual([`folder ${OWN}`, `link ${PLACE} -> ${DOWNLOADS}`]);
    expect(machine.files.get(PLACE)).toEqual({ kind: "link", to: DOWNLOADS });
    // The next session finds it as it was left, and only looks.
    machine.done.length = 0;
    expect(await prepareBrowserHome(`${HOME}/`, machine.home)).toEqual([]);
    expect(machine.done).toEqual([`folder ${OWN}`]);
  });

  it("makes the account's folder of downloads first where there is none, so the link points at one", async () => {
    const machine = played({ [HOME]: { kind: "folder" } });
    expect(await prepareBrowserHome(HOME, machine.home)).toEqual([]);
    expect(machine.done).toEqual([
      `folder ${OWN}`,
      `folder ${DOWNLOADS}`,
      `link ${PLACE} -> ${DOWNLOADS}`,
    ]);
    expect(machine.files.get(DOWNLOADS)).toEqual({ kind: "folder" });
  });

  it("puts the link in the place of an empty folder, and leaves one with files in it as it is", async () => {
    const empty = played({ [DOWNLOADS]: { kind: "folder" }, [PLACE]: { kind: "folder" } });
    expect(await prepareBrowserHome(HOME, empty.home)).toEqual([]);
    expect(empty.done).toEqual([
      `folder ${OWN}`,
      `remove ${PLACE}`,
      `link ${PLACE} -> ${DOWNLOADS}`,
    ]);
    // A browser started with its own home before there was a link downloaded into it: nothing
    // of that is removed or moved, and the line says where downloads go.
    const full = played({
      [DOWNLOADS]: { kind: "folder" },
      [PLACE]: { kind: "folder" },
      [`${PLACE}/report.pdf`]: { kind: "file" },
    });
    const said = await prepareBrowserHome(HOME, full.home);
    expect(said).toHaveLength(1);
    expect(said[0]).toContain(PLACE);
    expect(said[0]).toContain(`not to ${DOWNLOADS}`);
    expect(full.done).toEqual([`folder ${OWN}`]);
    expect(full.files.get(`${PLACE}/report.pdf`)).toEqual({ kind: "file" });
  });

  it("leaves a link someone made elsewhere as it is, and links to no downloads that are no folder", async () => {
    const elsewhere = played({
      [DOWNLOADS]: { kind: "folder" },
      [PLACE]: { kind: "link", to: "/Volumes/Shared/Downloads" },
    });
    expect(await prepareBrowserHome(HOME, elsewhere.home)).toEqual([]);
    expect(elsewhere.done).toEqual([`folder ${OWN}`]);
    expect(elsewhere.files.get(PLACE)).toEqual({ kind: "link", to: "/Volumes/Shared/Downloads" });
    // An account's downloads that are a link of their own, to another disk, are linked to as
    // they are: the system follows both.
    const moved = played({ [DOWNLOADS]: { kind: "link", to: "/Volumes/Data/Downloads" } });
    expect(await prepareBrowserHome(HOME, moved.home)).toEqual([]);
    expect(moved.files.get(PLACE)).toEqual({ kind: "link", to: DOWNLOADS });
    const file = played({ [DOWNLOADS]: { kind: "file" } });
    const said = await prepareBrowserHome(HOME, file.home);
    expect(said).toEqual([
      `${DOWNLOADS} is no folder, so no link is made to it: what the browser downloads goes to ${PLACE}.`,
    ]);
    expect(file.done).toEqual([`folder ${OWN}`]);
    const blocked = played({ [DOWNLOADS]: { kind: "folder" }, [PLACE]: { kind: "file" } });
    expect(await prepareBrowserHome(HOME, blocked.home)).toEqual([
      `${PLACE} is no folder and is left as it is: what the browser downloads has no place to go.`,
    ]);
  });

  it("takes the link another session made at the same moment, and says a folder made there instead", async () => {
    // Two relays started at once: the other made the link between this one's look and its link.
    let other: ReturnType<typeof played> | undefined;
    const race = played(
      { [DOWNLOADS]: { kind: "folder" } },
      {
        link: () => {
          other?.files.set(PLACE, { kind: "link", to: DOWNLOADS });
          return other?.refusal("EEXIST");
        },
      },
    );
    other = race;
    expect(await prepareBrowserHome(HOME, race.home)).toEqual([]);
    expect(race.files.get(PLACE)).toEqual({ kind: "link", to: DOWNLOADS });
    // Chrome, started by another, made its folder of downloads there first.
    let chrome: ReturnType<typeof played> | undefined;
    const first = played(
      { [DOWNLOADS]: { kind: "folder" } },
      {
        link: () => {
          chrome?.files.set(PLACE, { kind: "folder" });
          return chrome?.refusal("EEXIST");
        },
      },
    );
    chrome = first;
    const said = await prepareBrowserHome(HOME, first.home);
    expect(said).toHaveLength(1);
    expect(said[0]).toContain(`not to ${DOWNLOADS}`);
  });

  it("throws what the system refused otherwise, for whoever starts the browser to say", async () => {
    const denied = Object.assign(new Error("EACCES"), { code: "EACCES" });
    await expect(prepareBrowserHome(HOME, played({}, { makeFolder: denied }).home)).rejects.toBe(
      denied,
    );
    const linkDenied = played(
      { [DOWNLOADS]: { kind: "folder" } },
      { link: () => Object.assign(new Error("EPERM"), { code: "EPERM" }) },
    );
    await expect(prepareBrowserHome(HOME, linkDenied.home)).rejects.toMatchObject({
      code: "EPERM",
    });
  });
});
