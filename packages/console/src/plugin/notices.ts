// What a plugin's bundles hold of others' code, said in the plugin's package. A plugin ships its
// bundles and no dependency, so whoever installs it has the code of this package, and of whatever
// else was bundled in, with nothing that says whose it is: the build writes that beside the
// bundles, each package by name with the license and the notice it came with (ADR-0003).
import { readdir, readFile, realpath, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve, sep } from "node:path";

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

/** The text of a license, or the notice with one: `license.md`, `LICENSE.MIT`, `MIT-LICENSE.txt`. */
const LICENSE_FILE = /^([a-z0-9]+-)?((un)?licen[cs]e|copying|notice)([-._][a-z0-9._-]*)?$/i;
/** A file named for a license that is a program or its data, and the text of none. */
const CODE_FILE = /\.([cm]?[jt]sx?|json|map|css)$/i;

/**
 * Whether an input is no file the bundler read: `<stdin>`, or a name under a namespace, as a
 * plugin of the bundler makes one up. A drive's letter begins a whole path, and is no namespace.
 */
const isMadeUp = (input: string): boolean =>
  !isAbsolute(input) && (input.startsWith("<") || /^[^/\\]+:/.test(input));

/** The real path of a file a build names, read without what an address says after it (`a.woff?#iefix`). */
async function realPathOf(root: string, input: string): Promise<string> {
  const real = (path: string) => realpath(resolve(root, path)).catch(() => undefined);
  const found = (await real(input)) ?? (await real(input.replace(/[?#].*$/s, "")));
  if (found === undefined) {
    throw new Error(
      `a build names ${input}, and there is no such file from ${root}: whose code the bundles hold is read from the plugin's root, so give each build absWorkingDir: root`,
    );
  }
  return found;
}

/** What a directory's package.json says; undefined where it has none. */
async function manifestOf(dir: string): Promise<Record<string, unknown> | undefined> {
  const text = await readFile(join(dir, "package.json"), "utf8").catch(() => undefined);
  return text === undefined ? undefined : (JSON.parse(text) as Record<string, unknown>);
}

/** The folder a package is installed in, of a file in one: right under the last `node_modules` of its path. */
function installedAt(file: string): string | undefined {
  const parts = file.split(sep);
  const at = parts.lastIndexOf("node_modules");
  return at === -1
    ? undefined
    : parts.slice(0, at + (parts[at + 1]?.startsWith("@") ? 3 : 2)).join(sep);
}

/**
 * The folder of the package a file is of where it is installed nowhere, as the plugin's own and
 * one linked from its repository: the nearest above it whose package.json has a name.
 */
async function namedAbove(file: string): Promise<string | undefined> {
  for (let dir = dirname(file); ; dir = dirname(dir)) {
    if (typeof (await manifestOf(dir))?.name === "string") {
      return dir;
    }
    if (dirname(dir) === dir) {
      return undefined;
    }
  }
}

/** The name of a package where its files are installed: `@acme/kit` in `node_modules/@acme/kit`. */
function installedAs(dir: string): string {
  const parts = dir.split(sep);
  return parts.slice(parts.lastIndexOf("node_modules") + 1).join("/");
}

/** What a package declares as its license, in the words of now or of before (`{ "type": "MIT" }`). */
function licenseOf(license: unknown): string {
  const said = typeof license === "object" ? (license as { type?: unknown } | null)?.type : license;
  return typeof said === "string" ? said : "no license declared";
}

/**
 * The license texts a package carries at its root; for one linked from its repository, which
 * keeps them at its own root, those of the nearest directory above that has any, up to that root.
 */
async function textsOf(packageDir: string, linked: boolean): Promise<BundledPackage["texts"]> {
  for (let dir = packageDir; ; dir = dirname(dir)) {
    const entries = await readdir(dir, { withFileTypes: true });
    const names = entries
      .filter(
        (entry) => entry.isFile() && LICENSE_FILE.test(entry.name) && !CODE_FILE.test(entry.name),
      )
      .map((entry) => entry.name)
      .sort();
    if (names.length > 0) {
      return Promise.all(
        names.map(async (name) => ({ name, text: await readFile(join(dir, name), "utf8") })),
      );
    }
    if (!linked || dirname(dir) === dir || entries.some((entry) => entry.name === ".git")) {
      return [];
    }
  }
}

/** The packages whose code the bundles hold, by name, the plugin's own left out. */
async function bundledPackages(
  root: string,
  metafiles: readonly BundleMetafile[],
): Promise<readonly BundledPackage[]> {
  const inputs = new Set(
    metafiles.flatMap((metafile) =>
      Object.values(metafile.outputs).flatMap((output) =>
        Object.entries(output.inputs)
          .filter(([input, { bytesInOutput }]) => bytesInOutput > 0 && !isMadeUp(input))
          .map(([input]) => input),
      ),
    ),
  );
  // The build names a file by its real path, and from the real path of the root.
  const own = await realpath(root);
  const dirs = new Map<string, { readonly linked: boolean }>();
  for (const input of inputs) {
    const file = await realPathOf(own, input);
    const installed = installedAt(file);
    const dir = installed ?? (await namedAbove(file));
    if (dir !== undefined && dir !== own) {
      dirs.set(dir, { linked: installed === undefined });
    }
  }
  // The same version of a package may be installed in several places: it is written once.
  const found = new Map<string, BundledPackage>();
  for (const [dir, { linked }] of dirs) {
    const { name, version, license } = (await manifestOf(dir)) ?? {};
    const one = {
      name: typeof name === "string" ? name : installedAs(dir),
      version: typeof version === "string" ? version : "unversioned",
      license: licenseOf(license),
      texts: await textsOf(dir, linked),
    };
    const named = `${one.name}@${one.version}`;
    if ((found.get(named)?.texts.length ?? 0) === 0) {
      found.set(named, one);
    }
  }
  return [...found.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, one]) => one);
}

const RULE = "=".repeat(78);

/**
 * Writes `dist/THIRD-PARTY-NOTICES.txt` of the plugin at `root`: every package whose code its
 * bundles hold, by name, version and license, each with the license text and the notice it came
 * with. `metafiles` are what the builds of the bundles answered, their paths from `root`
 * (esbuild's `metafile: true` with `absWorkingDir: root`); it fails where one names a file that
 * is not there, since whose that is cannot be told. Answers the packages that carry no license
 * text, for the build to say so: their license is asked of whoever publishes them.
 */
export async function writeNotices(
  root: string,
  metafiles: readonly BundleMetafile[],
): Promise<readonly string[]> {
  const packages = await bundledPackages(root, metafiles);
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
