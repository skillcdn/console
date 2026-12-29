import { setTimeout as sleep } from "node:timers/promises";
import type { Logger } from "../logger.js";
import { answeredWithin, sslOf } from "./client.js";

// One process of the role that runs accounts at the console works at a time in a deployment
// (ADR-0380): two would hand an account's agent everything twice. The lock is a session's of the
// database, on a connection of its own: a process that ends, however it ends, gives it up with
// its connection, and one that waits has it within a second. The holder asks its connection every
// few seconds whether it is there, since a connection that was dropped on the way says nothing:
// a holder that is not answered has to take the lock for lost, and lets go of everything. This one
// connection is not handed the end of the process's grace (`stop.ts`): what is cut off then ends
// in a moment, and the lock goes with the process, so that no other begins before.

/** Arbitrary constant of this lock, beside the migrations' and a workspace's making. */
const RUNNER_ROLE_LOCK_KEY = 5_434_005;
/** How often a process that waits for the lock asks again. */
const ASK_AGAIN_MS = 1000;
/** How often the holder asks whether its connection is there, and how long it waits for the answer. */
const LOOK_EVERY_MS = 4000;
const ANSWER_WITHIN_MS = 4000;
/** How long one that finds no database waits before it asks again, at first and at the most. */
const NO_DATABASE_MS = 1000;
const NO_DATABASE_AT_MOST_MS = 30_000;
/**
 * How soon the server gives up the session of a holder whose machine is gone, by which one that
 * waits has the lock: ten seconds of silence, and three questions more, five seconds apart.
 */
const KEEPALIVES: Readonly<Record<string, string>> = {
  tcp_keepalives_idle: "10",
  tcp_keepalives_interval: "5",
  tcp_keepalives_count: "3",
};

export interface RunnerLock {
  /** Whether another process had it when this one asked first: what that one was at may go on for a moment. */
  readonly waited: boolean;
  /** Resolves once the lock is lost: the connection ended, or does not answer. */
  readonly lost: Promise<void>;
  /** Gives it up; `lost` resolves with it. */
  release(): Promise<void>;
}

export interface RunnerLockOptions {
  readonly connectionString: string;
  readonly ca?: string | undefined;
  readonly logger: Logger;
  /** Resolves when the process is asked to stop: one that waits for the lock waits no longer. */
  readonly stopped: Promise<unknown>;
  readonly askAgainMs?: number | undefined;
  readonly lookEveryMs?: number | undefined;
  readonly answerWithinMs?: number | undefined;
}

/** Takes the lock, waiting for as long as another process has it; nothing where the process was asked to stop first. */
export async function takeRunnerLock(options: RunnerLockOptions): Promise<RunnerLock | undefined> {
  const { logger } = options;
  const answerWithinMs = options.answerWithinMs ?? ANSWER_WITHIN_MS;
  let stopping = false;
  const stopped = options.stopped.then(() => {
    stopping = true;
  });
  const pause = (ms: number): Promise<unknown> => Promise.race([sleep(ms), stopped]);
  const { Client, ...bounds } = answeredWithin(answerWithinMs);
  let waited = false;
  let away = NO_DATABASE_MS;
  while (!stopping) {
    const client = new Client({
      connectionString: options.connectionString,
      ssl: sslOf(options.ca),
      application_name: "console-runner-lock",
      connectionTimeoutMillis: answerWithinMs,
      ...bounds,
      // The bound on an answer is the whole of it here: a holder that waits longer runs on
      // while another process may have the lock.
      query_timeout: answerWithinMs,
    });
    let gone = (): void => undefined;
    const lost = new Promise<void>((resolve) => {
      gone = resolve;
    });
    client.on("error", () => gone());
    client.on("end", () => gone());
    try {
      await client.connect();
      for (const [setting, value] of Object.entries(KEEPALIVES)) {
        await client.query("select set_config($1, $2, false)", [setting, value]);
      }
      away = NO_DATABASE_MS;
      while (!stopping) {
        const { rows } = await client.query<{ locked: boolean }>(
          "select pg_try_advisory_lock($1) as locked",
          [RUNNER_ROLE_LOCK_KEY],
        );
        if (rows[0]?.locked === true) {
          const looking = setInterval(() => {
            client.query("select 1").catch(() => gone());
          }, options.lookEveryMs ?? LOOK_EVERY_MS);
          void lost.then(() => {
            clearInterval(looking);
            void client.end().catch(() => undefined);
          });
          return {
            waited,
            lost,
            async release() {
              clearInterval(looking);
              await client.end().catch(() => undefined);
              gone();
            },
          };
        }
        if (!waited) {
          waited = true;
          logger.info("another process runs the accounts at the console: this one waits for it");
        }
        await pause(options.askAgainMs ?? ASK_AGAIN_MS);
      }
      await client.end().catch(() => undefined);
    } catch (error) {
      await client.end().catch(() => undefined);
      logger.warn({ err: error }, "the lock of the runner role could not be asked for");
      await pause(away);
      away = Math.min(away * 2, NO_DATABASE_AT_MOST_MS);
    }
  }
  return undefined;
}
