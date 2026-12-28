import { wakeTextOf } from "@skillcdn/console/api";
import { and, eq, inArray, isNotNull, isNull, like, ne, or, sql } from "drizzle-orm";
import type { BlobStore } from "../../ports/blob-store.js";
import { type Database, drizzleOf } from "../client.js";
import {
  agentRunners,
  agentSignals,
  agentWriters,
  messengerAccounts,
  people,
  transcriptEvents,
} from "../schema.js";
import { REMOVED_AT_MOST, REMOVED_FOR_MS, removedDigest } from "./outsiders-removed.js";
import type { PersonRecord } from "./people.js";
import { findSession, type SessionRecord, sealEvent, TranscriptError } from "./transcript.js";

// What the console keeps of someone outside the workspace who wrote to its agent accounts at a
// messenger (ADR-0354), and how an administrator removes it. Such a person has no row here to
// be erased as: what there is of them is the id their messenger gives their account, in an
// account's word of a writer and in a day's counts, and their words, in the wakes a wake source
// raised and in the events of an agent account's transcript. All of it is found by that id.

/** What a wake says once what it carried was removed: one line of the console's own, which names nobody. */
export const REMOVED_WAKE = wakeTextOf([
  {
    says: "What this wake carried was removed by an administrator, at the request of whoever wrote it at the messenger",
  },
]);

/** Why an event of the transcript was sealed by such a removal: a line that names nobody. */
export const REMOVED_REASON = "Removed at the request of whoever wrote it at a messenger.";

/** How many events are looked for at a time. */
const AT_A_TIME = 100;
/** How many long texts are read from the store at a time. */
const READ_AT_A_TIME = 8;

/**
 * A text names an account where the id stands whole, with no letter, digit, `.`, `_` or `-` on
 * either side: `U0123ABCD` is found in `the account U0123ABCD,` and not in `U0123ABCDE`. The id
 * is one the package's schema read, of those characters alone, so only its dots are escaped.
 */
const namingPattern = (writer: string): string =>
  `(^|[^A-Za-z0-9._-])${writer.replaceAll(".", "[.]")}([^A-Za-z0-9._-]|$)`;

export interface OutsiderErased {
  /** How many accounts' words of the writer went (`agent_writers`). */
  readonly words: number;
  /** In how many accounts' counts of a day the writer was named, and is no more. */
  readonly counts: number;
  /** How many wakes lost what they carried. */
  readonly signals: number;
  /** How many events of the transcript were sealed. */
  readonly events: number;
}

/**
 * Removes what the console keeps of a writer outside the workspace, by the wake source they
 * wrote through and the account its messenger gives them:
 *
 * - every agent account's word of them, and each such account's runner reads its words again;
 * - their id among who wrote most in the day's counts a runner last said, and for two days
 *   after from what any runner of the workspace says of that source: a machine counts by the
 *   id until the day turns, so each runner's row keeps a digest that stands for them;
 * - what every wake of that source that names them carried: the wake stays in its account's
 *   record under its number, with one line in place of its text, so whatever else it carried,
 *   another writer's words gathered beside theirs or a member's message it was read with, goes
 *   from that record too;
 * - every event of an agent account's transcript that names them, in its text as the database
 *   holds it or in its facts, sealed as an administrator seals one (ADR-0090), by whoever asks:
 *   such a wake as the agent was handed it, and what the agent read, said and did that names
 *   them, its pictures with it. A text too long for the database is kept there by its beginning:
 *   in a session where something names them, every such text is read through from the store.
 *
 * What a member wrote stays, where it names the account too: a signal a member sent or the
 * board raised, and the same in a transcript, an event of a member's word and a wake that no
 * wake source of that name raised.
 *
 * Refused where the account is one the console knows a member by (`member`): a member is erased
 * as a member. Refused too where any of it is the asker's own record (`own`): an agent account
 * that administers does not take from what its supervisors read of it. A month of the
 * transcript that is put away is not reached. Asked again it finds nothing and writes nothing.
 * Nothing here records the id: the answer is counts.
 */
export async function eraseOutsider(
  database: Database,
  blobs: BlobStore,
  input: {
    readonly workspaceId: string;
    readonly source: string;
    readonly writer: string;
    readonly by: PersonRecord;
    readonly now: Date;
  },
): Promise<OutsiderErased | { readonly refused: "member" | "own" }> {
  const db = drizzleOf(database);
  const pattern = namingPattern(input.writer);
  const [member] = await db
    .select({ id: messengerAccounts.id })
    .from(messengerAccounts)
    .where(
      and(
        eq(messengerAccounts.workspaceId, input.workspaceId),
        eq(messengerAccounts.account, input.writer),
      ),
    )
    .limit(1);
  if (member !== undefined) {
    return { refused: "member" };
  }
  const ofWorkspace = db
    .select({ id: people.id })
    .from(people)
    .where(eq(people.workspaceId, input.workspaceId));
  // A source's name holds no character a pattern reads as more than itself.
  const ofSource = `${input.source}:%`;
  const wakes = and(
    eq(agentSignals.kind, "wake"),
    eq(agentSignals.source, "messenger"),
    like(agentSignals.key, ofSource),
    inArray(agentSignals.personId, ofWorkspace),
    sql`${agentSignals.text} ~ ${pattern}`,
  );
  const events = and(
    inArray(transcriptEvents.personId, ofWorkspace),
    isNull(transcriptEvents.sealedAt),
    or(
      sql`${transcriptEvents.text} ~ ${pattern}`,
      sql`${transcriptEvents.data}::text ~ ${pattern}`,
    ),
    // A member's word to the agent is the member's, and so is a wake of the board's, the
    // schedule's or another source's: of the wakes, those of this source alone.
    ne(transcriptEvents.kind, "person"),
    or(
      ne(transcriptEvents.kind, "wake"),
      and(
        sql`${transcriptEvents.data}->>'source' = 'messenger'`,
        sql`${transcriptEvents.data}->>'key' like ${ofSource}`,
      ),
    ),
  );
  const [ownWake] = await db
    .select({ number: agentSignals.number })
    .from(agentSignals)
    .where(and(wakes, eq(agentSignals.personId, input.by.id)))
    .limit(1);
  const [ownEvent] = await db
    .select({ n: transcriptEvents.n })
    .from(transcriptEvents)
    .where(and(events, eq(transcriptEvents.personId, input.by.id)))
    .limit(1);
  if (ownWake !== undefined || ownEvent !== undefined) {
    return { refused: "own" };
  }
  const rows = await db.transaction(async (tx) => {
    const words = await tx
      .delete(agentWriters)
      .where(
        and(
          eq(agentWriters.source, input.source),
          eq(agentWriters.writer, input.writer),
          inArray(agentWriters.personId, ofWorkspace),
        ),
      )
      .returning({ personId: agentWriters.personId });
    if (words.length > 0) {
      // Their runners read the words again, as after a word of the account's own.
      await tx
        .update(agentRunners)
        .set({ listens: sql`${agentRunners.listens} + 1`, updatedAt: input.now })
        .where(
          inArray(
            agentRunners.personId,
            words.map((word) => word.personId),
          ),
        );
    }
    const runners = await tx
      .select({
        personId: agentRunners.personId,
        sources: agentRunners.sources,
        removed: agentRunners.outsideRemoved,
      })
      .from(agentRunners)
      .where(inArray(agentRunners.personId, ofWorkspace))
      .for("update");
    const digest = removedDigest(input.source, input.writer);
    const until = new Date(input.now.getTime() + REMOVED_FOR_MS).toISOString();
    let counts = 0;
    for (const runner of runners) {
      // Whoever stands removed still, and they among them from now: asked again while they
      // stand, nothing is written.
      const standing = (runner.removed ?? []).filter(
        (one) => Date.parse(one.until) > input.now.getTime(),
      );
      if (!standing.some((one) => one.digest === digest)) {
        await tx
          .update(agentRunners)
          .set({ outsideRemoved: [...standing, { digest, until }].slice(-REMOVED_AT_MOST) })
          .where(eq(agentRunners.personId, runner.personId));
      }
      let named = false;
      const sources = (runner.sources ?? []).map((source) => {
        if (source.name !== input.source || source.outside === undefined) {
          return source;
        }
        const most = source.outside.most.filter((one) => one.writer !== input.writer);
        if (most.length === source.outside.most.length) {
          return source;
        }
        named = true;
        return { ...source, outside: { ...source.outside, most } };
      });
      if (named) {
        counts += 1;
        await tx
          .update(agentRunners)
          .set({ sources })
          .where(eq(agentRunners.personId, runner.personId));
      }
    }
    const signals = await tx
      .update(agentSignals)
      .set({ text: REMOVED_WAKE })
      .where(wakes)
      .returning({ number: agentSignals.number });
    return { words: words.length, counts, signals: signals.length };
  });
  // The transcript last, an event at a time as a seal is made: the bytes of a long text go with
  // it, and a store that refuses leaves the rest for the call after.
  let sealed = 0;
  const seal = async (session: SessionRecord, n: number): Promise<number> => {
    try {
      await sealEvent(database, blobs, {
        session,
        n,
        by: input.by,
        reason: REMOVED_REASON,
        now: input.now,
      });
      return 1;
    } catch (error) {
      // One that went meanwhile is none to seal.
      if (!(error instanceof TranscriptError)) {
        throw error;
      }
      return 0;
    }
  };
  // The long texts first, in the sessions where something names them, while what names them
  // is still there to find those sessions by: a call that ends early is asked again and goes on.
  const names = new RegExp(pattern);
  const touched = await db
    .selectDistinct({ personId: transcriptEvents.personId, sessionId: transcriptEvents.sessionId })
    .from(transcriptEvents)
    .where(events);
  for (const one of touched) {
    const session = await findSession(database, one.personId, one.sessionId);
    if (session === undefined) {
      continue;
    }
    const long = await db
      .select({ n: transcriptEvents.n, sha256: transcriptEvents.textSha256 })
      .from(transcriptEvents)
      .where(
        and(
          eq(transcriptEvents.month, session.month),
          eq(transcriptEvents.sessionId, session.id),
          isNull(transcriptEvents.sealedAt),
          isNotNull(transcriptEvents.textSha256),
          // A wake's text is never so long, and a member's word stays.
          ne(transcriptEvents.kind, "person"),
          ne(transcriptEvents.kind, "wake"),
          sql`not (${transcriptEvents.text} ~ ${pattern})`,
        ),
      );
    for (let from = 0; from < long.length; from += READ_AT_A_TIME) {
      const read = await Promise.all(
        long.slice(from, from + READ_AT_A_TIME).map(async ({ n, sha256 }) => {
          const bytes =
            sha256 === null ? undefined : await blobs.get(sha256, { transcript: session.month });
          return bytes !== undefined && names.test(Buffer.from(bytes).toString("utf8"))
            ? n
            : undefined;
        }),
      );
      for (const n of read) {
        if (n !== undefined) {
          sealed += await seal(session, n);
        }
      }
    }
  }
  for (;;) {
    const found = await db
      .select({
        personId: transcriptEvents.personId,
        sessionId: transcriptEvents.sessionId,
        n: transcriptEvents.n,
      })
      .from(transcriptEvents)
      .where(events)
      .limit(AT_A_TIME);
    let now = 0;
    for (const event of found) {
      const session = await findSession(database, event.personId, event.sessionId);
      if (session === undefined) {
        continue;
      }
      now += await seal(session, event.n);
    }
    sealed += now;
    // A round that sealed nothing would find the same events again.
    if (found.length < AT_A_TIME || now === 0) {
      break;
    }
  }
  return { ...rows, events: sealed };
}
