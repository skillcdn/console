import { setTimeout as sleep } from "node:timers/promises";
import { sql } from "drizzle-orm";
import { type DatabaseOptions, openClient } from "../client.js";
import { lockHolder } from "../migrate.js";
import { type ControlDatabase, controlDrizzleOf } from "./client.js";

// One making or taking away of a workspace at a time in a deployment (ADR-0364, ADR-0370): every
// step of either brings a thing to what it must be, whoever ran it last, but two runs at once
// would each take for its own what the other is in the middle of, and one would say a workspace
// half made that the other is about to say made. The lock is a session's at the control database,
// on a connection of its own: a run that ends, however it ends, gives it up with its connection.

/** Arbitrary constant, the control database's own beside its migrations' lock (`migrate.ts`). */
const MAKING_LOCK_KEY = 5_434_004;
/** The locks that say, beside the making's, which workspace a run is at: this, and the workspace's half of it. */
const RUN_AT_KEY = 5_434_005;
/** A workspace's id in such a lock: its last four bytes, which were drawn at random. */
const halfOf = (workspaceId: string): Buffer => Buffer.from(workspaceId.slice(-8), "hex");
/** How long a run waits for another's end, unless said: a making runs every migration of the board. */
export const MAKING_LOCK_WAIT_MS = 120_000;
/** How often a run that waits asks again. */
const ASK_AGAIN_MS = 250;
/** What it asks is answered from memory, or not at all. */
const STATEMENT_MS = 10_000;
/**
 * How soon the server gives up a session whose machine is gone, a laptop that sleeps or a
 * network that was left: it asks after thirty seconds of silence, and three times more, ten
 * seconds apart. By its own defaults, two hours and more, in which no workspace could be made.
 */
const KEEPALIVES: Readonly<Record<string, string>> = {
  tcp_keepalives_idle: "30",
  tcp_keepalives_interval: "10",
  tcp_keepalives_count: "3",
};

/** The making's lock, held. */
export interface MakingLock {
  /** Whether it is held still: a session the server gave up has lost it, to whoever waited. */
  held(): Promise<boolean>;
  /** Says which workspace it is held for from here on: whoever reads how another one stands is told that nothing is done to that. */
  isAt(workspaceId: string): Promise<void>;
  release(): Promise<void>;
}

/** The making's lock, held by another run for as long as this one waited. */
export interface MakingLockTaken {
  /** Who holds it, as `lockHolder` says; nothing where it was given up just now. */
  readonly holder: string | undefined;
}

/** How a run comes by the making's lock, waiting `waitMs` at most. */
export type TakeMakingLock = (waitMs: number) => Promise<MakingLock | MakingLockTaken>;

/**
 * The making's lock for the runs of one process, which are as many as somebody cares to ask for:
 * one of them asks the server, on the one connection that takes, and the others wait for it here,
 * each no longer than it said.
 */
export function oneAtATime(take: TakeMakingLock): TakeMakingLock {
  let last: Promise<void> = Promise.resolve();
  return async (waitMs) => {
    const since = Date.now();
    const before = last;
    const turn = Promise.withResolvers<void>();
    last = before.then(() => turn.promise);
    const patience = new AbortController();
    const came = await Promise.race([
      before.then(() => true),
      sleep(waitMs, false, { signal: patience.signal }).catch(() => false),
    ]);
    patience.abort();
    if (!came) {
      turn.resolve();
      return { holder: "this process, for another that was asked for here" };
    }
    try {
      const lock = await take(Math.max(0, waitMs - (Date.now() - since)));
      if ("holder" in lock) {
        turn.resolve();
        return lock;
      }
      return {
        ...lock,
        release: async () => {
          try {
            await lock.release();
          } finally {
            turn.resolve();
          }
        },
      };
    } catch (error) {
      turn.resolve();
      throw error;
    }
  };
}

/** What is said to a run that waited `waitMs` for the lock and did not get it. */
export const lockedOut = ({ holder }: MakingLockTaken, waitMs: number): string =>
  `another workspace is being made or taken away at this deployment, and was for longer than ${waitMs / 1000} s: ${
    holder === undefined
      ? "it ended just now, so run the same words again"
      : `${holder}; run the same words again once it has ended`
  }`;

/**
 * Takes the making's lock, asking again while another run holds it, for `waitMs` at most.
 * Answers the lock, or who held it for all that time.
 */
export async function holdMakingLock(
  connectionString: string,
  options: { readonly ca?: string | undefined; readonly waitMs: number } & Pick<
    DatabaseOptions,
    "over"
  >,
): Promise<MakingLock | MakingLockTaken> {
  const client = await openClient({
    connectionString,
    ca: options.ca,
    applicationName: "console-admin",
    statementMs: STATEMENT_MS,
    over: options.over,
  });
  try {
    for (const [setting, value] of Object.entries(KEEPALIVES)) {
      await client.query("select set_config($1, $2, false)", [setting, value]);
    }
    for (const since = Date.now(); ; ) {
      const { rows } = await client.query<{ locked: boolean }>(
        "select pg_try_advisory_lock($1) as locked",
        [MAKING_LOCK_KEY],
      );
      if (rows[0]?.locked === true) {
        return {
          held: () =>
            client.query("select 1").then(
              () => true,
              () => false,
            ),
          isAt: async (workspaceId) => {
            // Never waited for: the making's own lock is what keeps another run away.
            await client.query("select pg_try_advisory_lock($1, $2)", [
              RUN_AT_KEY,
              halfOf(workspaceId).readInt32BE(0),
            ]);
          },
          release: () => client.end(),
        };
      }
      if (Date.now() - since >= options.waitMs) {
        const holder = await lockHolder(client, MAKING_LOCK_KEY);
        await client.end();
        return { holder };
      }
      await sleep(ASK_AGAIN_MS);
    }
  } catch (error) {
    await client.end().catch(() => {});
    throw error;
  }
}

/**
 * Which workspace a run is making or taking away anywhere in the deployment now: the one its
 * lock is held for. Another that is `making` or `deleting` meanwhile was left so by a run that
 * ended, however it ended, and is finished by asking again. Any of them may be the one for the
 * moment before a run has said which, and for as long as a run of a version before this one
 * holds the lock, which says none.
 */
export async function readUnderWay(
  control: ControlDatabase,
): Promise<(workspaceId: string) => boolean> {
  // A lock by one number is kept as its two halves, the higher first, and `objsubid` 1; one by
  // two numbers as the two, and `objsubid` 2.
  const { rows } = await controlDrizzleOf(control).execute<{ at: string | null }>(sql`
    select case when objsubid = 2 then objid::bigint::text end as at
    from pg_locks
    where locktype = 'advisory' and granted
      and database = (select oid from pg_database where datname = current_database())
      and ((classid = 0 and objid = ${MAKING_LOCK_KEY}::oid and objsubid = 1)
        or (classid = ${RUN_AT_KEY}::oid and objsubid = 2))
  `);
  const said = rows.flatMap(({ at }) => (at === null ? [] : [Number(at)]));
  return (workspaceId) =>
    said.length === 0 ? rows.length > 0 : said.includes(halfOf(workspaceId).readUInt32BE(0));
}
