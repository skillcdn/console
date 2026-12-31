import { setTimeout as sleep } from "node:timers/promises";
import type { ConsoleClient, FetchLike, HostedDriver, HostedWait } from "@skillcdn/console/api";
import { createClient, HOSTED_DRIVERS, HOSTED_MACHINE, namesPlace } from "@skillcdn/console/api";
import {
  createRunner,
  DEFAULT_RUNNER_CONFIG,
  type Driver,
  keptBySourceOf,
  type Runner,
  type RunnerModules,
  type RunnerOptions,
  runnerConfigOf,
  runnerStateOf,
  withLeftBehind,
} from "@skillcdn/console/runner";
import { hashToken, newToken, type Secrets } from "../auth/secrets.js";
import { COMMAND_SESSION_PREFIX } from "../auth/sessions.js";
import type { Database } from "../db/client.js";
import {
  beginHosted,
  endHosted,
  extendHosted,
  type HostedRow,
  leftBehind,
  saveHostedKept,
  saveHostedState,
  sayQueued,
} from "../db/queries/hosting.js";
import type { Logger } from "../logger.js";
import type { Clock } from "../ports/clock.js";
import { APP_NAME, APP_VERSION } from "../version.js";
import { consolesOf } from "./consoles.js";
import { noSooner } from "./fetch.js";
import type { Room } from "./places.js";
import { findUntil, type Products } from "./products.js";
import type { SendAccount, Sends } from "./sends.js";
import type { SignIns } from "./sign-ins.js";

// One account at the console (ADR-0380): the runner of the package, the one there is, given a
// host without a machine. Where a machine gives it a desk, a file for its state and a sign-in
// kept in a home, the console gives it rows of its database, folders that last as long as a
// call, and a session made for this run and held in this process's memory alone (ADR-0390).

/** How long the session of a run is good for, and how often its end is moved: it goes soon after a process that was cut. */
const SESSION_MS = 15 * 60_000;
const EXTEND_EVERY_MS = 5 * 60_000;

export const isHostedDriver = (name: string | undefined): name is HostedDriver =>
  (HOSTED_DRIVERS as readonly (string | undefined)[]).includes(name);

/** What every account of a process is run with. */
export interface HostedHost {
  /** The number the process gave itself: what its writes are held to. */
  readonly instance: string;
  readonly products: Products;
  readonly sends: Sends;
  /** Room for the products' commands of signing in, which every workspace shares. */
  readonly linkRoom: Room;
  readonly modules: RunnerModules;
  readonly wakes: Pick<NonNullable<RunnerOptions["wakes"]>, "fetch" | "socket">;
  /** What another console of an account's is asked with: public addresses alone. */
  readonly elsewhere: FetchLike;
  readonly clock: Clock;
  readonly random: () => number;
  /** The runner's own durations, for a test to shorten. */
  readonly timing?: RunnerOptions["timing"];
  readonly extendEveryMs?: number | undefined;
}

/** What the accounts of one workspace are run with. */
export interface HostedPlace {
  /** The workspace's name for the process: which calls share a bound. */
  readonly key: string;
  readonly database: Database;
  /** Where the console answers, as the account's agent is told of it. */
  readonly origin: string;
  /** The console's own API, in this process. */
  readonly fetch: FetchLike;
  /** The sign-ins of the workspace's accounts: opened for a call, and told what the product says of them. */
  readonly signIns: Pick<SignIns, "keeper" | "ends" | "out">;
  /** Opens what the accounts keep of their own: here, their sign-ins at other consoles. */
  readonly secrets: Secrets;
  readonly logger: Logger;
}

/**
 * The driver, with what the product says of its sign-in told to where that is kept: until when
 * it is good, and that nobody is signed in with it (ADR-0389). The account is then begun with
 * no more until one is linked, and what came for it waits.
 */
function watched(
  driver: Driver,
  account: SendAccount,
  signIns: HostedPlace["signIns"],
  logger: Logger,
): Driver {
  const kept = (work: Promise<void>): Promise<void> =>
    work.catch((error: unknown) => {
      logger.error(
        { err: error, account: account.personId },
        "what a product says of a sign-in could not be written",
      );
    });
  const { signIn } = driver;
  const ends = signIn?.ends?.bind(signIn);
  return {
    ...driver,
    ...(ends === undefined
      ? {}
      : {
          signIn: {
            ...signIn,
            async ends(env, letGo) {
              const said = await ends(env, letGo);
              const at =
                said === undefined || said === "unasked" ? Number.NaN : Date.parse(said.endsAt);
              if (Number.isFinite(at)) {
                await kept(signIns.ends(account, new Date(at)));
              }
              return said;
            },
          },
        }),
    start(options) {
      const session = driver.start(options);
      return {
        ...session,
        events: (async function* () {
          for await (const event of session.events) {
            if (event.type === "cannot_go_on" && event.reason === "sign_in") {
              await kept(signIns.out(account));
            }
            yield event;
          }
        })(),
      };
    },
  };
}

/** How a run of an account ended: it was stopped, or it cannot go on as it is, and why. */
export type HostedEnd = { readonly stopped: true } | { readonly waits: HostedWait };

export interface HostedRun {
  /** Resolves once the run ended and nothing of it is left, whichever way; never rejects. */
  readonly over: Promise<HostedEnd>;
  /** Asks the run to end. `rests` says that nothing waits for the account, and why it is let go. */
  stop(rests: boolean): void;
}

/** Begins an account's runner, and begins it again whenever its settings change, until it is stopped. */
export function runHosted(account: HostedRow, place: HostedPlace, host: HostedHost): HostedRun {
  const { database, logger } = place;
  const { person } = account;
  const personId = person.id;
  const { instance, clock } = host;
  let stopping = false;
  let resting = false;
  let running: Runner | undefined;
  const ending = new AbortController();
  const stop = (): void => {
    stopping = true;
    ending.abort();
    running?.stop();
  };
  /** The account is another process's by now: this one writes nothing of it any more. */
  const lost = (): never => {
    stop();
    throw new Error("the account is another process's by now");
  };

  const work = async (): Promise<HostedEnd> => {
    // Looked for before anything is begun: an account whose product cannot be started goes on
    // waiting for what it waits for, with no session made for it each time it is tried again.
    // Asked to end while its command is fetched, the run ends there and writes nothing.
    if (isHostedDriver(account.driver)) {
      const product = await findUntil(host.products, account.driver, ending.signal);
      if (product === undefined) {
        return { stopped: true };
      }
      if (!product.ok) {
        return { waits: product.why };
      }
    }
    const secret = newToken(COMMAND_SESSION_PREFIX);
    const now = clock.now();
    const begun = await beginHosted(database, {
      personId,
      instance,
      tokenHash: hashToken(secret),
      expiresAt: new Date(now.getTime() + SESSION_MS),
      now,
    });
    if (begun === undefined) {
      return { stopped: true };
    }
    const { sessionId } = begun;
    const extending = setInterval(() => {
      const at = clock.now();
      extendHosted(database, {
        personId,
        instance,
        sessionId,
        now: at,
        expiresAt: new Date(at.getTime() + SESSION_MS),
      }).then(
        (held) => {
          if (!held) {
            logger.warn({ account: personId }, "an account at the console is another process's");
            stop();
          }
        },
        (error: unknown) => {
          logger.warn({ err: error, account: personId }, "a run's session could not be extended");
        },
      );
    }, host.extendEveryMs ?? EXTEND_EVERY_MS);
    try {
      if (stopping) {
        return { stopped: true };
      }
      const asking = noSooner(place.fetch, {
        now: () => clock.now().getTime(),
        // Let go of as the run is asked to end: nothing holds back the last it has to say.
        sleep: (ms) =>
          sleep(ms, undefined, { signal: ending.signal }).then(
            () => undefined,
            () => undefined,
          ),
      });
      const client = createClient({
        baseUrl: place.origin,
        token: secret,
        fetch: asking.fetch,
        // Not as the command: that is held to the versions a console takes (ADR-0025), and this is
        // the console itself.
        userAgent: `${APP_NAME}-runner/${APP_VERSION}`,
      });
      const askAgainAt = () => asking.named(place.origin);
      return await keep(client, askAgainAt, begun.state, begun.kept);
    } finally {
      clearInterval(extending);
      await endHosted(database, {
        personId,
        instance,
        sessionId,
        rests: resting,
        now: clock.now(),
      }).catch((error: unknown) => {
        logger.warn({ err: error, account: personId }, "the end of a run could not be written");
      });
    }
  };

  const keep = async (
    client: ConsoleClient,
    askAgainAt: () => number | undefined,
    stateFirst: Record<string, unknown> | undefined,
    keptFirst: Readonly<Record<string, readonly (readonly [string, string])[]>>,
  ): Promise<HostedEnd> => {
    const me = await client.me();
    const zone = me.workspace.timeZone ?? undefined;
    let state = stateFirst;
    const kept: Record<string, readonly (readonly [string, string])[]> = { ...keptFirst };
    let saying: Promise<void> = Promise.resolve();
    const consoles = consolesOf({
      database,
      secrets: place.secrets,
      accountId: personId,
      fetch: host.elsewhere,
    });
    while (!stopping) {
      const read = await client.agentSettings("me");
      if (stopping) {
        break;
      }
      const { driver } = read.settings;
      if (read.settings.runs !== "hosted") {
        return { stopped: true };
      }
      const make = isHostedDriver(driver) ? host.modules.drivers.get(driver) : undefined;
      if (!isHostedDriver(driver) || make === undefined) {
        return { waits: "driver" };
      }
      if (!namesPlace(driver, read.settings.cloud)) {
        return { waits: "place" };
      }
      const product = await findUntil(host.products, driver, ending.signal);
      if (product === undefined) {
        break;
      }
      if (!product.ok) {
        return { waits: product.why };
      }
      // What a machine's runner had put by that was away as this one began, and that is back
      // since (ADR-0392): written with what stands before it is let go of.
      const behind = await leftBehind(database, personId);
      if (behind !== undefined) {
        const whole = withLeftBehind(
          runnerStateOf(state === undefined ? undefined : JSON.stringify(state)),
          behind.left,
          behind.after,
        );
        const written = JSON.parse(JSON.stringify(whole)) as Record<string, unknown>;
        if (
          !(await saveHostedState(database, {
            personId,
            instance,
            state: written,
            took: true,
            now: clock.now(),
          }))
        ) {
          lost();
        }
        state = written;
      }
      // Asked to end since the last look: a runner begun from here on would never hear of it.
      if (stopping) {
        break;
      }
      const config = runnerConfigOf(DEFAULT_RUNNER_CONFIG, read.settings);
      const of: SendAccount = { personId, workspace: place.key, driver };
      const line = (text: string): void => logger.info({ account: personId }, text);
      let again = false;
      /** Before every call: a command taken off the volume or changed there is run no more, and the run begins anew by finding it. */
      const ready = async (): Promise<void> => {
        if (!(await host.products.still(driver))) {
          again = true;
          runner.stop();
          throw new Error("the product's command is not there as it was found");
        }
      };
      /** Says on the account's page that a message of it waits for its turn, and that it does no more: one after the other. */
      const turn = (since: Date | undefined): void => {
        saying = saying
          .then(() => sayQueued(database, { personId, instance, since, now: clock.now() }))
          .catch((error: unknown) => {
            logger.warn({ err: error, account: personId }, "a call's wait could not be written");
          });
      };
      const runner = createRunner({
        client,
        driver: watched(
          make({
            spawn: host.sends.spawnFor(of, place.signIns.keeper, { ready, turn }),
            // No call works in a folder but its own, which the calls themselves see to.
            cwd: "/",
            command: product.command,
            version: APP_VERSION,
            platform: "linux",
            scratch: () => host.sends.scratch(),
            cloud: config.cloud,
          }),
          of,
          place.signIns,
          logger,
        ),
        config,
        askAgainAt,
        cwd: "/",
        account: personId,
        machine: HOSTED_MACHINE,
        version: APP_VERSION,
        now: () => clock.now().getTime(),
        random: host.random,
        time: (iso) =>
          clockWords(zone, { hour: "2-digit", minute: "2-digit" }).format(new Date(iso)),
        moment: (iso) => momentWords(zone, iso),
        language: me.workspace.language ?? undefined,
        files: {
          // An agent whose product works elsewhere has no desk: nothing is written for it here.
          write: () => Promise.reject(new Error("an account at the console has no desk")),
          remove: () => Promise.resolve(),
        },
        state: {
          load: async () => runnerStateOf(state === undefined ? undefined : JSON.stringify(state)),
          save: async (next) => {
            const written = JSON.parse(JSON.stringify(next)) as Record<string, unknown>;
            if (
              !(await saveHostedState(database, {
                personId,
                instance,
                state: written,
                now: clock.now(),
              }))
            ) {
              lost();
            }
            state = written;
          },
        },
        reconfigured: async ({ settings }) => {
          if (settings !== undefined && settings !== read.revision) {
            return "settings";
          }
          return (await leftBehind(database, personId)) === undefined ? "same" : "left";
        },
        wakes: {
          ...host.wakes,
          consoles,
          sources: config.wake.flatMap((name) => {
            const source = host.modules.wakeSources.get(name);
            return source?.run === undefined ? [] : [source];
          }),
          kept: {
            load: async (source) => keptBySourceOf(JSON.stringify(kept[source] ?? [])),
            save: async (source, next) => {
              if (
                !(await saveHostedKept(database, {
                  personId,
                  instance,
                  source,
                  kept: next,
                  now: clock.now(),
                }))
              ) {
                lost();
              }
              kept[source] = next;
            },
          },
        },
        log: line,
        ...(host.timing === undefined ? {} : { timing: host.timing }),
      });
      running = runner;
      const how = await runner.run();
      running = undefined;
      if (how === "stopped" && !again) {
        break;
      }
    }
    return { stopped: true };
  };

  return {
    over: work().catch((error: unknown): HostedEnd => {
      if (stopping) {
        return { stopped: true };
      }
      logger.error({ err: error, account: personId }, "an account at the console could not be run");
      return { waits: "start" };
    }),
    stop(rests) {
      resting = rests;
      stop();
    },
  };
}

function clockWords(
  zone: string | undefined,
  parts: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat {
  const options = { ...parts, hourCycle: "h23" } as const;
  try {
    return new Intl.DateTimeFormat("en-GB", { ...options, timeZone: zone ?? "UTC" });
  } catch {
    return new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" });
  }
}

/** A moment with its day, in the workspace's zone, as `2026-10-18 15:04`. */
function momentWords(zone: string | undefined, iso: string): string {
  const said = new Map(
    clockWords(zone, {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })
      .formatToParts(new Date(iso))
      .map((part) => [part.type, part.value]),
  );
  return `${said.get("year")}-${said.get("month")}-${said.get("day")} ${said.get("hour")}:${said.get("minute")}`;
}
