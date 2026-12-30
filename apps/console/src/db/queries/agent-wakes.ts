import { everyWords, type RestRhythm } from "@skillcdn/console/api";
import { and, asc, eq, isNotNull, lte, ne, or, sql } from "drizzle-orm";
import { nextTime, timesCome } from "../../comes-again.js";
import { DomainError } from "../../errors.js";
import { type Database, drizzleOf, type Transaction } from "../client.js";
import { agentRunners, agentSignals, agentWakes, people } from "../schema.js";
import { calledInWords, lockedRunner, type SignalInput, writeSignal } from "./agent-runners.js";
import { supervisor } from "./agent-secret-offers.js";
import { tellAgent } from "./changes.js";
import { type PersonRecord, personColumns, stillIn, toPerson } from "./people.js";

// The wakes an agent account keeps for itself for later (ADR-0145): kept by its own command,
// one under a name at a time, and raised by the worker as a signal of the account's record when
// their moment has come. A wake kept is no signal yet: it is on no record until it is raised.
// One that comes again (ADR-0397) stays kept, and the transaction that raises it moves it to its
// next time, so that nothing its agent does or forgets ends it.

/** A wake kept for later, as its row says. */
export interface OwnWakeRecord {
  readonly key: string;
  /** When it is raised, the next time where it comes again. */
  readonly at: Date;
  readonly text: string;
  /** The agent it was kept through: the name of the account's command. */
  readonly agent: string | undefined;
  readonly createdAt: Date;
  /** How often it comes again (ADR-0397), and the zone its next time was counted in. */
  readonly every: RestRhythm | undefined;
  readonly zone: string | undefined;
  /** The last time it was raised: as which signal, when, and where that was handed to the agent. */
  readonly raised:
    | {
        readonly signal: number;
        readonly at: Date;
        readonly taken: { readonly session: string; readonly n: number } | undefined;
      }
    | undefined;
  /** How many times came since it was raised and were no wake of their own, and the first of them. */
  readonly passed: { readonly times: number; readonly since: Date } | undefined;
}

/**
 * What an account may not keep: one more than it may, under a name of its own; one that is
 * raised once under the name of one that comes again, which it would end; and one that comes
 * again with no words, where none is kept under the name whose words would stay.
 */
export class OwnWakeError extends DomainError {
  /** The wake that comes again under the name. */
  readonly stands: OwnWakeRecord | undefined;

  constructor(
    code: "wake.too_many" | "wake.comes_again" | "wake.not_found",
    stands?: OwnWakeRecord | undefined,
  ) {
    super(code, "the account may not keep that wake for later");
    this.stands = stands;
  }
}

type WakeRow = typeof agentWakes.$inferSelect;

const toWake = (row: WakeRow): OwnWakeRecord => ({
  key: row.key,
  at: row.at,
  text: row.text,
  agent: row.agent ?? undefined,
  createdAt: row.createdAt,
  every: row.every ?? undefined,
  zone: row.zone ?? undefined,
  raised:
    row.raised === null || row.raisedAt === null
      ? undefined
      : {
          signal: row.raised,
          at: row.raisedAt,
          taken:
            row.takenSession === null || row.takenN === null
              ? undefined
              : { session: row.takenSession, n: row.takenN },
        },
  passed:
    row.passed < 1 || row.passedSince === null
      ? undefined
      : { times: row.passed, since: row.passedSince },
});

/** One account's wakes are changed one at a time, so that two kept at once are counted in turn. */
const inTurn = (tx: Transaction, personId: string) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`agent_wakes:${personId}`}))`);

/**
 * Keeps a wake for later: under its name, where a second takes the first one's place, which is
 * answered. An account keeps `most` of them at a time, one that comes again among them however
 * often it comes; one more under a name it does not keep is refused. Where the last raising of
 * one that comes again still waits for the agent, it gets the new words, and its signal's number
 * is answered: a runner that had it already hands it over with those it had.
 */
export async function keepOwnWake(
  database: Database,
  input: {
    readonly account: PersonRecord;
    readonly key: string;
    readonly at: Date;
    /** Its words: nothing where one that comes again keeps those it has. */
    readonly text: string | undefined;
    readonly agent: string | undefined;
    /** How often it comes again, and the zone `at` is counted in; nothing for one raised once. */
    readonly comes?: { readonly every: RestRhythm; readonly zone: string } | undefined;
    readonly most: number;
    readonly now: Date;
  },
): Promise<
  WakeTaken & { readonly kept: OwnWakeRecord; readonly replaced: OwnWakeRecord | undefined }
> {
  const { account, key, comes, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    await stillIn(tx, account.id);
    await inTurn(tx, account.id);
    const [others] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(agentWakes)
      .where(and(eq(agentWakes.personId, account.id), ne(agentWakes.key, key)));
    if ((others?.count ?? 0) >= input.most) {
      throw new OwnWakeError("wake.too_many");
    }
    const [before] = await tx
      .select()
      .from(agentWakes)
      .where(and(eq(agentWakes.personId, account.id), eq(agentWakes.key, key)))
      .for("update");
    const replaced = before === undefined ? undefined : toWake(before);
    if (comes === undefined && replaced?.every !== undefined) {
      throw new OwnWakeError("wake.comes_again", replaced);
    }
    const text = input.text ?? (replaced?.every === undefined ? undefined : replaced.text);
    if (text === undefined && comes !== undefined) {
      throw new OwnWakeError("wake.not_found");
    }
    const said = {
      at: input.at,
      text: text ?? "",
      agent: input.agent ?? null,
      createdAt: now,
      every: comes?.every ?? null,
      zone: comes?.zone ?? null,
    };
    // What is known of the last time stays with one that comes again and is moved or said anew.
    const [row] = await tx
      .insert(agentWakes)
      .values({ personId: account.id, key, ...said })
      .onConflictDoUpdate({ target: [agentWakes.personId, agentWakes.key], set: said })
      .returning();
    if (row === undefined) {
      throw new Error("the wake kept was not found");
    }
    const waiting = replaced === undefined ? undefined : await waitingOf(tx, account.id, replaced);
    if (waiting !== undefined && replaced !== undefined) {
      const { number, text: words } = waiting;
      // Its own words are the first of it, and the console's lines stand behind them.
      if (words.startsWith(replaced.text)) {
        await tx
          .update(agentSignals)
          .set({ text: `${row.text}${words.slice(replaced.text.length)}` })
          .where(and(eq(agentSignals.personId, account.id), eq(agentSignals.number, number)));
      }
    }
    await tellAgent(tx, account.id);
    return { kept: toWake(row), replaced, waiting: waiting?.number };
  });
}

/** The last raising of a wake that comes again, where it still waits for its agent: its signal's number. */
const lastWaiting = (wake: OwnWakeRecord, delivered: number): number | undefined =>
  wake.raised !== undefined && wake.raised.taken === undefined && wake.raised.signal > delivered
    ? wake.raised.signal
    : undefined;

/** The signal of the last raising of a wake that comes again, where that still waits for its agent. */
async function waitingOf(
  tx: Transaction,
  personId: string,
  wake: OwnWakeRecord,
): Promise<{ readonly number: number; readonly text: string } | undefined> {
  if (wake.raised === undefined) {
    return undefined;
  }
  const [last] = await tx
    .select({
      number: agentSignals.number,
      text: agentSignals.text,
      delivered: agentRunners.delivered,
    })
    .from(agentSignals)
    .leftJoin(agentRunners, eq(agentRunners.personId, agentSignals.personId))
    .where(and(eq(agentSignals.personId, personId), eq(agentSignals.number, wake.raised.signal)));
  return last !== undefined && lastWaiting(wake, last.delivered ?? 0) !== undefined
    ? last
    : undefined;
}

/**
 * Says in the words of the last raising of a wake that is taken away that it is not to be done,
 * where it still waits for its agent: it is on the record, and is handed over all the same. Its
 * signal's number, which whoever took the wake away is told.
 */
async function callOff(
  tx: Transaction,
  personId: string,
  wake: OwnWakeRecord,
  who: "You" | "A supervisor of yours",
): Promise<number | undefined> {
  const waiting = await waitingOf(tx, personId, wake);
  if (waiting !== undefined) {
    await tx
      .update(agentSignals)
      .set({ text: `${waiting.text}\n(${who} took this away since: it is not to be done.)` })
      .where(and(eq(agentSignals.personId, personId), eq(agentSignals.number, waiting.number)));
  }
  return waiting?.number;
}

/** How much of a wake's own words is said back to the account that kept it. */
const WORDS_SAID = 200;

/**
 * What an account is told of a wake of its own that a supervisor took away (ADR-0397): who, which
 * one, whether the last one it raised still waits, and the beginning of its words, which are the
 * account's. It begins no turn.
 */
export function wakeTakenAway(
  account: PersonRecord,
  wake: OwnWakeRecord,
  waiting: number | undefined,
  by: PersonRecord,
  now: Date,
): SignalInput {
  const words = wake.text.replaceAll(/\s+/g, " ").trim();
  const came = wake.every === undefined ? "" : `, which came again ${everyWords(wake.every)}`;
  const last =
    waiting === undefined
      ? ""
      : ` The last one it raised, #${waiting}, still waits for you: it is not to be done either.`;
  const said =
    words.length === 0
      ? ""
      : ` Its words: ${words.length > WORDS_SAID ? `${words.slice(0, WORDS_SAID).toWellFormed()}…` : words}`;
  return {
    account,
    kind: "wake",
    by: undefined,
    source: "console",
    key: `wake:${wake.key}`,
    text: `${supervisor(by)} took away your wake ${wake.key}${came}. It is raised no more: do not keep it again by yourself.${last}${said}`,
    names: [calledInWords(by)],
    set: undefined,
    waits: true,
    now,
  };
}

/** The wakes an account keeps for later, the soonest first. */
export async function listOwnWakes(database: Database, personId: string): Promise<OwnWakeRecord[]> {
  const rows = await drizzleOf(database)
    .select()
    .from(agentWakes)
    .where(eq(agentWakes.personId, personId))
    .orderBy(asc(agentWakes.at), asc(agentWakes.key));
  return rows.map(toWake);
}

/** What still waits of a wake that was taken away or changed: the signal it was raised as last, where its agent has yet to take that. */
export interface WakeTaken {
  readonly waiting: number | undefined;
}

/** Takes a wake kept for later away, by its name, as its account does; nothing where there was none. */
export async function cancelOwnWake(
  database: Database,
  personId: string,
  key: string,
): Promise<WakeTaken | undefined> {
  return drizzleOf(database).transaction(async (tx) => {
    const [row] = await tx
      .delete(agentWakes)
      .where(and(eq(agentWakes.personId, personId), eq(agentWakes.key, key)))
      .returning();
    if (row === undefined) {
      return undefined;
    }
    const waiting = await callOff(tx, personId, toWake(row), "You");
    await tellAgent(tx, personId);
    return { waiting };
  });
}

/**
 * Takes one away as a supervisor does, with the signal the account is told by, in one
 * transaction; nothing where there was none. The account's runner is held before the wake, as a raising
 * holds them, so that neither waits for the other: one that was raised or kept anew meanwhile is
 * read once more, and the one that stands is taken.
 */
export async function takeWakeAway(
  database: Database,
  personId: string,
  key: string,
  tells: (wake: OwnWakeRecord, waiting: number | undefined) => SignalInput,
): Promise<WakeTaken | undefined> {
  const db = drizzleOf(database);
  const [row] = await db
    .select({ wake: agentWakes, delivered: agentRunners.delivered })
    .from(agentWakes)
    .leftJoin(agentRunners, eq(agentRunners.personId, agentWakes.personId))
    .where(and(eq(agentWakes.personId, personId), eq(agentWakes.key, key)));
  if (row === undefined) {
    return undefined;
  }
  const wake = toWake(row.wake);
  const waiting = lastWaiting(wake, row.delivered ?? 0);
  try {
    await db.transaction((tx) =>
      writeSignal(tx, {
        ...tells(wake, waiting),
        within: async (held) => {
          await takeOwnWake(held, personId, wake);
          await callOff(held, personId, wake, "A supervisor of yours");
        },
      }),
    );
    return { waiting };
  } catch (error) {
    if (error instanceof OwnWakeGone) {
      return takeWakeAway(database, personId, key, tells);
    }
    throw error;
  }
}

/**
 * The wakes of a workspace's active agent accounts whose moment has come, the earliest first.
 * Read, and not taken: each is taken in the transaction that raises it (`takeOwnWake`,
 * `raiseAgain`). One of an account that is out stays until the account is back in, or goes
 * with it.
 */
export async function dueOwnWakes(
  database: Database,
  workspaceId: string,
  now: Date,
): Promise<{ readonly account: PersonRecord; readonly wake: OwnWakeRecord }[]> {
  const due = await drizzleOf(database)
    .select({ wake: agentWakes, account: personColumns(people) })
    .from(agentWakes)
    .innerJoin(people, eq(people.id, agentWakes.personId))
    .where(
      and(
        eq(people.workspaceId, workspaceId),
        eq(people.kind, "agent"),
        eq(people.status, "active"),
        lte(agentWakes.at, now),
      ),
    )
    .orderBy(asc(agentWakes.at), asc(agentWakes.key));
  return due.map((one) => ({ account: toPerson(one.account), wake: toWake(one.wake) }));
}

/**
 * Whether a wake that comes again is further off than its rhythm can put it, as after a pass whose
 * clock ran ahead: more than a month and a day for one by the clock, more than its hours and a
 * day for one that comes every so many, whose first time alone is a moment its account said.
 */
const tooFarOff = (now: Date) => sql<boolean>`coalesce(
  ${agentWakes.at} - ${now}::timestamptz > case
    when ${agentWakes.every}->>'hours' is null then interval '32 days'
    when ${agentWakes.raisedAt} >= ${agentWakes.createdAt}
      then make_interval(hours => (${agentWakes.every}->>'hours')::int + 24)
  end, false)`;

/**
 * Counts the next times anew of the wakes that come again and were counted in another zone than
 * the workspace's is now (ADR-0397), or that stand too far off. One whose moment has come is
 * raised first, and counted on from there in the zone that is.
 */
export async function recountOwnWakes(
  database: Database,
  workspaceId: string,
  zone: string,
  now: Date,
): Promise<void> {
  const db = drizzleOf(database);
  const others = await db
    .select({ wake: agentWakes, far: tooFarOff(now) })
    .from(agentWakes)
    .innerJoin(people, eq(people.id, agentWakes.personId))
    .where(
      and(
        eq(people.workspaceId, workspaceId),
        isNotNull(agentWakes.every),
        or(sql`${agentWakes.zone} is distinct from ${zone}`, tooFarOff(now)),
        sql`${agentWakes.at} > ${now}`,
      ),
    );
  for (const { wake, far } of others) {
    if (wake.every !== null) {
      const at = wake.every.hours === undefined || far ? nextTime(wake.every, zone, now) : wake.at;
      await db
        .update(agentWakes)
        .set({ at, zone })
        .where(
          and(
            eq(agentWakes.personId, wake.personId),
            eq(agentWakes.key, wake.key),
            eq(agentWakes.at, wake.at),
          ),
        );
    }
  }
}

/** A wake that was due is there no more as it was read: taken away, or kept anew for another moment. */
export class OwnWakeGone extends Error {}

/** The row of a wake as it was read: by its name and its moment. */
const asRead = (personId: string, wake: Pick<OwnWakeRecord, "key" | "at">) =>
  and(eq(agentWakes.personId, personId), eq(agentWakes.key, wake.key), eq(agentWakes.at, wake.at));

/**
 * Takes a wake in the transaction that writes its signal, one that is due and is raised once or
 * one a supervisor takes away: the row as it was read, by its name and its moment. One the account
 * took away or kept anew since is not this one, and nothing is written for it (`OwnWakeGone`).
 */
export async function takeOwnWake(
  tx: Transaction,
  personId: string,
  wake: Pick<OwnWakeRecord, "key" | "at">,
): Promise<void> {
  const taken = await tx
    .delete(agentWakes)
    .where(asRead(personId, wake))
    .returning({ key: agentWakes.key });
  if (taken.length === 0) {
    throw new OwnWakeGone();
  }
}

/**
 * Raises a wake that comes again and whose moment has come (ADR-0397), and moves its row to the
 * next time in the same transaction: once, whatever number of workers pass. However often it came
 * since, that is one wake. Where the last one still waits for its agent, none is added to it: the
 * one that waits says how many times came since, and it is that one the account is handed. The
 * one after it says so once more, since a runner that had it already handed over its first words.
 * What came before a wake was raised, the console down or the hour full, that wake says itself.
 * Whether a wake was added. `OwnWakeGone` where the row is no more as it was read.
 */
export async function raiseAgain(
  database: Database,
  input: {
    readonly account: PersonRecord;
    readonly wake: OwnWakeRecord;
    readonly every: RestRhythm;
    readonly zone: string;
    /** The signal, its words among it; and the lines behind them where more times came than one, of the last one and of this. */
    readonly signal: SignalInput;
    readonly stoodLine: (passed: { readonly times: number; readonly since: Date }) => string;
    readonly passedLine: (
      when: "before the console raised it" | "while this waited",
      passed: { readonly times: number; readonly since: Date },
    ) => string;
    readonly now: Date;
  },
): Promise<boolean> {
  const { account, wake, every, zone, now } = input;
  const { times, next } = timesCome(every, zone, wake.at, now);
  return drizzleOf(database).transaction(async (tx) => {
    // In the order a signal is written in: who is in, the account's runner, and then the wake.
    await stillIn(tx, account.id);
    const runner = await lockedRunner(tx, account.id, now);
    const [row] = await tx.select().from(agentWakes).where(asRead(account.id, wake)).for("update");
    if (row === undefined || row.every === null) {
      throw new OwnWakeGone();
    }
    const move = async (set: Partial<WakeRow>): Promise<void> => {
      await tx
        .update(agentWakes)
        .set({ at: next, zone, ...set })
        .where(and(eq(agentWakes.personId, account.id), eq(agentWakes.key, wake.key)));
    };
    const read = toWake(row);
    const stood = read.passed;
    const last = lastWaiting(read, runner.delivered);
    if (last !== undefined) {
      const [waiting] = await tx
        .select({ text: agentSignals.text })
        .from(agentSignals)
        .where(and(eq(agentSignals.personId, account.id), eq(agentSignals.number, last)));
      const passed = { times: row.passed + times, since: row.passedSince ?? wake.at };
      if (waiting !== undefined) {
        // The line is the last of its words, and takes the place of the one before it.
        const words =
          row.passed === 0 ? waiting.text : waiting.text.slice(0, waiting.text.lastIndexOf("\n"));
        await tx
          .update(agentSignals)
          .set({ text: `${words}\n${input.passedLine("while this waited", passed)}` })
          .where(and(eq(agentSignals.personId, account.id), eq(agentSignals.number, last)));
      }
      await move({ passed: passed.times, passedSince: passed.since });
      await tellAgent(tx, account.id);
      return false;
    }
    const passed =
      times > 1 ? { times: times - 1, since: nextTime(every, zone, wake.at) } : undefined;
    const number = await writeSignal(tx, {
      ...input.signal,
      text: [
        input.signal.text,
        ...(stood === undefined ? [] : [input.stoodLine(stood)]),
        ...(passed === undefined ? [] : [input.passedLine("before the console raised it", passed)]),
      ].join("\n"),
    });
    await move({
      raised: number,
      raisedAt: now,
      passed: 0,
      passedSince: null,
      takenSession: null,
      takenN: null,
    });
    return true;
  });
}

/**
 * Notes where a wake that comes again was handed to its agent (ADR-0397): the event of the
 * session that says so, from which how its turn went is read. The first that names the signal
 * stands: one handed over once more, after a turn that was cut, is read on from there.
 */
export async function noteWakesTaken(
  tx: Transaction,
  personId: string,
  sessionId: string,
  handed: readonly { readonly signal: number; readonly n: number }[],
): Promise<void> {
  for (const { signal, n } of handed) {
    await tx
      .update(agentWakes)
      .set({ takenSession: sessionId, takenN: n })
      .where(
        and(
          eq(agentWakes.personId, personId),
          eq(agentWakes.raised, signal),
          sql`${agentWakes.takenSession} is null`,
        ),
      );
  }
}
