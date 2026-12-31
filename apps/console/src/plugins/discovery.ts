// What is installed (docs/specs/plugins/host-and-lifecycle.md, "Lifecycle"): the dependencies of
// `PLUGINS_DIR`'s package.json, each a package under its node_modules with a manifest, read as data
// without running anything. A plugin that cannot be read is failed with its reasons, and the
// console boots on; two that share a key fail together, so that neither answers for the other.
import { readFile, realpath } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import {
  CURRENT_PLUGIN_API,
  isPluginKey,
  PLUGIN_API_MAJORS,
  type PluginManifest,
  parsePluginManifest,
  satisfiesRange,
} from "@skillcdn/console/plugin";
import * as z from "zod";
import { APP_VERSION } from "../version.js";
import { type PluginProblem, packageProblem } from "./problems.js";

export interface InstalledPlugin {
  readonly key: string;
  /** The package's name on the registry, by which it is installed. */
  readonly packageName: string;
  readonly version: string;
  /** The package's directory, resolved: where the server module, the bundle and the skills are. */
  readonly dir: string;
  readonly manifest: PluginManifest;
}

export interface FailedPlugin {
  /** The key, where the manifest names one a plugin may have; else the package's name. */
  readonly key: string;
  readonly packageName: string;
  readonly version: string | undefined;
  readonly dir: string | undefined;
  readonly problems: readonly PluginProblem[];
}

export interface Discovery {
  /** The plugins that read, in the order they may be enabled: a plugin after those it requires. */
  readonly plugins: readonly InstalledPlugin[];
  readonly failed: readonly FailedPlugin[];
  /** The directory they were read from, as it is configured and as it is; none for a reading of no directory. */
  readonly folders?: readonly string[] | undefined;
}

/**
 * The package of an install, where it did not read: by its key, or, where its manifest is too
 * broken to say one, by the package the plugin was installed from.
 */
export const unreadOf = (
  { failed }: Discovery,
  install: { readonly key: string; readonly packageName: string },
): FailedPlugin | undefined =>
  failed.find(({ key }) => key === install.key) ??
  failed.find(({ key, packageName }) => key === packageName && packageName === install.packageName);

const packageSchema = z.object({
  name: z.string().min(1).max(214).optional(),
  version: z.string().min(1).max(100).optional(),
  dependencies: z.record(z.string(), z.string()).optional(),
});

const requiresFailed = (other: string): PluginProblem => ({
  words: `requires ${other}, which failed`,
  reason: { why: "requires_failed", other },
});

const PACKAGE_NAME = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, "utf8")) as unknown;
}

/** The dependencies of the directory's package.json: what the image installed. */
export async function installedPackageNames(pluginsDir: string): Promise<string[]> {
  const parsed = packageSchema.safeParse(await readJson(join(pluginsDir, "package.json")));
  if (!parsed.success) {
    throw new Error(`${join(pluginsDir, "package.json")} is not a package manifest`);
  }
  return Object.keys(parsed.data.dependencies ?? {}).filter((name) => PACKAGE_NAME.test(name));
}

/** What a reading of the plugins is told of the console: its version, which a manifest's `console` is held to; the package's when left out. */
export interface DiscoveryOptions {
  readonly consoleVersion?: string | undefined;
}

/** The plugin at `dir`, read as a console of `consoleVersion` reads one, or its problems. */
export async function readPluginPackage(
  packageName: string,
  dir: string,
  consoleVersion: string = APP_VERSION,
): Promise<InstalledPlugin | FailedPlugin> {
  const problems: PluginProblem[] = [];
  let version: string | undefined;
  try {
    const pkg = packageSchema.safeParse(await readJson(join(dir, "package.json")));
    if (!pkg.success) {
      problems.push(packageProblem("package.json is not a package manifest"));
    } else {
      version = pkg.data.version;
      if (version === undefined) {
        problems.push(packageProblem("package.json names no version"));
      }
    }
  } catch (error) {
    problems.push(
      packageProblem(
        `package.json could not be read: ${error instanceof Error ? error.message : String(error)}`,
      ),
    );
  }
  let manifestValue: unknown;
  try {
    manifestValue = await readJson(join(dir, "console-plugin.json"));
  } catch (error) {
    problems.push(
      packageProblem(
        `console-plugin.json could not be read: ${error instanceof Error ? error.message : String(error)}`,
      ),
    );
    return { key: packageName, packageName, version, dir, problems };
  }
  const parsed = parsePluginManifest(manifestValue);
  if (!parsed.ok) {
    problems.push(
      ...parsed.problems.map((problem) => packageProblem(`console-plugin.json: ${problem}`)),
    );
    const named = z.object({ key: z.string().refine(isPluginKey) }).safeParse(manifestValue);
    const key = named.success ? named.data.key : packageName;
    return { key, packageName, version, dir, problems };
  }
  const manifest = parsed.manifest;
  if (!(PLUGIN_API_MAJORS as readonly number[]).includes(manifest.pluginApi)) {
    problems.push({
      words: `the plugin was written against plugin API ${manifest.pluginApi}; this console serves ${PLUGIN_API_MAJORS.join(", ")} (currently ${CURRENT_PLUGIN_API}): it needs a version made for this console`,
      reason: { why: "plugin_api" },
    });
  }
  // The consoles the plugin declares it runs on, read where pluginApi is: a console outside the
  // range fails the plugin with the range and its own version, so that whoever installs reads
  // which of the two to move.
  if (manifest.console !== undefined && !satisfiesRange(consoleVersion, manifest.console)) {
    problems.push({
      words: `the plugin is built for a console ${manifest.console}; this console is ${consoleVersion}: it needs a version made for this console`,
      reason: { why: "console", range: manifest.console, version: consoleVersion },
    });
  }
  problems.push(...(await pathsLeavingPackage(dir, manifest)));
  if (problems.length > 0 || version === undefined) {
    return { key: manifest.key, packageName, version, dir, problems };
  }
  return { key: manifest.key, packageName, version, dir, manifest };
}

/**
 * The paths of a manifest that lead out of its package, each as a problem: by its words, and,
 * where it is there, by where the links on the way lead. The console reads what a manifest
 * names in its own process, some of it for anyone who asks (the bundle of the pages), so a
 * path out of the package would read whatever the console may read; the manifest's schema
 * refuses a step back, and this holds whatever reaches it.
 */
async function pathsLeavingPackage(
  dir: string,
  manifest: PluginManifest,
): Promise<PluginProblem[]> {
  const root = await realpath(dir);
  const within = (path: string): boolean => path.startsWith(`${root}${sep}`);
  const named: readonly (readonly [string, string | undefined])[] = [
    ["server", manifest.server],
    ["web", manifest.web],
    ["skills", manifest.skills],
    ["migrations", manifest.migrations],
    ["store.icon", manifest.store?.icon],
    ...manifest.notices.map(
      ({ key, image }) =>
        [
          `the image of the notice ${key}`,
          image === undefined || manifest.web === undefined ? undefined : join(manifest.web, image),
        ] as const,
    ),
  ];
  const problems: PluginProblem[] = [];
  for (const [field, path] of named) {
    if (path === undefined) {
      continue;
    }
    const lexical = resolve(root, path);
    let real = lexical;
    try {
      real = await realpath(lexical);
    } catch {
      // Not there: what is missing is said where it is read, and leads nowhere meanwhile.
    }
    if (!within(lexical) || !within(real)) {
      problems.push(packageProblem(`console-plugin.json: ${field} leads out of the package`));
    }
  }
  return problems;
}

/**
 * The plugins the image installed into `pluginsDir`, read and ordered, with those that failed.
 * The order puts a plugin after every plugin it requires; a plugin that requires one that is
 * missing or failed fails with it, and a cycle fails every plugin in it.
 */
export async function discoverPlugins(
  pluginsDir: string,
  options: DiscoveryOptions = {},
): Promise<Discovery> {
  const consoleVersion = options.consoleVersion ?? APP_VERSION;
  const root = await realpath(resolve(pluginsDir));
  const names = await installedPackageNames(root);
  const read = await Promise.all(
    names.map(async (name) => {
      const dir = join(root, "node_modules", ...name.split("/"));
      try {
        return await readPluginPackage(name, await realpath(dir), consoleVersion);
      } catch (error) {
        return {
          key: name,
          packageName: name,
          version: undefined,
          dir: undefined,
          problems: [
            {
              words: `the package is not installed: ${error instanceof Error ? error.message : String(error)}`,
              reason: { why: "not_installed" },
            },
          ],
        } satisfies FailedPlugin;
      }
    }),
  );
  const failed: FailedPlugin[] = read.filter(
    (plugin): plugin is FailedPlugin => "problems" in plugin,
  );
  const candidates = read.filter((plugin): plugin is InstalledPlugin => "manifest" in plugin);

  // Two packages with one key: neither answers for the other.
  const byKey = new Map<string, InstalledPlugin[]>();
  for (const plugin of candidates) {
    byKey.set(plugin.key, [...(byKey.get(plugin.key) ?? []), plugin]);
  }
  const unique: InstalledPlugin[] = [];
  for (const [key, plugins] of byKey) {
    if (plugins.length > 1) {
      for (const plugin of plugins) {
        const other = plugins
          .filter((one) => one !== plugin)
          .map((one) => one.packageName)
          .join(", ");
        failed.push({
          ...plugin,
          problems: [
            {
              words: `the key ${key} is also the key of ${other}`,
              reason: { why: "same_key", other },
            },
          ],
        });
      }
    } else if (plugins[0] !== undefined) {
      unique.push(plugins[0]);
    }
  }

  // What each requires must be there, and read; then a plugin comes after its requirements.
  const available = new Map(unique.map((plugin) => [plugin.key, plugin]));
  const ordered: InstalledPlugin[] = [];
  const placed = new Set<string>();
  const visiting = new Set<string>();
  const failedKeys = new Set(failed.map((plugin) => plugin.key));
  const fail = (plugin: InstalledPlugin, problem: PluginProblem) => {
    available.delete(plugin.key);
    failedKeys.add(plugin.key);
    failed.push({ ...plugin, problems: [problem] });
  };
  const place = (plugin: InstalledPlugin): boolean => {
    if (placed.has(plugin.key)) {
      return true;
    }
    if (visiting.has(plugin.key)) {
      fail(plugin, packageProblem(`requires ${plugin.key} through a cycle`));
      return false;
    }
    visiting.add(plugin.key);
    for (const required of Object.keys(plugin.manifest.requires)) {
      const found = available.get(required);
      if (found === undefined) {
        fail(
          plugin,
          failedKeys.has(required)
            ? requiresFailed(required)
            : {
                words: `requires ${required}, which is not installed`,
                reason: { why: "requires_missing", other: required },
              },
        );
        visiting.delete(plugin.key);
        return false;
      }
      if (!place(found)) {
        if (available.has(plugin.key)) {
          fail(plugin, requiresFailed(required));
        }
        visiting.delete(plugin.key);
        return false;
      }
    }
    visiting.delete(plugin.key);
    placed.add(plugin.key);
    ordered.push(plugin);
    return true;
  };
  for (const plugin of unique) {
    if (available.has(plugin.key)) {
      place(plugin);
    }
  }
  return {
    plugins: ordered,
    failed: failed.sort((a, b) => a.key.localeCompare(b.key)),
    folders: [...new Set([root, resolve(pluginsDir)])],
  };
}
