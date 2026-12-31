import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { allowedReadRoots, HOST_ENTRY, saidFromThere } from "./paths.js";

const made: string[] = [];

afterEach(async () => {
  await Promise.all(made.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function directory(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "console-paths-"));
  made.push(dir);
  return dir;
}

describe("allowedReadRoots", () => {
  it("lets the host read the plugins' directory, a plugin linked in from elsewhere and the console's code, each once", async () => {
    const plugins = await directory();
    const checkout = await directory();
    // The plugins' directory comes again as a plugin's own, as it does for every plugin installed
    // into it; a checkout linked in from elsewhere is a root of its own.
    const roots = await allowedReadRoots(plugins, [checkout, plugins]);
    expect(roots).toContain(await realpath(plugins));
    expect(roots).toContain(await realpath(checkout));
    expect(new Set(roots).size).toBe(roots.length);
    expect(roots.some((root) => root.endsWith("console"))).toBe(true);
  });
});

describe("saidFromThere", () => {
  const folder = resolve("/srv/acme/plugins");
  const real = resolve("/data/plugins-7");
  const inside = { packageName: "@acme/rota", dir: join(real, "node_modules", "@acme", "rota") };
  const says = (words: string, plugin: Parameters<typeof saidFromThere>[2] = inside) =>
    saidFromThere(words, [real, folder], plugin).replaceAll(sep, "/");

  it("says a file of the plugins from their directory, by whichever of its names it was read", () => {
    const manifest = join("node_modules", "@acme", "rota", "console-plugin.json");
    for (const root of [folder, real]) {
      expect(says(`ENOENT: no such file or directory, open '${join(root, manifest)}'`)).toBe(
        "ENOENT: no such file or directory, open 'node_modules/@acme/rota/console-plugin.json'",
      );
      expect(says(`at ${pathToFileURL(join(root, "node_modules", "left", "a.js")).href}:3`)).toBe(
        "at node_modules/left/a.js:3",
      );
    }
    expect(says(`scandir '${folder}'`)).toBe("scandir '.'");
  });

  it("says a plugin linked in from elsewhere by its package, and the console's own from the console", () => {
    const linked = { packageName: "rota", dir: resolve("/home/ada/work/rota") };
    const host = HOST_ENTRY.slice(dirname(dirname(dirname(HOST_ENTRY))).length + 1);
    expect(
      says(`Cannot find module '${join(linked.dir, "a.js")}' imported from ${HOST_ENTRY}`, linked),
    ).toBe(
      `Cannot find module 'node_modules/rota/a.js' imported from the console's ${host.replaceAll(sep, "/")}`,
    );
    expect(says(`'${linked.dir}' is a directory`, linked)).toBe(
      "'node_modules/rota' is a directory",
    );
  });

  it("says the program that runs a host by its name", () => {
    const { execPath } = process;
    expect(says(`spawn ${execPath} EMFILE`)).toBe("spawn node EMFILE");
    expect(says(`spawn ${execPath} EMFILE`, { packageName: "rota", dir: undefined })).toBe(
      "spawn node EMFILE",
    );
  });

  it("leaves what a plugin says of anything else as it said it", () => {
    for (const words of [
      "GET /api/v2/rota answered 502",
      `read ${folder}-old${sep}rota and ${real}0`,
      "it does not load (a+b)*c",
    ]) {
      expect(saidFromThere(words, [real, folder], inside)).toBe(words);
    }
  });
});
