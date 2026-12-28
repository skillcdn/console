import { and, asc, eq, sql } from "drizzle-orm";
import { DomainError } from "../../errors.js";
import { type Database, drizzleOf } from "../client.js";
import { agentListens, agentRunners, agentWriters, type OutsiderRemoved } from "../schema.js";
import { lockedRunner } from "./agent-runners.js";
import { type PersonRecord, stillIn } from "./people.js";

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

/** How an account takes a writer at a messenger by its own word (ADR-0355), as its row says. */
export interface WriterWordRecord {
  readonly source: string;
  /** The account the messenger gives the writer. */
  readonly writer: string;
  readonly how: string;
  readonly at: Date;
}

/** Where an account listens and how it takes whom, with how many times it said either anew: what its runner's heartbeat is answered too. */
export interface ListensRecord {
  readonly items: readonly ListenRecord[];
  readonly writers: readonly WriterWordRecord[];
  /** Whose words an administrator removed a while ago (ADR-0357), by the digests that stand for them, the oldest first. */
  readonly removed: readonly OutsiderRemoved[];
  readonly revision: number;
}

/** An account's word is kept of as many writers as it may say one of: one more is refused. */
export class WriterWordError extends DomainError {
  constructor() {
    super("agent.too_many_writers", "the account said its word of as many writers as it may");
  }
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
export async function listensOf(
  database: Database,
  personId: string,
  now: Date,
): Promise<ListensRecord> {
  const db = drizzleOf(database);
  const [runner] = await db
    .select({ listens: agentRunners.listens, removed: agentRunners.outsideRemoved })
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
  const writers = await db
    .select({
      source: agentWriters.source,
      writer: agentWriters.writer,
      how: agentWriters.how,
      at: agentWriters.setAt,
    })
    .from(agentWriters)
    .where(eq(agentWriters.personId, personId))
    .orderBy(asc(agentWriters.source), asc(agentWriters.writer));
  const removed = (runner?.removed ?? []).filter((one) => Date.parse(one.until) > now.getTime());
  return { items: rows, writers, removed, revision: runner?.listens ?? 0 };
}

/**
 * Keeps what an account says of where it listens, all of it or none (ADR-0190, ADR-0216,
 * ADR-0323). A conversation said with `off` is kept as left out of what is gathered for the
 * account; one more than an account may leave out is refused. Said without, it is kept as one
 * the account follows, which puts back one that was left out: no conversation is heard whole,
 * and what following one means is the wake source's own. A thread is kept as followed or, with
 * `off`, as let go, which is a word of its own since the account's runner follows a thread by
 * itself too. The word of so many threads is kept, and of so many conversations followed, the
 * oldest of its kind let go of where one more is said. Every word counts from when it was last
 * said: one said again takes no place more, is not the oldest, and is a saying the runner reads
 * the places again for, since a wake source may go by its moment, of a thread let go by its own
 * id say, which reads here as a conversation left out. Answers the places as they are from then
 * on.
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
    /**
     * What it says of writers (ADR-0355): how it takes each from now on, or `default`, which
     * takes its word of one back. One more than `writersMost` is refused.
     */
    readonly writers?:
      | readonly { readonly source: string; readonly writer: string; readonly how: string }[]
      | undefined;
    readonly writersMost?: number | undefined;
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
    // Said by the account itself, which was decided before its body was read (ADR-0352).
    await stillIn(tx, account.id);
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
    for (const said of input.listens) {
      const name = nameOf(said.source, said.place);
      const was = held.get(name);
      const off = said.off === true;
      if (!isThread(said.place)) {
        // One left out or followed already and said so again takes no place more: it is
        // written with the moment of this word, as a thread is.
        if (off && was?.off !== true) {
          const left = [...held.values()].filter((row) => !isThread(row.place) && row.off).length;
          if (left >= input.conversations) {
            throw new ListenError();
          }
        } else if (!off && was?.off !== false) {
          await makeRoom((row) => !isThread(row.place) && !row.off, input.followed);
        }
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
    }
    if (input.writers !== undefined && input.writers.length > 0) {
      const most = input.writersMost ?? Number.MAX_SAFE_INTEGER;
      const known = new Set(
        (
          await tx
            .select({ source: agentWriters.source, writer: agentWriters.writer })
            .from(agentWriters)
            .where(eq(agentWriters.personId, account.id))
        ).map((row) => nameOf(row.source, row.writer)),
      );
      for (const said of input.writers) {
        const name = nameOf(said.source, said.writer);
        if (said.how === "default") {
          await tx
            .delete(agentWriters)
            .where(
              and(
                eq(agentWriters.personId, account.id),
                eq(agentWriters.source, said.source),
                eq(agentWriters.writer, said.writer),
              ),
            );
          known.delete(name);
          continue;
        }
        // A word let go of by itself would have someone the account left wake it again.
        if (!known.has(name) && known.size >= most) {
          throw new WriterWordError();
        }
        const row = { how: said.how, agent: input.agent ?? null, setAt: now };
        await tx
          .insert(agentWriters)
          .values({ personId: account.id, source: said.source, writer: said.writer, ...row })
          .onConflictDoUpdate({
            target: [agentWriters.personId, agentWriters.source, agentWriters.writer],
            set: row,
          });
        known.add(name);
      }
    }
    await tx
      .update(agentRunners)
      .set({ listens: sql`${agentRunners.listens} + 1`, updatedAt: now })
      .where(eq(agentRunners.personId, account.id));
  });
  return listensOf(database, account.id, now);
}
