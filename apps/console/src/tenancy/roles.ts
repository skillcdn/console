import { systemClock } from "../adapters/system-clock.js";
import { createRotation } from "../auth/secrets.js";
import { ConfigError, type WorkspacesConfig } from "../config/config.js";
import { type ControlDatabase, createControlDatabase } from "../db/control/client.js";
import { readControlServer } from "../db/control/cluster.js";
import { migrateControlDatabase } from "../db/control/migrate.js";
import { resealControl } from "../db/control/reseal.js";
import { MIGRATE_ROLE_LOCK_WAIT_MS } from "../db/migrate.js";
import type { Logger } from "../logger.js";
import type { AdminAnswer } from "../roles/admin.js";
import { runVerify } from "../roles/verify.js";
import { migrateStep, type Role } from "../roles.js";
import type { Signalled } from "../stop.js";
import { APP_NAME } from "../version.js";
import { runWorkspaceAdmin, workspaceFlag } from "./admin.js";
import { controlClosed, superuserRefusal } from "./provision.js";
import { rollOutWorkspaces } from "./rollout.js";
import { resealWorkspace } from "./rotation.js";
import { runWorkspacesApi } from "./serve.js";
import { workspaceNamed } from "./unit-config.js";

// The roles of the image where the deployment names a control database (ADR-0363, ADR-0369): the
// same words, each doing over the control database and the workspaces it names what it does over
// a console's one database.

/**
 * The first half of `migrate` there: brings the control database to this build's schema, under a
 * lock of its own, and closes it to every role of the server but its own, where its role may.
 * Safe to run again, and by several at once. The workspaces follow (`rollOutWorkspaces`). An
 * address that signs in as a superuser of the server is a setting at fault, said before anything
 * is written: the first thing run at a deployment is where its operator reads it.
 */
export async function runControlMigrate(
  config: WorkspacesConfig,
  logger: Logger,
  lockWaitMs: number = MIGRATE_ROLE_LOCK_WAIT_MS,
): Promise<void> {
  const control = createControlDatabase({
    connectionString: config.control.url,
    ca: config.database.ca,
    applicationName: `${APP_NAME}-migrate`,
  });
  try {
    const almighty = superuserRefusal(await readControlServer(control));
    if (almighty !== undefined) {
      throw new ConfigError([`CONTROL_DATABASE_URL: ${almighty}`]);
    }
    const { latest } = await migrateControlDatabase(config.control.url, {
      ca: config.database.ca,
      lock: {
        waitMs: lockWaitMs,
        onWait: (holder) => logger.info({ holder }, "waiting for the control migrations' lock"),
      },
    });
    logger.info({ latest }, "control migrations applied");
    const closed = await controlClosed(control);
    if (closed.closed) {
      logger.info("the control database is closed to every role but its own");
    } else {
      // No workspace is made while it is open: said here, where a rollout's log is read.
      logger.warn(closed.said);
    }
  } finally {
    await control.close();
  }
}

/**
 * `migrate reseal` there (ADR-0127): seals again, under the deployment's current secret, what
 * the control database keeps that only the secret before opens, a workspace's database password
 * and its own secret, and says how many of each kind, as the step over a console's database
 * does. `left` is how many values the secret before still opens alone.
 */
export async function runControlReseal(
  config: WorkspacesConfig,
  logger: Logger,
  rowsAtATime?: number,
): Promise<{ readonly left: number }> {
  const previous = config.auth.previousSecret;
  if (previous === undefined) {
    throw new ConfigError([
      "AUTH_SECRET_PREVIOUS: migrate reseal reads the secret before beside the current one, and this role was given none: run it with the settings the api runs with, while the rotation lasts",
    ]);
  }
  const control = createControlDatabase({
    connectionString: config.control.url,
    ca: config.database.ca,
    applicationName: `${APP_NAME}-migrate`,
  });
  try {
    const counts = await resealControl(
      control,
      createRotation(config.auth.secret, previous),
      rowsAtATime,
    );
    const sum = (of: (count: (typeof counts)[number]) => number): number =>
      counts.reduce((total, count) => total + of(count), 0);
    const resealed = sum((count) => count.resealed);
    const left = sum((count) => count.left);
    const said = {
      resealed,
      openedByPrevious: resealed + left,
      unopened: sum((count) => count.unopened),
      left,
      kinds: Object.fromEntries(counts.map(({ kind, ...count }) => [kind, count] as const)),
    };
    if (said.left > 0) {
      logger.error(said, "sealed again");
    } else if (said.unopened > 0) {
      logger.warn(said, "sealed again");
    } else {
      logger.info(said, "sealed again");
    }
    if (said.openedByPrevious === 0 && said.unopened > 0) {
      logger.warn(
        { unopened: said.unopened },
        "the previous secret opened no value: unless an earlier run sealed the values again, check that AUTH_SECRET_PREVIOUS is the secret the deployment had, given in the same form, before it is taken out",
      );
    }
    return { left: said.left };
  } finally {
    await control.close();
  }
}

/** What a role answered: words it does not read, what a word said or refused, or how much was left undone. */
export type WorkspacesRoleAnswer =
  { readonly usage: string } | AdminAnswer | { readonly left: number };

/** The words `migrate` reads there: none, `reseal`, and `reseal` of one workspace's own values. */
export const MIGRATE_USAGE = "console migrate [reseal [--workspace <slug>]]";
/** The words `verify` reads there: the workspace whose transcript it checks is always named. */
export const VERIFY_USAGE = "console verify --workspace <slug> [<month>...]";

/** Runs a step with the control database open, and closes it after. */
async function withControl<T>(
  config: WorkspacesConfig,
  role: Role,
  run: (control: ControlDatabase) => Promise<T>,
): Promise<T> {
  const control = createControlDatabase({
    connectionString: config.control.url,
    ca: config.database.ca,
    maxConnections: 2,
    applicationName: `${APP_NAME}-${role}`,
  });
  try {
    return await run(control);
  } finally {
    await control.close();
  }
}

/**
 * Runs a role of the image over a deployment that holds several workspaces (ADR-0369). `migrate`
 * keeps the control database and rolls every workspace out; its `reseal`, `verify` and the
 * `admin` words of a single console work on the one workspace `--workspace` names, by the code a
 * single console runs, over that workspace's database and under its own secret. The `worker`
 * runs the jobs of every workspace (`worker.ts`), `runner` the agent accounts of each that run
 * at the console (`runner.ts`, ADR-0380), and `api` serves them, each by its host
 * (`serve.ts`, ADR-0361), until the process is told to end. None does over the control database
 * what a role does over a board's.
 */
export async function runWorkspacesRole(
  config: WorkspacesConfig,
  logger: Logger,
  role: Role,
  args: readonly string[],
  /** What the entry point heard of a stop signal (stop.ts), for a role that runs until then. */
  stopped?: Promise<Signalled>,
): Promise<WorkspacesRoleAnswer> {
  if (role === "migrate") {
    const flag = workspaceFlag(args);
    if ("unread" in flag) {
      return {
        usage: flag.unread === undefined ? MIGRATE_USAGE : `${MIGRATE_USAGE}: ${flag.unread}`,
      };
    }
    const step = migrateStep(flag.rest);
    const { slug } = flag;
    if (step === undefined || (step === "migrate" && slug !== undefined)) {
      return { usage: MIGRATE_USAGE };
    }
    if (step === "reseal") {
      // The control database's own sealed values, or one workspace's, under that workspace's secret.
      return slug === undefined
        ? runControlReseal(config, logger)
        : withControl(config, role, (control) =>
            resealWorkspace({ config, control, logger, now: systemClock.now() }, slug),
          );
    }
    await runControlMigrate(config, logger);
    // Then every workspace, to the same build: how many were left behind is the role's answer.
    return rollOutWorkspaces(config, logger);
  }
  if (role === "admin") {
    return runWorkspaceAdmin(config, args, { logger });
  }
  if (role === "worker") {
    // Loaded here, as each role loads its own graph: `migrate` does not pay for the jobs.
    const { runWorkspacesWorker } = await import("./worker.js");
    await runWorkspacesWorker(config, logger, stopped);
    return { left: 0 };
  }
  if (role === "runner") {
    const { runWorkspacesRunner } = await import("./runner.js");
    await runWorkspacesRunner(config, logger, stopped);
    return { left: 0 };
  }
  if (role === "verify") {
    const flag = workspaceFlag(args);
    if ("unread" in flag) {
      return {
        usage: flag.unread === undefined ? VERIFY_USAGE : `${VERIFY_USAGE}: ${flag.unread}`,
      };
    }
    const { slug } = flag;
    if (slug === undefined) {
      return { usage: VERIFY_USAGE };
    }
    return withControl(config, role, async (control) => {
      const named = await workspaceNamed(config, control, slug);
      if ("said" in named) {
        return { said: named.said, refused: true };
      }
      const verified = await runVerify(named.unit, logger.child({ slug }), flag.rest);
      return "usage" in verified
        ? { usage: `${VERIFY_USAGE}: ${verified.usage}` }
        : { left: verified.unheld };
    });
  }
  if (role === "api") {
    await runWorkspacesApi(config, logger, { until: stopped });
    return { left: 0 };
  }
  throw new ConfigError([
    `CONTROL_DATABASE_URL: the ${role} role does not run over several workspaces in this build: api serves them, and migrate, worker, verify and admin keep them`,
  ]);
}
