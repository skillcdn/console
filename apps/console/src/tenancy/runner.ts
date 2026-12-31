import {
  ConfigError,
  RUNNER_API_POOL_MAX,
  RUNNER_POOL_MAX,
  type WorkspacesConfig,
} from "../config/config.js";
import { createDatabase, type Database, SERVING_CONNECT_MS } from "../db/client.js";
import { createControlDatabase } from "../db/control/client.js";
import { getControlSchemaStatus } from "../db/control/migrate.js";
import {
  noteWorkspaceActive,
  WORKSPACE_AWAKE_CHANNEL,
  type WorkspaceRow,
  workspaceNameOf,
} from "../db/control/workspaces.js";
import { startChannelListener } from "../db/listener.js";
import { endRole, sayRole } from "../db/queries/hosting.js";
import { createHostedAccounts, type HostedAccounts } from "../hosting/accounts.js";
import { inProcessFetch, whenOver } from "../hosting/fetch.js";
import {
  createHostedHost,
  type HostedOverrides,
  type HostedWork,
  LOOK_EVERY_MS,
  whileHeld,
} from "../hosting/host.js";
import { type HeldSignIns, holdSignIns } from "../hosting/linking.js";
import type { Logger } from "../logger.js";
import { workspaceResolver } from "../roles/api.js";
import { type Signalled, type Stop, shutdownSignal, untilStopped, withinGrace } from "../stop.js";
import { APP_NAME, APP_VERSION } from "../version.js";
import { operatesThrough } from "./operating.js";
import { openRegistry, type WorkspaceRegistry } from "./registry.js";
import { atMost, severalAtATime } from "./several.js";
import { workspaceConfigOf } from "./unit-config.js";
import { createUnits, type UnitsOptions } from "./units.js";
import { unservedOver } from "./unserved.js";
import { AWAKE_FOR_MS, fits, QUIET_PASS_EVERY_MS, WORKSPACES_AT_A_TIME } from "./worker.js";

// The `runner` role over a deployment that holds several workspaces (ADR-0380): one process for
// all of them, and in it each workspace's accounts apart, over that workspace's own database and
// with that workspace's own API in front of them. A workspace in use has every account of its
// that runs at the console running; a quiet one is looked at every few minutes, and keeps only
// those something waits for, that are in the middle of something, or that listen at a messenger.
// So a deployment of many workspaces holds what the few in use need, and an account of a quiet
// one costs a row that is read now and then. A workspace that is suspended, half made or being
// taken away runs none.

/** For how long the role's word that it is there holds in a workspace: past two passes over the quiet ones. */
const HOLDS_MS = 2 * QUIET_PASS_EVERY_MS + 2 * 60_000;
/** How often that word is written anew in a workspace that is looked at more often. */
const SAY_EVERY_MS = 60_000;
/** How long a workspace that could not be begun with is left before it is tried again. */
const TRY_AGAIN_AFTER_MS = 60_000;
/** How often at most a workspace whose agents work is noted as in use. */
const NOTE_EVERY_MS = 60_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The line of a workspace none of whose accounts can be run here, with `why`: said once, until that changes. */
export const NOT_RUN = "the accounts of a workspace are not run at the console";

/** What a test hands in, beside what the role over one database takes. */
export interface WorkspacesRunnerOverrides extends HostedOverrides {
  readonly awakeForMs?: number | undefined;
  readonly quietPassEveryMs?: number | undefined;
  readonly tryAgainAfterMs?: number | undefined;
  readonly units?: Pick<UnitsOptions, "build"> | undefined;
}

/** A workspace whose accounts this process looks after now. */
interface Held {
  readonly row: WorkspaceRow;
  readonly database: Database;
  readonly signIns: HeldSignIns;
  readonly accounts: HostedAccounts;
  readonly workspaceId: () => Promise<string>;
  saidAt: number | undefined;
}

/**
 * What of a runner's own requests says that its workspace is in use: that an agent writes of its
 * work. What a runner says every half minute of itself does not, or no workspace with one would
 * ever fall quiet.
 */
const works = (request: Request): boolean =>
  request.method === "POST" && /\/sessions\/[^/]+\/events$/.test(new URL(request.url).pathname);

/** The role until the process is asked to stop. Resolves when it has shut down, within its grace. */
export async function runWorkspacesRunner(
  config: WorkspacesConfig,
  logger: Logger,
  stopped: Promise<Signalled> = shutdownSignal(),
  overrides: WorkspacesRunnerOverrides = {},
): Promise<void> {
  if (config.auth === undefined) {
    throw new ConfigError([
      "PUBLIC_URL, AUTH_SECRET: the runner role runs accounts that sign in, and needs signing in configured, as the api role has it",
    ]);
  }
  await withinGrace({ stopped, graceMs: config.http.shutdownGraceMs, logger }, async (stop) => {
    const running = whileHeld({
      lock: {
        connectionString: config.control.url,
        ca: config.database.ca,
        ...overrides.lock,
      },
      logger,
      stopped: stop.told,
      over: stop.over,
      begin: () => startWorkspacesRunner(config, logger, overrides, stop.over),
      settleMs: overrides.settleMs,
      startAgainMs: overrides.startAgainMs,
    });
    await Promise.all([running, untilStopped(stop.told)]);
  });
}

/**
 * The accounts of every workspace, looked after until it is closed; what is still under way over
 * any database is cut off when the time to end is `over` (`stop.ts`).
 */
export async function startWorkspacesRunner(
  config: WorkspacesConfig,
  logger: Logger,
  overrides: WorkspacesRunnerOverrides = {},
  over?: Stop["over"],
): Promise<HostedWork & { cut(): void }> {
  const awakeForMs = overrides.awakeForMs ?? AWAKE_FOR_MS;
  const tryAgainAfterMs = overrides.tryAgainAfterMs ?? TRY_AGAIN_AFTER_MS;
  const control = createControlDatabase({
    connectionString: config.control.url,
    ca: config.database.ca,
    maxConnections: 2,
    connectTimeoutMs: SERVING_CONNECT_MS,
    applicationName: `${APP_NAME}-runner`,
    over,
  });
  let registry: WorkspaceRegistry;
  try {
    const schema = await getControlSchemaStatus(control);
    if (!schema.current) {
      throw new Error(
        `the control database is not reachable, or does not hold this build's schema yet (${schema.expected}): run migrate first`,
      );
    }
    registry = await openRegistry({
      control,
      connectionString: config.control.url,
      ca: config.database.ca,
      logger,
      over,
    });
  } catch (error) {
    await control.close();
    throw error;
  }
  const host = await createHostedHost(config, logger, overrides);
  const { clock } = host;
  const units = createUnits({
    // No page is served from here, no plugin is called, and no line of the access log says what a
    // runner asks. Few ask at once, and of each workspace's connections this process holds few.
    config: {
      ...config,
      control: {
        ...config.control,
        poolMax: Math.min(config.control.poolMax, RUNNER_API_POOL_MAX),
      },
      http: { ...config.http, accessLog: false },
      web: { root: undefined },
    },
    logger,
    // As the role of one console does: it calls no workspace by its name. An administrator among
    // the accounts it runs may give theirs another.
    shared: { over, renames: false },
    nameElsewhere: (row) => workspaceNameOf(control, row, () => clock.now()),
    // An agent account that runs here asks its own API in this process, and is answered as anywhere.
    operates: operatesThrough(control, logger, clock),
    ...overrides.units,
  });

  const holds = new Map<string, Held>();
  const heard = new Map<string, number>();
  const failed = new Map<string, number>();
  const noted = new Map<string, number>();
  const said = new Map<string, string>();
  const lanes = new Map<string, Promise<void>>();
  const queued = new Set<string>();
  const opening = atMost(WORKSPACES_AT_A_TIME);
  let closed = false;

  const isAwake = (row: WorkspaceRow, now: number): boolean =>
    now - Math.max(row.lastActiveAt?.getTime() ?? 0, heard.get(row.id) ?? 0) < awakeForMs;
  /** Whether one more workspace may have accounts running: each holds a unit of the API. */
  const room = (): boolean =>
    [...holds.values()].filter((held) => held.accounts.running() > 0).length <
    config.control.awakeAtMost;

  /** The API of one workspace, in this process: its unit is held until the answer is over. */
  const fetchOf = (id: string) =>
    inProcessFetch(async (request) => {
      const row = registry.byId(id);
      if (row === undefined || row.state !== "active") {
        throw new Error("the workspace is not served now");
      }
      if (works(request)) {
        const at = clock.now().getTime();
        if (at - (noted.get(id) ?? 0) >= NOTE_EVERY_MS) {
          noted.set(id, at);
          noteWorkspaceActive(control, id, new Date(at)).catch((error: unknown) => {
            logger.warn({ err: error, slug: row.slug }, "a workspace was not noted as in use");
          });
        }
      }
      const { unit, leave } = await units.enter(row);
      try {
        return whenOver(await unit.fetch(request), leave);
      } catch (error) {
        leave();
        throw error;
      }
    });

  const sayOnce = (row: WorkspaceRow, why: string, detail: Record<string, unknown>): void => {
    if (said.get(row.id) !== why) {
      said.set(row.id, why);
      logger.warn({ slug: row.slug, ...detail, why }, NOT_RUN);
    }
  };

  const open = async (row: WorkspaceRow): Promise<Held | undefined> => {
    const own = workspaceConfigOf(config, row);
    if (own?.auth === undefined) {
      sayOnce(row, "keys", {});
      return undefined;
    }
    const database = createDatabase({
      connectionString: own.database.url,
      ca: own.database.ca,
      maxConnections: RUNNER_POOL_MAX,
      connectTimeoutMs: SERVING_CONNECT_MS,
      applicationName: `${APP_NAME}-runner`,
      over,
    });
    try {
      const unserved = await unservedOver(config, row, database);
      if (unserved !== undefined) {
        sayOnce(row, unserved.reason, unserved.said);
        await database.close();
        return undefined;
      }
      said.delete(row.id);
      const signIns = holdSignIns({
        workspace: row.id,
        database,
        config: { auth: own.auth },
        host,
        logger: logger.child({ slug: row.slug }),
        linked: () => void look(row.id),
        lookEveryMs: overrides.linkLookEveryMs,
      });
      const workspace = workspaceResolver(database, clock, own.workspace.name, false);
      return {
        row,
        database,
        signIns,
        accounts: createHostedAccounts({
          place: {
            key: row.id,
            database,
            origin: own.auth.publicUrl,
            fetch: fetchOf(row.id),
            signIns,
            secrets: signIns.secrets,
            logger: logger.child({ slug: row.slug }),
          },
          host,
          signedIn: signIns.linked,
        }),
        workspaceId: async () => (await workspace()).id,
        saidAt: undefined,
      };
    } catch (error) {
      await database.close();
      throw error;
    }
  };

  const shut = async (id: string, how: { readonly rests: boolean }): Promise<void> => {
    const held = holds.get(id);
    if (held === undefined) {
      return;
    }
    holds.delete(id);
    await held.signIns.close();
    await held.accounts.close(how.rests);
    if (!how.rests) {
      // The role is there for the quiet ones too: only where it ends does it say so.
      await endRole(held.database, host.instance, clock.now()).catch(() => undefined);
    }
    await held.database.close();
  };

  const settle = async (id: string): Promise<void> => {
    const row = registry.byId(id);
    if (closed || row === undefined || row.state !== "active") {
      await shut(id, { rests: false });
      return;
    }
    const before = holds.get(id);
    if (before !== undefined && !fits(before.row, row)) {
      await shut(id, { rests: true });
    }
    const now = clock.now().getTime();
    let held = holds.get(id);
    if (held === undefined) {
      if (now - (failed.get(id) ?? Number.NEGATIVE_INFINITY) < tryAgainAfterMs) {
        return;
      }
      held = await opening(() => open(row));
      if (held === undefined) {
        failed.set(id, now);
        return;
      }
      failed.delete(id);
      holds.set(id, held);
    }
    if (held.saidAt === undefined || now - held.saidAt >= SAY_EVERY_MS) {
      await sayRole(held.database, {
        workspaceId: await held.workspaceId(),
        instance: host.instance,
        version: APP_VERSION,
        now: new Date(now),
        until: new Date(now + HOLDS_MS),
      });
      held.saidAt = now;
    }
    await host.sends.recover(id, held.signIns.keeper);
    const awake = isAwake(row, now);
    await held.signIns.lookAfter();
    await held.accounts.look({ all: awake, room: held.accounts.running() > 0 || room() });
    if (!awake && held.accounts.running() === 0 && !held.signIns.waits()) {
      await shut(id, { rests: true });
    }
  };

  /** Looks at a workspace after whatever is under way for it; one that is queued is not queued twice. Never rejects. */
  const look = (id: string): Promise<void> => {
    if (queued.has(id)) {
      return lanes.get(id) ?? Promise.resolve();
    }
    queued.add(id);
    const next = (lanes.get(id) ?? Promise.resolve())
      .then(() => {
        queued.delete(id);
        return settle(id);
      })
      .catch((error: unknown) => {
        failed.set(id, clock.now().getTime());
        logger.error({ err: error, workspaceId: id }, "a workspace's accounts were not looked at");
      });
    lanes.set(id, next);
    void next.then(() => {
      if (lanes.get(id) === next) {
        lanes.delete(id);
      }
    });
    return next;
  };

  /**
   * The workspaces in use, and those looked after now; never one a look is under way for, which
   * holds a quiet one while it lasts: looked at again for that, it would never be let go of.
   */
  const lookAwake = (): void => {
    const now = clock.now().getTime();
    for (const [id, at] of heard) {
      if (now - at >= awakeForMs) {
        heard.delete(id);
      }
    }
    for (const row of registry.all()) {
      if (
        !lanes.has(row.id) &&
        (holds.has(row.id) || (row.state === "active" && isAwake(row, now)))
      ) {
        void look(row.id);
      }
    }
    for (const id of holds.keys()) {
      if (registry.byId(id) === undefined) {
        void look(id);
      }
    }
  };

  let passing: Promise<void> | undefined;
  const passQuiet = (): void => {
    if (closed || passing !== undefined) {
      return;
    }
    const quiet = registry
      .all()
      .filter((row) => row.state === "active" && !holds.has(row.id) && !queued.has(row.id));
    passing = severalAtATime(quiet, WORKSPACES_AT_A_TIME, ({ id }) => look(id))
      .then(async () => {
        if (!closed) {
          // What a call left of a workspace that is gone, or on its way there. One that is
          // suspended or closed may be served again, and one that could not be read now is looked
          // at next time: each keeps it, or a sign-in written anew would be lost.
          await host.sends.forget((id) => {
            const row = registry.byId(id);
            return row !== undefined && row.state !== "deleting";
          });
        }
      })
      .catch((error: unknown) => {
        logger.error({ err: error }, "the quiet workspaces' accounts were not looked at");
      })
      .finally(() => {
        passing = undefined;
      });
  };

  const unsubscribe = registry.onChange((changes) => {
    for (const change of changes) {
      failed.delete(change.id);
      if (!closed) {
        void look(change.id);
      }
    }
    units.changed(changes);
  });
  const listener = startChannelListener({
    connectionString: config.control.url,
    ca: config.database.ca,
    logger,
    what: "awake",
    applicationName: `${APP_NAME}-runner-awake`,
    channels: [WORKSPACE_AWAKE_CHANNEL],
    onNotification: (_channel, payload) => {
      if (UUID.test(payload) && !closed) {
        heard.set(payload, clock.now().getTime());
        failed.delete(payload);
        void look(payload);
      }
    },
    // One missed while it was not listening is in the registry's own reading.
    onListening: () => {},
    over,
  });
  logger.info({ workspaces: registry.all().length }, "runner running over the workspaces");
  lookAwake();
  passQuiet();
  const lookTimer = setInterval(lookAwake, overrides.lookEveryMs ?? LOOK_EVERY_MS);
  const passTimer = setInterval(passQuiet, overrides.quietPassEveryMs ?? QUIET_PASS_EVERY_MS);

  return {
    cut: () => host.sends.cut(),
    async close() {
      closed = true;
      clearInterval(lookTimer);
      clearInterval(passTimer);
      unsubscribe();
      host.products.close();
      await Promise.all([...lanes.values()]);
      await passing;
      await Promise.all([...holds.keys()].map((id) => shut(id, { rests: false })));
      await host.sends.close();
      await listener.close();
      units.drain();
      await units.close();
      await registry.close();
      await control.close();
    },
  };
}
