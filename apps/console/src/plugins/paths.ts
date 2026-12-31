// Where the plugin host may read (docs/specs/plugins/host-and-lifecycle.md, "The host"): the
// plugins, and the console's own code the host and its threads import, resolved to the real paths
// the permission model compares against, since a package manager lays dependencies out through
// links.
import { realpath } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);

/** The compiled host, beside this module. */
export const HOST_ENTRY = fileURLToPath(new URL("./plugin-host.js", import.meta.url));

/** The root of the app: two levels above dist/plugins, where its node_modules are. */
const APP_ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** The package the host imports from, and that package's own dependency. */
const PACKAGES = ["@skillcdn/console", "zod"].map((name) => ({
  name,
  dir: dirname(require.resolve(`${name}/package.json`)),
}));

/**
 * The directories the host may read: the plugins, each plugin's own directory where it is linked
 * into the plugins' directory from elsewhere (a checkout, while a plugin is written), the app with
 * its dependencies, and the package the host imports from with that package's own dependency,
 * which a package manager may keep outside both. Nothing else: not the home directory, not the
 * system, not the console's configuration.
 */
export async function allowedReadRoots(
  pluginsDir: string,
  pluginDirs: readonly string[] = [],
): Promise<string[]> {
  const roots = [pluginsDir, ...pluginDirs, APP_ROOT, ...PACKAGES.map(({ dir }) => dir)];
  const resolved = await Promise.all(roots.map((root) => realpath(root)));
  return [...new Set(resolved)];
}

/** A place of the server, and what it is called to whoever has no business knowing where it is. */
interface Place {
  readonly dir: string;
  readonly as: string;
}

const OWN_PLACES: readonly Place[] = [
  { dir: APP_ROOT, as: "the console's " },
  ...PACKAGES.map(({ name, dir }) => ({ dir, as: `${name}/` })),
  // The program a host is started with, which the system names where it does not start.
  { dir: process.execPath, as: "node" },
];

/**
 * What a system or a loader said about a plugin, with no path of the server in it: a place in
 * the plugins' directory is said from there, the plugin's own as `node_modules/<package>`
 * wherever its links lead, and one of the console's own from where the console is.
 * `folders` are the plugins' directory, as it is configured and as it is.
 */
export function saidFromThere(
  words: string,
  folders: readonly string[],
  plugin: { readonly packageName: string; readonly dir: string | undefined },
): string {
  const places: Place[] = [
    ...OWN_PLACES,
    ...folders.map((dir) => ({ dir, as: "" })),
    ...(plugin.dir === undefined
      ? []
      : [{ dir: plugin.dir, as: `node_modules/${plugin.packageName}/` }]),
  ];
  const named = places
    .flatMap(({ dir, as }) => {
      const at = resolve(dir);
      return [at, pathToFileURL(at).href].map((from) => ({ from, as }));
    })
    // The longest first: a plugin's directory is within the plugins'.
    .sort((a, b) => b.from.length - a.from.length);
  return named.reduce((said, { from, as }) => {
    const place = new RegExp(
      `${from.replaceAll(/[\\^$.*+?()[\]{}|]/g, "\\$&")}(?![\\w.-])([/\\\\]?)`,
      "g",
    );
    return said.replaceAll(place, (_place, within: string) =>
      within === "" ? as.replace(/[/ ]$/, "") || "." : as,
    );
  }, words);
}
