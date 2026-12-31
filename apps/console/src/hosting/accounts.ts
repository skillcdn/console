import type { HostedWait } from "@skillcdn/console/api";
import { HOSTED_MACHINE, namesPlace } from "@skillcdn/console/api";
import {
  forgetUnhosted,
  type HostedRow,
  hostedAccounts,
  movedAway,
  sayHosted,
} from "../db/queries/hosting.js";
import {
  type HostedHost,
  type HostedPlace,
  type HostedRun,
  isHostedDriver,
  runHosted,
} from "./account.js";

// The accounts of one workspace that run at the console (ADR-0380), looked at together every
// few seconds: whoever is to run runs, whoever is not to any more is let go of, and whoever
// cannot is said why, on their page and in no log's place of it.

/** How long after it was last heard from a runner on a machine is taken to be there still. */
const HEARD_FOR_MS = 90_000;
/** How long an account whose run failed is left before it is begun again. */
const AGAIN_AFTER_MS = 60_000;

/** Whether an account has to be there for what no signal says. */
const listens = (row: Pick<HostedRow, "wake" | "elsewhere">): boolean =>
  row.wake.length > 0 || row.elsewhere;

/** What a look found, for whoever decides whether the workspace is looked after at all. */
export interface HostedLook {
  /** How many accounts are to run at the console. */
  readonly accounts: number;
  /** Whether one of them has to be there for what no signal says: it listens at a messenger, or is a member of another console. */
  readonly listens: boolean;
}

export interface HostedAccounts {
  /**
   * Looks once at who is to run. `all` says whether an account is run with nothing waiting for
   * it, as every one is while its workspace is in use; else only one something waits for, or
   * that listens at a messenger or at another console, or that is in the middle of something.
   * Without `room` none is begun: the process looks after as many workspaces as it does.
   */
  look(how: { readonly all: boolean; readonly room: boolean }): Promise<HostedLook>;
  /** How many runners there are. */
  running(): number;
  /** Lets every runner go, each its session ended and its state written; resolves once none is left. */
  close(rests: boolean): Promise<void>;
}

export interface HostedAccountsOptions {
  readonly place: HostedPlace;
  readonly host: HostedHost;
  /** Whether an account's sign-in is there to be opened: asked at every look, and never the sign-in. */
  readonly signedIn: (accounts: readonly HostedRow[]) => Promise<ReadonlySet<string>>;
  readonly heardForMs?: number | undefined;
  readonly againAfterMs?: number | undefined;
}

export function createHostedAccounts(options: HostedAccountsOptions): HostedAccounts {
  const { place, host } = options;
  const { database, logger } = place;
  const { clock, instance } = host;
  const runs = new Map<string, HostedRun>();
  /** Why an account's last run ended by itself, and when. */
  const ended = new Map<string, { readonly waits: HostedWait; readonly at: number }>();
  let looking: Promise<HostedLook> | undefined;
  let closed = false;

  const begin = (row: HostedRow): void => {
    const { id } = row.person;
    const run = runHosted(row, place, host);
    logger.info({ account: id }, "an account runs at the console");
    // The account is under way until its page says how the run ended, so that no look says
    // anything of it between.
    const over = run.over.then(async (how) => {
      if ("waits" in how) {
        ended.set(id, { waits: how.waits, at: clock.now().getTime() });
        await sayHosted(database, {
          personId: id,
          instance,
          waits: how.waits,
          rests: false,
          now: clock.now(),
        }).catch((error: unknown) => {
          logger.warn({ err: error, account: id }, "why an account waits could not be written");
        });
      }
      runs.delete(id);
      return how;
    });
    runs.set(id, { over, stop: (rests) => run.stop(rests) });
  };

  /** Why an account does not run now, where something stands in its way. */
  const inTheWay = (row: HostedRow, signedIn: ReadonlySet<string>): HostedWait | undefined => {
    if (!isHostedDriver(row.driver)) {
      return "driver";
    }
    // One runner for an account: the one on a machine is let end first, wherever it is, and
    // says itself that it did (ADR-0392).
    if (
      row.heard !== undefined &&
      row.heard.os !== HOSTED_MACHINE.os &&
      (row.leftAt === undefined || row.leftAt.getTime() < row.heard.at.getTime()) &&
      clock.now().getTime() - row.heard.at.getTime() < (options.heardForMs ?? HEARD_FOR_MS)
    ) {
      return "machine";
    }
    if (!signedIn.has(row.person.id)) {
      return "sign_in";
    }
    // A conversation begun where the product chose by itself stays there: none is begun before
    // somebody named the place (ADR-0392).
    if (!namesPlace(row.driver, row.cloud)) {
      return "place";
    }
    const last = ended.get(row.person.id);
    if (last !== undefined) {
      if (clock.now().getTime() - last.at < (options.againAfterMs ?? AGAIN_AFTER_MS)) {
        return last.waits;
      }
    }
    return undefined;
  };

  const lookOnce = async ({
    all,
    room,
  }: Parameters<HostedAccounts["look"]>[0]): Promise<HostedLook> => {
    const rows = await hostedAccounts(database);
    const signedIn = rows.length === 0 ? new Set<string>() : await options.signedIn(rows);
    // Closed while it read: what a look writes is no more to be written.
    if (closed) {
      return { accounts: rows.length, listens: false };
    }
    const here = new Set(rows.map((row) => row.person.id));
    const gone = [...runs.keys()].filter((id) => !here.has(id));
    // One whose settings say a machine by now ends by itself, once no turn is under way: cut
    // here, a turn the agent is at would be told to it as work that was cut.
    const moving = await movedAway(database, gone);
    for (const id of gone) {
      if (!moving.has(id)) {
        runs.get(id)?.stop(false);
      }
    }
    for (const id of ended.keys()) {
      if (!here.has(id)) {
        ended.delete(id);
      }
    }
    await forgetUnhosted(database, [...here, ...runs.keys()]);
    for (const row of rows) {
      const { id } = row.person;
      if (closed) {
        break;
      }
      const run = runs.get(id);
      const why = inTheWay(row, signedIn);
      const wanted =
        all ||
        row.waiting ||
        row.unfinished ||
        listens(row) ||
        host.sends.busy({ workspace: place.key, personId: id });
      if (run !== undefined) {
        if (why !== undefined || !wanted) {
          logger.info({ account: id, why }, "an account at the console is let go of");
          run.stop(why === undefined);
        }
        continue;
      }
      if (why === undefined && wanted && room) {
        begin(row);
        continue;
      }
      await sayHosted(database, {
        personId: id,
        instance,
        waits: why ?? (wanted ? "room" : undefined),
        rests: why === undefined && !wanted,
        now: clock.now(),
      });
    }
    return { accounts: rows.length, listens: rows.some(listens) };
  };

  return {
    look(how) {
      looking = (looking ?? Promise.resolve(undefined))
        .catch(() => undefined)
        .then(() => (closed ? { accounts: 0, listens: false } : lookOnce(how)));
      return looking;
    },
    running: () => runs.size,
    async close(rests) {
      closed = true;
      await looking?.catch(() => undefined);
      const under = [...runs.values()];
      for (const run of under) {
        run.stop(rests);
      }
      await Promise.all(under.map((run) => run.over));
    },
  };
}
