import { usageWindowName } from "./agent-usage.js";
import { dayOf, formatDay } from "./dates.js";
import { en, type Messages } from "./i18n/en.js";
import { noticeOfEvent, noticeWords } from "./own-notices.js";
import { wordsForPluginEnd } from "./plugin-end.js";
import { wordsForPluginProblems } from "./plugin-reason.js";
import type { RestEvent } from "./schemas.js";
import {
  type AgentState,
  type AgentStateReason,
  ERASED_AGENT,
  ERASED_LOGIN,
} from "./vocabulary.js";

// What an event of the feed says, as a sentence a person reads at a glance, in a language's
// words (ADR-0012). Apart from the component that shows the feed, which is a page's, so that
// the command says an event in the same sentence and loads nothing of a page for it.

/** The reason that says no more than the sentence of its state does, and is not said after it. */
const SAID_BY_THE_STATE: Readonly<Partial<Record<AgentState, AgentStateReason>>> = {
  refused: "model_refused",
  unheard: "no_heartbeat",
};

/** Who did what no member did, as a line names them: whoever runs the console, where the event says that it was them (ADR-0244), or the console itself. */
export const byNoMember = (event: RestEvent, words: Messages = en): string =>
  event.data.by === "operator" ? words.feed.operator : words.feed.console;

/** What an event says, without its actor: the words after the name, in the words given; a board's event a plugin caused says so (ADR-0052). */
export function describeEvent(
  event: RestEvent,
  words: Messages = en,
  moment: (instant: string) => string = (instant) => `${instant.slice(0, 16)}Z`,
): string {
  // What the console told somebody is said as it says it, and stands in no feed (ADR-0404).
  const said = noticeOfEvent(event);
  const told = said === undefined ? undefined : noticeWords(said, words, moment)?.says;
  if (told !== undefined) {
    return told;
  }
  const sentence = sentenceOf(event, words);
  return event.plugin !== null && !event.kind.startsWith("plugin.")
    ? `${sentence} ${words.feed.throughPlugin(event.plugin)}`
    : sentence;
}

function sentenceOf(event: RestEvent, words: Messages): string {
  const { data } = event;
  const { feed, vocabulary } = words;
  const task =
    data.number === undefined
      ? feed.aTask
      : `#${data.number}${data.title === undefined ? "" : ` ${data.title}`}`;
  const project = data.name ?? data.key ?? feed.aProject;
  const changed = (data.fields ?? []).map((field) => feed.field[field] ?? field);
  // A keyed secret's value is named with the key it is kept under (ADR-0111).
  const fields =
    changed.length === 0
      ? feed.something
      : `${changed.join(", ")}${data.under === undefined ? "" : ` (${data.under})`}`;
  const page = feed.thePage(data.title ?? data.path ?? "");
  const role = (value: string | undefined): string =>
    value === "admin"
      ? feed.role.admin
      : value === "owner"
        ? feed.role.owner
        : value === "member"
          ? feed.role.member
          : feed.role.other;
  // A member who was erased is named in the feed by the console's own token (ADR-0352).
  const named = (one: string): string => (one === ERASED_LOGIN ? feed.removedMember : one);
  /** The agent a run's line names, in the reader's words where it was an erased member's. */
  const through = (one: string | undefined): string =>
    one === undefined ? feed.someone : one === ERASED_AGENT ? words.people.anAgent : one;
  const login = data.login === undefined ? feed.someone : named(data.login);
  const question = data.question ?? feed.aQuestion;
  const goal = data.title ?? feed.aGoal;
  const category = data.name ?? data.key ?? feed.aCategory;
  const plugin = event.plugin ?? feed.aPlugin;
  const grantee =
    data.everyone === true
      ? feed.everyone
      : data.grantee !== undefined
        ? feed.thePlugin(data.grantee)
        : data.team !== undefined
          ? feed.theTeam(data.team)
          : data.login !== undefined
            ? named(data.login)
            : data.key !== undefined
              ? feed.membersOf(data.name ?? data.key)
              : feed.someone;
  switch (event.kind) {
    case "person.joined":
      return feed.event.personJoined();
    case "person.role_changed":
      return feed.event.roleChanged(login, role(data.role));
    case "person.listed":
      return feed.event.personListed(login);
    case "person.unlisted":
      return feed.event.personUnlisted(login);
    case "person.deactivated":
      return feed.event.personDeactivated(login);
    case "person.reactivated":
      return feed.event.personReactivated(login);
    case "person.erasure_asked":
      return feed.event.erasureAsked(
        login,
        data.until === undefined ? undefined : formatDay(dayOf(new Date(data.until)), words.tag),
      );
    case "person.erasure_called_off":
      return feed.event.erasureCalledOff(login);
    case "person.erased":
      return feed.event.personErased();
    case "person.manager_changed":
      return data.manager === null || data.manager === undefined
        ? feed.event.managerCleared(login)
        : feed.event.managerChanged(login, named(data.manager));
    case "person.email_changed":
      return data.set === true ? feed.event.emailChanged(login) : feed.event.emailCleared(login);
    case "person.updated": {
      // An account at a messenger said to be the member's, or theirs no longer (ADR-0164).
      if (data.account !== undefined && data.messenger !== undefined) {
        return data.set === true
          ? feed.event.accountLinked(login, data.messenger, data.account)
          : feed.event.accountUnlinked(login, data.messenger, data.account);
      }
      const of = (data.fields ?? []).map(
        (field) => feed.personField[field] ?? feed.field[field] ?? field,
      );
      return feed.event.personUpdated(of.length === 0 ? feed.something : of.join(", "), login);
    }
    case "agent.state_changed": {
      // The account says how it stands itself, through its runner; the console says it of an
      // account it has not heard from, and names it.
      const own = event.actor !== null && event.actor.login === data.login;
      const agent = own ? undefined : data.handle === undefined ? login : `@${data.handle}`;
      const said =
        data.state === "stopped"
          ? feed.event.agentStopped(agent)
          : data.state === "refused"
            ? feed.event.agentRefused(agent)
            : data.state === "failed"
              ? feed.event.agentFailed(agent)
              : data.state === "unheard"
                ? feed.event.agentUnheard(agent)
                : feed.event.agentRunning(agent);
      if (data.detail === undefined || data.detail === SAID_BY_THE_STATE[data.state ?? "running"]) {
        return said;
      }
      // Why, in the language's words; one the list has no word for is said as it came. A usage
      // limit says the window it stands in, where the console said which (ADR-0232).
      const reasons: Readonly<Record<string, string>> = words.agents.page.state.reasons;
      const why =
        data.detail === "usage_limit" && data.window !== undefined
          ? words.agents.page.state.usageLimitIn(usageWindowName(words.agents.usage, data.window))
          : Object.hasOwn(reasons, data.detail)
            ? reasons[data.detail]
            : data.detail;
      return `${said}: ${why}`;
    }
    case "agent.sign_in_ending": {
      // The account says it itself, through its runner (ADR-0261); the day is the end's, as the
      // moment is written.
      const own = event.actor !== null && event.actor.login === data.login;
      const agent = own ? undefined : data.handle === undefined ? login : `@${data.handle}`;
      // At the console the sign-in is one a person linked, and it may have ended (ADR-0389).
      return data.detail === "ended"
        ? feed.event.agentSignInEnded(agent)
        : feed.event.agentSignInEnding(agent, data.until?.slice(0, 10));
    }
    case "agent.move_changed": {
      // The account says itself how it stands with it; whoever asked names it (ADR-0392).
      const own = event.actor !== null && event.actor.login === data.login;
      const agent = own ? undefined : data.handle === undefined ? login : `@${data.handle}`;
      return feed.event.agentMove(
        data.detail,
        agent,
        data.name === "machine" ? "machine" : "cloud",
      );
    }
    case "team.created":
      return feed.event.teamCreated(data.team ?? feed.aTeam);
    case "team.renamed":
      return feed.event.teamRenamed(data.name ?? feed.aTeam, data.team ?? feed.aTeam);
    case "team.removed":
      return feed.event.teamRemoved(data.team ?? feed.aTeam);
    case "team.member_added":
      return feed.event.teamMemberAdded(login, data.team ?? feed.aTeam);
    case "team.member_removed":
      return feed.event.teamMemberRemoved(login, data.team ?? feed.aTeam);
    case "workspace.updated":
      return feed.event.workspaceUpdated(fields);
    case "workspace.directory_changed": {
      // How who is in is read (ADR-0242, ADR-0243): an administrator connected or let go of the
      // Workspace's directory, or the console says how a reading stands.
      const directory = data.host === "gh" ? feed.event.theOrganization : feed.event.theWorkspace;
      switch (data.directory) {
        case "connected":
          return feed.event.directoryConnected();
        case "unconnected":
          return event.actor === null
            ? feed.event.directoryUnconnected()
            : feed.event.directoryDisconnected();
        case "read":
          return feed.event.directoryRead(directory);
        default:
          // Why is the settings' to say, where an administrator acts on it.
          return data.detail === "revoked"
            ? feed.event.directoryRevoked(directory)
            : feed.event.directoryFailing(directory);
      }
    }
    case "workspace.bound_near": {
      // What the workspace holds came near what it may (ADR-0365): which, in the reader's words,
      // or by its name where a later console counts something this version does not know.
      const names: Readonly<Record<string, string>> = feed.event.bounds;
      const bound = data.bound ?? "";
      return feed.event.boundNear(Object.hasOwn(names, bound) ? (names[bound] ?? bound) : bound);
    }
    case "workspace.notes_waiting":
      // The keeper's round (ADR-0178): the feed is every member's, and says nothing of the notes.
      return feed.event.notesWaiting();
    case "project.created":
      return feed.event.projectCreated(project);
    case "project.updated":
      // Archiving and restoring are told as what they are (ADR-0193), not as a field changed.
      if (data.archived !== undefined) {
        return data.archived
          ? feed.event.projectArchived(project)
          : feed.event.projectRestored(project);
      }
      return feed.event.projectUpdated(fields, project);
    case "project.member_added":
      return feed.event.memberAdded(login, project, role(data.role));
    case "project.member_changed":
      return feed.event.memberChanged(login, role(data.role), project);
    case "project.member_removed":
      return feed.event.memberRemoved(login, project);
    case "category.created":
      return feed.event.categoryCreated(category);
    case "category.updated":
      return feed.event.categoryUpdated(fields, category);
    case "category.removed":
      return feed.event.categoryRemoved(category);
    case "goal.created":
      return feed.event.goalCreated(goal);
    case "goal.updated":
      return feed.event.goalUpdated(fields, goal);
    case "task.created":
      return feed.event.taskCreated(task);
    case "task.moved":
      return feed.event.taskMoved(
        task,
        vocabulary.state[data.from ?? "idea"],
        vocabulary.state[data.to ?? "idea"],
      );
    case "task.updated":
      return feed.event.taskUpdated(fields, task);
    case "task.commented":
      return feed.event.taskCommented(task, data.excerpt);
    case "task.archived":
      return feed.event.taskArchived(task);
    case "task.restored":
      return feed.event.taskRestored(task);
    case "decision.raised":
      return feed.event.decisionRaised(question);
    case "decision.answered":
      return data.login === undefined
        ? feed.event.decisionAnswered(question, data.option ?? "")
        : feed.event.decisionRelayed(question, data.option ?? "", login);
    case "decision.addressed":
      return feed.event.decisionAddressed(question, (data.deciders ?? []).map(named).join(", "));
    case "decision.updated":
      return feed.event.decisionUpdated(fields, data.question ?? "");
    case "run.started":
      return feed.event.runStarted(task);
    case "run.reported":
      return feed.event.runReported(task, data.excerpt);
    case "run.handed_in":
      return feed.event.runHandedIn(data.label ?? feed.something, task);
    case "run.taken_over":
      return feed.event.runTakenOver(task, through(data.agent));
    case "run.ended":
      return data.status === "finished"
        ? feed.event.runFinished(task)
        : data.status === "failed"
          ? feed.event.runFailed(task)
          : data.reason === "unheard"
            ? feed.event.runUnheard(task, through(data.agent))
            : feed.event.runAbandoned(task);
    case "document.written":
      return feed.event.documentWritten(page, data.version);
    case "document.archived":
      return feed.event.documentArchived(page);
    case "document.restored":
      return feed.event.documentRestored(page);
    case "document.file_attached":
      return feed.event.fileAttached(data.label ?? feed.aFile, page);
    case "plugin.enabled":
      return feed.event.pluginEnabled(plugin);
    case "plugin.disabled":
      return feed.event.pluginDisabled(plugin);
    case "plugin.configured":
      return data.capabilities !== undefined
        ? feed.event.pluginConsented(plugin)
        : data.source !== undefined && data.source !== "administrator"
          ? feed.event.pluginSealed(fields, plugin, data.source)
          : feed.event.pluginConfigured(fields, plugin);
    case "plugin.granted":
      return feed.event.pluginGranted(data.role ?? feed.role.other, grantee, plugin);
    case "plugin.revoked":
      return feed.event.pluginRevoked(data.role ?? feed.role.other, grantee, plugin);
    case "plugin.upgraded":
      return feed.event.pluginUpgraded(
        plugin,
        data.version === undefined ? feed.something : String(data.version),
      );
    case "plugin.command":
      return feed.event.pluginCommand(
        data.command ?? feed.something,
        plugin,
        feed.outcome[data.outcome ?? ""] ?? data.outcome ?? feed.something,
      );
    case "plugin.notified":
      return feed.event.pluginNotified(plugin, data.notice?.name ?? {});
    case "plugin.purged":
      return feed.event.pluginPurged(plugin);
    case "plugin.failed": {
      const why = data.ended === undefined ? undefined : wordsForPluginEnd(data.ended, words);
      if (why !== undefined) {
        return feed.event.pluginEnded(plugin, why, data.during);
      }
      const problem = data.problem ?? feed.something;
      const known = wordsForPluginProblems(
        { problems: (data.reasons ?? []).map(() => problem), reasons: data.reasons },
        words,
        String,
      );
      return feed.event.pluginFailed(
        plugin,
        known.length === 0
          ? problem
          : known.map(({ says, said }) => [says, ...said].join(" ")).join(" "),
      );
    }
    case "plugin.recovered":
      return feed.event.pluginRecovered(plugin);
    default:
      // A kind of a console newer than this page.
      return feed.event.unknown(event.kind);
  }
}
