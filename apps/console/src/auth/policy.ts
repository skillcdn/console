import {
  type EventKind,
  type PeopleVisibility,
  TRANSCRIPT_CONSOLE_DAYS,
  TRANSCRIPT_READ_DAYS,
} from "@skillcdn/console/api";
import { type SQL, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import type { PersonRecord } from "../db/queries/people.js";
import {
  agentSettings,
  decisions,
  events,
  packNotes,
  people,
  pluginLinks,
  projectMembers,
  projects,
} from "../db/schema.js";
import type { OperatesDeployment } from "../ports/operators.js";
import type { CommandSession } from "./sessions.js";

// Who may see whom, and what (ADR-0035). Every decision about people and projects is made here
// and nowhere else: a query takes its condition from this module and applies it in SQL, so that
// a listing, a lookup and a reference always agree and nothing is filtered after the fact; a
// route names its guard (who is asking, with what) and asks nothing of its own. The settings a
// decision depends on are the workspace's, read on every request. What cannot be decided is
// denied. A new rule is a function here, with its row in the table test beside it.

/** The settings of the workspace a decision depends on, as its row has them. */
export interface AccessSettings {
  /** Who sees whom on the People page and in the pickers. */
  readonly peopleVisibility: PeopleVisibility;
}

/** A person in a predicate: their id, or the column of the row being read. */
export type PersonRef = string | AnyPgColumn;

/** Whether `person` is listed in the project of the `projects` row being read. */
const listedIn = (person: PersonRef): SQL =>
  sql`exists (select 1 from ${projectMembers} where ${projectMembers.projectId} = ${projects.id} and ${projectMembers.personId} = ${person})`;

/**
 * The one condition of membership, on a `projects` row: a project open to the workspace has
 * everyone of the workspace as a member, a private one those listed. Everything that asks who is
 * in a project asks this, and only this.
 */
export function memberOfProject(person: PersonRef): SQL {
  return sql`(${projects.visibility} = 'workspace' or ${listedIn(person)})`;
}

/**
 * On a `projects` row: whether `person` is a member of it by name, listed in a private project,
 * and not as everyone of the workspace is a member of an open one. What is given to the members
 * of a project is then given to those people and not to every member (ADR-0185).
 */
export function listedInPrivateProject(person: PersonRef): SQL {
  return sql`(${projects.visibility} = 'private' and ${listedIn(person)})`;
}

/**
 * Whether `person` administers the workspace: sees every project and everyone, and configures it.
 * By the role alone, a person's or an agent account's (ADR-0180): no rule here reads `kind` to
 * say what a member may do. What is kept from an agent account is kept as it would be from a
 * person, by the project it is not listed in, the role it is not given, the grant it does not
 * hold; every function here answers the same for the two, and the table test says so. The kind
 * is read where it says whom a rule is about: `supervises` is of an agent account.
 */
export function administers(person: Pick<PersonRecord, "kind" | "role">): boolean {
  return person.role === "admin";
}

/**
 * The person as a plugin acting for them stands (ADR-0072): a member, whatever they administer,
 * so that neither a mistake in matching them to an account elsewhere nor a bug in the plugin
 * carries an administrator's reach into what is done in their name.
 */
export function asActedFor(person: PersonRecord): PersonRecord {
  return administers(person) ? { ...person, role: "member" } : person;
}

/** On a `projects` row: whether `person` may see the project. An administrator sees every one. */
export function projectVisibleTo(person: PersonRecord): SQL {
  return administers(person) ? sql`true` : memberOfProject(person.id);
}

/**
 * On a `projects` row joined with a `people` row: whether that person may see the project, as
 * `projectVisibleTo` says of one asker. For a read that asks it of many people at once, the
 * stream of names of everyone whose window listens (ADR-0316).
 */
export function projectVisibleToMember(): SQL {
  return sql`(${people.role} = 'admin' or ${memberOfProject(people.id)})`;
}

/**
 * On a `projects` row: whether the project is in use, which an archived one is not (ADR-0193).
 * What is read across projects, a listing, a plate, a briefing, a telling, takes the projects
 * in use alone; one project read by its key is read archived too, since its record stays and
 * whoever could see it still does. Seeing a project and its being in use are two questions,
 * and a query asks each by its own name.
 */
export function projectInUse(): SQL {
  return sql`${projects.archivedAt} is null`;
}

/**
 * On a row that names its project in `projectId`: whether that project is in use (ADR-0193),
 * for a query that reads no `projects` row itself. A row of no project is of none archived.
 */
export function ofProjectInUse(projectId: AnyPgColumn): SQL {
  return sql`not exists (select 1 from ${projects} where ${projects.id} = ${projectId} and ${projects.archivedAt} is not null)`;
}

/**
 * Whether `person` archives a project and restores it (ADR-0193): an administrator, and nobody
 * else. Which projects a workspace has is an administrator's to shape, as making one is
 * (ADR-0045); an owner says what a project is, never whether it is among them.
 */
export function archivesProjects(person: PersonRecord): boolean {
  return administers(person);
}

/**
 * Whether `person` may work in `projectId`, which is what a worker of a task in it must
 * satisfy: an active person of the workspace who is a member of the project, or an administrator.
 * Nobody out of the workspace (ADR-0022), and nobody in a project that is archived (ADR-0193).
 * Given a column, it is one of an alias of `people`, since the condition reads `people` itself,
 * or of a row that names the person, the project too, as a task names its reviewer.
 */
export function mayWorkIn(projectId: string | AnyPgColumn, person: PersonRef): SQL {
  return sql`exists (select 1 from ${people} where ${people.id} = ${person} and ${people.status} = 'active') and exists (select 1 from ${projects} where ${projects.id} = ${projectId} and ${projectInUse()} and (${memberOfProject(person)} or exists (select 1 from ${people} where ${people.id} = ${person} and ${people.role} = 'admin')))`;
}

/**
 * Whether the people `person` sees are narrowed to those they share a project with: the
 * workspace says so, and the person is not an administrator, who sees everyone whatever it says.
 */
export function peopleNarrowedFor(person: PersonRecord, settings: AccessSettings): boolean {
  return settings.peopleVisibility === "shared_projects" && !administers(person);
}

/**
 * On a `people` row: whether `person` is above the member in the reporting line, their manager
 * or the manager of one above them. The line never loops (`updatePersonManager` sees to it), so
 * the climb ends.
 */
export function aboveInLine(person: PersonRef): SQL {
  return sql`exists (with recursive above(id) as (select ${people.managerId} union select p.manager_id from people p join above on p.id = above.id where p.manager_id is not null) select 1 from above where above.id = ${person}::uuid)`;
}

/**
 * Whether `asker` supervises `member` (ADR-0084, ADR-0180): the member is an agent account and
 * another than the asker, and the asker is an administrator or above it in the reporting line,
 * which `above` says of the line. Nobody supervises themselves: an agent account that
 * administers supervises every other agent account, as any administrator does, and has over
 * itself what every account has over itself and no more. For where the member is at hand and
 * the line was read; a query asks `supervises`.
 */
export function supervisesMember(
  asker: PersonRecord,
  member: Pick<PersonRecord, "id" | "kind">,
  above: boolean,
): boolean {
  return member.kind === "agent" && member.id !== asker.id && (administers(asker) || above);
}

/**
 * On a `people` row: whether `asker` supervises the member (ADR-0084): the member is an agent
 * account, and the asker is an administrator or above it in the reporting line. A supervisor
 * watches its sessions, tells it, stops it and starts it again, sees where it is signed in, seeds
 * its secrets and keeps its persona; nobody else does, an owner of a project it works in among
 * them. Supervision is what is added over an agent account, and takes nothing from it. It is of
 * another: an agent account that administers supervises the others and never itself (ADR-0180).
 * The line cannot name the asker above themselves, since it never loops.
 */
export function supervises(asker: PersonRecord): SQL {
  return administers(asker)
    ? sql`(${people.kind} = 'agent' and ${people.id} <> ${asker.id}::uuid)`
    : supervisesByLine(asker.id);
}

/**
 * On a `people` row: whether the member is an agent account that `person` is above in the
 * reporting line, whatever their role: whom the account answers to by name, an administrator who
 * stands nowhere in its line not among them. What the account may not do to its own line, where
 * it administers itself, is asked by this: it erases nobody of it (ADR-0352).
 */
export function supervisesByLine(person: PersonRef): SQL {
  return sql`(${people.kind} = 'agent' and ${aboveInLine(person)})`;
}

/**
 * On a `people` row joined with another of an alias of the table: whether the member is an agent
 * account that the other supervises, as `supervises` says of one asker, or is itself. Who hears
 * that an account's page changed (ADR-0316).
 */
export function supervisedBy(watcher: {
  readonly id: AnyPgColumn;
  readonly role: AnyPgColumn;
}): SQL {
  return sql`(${people.kind} = 'agent' and (${watcher.id} = ${people.id} or ${watcher.role} = 'admin' or ${aboveInLine(watcher.id)}))`;
}

/**
 * On a `people` row joined with another of an alias of the table: whether what that other gave
 * the agent account by their own hand is good now, a sign-in of its product (ADR-0387) or one of
 * the account itself for an environment (ADR-0390): they are in, another than the account, and
 * supervise it still. So nothing they gave does the work of an account that is somebody else's.
 */
export function answersFor(giver: {
  readonly id: AnyPgColumn;
  readonly status: AnyPgColumn;
  readonly role: AnyPgColumn;
}): SQL {
  return sql`(${giver.id} <> ${people.id} and ${giver.status} = 'active' and ${supervisedBy(giver)})`;
}

/**
 * On a `people` row: whether `member` reports to it, directly or below: whom an agent account
 * supervises in its line, and so may tell what to do.
 */
export function reportsTo(member: PersonRef): SQL {
  return sql`exists (with recursive chain(id) as (select p.manager_id from people p where p.id = ${member}::uuid union select p.manager_id from people p join chain on p.id = chain.id where p.manager_id is not null) select 1 from chain where chain.id = ${people.id})`;
}

/**
 * On a `people` row, an agent account's: whether its supervisors named `member` for what it may
 * not do on its own word (`costs` of its settings), and they count: not while they report to it,
 * since it would tell them what to answer.
 */
export function namedForCosts(member: PersonRef): SQL {
  return sql`(exists (select 1 from ${agentSettings} where ${agentSettings.personId} = ${people.id} and ${agentSettings.settings}->'costs' ? ${member}::text) and not ${reportsTo(member)})`;
}

/**
 * On a `people` row joined with another of an alias of the table: whether that other answers
 * what the agent account may not do on its own word, which costs money or cannot be undone
 * (ADR-0374): a supervisor of it, or a member its supervisors named for that, who is in and
 * another than the account.
 */
export function answersCostsOf(member: {
  readonly id: AnyPgColumn;
  readonly status: AnyPgColumn;
  readonly role: AnyPgColumn;
}): SQL {
  return sql`(${people.kind} = 'agent' and ${member.id} <> ${people.id} and ${member.status} = 'active' and (${supervisedBy(member)} or ${namedForCosts(member.id)}))`;
}

/**
 * Whether `asker` says whom the member `memberId` reports to (ADR-0021, ADR-0180): an
 * administrator, and never an agent account of itself. An account's manager answers for it and
 * supervises it, so an account that named its own would choose who supervises it, and take by
 * that hand what it does not take by its own: its line from whoever stood in it, and a stop its
 * supervisors set. Nobody supervises a person, who says their own manager as before. The kind
 * read here is the member's the rule is about, who is the asker.
 */
export function namesManagerOf(asker: PersonRecord, memberId: string): boolean {
  return administers(asker) && !(asker.kind === "agent" && asker.id === memberId);
}

/**
 * Whether `asker` seals an event of the transcript of the agent account `agentId` (ADR-0086,
 * ADR-0180): an administrator, of another's. A transcript is what an account's
 * supervisors read of what it did, and a seal is the one way anything leaves it: an account
 * that administers seals nothing of its own, as it supervises nothing of its own.
 */
export function sealsTranscriptOf(asker: PersonRecord, agentId: string): boolean {
  return administers(asker) && asker.id !== agentId;
}

// How many days back an event of an agent account's transcript is read by whoever reads it and
// administers nothing, and through the console at all, by an administrator (ADR-0230): declared
// in the package, whose page of what the console keeps says them to whoever is read.
export { TRANSCRIPT_CONSOLE_DAYS, TRANSCRIPT_READ_DAYS };

const DAY_MS = 86_400_000;

/**
 * The moment from which `reader`, who reads the transcript of an agent account, a supervisor of
 * it or the account itself, reads its events through the console (ADR-0230): an administrator
 * those the console received within thirty days, anyone else those within a week, so that a
 * manager named today does not read what the account did before. By the role alone, as every
 * rule here is (ADR-0180): an account that administers reads its own as far back as any
 * administrator reads it. An event is as old as the console's own clock says it is from when
 * it was received, which no runner sets.
 */
export function transcriptReadFrom(reader: PersonRecord, now: Date): Date {
  const days = administers(reader) ? TRANSCRIPT_CONSOLE_DAYS : TRANSCRIPT_READ_DAYS;
  return new Date(now.getTime() - days * DAY_MS);
}

/**
 * The moment from which `supervisor` reads an agent account's record of signals through the
 * console (ADR-0245): the transcript's window, since what a signal said is what the session it
 * woke holds, and a record open further back would read around ADR-0230. A signal its runner has
 * not delivered yet is read whatever its age: it is the account's work still, and its
 * supervisors' to see waiting. The account itself reads the whole of what it was sent.
 */
export function signalsReadFrom(supervisor: PersonRecord, now: Date): Date {
  return transcriptReadFrom(supervisor, now);
}

/** The moment before which no event of a transcript is read through the console, by anyone (ADR-0230): it is read in the database. */
export function transcriptConsoleFrom(now: Date): Date {
  return new Date(now.getTime() - TRANSCRIPT_CONSOLE_DAYS * DAY_MS);
}

/**
 * On a `people` row: whether `asker` may see the person. Everyone, unless the people are
 * narrowed: then the active people who are in a project the asker is in, the asker themselves,
 * the administrators, whom anyone may need to turn to, and the asker's own line, whom they
 * report to and whoever is below them, whatever the projects say (ADR-0084): a member knows
 * their manager, and a manager whom they answer for. A project open to the workspace has
 * everyone in it, so an asker in one sees everyone.
 */
export function personVisibleTo(asker: PersonRecord, settings: AccessSettings): SQL {
  if (!peopleNarrowedFor(asker, settings)) {
    return sql`true`;
  }
  const manager =
    asker.managerId === undefined ? sql`false` : sql`${people.id} = ${asker.managerId}`;
  return sql`(${people.status} = 'active' and (${people.id} = ${asker.id} or ${people.role} = 'admin' or ${manager} or ${aboveInLine(asker.id)} or exists (select 1 from ${projects} where ${projects.workspaceId} = ${people.workspaceId} and ${memberOfProject(asker.id)} and ${memberOfProject(people.id)})))`;
}

/**
 * On a `people` row: whether `asker` may find the person by their exact login, so as to list
 * them in a project they configure: everyone they see, and, for an owner of a project, anyone
 * active of the workspace, since an owner must be able to list someone the page does not show.
 * Of someone found so and seen by no other rule, the route answers what listing them needs and
 * nothing else (`restPersonFound`): that the login is one of the workspace, the name and the
 * picture it goes by, and whether it is a person or an agent account.
 */
export function personFindableBy(
  asker: PersonRecord,
  settings: AccessSettings,
  ownsAProject: boolean,
): SQL {
  if (!peopleNarrowedFor(asker, settings)) {
    return sql`true`;
  }
  return ownsAProject ? sql`${people.status} = 'active'` : personVisibleTo(asker, settings);
}

/**
 * Whether `asker` reads the logins let in that nobody has signed in with yet, and when the
 * organization at the git host was last read: everyone, unless the people are narrowed, since
 * both say who is in beyond the projects the asker shares.
 */
export function readsListings(asker: PersonRecord, settings: AccessSettings): boolean {
  return !peopleNarrowedFor(asker, settings);
}

/**
 * Whether `asker` reads the workspace's own events, which are about its people: who joined, who
 * was made what. Everyone, unless the people are narrowed.
 */
export function readsWorkspaceEvents(asker: PersonRecord, settings: AccessSettings): boolean {
  return !peopleNarrowedFor(asker, settings);
}

/**
 * The kinds of event of what is to become of a member who is out, which whoever administers
 * alone is told (ADR-0406), as they alone read the day on the member.
 */
export const OF_AN_ERASURE_THAT_WAITS: readonly EventKind[] = [
  "person.erasure_asked",
  "person.erasure_called_off",
];

/** On an `events` row of no project: whether `person` reads it among the workspace's own events. */
export function workspaceEventReadableBy(person: PersonRecord): SQL {
  if (administers(person)) {
    return sql`true`;
  }
  return sql`${events.kind} not in (${sql.join(
    OF_AN_ERASURE_THAT_WAITS.map((kind) => sql`${kind}`),
    sql`, `,
  )})`;
}

/**
 * The kinds of event that are the console's own word of a plugin and name nobody: that
 * something of it failed, with the console's reason, that it works again, and that its records were
 * brought to a version. Every other kind a plugin leaves in no project says who did something, and what.
 */
const SAID_OF_A_PLUGIN: readonly EventKind[] = [
  "plugin.failed",
  "plugin.recovered",
  "plugin.upgraded",
];

/**
 * On an `events` row a plugin caused: whether `person` reads it among that plugin's events
 * (`GET /api/v1/plugins/<key>/events`). An administrator reads every one. Anyone else reads the
 * events of a project they may see, as that project's own feed shows them, by the one condition
 * of seeing a project; and of the events that belong to no project, their own doing and what
 * the console says of the plugin with nobody in it. The rest there is another person's doing,
 * which no project has opened to the asker: a `plugin.command` names who ran it and with what
 * arguments, a grant whom a role went to, an administrative act who did it. A kind this does
 * not name is not read.
 */
export function pluginEventReadableBy(person: PersonRecord): SQL {
  if (administers(person)) {
    return sql`true`;
  }
  const saidOfThePlugin = sql`(${events.actorId} is null and ${events.kind} in (${sql.join(
    SAID_OF_A_PLUGIN.map((kind) => sql`${kind}`),
    sql`, `,
  )}))`;
  return sql`(case when ${events.projectId} is null then (${events.actorId} = ${person.id}::uuid or ${saidOfThePlugin}) else exists (select 1 from ${projects} where ${projects.id} = ${events.projectId} and ${projectVisibleTo(person)}) end)`;
}

/** On a `decisions` row: whether the decision is addressed to `person`, alone or among others (ADR-0057). */
export function decisionAddressedTo(person: PersonRef): SQL {
  return sql`(${person}::uuid = any(${decisions.deciderIds}) or ${decisions.deciderId} = ${person}::uuid)`;
}

/** On a `decisions` row: whether a plugin raised the decision (ADR-0052), which is what lets it reach past the project. */
const raisedByAPlugin = (): SQL =>
  sql`exists (select 1 from ${pluginLinks} where ${pluginLinks.targetKind} = 'decision' and ${pluginLinks.targetId} = ${decisions.id} and ${pluginLinks.recordId} is null)`;

/**
 * On a `decisions` row: whether `person` manages someone the decision is addressed to, directly
 * or up the reporting line (ADR-0068): what the nearest manager holds, everyone above holds too.
 * The line never loops (`updatePersonManager` sees to it), so the climb ends.
 */
const aboveADecider = (person: PersonRef): SQL =>
  sql`exists (with recursive above(id) as (select ${people.managerId} from ${people} where ${people.id} = any(${decisions.deciderIds}) and ${people.managerId} is not null union select p.manager_id from people p join above on p.id = above.id where p.manager_id is not null) select 1 from above where above.id = ${person}::uuid)`;

/**
 * On a `decisions` row: whether `person` is a member of the decision's project, as
 * `memberOfProject` has it: everyone for a project open to the workspace, those listed for a
 * private one.
 */
const memberOfDecisionProject = (person: PersonRef): SQL =>
  sql`exists (select 1 from ${projects} where ${projects.id} = ${decisions.projectId} and ${memberOfProject(person)})`;

/**
 * On a `decisions` row: whether the decision may reach `person` past what its project shows them
 * (ADR-0077). A plugin's reaches past its project, as ADR-0068 has it; a person's own is the
 * project's, and reaches whom it is addressed to and who raised it only while they are members of
 * the project, so that whoever leaves a private project leaves its decisions there.
 */
const stillReaches = (person: PersonRef): SQL =>
  sql`(${raisedByAPlugin()} or ${memberOfDecisionProject(person)})`;

/**
 * On a `decisions` row: whether `person` may read the decision wherever it is, in a project they
 * may see or not (ADR-0068): they raised it, it is addressed to them, or it is a plugin's and
 * addressed to someone they manage; a person's own decision only while they are a member of its
 * project (ADR-0077). And one that an agent account wrote their answer down to (`answerSaidOf`).
 * An administrator reads every one.
 */
export function decisionReachableBy(person: PersonRecord): SQL {
  if (administers(person)) {
    return sql`true`;
  }
  return sql`(${decisionTheirs(person)} or ${answerSaidOf(person)})`;
}

/**
 * On a `decisions` row: whether it reaches `person` as one of those it is between, whom it is
 * addressed to and who raised it, as `decisionReachableBy` has it. What followed is read by
 * these, and not by whom their answer alone lets in.
 */
export function decisionTheirs(person: PersonRecord): SQL {
  if (administers(person)) {
    return sql`true`;
  }
  return sql`((${decisions.raisedById} = ${person.id}::uuid or ${decisionAddressedTo(person.id)} or (${raisedByAPlugin()} and ${aboveADecider(person.id)})) and ${stillReaches(person.id)})`;
}

/**
 * On a `decisions` row: whether an agent account wrote the answer down as `person`'s (ADR-0374),
 * who still answers for it: it stands in their name, so they read what it is to, wherever it is
 * and for as long as that lasts. One they answered themselves is not this.
 */
const answerSaidOf = (person: PersonRecord): SQL =>
  sql`(${decisions.answerRelayed} and ${decisions.answeredById} = ${person.id}::uuid and exists (select 1 from ${people} where ${people.id} = ${decisions.raisedById} and (${supervises(person)} or ${namedForCosts(person.id)})))`;

/**
 * On a `decisions` row: whether what an agent account under `person` asked of itself may be told
 * them (ADR-0158): as any decision that reaches them, and where they may see its project, since
 * it is addressed to that account alone and is answered there by whoever may work in it.
 */
export function decisionToldAbove(person: PersonRecord): SQL {
  return sql`(${decisionReachableBy(person)} or exists (select 1 from ${projects} where ${projects.id} = ${decisions.projectId} and ${projectVisibleTo(person)}))`;
}

/**
 * On a `decisions` row: whether the decision is on `person`'s own plate, wherever it is
 * (ADR-0068): addressed to them, or a plugin's addressed to someone they manage, up the reporting
 * line; a person's own decision only while they are a member of its project (ADR-0077). Their
 * administration adds nothing to it; what a plugin answers for a person is held to it (ADR-0072).
 * A decision of an archived project is on nobody's plate (ADR-0193): it is read where it is,
 * and waits for nobody until the project is restored.
 */
export function decisionOnPlateOf(person: PersonRef): SQL {
  return sql`((${decisionAddressedTo(person)} or (${raisedByAPlugin()} and ${aboveADecider(person)})) and ${stillReaches(person)} and ${ofProjectInUse(decisions.projectId)})`;
}

/**
 * On a `decisions` row: whether the decision is addressed to `person` and is among their own, on
 * their plate and in My decisions (ADR-0042, ADR-0068): a plugin's wherever it is; a person's own
 * while they may work in its project, a member of it or an administrator (ADR-0077). None of an
 * archived project is among them (ADR-0193), an administrator's neither.
 */
export function decisionWaitsFor(person: PersonRecord): SQL {
  return administers(person)
    ? sql`(${decisionAddressedTo(person.id)} and ${ofProjectInUse(decisions.projectId)})`
    : sql`(${decisionAddressedTo(person.id)} and ${stillReaches(person.id)} and ${ofProjectInUse(decisions.projectId)})`;
}

/** On a `decisions` row: whether `person` raised the decision and it is still theirs to read among their own, as `decisionWaitsFor` has it. */
export function decisionRaisedBy(person: PersonRecord): SQL {
  return administers(person)
    ? sql`(${decisions.raisedById} = ${person.id}::uuid and ${ofProjectInUse(decisions.projectId)})`
    : sql`(${decisions.raisedById} = ${person.id}::uuid and ${stillReaches(person.id)} and ${ofProjectInUse(decisions.projectId)})`;
}

/**
 * On a `decisions` row: whether `person` may answer the decision from outside the project
 * (ADR-0068): it is on their plate. Within the project, anyone who may work there answers, as
 * before; an administrator always.
 */
export function decisionAnswerableBy(person: PersonRecord): SQL {
  if (administers(person)) {
    return sql`true`;
  }
  return decisionOnPlateOf(person.id);
}

/** Whether `person` configures the workspace: its settings, its categories, who is in and what they are. */
export function configuresWorkspace(person: PersonRecord): boolean {
  return administers(person);
}

/** Who asks, and the command's session they ask with, where it is one. */
export interface SignedInCaller {
  readonly person: PersonRecord;
  readonly command?: Pick<CommandSession, "madeFor"> | undefined;
}

/**
 * Whether who asks signed in themselves: a browser, which their provider vouched for, or what was
 * let in from such a browser and nowhere else, a token of theirs or an account's own command. A
 * session made for an agent account by somebody else, for an environment or for the console's
 * runner (ADR-0390), acts as the account and is not its own word, whatever it was made for.
 */
export const signedInThemselves = ({ command }: SignedInCaller): boolean =>
  command === undefined || command.madeFor === null;

/**
 * Whether `person` has a member's erasure begin at once, without the seven days in which any
 * administrator calls it off (ADR-0406): whoever runs the whole console, and administers this
 * workspace. A console of one workspace is run by its administrators. In a workspace of several
 * `operates` says it of the account the person signs in with, at its provider; one who is known
 * by no account there, as an agent account made with no login, is nobody it can say it of. It is
 * theirs alone to use: whoever acts as them by a sign-in of another's making has it not.
 */
export async function erasesWithoutWaiting(
  caller: SignedInCaller,
  operates: OperatesDeployment | undefined,
  briefly?: true,
): Promise<boolean> {
  const { person } = caller;
  if (!configuresWorkspace(person) || !signedInThemselves(caller)) {
    return false;
  }
  return (
    operates === undefined ||
    (person.hostAccountId !== undefined &&
      (await operates({ provider: person.host, accountId: person.hostAccountId }, briefly)))
  );
}

/**
 * Whether `person` keeps the organization's skills (ADR-0178): reads the notes on the pack and
 * closes them. The member the workspace names for it, whatever else they are, and an
 * administrator, who stands in where it names nobody or the keeper is away.
 */
export function keepsPack(person: PersonRecord, keeperId: string | null | undefined): boolean {
  return administers(person) || (typeof keeperId === "string" && keeperId === person.id);
}

/**
 * On a `pack_notes` row: whether `person` reads the note, and may close it (ADR-0178). Their
 * own, always. An administrator, every one. The member who keeps the organization's skills,
 * every note on the organization's pack, whichever project it was left from, and a note on a
 * pack a project names for itself only where they may see that project: such a pack is the
 * project's, and its address and the paths in it are not said to whoever is not in it, a keeper
 * among them. `organizationPack` is the address a project that names none reads, as the notes
 * keep it; a note on no pack at all is on the organization's where it has none.
 */
export function packNoteReadableBy(
  person: PersonRecord,
  keeperId: string | null | undefined,
  organizationPack: string | undefined,
): SQL {
  if (administers(person)) {
    return sql`true`;
  }
  const own = sql`${packNotes.authorId} = ${person.id}`;
  if (!keepsPack(person, keeperId)) {
    return own;
  }
  const organizations =
    organizationPack === undefined
      ? sql`${packNotes.pack} is null`
      : sql`${packNotes.pack} = ${organizationPack}`;
  return sql`(${own} or ${organizations} or exists (select 1 from ${projects} where ${projects.id} = ${packNotes.projectId} and ${memberOfProject(person.id)}))`;
}

/**
 * Whether `person` configures the plugins (ADR-0049): enables and disables them, consents to
 * what they ask, binds their board, sets their settings and secrets, grants their roles. An
 * administrator's, and nobody else's; a plugin's roles themselves are decided from its grants.
 */
export function configuresPlugins(person: Pick<PersonRecord, "kind" | "role">): boolean {
  return administers(person);
}
