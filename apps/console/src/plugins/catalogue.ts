// The plugins the image carries, as a process that serves several workspaces reads them
// (ADR-0372): once. What a plugin's code is the operator decides, and it is the same for every
// workspace: which packages there are, what their manifests say, and what each server module
// declares, read in a host of its own that is handed nothing of any workspace and ended after.
// What is on, and with which settings, secrets and records, each workspace says for itself, in
// the `Plugins` its unit holds. The places for hosts, which the workspaces share, are kept here
// with it.
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { type Config, ConfigError } from "../config/config.js";
import type { Logger } from "../logger.js";
import { type Discovery, discoverPlugins, type InstalledPlugin } from "./discovery.js";
import { PluginHost } from "./host.js";
import { HostRoom, type Lodger } from "./host-room.js";
import type { OutboundOptions } from "./outbound.js";
import { allowedReadRoots, HOST_ENTRY } from "./paths.js";
import type { HostPlugin, LoadReply } from "./protocol.js";
import type { PluginRoles } from "./sql-roles.js";

/**
 * What a process that serves several workspaces hands each of them for its plugins (ADR-0372):
 * the reading they share, and what is the one workspace's own.
 */
export interface SharedPlugins {
  readonly catalogue: PluginCatalogue;
  /** The workspace the hosts are for, by which the places are shared out. */
  readonly holder: string;
  /**
   * Who makes its plugins' roles in its database. Left out, nobody does, and a plugin that asks
   * for a schema of its own is told that the console has none to give.
   */
  readonly roles?: PluginRoles | undefined;
  /** Whether a plugin whose role is fit already is let be, as a process that serves does; a rollout looks at every one. */
  readonly keepsFit?: boolean | undefined;
  /**
   * Whether the workspace is suspended (ADR-0361): its plugins are listed as they stand, nothing
   * is written as they are read, and none of their code runs.
   */
  readonly suspended?: boolean | undefined;
  /** How long a call waits for a place; `HOST_PLACE_WAIT_MS` where left out. */
  readonly placeWaitMs?: number | undefined;
  /** What the plugins' outbound requests go by, in place of the system's resolver and https: a test's. */
  readonly outbound?: Pick<OutboundOptions, "resolve" | "send"> | undefined;
  /** How often the plugins' jobs are looked at where the workspace is in use, in place of the role's own time: a test's. */
  readonly scheduleEveryMs?: number | undefined;
}

/** The packages of `PLUGINS_DIR` as read from the disk, and where a host may read. */
export interface PluginImage {
  readonly dir: string;
  readonly discovery: Discovery;
  readonly allowRead: readonly string[];
}

/** Reads the directory the image installed its plugins into; one that is not there is a setting to fix. */
export async function readPluginImage(dir: string | undefined): Promise<PluginImage> {
  if (dir === undefined) {
    throw new ConfigError(["PLUGINS_DIR: not set"]);
  }
  const info = await stat(dir).catch(() => undefined);
  if (info === undefined || !info.isDirectory()) {
    throw new ConfigError([`PLUGINS_DIR: not a directory that can be read: ${dir}`]);
  }
  let discovery: Discovery;
  try {
    discovery = await discoverPlugins(dir);
  } catch (error) {
    throw new ConfigError([
      `PLUGINS_DIR: ${error instanceof Error ? error.message : String(error)}`,
    ]);
  }
  const allowRead = await allowedReadRoots(
    dir,
    discovery.plugins.map((plugin) => plugin.dir),
  );
  return { dir, discovery, allowRead };
}

/** A plugin as its host is told to load it. */
export function hostPluginOf(plugin: InstalledPlugin, memoryMb: number): HostPlugin {
  return {
    key: plugin.key,
    server: join(plugin.dir, plugin.manifest.server),
    version: plugin.version,
    memoryMb,
  };
}

/** How long a module's description waits for a place: whoever asks waits behind the plugins at work. */
const PLACE_FOR_READING_MS = 60_000;
/** How long a module that did not load is taken for one that does not, before it is tried again. */
const FAILED_FOR_MS = 60_000;
/** Whose the hosts are that read what a module declares: the process's own, and no workspace's. */
const OWN = "";

/** How many workspaces' failures are remembered as told, before the oldest are forgotten and told again. */
const TOLD_AT_MOST = 10_000;

export interface PluginCatalogueOptions {
  readonly plugins: Pick<Config["plugins"], "dir" | "hostEnv" | "memoryMb">;
  /** How many hosts the process has up at once, every workspace's together. */
  readonly hostsAtMost: number;
  readonly logger: Logger;
  /** The compiled host; another where the console runs from its sources, as its tests do. */
  readonly entry?: string | undefined;
  /** How long a host gets to start (`PluginHostOptions.startMs`), a workspace's as well. */
  readonly startMs?: number | undefined;
  readonly failedForMs?: number | undefined;
}

export class PluginCatalogue {
  readonly image: PluginImage;
  readonly room: HostRoom;
  readonly entry: string;
  readonly startMs: number | undefined;
  private readonly options: PluginCatalogueOptions;
  /** What each module declares, by the plugin's key: read once, and again only where it failed. */
  private readonly read = new Map<string, Promise<LoadReply>>();
  /** What each workspace was last told of a plugin of its that failed. */
  private readonly told = new Map<string, string>();
  /** The hosts that read a module now. */
  private readonly reading = new Set<PluginHost>();
  private closed = false;

  constructor(image: PluginImage, options: PluginCatalogueOptions) {
    this.image = image;
    this.options = options;
    this.room = new HostRoom(options.hostsAtMost);
    this.entry = options.entry ?? HOST_ENTRY;
    this.startMs = options.startMs;
  }

  /** What a plugin's server module declares, or why it does not load: the same answer for every workspace. */
  readonly described = (plugin: HostPlugin): Promise<LoadReply> => {
    const known = this.read.get(plugin.key);
    if (known !== undefined) {
      return known;
    }
    const reading = this.load(plugin).catch(
      (error: unknown): LoadReply => ({
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        problems: [],
      }),
    );
    this.read.set(plugin.key, reading);
    void reading.then((reply) => {
      const { logger } = this.options;
      if (reply.ok) {
        logger.info({ plugin: plugin.key, version: plugin.version }, "plugin loaded");
      } else if (!this.closed) {
        logger.warn(
          { plugin: plugin.key, error: reply.error, problems: reply.problems },
          "a plugin failed to load",
        );
        // A host may not have come up in its time where the process had much to do: what is
        // asked of the plugin once this has passed is not answered by that.
        setTimeout(
          () => this.read.delete(plugin.key),
          this.options.failedForMs ?? FAILED_FOR_MS,
        ).unref();
      }
    });
    return reading;
  };

  /**
   * Reads every module ahead of the first workspace that asks, as many at once as there are
   * places: that workspace then waits for none of them.
   */
  async warm(): Promise<void> {
    await Promise.all(
      this.image.discovery.plugins.map((plugin) =>
        this.described(hostPluginOf(plugin, this.options.plugins.memoryMb)),
      ),
    );
  }

  /**
   * Whether a workspace is told for the first time in this process that a plugin enabled there
   * failed as it did. A console's process takes stock of its plugins once, as it starts; one that
   * serves several takes stock of a workspace's each time it is used, and tells it no more often.
   */
  firstTold(holder: string, key: string, problem: string): boolean {
    const what = `${holder} ${key}`;
    if (this.told.get(what) === problem) {
      return false;
    }
    this.told.delete(what);
    this.told.set(what, problem);
    for (const oldest of this.told.keys()) {
      if (this.told.size <= TOLD_AT_MOST) {
        break;
      }
      this.told.delete(oldest);
    }
    return true;
  }

  /** Ends the hosts that read a module still; those of a workspace are its unit's to end. */
  async close(): Promise<void> {
    this.closed = true;
    await Promise.all([...this.reading].map((host) => host.stop()));
  }

  private async load(plugin: HostPlugin): Promise<LoadReply> {
    const lodger: Lodger = { holder: OWN, idle: () => false, end: () => Promise.resolve() };
    if (!(await this.room.enter(lodger, PLACE_FOR_READING_MS))) {
      return {
        ok: false,
        error: "no plugin host could be started for it: as many as the process has were at work",
        problems: [],
      };
    }
    if (this.closed) {
      this.room.leave(lodger);
      return { ok: false, error: "the process is shutting down", problems: [] };
    }
    const host = new PluginHost({
      entry: this.entry,
      allowRead: this.image.allowRead,
      env: this.options.plugins.hostEnv,
      logger: this.options.logger,
      startMs: this.startMs,
      onContext: () => Promise.reject(new Error("no workspace is behind this host")),
    });
    this.reading.add(host);
    try {
      return await host.load(plugin);
    } finally {
      await host.stop();
      this.reading.delete(host);
      this.room.leave(lodger);
    }
  }
}

/** Reads what the image carries, for a process that serves or keeps several workspaces. */
export async function openPluginCatalogue(
  options: PluginCatalogueOptions,
): Promise<PluginCatalogue> {
  const image = await readPluginImage(options.plugins.dir);
  const { plugins, failed } = image.discovery;
  for (const one of failed) {
    options.logger.warn({ plugin: one.key, problems: one.problems }, "a plugin failed to read");
  }
  options.logger.info(
    {
      plugins: plugins.map((plugin) => plugin.key),
      failed: failed.map((plugin) => plugin.key),
      directory: image.dir,
      hostsAtMost: options.hostsAtMost,
    },
    "plugins read",
  );
  return new PluginCatalogue(image, options);
}
