import { and, asc, eq, sql } from "drizzle-orm";
import { DomainError } from "../../errors.js";
import { type Database, drizzleOf } from "../client.js";
import { agentListens, agentRunners } from "../schema.js";
import { lockedRunner } from "./agent-runners.js";
import type { PersonRecord } from "./people.js";

// Where an agent account listens at a messenger by its own word (ADR-0190, ADR-0216, ADR-0323):
// a thread it follows or let go, and a conversation it follows or left out of what its runner
// gathers for it, each by the name of the wake source and the place as that source's keys spell
// it. Said by the account, read by its runner and by its supervisors. The console keeps a place
// as a name and reads nothing in it but whether it is a thread's, by its colon: what following
// a conversation means at a messenger is its wake source's to say.

/** A place an account listens at, as its row says. */
export interface ListenRecord {
  readonly source: string;
  readonly place: string;
  /** Whether the word lets a thread go, or leaves a conversation out; without it, a thread or a conversation followed. */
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
 * Keeps what an account says of where it listens, all of it or none (ADR-0190, ADR-0216,
 * ADR-0323). A conversation said with `off` is kept as left out of what is gathered for the
 * account; one more than an account may leave out is refused. Said without, it is kept as one
 * the account follows, which puts back one that was left out: no conversation is heard whole,
 * and what following one means is the wake source's own. A thread is kept as followed or, with
 * `off`, as let go, which is a word of its own since the account's runner follows a thread by
 * itself too. The word of so many threads is kept, and of so many conversations followed, the
 * oldest of its kind let go of where one more is said. A word of either counts from when it was
 * last said, so that one said again is not the oldest; a conversation left out, of which one
 * more is refused and none let go, writes nothing where it is said so again. Answers the places
 * as they are from then on.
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
    /** The agent the account said it through, when with a token. */
    readonly agent: string | undefined;
    /** How many conversations an account leaves out, and how many threads and how many conversations followed its word is kept of; the package's bounds. */
    readonly conversations: number;
    readonly threads: number;
    readonly followed: number;
    readonly now: Date;
  },
): Promise<ListensRecord> {
  const { account, now } = input;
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
    /**
     * Makes room for one more of a kind whose word is kept so many of: the oldest are let go,
     * and of those said at one moment, as the words of one request are, the first by name, so
     * that the same word lets go of the same one.
     */
    const makeRoom = async (
      kind: (row: { readonly place: string; readonly off: boolean }) => boolean,
      most: number,
    ): Promise<void> => {
      const rows = [...held.values()].filter(kind).sort((one, other) => {
        const age = one.setAt.getTime() - other.setAt.getTime();
        const [a, b] = [nameOf(one.source, one.place), nameOf(other.source, other.place)];
        return age !== 0 ? age : a < b ? -1 : a > b ? 1 : 0;
      });
      for (const oldest of rows.slice(0, Math.max(0, rows.length - most + 1))) {
        await forget(oldest);
      }
    };
    let changed = false;
    for (const said of input.listens) {
      const name = nameOf(said.source, said.place);
      const was = held.get(name);
      const off = said.off === true;
      if (!isThread(said.place)) {
        if (off) {
          // A conversation left out that is said so again writes nothing, and counts nothing.
          if (was?.off === true) {
            continue;
          }
          const left = [...held.values()].filter((row) => !isThread(row.place) && row.off).length;
          if (left >= input.conversations) {
            throw new ListenError();
          }
        } else if (was?.off !== false) {
          await makeRoom((row) => !isThread(row.place) && !row.off, input.followed);
        }
        // One followed already and said again takes no room: it is written with the moment of
        // this word, as a thread is, so that the account keeps it by saying so and it is not
        // the one let go of for the next.
      } else if (was === undefined) {
        await makeRoom((row) => isThread(row.place), input.threads);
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
