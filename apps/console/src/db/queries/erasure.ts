import { createHash } from "node:crypto";
import { ERASED_LOGIN } from "@skillcdn/console/api";
import { and, asc, eq, isNull, or, sql } from "drizzle-orm";
import { type BlobStore, isMonth } from "../../ports/blob-store.js";
import { type Database, drizzleOf } from "../client.js";
import {
  agentAccounts,
  agentInvitations,
  agentListens,
  agentRunners,
  agentSecretAccesses,
  agentSecretOffers,
  agentSecrets,
  agentSignals,
  agentWakes,
  agentWriters,
  comments,
  connectRequests,
  events,
  listings,
  messengerAccounts,
  notifications,
  packConnects,
  people,
  pluginGrants,
  pluginNotices,
  pluginUploads,
  projectMembers,
  sessions,
  taskFollows,
  teamMembers,
  tokens,
  transcriptSessions,
  workspacePackConnects,
  workspaces,
} from "../schema.js";
import { type Actor, recordEvent } from "./events.js";
import { forgetDirectoryGrantOf } from "./member-directories.js";
import { lockedPerson, PersonError, type PersonRecord, personColumns, toPerson } from "./people.js";

// Erasing a member (ADR-0352, ADR-0353): what says who they were goes, and what they wrote
// stays, attributed to the row that is left. Two steps, each safe to run again: the member's
// row and everything kept for them, in one transaction with the event; then, for an agent
// account, its transcript, a session at a time, since its bytes may lie in a store that is not
// the database.

/** What an erased agent account's handle is kept as, so that the handle stays taken (ADR-0353). */
export const handleDigest = (handle: string): string =>
  createHash("sha256").update(handle).digest("hex");

/** A member as the erasure left them, and when. */
export interface ErasedPerson {
  readonly person: PersonRecord;
  readonly erasedAt: Date;
  /** Whether this call erased them; `false` where they were erased already. */
  readonly now: boolean;
}

/**
 * Erases a member who is out already, and tells the board (ADR-0352). Everything that says who
 * they were is taken off their row, which stays as what their tasks, comments, reports,
 * decisions and pages are attributed to; everything kept for them goes: their sessions and past
 * sign-ins, their tokens, their memberships, what they follow, what they were told, the logins
 * let in under their name, an account at a messenger, a grant they gave for the Workspace's
 * directory, and for an agent account its runner, its secrets, its signals and what it listens
 * to. The feed's own lines that named them by login or handle are rewritten to name nobody, and
 * a comment that named them no longer says whom it named; what a text says is left as written.
 * A member who is in is refused (`person.still_in`): they are let go first, which is where the
 * last person who administers is kept. One erased already is answered as they stand, and
 * nothing is written. The event names who did it and, of the member, the id alone. Under the
 * lock on the workspace's row.
 */
export async function erasePerson(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly actor: Actor;
    readonly personId: string;
    readonly now: Date;
  },
): Promise<ErasedPerson> {
  const { workspaceId, actor, personId, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    const person = await lockedPerson(tx, workspaceId, personId);
    if (person.erased === true) {
      const [row] = await tx
        .select({ erasedAt: people.erasedAt })
        .from(people)
        .where(eq(people.id, personId))
        .limit(1);
      return { person, erasedAt: row?.erasedAt ?? now, now: false };
    }
    if (person.status !== "deactivated") {
      throw new PersonError("person.still_in");
    }

    // What is kept for the member, a table at a time: rows that would go with the row itself.
    await tx.delete(sessions).where(eq(sessions.personId, personId));
    await tx.delete(tokens).where(eq(tokens.personId, personId));
    await tx.delete(connectRequests).where(eq(connectRequests.approvedById, personId));
    await tx
      .delete(notifications)
      .where(or(eq(notifications.personId, personId), eq(notifications.aboutId, personId)));
    await tx.delete(taskFollows).where(eq(taskFollows.personId, personId));
    await tx.delete(projectMembers).where(eq(projectMembers.personId, personId));
    await tx.delete(teamMembers).where(eq(teamMembers.personId, personId));
    await tx.delete(messengerAccounts).where(eq(messengerAccounts.personId, personId));
    await tx.delete(packConnects).where(eq(packConnects.startedById, personId));
    await tx.delete(workspacePackConnects).where(eq(workspacePackConnects.startedById, personId));
    await tx.delete(pluginGrants).where(eq(pluginGrants.personId, personId));
    await tx.delete(pluginNotices).where(eq(pluginNotices.personId, personId));
    await tx.delete(pluginUploads).where(eq(pluginUploads.personId, personId));
    // The login they were let in by, and one that waits under the name they carried: whoever
    // signs in with it again is let in by what lets anyone in, and by nothing kept of them.
    await tx
      .delete(listings)
      .where(
        and(
          eq(listings.workspaceId, workspaceId),
          or(
            eq(listings.personId, personId),
            and(
              eq(listings.host, person.host),
              isNull(listings.personId),
              sql`lower(${listings.login}) = lower(${person.login})`,
            ),
          ),
        ),
      );
    // An agent account's own: its runner and where it runs, what woke it, what it was told,
    // what it holds elsewhere, its secrets with their record and what was offered to it.
    await tx.delete(agentRunners).where(eq(agentRunners.personId, personId));
    await tx.delete(agentWakes).where(eq(agentWakes.personId, personId));
    await tx.delete(agentSignals).where(eq(agentSignals.personId, personId));
    await tx.delete(agentInvitations).where(eq(agentInvitations.personId, personId));
    await tx.delete(agentAccounts).where(eq(agentAccounts.personId, personId));
    await tx.delete(agentListens).where(eq(agentListens.personId, personId));
    // And how it took whom there: the ids a messenger gives other people.
    await tx.delete(agentWriters).where(eq(agentWriters.personId, personId));
    await tx.delete(agentSecretOffers).where(eq(agentSecretOffers.personId, personId));
    await tx.delete(agentSecretAccesses).where(eq(agentSecretAccesses.personId, personId));
    await tx.delete(agentSecrets).where(eq(agentSecrets.personId, personId));
    await tx
      .update(workspaces)
      .set({ packKeeperId: null })
      .where(and(eq(workspaces.id, workspaceId), eq(workspaces.packKeeperId, personId)));
    await forgetDirectoryGrantOf(tx, { workspaceId, personId, actor, now });

    // The feed's lines that named them (`login`, `manager`, `deciders`, `handle`) name nobody
    // now, and an account at a messenger said of them is taken out. The one rewriting of the
    // feed there is: its numbers, its kinds and its times stay as they were written.
    const handle = person.handle ?? null;
    await tx.execute(sql`
      update ${events} as e set data = (
        select coalesce(
          jsonb_object_agg(
            each.key,
            case
              when each.key in ('login', 'manager') and lower(each.value #>> '{}') = lower(${person.login})
                then to_jsonb(${ERASED_LOGIN}::text)
              when each.key = 'deciders' and jsonb_typeof(each.value) = 'array' then (
                select coalesce(
                  jsonb_agg(
                    case when lower(one.value #>> '{}') = lower(${person.login})
                      then to_jsonb(${ERASED_LOGIN}::text) else one.value end
                    order by one.ordinality
                  ),
                  '[]'::jsonb
                )
                from jsonb_array_elements(each.value) with ordinality as one(value, ordinality)
              )
              else each.value
            end
          ) filter (
            where not (each.key = 'handle' and each.value #>> '{}' = ${handle}::text)
              and not (each.key = 'account' and lower(e.data ->> 'login') = lower(${person.login}))
          ),
          '{}'::jsonb
        )
        from jsonb_each(e.data) as each(key, value)
      )
      where e.workspace_id = ${workspaceId}::uuid
        and (
          lower(e.data ->> 'login') = lower(${person.login})
          or lower(e.data ->> 'manager') = lower(${person.login})
          or e.data ->> 'handle' = ${handle}::text
          or exists (
            select 1 from jsonb_array_elements_text(
              case when jsonb_typeof(e.data -> 'deciders') = 'array' then e.data -> 'deciders' else '[]'::jsonb end
            ) as decider(login)
            where lower(decider.login) = lower(${person.login})
          )
        )`);
    // Whom a comment named is kept with what they were called by: that is taken out, and the
    // words stay as they were written.
    await tx.execute(sql`
      update ${comments} as c set mentions = (
        select coalesce(jsonb_agg(one.value order by one.ordinality), '[]'::jsonb)
        from jsonb_array_elements(c.mentions) with ordinality as one(value, ordinality)
        where one.value ->> 'id' <> ${personId}
      )
      where c.workspace_id = ${workspaceId}::uuid
        and c.mentions @> ${JSON.stringify([{ id: personId }])}::jsonb`);

    const [row] = await tx
      .update(people)
      .set({
        hostAccountId: null,
        login: ERASED_LOGIN,
        name: null,
        avatarUrl: null,
        handle: null,
        title: null,
        avatarSeed: null,
        avatarParts: null,
        role: "member",
        language: null,
        managerId: null,
        email: null,
        home: null,
        notifications: null,
        lastLoginAt: null,
        outOfDirectoryAt: null,
        erasedAt: now,
        erasedHandle: person.handle === undefined ? null : handleDigest(person.handle),
        updatedAt: now,
      })
      .where(eq(people.id, personId))
      .returning(personColumns(people));
    if (row === undefined) {
      throw new PersonError("person.not_found");
    }
    // Last, so that the feed's order is held for no longer than the insert takes.
    await recordEvent(tx, {
      workspaceId,
      kind: "person.erased",
      actor,
      data: { personId },
      now,
    });
    return { person: toPerson(row), erasedAt: now, now: true };
  });
}

/** The three tables of a month of the transcript, by name, where they are in the database. */
async function monthTables(
  database: Database,
  month: string,
): Promise<
  { readonly events: string; readonly files: string; readonly blobs: string } | undefined
> {
  if (!isMonth(month)) {
    throw new Error("a month of the transcript is named by a month");
  }
  const suffix = month.replace("-", "_");
  const names = { events: `events_${suffix}`, files: `files_${suffix}`, blobs: `blobs_${suffix}` };
  const found = await drizzleOf(database).execute<{ name: string }>(sql`
    select c.relname as name from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'transcript' and c.relname in (${names.events}, ${names.files}, ${names.blobs})`);
  const there = new Set(found.rows.map((row) => row.name));
  return there.has(names.events) && there.has(names.files) && there.has(names.blobs)
    ? names
    : undefined;
}

/**
 * Removes the transcript of an erased agent account (ADR-0352): every session of it, with its
 * events, the records of its pictures, and the bytes of its long texts and pictures where
 * nothing else of the month names the same bytes. A session at a time, each in a transaction
 * of its own under the session's lock, and the bytes before the rows are let go, as a seal
 * takes them: a store that refuses leaves that session as it was, and the next call goes on
 * from there. A month's tables are written by name, so that a month the console put away,
 * detached and still in the database, is reached as one that is attached is. A month whose
 * tables are not in the database, moved elsewhere by whoever keeps it, is answered among
 * `monthsAway`: the session's row goes, and what the month holds of it is theirs to remove
 * where they keep it. Nobody else's session is read or written, so every other session holds
 * to its chain as before (ADR-0090).
 */
export async function eraseTranscriptOf(
  database: Database,
  blobs: BlobStore,
  input: { readonly personId: string },
): Promise<{ readonly sessions: number; readonly monthsAway: string[] }> {
  const handle = drizzleOf(database);
  const away = new Set<string>();
  const tablesOf = new Map<string, Awaited<ReturnType<typeof monthTables>>>();
  let removed = 0;
  for (;;) {
    const rows = await handle
      .select({ id: transcriptSessions.id, month: transcriptSessions.month })
      .from(transcriptSessions)
      .where(eq(transcriptSessions.personId, input.personId))
      .orderBy(asc(transcriptSessions.startedAt), asc(transcriptSessions.id))
      .limit(50);
    if (rows.length === 0) {
      break;
    }
    for (const session of rows) {
      if (!tablesOf.has(session.month)) {
        tablesOf.set(session.month, await monthTables(database, session.month));
      }
      const tables = tablesOf.get(session.month);
      await handle.transaction(async (tx) => {
        await tx
          .select({ id: transcriptSessions.id })
          .from(transcriptSessions)
          .where(eq(transcriptSessions.id, session.id))
          .for("update");
        if (tables === undefined) {
          away.add(session.month);
        } else {
          // The names are constants and a month checked above, never input.
          const eventsOf = sql.raw(`"transcript"."${tables.events}"`);
          const filesOf = sql.raw(`"transcript"."${tables.files}"`);
          const blobsOf = sql.raw(`"transcript"."${tables.blobs}"`);
          const named = await tx.execute<{ sha256: string }>(sql`
            select text_sha256 as sha256 from ${eventsOf}
            where session_id = ${session.id}::uuid and text_sha256 is not null
            union
            select sha256 from ${filesOf} where session_id = ${session.id}::uuid`);
          await tx.execute(sql`delete from ${eventsOf} where session_id = ${session.id}::uuid`);
          await tx.execute(sql`delete from ${filesOf} where session_id = ${session.id}::uuid`);
          for (const { sha256 } of named.rows) {
            // The same bytes may be what another session of the month says too: those stay.
            const still = await tx.execute(sql`
              select 1 from ${eventsOf} where text_sha256 = ${sha256}
              union all
              select 1 from ${filesOf} where sha256 = ${sha256}
              limit 1`);
            if (still.rows.length > 0) {
              continue;
            }
            // The store first, wherever it keeps them, and before the rows are let go for good:
            // a store that refuses throws, and nothing above stands. Then the month's own table
            // of bytes, which the store reaches only while the month is attached; in this order,
            // since the store deletes on a connection of its own and would wait for this one.
            await blobs.remove(sha256, { transcript: session.month });
            await tx.execute(
              sql`delete from ${blobsOf} where month = ${session.month} and sha256 = ${sha256}`,
            );
          }
        }
        await tx.delete(transcriptSessions).where(eq(transcriptSessions.id, session.id));
      });
      removed += 1;
    }
  }
  return { sessions: removed, monthsAway: [...away].sort() };
}
