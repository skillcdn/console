import { and, asc, eq, sql } from "drizzle-orm";
import { DomainError } from "../../errors.js";
import { type Database, drizzleOf } from "../client.js";
import { agentListens, agentRunners } from "../schema.js";
import { lockedRunner } from "./agent-runners.js";
import type { PersonRecord } from "./people.js";

// Where an agent account listens at a messenger by its own word (ADR-0190, ADR-0216): a thread
// it follows or let go, and a conversation it left out of what its runner gathers for it, each
// by the name of the wake source and the place as that source's keys spell it. Said by the
// account, read by its runner and by its supervisors. The console keeps a place as a name and reads nothing in it but
// whether it is a thread's, by its colon.

/** A place an account listens at, as its row says. */
export interface ListenRecord {
  readonly source: string;
  readonly place: string;
  /**
   * Whether the word lets a thread go, or leaves a conversation out. A conversation without it
   * is a word of before ADR-0216, when one was heard whole: it says nothing any more.
   */
  readonly off: boolean;
  readonly at: Date;
}

/** Where an account listens, with how many times it said so anew: what its runner's heartbeat is answered too. */
export interface ListensRecord {
  readonly items: readonly ListenRecord[];
  readonly revision: number;
}

/** An account leaves as many conversations out as it may: one more is refused. */
export class ListenError extends DomainError {
  constructor() {
    super("agent.too_many_listens", "the account leaves as many conversations out as it may");
  }
}

const isThread = (place: string): boolean => place.includes(":");

/**
 * Where an account listens by its own word, by source and place, a conversation before its
 * threads. The count is read before the places: whoever reads them holds places at least as
 * new as the count, and reads again where the count has gone on.
 */
export async function listensOf(database: Database, personId: string): Promise<ListensRecord> {
  const db = drizzleOf(database);
  const [runner] = await db
    .select({ listens: agentRunners.listens })
    .from(agentRunners)
    .where(eq(agentRunners.personId, personId));
  const rows = await db
    .select({
      source: agentListens.source,
      place: agentListens.place,
      off: agentListens.off,
      at: agentListens.setAt,
    })
    .from(agentListens)
    .where(eq(agentListens.personId, personId))
    .orderBy(asc(agentListens.source), asc(agentListens.place));
  return { items: rows, revision: runner?.listens ?? 0 };
}

/**
 * Keeps what an account says of where it listens, all of it or none (ADR-0190, ADR-0216). A
 * conversation said with `off` is kept as left out of what is gathered for the account; one
 * more than an account may leave out is refused. Said without, it is kept no more: that puts
 * back one that was left out, and takes away a word of before, when a conversation was said to
 * be heard whole, which no conversation is any more. A thread is kept as followed or, with
 * `off`, as let go, which is a word of its own since the account's runner follows a thread by
 * itself too; the word of so many threads is kept, the oldest let go of where one more is
 * said. What is already so writes nothing, but for a thread, whose word counts from when it
 * was last said. What is said as `moved`, by a runner of before for the channels its
 * `runner.json` named to be heard whole, is taken no more. Answers the places as they are
 * from then on.
 */
export async function sayListens(
  database: Database,
  input: {
    readonly account: PersonRecord;
    readonly listens: readonly {
      readonly source: string;
      readonly place: string;
      readonly off?: boolean | undefined;
    }[];
    readonly moved: boolean;
    /** The agent the account said it through, when with a token. */
    readonly agent: string | undefined;
    /** How many conversations an account leaves out, and how many threads its word is kept of; the package's bounds. */
    readonly conversations: number;
    readonly threads: number;
    readonly now: Date;
  },
): Promise<ListensRecord> {
  const { account, now } = input;
  if (input.moved) {
    return listensOf(database, account.id);
  }
  await drizzleOf(database).transaction(async (tx) => {
    // The account's row first: two sayings at once are taken one after the other, and counted.
    await lockedRunner(tx, account.id, now);
    const nameOf = (source: string, place: string): string => `${source} ${place}`;
    const held = new Map(
      (
        await tx
          .select({
            source: agentListens.source,
            place: agentListens.place,
            off: agentListens.off,
            setAt: agentListens.setAt,
          })
          .from(agentListens)
          .where(eq(agentListens.personId, account.id))
      ).map((row) => [nameOf(row.source, row.place), row]),
    );
    const forget = async (row: { readonly source: string; readonly place: string }) => {
      await tx
        .delete(agentListens)
        .where(
          and(
            eq(agentListens.personId, account.id),
            eq(agentListens.source, row.source),
            eq(agentListens.place, row.place),
          ),
        );
      held.delete(nameOf(row.source, row.place));
    };
    let changed = false;
    for (const said of input.listens) {
      const name = nameOf(said.source, said.place);
      const was = held.get(name);
      const off = said.off === true;
      if (!isThread(said.place)) {
        if (!off) {
          if (was !== undefined) {
            await forget(said);
            changed = true;
          }
          continue;
        }
        if (was?.off === true) {
          continue;
        }
        const left = [...held.values()].filter((row) => !isThread(row.place) && row.off).length;
        if (left >= input.conversations) {
          throw new ListenError();
        }
      } else if (was === undefined) {
        const threads = [...held.values()]
          .filter((row) => isThread(row.place))
          .sort((one, other) => one.setAt.getTime() - other.setAt.getTime());
        for (const oldest of threads.slice(0, Math.max(0, threads.length - input.threads + 1))) {
          await forget(oldest);
        }
      }
      const row = { off, agent: input.agent ?? null, setAt: now };
      await tx
        .insert(agentListens)
        .values({ personId: account.id, source: said.source, place: said.place, ...row })
        .onConflictDoUpdate({
          target: [agentListens.personId, agentListens.source, agentListens.place],
          set: row,
        });
      held.set(name, { source: said.source, place: said.place, off, setAt: now });
      changed = true;
    }
    if (changed) {
      await tx
        .update(agentRunners)
        .set({ listens: sql`${agentRunners.listens} + 1`, updatedAt: now })
        .where(eq(agentRunners.personId, account.id));
    }
  });
  return listensOf(database, account.id);
}
