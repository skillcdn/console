import { createHash } from "node:crypto";
import {
  ERASED_AGENT,
  ERASED_LOGIN,
  hasLogin,
  WORKSPACE_LINES,
  type WorkspaceLine,
} from "@skillcdn/console/api";
import {
  and,
  asc,
  count,
  desc,
  eq,
  getTableName,
  gt,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  notInArray,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import type { AnyPgColumn, PgTable } from "drizzle-orm/pg-core";
import { type BlobStore, BlobStoreError } from "../../ports/blob-store.js";
import { type Database, drizzleOf, type Transaction } from "../client.js";
import {
  agentAccounts,
  agentHosted,
  agentInvitations,
  agentListens,
  agentMoves,
  agentProductLinks,
  agentProductSignIns,
  agentReports,
  agentRunners,
  agentSecretAccesses,
  agentSecretApprovals,
  agentSecretOffers,
  agentSecrets,
  agentSettings,
  agentSignalFiles,
  agentSignals,
  agentWakes,
  agentWriters,
  type CalledBy,
  comments,
  connectRequests,
  decisions,
  documentFiles,
  documents,
  documentVersions,
  type ErasureStep,
  erasures,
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
import { argumentsUnnamed, linesNaming, literally } from "./erasure-names.js";
import { settledEnd } from "./event-order.js";
import { type Actor, recordEvent } from "./events.js";
import { filesNamedStill } from "./kept-files.js";
import { forgetDirectoryGrantOf } from "./member-directories.js";
import {
  lockedPerson,
  NO_ERASURE_WAITS,
  PersonError,
  type PersonRecord,
  personColumns,
  toPerson,
} from "./people.js";
import { TAKEN_OVER } from "./runs.js";
import { monthTables } from "./transcript.js";
import { whereAnswerersMove } from "./who-answers.js";

// Erasing a member (ADR-0352, ADR-0353): what says who they were goes, and what they wrote
// stays, attributed to the row that is left. An erasure is a job of short steps, each a
// transaction of its own, that can always be asked again and always gets further. The first is
// `erasePerson`: from its commit on the member is erased, whatever becomes of the rest. The rest
// is `goOnWithErasure`, for as long as its caller has time: the request that erased them for a
// few seconds, then the worker. How far it is stands in the row of `erasures`, and nothing of it
// waits for anyone to ask again.

/** What an erased agent account's handle is kept as, so that the handle stays taken (ADR-0353). */
export const handleDigest = (handle: string): string =>
  createHash("sha256").update(handle).digest("hex");

/**
 * How long after an erasure the lines written since are read, and what is kept for the member
 * looked for once more: longer than any request lasts that was under way meanwhile.
 */
export const ERASURE_SETTLES_MS = 3_600_000;

/**
 * How much later than the erasure a message may say it was written and still be of before it: the
 * erasure tells the time and then waits for whatever writes for the member, never this long.
 */
const UNDER_WAY_MS = 60_000;

/** How much one step of an erasure takes on, so that none runs long however much there is; a test makes them small. */
export interface ErasureSizes {
  /** Lines of the feed read by one transaction. */
  readonly lines: number;
  /** Rows of any other table read, rewritten or removed by one. */
  readonly rows: number;
  /** Long texts and pictures looked up in a month of the transcript at once. */
  readonly found: number;
  /** Of those, removed from the store side by side, and then let go by one transaction. */
  readonly removed: number;
}

const SIZES: ErasureSizes = { lines: 20_000, rows: 5000, found: 1000, removed: 8 };

/**
 * Every column that keeps the name of the agent an act came through, beside the column that
 * says whose act it was, on a row that stays when its member is erased (ADR-0352). The name of
 * a token or of a run is words the member typed, so it goes with them: `ERASED_AGENT` stands in
 * its place, and that the act came through an agent stays said. The feed's own column is
 * rewritten with its lines. A test holds this list to the schema.
 */
export const AGENT_LABELS: readonly (readonly [PgTable, AnyPgColumn, AnyPgColumn])[] = [
  [people, people.eraseById, people.eraseAgent],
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

/** Whether the database ended a transaction over a lock: a deadlock it broke, or a lock not had for as long as the pool waits. */
function metALock(error: unknown): boolean {
  for (let at: unknown = error, depth = 0; depth < 4; depth += 1) {
    if (typeof at !== "object" || at === null) {
      return false;
    }
    if ("code" in at && (at.code === "40P01" || at.code === "55P03")) {
      return true;
    }
    at = "cause" in at ? at.cause : undefined;
  }
  return false;
}

/**
 * Runs a transaction of the erasure, and once more where it met another over a lock: that one is
 * through by then. Not after the signal, where there is one: whoever stops waits for one try.
 */
async function onceAgain<T>(work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (!metALock(error) || signal?.aborted === true) {
      throw error;
    }
    return await work();
  }
}

/**
 * What is kept for a member, a table at a time: rows that would go with the row itself, and few
 * enough of each for one transaction (`KEPT_IN_NUMBERS` is the rest). Safe to run again, which is
 * how what a request under way wrote for them meanwhile goes too. Answers the agent accounts
 * whose word of a writer went with it.
 */
async function forgetKept(tx: Transaction, personId: string): Promise<string[]> {
  // Their own, and of a person those they made of an account for an environment (ADR-0390).
  await tx
    .delete(sessions)
    .where(or(eq(sessions.personId, personId), eq(sessions.madeById, personId)));
  await tx.delete(tokens).where(eq(tokens.personId, personId));
  await tx.delete(connectRequests).where(eq(connectRequests.approvedById, personId));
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
  await tx.delete(pluginUploads).where(eq(pluginUploads.personId, personId));
  await tx.delete(listings).where(eq(listings.personId, personId));
  // An agent account's own: its runner and where it runs, what woke it, what it holds
  // elsewhere, its secrets and what was offered to it.
  await tx.delete(agentRunners).where(eq(agentRunners.personId, personId));
  await tx.delete(agentWakes).where(eq(agentWakes.personId, personId));
  await tx.delete(agentReports).where(eq(agentReports.personId, personId));
  await tx.delete(agentInvitations).where(eq(agentInvitations.personId, personId));
  await tx.delete(agentAccounts).where(eq(agentAccounts.personId, personId));
  await tx.delete(agentListens).where(eq(agentListens.personId, personId));
  // And how it took whom there: the ids a messenger gives other people.
  await tx.delete(agentWriters).where(eq(agentWriters.personId, personId));
  // And what it was set to run with: the names of its secrets and of what its provider keeps for it.
  await tx.delete(agentSettings).where(eq(agentSettings.personId, personId));
  // Of another account, whose supervisors named them for its costs (ADR-0374): their id, and the
  // whole word where it named nobody else. Counted as a change, so that a page that read the
  // word before does not write the id back.
  const costs = sql`${agentSettings.settings}->'costs'`;
  await tx
    .update(agentSettings)
    .set({
      settings: sql`case when jsonb_array_length(${costs}) = 1 then ${agentSettings.settings} - 'costs' else jsonb_set(${agentSettings.settings}, '{costs}', (${costs}) - ${personId}::text) end`,
      revision: sql`${agentSettings.revision} + 1`,
    })
    .where(sql`${costs} ? ${personId}::text`);
  await tx.delete(agentHosted).where(eq(agentHosted.personId, personId));
  // A move goes with whoever asked for it, as with the account it is of; but one that is made,
  // until the account was told where it works now what it brought and where that lies.
  await tx
    .delete(agentMoves)
    .where(
      or(
        eq(agentMoves.personId, personId),
        and(eq(agentMoves.askedById, personId), isNull(agentMoves.owes)),
      ),
    );
  // The sign-ins its product works with, and of a person those they linked for an account: a
  // sign-in of theirs is used for nobody once they are gone.
  await tx
    .delete(agentProductSignIns)
    .where(
      or(eq(agentProductSignIns.personId, personId), eq(agentProductSignIns.linkedById, personId)),
    );
  await tx
    .delete(agentProductLinks)
    .where(
      or(eq(agentProductLinks.personId, personId), eq(agentProductLinks.startedById, personId)),
    );
  await tx.delete(agentSecretOffers).where(eq(agentSecretOffers.personId, personId));
  await tx.delete(agentSecrets).where(eq(agentSecrets.personId, personId));
  return [...new Set(heard.rows.map((row) => row.person_id))];
}

/**
 * What is kept for a member in any number: what they were told and what they follow, and for an
 * agent account what it was sent and the record of its secrets. No page shows it once they are
 * erased, so it is removed after them, so many rows a transaction.
 */
const KEPT_IN_NUMBERS: readonly (readonly [PgTable, (personId: string) => SQL | undefined])[] = [
  [notifications, (id) => or(eq(notifications.personId, id), eq(notifications.aboutId, id))],
  [taskFollows, (id) => eq(taskFollows.personId, id)],
  [pluginNotices, (id) => eq(pluginNotices.personId, id)],
  [agentSignals, (id) => eq(agentSignals.personId, id)],
  [agentSecretAccesses, (id) => eq(agentSecretAccesses.personId, id)],
];

/** A column by the name the database has it under, which is the schema's in snake case. */
const columnOf = (column: AnyPgColumn): ReturnType<typeof sql.identifier> =>
  sql.identifier(column.name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`));

/** A name as the console's own messages write it after `@`: without spaces or brackets. */
const spoken = (name: string): string => name.replaceAll(/[\s[\]]+/g, "");

/** An erasure as its row has it, for the step that holds it. */
type Erasure = typeof erasures.$inferSelect;
/** Where a step leaves its erasure. */
type Moved = Partial<Pick<Erasure, "step" | "feedAt" | "reached" | "login" | "handle" | "called">>;

/** What the member was called by, told apart by whether the name is read as theirs or another member carries it too. */
function namesOf(at: Erasure): { readonly theirs: string[]; readonly shared: string[] } {
  const names: { readonly name: string | null; readonly shared: boolean }[] = [
    { name: at.login, shared: at.loginShared },
    { name: at.handle, shared: at.handleShared },
  ];
  const of = (shared: boolean): string[] =>
    names.flatMap((one) => (one.name !== null && one.shared === shared ? [one.name] : []));
  return { theirs: of(false), shared: of(true) };
}

/** Notes on the member's row that words of the console's were left, where `found` finds any: what the erasure answers from then on. */
async function noteLeft(tx: Transaction, at: Erasure, found: SQL): Promise<void> {
  await tx.execute(sql`
    update ${people} set erased_feed_left = true
    where id = ${at.personId}::uuid and erased_feed_left is null and exists (${found})`);
}

/** The order of an account's signals from its beginning, before any. */
const NO_SIGNAL = "00000000-0000-0000-0000-000000000000/0";

/** What stands before a name that is a whole word, and what after: nothing of a name or of an address. */
const BEFORE_NAME = "(^|[^[:alnum:]_.@-])";
const AFTER_NAME = "(?![[:alnum:]_-]|\\.[[:alnum:]])";

/**
 * What the console wrote to other accounts about the member before it kept beside a message whom
 * the message names (`names` of a signal, by which `BATCHES` finds every one since), read for
 * the names themselves (ADR-0352): a secret they offered, put in a store or took out, a sign-in
 * they approved, an account that reports to the reader and failed or whose sign-in ends, what
 * they did on the board. Those are the console's words and no member's (a signal of the `board`
 * or of the `console`, whoever's act it tells of), so what they call the member by goes: `@login`
 * and `@handle` as whole words in the text, and for a message about the account itself, which its
 * key says and which says the handle bare too, the handle in the text and in the key. A signal a
 * member wrote, their own or a messenger's, is theirs and is left as written.
 *
 * Such a message says of nobody whose name it is. One another member carries is not read as this
 * one's: `@gus` may be either's, so it is left as written and noted. A key is an account's whoever
 * else is called so, since no two accounts have one handle. And a name is theirs only in a message
 * of before they were erased: a version that kept no names and still ran beside asked first
 * whether it named a member who was, so a name in a later one is somebody's who came in since.
 */
async function forgetInSignals(tx: Transaction, at: Erasure, sizes: ErasureSizes): Promise<Moved> {
  const from = at.reached ?? NO_SIGNAL;
  const place = (reached: string): SQL => {
    const [person = "", number = ""] = reached.split("/");
    return sql`(${person}::uuid, ${Number(number)}::integer)`;
  };
  const [edge] = await tx
    .select({ personId: agentSignals.personId, number: agentSignals.number })
    .from(agentSignals)
    .where(sql`(${agentSignals.personId}, ${agentSignals.number}) > ${place(from)}`)
    .orderBy(asc(agentSignals.personId), asc(agentSignals.number))
    .offset(sizes.rows - 1)
    .limit(1);
  const upTo = edge === undefined ? undefined : `${edge.personId}/${edge.number}`;
  const here = sql`(s.person_id, s.number) > ${place(from)}
    ${upTo === undefined ? sql`` : sql`and (s.person_id, s.number) <= ${place(upTo)}`}
    and s.names is null
    and s.source in ('board', 'console')
    and s.person_id in (select p.id from ${people} as p where p.workspace_id = ${at.workspaceId}::uuid)`;
  const called = (names: readonly string[]): string =>
    `${BEFORE_NAME}@(${names.map((name) => literally(spoken(name))).join("|")})${AFTER_NAME}`;
  const says = (names: readonly string[]): SQL =>
    sql`(${sql.join(
      names.map((name) => sql`strpos(lower(s.text), lower(${`@${spoken(name)}`})) > 0`),
      sql` or `,
    )})`;
  const ofBefore = sql`s.created_at < ${new Date(at.settlesAt.getTime() - ERASURE_SETTLES_MS + UNDER_WAY_MS).toISOString()}::timestamptz`;
  const { theirs, shared } = namesOf(at);
  const put = `\\1${ERASED_LOGIN}`;
  const keyed =
    at.handle === null
      ? sql`false`
      : sql`s.key in (${`agent:${at.handle}`}, ${`sign-in:${at.handle}`})`;
  const bare =
    at.handle === null
      ? sql`s.text`
      : sql`regexp_replace(s.text, ${`${BEFORE_NAME}@?(${literally(spoken(at.handle))})${AFTER_NAME}`}, ${put}, 'gi')`;
  const own = sql`case when ${keyed} then ${bare} else s.text end`;
  await tx.execute(sql`
    update ${agentSignals} as s set
      text = ${theirs.length === 0 ? own : sql`regexp_replace(${own}, ${called(theirs)}, ${put}, 'gi')`},
      key = case when ${keyed} then split_part(s.key, ':', 1) || ':' || ${ERASED_LOGIN} else s.key end
    where ${here} and (${keyed} ${theirs.length === 0 ? sql`` : sql`or (${ofBefore} and ${says(theirs)})`})`);
  if (shared.length > 0) {
    await noteLeft(
      tx,
      at,
      sql`select 1 from ${agentSignals} as s where ${here} and ${ofBefore} and ${says(shared)} and s.text ~* ${called(shared)}`,
    );
  }
  // The last step that reads by a name: from here on nothing says what they were called.
  return upTo === undefined
    ? { step: "labels", reached: null, login: null, handle: null }
    : { reached: upTo };
}

/**
 * Rewrites the lines of the feed numbered `from` to `to` that name the member so that they name
 * nobody (ADR-0352). The one rewriting of the feed there is: its numbers, its kinds and its times
 * stay as they were written.
 *
 * A line says whom it is about by id (`personId`, or `memberId` for a project's member;
 * `managerId`; `deciderIds`, in the order of `deciders`), and is found by that: its `login`,
 * `manager` or decider becomes `ERASED_LOGIN`, and its `handle` and an `account` at a messenger
 * are taken out. A line with no id, one of before the console said it or one about a login
 * nobody had signed in with, is found by the login, and only `byName`, for the lines of before
 * they were erased, and where no other member carries it: otherwise nothing says whose the line
 * is, and it is left and noted. A line that says the handle is the account's whatever else it
 * says, since a handle is never given twice. What a plugin's command was asked with is somebody's
 * words, and is read for the names apart (`rewriteArguments`).
 *
 * The name of the agent the member acted through becomes `ERASED_AGENT`: in the line's own
 * column, where the act was theirs, and in what a line says of a run, where the run was theirs,
 * whoever ended it or took it over: the line of a run the member took from somebody names that
 * member's agent, who may still be here. And the summary the console gave a run that was taken
 * over said by which agent, until 0.9: the member's goes from the runs they took.
 */
async function rewriteLines(
  tx: Transaction,
  at: Erasure,
  range: { readonly from: number; readonly to: number; readonly byName: boolean },
): Promise<void> {
  const { workspaceId, personId } = at;
  const login = range.byName && !at.loginShared ? at.login : null;
  const handle = range.byName ? at.handle : null;
  // A line about a listing written since they were let go says a login an administrator let in
  // after they left, which is that administrator's word and stays with the listing.
  const listedSince =
    at.leftAt === null
      ? sql`false`
      : sql`(e.kind in ('person.listed', 'person.unlisted', 'person.role_changed') and e.created_at >= ${at.leftAt.toISOString()}::timestamptz)`;
  const here = sql`e.workspace_id = ${workspaceId}::uuid and e.id >= ${range.from} and e.id <= ${range.to}`;
  const nobody = sql`to_jsonb(${ERASED_LOGIN}::text)`;
  const text = sql`#>> '{}'`;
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
  const act = sql`(e.actor_id is not null and e.actor_id = ${personId}::uuid)`;
  // Whose agent a line's words name: the run's owner's, never whoever ended the run.
  const ran = sql`case when e.run_id is null then ${act} else exists (
      select 1 from ${runs} as r where r.id = e.run_id and r.person_id = ${personId}::uuid
    ) end`;
  const touched = sql`(
      ((e.data ? 'login' or e.data ? 'handle' or e.data ? 'account') and ${subject})
      or (e.data ? 'manager' and ${manager})
      or exists (
        select 1 from jsonb_array_elements_text(${deciders}) with ordinality as one(login, place)
        where ${decider(sql`one.login`, sql`one.place - 1`)}
      )
      or (${act} and e.agent is not null and e.agent <> ${ERASED_AGENT})
      or (e.data ? 'agent' and e.data ->> 'agent' <> ${ERASED_AGENT} and ${ran})
    )`;
  const rewritten = sql`(
      select coalesce(
        jsonb_object_agg(
          each.key,
          case
            when each.key = 'login' and ${subject} then ${nobody}
            when each.key = 'manager' and ${manager} then ${nobody}
            when each.key = 'agent' and ${ran} then to_jsonb(${ERASED_AGENT}::text)
            when each.key = 'deciders' and jsonb_typeof(each.value) = 'array' then (
              select coalesce(
                jsonb_agg(
                  case when ${decider(sql`one.value ${text}`, sql`one.place - 1`)}
                    then ${nobody} else one.value end
                  order by one.place
                ),
                '[]'::jsonb
              )
              from jsonb_array_elements(each.value) with ordinality as one(value, place)
            )
            else each.value
          end
        ) filter (where not (each.key in ('handle', 'account') and ${subject})),
        '{}'::jsonb
      )
      from jsonb_each(e.data) as each(key, value)
    )`;
  await tx.execute(sql`
    update ${events} as e set
      data = ${rewritten},
      agent = case when ${act} and e.agent is not null then ${ERASED_AGENT}::text else e.agent end
    where ${here} and ${touched}`);
  await tx.execute(sql`
    update ${runs} as r set summary = ${TAKEN_OVER}
    from ${events} as e
    where ${here} and e.kind = 'run.taken_over' and ${act}
      and r.id = e.run_id and r.summary like 'Taken over by %'`);
  if (!range.byName) {
    return;
  }
  await rewriteArguments(tx, at, range);
  if (!at.loginShared) {
    return;
  }
  // What is still there under a login somebody else carries: one with no id beside it.
  const left = sql`(
      (
        not (e.data ? 'personId') and not (e.data ? 'memberId') and not ${listedSince}
        and lower(e.data ->> 'login') = lower(${at.login})
      )
      or (not (e.data ? 'managerId') and lower(e.data ->> 'manager') = lower(${at.login}))
      or (
        not (e.data ? 'deciderIds') and exists (
          select 1 from jsonb_array_elements_text(${deciders}) as one(login)
          where lower(one.login) = lower(${at.login})
        )
      )
    )`;
  await noteLeft(tx, at, sql`select 1 from ${events} as e where ${here} and ${left}`);
}

/** How many lines of commands are read at once for the names in what they were asked with. */
const COMMANDS_READ = 500;

/**
 * Takes the names the member was called by out of what plugins' commands were asked with, in the
 * lines numbered `from` to `to` (ADR-0352): the login, the handle, the address and the name they
 * were shown by, each as a whole word (`argumentsUnnamed`). Only the lines that hold the letters
 * of one are read here, a few hundred at once.
 */
async function rewriteArguments(
  tx: Transaction,
  at: Erasure,
  range: { readonly from: number; readonly to: number },
): Promise<void> {
  const called = at.called ?? [];
  if (called.length === 0) {
    return;
  }
  // As JSON spells it within a text, which is how the database answers the whole of one.
  const spelled = (name: string): string => JSON.stringify(name).slice(1, -1);
  const holds = (text: SQL, name: string): SQL =>
    sql`strpos(lower(${text}), lower(${name}::text)) > 0`;
  // A name of somebody else's with one of theirs in it, `Kim Minji` where they were `minji`.
  const others = await tx
    .select({ login: people.login, handle: people.handle, name: people.name, email: people.email })
    .from(people)
    .where(
      and(
        eq(people.workspaceId, at.workspaceId),
        ne(people.id, at.personId),
        isNull(people.erasedAt),
        sql`(${sql.join(
          called.map(({ as }) =>
            holds(
              sql`concat_ws(' ', ${people.login}, ${people.handle}, ${people.name}, ${people.email})`,
              as,
            ),
          ),
          sql` or `,
        )})`,
      ),
    );
  const same = new Set(called.map(({ as }) => as.toLowerCase()));
  const names = {
    called,
    others: others
      .flatMap(({ login, handle, name, email }) => [login, handle, name, email])
      .filter((name): name is string => name !== null && !same.has(name.toLowerCase())),
  };
  const args = sql`e.data -> 'args'`;
  let after = range.from - 1;
  let left = false;
  for (;;) {
    const { rows } = await tx.execute<{ id: string; args: Record<string, unknown> }>(sql`
      select e.id, ${args} as args from ${events} as e
      where e.workspace_id = ${at.workspaceId}::uuid and e.id > ${after} and e.id <= ${range.to}
        and e.kind = 'plugin.command' and jsonb_typeof(${args}) = 'object'
        and (${sql.join(
          called.map(({ as }) => holds(sql`(${args})::text`, spelled(as))),
          sql` or `,
        )})
      order by e.id limit ${COMMANDS_READ}`);
    const read = rows.map((row) => ({ id: Number(row.id), ...argumentsUnnamed(row.args, names) }));
    left ||= read.some((row) => row.left);
    const changed = read.filter((row) => row.changed).map(({ id, value }) => ({ id, args: value }));
    if (changed.length > 0) {
      await tx.execute(sql`
        update ${events} as e set data = jsonb_set(e.data, '{args}', said.args)
        from jsonb_to_recordset(${JSON.stringify(changed)}::jsonb) as said(id bigint, args jsonb)
        where e.id = said.id`);
    }
    const last = read.at(-1);
    if (last === undefined || read.length < COMMANDS_READ) {
      break;
    }
    after = last.id;
  }
  if (left) {
    await noteLeft(tx, at, sql`select 1`);
  }
}

/**
 * Everything the member went by, for what somebody asked of a plugin with their name in it: each
 * once, with whether another member who was not erased goes by the same, as anything. A login, a
 * handle and an address are the same in any case; the name they are shown by is a word of
 * somebody's language, and is theirs as they write it.
 */
async function calledBy(
  tx: Transaction,
  workspaceId: string,
  person: PersonRecord,
): Promise<CalledBy[]> {
  const names = new Map<string, boolean>();
  for (const name of [person.login, person.handle, person.email]) {
    if (typeof name === "string" && hasLogin(name)) {
      names.set(name.toLowerCase(), false);
    }
  }
  const shown = person.name?.trim() ?? "";
  if (shown !== "" && !names.has(shown.toLowerCase())) {
    names.set(shown, true);
  }
  if (names.size === 0) {
    return [];
  }
  const { rows } = await tx.execute<{ as: string }>(sql`
    select distinct one.name as "as"
    from jsonb_array_elements_text(${JSON.stringify([...names.keys()])}::jsonb) as one(name)
    join ${people} as p on p.workspace_id = ${workspaceId}::uuid and p.id <> ${person.id}::uuid
      and p.erased_at is null
      and lower(one.name) in (lower(p.login), lower(p.handle), lower(p.name), lower(p.email))`);
  const shared = new Set(rows.map((row) => row.as));
  return [...names].map(([as, written]) => ({ as, shared: shared.has(as), written }));
}

/** What a step is handed beside its erasure. */
interface StepInput {
  readonly now: Date;
  /** The feed's settled end, for a step that reads it. */
  readonly end: number | undefined;
  readonly sizes: ErasureSizes;
}

/**
 * The lines of before the erasure, a window of them from the newest down, since the newest are
 * what the pages show. It begins once every line numbered below `person.erased` is there for
 * good, or never will be (ADR-0125): a line is numbered when it is written and seen when its
 * transaction ends, so before that a window could be read with a line still to appear in it.
 */
async function readFeedBack(
  tx: Transaction,
  at: Erasure,
  { end, sizes }: StepInput,
): Promise<Moved | undefined> {
  if (at.feedAt > at.line && (end === undefined || end < at.line)) {
    return undefined;
  }
  const [edge] = await tx
    .select({ id: events.id })
    .from(events)
    .where(and(eq(events.workspaceId, at.workspaceId), lt(events.id, at.feedAt)))
    .orderBy(desc(events.id))
    .offset(sizes.lines - 1)
    .limit(1);
  await rewriteLines(tx, at, { from: edge?.id ?? 0, to: at.feedAt - 1, byName: true });
  return edge === undefined
    ? { step: "signals", feedAt: at.line, called: null }
    : { feedAt: edge.id };
}

/** The lines written since the erasure, by a request that had read the member before it: each says their id. */
async function readLinesSince(
  tx: Transaction,
  at: Erasure,
  { end, sizes }: StepInput,
): Promise<Moved | undefined> {
  if (end === undefined || end < at.feedAt) {
    return undefined;
  }
  const [edge] = await tx
    .select({ id: events.id })
    .from(events)
    .where(
      and(eq(events.workspaceId, at.workspaceId), gt(events.id, at.feedAt), lte(events.id, end)),
    )
    .orderBy(asc(events.id))
    .offset(sizes.lines - 1)
    .limit(1);
  const to = edge?.id ?? end;
  await rewriteLines(tx, at, { from: at.feedAt + 1, to, byName: false });
  return edge === undefined ? { step: "labels_again", feedAt: to } : { feedAt: to };
}

/** One batch of what is read by the member's id and by nothing else; answers how many rows it took. */
interface Batch {
  /** What `reached` says of it: a name, so that a list that grew between two versions skips none. */
  readonly name: string;
  readonly take: (tx: Transaction, at: Erasure, rows: number) => Promise<number>;
}

const BATCHES: readonly Batch[] = [
  ...KEPT_IN_NUMBERS.map(
    ([table, of]): Batch => ({
      name: getTableName(table),
      take: async (tx, at, rows) => {
        const gone = await tx.execute(
          sql`delete from ${table} where ctid in (select ctid from ${table} where ${of(at.personId)} limit ${rows})`,
        );
        return gone.rowCount ?? 0;
      },
    }),
  ),
  // The name of the agent they acted through, beside what they did (`AGENT_LABELS`): apart from
  // the member's own row, which another writer of these tables may hold while it waits for one.
  ...AGENT_LABELS.map(
    ([table, by, agent]): Batch => ({
      name: `${getTableName(table)}.${agent.name}`,
      take: async (tx, at, rows) => {
        const said = await tx.execute(
          sql`update ${table} set ${columnOf(agent)} = ${ERASED_AGENT}::text where ctid in (
            select ctid from ${table} where ${by} = ${at.personId}::uuid and ${agent} <> ${ERASED_AGENT} limit ${rows}
          )`,
        );
        return said.rowCount ?? 0;
      },
    }),
  ),
  // Whom a comment named is kept with what they were called by: that is taken out, and the
  // words stay as they were written.
  {
    name: `${getTableName(comments)}.mentions`,
    take: async (tx, at, rows) => {
      const said = await tx.execute(sql`
        update ${comments} as c set mentions = (
          select coalesce(jsonb_agg(one.value order by one.ordinality), '[]'::jsonb)
          from jsonb_array_elements(c.mentions) with ordinality as one(value, ordinality)
          where one.value ->> 'id' <> ${at.personId}
        )
        where c.id in (
          select o.id from ${comments} as o
          where o.workspace_id = ${at.workspaceId}::uuid
            and o.mentions @> ${JSON.stringify([{ id: at.personId }])}::jsonb
          limit ${rows}
        )`);
      return said.rowCount ?? 0;
    },
  },
  // Whom a message of the console's names is kept beside it (`names` of a signal): what they are
  // called there goes from the console's own lines, a handle that is what the message is about
  // from its key too, and then the entry itself. By the id alone, so that a name somebody else
  // carries, or carried since, is told apart; whatever is left when the hour is over goes with
  // `labels_again`. The lines of it behind `>` are somebody's words, carried as they were
  // written (ADR-0163), and stay as the comment or the note they are of does.
  {
    name: `${getTableName(agentSignals)}.names`,
    take: async (tx, at, rows) => {
      const about = sql`s.key in ('agent:' || n.called, 'sign-in:' || n.called)`;
      const said = await tx.execute(sql`
        update ${agentSignals} as s set
          text = coalesce((
            select string_agg(
              case when line.said like '>%' then line.said else regexp_replace(
                line.said,
                ${BEFORE_NAME} || case when ${about} then '@?' else '@' end
                  || regexp_replace(n.called, '([^[:alnum:]])', ${"\\\\\\1"}, 'g') || ${AFTER_NAME},
                ${`\\1${ERASED_LOGIN}`}, 'gi'
              ) end,
              chr(10) order by line.place
            )
            from unnest(string_to_array(s.text, chr(10))) with ordinality as line(said, place)
          ), ''),
          key = case when ${about} then split_part(s.key, ':', 1) || ':' || ${ERASED_LOGIN} else s.key end,
          names = (
            select coalesce(jsonb_agg(one.value order by one.ordinality), '[]'::jsonb)
            from jsonb_array_elements(s.names) with ordinality as one(value, ordinality)
            where one.value ->> 'id' <> ${at.personId}
          )
        from (
          select o.person_id, o.number, one.value ->> 'as' as called
          from ${agentSignals} as o, jsonb_array_elements(o.names) as one(value)
          where o.person_id in (select p.id from ${people} as p where p.workspace_id = ${at.workspaceId}::uuid)
            and o.names @> ${JSON.stringify([{ id: at.personId }])}::jsonb
            and one.value ->> 'id' = ${at.personId}
          limit ${rows}
        ) as n
        where s.person_id = n.person_id and s.number = n.number`);
      return said.rowCount ?? 0;
    },
  },
];

/**
 * One batch, then the next: the first of the list with rows to take ends the step, so that a
 * transaction holds the rows of one table alone, and those that find none are passed in one.
 */
async function takeBatch(
  tx: Transaction,
  at: Erasure,
  { sizes }: StepInput,
  then: ErasureStep,
): Promise<Moved> {
  const from = BATCHES.findIndex((one) => one.name === at.reached);
  for (const [index, batch] of BATCHES.entries()) {
    if (index < from) {
      continue;
    }
    const taken = await batch.take(tx, at, sizes.rows);
    const next = taken >= sizes.rows ? batch : BATCHES[index + 1];
    if (taken > 0 && next !== undefined) {
      return { reached: next.name };
    }
  }
  return { step: then, reached: null };
}

/** What each step does within its transaction, and where that leaves the erasure; nothing where it waits. */
const STEPS: Readonly<
  Record<
    ErasureStep,
    (tx: Transaction, at: Erasure, input: StepInput) => Promise<Moved | undefined>
  >
> = {
  feed: readFeedBack,
  signals: (tx, at, { sizes }) => forgetInSignals(tx, at, sizes),
  labels: (tx, at, input) => takeBatch(tx, at, input, "settling"),
  settling: async (tx, at, { now }) => {
    if (now < at.settlesAt) {
      return undefined;
    }
    await forgetKept(tx, at.personId);
    return { step: "lines_since" };
  },
  lines_since: readLinesSince,
  labels_again: (tx, at, input) => takeBatch(tx, at, input, "records"),
  records: async () => undefined,
};

/** The steps after which nothing of the member is left but what a request under way may still write. */
const UNDER_WAY: readonly ErasureStep[] = ["feed", "signals", "labels"];

/**
 * One step of an erasure in a transaction of its own, under the lock on the erasure's row and
 * nothing of the member's or of the workspace's: whoever else is at it goes on, and this one
 * stops. Answers whether there is more to do at once.
 */
async function takeStep(
  database: Database,
  input: {
    readonly personId: string;
    readonly now: Date;
    readonly sizes: ErasureSizes;
    readonly signal: AbortSignal;
  },
): Promise<boolean> {
  const { personId, now, sizes, signal } = input;
  const db = drizzleOf(database);
  const [stands] = await db
    .select({ step: erasures.step, feedAt: erasures.feedAt, line: erasures.line })
    .from(erasures)
    .where(eq(erasures.personId, personId))
    .limit(1);
  if (stands === undefined) {
    return false;
  }
  // Asked before the transaction, since it is asked of the feed's own lock: once as the lines of
  // before begin, and at each window of those since.
  const reads =
    stands.step === "lines_since" || (stands.step === "feed" && stands.feedAt > stands.line);
  const end = reads ? await settledEnd(database, "console") : undefined;
  const step = (): Promise<boolean> =>
    db.transaction(async (tx) => {
      const [at] = await tx
        .select()
        .from(erasures)
        .where(eq(erasures.personId, personId))
        .for("update", { skipLocked: true });
      const moved =
        at === undefined ? undefined : await STEPS[at.step](tx, at, { now, end, sizes });
      if (moved === undefined) {
        return false;
      }
      await tx.update(erasures).set(moved).where(eq(erasures.personId, personId));
      return true;
    });
  return await onceAgain(step, signal);
}

/**
 * Erases a member who is out already, and tells the board (ADR-0352). Everything that says who
 * they were is taken off their row, which stays as what their tasks, comments, reports,
 * decisions and pages are attributed to; and what is theirs alone goes: their sessions and past
 * sign-ins, their tokens, their memberships, the logins let in under their name before they left,
 * an account at a messenger, a grant they gave for the Workspace's directory, and for an agent
 * account its runner, its secrets and what it listens to. From this transaction on every writer
 * refuses the member and no page draws who they were. What the feed and the console's messages
 * say in words, the name of the agent they acted through beside what they did, and what is kept
 * for them in any number are the steps after it (`goOnWithErasure`), which read by the names this
 * one keeps for them alone; what a text of a member says is left as written.
 *
 * A member who is in is refused (`person.still_in`): they are let go first, which is where the
 * last administrator is kept. One erased already is answered as they stand, and
 * nothing is written. The event names who did it and, of the member, the id alone.
 *
 * Under the lock on the workspace's row, which holds every other change of its people and no
 * other write, and then the member's own row, held against every writer that asks whether they
 * are in (`stillIn`): a write for them that was under way ends before anything here is removed,
 * and one that comes after is refused. It is short, and what it would wait for is waited for
 * before it holds anything of the workspace's.
 */
export async function erasePerson(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly actor: Actor;
    readonly personId: string;
    readonly now: Date;
    readonly due?: undefined;
  },
): Promise<ErasedPerson>;
export async function erasePerson(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly actor: Actor;
    readonly personId: string;
    readonly now: Date;
    /** Said of one that waited until `now` (ADR-0406): called off meanwhile, nothing is done. */
    readonly due: true;
  },
): Promise<ErasedPerson | "called_off">;
export async function erasePerson(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly actor: Actor;
    readonly personId: string;
    readonly now: Date;
    readonly due?: true | undefined;
  },
): Promise<ErasedPerson | "called_off"> {
  const { workspaceId, actor, personId, now, due } = input;
  const db = drizzleOf(database);
  /** The accounts whose word of the member as a writer went: their runners read their words again. */
  let heard: string[] = [];
  // A write for the member that is under way is waited for here, by a statement that holds
  // nothing else: the member is out, so none begins after it but what others write to them.
  await onceAgain(() =>
    db.select({ id: people.id }).from(people).where(eq(people.id, personId)).for("update"),
  );
  const erase = async (tx: Transaction): Promise<ErasedPerson | "called_off"> => {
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
    if (due === true && (person.eraseAt === undefined || person.eraseAt > now)) {
      return "called_off";
    }
    if (person.status !== "deactivated") {
      throw new PersonError("person.still_in");
    }

    heard = await forgetKept(tx, personId);
    // The messages they were sent with go within the steps, and the bytes once nothing names them.
    const sent = await tx
      .selectDistinct({ sha256: agentSignalFiles.sha256 })
      .from(agentSignalFiles)
      .where(eq(agentSignalFiles.personId, personId));
    const files = sent.length === 0 ? null : sent.map((file) => file.sha256);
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
    // Two members may carry one name: a login is the provider's to give again, two providers
    // give theirs apart, and a handle may be somebody's login. Asked once, while the names are
    // there and nobody's changes: what the console wrote of one of them is told by an id or not
    // at all.
    const handle = person.handle ?? null;
    const said = (name: SQL | string): SQL =>
      sql`lower(regexp_replace(${name}, '[[:space:]\\[\\]]+', '', 'g'))`;
    const carried = (name: string | null): SQL<boolean> =>
      name === null
        ? sql<boolean>`false`
        : sql<boolean>`coalesce(bool_or(${said(sql`${people.login}`)} = ${said(sql`${name}::text`)} or ${said(sql`${people.handle}`)} = ${said(sql`${name}::text`)}), false)`;
    const [others] = await tx
      .select({ login: carried(person.login), handle: carried(handle) })
      .from(people)
      .where(
        and(eq(people.workspaceId, workspaceId), ne(people.id, personId), isNull(people.erasedAt)),
      );

    // What the workspace says to whoever is not in is an administrator's to write: which of it
    // holds a name of theirs is asked while their names are there, and answered to whoever
    // erases. One that a member who is in goes by too, as a login, a handle or the name they are
    // shown by, is not looked for: such a line may as well be theirs.
    const goesBy = (name: string | null): SQL<boolean> =>
      name === null
        ? sql<boolean>`false`
        : sql<boolean>`coalesce(bool_or(${said(sql`${name}::text`)} in (${said(sql`${people.login}`)}, ${said(sql`${people.handle}`)}, ${said(sql`${people.name}`)})), false)`;
    const [among] = await tx
      .select({
        login: goesBy(person.login),
        handle: goesBy(handle),
        name: goesBy(person.name ?? null),
      })
      .from(people)
      .where(
        and(
          eq(people.workspaceId, workspaceId),
          ne(people.id, personId),
          eq(people.status, "active"),
        ),
      );
    const [lines] = await tx
      .select({
        signInNote: workspaces.signInNote,
        signInLink: workspaces.signInLink,
        contact: workspaces.contact,
        policyLink: workspaces.policyLink,
      })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId));
    const names = [person.login, handle, person.name];
    const shared = [among?.login, among?.handle, among?.name];
    const linesLeft = linesNaming(
      lines ?? {},
      [...names.filter((_, at) => shared[at] !== true), person.email],
      names.filter((_, at) => shared[at] === true),
    );
    const called = await calledBy(tx, workspaceId, person);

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
        agentLineClosed: false,
        notifications: null,
        lastLoginAt: null,
        cameAt: null,
        outOfDirectoryAt: null,
        ...NO_ERASURE_WAITS,
        erasedAt: now,
        erasedHandle: handle === null ? null : handleDigest(handle),
        erasedLinesLeft: linesLeft.length === 0 ? null : linesLeft,
        updatedAt: now,
      })
      .where(eq(people.id, personId))
      .returning(personColumns(people));
    if (row === undefined) {
      throw new PersonError("person.not_found");
    }
    // Late, so that the feed's order is held for no longer than two inserts take.
    const line = await recordEvent(tx, {
      workspaceId,
      kind: "person.erased",
      actor,
      // Whoever asked for one that waited may be out by now, and did what they did.
      asked: due,
      data: { personId },
      now,
    });
    await tx.insert(erasures).values({
      personId,
      workspaceId,
      login: person.login,
      handle,
      loginShared: others?.login ?? false,
      handleShared: others?.handle ?? false,
      called,
      files,
      leftAt: held.deactivatedAt,
      line,
      step: "feed",
      feedAt: line + 1,
      settlesAt: new Date(now.getTime() + ERASURE_SETTLES_MS),
    });
    return { person: toPerson(row), erasedAt: now, now: true };
  };
  // Whoever is above them in the line stands over nobody below them from here on.
  const erased = await onceAgain(() => whereAnswerersMove(database, { workspaceId, now }, erase));
  if (heard.length > 0) {
    // As after a word of the account's own. Apart from the erasure, which holds the member's
    // row to its end and so takes no lock a runner's own write may hold while it waits for
    // that row; a count that is not raised leaves a runner its words until it next reads them,
    // which is no reason to say that the member was not erased.
    await onceAgain(() =>
      db
        .update(agentRunners)
        .set({ listens: sql`${agentRunners.listens} + 1`, updatedAt: now })
        .where(inArray(agentRunners.personId, heard)),
    ).catch(() => undefined);
  }
  return erased;
}

/** How an erasure stands (ADR-0352), read from the database alone: the same whoever asks, and however often. */
export interface ErasureStanding {
  readonly erasedAt: Date;
  /** Whether a step is still to come that takes away something that was there when they were erased. */
  readonly going: boolean;
  /** The months of the transcript that were not with the database when the sessions were removed. */
  readonly monthsAway: readonly string[];
  /** Whether words of the console's that say their login or handle were left as written, since another member carries that name. */
  readonly namesLeft: boolean;
  /** The lines the workspace says to whoever is not in that held a name of theirs alone, and were not changed since. */
  readonly linesLeft: readonly WorkspaceLine[];
  /** How many sessions of the account are still to be removed. */
  readonly sessionsLeft: number;
}

/**
 * Whether anybody's erasure goes on in this workspace: something of theirs is still to be
 * removed, the bytes of an agent account's sessions in the store among it.
 */
export async function anyErasureGoing(database: Database): Promise<boolean> {
  const { rows } = await drizzleOf(database).execute<{ going: boolean }>(sql`
    select exists (
        select 1 from ${erasures}
        where ${inArray(erasures.step, [...UNDER_WAY])} or ${erasures.files} is not null
      )
      or exists (
        select 1 from ${transcriptSessions}
        join ${people} on ${people.id} = ${transcriptSessions.personId}
        where ${people.erasedAt} is not null
      ) as going`);
  return rows[0]?.going === true;
}

/**
 * Whether an erasure that began has anything left to do in this workspace, now or later: one that
 * waits for the requests that were under way among them. One that waits for its day (ADR-0406) has
 * not begun.
 */
export async function anyErasureLeft(database: Database): Promise<boolean> {
  const { rows } = await drizzleOf(database).execute<{ left: boolean }>(
    sql`select exists (select 1 from ${erasures}) as left`,
  );
  return rows[0]?.left === true;
}

/** How the erasure of a member stands, or nothing for one who was not erased. */
export async function erasureOf(
  database: Database,
  personId: string,
): Promise<ErasureStanding | undefined> {
  const db = drizzleOf(database);
  const [row] = await db
    .select({
      erasedAt: people.erasedAt,
      monthsAway: people.erasedMonthsAway,
      namesLeft: people.erasedFeedLeft,
      linesLeft: people.erasedLinesLeft,
      step: erasures.step,
      files: erasures.files,
    })
    .from(people)
    .leftJoin(erasures, eq(erasures.personId, people.id))
    .where(eq(people.id, personId))
    .limit(1);
  if (row === undefined || row.erasedAt === null) {
    return undefined;
  }
  const [left] = await db
    .select({ count: count() })
    .from(transcriptSessions)
    .where(eq(transcriptSessions.personId, personId));
  const sessionsLeft = left?.count ?? 0;
  return {
    erasedAt: row.erasedAt,
    going:
      sessionsLeft > 0 || row.files !== null || (row.step !== null && UNDER_WAY.includes(row.step)),
    monthsAway: [...(row.monthsAway ?? [])].sort(),
    namesLeft: row.namesLeft === true,
    linesLeft: WORKSPACE_LINES.filter((line) => row.linesLeft?.includes(line) === true),
    sessionsLeft,
  };
}

/** Whether a session of the member is left: for a statement over `erasures`. */
const recordsLeft = sql`exists (select 1 from ${transcriptSessions} where ${transcriptSessions.personId} = ${erasures.personId})`;

/**
 * Takes up the erasure that has waited longest for a pass, and says so on its row: one that has
 * something to do now, and none of `passed`. Several processes take one each.
 */
export async function nextErasure(
  database: Database,
  input: { readonly now: Date; readonly passed: readonly string[] },
): Promise<string | undefined> {
  const db = drizzleOf(database);
  return await db.transaction(async (tx) => {
    const [next] = await tx
      .select({ personId: erasures.personId })
      .from(erasures)
      .where(
        and(
          or(
            sql`${erasures.step} <> 'settling'`,
            lte(erasures.settlesAt, input.now),
            isNotNull(erasures.files),
            recordsLeft,
          ),
          input.passed.length === 0 ? undefined : notInArray(erasures.personId, [...input.passed]),
        ),
      )
      .orderBy(sql`${erasures.triedAt} asc nulls first`, asc(erasures.personId))
      .limit(1)
      .for("update", { skipLocked: true });
    if (next !== undefined) {
      await tx
        .update(erasures)
        .set({ triedAt: input.now })
        .where(eq(erasures.personId, next.personId));
    }
    return next?.personId;
  });
}

/** Waits for work until the signal: nothing where the signal came first, and what is under way ends by itself. */
async function whileThereIsTime<T>(work: Promise<T>, signal: AbortSignal): Promise<T | undefined> {
  if (signal.aborted) {
    return undefined;
  }
  let stop: () => void = () => undefined;
  const over = new Promise<undefined>((resolve) => {
    stop = () => resolve(undefined);
    signal.addEventListener("abort", stop, { once: true });
  });
  try {
    return await Promise.race([work, over]);
  } finally {
    signal.removeEventListener("abort", stop);
  }
}

/** Texts as the rows of a subquery. */
const amongst = (texts: readonly string[]): SQL =>
  sql`(select jsonb_array_elements_text(${JSON.stringify(texts)}::jsonb))`;

/**
 * Removes the transcript of an erased agent account, a month at a time, the oldest first: the
 * bytes of its long texts and pictures where no other account's session of the month names the
 * same bytes, then its events, the records of its pictures and its sessions' rows. The bytes are
 * asked for with no transaction open, and what named them is let go once they are gone, a few at
 * a time: what was removed stays removed however the asking ends, and the next begins with what
 * is left. It ends with the signal, and with a store that is `unavailable`, which would be asked
 * in vain once a text. Bytes a store that is there refuses to remove are passed over with what
 * names them and hold nothing else back. Either is answered, and the next asking tries again.
 *
 * A month's tables are written by name, so that a month the console put away, detached and still
 * in the database, is reached as one that is attached is. A month whose tables are not in the
 * database, moved elsewhere by whoever keeps it, is written on the member's row in the
 * transaction that removes the sessions' rows, the only other record of it: what the month holds
 * of the account is theirs to remove where they keep it. Nobody else's session is read or
 * written, so every other session holds to its chain as before (ADR-0090).
 */
async function removeRecords(
  database: Database,
  input: {
    readonly personId: string;
    readonly blobs: () => Promise<BlobStore>;
    readonly signal: AbortSignal;
    readonly sizes: ErasureSizes;
  },
): Promise<{ readonly sessions: number; readonly refusal: unknown }> {
  const { personId, signal, sizes } = input;
  const db = drizzleOf(database);
  let removed = 0;
  let refusal: unknown;
  /** The months this asking is through with, some of whose bytes the store refused to remove, and those bytes. */
  const passed: string[] = [];
  let refused: string[] = [];
  while (!signal.aborted) {
    const [oldest] = await db
      .select({ month: transcriptSessions.month })
      .from(transcriptSessions)
      .where(
        and(
          eq(transcriptSessions.personId, personId),
          passed.length === 0 ? undefined : notInArray(transcriptSessions.month, passed),
        ),
      )
      .orderBy(asc(transcriptSessions.month))
      .limit(1);
    if (oldest === undefined) {
      break;
    }
    const { month } = oldest;
    const ofMonth = and(
      eq(transcriptSessions.personId, personId),
      eq(transcriptSessions.month, month),
    );
    const tables = await monthTables(database, month);
    if (tables === undefined) {
      removed += await onceAgain(() =>
        db.transaction(async (tx) => {
          await tx.execute(sql`
            update ${people} set erased_months_away = (
              select array_agg(distinct one.month order by one.month)
              from unnest(coalesce(erased_months_away, '{}'::text[]) || array[${month}]::text[]) as one(month)
            )
            where id = ${personId}::uuid`);
          return (await tx.delete(transcriptSessions).where(ofMonth)).rowCount ?? 0;
        }),
      );
      continue;
    }
    // The names are constants and a month checked above, never input.
    const eventsOf = sql.raw(`"transcript"."${tables.events}"`);
    const filesOf = sql.raw(`"transcript"."${tables.files}"`);
    const blobsOf = sql.raw(`"transcript"."${tables.blobs}"`);
    const mine = sql`(select s.id from ${transcriptSessions} as s where s.person_id = ${personId}::uuid and s.month = ${month})`;
    // The bytes the account's sessions name and nobody else's of the month does: the same bytes
    // may be what another account said too, and those stay.
    const alone = await db.execute<{ sha256: string }>(sql`
      with named as (
        select text_sha256 as sha256 from ${eventsOf}
        where session_id in ${mine} and text_sha256 is not null
        union
        select sha256 from ${filesOf} where session_id in ${mine}
      )
      select named.sha256 from named
      where named.sha256 not in ${amongst(refused)}
        and not exists (
          select 1 from ${eventsOf} as other
          where other.text_sha256 = named.sha256 and other.session_id not in ${mine}
        )
        and not exists (
          select 1 from ${filesOf} as other
          where other.sha256 = named.sha256 and other.session_id not in ${mine}
        )
      limit ${sizes.found}`);
    if (alone.rows.length > 0) {
      const store = await input.blobs();
      for (let at = 0; at < alone.rows.length; at += sizes.removed) {
        const some = alone.rows.slice(at, at + sizes.removed).map((row) => row.sha256);
        // The store first, wherever it keeps them, and before the rows that name them.
        const asked = await whileThereIsTime(
          Promise.allSettled(some.map((sha256) => store.remove(sha256, { transcript: month }))),
          signal,
        );
        if (asked === undefined) {
          return { sessions: removed, refusal };
        }
        const gone = some.filter((_, index) => asked[index]?.status === "fulfilled");
        refused = [...refused, ...some.filter((sha256) => !gone.includes(sha256))];
        await onceAgain(() =>
          db.transaction(async (tx) => {
            await tx.execute(
              sql`delete from ${eventsOf} where session_id in ${mine} and text_sha256 in ${amongst(gone)}`,
            );
            await tx.execute(
              sql`delete from ${filesOf} where session_id in ${mine} and sha256 in ${amongst(gone)}`,
            );
            // The month's own table of bytes, which the store reaches only while the month is attached.
            await tx.execute(
              sql`delete from ${blobsOf} where month = ${month} and sha256 in ${amongst(gone)}`,
            );
          }),
        );
        const reasons = asked.flatMap((one) => (one.status === "rejected" ? [one.reason] : []));
        const away = reasons.find(
          (one) => one instanceof BlobStoreError && one.kind === "unavailable",
        );
        refusal ??= away ?? reasons[0];
        if (away !== undefined) {
          return { sessions: removed, refusal };
        }
      }
      continue;
    }
    const rest = await db.execute(sql`
      delete from ${eventsOf} where ctid in (
        select ctid from ${eventsOf}
        where session_id in ${mine} and (text_sha256 is null or text_sha256 not in ${amongst(refused)})
        limit ${sizes.rows}
      )`);
    if ((rest.rowCount ?? 0) >= sizes.rows) {
      continue;
    }
    removed += await onceAgain(() =>
      db.transaction(async (tx) => {
        // Under the sessions' own rows, as whatever writes to one holds it: a write that was
        // under way ends first, and what it wrote goes with the few rows still there.
        await tx.execute(
          sql`select s.id from ${transcriptSessions} as s where s.id in ${mine} for update`,
        );
        await tx.execute(
          sql`delete from ${eventsOf} where session_id in ${mine} and (text_sha256 is null or text_sha256 not in ${amongst(refused)})`,
        );
        await tx.execute(
          sql`delete from ${filesOf} where session_id in ${mine} and sha256 not in ${amongst(refused)}`,
        );
        const gone = await tx.execute(sql`
          delete from ${transcriptSessions} as s
          where s.person_id = ${personId}::uuid and s.month = ${month}
            and not exists (select 1 from ${eventsOf} as e where e.session_id = s.id)
            and not exists (select 1 from ${filesOf} as f where f.session_id = s.id)`);
        return gone.rowCount ?? 0;
      }),
    );
    passed.push(month);
    refused = [];
  }
  return { sessions: removed, refusal };
}

/**
 * Removes the bytes of the files that were sent to an erased agent account, a few at a time, but
 * for those something else names: the same file in a comment, or sent to another account. The
 * erasure's row says which are left, since the messages that named them go before. Bytes that were
 * kept again within the last hour may be of a file whose row is still to be written, and wait for
 * a later pass, as those a store refuses to let go do. It ends with the signal, and with a store
 * that is `unavailable`.
 */
async function removeSentFiles(
  database: Database,
  input: {
    readonly personId: string;
    readonly now: Date;
    readonly blobs: () => Promise<BlobStore>;
    readonly signal: AbortSignal;
    readonly sizes: ErasureSizes;
  },
): Promise<unknown> {
  const { personId, now, signal, sizes } = input;
  const db = drizzleOf(database);
  const [row] = await db
    .select({ files: erasures.files })
    .from(erasures)
    .where(eq(erasures.personId, personId))
    .limit(1);
  const files = row?.files ?? [];
  const before = new Date(now.getTime() - ERASURE_SETTLES_MS);
  let refusal: unknown;
  for (let at = 0; at < files.length && !signal.aborted; at += sizes.removed) {
    const some = files.slice(at, at + sizes.removed);
    const named = await filesNamedStill(database, some, { butSentTo: personId });
    const store = await input.blobs();
    const asked = await whileThereIsTime(
      Promise.allSettled(
        some.map(async (sha256) => named.has(sha256) || (await store.letGo(sha256, before))),
      ),
      signal,
    );
    if (asked === undefined) {
      return refusal;
    }
    const gone = some.filter((_, index) => {
      const one = asked[index];
      return one?.status === "fulfilled" && one.value;
    });
    if (gone.length > 0) {
      await db.execute(sql`
        update ${erasures} set files = (
          select array_agg(file.sha256) from unnest(files) as file(sha256)
          where file.sha256 not in ${amongst(gone)}
        )
        where person_id = ${personId}::uuid`);
    }
    const reasons = asked.flatMap((one) => (one.status === "rejected" ? [one.reason] : []));
    const away = reasons.find((one) => one instanceof BlobStoreError && one.kind === "unavailable");
    refusal ??= away ?? reasons[0];
    if (away !== undefined) {
      return refusal;
    }
  }
  return refusal;
}

/**
 * Goes on with the erasure of a member until nothing is left to do or the signal comes, a step
 * at a time (ADR-0352): asked by the request that erased them, for as long as a request may
 * take, and by the worker. Safe to ask from both at once, and again. What it did stays done
 * however it ends. The signal is looked at between two steps, and one step is short.
 *
 * Answers how many sessions of an agent account went, and what kept it from getting further, if
 * anything did: a store that refused, or the database. The names in the feed, the records and
 * the files sent to an account are told apart: one that cannot go on holds no other back.
 */
export async function goOnWithErasure(
  database: Database,
  input: {
    readonly personId: string;
    readonly now: Date;
    /** Where the bytes of files are, asked for when a session has any to remove. */
    readonly blobs: () => Promise<BlobStore>;
    readonly signal: AbortSignal;
    readonly sizes?: Partial<ErasureSizes> | undefined;
  },
): Promise<{ readonly sessions: number; readonly refusal: unknown }> {
  const { personId, now, blobs, signal } = input;
  const sizes = { ...SIZES, ...input.sizes };
  const db = drizzleOf(database);
  // Never of a member who is in, whatever asks.
  const [member] = await db
    .select({ erasedAt: people.erasedAt })
    .from(people)
    .where(eq(people.id, personId))
    .limit(1);
  if (member === undefined || member.erasedAt === null) {
    return { sessions: 0, refusal: undefined };
  }
  let refusal: unknown;
  let sessions = 0;
  try {
    while (!signal.aborted && (await takeStep(database, { personId, now, sizes, signal }))) {
      // The next step.
    }
  } catch (error) {
    refusal = error;
  }
  try {
    const records = await removeRecords(database, { personId, blobs, signal, sizes });
    sessions = records.sessions;
    refusal ??= records.refusal;
  } catch (error) {
    refusal ??= error;
  }
  try {
    refusal ??= await removeSentFiles(database, { personId, now, blobs, signal, sizes });
  } catch (error) {
    refusal ??= error;
  }
  // Through: nothing says any more that the member's erasure was under way.
  await db
    .delete(erasures)
    .where(
      and(
        eq(erasures.personId, personId),
        eq(erasures.step, "records"),
        isNull(erasures.files),
        sql`not ${recordsLeft}`,
      ),
    );
  return { sessions, refusal };
}
