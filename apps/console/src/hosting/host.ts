import { randomInt, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { getCACertificates } from "node:tls";
import { createSpawn, openWakeSocket, ownRunnerModules } from "@skillcdn/console/runner";
import { publicFetch } from "../adapters/public-fetch.js";
import { systemClock } from "../adapters/system-clock.js";
import type { Config } from "../config/config.js";
import { type RunnerLockOptions, takeRunnerLock } from "../db/runner-lock.js";
import type { Logger } from "../logger.js";
import type { HostedHost } from "./account.js";
import { messengerFetch, messengerSocket } from "./fetch.js";
import { createPlaces, createRoom } from "./places.js";
import { createProducts } from "./products.js";
import { createSends } from "./sends.js";

// What the role that runs accounts at the console is, whichever number of workspaces it does so
// for (ADR-0380): one process at work at a time, and in it everything that is made once.

/** How often a workspace in use is looked at for who is to run there. */
export const LOOK_EVERY_MS = 15_000;
/**
 * How long one that had to wait for the lock leaves the process before it: a holder that lost
 * the lock hears of it within this, and has ended its calls.
 */
const SETTLE_MS = 10_000;
/** How long one whose start failed waits before it starts again. */
const START_AGAIN_MS = 10_000;

/** What a test hands in, in the place of what a process makes itself. */
export type HostedOverrides = Partial<HostedHost> & {
  readonly settleMs?: number | undefined;
  readonly startAgainMs?: number | undefined;
  readonly lookEveryMs?: number | undefined;
  readonly linkLookEveryMs?: number | undefined;
  readonly lock?:
    | Pick<RunnerLockOptions, "askAgainMs" | "lookEveryMs" | "answerWithinMs">
    | undefined;
};

/** Makes what every account of this process is run with, over the folder of its volume. */
export async function createHostedHost(
  config: Pick<Config, "runner" | "plugins">,
  logger: Logger,
  overrides: HostedOverrides = {},
): Promise<HostedHost> {
  const { dataDir, registry, callsAtOnce, callsAWorkspace } = config.runner;
  const clock = overrides.clock ?? systemClock;
  const certificates = dataDir === undefined ? undefined : join(dataDir, "certificates.pem");
  // Without a folder no product's command is there, so that no call is ever made: the products
  // say so, and the folder the calls would have is named all the same.
  const sends =
    overrides.sends ??
    createSends({
      dir: join(dataDir ?? "runner", "sends"),
      places: createPlaces({ atOnce: callsAtOnce, aWorkspace: callsAWorkspace }),
      // From nothing: no variable of the console's reaches a product.
      spawn: createSpawn({}),
      env: config.plugins.hostEnv,
      certificates,
      logger,
    });
  if (dataDir !== undefined && certificates !== undefined && overrides.sends === undefined) {
    try {
      await mkdir(dataDir, { recursive: true });
      // The authorities this process trusts, an operator's own among them: the image has no file
      // of them, and a product that looks for the system's would trust nobody.
      await writeFile(certificates, `${getCACertificates("default").join("\n")}\n`);
      await sends.begin();
    } catch (error) {
      logger.error({ err: error }, "the folder of RUNNER_DATA_DIR cannot be worked in");
    }
  }
  return {
    instance: overrides.instance ?? randomUUID(),
    products: overrides.products ?? createProducts({ dir: dataDir, registry, logger, clock }),
    sends,
    // As many of the products' commands of signing in as of their calls: each waits for a person.
    linkRoom:
      overrides.linkRoom ?? createRoom({ atOnce: callsAtOnce, aWorkspace: callsAWorkspace }),
    modules: overrides.modules ?? ownRunnerModules({ user: "runner" }),
    wakes: overrides.wakes ?? {
      fetch: messengerFetch(),
      socket: messengerSocket(openWakeSocket),
    },
    elsewhere: overrides.elsewhere ?? publicFetch(),
    clock,
    random: overrides.random ?? (() => randomInt(2 ** 32) / 2 ** 32),
    timing: overrides.timing,
    extendEveryMs: overrides.extendEveryMs,
  };
}

/** The work of the role while it has the lock. */
export interface HostedWork {
  /** Ends it: every account let go of, and everything it opened closed. */
  close(): Promise<void>;
}

/**
 * Runs the role until the process is asked to stop: waits for the lock, works while it has it,
 * and where it loses it lets go of everything and waits for it again. `cut` ends at once what
 * may not go on for a moment longer: the lock is lost, or the time the process has to end is
 * `over` (`stop.ts`), after which nothing of a call may be left running without it.
 */
export async function whileHeld(input: {
  readonly lock: Omit<RunnerLockOptions, "stopped" | "logger">;
  readonly logger: Logger;
  readonly stopped: Promise<string>;
  readonly over?: AbortSignal | undefined;
  readonly begin: () => Promise<HostedWork & { cut(): void }>;
  readonly settleMs?: number | undefined;
  readonly startAgainMs?: number | undefined;
}): Promise<void> {
  const { logger, stopped } = input;
  let asked: string | undefined;
  const asking = stopped.then((signal) => {
    asked = signal;
    return "stopped" as const;
  });
  while (asked === undefined) {
    const lock = await takeRunnerLock({ ...input.lock, logger, stopped });
    if (lock === undefined) {
      break;
    }
    const gone = lock.lost.then(() => "lost" as const);
    if (lock.waited) {
      const first = await Promise.race([
        gone,
        asking,
        sleep(input.settleMs ?? SETTLE_MS).then(() => "settled" as const),
      ]);
      if (first !== "settled") {
        await lock.release();
        continue;
      }
    }
    let work: Awaited<ReturnType<typeof input.begin>>;
    try {
      work = await input.begin();
    } catch (error) {
      logger.error({ err: error }, "the accounts at the console could not be begun with");
      await lock.release();
      await Promise.race([asking, sleep(input.startAgainMs ?? START_AGAIN_MS)]);
      continue;
    }
    input.over?.addEventListener("abort", work.cut, { once: true });
    const how = await Promise.race([gone, asking]);
    if (how === "lost") {
      logger.error("the lock of the runner role was lost: every account is let go of");
      work.cut();
    } else {
      logger.info({ signal: asked }, "shutting down");
    }
    await work.close();
    input.over?.removeEventListener("abort", work.cut);
    await lock.release();
  }
  logger.info("shutdown complete");
}
