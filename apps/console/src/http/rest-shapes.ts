import type {
  AgentSettings,
  FirstSignIn,
  RestAgent,
  RestAgentPlace,
  RestCategory,
  RestComment,
  RestDecision,
  RestDecisionBrief,
  RestDocument,
  RestDocumentFile,
  RestDocumentSummary,
  RestEvent,
  RestGlanceGoal,
  RestGlanceTask,
  RestGoal,
  RestListing,
  RestMember,
  RestNotificationSettings,
  RestPastSession,
  RestPerson,
  RestPersonFound,
  RestPlace,
  RestProject,
  RestRules,
  RestRun,
  RestRunBrief,
  RestSession,
  RestTask,
  RestTaskBrief,
  RestTeam,
  RestToken,
  RestVersion,
  RestVersionSummary,
} from "@skillcdn/console/api";
import {
  type ChosenNotifications,
  cloudSessionAddress,
  DEFAULT_DAY_START,
  HOSTED_MACHINE,
  NOTIFICATION_DEFAULTS,
  notificationSettingsOf,
  worksInCloud,
} from "@skillcdn/console/api";
import { type DeviceFacts, deviceFactsOf } from "@skillcdn/core";
import type { PastSessionView, SessionView } from "../auth/sessions.js";
import type { RunnerRecord } from "../db/queries/agent-runners.js";
import type { AgentRecord } from "../db/queries/agents.js";
import type { CategoryRecord } from "../db/queries/categories.js";
import type { CommentRecord } from "../db/queries/comments.js";
import type { DecisionRecord } from "../db/queries/decisions.js";
import type {
  DocumentFileRecord,
  DocumentRecord,
  DocumentSummary,
  VersionRecord,
  VersionSummary,
} from "../db/queries/documents.js";
import type { EventRecord } from "../db/queries/events.js";
import type { GoalRecord } from "../db/queries/goals.js";
import { isInvited, type ListingRecord, type PersonRecord } from "../db/queries/people.js";
import type { MemberRecord, ProjectView } from "../db/queries/projects.js";
import type { RulesRecord } from "../db/queries/rules.js";
import type { RunRecord } from "../db/queries/runs.js";
import type { SessionPlace } from "../db/queries/sessions.js";
import type { GlanceTask, TaskRecord } from "../db/queries/tasks.js";
import type { TeamRecord } from "../db/queries/teams.js";
import type { TokenRecord } from "../db/queries/tokens.js";
import { restWorkOf, type WorkedSession } from "../transcript-work.js";

// What the records of the database are on the wire. The shapes are the package's; this is the
// one place they are built, so that the server and its tests agree with the schemas. Absent
// values are `null`, never missing keys.

/**
 * What a member is told of (ADR-0157): their choices over the defaults of what they are, and of
 * the projects they are told nothing of those among `seen`, by their keys. One they may no
 * longer see is named to nobody; it stays turned off all the same.
 */
export function restNotificationSettings(
  person: PersonRecord,
  chosen: ChosenNotifications | undefined,
  seen: readonly { readonly id: string; readonly key: string; readonly name: string }[],
): RestNotificationSettings {
  const member = person.kind === "agent" ? "agent" : "person";
  const settings = notificationSettingsOf(member, chosen);
  return {
    kinds: settings.kinds,
    defaults: NOTIFICATION_DEFAULTS[member],
    projectsOff: seen
      .filter((project) => settings.projectsOff.includes(project.id))
      .map((project) => ({ key: project.key, name: project.name })),
    ownAgents: settings.ownAgents,
  };
}

export function restPerson(person: PersonRecord): RestPerson {
  return {
    id: person.id,
    login: person.login,
    name: person.name ?? null,
    avatar: person.avatarUrl ?? null,
    role: person.role,
    status: person.status,
    source: person.source,
    deactivatedAt: person.deactivatedAt?.toISOString() ?? null,
    managerId: person.managerId ?? null,
    language: person.language ?? null,
    kind: person.kind,
    handle: person.handle ?? null,
    title: person.title ?? null,
    avatarParts: person.avatarParts ?? null,
    // Said only of an agent account nobody has signed in with yet (ADR-0084).
    ...(isInvited(person) ? { invited: true } : {}),
    // Said only of a member an administrator erased (ADR-0352).
    ...(person.erased === true ? { erased: true } : {}),
  };
}

/**
 * Where an agent account works and where its runner is (ADR-0391): by its settings where it runs
 * at the console, and where its last runner did and none was heard on a machine since; otherwise
 * by what its runner last said it runs. Nothing where neither says.
 */
function placeOf(
  settings: AgentSettings | undefined,
  runner: RunnerRecord | undefined,
): RestAgentPlace | undefined {
  const hosted = settings?.runs === "hosted";
  const driver =
    hosted || runner?.machine === undefined || runner.machine.os === HOSTED_MACHINE.os
      ? settings?.driver
      : (runner?.product?.driver ?? settings?.driver);
  if (driver === undefined) {
    return hosted ? { works: "machine", runner: "console", session: null } : undefined;
  }
  return {
    works: worksInCloud(driver) ? "cloud" : "machine",
    runner: hosted ? "console" : "machine",
    session:
      driver === "claude-cloud" ? (cloudSessionAddress(settings?.cloud?.session) ?? null) : null,
  };
}

/**
 * An agent account (ADR-0084): the member it is, whom it reports to where the asker may see
 * them, and how it stands (ADR-0085) once a runner has said or the console has noted. What its
 * runner said of itself, and what was chosen for it, is answered to its supervisors and to the
 * account alone (`detailed`).
 */
export function restAgent(
  agent: AgentRecord,
  runner?: RunnerRecord | undefined,
  detailed = false,
  more: {
    /** Its last session, which says what it is at (ADR-0332). */
    readonly session?: WorkedSession | undefined;
    /** What is answered of one account alone: the accounts it holds elsewhere. */
    readonly accounts?: Readonly<Record<string, string>> | undefined;
    /** What its first sign-in is held to (ADR-0126), while it waits for one at a git host. */
    readonly firstSignIn?: FirstSignIn | undefined;
    /** Whether the asker reads the room of the machine its runner is on (ADR-0293): an administrator. */
    readonly machineRoom?: boolean | undefined;
    /** What its settings say, by which it is told where it works. */
    readonly settings?: AgentSettings | undefined;
  } = {},
): RestAgent {
  const work = runner === undefined ? undefined : restWorkOf(runner, more.session);
  const place = detailed ? placeOf(more.settings, runner) : undefined;
  return {
    ...(place === undefined ? {} : { place }),
    ...(more.firstSignIn === undefined ? {} : { firstSignIn: more.firstSignIn }),
    // The hours it keeps, for whoever reads what else is chosen for it.
    ...(detailed
      ? {
          hours: {
            dayStart: runner?.dayStart ?? DEFAULT_DAY_START,
            dayEnd: runner?.dayEnd ?? null,
          },
        }
      : {}),
    ...(more.accounts === undefined ? {} : { accounts: { ...more.accounts } }),
    person: restPerson(agent.person),
    manager: agent.manager === undefined ? null : restPerson(agent.manager),
    supervised: agent.supervised,
    state:
      runner?.state === undefined || runner.stateAt === undefined
        ? null
        : {
            state: runner.state,
            reason: runner.reason ?? null,
            since: runner.stateAt.toISOString(),
            reasonAt: runner.reasonAt?.toISOString() ?? null,
            heardAt: runner.heardAt?.toISOString() ?? null,
            until: runner.stateUntil?.toISOString() ?? null,
          },
    // What it is at (ADR-0332), for whoever sees how it stands, while its runner runs it.
    ...(work === undefined ? {} : { work }),
    // What its product last said of its allowance (ADR-0156), for whoever sees how it stands.
    ...(runner?.usage === undefined || runner.usage.length === 0
      ? {}
      : { usage: runner.usage.map((window) => ({ ...window })) }),
    runner:
      runner === undefined || !detailed
        ? null
        : {
            delivered: runner.delivered,
            latest: runner.latest,
            session: runner.sessionId ?? null,
            machine: runner.machine ?? null,
            runner: runner.runner ?? null,
            product: runner.product ?? null,
            offers: runner.offers ?? null,
            running: runner.running ?? null,
            settings: { model: runner.model ?? null, effort: runner.effort ?? null },
            ...(runner.signIn === undefined ? {} : { signIn: { ...runner.signIn } }),
            ...(runner.kept === undefined ? {} : { kept: { ...runner.kept } }),
            // The account's share for whoever reads its runner, and the machine's room for an
            // administrator alone (ADR-0293): a machine holds other accounts' work too.
            ...(runner.load === undefined
              ? {}
              : {
                  load: {
                    at: runner.load.at,
                    account: runner.load.account,
                    ...(more.machineRoom === true ? { machine: runner.load.machine } : {}),
                  },
                }),
            ...(runner.sources === undefined ? {} : { sources: [...runner.sources] }),
            // The jobs its runner runs by itself (ADR-0295), for whoever reads its runner.
            ...(runner.jobs === undefined ? {} : { jobs: runner.jobs.map((job) => ({ ...job })) }),
          },
  };
}

/**
 * A member found by their exact login and seen by no other rule (ADR-0035): what listing them
 * in a project needs. Nothing an administrator keeps of them, and nothing they chose.
 */
export function restPersonFound(person: PersonRecord): RestPersonFound {
  return {
    id: person.id,
    login: person.login,
    name: person.name ?? null,
    avatar: person.avatarUrl ?? null,
    kind: person.kind,
    handle: person.handle ?? null,
    avatarParts: person.avatarParts ?? null,
  };
}

/**
 * A person with their work email: for an administrator, for the person themselves, and for a
 * plugin with `people:read:email`; everyone else reads `restPerson`, which carries none.
 */
export function restPersonWithEmail(person: PersonRecord): RestPerson {
  return { ...restPerson(person), email: person.email ?? null };
}

/** A person as an administrator reads them: with their work email, and with the day they are erased while that waits (ADR-0406). */
export function restPersonAdministered(person: PersonRecord): RestPerson {
  return {
    ...restPersonWithEmail(person),
    ...(person.eraseAt === undefined ? {} : { eraseAt: person.eraseAt.toISOString() }),
  };
}

/** A team (ADR-0073), with the members among `visible`, or every member where nobody narrows the reading. */
export function restTeam(team: TeamRecord, visible?: ReadonlySet<string>): RestTeam {
  return {
    id: team.id,
    key: team.key,
    name: team.name,
    memberIds:
      visible === undefined ? [...team.memberIds] : team.memberIds.filter((id) => visible.has(id)),
    createdAt: team.createdAt.toISOString(),
  };
}

/** A login let in that nobody has signed in with yet (ADR-0022). */
export function restListing(listing: ListingRecord): RestListing {
  return {
    id: listing.id,
    host: listing.host,
    login: listing.login,
    createdAt: listing.createdAt.toISOString(),
  };
}

/** A project as the asker sees it: with what they are in it, and what waits in it. */
export function restProject(project: ProjectView): RestProject {
  return {
    id: project.id,
    key: project.key,
    name: project.name,
    description: project.description,
    visibility: project.visibility,
    skillsAddress: project.skillsAddress ?? null,
    color: project.color ?? null,
    symbol: project.symbol ?? null,
    glyph: project.glyph ?? null,
    icon: project.icon ?? null,
    packToken:
      project.packToken === undefined ? null : { setAt: project.packToken.setAt.toISOString() },
    role: project.role,
    openDecisions: project.openDecisions,
    openRuns: project.openRuns,
    archivedAt: project.archivedAt?.toISOString() ?? null,
    createdAt: project.createdAt.toISOString(),
    updatedAt: project.updatedAt.toISOString(),
  };
}

export function restMember(member: MemberRecord): RestMember {
  return {
    person: restPerson(member.person),
    role: member.role,
    addedAt: member.addedAt.toISOString(),
    listed: member.listed,
  };
}

export function restCategory(category: CategoryRecord): RestCategory {
  return {
    key: category.key,
    name: category.name,
    color: category.color,
    createdAt: category.createdAt.toISOString(),
    updatedAt: category.updatedAt.toISOString(),
  };
}

export function restGoal(goal: GoalRecord): RestGoal {
  return {
    id: goal.id,
    title: goal.title,
    body: goal.body,
    state: goal.state,
    category: goal.category ?? null,
    startsOn: goal.startsOn ?? null,
    dueOn: goal.dueOn ?? null,
    createdBy: restPerson(goal.createdBy),
    agent: goal.agent ?? null,
    taskCounts: goal.taskCounts,
    createdAt: goal.createdAt.toISOString(),
    updatedAt: goal.updatedAt.toISOString(),
  };
}

export function restTask(task: TaskRecord): RestTask {
  return {
    id: task.id,
    number: task.number,
    title: task.title,
    body: task.body,
    state: task.state,
    priority: task.priority,
    owner: restPerson(task.owner),
    plugin: task.plugin ?? null,
    agent: task.agent ?? null,
    workers: task.workers.map(restPerson),
    reviewer: task.reviewer === undefined ? null : restPerson(task.reviewer),
    parentId: task.parentId ?? null,
    category: task.category ?? null,
    goalId: task.goalId ?? null,
    startsOn: task.startsOn ?? null,
    dueOn: task.dueOn ?? null,
    startedAt: task.startedAt?.toISOString() ?? null,
    doneAt: task.doneAt?.toISOString() ?? null,
    lastRunEndedAt: task.lastRunEndedAt?.toISOString() ?? null,
    archivedAt: task.archivedAt?.toISOString() ?? null,
    links: task.links.map((link) => ({ url: link.url, label: link.label ?? null })),
    openDecisions: task.openDecisions,
    openRuns: task.openRuns,
    createdAt: task.createdAt.toISOString(),
    updatedAt: task.updatedAt.toISOString(),
  };
}

/** A task as a project's glance shows it (ADR-0107). */
export function restGlanceTask(task: GlanceTask): RestGlanceTask {
  return {
    id: task.id,
    number: task.number,
    title: task.title,
    state: task.state,
    dueOn: task.dueOn ?? null,
    workers: task.workers.map(restPerson),
  };
}

/** A goal as a project's glance shows it (ADR-0107): without its body, with its tasks counted. */
export function restGlanceGoal(goal: GoalRecord): RestGlanceGoal {
  return {
    id: goal.id,
    title: goal.title,
    state: goal.state,
    dueOn: goal.dueOn ?? null,
    taskCounts: goal.taskCounts,
  };
}

/** A task as the plate's page asks for it (`brief=true`): everything but its body. */
export function restTaskBrief(task: TaskRecord): RestTaskBrief {
  const { body: _body, ...brief } = restTask(task);
  return brief;
}

/**
 * A run as a listing asks for it (`brief=true`): everything but its reports, counted, as the
 * query counted them where it did not read them.
 */
export function restRunBrief(run: RunRecord): RestRunBrief {
  const { reports: _reports, ...brief } = restRun(run);
  return { ...brief, reportCount: run.reportCount ?? run.reports.length };
}

/** A decision as the plate's page asks for it (`brief=true`): everything but its body. */
export function restDecisionBrief(
  decision: DecisionRecord,
  mayAnswer?: boolean | undefined,
): RestDecisionBrief {
  const { body: _body, ...brief } = restDecision(decision, mayAnswer);
  return brief;
}

/** A decision; with whether whoever reads one that is for a cost and waits answers it (`mayAnswer`), where a member reads it. */
export function restDecision(
  decision: DecisionRecord,
  mayAnswer?: boolean | undefined,
): RestDecision {
  return {
    id: decision.id,
    question: decision.question,
    body: decision.body,
    options: decision.options.map((option) => ({
      id: option.id,
      label: option.label,
      ...(option.key === undefined ? {} : { key: option.key }),
      ...(option.own === true ? { own: true as const } : {}),
    })),
    ...(decision.answer === undefined && decision.revision > 0
      ? { revision: decision.revision }
      : {}),
    ...(decision.cost === undefined
      ? {}
      : { cost: { for: decision.cost, ...(mayAnswer === undefined ? {} : { mayAnswer }) } }),
    taskId: decision.taskId ?? null,
    taskNumber: decision.taskNumber ?? null,
    raisedBy: restPerson(decision.raisedBy),
    decider: restPerson(decision.decider),
    deciders: decision.deciders.map(restPerson),
    run: decision.run === undefined ? null : { id: decision.run.id, agent: decision.run.agent },
    plugin: decision.plugin ?? null,
    answer:
      decision.answer === undefined
        ? null
        : {
            option: decision.answer.option,
            note: decision.answer.note ?? null,
            by: restPerson(decision.answer.by),
            at: decision.answer.at.toISOString(),
            agent: decision.answer.agent ?? null,
          },
    outcome: decision.outcome ?? null,
    outcomeBy: decision.outcomeBy === undefined ? null : restPerson(decision.outcomeBy),
    outcomeAgent: decision.outcomeAgent ?? null,
    outcomeAt: decision.outcomeAt?.toISOString() ?? null,
    files: decision.files.map((attached) => ({
      id: attached.id,
      file: {
        name: attached.file.name,
        size: attached.file.size,
        contentType: attached.file.contentType,
        sha256: attached.file.sha256,
      },
    })),
    createdAt: decision.createdAt.toISOString(),
    updatedAt: decision.updatedAt.toISOString(),
  };
}

export function restComment(comment: CommentRecord): RestComment {
  return {
    id: comment.id,
    taskId: comment.taskId,
    author: restPerson(comment.author),
    agent: comment.agent ?? null,
    body: comment.body,
    files: comment.files.map((attached) => ({
      id: attached.id,
      file: {
        name: attached.file.name,
        size: attached.file.size,
        contentType: attached.file.contentType,
        sha256: attached.file.sha256,
      },
    })),
    mentions: comment.mentions.map(({ member, as, at }) => ({
      id: member.id,
      login: member.login,
      handle: member.handle ?? null,
      name: member.name ?? null,
      as,
      at: [...at],
    })),
    createdAt: comment.createdAt.toISOString(),
  };
}

/** A token as its person's page lists it: never the secret, which is answered once and not kept. */
export function restToken(token: TokenRecord): RestToken {
  return {
    id: token.id,
    name: token.name,
    createdAt: token.createdAt.toISOString(),
    expiresAt: token.expiresAt?.toISOString() ?? null,
    lastUsedAt: token.lastUsedAt?.toISOString() ?? null,
    client: token.client ?? null,
  };
}

/** An address and its place as the API answers them (ADR-0241). */
export function restPlace(place: SessionPlace): RestPlace {
  return {
    address: place.address,
    country: place.country,
    region: place.region,
    city: place.city,
  };
}

/**
 * What a session's browser is, read from what it said of itself when the session began: its
 * hints first and its user agent for what they leave out, by SkillCDN's own reading, so that a
 * deployment and the console read a browser alike and no second set of rules lives here
 * (ADR-0290). A session begun before the hints were kept is read from its user agent alone.
 */
const browserOf = (session: Pick<SessionView, "userAgent" | "hints">): DeviceFacts =>
  deviceFactsOf({
    userAgent: session.userAgent ?? undefined,
    brands: session.hints.brands ?? undefined,
    mobile: session.hints.mobile ?? undefined,
    platform: session.hints.platform ?? undefined,
  });

/**
 * A session as its person sees it: the browser, its version, the system with its version, the
 * device and its model, read from what the browser said of itself, and where it was seen and
 * signed in from; never the token.
 */
export function restSession(session: SessionView): RestSession {
  const { browser, browserVersion, platform, platformVersion, device, model } = browserOf(session);
  return {
    id: session.id,
    current: session.current,
    createdAt: session.createdAt.toISOString(),
    lastSeenAt: session.lastSeenAt.toISOString(),
    expiresAt: session.expiresAt.toISOString(),
    browser,
    platform,
    address: session.address,
    kind: session.kind,
    name: session.name,
    browserVersion,
    device,
    platformVersion,
    model,
    seenFrom: restPlace(session.seen),
    signedInFrom: restPlace(session.signedIn),
    signedInWith: session.signedInWith,
  };
}

/**
 * A session that ended as its person reads it (ADR-0256): what it was, read from what the
 * browser called itself, where it signed in and was last seen, and when and how it ended; never
 * a token, which went with its end, nor what the browser called itself as it was sent.
 */
export function restPastSession(session: PastSessionView): RestPastSession {
  const { browser, browserVersion, platform, platformVersion, device, model } = browserOf(session);
  return {
    id: session.id,
    createdAt: session.createdAt.toISOString(),
    lastSeenAt: session.lastSeenAt.toISOString(),
    endedAt: session.endedAt.toISOString(),
    endedBy: session.endedBy,
    kind: session.kind,
    name: session.name,
    browser,
    browserVersion,
    platform,
    device,
    platformVersion,
    model,
    seenFrom: restPlace(session.seen),
    signedInFrom: restPlace(session.signedIn),
    signedInWith: session.signedInWith,
  };
}

export function restRun(run: RunRecord): RestRun {
  return {
    id: run.id,
    taskId: run.taskId,
    taskNumber: run.taskNumber,
    person: restPerson(run.person),
    agent: run.agent,
    status: run.status,
    startedAt: run.startedAt.toISOString(),
    endedAt: run.endedAt?.toISOString() ?? null,
    lastHeardAt: run.lastHeardAt.toISOString(),
    sessionId: run.sessionId ?? null,
    summary: run.summary ?? null,
    reports: run.reports.map((report) => ({
      id: report.id,
      body: report.body,
      createdAt: report.createdAt.toISOString(),
    })),
    artifacts: run.artifacts.map((artifact) => ({
      id: artifact.id,
      kind: artifact.kind,
      url: artifact.url ?? null,
      label: artifact.label ?? null,
      file:
        artifact.file === undefined
          ? null
          : {
              name: artifact.file.name,
              size: artifact.file.size,
              contentType: artifact.file.contentType,
              sha256: artifact.file.sha256,
            },
      createdAt: artifact.createdAt.toISOString(),
    })),
    waitingFor: run.waitingFor ?? null,
  };
}

export function restEvent(event: EventRecord): RestEvent {
  return {
    id: event.id,
    kind: event.kind,
    actor: event.actor === undefined ? null : restPerson(event.actor),
    agent: event.agent ?? null,
    projectId: event.projectId ?? null,
    taskId: event.taskId ?? null,
    decisionId: event.decisionId ?? null,
    runId: event.runId ?? null,
    documentId: event.documentId ?? null,
    goalId: event.goalId ?? null,
    plugin: event.plugin ?? null,
    via: event.via ?? null,
    data: event.data,
    createdAt: event.createdAt.toISOString(),
  };
}

export function restDocumentSummary(document: DocumentSummary): RestDocumentSummary {
  return {
    id: document.id,
    path: document.path,
    title: document.title,
    version: document.version,
    updatedBy: restPerson(document.updatedBy),
    agent: document.agent ?? null,
    plugin: document.plugin ?? null,
    archivedAt: document.archivedAt?.toISOString() ?? null,
    createdAt: document.createdAt.toISOString(),
    updatedAt: document.updatedAt.toISOString(),
  };
}

export function restDocumentFile(file: DocumentFileRecord): RestDocumentFile {
  return {
    id: file.id,
    label: file.label ?? null,
    file: {
      name: file.file.name,
      size: file.file.size,
      contentType: file.file.contentType,
      sha256: file.file.sha256,
    },
    addedBy: restPerson(file.addedBy),
    agent: file.agent ?? null,
    createdAt: file.createdAt.toISOString(),
  };
}

/** The rules that hold in a scope (ADR-0023), with the page they are written on when they are. */
export function restRules(rules: RulesRecord): RestRules {
  return {
    source: rules.source,
    body: rules.body ?? null,
    page: rules.page === undefined ? null : restDocumentSummary(rules.page),
    // At the workspace, the two parts of the whole apart (ADR-0120).
    ...(rules.own === undefined ? {} : { own: rules.own }),
    ...(rules.added === undefined
      ? {}
      : {
          added:
            rules.added === null
              ? null
              : { body: rules.added.body, page: restDocumentSummary(rules.added.page) },
        }),
  };
}

export function restDocument(document: DocumentRecord): RestDocument {
  return {
    ...restDocumentSummary(document),
    body: document.body,
    createdBy: restPerson(document.createdBy),
    links: document.links.map((link) => ({ path: link.path, title: link.title ?? null })),
    backlinks: document.backlinks.map((backlink) => ({
      kind: backlink.kind,
      id: backlink.id,
      path: backlink.path ?? null,
      number: backlink.number ?? null,
      title: backlink.title,
    })),
    files: document.files.map(restDocumentFile),
  };
}

export function restVersionSummary(version: VersionSummary): RestVersionSummary {
  return {
    number: version.number,
    title: version.title,
    author: restPerson(version.author),
    agent: version.agent ?? null,
    createdAt: version.createdAt.toISOString(),
  };
}

export function restVersion(version: VersionRecord): RestVersion {
  return { ...restVersionSummary(version), body: version.body };
}
