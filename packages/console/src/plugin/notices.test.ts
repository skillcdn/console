import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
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

/** The packages a notices file names, as it heads each. */
const packagesIn = (text: string) => [...(text.match(/^\S+ \S+ \(.*\)$/gm) ?? [])];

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

  it("takes a file for the installed package's that holds it, whatever a folder in it calls itself", async () => {
    const root = await treeOf({
      ...PLUGIN,
      "plugin/node_modules/pulse/package.json": pkg("pulse"),
      "plugin/node_modules/pulse/LICENSE": "The license of pulse\n",
      // An entry of its own, as a package with several puts one there: no package of its own.
      "plugin/node_modules/pulse/hooks/package.json": pkg("pulse-hooks", { version: "0.1.0" }),
      "plugin/node_modules/pulse/hooks/dist/hooks.mjs": "",
      "plugin/node_modules/@acme/rx/package.json": pkg("@acme/rx"),
      "plugin/node_modules/@acme/rx/LICENSE": "The license of rx\n",
      "plugin/node_modules/@acme/rx/operators/package.json": '{ "name": "@acme/rx/operators" }',
      "plugin/node_modules/@acme/rx/operators/index.js": "",
    });
    const plugin = join(root, "plugin");
    expect(
      await writeNotices(plugin, [
        bundleOf({
          "node_modules/pulse/hooks/dist/hooks.mjs": 5,
          "node_modules/@acme/rx/operators/index.js": 5,
        }),
      ]),
    ).toEqual([]);
    const text = await readFile(join(plugin, "dist", NOTICES_FILE), "utf8");
    expect(packagesIn(text)).toEqual(["@acme/rx 1.2.3 (MIT)", "pulse 1.2.3 (MIT)"]);
    expect(text).toContain("The license of pulse");
    expect(text).toContain("The license of rx");
  });

  it("writes a version found in several places once, by the copy that has a license, and each of two versions", async () => {
    const root = await treeOf({
      ...PLUGIN,
      // One that lost its license as it was vendored, read before and one read after the copy that has it.
      "plugin/node_modules/small/package.json": pkg("small"),
      "plugin/node_modules/small/index.js": "",
      "plugin/node_modules/vast/node_modules/small/package.json": pkg("small"),
      "plugin/node_modules/vast/node_modules/small/index.js": "",
      "plugin/node_modules/big/node_modules/small/package.json": pkg("small"),
      "plugin/node_modules/big/node_modules/small/LICENSE": "The license of small\n",
      "plugin/node_modules/big/node_modules/small/index.js": "",
      "plugin/node_modules/old/node_modules/small/package.json": pkg("small", { version: "0.9.0" }),
      "plugin/node_modules/old/node_modules/small/LICENSE": "The license small had before\n",
      "plugin/node_modules/old/node_modules/small/index.js": "",
    });
    const plugin = join(root, "plugin");
    const without = await writeNotices(plugin, [
      bundleOf({
        "node_modules/small/index.js": 5,
        "node_modules/big/node_modules/small/index.js": 5,
        "node_modules/vast/node_modules/small/index.js": 5,
        "node_modules/old/node_modules/small/index.js": 5,
      }),
    ]);
    expect(without).toEqual([]);
    const text = await readFile(join(plugin, "dist", NOTICES_FILE), "utf8");
    expect(packagesIn(text)).toEqual(["small 0.9.0 (MIT)", "small 1.2.3 (MIT)"]);
    expect(text).toContain("The license of small\n");
  });

  it("names code copied in with no package.json by the folder it is installed in, its scope with it", async () => {
    const root = await treeOf({
      ...PLUGIN,
      "plugin/node_modules/vend/package.json": pkg("vend"),
      "plugin/node_modules/vend/LICENSE": "The license of vend\n",
      "plugin/node_modules/vend/dist/node_modules/@acme/runtime/helpers/a.js": "",
    });
    const plugin = join(root, "plugin");
    const copied = "node_modules/vend/dist/node_modules/@acme/runtime/helpers/a.js";
    expect(await writeNotices(plugin, [bundleOf({ [copied]: 5 })])).toEqual([
      "@acme/runtime@unversioned",
    ]);
  });

  it.each([
    "LICENSE.MIT",
    "LICENSE.rst",
    "LICENSE-MIT",
    "MIT-LICENSE.txt",
    "licence.markdown",
    "UNLICENSE",
    "COPYING",
    // No name takes long to be told from one.
    `LICENSE${".-".repeat(60)}`,
  ])("reads a license kept as %s", async (name) => {
    const root = await treeOf({
      ...PLUGIN,
      "plugin/node_modules/small/package.json": pkg("small", { license: { type: "MIT" } }),
      [`plugin/node_modules/small/${name}`]: "The license of small\n",
      // Code that is named for what it does with licenses is no license.
      "plugin/node_modules/small/license.js": "module.exports = 1;\n",
      "plugin/node_modules/small/index.js": "",
    });
    const plugin = join(root, "plugin");
    expect(await writeNotices(plugin, [bundleOf({ "node_modules/small/index.js": 5 })])).toEqual(
      [],
    );
    const text = await readFile(join(plugin, "dist", NOTICES_FILE), "utf8");
    expect(packagesIn(text)).toEqual(["small 1.2.3 (MIT)"]);
    expect(text).toContain("The license of small");
    expect(text).not.toContain("module.exports");
  });

  it("fails where the paths of a build are not from the plugin's root, and says what to set", async () => {
    const root = await treeOf({
      ...PLUGIN,
      "plugin/node_modules/small/package.json": pkg("small"),
      "plugin/node_modules/small/LICENSE": "The license of small\n",
      "plugin/node_modules/small/index.js": "",
    });
    const plugin = join(root, "plugin");
    // What a build run from the folder above answers, which was read as "no package but its own".
    await expect(
      writeNotices(plugin, [bundleOf({ "plugin/node_modules/small/index.js": 5 })]),
    ).rejects.toThrow(/plugin\/node_modules\/small\/index\.js.*absWorkingDir: root/s);
    await expect(readFile(join(plugin, "dist", NOTICES_FILE))).rejects.toThrow();
  });

  it("knows the plugin's own files where its root is reached by a link", async () => {
    const root = await treeOf({
      ...PLUGIN,
      "plugin/node_modules/small/package.json": pkg("small"),
      "plugin/node_modules/small/LICENSE": "The license of small\n",
      "plugin/node_modules/small/index.js": "",
      // Held by the workspace the plugin is of, beside its real folder and not beside the link.
      "node_modules/shared/package.json": pkg("shared"),
      "node_modules/shared/LICENSE": "The license of shared\n",
      "node_modules/shared/index.js": "",
    });
    const link = join(root, "by", "link");
    await mkdir(dirname(link));
    await symlink(join(root, "plugin"), link, "junction");
    // A bundler names a file by its real path, from the real path of where it works.
    await writeNotices(link, [
      bundleOf({
        "src/server/index.ts": 9,
        "node_modules/small/index.js": 5,
        "../node_modules/shared/index.js": 5,
      }),
    ]);
    const text = await readFile(join(root, "plugin", "dist", NOTICES_FILE), "utf8");
    expect(packagesIn(text)).toEqual(["shared 1.2.3 (MIT)", "small 1.2.3 (MIT)"]);
  });

  it("passes over what is no file: what the bundler or a plugin of it made up", async () => {
    const root = await treeOf({
      ...PLUGIN,
      "plugin/node_modules/faces/package.json": pkg("faces"),
      "plugin/node_modules/faces/LICENSE": "The license of faces\n",
      "plugin/node_modules/faces/a.woff": "",
    });
    const plugin = join(root, "plugin");
    await writeNotices(plugin, [
      bundleOf({
        "<stdin>": 5,
        "<define:process.env.MODE>": 5,
        "virtual:words": 5,
        "(disabled):node_modules/off/b.js": 5,
        // A file, and what its address said after it.
        "node_modules/faces/a.woff?#iefix": 5,
        // From another drive, a bundler names a file by its whole path.
        [join(plugin, "src/server/index.ts")]: 5,
      }),
    ]);
    const text = await readFile(join(plugin, "dist", NOTICES_FILE), "utf8");
    expect(packagesIn(text)).toEqual(["faces 1.2.3 (MIT)"]);
  });
});
