// What a plugin's bundles hold of others' code, said in the plugin's package. A plugin ships its
// bundles and no dependency, so whoever installs it has the code of this package, and of whatever
// else was bundled in, with nothing that says whose it is: the build writes that beside the
// bundles, each package by name with the license and the notice it came with (ADR-0003).
import { readdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";

/** The file in `dist/` that says whose code the bundles of a plugin hold. */
export const NOTICES_FILE = "THIRD-PARTY-NOTICES.txt";

/** What a bundler says of the bundles it wrote, as esbuild's `metafile` does: of each file, what went into it. */
export interface BundleMetafile {
  readonly outputs: Readonly<
    Record<
      string,
      { readonly inputs: Readonly<Record<string, { readonly bytesInOutput: number }>> }
    >
  >;
}

/** A package whose code a bundle holds. */
interface BundledPackage {
  readonly name: string;
  readonly version: string;
  /** What its package.json declares. */
  readonly license: string;
  /** The license and the notice it carries, each under its file's name. */
  readonly texts: readonly { readonly name: string; readonly text: string }[];
}

/** A file that is the text of a license, or the notice that goes with one. */
const LICENSE_FILE = /^(licen[cs]e|copying|notice)(-[a-z0-9]+)?(\.(md|markdown|txt))?$/i;

/** Whether a directory is where packages are installed: `node_modules`, or a scope in one. */
const holdsPackages = (dir: string): boolean =>
  basename(dir) === "node_modules" || basename(dirname(dir)) === "node_modules";

/** The package a file is of: the nearest directory above it whose package.json has a name. */
async function packageOf(
  file: string,
): Promise<{ readonly dir: string; readonly manifest: Record<string, unknown> } | undefined> {
  for (let dir = dirname(file); ; dir = dirname(dir)) {
    const text = await readFile(join(dir, "package.json"), "utf8").catch(() => undefined);
    if (text !== undefined) {
      const manifest = JSON.parse(text) as Record<string, unknown>;
      if (typeof manifest.name === "string") {
        return { dir, manifest };
      }
    }
    if (dirname(dir) === dir) {
      return undefined;
    }
  }
}

/**
 * The license texts a package carries at its root; for one linked from its repository, which
 * keeps them at its own root, those of the nearest directory above that has any, up to that root.
 */
async function textsOf(packageDir: string): Promise<BundledPackage["texts"]> {
  for (let dir = packageDir; ; dir = dirname(dir)) {
    const entries = await readdir(dir, { withFileTypes: true });
    const names = entries
      .filter((entry) => entry.isFile() && LICENSE_FILE.test(entry.name))
      .map((entry) => entry.name)
      .sort();
    if (names.length > 0) {
      return Promise.all(
        names.map(async (name) => ({ name, text: await readFile(join(dir, name), "utf8") })),
      );
    }
    const above = dirname(dir);
    if (above === dir || holdsPackages(above) || entries.some((entry) => entry.name === ".git")) {
      return [];
    }
  }
}

/** The packages whose code the bundles hold, by name, the plugin's own left out. */
async function bundledPackages(
  root: string,
  metafiles: readonly BundleMetafile[],
): Promise<readonly BundledPackage[]> {
  const files = new Set(
    metafiles.flatMap((metafile) =>
      Object.values(metafile.outputs).flatMap((output) =>
        Object.entries(output.inputs)
          .filter(([, input]) => input.bytesInOutput > 0)
          .map(([file]) => resolve(root, file)),
      ),
    ),
  );
  const found = new Map<string, BundledPackage>();
  for (const file of files) {
    const at = await packageOf(file);
    if (at === undefined || at.dir === root || found.has(at.dir)) {
      continue;
    }
    const { name, version, license } = at.manifest;
    found.set(at.dir, {
      name: String(name),
      version: String(version),
      license: typeof license === "string" ? license : "no license declared",
      texts: await textsOf(at.dir),
    });
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

const RULE = "=".repeat(78);

/**
 * Writes `dist/THIRD-PARTY-NOTICES.txt` of the plugin at `root`: every package whose code its
 * bundles hold, by name, version and license, each with the license text and the notice it came
 * with. `metafiles` are what the builds of the bundles answered, their paths from `root`
 * (esbuild's `metafile: true` with `absWorkingDir: root`). Answers the packages that carry no
 * license text, for the build to say so: their license is asked of whoever publishes them.
 */
export async function writeNotices(
  root: string,
  metafiles: readonly BundleMetafile[],
): Promise<readonly string[]> {
  const packages = await bundledPackages(resolve(root), metafiles);
  const text = [
    "Third-party notices",
    "",
    "The bundles in this directory hold code of the packages below. Each is under its own",
    "license, whose text follows its name, with the notice it came with where it has one.",
    ...packages.flatMap((found) => [
      "",
      RULE,
      `${found.name} ${found.version} (${found.license})`,
      RULE,
      ...(found.texts.length === 0
        ? ["", "The package came with no license text."]
        : found.texts.flatMap((one) => ["", `--- ${one.name} ---`, "", one.text.trimEnd()])),
    ]),
  ];
  await writeFile(join(root, "dist", NOTICES_FILE), `${text.join("\n")}\n`);
  return packages
    .filter((found) => found.texts.length === 0)
    .map((found) => `${found.name}@${found.version}`);
}
