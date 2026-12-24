import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type BundleMetafile, NOTICES_FILE, writeNotices } from "./notices.js";

const made: string[] = [];
afterEach(async () => {
  for (const dir of made.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

/** A directory with the files given, each by its path. */
async function treeOf(files: Readonly<Record<string, string>>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "plugin-notices-"));
  made.push(root);
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  }
  return root;
}

const pkg = (name: string, more: object = {}) =>
  JSON.stringify({ name, version: "1.2.3", license: "MIT", ...more });

/** What a bundler says of a bundle: the files that went into it, and how much of each is there. */
const bundleOf = (inputs: Readonly<Record<string, number>>): BundleMetafile => ({
  outputs: {
    "dist/server/index.js": {
      inputs: Object.fromEntries(
        Object.entries(inputs).map(([file, bytesInOutput]) => [file, { bytesInOutput }]),
      ),
    },
  },
});

const PLUGIN = {
  "plugin/package.json": pkg("console-plugin-hello"),
  "plugin/src/server/index.ts": "",
  "plugin/dist/server/index.js": "",
};

describe("whose code a plugin's bundles hold", () => {
  it("is every package with code in one, once, with its license and its notice, and not the plugin itself", async () => {
    const root = await treeOf({
      ...PLUGIN,
      "plugin/node_modules/@acme/kit/package.json": pkg("@acme/kit", { license: "Apache-2.0" }),
      "plugin/node_modules/@acme/kit/LICENSE": "The Apache License of kit\n",
      "plugin/node_modules/@acme/kit/NOTICE": "Kit, by Acme\n",
      // A folder of the package's own that only says how its files are read is no package.
      "plugin/node_modules/@acme/kit/dist/package.json": '{ "type": "module" }',
      "plugin/node_modules/@acme/kit/dist/a.js": "",
      "plugin/node_modules/@acme/kit/dist/b.js": "",
      "plugin/node_modules/small/package.json": pkg("small"),
      "plugin/node_modules/small/license.md": "The MIT License of small\n",
      "plugin/node_modules/small/index.js": "",
      "plugin/node_modules/unused/package.json": pkg("unused"),
      "plugin/node_modules/unused/LICENSE": "The license of unused\n",
      "plugin/node_modules/unused/index.js": "",
    });
    const plugin = join(root, "plugin");
    const without = await writeNotices(plugin, [
      bundleOf({
        "src/server/index.ts": 10,
        "node_modules/small/index.js": 5,
        "node_modules/@acme/kit/dist/a.js": 5,
        // Read by the bundler and left out of the bundle: nothing of it is passed on.
        "node_modules/unused/index.js": 0,
      }),
      bundleOf({ "node_modules/@acme/kit/dist/b.js": 7 }),
    ]);
    expect(without).toEqual([]);
    const text = await readFile(join(plugin, "dist", NOTICES_FILE), "utf8");
    expect(text.match(/^\S+ 1\.2\.3 \(.*\)$/gm)).toEqual([
      "@acme/kit 1.2.3 (Apache-2.0)",
      "small 1.2.3 (MIT)",
    ]);
    for (const said of ["The Apache License of kit", "Kit, by Acme", "The MIT License of small"]) {
      expect(text).toContain(said);
    }
    expect(text).not.toContain("console-plugin-hello");
  });

  it("names a package that came with no license text, in the file and to the build", async () => {
    const root = await treeOf({
      ...PLUGIN,
      // The license of whatever holds the plugin is not the package's.
      "plugin/LICENSE": "The plugin's own license\n",
      "plugin/node_modules/bare/package.json": pkg("bare", { license: undefined }),
      "plugin/node_modules/bare/index.js": "",
      "plugin/node_modules/@acme/bare/package.json": pkg("@acme/bare"),
      "plugin/node_modules/@acme/bare/index.js": "",
    });
    const plugin = join(root, "plugin");
    expect(
      await writeNotices(plugin, [
        bundleOf({ "node_modules/bare/index.js": 5, "node_modules/@acme/bare/index.js": 5 }),
      ]),
    ).toEqual(["@acme/bare@1.2.3", "bare@1.2.3"]);
    const text = await readFile(join(plugin, "dist", NOTICES_FILE), "utf8");
    expect(text).toContain("bare 1.2.3 (no license declared)");
    expect(text).toContain("came with no license text");
    expect(text).not.toContain("The plugin's own license");
  });

  it("reads the license of a package linked from its repository at that repository's root, and no further", async () => {
    const root = await treeOf({
      ...PLUGIN,
      LICENSE: "Of nobody here\n",
      "kit/.git": "gitdir: elsewhere\n",
      "kit/LICENSE": "The license of the repository of kit\n",
      "kit/packages/kit/package.json": pkg("@acme/kit"),
      "kit/packages/kit/dist/a.js": "",
      "other/.git/HEAD": "ref: refs/heads/main\n",
      "other/packages/other/package.json": pkg("@acme/other"),
      "other/packages/other/a.js": "",
    });
    const plugin = join(root, "plugin");
    expect(
      await writeNotices(plugin, [
        bundleOf({ "../kit/packages/kit/dist/a.js": 5, "../other/packages/other/a.js": 5 }),
      ]),
    ).toEqual(["@acme/other@1.2.3"]);
    const text = await readFile(join(plugin, "dist", NOTICES_FILE), "utf8");
    expect(text).toContain("The license of the repository of kit");
    expect(text).not.toContain("Of nobody here");
  });
});
