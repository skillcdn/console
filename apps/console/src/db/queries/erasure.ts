import { createHash } from "node:crypto";
import { ERASED_AGENT, ERASED_LOGIN } from "@skillcdn/console/api";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  notInArray,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import type { AnyPgColumn, PgTable } from "drizzle-orm/pg-core";
import { type BlobStore, isMonth } from "../../ports/blob-store.js";
import { type Database, drizzleOf, type Transaction } from "../client.js";
import {
  agentAccounts,
  agentInvitations,
  agentListens,
  agentReports,
  agentRunners,
  agentSecretAccesses,
  agentSecretApprovals,
  agentSecretOffers,
  agentSecrets,
  agentSettings,
  agentSignals,
  agentWakes,
  agentWriters,
  comments,
  connectRequests,
  decisions,
  documentFiles,
  documents,
  documentVersions,
  events,
  goals,
  listings,
  messengerAccounts,
  notifications,
  packConnects,
  packNotes,
  people,
  pluginGrants,
  pluginNotices,
  pluginRecordFiles,
  pluginRecords,
  pluginRecordVersions,
  pluginUploads,
  projectMembers,
  runs,
  sessions,
  taskFollows,
  tasks,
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
// row and everything kept for them, in one transaction with the event; then what is finished
// after it, for an agent account its transcript, a session at a time, since its bytes may lie in
// a store that is not the database. The second step is the request's to begin and the worker's
// to end: nothing of it waits for anyone to ask again.

/** What an erased agent account's handle is kept as, so that the handle stays taken (ADR-0353). */
export const handleDigest = (handle: string): string =>
  createHash("sha256").update(handle).digest("hex");

/** How many lines of the feed one statement of the rewriting reads, so that none runs long however long the feed is. */
const FEED_WINDOW = 50_000;

/**
 * For how long after an erasure whatever a request under way wrote for the member is looked
 * for again: longer than any request lasts.
 */
export const ERASURE_SETTLES_MS = 86_400_000;

/**
 * How far before the line `person.erased` a line may stand that was written while the erasure
 * ran and was not there yet when the erasure read the feed: lines are numbered when they are
 * written, and seen when their transaction ends.
 */
const FEED_TAIL = 1000;

/**
 * Every column that keeps the name of the agent an act came through, beside the column that
 * says whose act it was, on a row that stays when its member is erased (ADR-0352). The name of
 * a token or of a run is words the member typed, so it goes with them: `ERASED_AGENT` stands in
 * its place, and that the act came through an agent stays said. The feed's own column is
 * rewritten with its lines. A test holds this list to the schema.
 */
export const AGENT_LABELS: readonly (readonly [PgTable, AnyPgColumn, AnyPgColumn])[] = [
  [agentSignals, agentSignals.byId, agentSignals.agent],
  [agentInvitations, agentInvitations.createdById, agentInvitations.agent],
  [agentAccounts, agentAccounts.setById, agentAccounts.agent],
  [agentSecretAccesses, agentSecretAccesses.actorId, agentSecretAccesses.agent],
  [agentSecretApprovals, agentSecretApprovals.approvedById, agentSecretApprovals.agent],
  [agentSecretOffers, agentSecretOffers.offeredById, agentSecretOffers.agent],
  [goals, goals.createdById, goals.agent],
  [tasks, tasks.ownerId, tasks.agent],
  [runs, runs.personId, runs.agent],
  [comments, comments.authorId, comments.agent],
  [decisions, decisions.answeredById, decisions.answeredAgent],
  [decisions, decisions.outcomeById, decisions.outcomeAgent],
  [documents, documents.updatedById, documents.agent],
  [documentVersions, documentVersions.authorId, documentVersions.agent],
  [documentFiles, documentFiles.addedById, documentFiles.agent],
  [pluginRecords, pluginRecords.createdById, pluginRecords.createdAgent],
  [pluginRecords, pluginRecords.updatedById, pluginRecords.updatedAgent],
  [pluginRecordVersions, pluginRecordVersions.byId, pluginRecordVersions.agent],
  [pluginRecordFiles, pluginRecordFiles.createdById, pluginRecordFiles.agent],
  [packNotes, packNotes.authorId, packNotes.agent],
  [packNotes, packNotes.closedById, packNotes.closedAgent],
];

/** A member as the erasure left them, and when. */
export interface ErasedPerson {
  readonly person: PersonRecord;
  readonly erasedAt: Date;
  /** Whether this call erased them; `false` where they were erased already. */
  readonly now: boolean;
}

/**
 * What is kept for a member, a table at a time: rows that would go with the row itself. Safe
 * to run again, which is how what a request under way wrote for them meanwhile goes too.
 * Answers the agent accounts whose word of a writer went with it.
 */
async function forgetKept(tx: Transaction, personId: string): Promise<string[]> {
  await tx.delete(sessions).where(eq(sessions.personId, personId));
  await tx.delete(tokens).where(eq(tokens.personId, personId));
  await tx.delete(connectRequests).where(eq(connectRequests.approvedById, personId));
  await tx
    .delete(notifications)
    .where(or(eq(notifications.personId, personId), eq(notifications.aboutId, personId)));
  await tx.delete(taskFollows).where(eq(taskFollows.personId, personId));
  await tx.delete(projectMembers).where(eq(projectMembers.personId, personId));
  await tx.delete(teamMembers).where(eq(teamMembers.personId, personId));
  // How an agent account of the workspace took them as a writer at a messenger (ADR-0355): its
  // word names them by the id that messenger gives them, whatever its wake source is called.
  // It goes while the rows below still say which ids were theirs; who they are decides again.
  const heard = await tx.execute<{ person_id: string }>(sql`
    delete from ${agentWriters} w
    using ${messengerAccounts} m, ${people} p
    where m.person_id = ${personId}
      and p.id = w.person_id
      and p.workspace_id = m.workspace_id
      and w.writer = m.account
    returning w.person_id
  `);
  await tx.delete(messengerAccounts).where(eq(messengerAccounts.personId, personId));
  await tx.delete(packConnects).where(eq(packConnects.startedById, personId));
  await tx.delete(workspacePackConnects).where(eq(workspacePackConnects.startedById, personId));
  await tx.delete(pluginGrants).where(eq(pluginGrants.personId, personId));
  await tx.delete(pluginNotices).where(eq(pluginNotices.personId, personId));
  await tx.delete(pluginUploads).where(eq(pluginUploads.personId, personId));
  await tx.delete(listings).where(eq(listings.personId, personId));
  // An agent account's own: its runner and where it runs, what woke it, what it was told,
  // what it holds elsewhere, its secrets with their record and what was offered to it.
  await tx.delete(agentRunners).where(eq(agentRunners.personId, personId));
  await tx.delete(agentWakes).where(eq(agentWakes.personId, personId));
  await tx.delete(agentSignals).where(eq(agentSignals.personId, personId));
  await tx.delete(agentReports).where(eq(agentReports.personId, personId));
  await tx.delete(agentInvitations).where(eq(agentInvitations.personId, personId));
  await tx.delete(agentAccounts).where(eq(agentAccounts.personId, personId));
  await tx.delete(agentListens).where(eq(agentListens.personId, personId));
  // And how it took whom there: the ids a messenger gives other people.
  await tx.delete(agentWriters).where(eq(agentWriters.personId, personId));
  // And what it was set to run with: the names of its secrets and of what its provider keeps for it.
  await tx.delete(agentSettings).where(eq(agentSettings.personId, personId));
  await tx.delete(agentSecretOffers).where(eq(agentSecretOffers.personId, personId));
  await tx.delete(agentSecretAccesses).where(eq(agentSecretAccesses.personId, personId));
  await tx.delete(agentSecrets).where(eq(agentSecrets.personId, personId));
  return [...new Set(heard.rows.map((row) => row.person_id))];
}

/** A column by the name the database has it under, which is the schema's in snake case. */
const columnOf = (column: AnyPgColumn): ReturnType<typeof sql.identifier> =>
  sql.identifier(column.name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`));

/** A name held to what a pattern reads as nothing but itself. */
const literally = (name: string): string => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A name as the console's own messages write it after `@`: without spaces or brackets. */
const spoken = (name: string): string => name.replaceAll(/[\s[\]]+/g, "");

/**
 * What the console itself wrote to other accounts about the member (ADR-0352): a secret they
 * offered, put in a store or took out, a sign-in they approved, an account that reports to the
 * reader and failed or whose sign-in ends, what they did on the board. Those are the console's
 * words and no member's (a signal of the `board` or of the `console`, whoever's act it tells
 * of), so what they call the member by goes: `@login` and `@handle` as whole words in the text,
 * and for a message about the account itself, which says its handle bare too, the handle in the
 * text and in the key. A signal a member wrote, their own or a messenger's, is theirs and is
 * left as written.
 */
async function forgetInSignals(
  tx: Transaction,
  input: {
    readonly workspaceId: string;
    readonly login: string;
    readonly handle: string | undefined;
  },
): Promise<void> {
  const names = [input.login, ...(input.handle === undefined ? [] : [input.handle])]
    .map(spoken)
    .filter((name) => name.length > 0);
  if (names.length === 0) {
    return;
  }
  // A whole word: nothing of a name or an address before it, and nothing of one after it.
  const before = "(^|[^[:alnum:]_.@-])";
  const after = "(?![[:alnum:]_-]|\\.[[:alnum:]])";
  const either = names.map(literally).join("|");
  const called = `${before}@(${either})${after}`;
  const about = input.handle ?? input.login;
  const bare = `${before}@?(${literally(spoken(about))})${after}`;
  const put = `\\1${ERASED_LOGIN}`;
  const keys = [`agent:${about}`, `sign-in:${about}`];
  const keyed = sql`s.key in (${keys[0]}, ${keys[1]})`;
  const said = sql.join(
    names.map((name) => sql`strpos(lower(s.text), lower(${`@${name}`})) > 0`),
    sql` or `,
  );
  await tx.execute(sql`
    update ${agentSignals} as s set
      text = regexp_replace(
        case when ${keyed} then regexp_replace(s.text, ${bare}, ${put}, 'gi') else s.text end,
        ${called}, ${put}, 'gi'
      ),
      key = case when ${keyed} then split_part(s.key, ':', 1) || ':' || ${ERASED_LOGIN} else s.key end
    where s.source in ('board', 'console')
      and s.person_id in (select p.id from ${people} as p where p.workspace_id = ${input.workspaceId}::uuid)
      and (${keyed} or ${said})`);
}

/**
 * Rewrites the lines of the feed that name the member so that they name nobody (ADR-0352), from
 * the line after `after` on. The one rewriting of the feed there is: its numbers, its kinds and
 * its times stay as they were written.
 *
 * A line says whom it is about by id (`personId`, or `memberId` for a project's member;
 * `managerId`; `deciderIds`, in the order of `deciders`), and is found by that: its `login`,
 * `manager` or decider becomes `ERASED_LOGIN`, and its `handle` and an `account` at a messenger
 * are taken out. A line with no id, one of before the console said it or one about a login
 * nobody had signed in with, is found by the login, and only where `login` is given, which is
 * where no other member carries it: otherwise nothing says whose the line is, and it is left. A
 * line that says the handle is the account's whatever else it says, since a handle is never
 * given twice. A plugin command's argument that is the login or the handle, with or without
 * `@`, goes the same way. And the name of the agent the member acted through, in the line's own
 * column and in what a run's line says, becomes `ERASED_AGENT`.
 */
async function rewriteFeed(
  tx: Transaction,
  input: {
    readonly workspaceId: string;
    readonly personId: string;
    /** The login they carried, where it reads the lines that say no id; `null` reads by id alone. */
    readonly login: string | null;
    readonly handle: string | null;
    /**
     * When they were let go, where the login reads lines: a line about a listing written since
     * says a login an administrator let in after they left, which is that administrator's word
     * and stays with the listing.
     */
    readonly leftAt: Date | null;
    readonly after: number;
  },
): Promise<void> {
  const { workspaceId, personId, login, handle } = input;
  const listedSince =
    input.leftAt === null
      ? sql`false`
      : sql`(e.kind in ('person.listed', 'person.unlisted', 'person.role_changed') and e.created_at >= ${input.leftAt.toISOString()}::timestamptz)`;
  const nobody = sql`to_jsonb(${ERASED_LOGIN}::text)`;
  const names = JSON.stringify([
    ...(handle === null ? [] : [handle, `@${handle}`]),
    ...(login === null ? [] : [login, `@${login}`]),
  ]);
  const named = (value: SQL): SQL =>
    sql`lower(${value}) in (select lower(names.n) from jsonb_array_elements_text(${names}::jsonb) as names(n))`;
  // Each is `false`, never unknown, where the line does not say: an unknown would drop a key.
  const subject = sql`coalesce(
    e.data ->> 'personId' = ${personId}
    or e.data ->> 'memberId' = ${personId}
    or (
      not (e.data ? 'personId') and not (e.data ? 'memberId') and not ${listedSince}
      and (lower(e.data ->> 'login') = lower(${login}::text) or e.data ->> 'handle' = ${handle}::text)
    ), false)`;
  const manager = sql`coalesce(
    e.data ->> 'managerId' = ${personId}
    or (not (e.data ? 'managerId') and lower(e.data ->> 'manager') = lower(${login}::text)), false)`;
  const decider = (one: SQL, index: SQL): SQL => sql`coalesce(
    (e.data -> 'deciderIds' ->> (${index})::int) = ${personId}
    or (not (e.data ? 'deciderIds') and lower(${one}) = lower(${login}::text)), false)`;
  const deciders = sql`case when jsonb_typeof(e.data -> 'deciders') = 'array' then e.data -> 'deciders' else '[]'::jsonb end`;
  const args = sql`case when e.kind = 'plugin.command' and jsonb_typeof(e.data -> 'args') = 'object' then e.data -> 'args' else '{}'::jsonb end`;
  const listed = (value: SQL): SQL =>
    sql`case when jsonb_typeof(${value}) = 'array' then ${value} else '[]'::jsonb end`;
  const theirs = sql`e.actor_id = ${personId}::uuid`;
  const touched = sql`(
      ((e.data ? 'login' or e.data ? 'handle' or e.data ? 'account') and ${subject})
      or (e.data ? 'manager' and ${manager})
      or exists (
        select 1 from jsonb_array_elements_text(${deciders}) with ordinality as one(login, place)
        where ${decider(sql`one.login`, sql`one.place - 1`)}
      )
      or exists (
        select 1 from jsonb_each(${args}) as arg(key, value)
        where (jsonb_typeof(arg.value) = 'string' and ${named(sql`arg.value #>> '{}'`)})
          or exists (
            select 1 from jsonb_array_elements(${listed(sql`arg.value`)}) as item(value)
            where jsonb_typeof(item.value) = 'string' and ${named(sql`item.value #>> '{}'`)}
          )
      )
      or (${theirs} and (
        (e.agent is not null and e.agent <> ${ERASED_AGENT})
        or (e.data ? 'agent' and e.data ->> 'agent' <> ${ERASED_AGENT})
      ))
    )`;
  const rewritten = sql`(
      select coalesce(
        jsonb_object_agg(
          each.key,
          case
            when each.key = 'login' and ${subject} then ${nobody}
            when each.key = 'manager' and ${manager} then ${nobody}
            when each.key = 'agent' and ${theirs} then to_jsonb(${ERASED_AGENT}::text)
            when each.key = 'deciders' and jsonb_typeof(each.value) = 'array' then (
              select coalesce(
                jsonb_agg(
                  case when ${decider(sql`one.value #>> '{}'`, sql`one.place - 1`)}
                    then ${nobody} else one.value end
                  order by one.place
                ),
                '[]'::jsonb
              )
              from jsonb_array_elements(each.value) with ordinality as one(value, place)
            )
            when each.key = 'args' and e.kind = 'plugin.command' and jsonb_typeof(each.value) = 'object' then (
              select coalesce(
                jsonb_object_agg(
                  arg.key,
                  case
                    when jsonb_typeof(arg.value) = 'string' and ${named(sql`arg.value #>> '{}'`)}
                      then ${nobody}
                    when jsonb_typeof(arg.value) = 'array' then (
                      select coalesce(
                        jsonb_agg(
                          case when jsonb_typeof(item.value) = 'string' and ${named(sql`item.value #>> '{}'`)}
                            then ${nobody} else item.value end
                          order by item.place
                        ),
                        '[]'::jsonb
                      )
                      from jsonb_array_elements(arg.value) with ordinality as item(value, place)
                    )
                    else arg.value
                  end
                ),
                '{}'::jsonb
              )
              from jsonb_each(each.value) as arg(key, value)
            )
            else each.value
          end
        ) filter (where not (each.key in ('handle', 'account') and ${subject})),
        '{}'::jsonb
      )
      from jsonb_each(e.data) as each(key, value)
    )`;
  let from = input.after;
  for (;;) {
    // A window of the workspace's lines by their numbers, read from the index alone.
    const [edge] = await tx
      .select({ id: events.id })
      .from(events)
      .where(and(eq(events.workspaceId, workspaceId), gt(events.id, from)))
      .orderBy(asc(events.id))
      .offset(FEED_WINDOW - 1)
      .limit(1);
    const upTo = edge === undefined ? sql`` : sql`and e.id <= ${edge.id}`;
    await tx.execute(sql`
      update ${events} as e set
        data = ${rewritten},
        agent = case when ${theirs} and e.agent is not null then ${ERASED_AGENT}::text else e.agent end
      where e.workspace_id = ${workspaceId}::uuid and e.id > ${from} ${upTo} and ${touched}`);
    if (edge === undefined) {
      return;
    }
    from = edge.id;
  }
}

/** Whether a line of the feed says the login and no id, so that nothing says whose it is. */
async function feedSaysLogin(
  tx: Transaction,
  input: {
    readonly workspaceId: string;
    readonly login: string;
    readonly handle: string | null;
    readonly leftAt: Date | null;
  },
): Promise<boolean> {
  const { workspaceId, login, handle } = input;
  const names = JSON.stringify([login, `@${login}`]);
  const named = (value: SQL): SQL =>
    sql`lower(${value}) in (select lower(names.n) from jsonb_array_elements_text(${names}::jsonb) as names(n))`;
  const found = await tx.execute(
    sql`select e.id from ${events} as e where e.workspace_id = ${workspaceId}::uuid and (
        (
          not (e.data ? 'personId') and not (e.data ? 'memberId')
          and not (
            e.kind in ('person.listed', 'person.unlisted', 'person.role_changed')
            and e.created_at >= ${(input.leftAt ?? new Date(8.64e15)).toISOString()}::timestamptz
          )
          and lower(e.data ->> 'login') = lower(${login})
          and (${handle}::text is null or e.data ->> 'handle' is distinct from ${handle}::text)
        )
        or (not (e.data ? 'managerId') and lower(e.data ->> 'manager') = lower(${login}))
        or (
          not (e.data ? 'deciderIds') and exists (
            select 1 from jsonb_array_elements_text(
              case when jsonb_typeof(e.data -> 'deciders') = 'array' then e.data -> 'deciders' else '[]'::jsonb end
            ) as one(login)
            where lower(one.login) = lower(${login})
          )
        )
        or exists (
          select 1 from jsonb_each(
            case when e.kind = 'plugin.command' and jsonb_typeof(e.data -> 'args') = 'object' then e.data -> 'args' else '{}'::jsonb end
          ) as arg(key, value)
          where (jsonb_typeof(arg.value) = 'string' and ${named(sql`arg.value #>> '{}'`)})
            or exists (
              select 1 from jsonb_array_elements(
                case when jsonb_typeof(arg.value) = 'array' then arg.value else '[]'::jsonb end
              ) as item(value)
              where jsonb_typeof(item.value) = 'string' and ${named(sql`item.value #>> '{}'`)}
            )
        )
      ) limit 1`,
  );
  return found.rows.length > 0;
}

/**
 * Erases a member who is out already, and tells the board (ADR-0352). Everything that says who
 * they were is taken off their row, which stays as what their tasks, comments, reports,
 * decisions and pages are attributed to; everything kept for them goes: their sessions and past
 * sign-ins, their tokens, their memberships, what they follow, what they were told, the logins
 * let in under their name before they left, an account at a messenger, a grant they gave for
 * the Workspace's directory, and for an agent account its runner, its secrets, its signals and
 * what it listens to. The feed's own lines that named them are rewritten to name nobody
 * (`rewriteFeed`), what the console wrote of them to other accounts likewise
 * (`forgetInSignals`), the name of the agent they acted through goes from beside what they did
 * (`AGENT_LABELS`), and a comment that named them no longer says whom it named; what a text
 * says is left as written.
 *
 * A member who is in is refused (`person.still_in`): they are let go first, which is where the
 * last person who administers is kept. One erased already is answered as they stand, and
 * nothing is written. The event names who did it and, of the member, the id alone.
 *
 * Under the lock on the workspace's row, which holds every other change of its people and no
 * other write, and then the member's own row, held against every writer that asks whether they
 * are in (`stillIn`): a write for them that was under way ends before anything here is removed,
 * and one that comes after is refused.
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
  /** The accounts whose word of the member as a writer went: their runners read their words again. */
  let heard: string[] = [];
  const erased = await drizzleOf(database).transaction(async (tx): Promise<ErasedPerson> => {
    const person = await lockedPerson(tx, workspaceId, personId, "erased");
    const [held] = await tx
      .select({ erasedAt: people.erasedAt, deactivatedAt: people.deactivatedAt })
      .from(people)
      .where(eq(people.id, personId))
      .for("update");
    if (held === undefined) {
      throw new PersonError("person.not_found");
    }
    if (held.erasedAt !== null) {
      return { person, erasedAt: held.erasedAt, now: false };
    }
    if (person.status !== "deactivated") {
      throw new PersonError("person.still_in");
    }

    heard = await forgetKept(tx, personId);
    // A login that waited under the name they carried, from before they left: whoever signs in
    // with it again is let in by what lets anyone in, and by nothing kept of them. One an
    // administrator listed after they were let go is that administrator's word, and stays.
    await tx
      .delete(listings)
      .where(
        and(
          eq(listings.workspaceId, workspaceId),
          eq(listings.host, person.host),
          isNull(listings.personId),
          sql`lower(${listings.login}) = lower(${person.login})`,
          held.deactivatedAt === null ? undefined : lt(listings.createdAt, held.deactivatedAt),
        ),
      );
    await tx
      .update(workspaces)
      .set({ packKeeperId: null })
      .where(and(eq(workspaces.id, workspaceId), eq(workspaces.packKeeperId, personId)));
    await forgetDirectoryGrantOf(tx, { workspaceId, personId, actor, now });
    await forgetInSignals(tx, { workspaceId, login: person.login, handle: person.handle });

    // Two members may carry one login, since a login is the provider's to give again: a line
    // that says no id is read by the login only where nobody else carries it.
    const handle = person.handle ?? null;
    const [other] = await tx
      .select({ id: people.id })
      .from(people)
      .where(
        and(
          eq(people.workspaceId, workspaceId),
          ne(people.id, personId),
          sql`lower(${people.login}) = lower(${person.login})`,
        ),
      )
      .limit(1);
    const feedLeft =
      other !== undefined &&
      (await feedSaysLogin(tx, {
        workspaceId,
        login: person.login,
        handle,
        leftAt: held.deactivatedAt,
      }));
    await rewriteFeed(tx, {
      workspaceId,
      personId,
      login: other === undefined ? person.login : null,
      handle,
      leftAt: held.deactivatedAt,
      after: 0,
    });
    for (const [table, by, agent] of AGENT_LABELS) {
      await tx.execute(
        sql`update ${table} set ${columnOf(agent)} = ${ERASED_AGENT}::text where ${by} = ${personId}::uuid and ${agent} is not null`,
      );
    }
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
        erasedFeedLeft: feedLeft ? true : null,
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
  if (heard.length > 0) {
    // As after a word of the account's own. Apart from the erasure, which holds the member's
    // row to its end and so takes no lock a runner's own write may hold while it waits for
    // that row; a count that is not raised leaves a runner its words until it next reads them.
    await drizzleOf(database)
      .update(agentRunners)
      .set({ listens: sql`${agentRunners.listens} + 1`, updatedAt: now })
      .where(inArray(agentRunners.personId, heard));
  }
  return erased;
}

/** How an erasure stands (ADR-0352), read from the member's row and what is left of their sessions: the same whoever asks, and however often. */
export interface ErasureStanding {
  readonly erasedAt: Date;
  /** The months of the transcript that were not with the database when the sessions were removed. */
  readonly monthsAway: readonly string[];
  /** Whether lines of the feed that say their login were left as written. */
  readonly feedLeft: boolean;
  /** How many sessions of the account are still to be removed. */
  readonly sessionsLeft: number;
}

/** How the erasure of a member stands, or nothing for one who was not erased. */
export async function erasureOf(
  database: Database,
  personId: string,
): Promise<ErasureStanding | undefined> {
  const handle = drizzleOf(database);
  const [row] = await handle
    .select({
      erasedAt: people.erasedAt,
      monthsAway: people.erasedMonthsAway,
      feedLeft: people.erasedFeedLeft,
    })
    .from(people)
    .where(eq(people.id, personId))
    .limit(1);
  if (row === undefined || row.erasedAt === null) {
    return undefined;
  }
  const [left] = await handle
    .select({ count: count() })
    .from(transcriptSessions)
    .where(eq(transcriptSessions.personId, personId));
  return {
    erasedAt: row.erasedAt,
    monthsAway: [...(row.monthsAway ?? [])].sort(),
    feedLeft: row.feedLeft === true,
    sessionsLeft: left?.count ?? 0,
  };
}

/**
 * The erased members whose erasure is not finished: those with a session left, oldest first,
 * then those erased so lately that a request under way may still have written for them, `atMost`
 * of each.
 */
export async function unfinishedErasures(
  database: Database,
  input: { readonly now: Date; readonly atMost: number },
): Promise<string[]> {
  const db = drizzleOf(database);
  const oldest = (which: SQL | undefined) =>
    db
      .select({ id: people.id })
      .from(people)
      .where(and(isNotNull(people.erasedAt), which))
      .orderBy(asc(people.erasedAt), asc(people.id))
      .limit(input.atMost);
  // Those with records left first, and so many of each: an erasure that only settles, which a
  // day of them may be many of, takes no place of one whose records wait to be removed.
  const withRecords = await oldest(
    sql`exists (select 1 from ${transcriptSessions} where ${transcriptSessions.personId} = ${people.id})`,
  );
  const settling = await oldest(
    gt(people.erasedAt, new Date(input.now.getTime() - ERASURE_SETTLES_MS)),
  );
  return [...new Set([...withRecords, ...settling].map((row) => row.id))];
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
 * Finishes the erasure of a member (ADR-0352): what the first step could not do in its
 * transaction, and what a request under way wrote for them while it ran. Asked by the request
 * that erased them, for as many sessions as a request may take, and by the worker until nothing
 * is left; safe to run at once from both, and again.
 *
 * Within `ERASURE_SETTLES_MS` of the erasure, the rows kept for them are removed again and the
 * end of the feed is read again by their id, in one transaction.
 *
 * Then the transcript of an agent account: every session of it, with its events, the records of
 * its pictures, and the bytes of its long texts and pictures where nothing else of the month
 * names the same bytes, which is asked once for the whole session. A session at a time, at most
 * `atMost` of them, each in a transaction of its own under the session's lock, and the bytes
 * before the rows are let go, as a seal takes them: a store that refuses throws, that session
 * is left as it was while the others are removed, the asking throws once they are, and the next
 * one tries it again. A month's tables are written by
 * name, so that a month the console put away, detached and still in the database, is reached as
 * one that is attached is. A month whose tables are not in the database, moved elsewhere by
 * whoever keeps it, is written on the member's row in the transaction that removes the
 * session's row, the only other record of it: what the month holds of the account is theirs to
 * remove where they keep it. Nobody else's session is read or written, so every other session
 * holds to its chain as before (ADR-0090).
 */
export async function finishErasure(
  database: Database,
  blobs: BlobStore,
  input: { readonly personId: string; readonly now: Date; readonly atMost: number },
): Promise<{ readonly sessions: number }> {
  const { personId, now } = input;
  const handle = drizzleOf(database);
  const [member] = await handle
    .select({ workspaceId: people.workspaceId, erasedAt: people.erasedAt })
    .from(people)
    .where(eq(people.id, personId))
    .limit(1);
  if (member === undefined || member.erasedAt === null) {
    return { sessions: 0 };
  }
  if (now.getTime() - member.erasedAt.getTime() < ERASURE_SETTLES_MS) {
    await handle.transaction(async (tx) => {
      await forgetKept(tx, personId);
      const [line] = await tx
        .select({ id: events.id })
        .from(events)
        .where(
          and(
            eq(events.workspaceId, member.workspaceId),
            eq(events.kind, "person.erased"),
            sql`${events.data} ->> 'personId' = ${personId}`,
          ),
        )
        .orderBy(desc(events.id))
        .limit(1);
      if (line !== undefined) {
        await rewriteFeed(tx, {
          workspaceId: member.workspaceId,
          personId,
          login: null,
          handle: null,
          leftAt: null,
          after: Math.max(0, line.id - FEED_TAIL),
        });
      }
    });
  }

  const tablesOf = new Map<string, Awaited<ReturnType<typeof monthTables>>>();
  let removed = 0;
  // The sessions this asking could not remove: passed over, so that one whose bytes the store
  // refuses does not hold back the rest, and told of once every other is done.
  const refused: string[] = [];
  let refusal: unknown;
  while (removed + refused.length < input.atMost) {
    const rows = await handle
      .select({ id: transcriptSessions.id, month: transcriptSessions.month })
      .from(transcriptSessions)
      .where(
        and(
          eq(transcriptSessions.personId, personId),
          refused.length === 0 ? undefined : notInArray(transcriptSessions.id, refused),
        ),
      )
      .orderBy(asc(transcriptSessions.startedAt), asc(transcriptSessions.id))
      .limit(Math.min(50, input.atMost - removed - refused.length));
    if (rows.length === 0) {
      break;
    }
    for (const session of rows) {
      if (!tablesOf.has(session.month)) {
        tablesOf.set(session.month, await monthTables(database, session.month));
      }
      const tables = tablesOf.get(session.month);
      const done = handle.transaction(async (tx) => {
        const [held] = await tx
          .select({ id: transcriptSessions.id })
          .from(transcriptSessions)
          .where(eq(transcriptSessions.id, session.id))
          .for("update");
        if (held === undefined) {
          // Removed meanwhile, by the worker or by another asking.
          return;
        }
        if (tables === undefined) {
          await tx.execute(sql`
            update ${people} set erased_months_away = (
              select array_agg(distinct one.month order by one.month)
              from unnest(coalesce(erased_months_away, '{}'::text[]) || array[${session.month}]::text[]) as one(month)
            )
            where id = ${personId}::uuid`);
        } else {
          // The names are constants and a month checked above, never input.
          const eventsOf = sql.raw(`"transcript"."${tables.events}"`);
          const filesOf = sql.raw(`"transcript"."${tables.files}"`);
          const blobsOf = sql.raw(`"transcript"."${tables.blobs}"`);
          // The bytes this session names and no other session of the month does, asked once:
          // the same bytes may be what another session says too, and those stay.
          const alone = await tx.execute<{ sha256: string }>(sql`
            with named as (
              select text_sha256 as sha256 from ${eventsOf}
              where session_id = ${session.id}::uuid and text_sha256 is not null
              union
              select sha256 from ${filesOf} where session_id = ${session.id}::uuid
            )
            select named.sha256 from named
            where not exists (
                select 1 from ${eventsOf} as other
                where other.text_sha256 = named.sha256 and other.session_id <> ${session.id}::uuid
              )
              and not exists (
                select 1 from ${filesOf} as other
                where other.sha256 = named.sha256 and other.session_id <> ${session.id}::uuid
              )`);
          await tx.execute(sql`delete from ${eventsOf} where session_id = ${session.id}::uuid`);
          await tx.execute(sql`delete from ${filesOf} where session_id = ${session.id}::uuid`);
          const hashes = alone.rows.map((row) => row.sha256);
          // The store first, wherever it keeps them, and before the rows are let go for good:
          // a store that refuses throws, and nothing above stands. Then the month's own table
          // of bytes, which the store reaches only while the month is attached; in this order,
          // since the store deletes on a connection of its own and would wait for this one.
          for (const sha256 of hashes) {
            await blobs.remove(sha256, { transcript: session.month });
          }
          if (hashes.length > 0) {
            await tx.execute(sql`
              delete from ${blobsOf}
              where month = ${session.month}
                and sha256 in (select jsonb_array_elements_text(${JSON.stringify(hashes)}::jsonb))`);
          }
        }
        await tx.delete(transcriptSessions).where(eq(transcriptSessions.id, session.id));
      });
      try {
        await done;
        removed += 1;
      } catch (error) {
        refused.push(session.id);
        refusal ??= error;
      }
    }
  }
  if (refused.length > 0) {
    throw refusal;
  }
  return { sessions: removed };
}
