import { createHash } from "node:crypto";
import { HOSTED_MACHINE } from "../agent-hosting.js";
import {
  coresWords,
  isBeingSetUp,
  reasonMoment,
  type ShownState,
  shownState,
  shownWork,
} from "../agent-state.js";
import {
  calledNoTool,
  callsOf,
  contextOf,
  endedUnheard,
  subagentCallsOf,
  type TurnWaker,
  turnSums,
} from "../agent-turns.js";
import {
  usageLimitWindow,
  usageNear,
  usageSaidTogether,
  usageStanding,
  usedHundredths,
} from "../agent-usage.js";
import { everyWords } from "../comes-again.js";
import { byNoMember, describeEvent } from "../feed-words.js";
import { en } from "../i18n/en.js";
import { MAX_COMMENT_MENTIONS } from "../limits.js";
import { type ListenKind, listenKindOf } from "../listen-kind.js";
import { NOTIFICATION_KINDS, type NotificationKind } from "../notifications.js";
import { noticeWords } from "../own-notices.js";
import { argUsage } from "../plugin/args.js";
import { pluginHref } from "../router.js";
import { MAX_LASTING_NAMED, sizeWords } from "../runner/load.js";
import type {
  RestAgent,
  RestAgentConversation,
  RestAgentRunner,
  RestAgentSecret,
  RestAgentSecretApproval,
  RestAgentSecretOffer,
  RestAgentTurn,
  RestAgentTurns,
  RestArtifact,
  RestCategory,
  RestComment,
  RestDecision,
  RestDecisions,
  RestDocument,
  RestDocumentSummary,
  RestDocuments,
  RestErased,
  RestEvent,
  RestEvents,
  RestGoal,
  RestListen,
  RestListens,
  RestListing,
  RestMember,
  RestMention,
  RestNotices,
  RestNotification,
  RestNotificationSettings,
  RestNotifications,
  RestOutsiderErased,
  RestOwnWake,
  RestPackNote,
  RestPackNoteLeft,
  RestPackNotes,
  RestPerson,
  RestPersonWork,
  RestPlugin,
  RestPluginArg,
  RestPluginDetail,
  RestPluginGrant,
  RestPluginInvocation,
  RestPluginJob,
  RestPluginNotice,
  RestPluginOperation,
  RestPluginRecord,
  RestPluginRecordPage,
  RestPluginRecordRead,
  RestPluginRecordVersions,
  RestPluginSetting,
  RestPlugins,
  RestProject,
  RestProjectRules,
  RestRules,
  RestRulesPlugin,
  RestRun,
  RestRunBrief,
  RestSignal,
  RestTask,
  RestTaskBrief,
  RestTaskFollow,
  RestTaskSaidBy,
  RestTeam,
  RestTurnSignal,
  RestVerdict,
  RestVersion,
  RestVersionSummary,
  RestWork,
  RestWorkspace,
  RestWorkspaceUsage,
} from "../schemas.js";
import { hasLogin } from "../schemas.js";
import { namedServicesOf } from "../services.js";
import { namedTo } from "../standing.js";
import { firstOf } from "../text.js";
import {
  RUNNER_SOURCE,
  type RunnerWake,
  type TaskVerdict,
  UNKNOWN_WRITERS,
  type WakeEnd,
} from "../vocabulary.js";
import { WORKSPACE_ADDRESSES, type WorkspaceLine } from "../workspace-lines.js";
import type { WhyUncalled } from "./calls.js";
import { lineForAnother, lineToRun, withAtHand } from "./to-run.js";

// What the command prints: one line per thing in a list, a few lines for one thing in full.
// Plain text, for an agent to read and a person to skim; ids are given, since the commands take
// them, and the words are the vocabulary's own, since the options take those.

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? "" : "s"}`;

/** The time zone moments are printed in: the workspace's, as the command last learned it (ADR-0035); none prints them in UTC. */
let momentZone: string | undefined;

/**
 * Where and when the command runs: the moment, in milliseconds since the epoch, since one of the
 * same year is printed without it, and the machine's own time zone, since a moment is printed
 * with its offset where that clock says another hour.
 */
let here: { readonly now?: number | undefined; readonly zone?: string | undefined } = {};

/** Says which time zone the moments printed from now on are in, or none. */
export function setMomentZone(zone: string | undefined): void {
  momentZone = zone;
}

/** Says when now is and what zone the machine is in, for the moments printed from here on; nothing prints each with its year and its offset. */
export function setMomentHere(now: number | undefined, zone: string | undefined = undefined): void {
  here = { now, zone };
}

/** What a clock of a time zone says at an instant, its day, its time and its offset; nothing for no such zone. */
function clockIn(
  zone: string,
  at: Date,
): { readonly day: string; readonly time: string; readonly offset: string } | undefined {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      timeZoneName: "longOffset",
    }).formatToParts(at);
    const of = (type: Intl.DateTimeFormatPartTypes): string =>
      parts.find((part) => part.type === type)?.value ?? "";
    const offset = of("timeZoneName").replace("GMT", "");
    return {
      day: `${of("year")}-${of("month")}-${of("day")}`,
      time: `${of("hour")}:${of("minute")}`,
      // UTC is `GMT` in one runtime and `GMT+00:00` in another.
      offset: offset === "" || offset === "+00:00" ? "Z" : offset,
    };
  } catch {
    return undefined;
  }
}

/** An instant by the clock moments are printed by: the workspace's where it is known, else UTC; nothing for what is no instant. */
function clockOf(at: Date): ReturnType<typeof clockIn> {
  if (Number.isNaN(at.getTime())) {
    return undefined;
  }
  const iso = at.toISOString();
  return (
    (momentZone === undefined ? undefined : clockIn(momentZone, at)) ?? {
      day: iso.slice(0, 10),
      time: iso.slice(11, 16),
      offset: "Z",
    }
  );
}

/**
 * An instant as the command prints it: the day and the minute in the workspace's time zone,
 * `10-18 15:04`, or in UTC where none is known. The year stands before it where that is another
 * than now's, and the offset after it (`10-18 15:04+09:00`, `10-18 06:04Z`) where the
 * machine's own clock says another hour, and wherever the words are for someone elsewhere, whose
 * clock the command does not know. What a command takes is printed as it takes it, and
 * `--json` has every instant whole.
 */
export function moment(iso: string, reader: "here" | "elsewhere" = "here"): string {
  const at = new Date(iso);
  const clock = clockOf(at);
  if (clock === undefined) {
    return iso;
  }
  const year = here.now === undefined ? undefined : clockOf(new Date(here.now))?.day.slice(0, 4);
  const day = clock.day.slice(0, 4) === year ? clock.day.slice(5) : clock.day;
  const own = here.zone === undefined ? undefined : clockIn(here.zone, at)?.offset;
  return `${day} ${clock.time}${reader === "here" && own === clock.offset ? "" : clock.offset}`;
}

/** Today by the workspace's own clock, where its zone is known: a day beside a moment is counted by one clock with it. */
export const dayInWorkspace = (now: number): string | undefined =>
  momentZone === undefined ? undefined : clockIn(momentZone, new Date(now))?.day;

/** The time of an instant by the same clock, where its day is said already. */
const timeOfMoment = (iso: string): string => clockOf(new Date(iso))?.time ?? iso;

/** The day of an instant by the same clock, whole. */
const dayOfMoment = (iso: string): string => clockOf(new Date(iso))?.day ?? iso.slice(0, 10);

const indent = (text: string): string =>
  text
    .trimEnd()
    .split("\n")
    .map((line) => `    ${line}`)
    .join("\n");

const asker = (decision: RestDecision): string =>
  decision.run === null
    ? calledOf(decision.raisedBy)
    : `${decision.run.agent} for ${calledOf(decision.raisedBy)}`;

/** One project: its key, its name, what the person is in it, and what waits in it. */
export function formatProjectLine(project: RestProject): string {
  const notes: string[] = [project.role];
  if (project.archivedAt !== null) {
    notes.push(`archived ${moment(project.archivedAt)}`);
  }
  if (project.openDecisions > 0) {
    notes.push(`${plural(project.openDecisions, "decision")} waiting`);
  }
  return `${project.key}  ${project.name}  (${notes.join("; ")})`;
}

/**
 * The head of a project, as `console project <key>` begins: what it is, how it is marked, what
 * the person is in it, and that it is archived where it is; never its description. What a
 * command that wrote on a project answers with (ADR-0218).
 */
export function formatProjectHead(project: RestProject): string {
  const lines = [
    `project ${project.key}: ${project.name}`,
    `visibility: ${project.visibility}  role: ${project.role}  skills: ${project.skillsAddress ?? "the organization's"}`,
    `color: ${project.color ?? "none"}  symbol: ${project.symbol ?? "none"}  glyph: ${project.glyph ?? "none"}  image: ${project.icon === null ? "none" : project.icon.contentType}`,
    `pack token: ${project.packToken === null ? "none" : `set ${moment(project.packToken.setAt)}`}`,
  ];
  // An archived project says so (ADR-0193), and how it is brought back.
  if (project.archivedAt !== null) {
    lines.push(
      `archived: ${moment(project.archivedAt)}; nothing is written in it until an administrator restores it: ${lineForAnother(`console project restore ${project.key}`)}`,
    );
  }
  return lines.join("\n");
}

/** One project in full: its head, and what it is for. */
export function formatProject(project: RestProject): string {
  const head = formatProjectHead(project);
  return project.description.trim().length > 0
    ? `${head}\n\n${project.description.trimEnd()}`
    : head;
}

/**
 * What `console project edit` answers (ADR-0218): which fields it sent, by the words of their
 * flags, then the project's head as it stands now, never its description.
 */
export const formatProjectChanged = (project: RestProject, fields: readonly string[]): string =>
  `Changed on project ${project.key}: ${fields.join(", ")}.\n${formatProjectHead(project)}`;

/** What was removed of someone outside the workspace, by all the calls it took. */
export type OutsiderCounts = Pick<RestOutsiderErased, "words" | "counts" | "signals" | "events">;

const outsiderCounted = (erased: OutsiderCounts): string => {
  const of = (count: number, what: string): string => `${count} ${what}${count === 1 ? "" : "s"}`;
  return `what ${of(erased.signals, "wake")} carried, ${of(erased.events, "event")} of a transcript sealed, a word of the writer in ${of(erased.words, "account")}, their id in the day's counts of ${of(erased.counts, "account")}`;
};

/** How a removal stands while something is left to read (ADR-0357). */
export const formatOutsiderSoFar = (erased: OutsiderCounts): string =>
  `Removed so far: ${outsiderCounted(erased)}.`;

/** The months of an erasure's records that whoever keeps them moved out of the console's database. */
const monthsNotReached = (months: readonly string[]): string =>
  months.length === 0
    ? ""
    : `\nThe records of ${months.join(", ")} are no longer in the console's database and were not reached: whoever keeps those months removes them there.`;

/** What a removal of what an outsider wrote did not reach (ADR-0357): months moved out of the database, and the long texts it passed over, by month. */
export interface OutsiderNotReached {
  readonly monthsAway: RestOutsiderErased["monthsAway"];
  readonly textsLeft: NonNullable<RestOutsiderErased["textsLeft"]>;
}

/** The long texts a removal passed over, by month, and what brings them within its reach (ADR-0357). */
const textsNotReached = (left: OutsiderNotReached["textsLeft"]): string =>
  left.length === 0
    ? ""
    : `\nNot reached: ${left
        .map(({ month, texts }) => `${texts} long text${texts === 1 ? "" : "s"} of ${month}`)
        .join(
          ", ",
        )}. The store did not hand them out, or did not let them or a picture beside them go, as of objects in a colder class. Each stays as it was, whether it names the account or not. Have whoever keeps the store bring the objects of those months back, and say the same words again.`;

/** What the console kept of someone outside the workspace, removed (ADR-0354): counts alone, never the account. Said once every wake was read, and every event but those it says were not. */
export function formatOutsiderErased(erased: OutsiderCounts & OutsiderNotReached): string {
  const whole = erased.textsLeft.length === 0;
  const read = whole
    ? "Every account's word of a writer, every wake of that source and every event of a transcript that the console's database holds was read"
    : "Every account's word of a writer and every wake of that source was read, and of the transcripts that the console's database holds every event but for the texts named below";
  const away = `${monthsNotReached(erased.monthsAway)}${textsNotReached(erased.textsLeft)}`;
  if (erased.words + erased.counts + erased.signals + erased.events === 0) {
    return `Nothing of that account was found to remove${whole ? "" : " in what could be read"}. ${read}. What members wrote stays, where it names the account too.${away}`;
  }
  return `Removed for good: ${outsiderCounted(erased)}. ${read}. What members wrote stays, where it names the account too. Each account's runner lets go of what it holds of them within two minutes, or, where it is off, once it runs again within two days; what one hands over meanwhile, the same command finds after. What the agent's product and the messenger keep, the console does not reach.${away}`;
}

/** What the workspace says to whoever is not in (ADR-0346, ADR-0347), each by its flag and the field it sets. */
export const WORKSPACE_PUBLIC = {
  "sign-in-note": "signInNote",
  "sign-in-link": "signInLink",
  contact: "contact",
  "policy-link": "policyLink",
} as const satisfies Readonly<Record<string, WorkspaceLine>>;

/**
 * A member to be erased (ADR-0406): the day, and how it is called off. Or one erased (ADR-0352):
 * the id what they wrote stays under and when, never who they were; then how what is left stands,
 * the same at every asking: what the console is still at, the months of records the erasure did
 * not reach, the words it left, and the workspace's own lines that hold the same name.
 */
export function formatErased(erased: RestErased): string {
  const { person } = erased;
  if (person.eraseAt !== undefined) {
    const called = person.handle ?? person.login;
    return `${called} is to be erased on ${dayOfMoment(person.eraseAt)}. Until then nothing is gone. To call it off: ${lineToRun(`console person erase ${called} --call-off`)}`;
  }
  const going =
    erased.stands === "going"
      ? `\nNot everything is gone yet: older lines of the feed may still name them${
          erased.sessionsLeft === 0
            ? ""
            : `, and ${erased.sessionsLeft} of their conversation records ${erased.sessionsLeft === 1 ? "is" : "are"} left`
        }. The console goes on by itself until nothing is left. Ask again with that id to see how it stands.`
      : "";
  const away = monthsNotReached(erased.monthsAway);
  const names = erased.namesLeft
    ? "\nA name that may be theirs was left in older lines: another member carries it too, or it may be a part of a longer word."
    : "";
  const flags = Object.entries(WORKSPACE_PUBLIC).flatMap(([flag, field]) =>
    erased.linesLeft?.includes(field)
      ? [` --${flag} <${WORKSPACE_ADDRESSES.includes(field) ? "https address" : "line"}|none>`]
      : [],
  );
  const lines =
    flags.length === 0
      ? ""
      : `\nThe same name or address stands in what the workspace says to anyone who reads it, and the console does not rewrite it. See whether it means them, and change it where it does: ${lineToRun(`console workspace public${flags.join("")}`)}`;
  return `Erased for good: member ${erased.person.id}${erased.erasedAt === null ? "" : `, ${moment(erased.erasedAt)}`}. What they wrote stays under that id.${going}${away}${names}${lines}`;
}

/** One person: their login, their name where the host gives one, what they are in the workspace, that they are out when they are, and whom they report to where known. */
export function formatPersonLine(person: RestPerson, reportsTo?: string | undefined): string {
  // An agent account says so, and that nobody has signed in with it yet (ADR-0084).
  const standing = [
    ...(person.kind === "agent" ? ["agent account"] : []),
    person.role,
    ...(person.status === "active" ? [] : ["deactivated"]),
    ...(person.eraseAt === undefined ? [] : [`to be erased on ${dayOfMoment(person.eraseAt)}`]),
    ...(person.invited === true ? ["not signed in yet"] : []),
  ].join(", ");
  const line = reportsTo === undefined ? "" : `, reports to ${reportsTo}`;
  // The work email where the console answers one: to an administrator, and for oneself.
  const email = typeof person.email === "string" ? `  <${person.email}>` : "";
  // Called by its handle too, where it has one; and by what they do, where a title says.
  const who =
    typeof person.handle === "string" && hasLogin(person.login)
      ? `${person.login} @${person.handle}`
      : person.login;
  const called = [person.name, person.title].filter(
    (word): word is string => typeof word === "string" && word.length > 0,
  );
  return called.length === 0
    ? `${who}${email}  (${standing}${line})`
    : `${who}  ${called.join(", ")}${email}  (${standing}${line})`;
}

/**
 * One agent account (ADR-0084): its handle, its name and what it does, how it stands, in a
 * word, where it is listed among others (ADR-0332), the login it signs in with, whom it reports
 * to where the asker sees them, and that nobody signed in with it yet or that it is out, where so.
 */
export function formatAgentLine(agent: RestAgent, listed = false): string {
  const { person, manager } = agent;
  const called = [person.name, person.title].filter(
    (word): word is string => typeof word === "string" && word.length > 0,
  );
  const standing = [
    hasLogin(person.login) ? `signs in as ${person.login}` : "has no login for a machine",
    ...(manager === null ? [] : [`reports to ${calledOf(manager)}`]),
    ...(person.invited === true
      ? [
          // At a git host, whether the host said which account the login is (ADR-0126).
          agent.firstSignIn === undefined
            ? "not signed in yet"
            : agent.firstSignIn === "account"
              ? "not signed in yet, its account confirmed at the host"
              : "not signed in yet, its account not confirmed",
        ]
      : []),
    ...(person.status === "active" ? [] : ["deactivated"]),
  ].join(", ");
  const state = listed ? shownState(agent) : undefined;
  // Of one nobody signed in with yet, the brackets say so: it has no runner as a matter of course.
  const stands =
    state !== undefined
      ? [STATE_WORDS[state.state]]
      : isBeingSetUp(agent)
        ? ["being set up"]
        : person.invited === true
          ? []
          : ["no runner yet"];
  return [
    `@${person.handle ?? person.login}`,
    called.join(", "),
    ...(!listed || person.status !== "active" ? [] : stands),
    `(${standing})`,
  ].join("  ");
}

/**
 * What is said of a runner that a login session of its OS account keeps (ADR-0292), a line:
 * what ends it, and what has it outlive a login, by the service that keeps it. Nothing of a
 * runner that outlives one, or that said nothing of what keeps it.
 */
export function formatKept(
  kept: { readonly by: string | null; readonly login: boolean | null } | undefined,
  user: string,
): string | undefined {
  if (kept === undefined || kept.login !== true || kept.by === null) {
    return undefined;
  }
  const said = `kept by: ${kept.by}, in a login of ${user}`;
  if (kept.by === "launchd") {
    return `${said}: a logout, or a restart of what draws the screen, ends the runner until ${user} logs in again. To outlive a login, in its desk: ${lineToRun("console agent setup --refresh --service launchd-daemon")}, then the line it prints, run once by an administrator of the machine.`;
  }
  if (kept.by === "systemd-user") {
    return `${said}: the end of the account's last session ends the runner, and it does not start with the machine. To outlive a login, an administrator of the machine runs once: sudo loginctl enable-linger ${user}`;
  }
  if (kept.by === "task-scheduler") {
    return `${said}: logging off ends the runner until ${user} logs on again. No service of the command's outlives a logon on Windows: have the machine log the account on when it starts.`;
  }
  return `${said}: the end of that login ends the runner.`;
}

/**
 * What an agent account's runner last measured of its machine (ADR-0293, ADR-0298), a line
 * each: the OS account's share, with when it was measured; the account's processes that have
 * run for more than a day outside its session, where there are some, the largest few by name;
 * and the machine as a whole, where the asker is answered it, an administrator: the work of its
 * cores, its load, the memory in use and the swap in use. Work is said in cores, the account's
 * and the machine's alike. A figure the runner's system gives none of is left out, and a line
 * with nothing to say with it.
 */
export function formatLoad(load: NonNullable<RestAgent["runner"]>["load"]): string[] {
  if (load === undefined) {
    return [];
  }
  const { account, machine } = load;
  const share = [
    ...(account.processes === null
      ? []
      : [`${account.processes} ${account.processes === 1 ? "process" : "processes"}`]),
    ...(account.memory === null ? [] : [`${sizeWords(account.memory)} of memory`]),
    ...(account.cpu === null ? [] : [`CPU ${coresWords(account.cpu)} cores`]),
  ];
  const lasting = account.lasting;
  const named = lasting === null ? [] : lasting.named.slice(0, MAX_LASTING_NAMED);
  const more = lasting === null ? 0 : lasting.count - named.length;
  const whole =
    machine === undefined
      ? []
      : [
          ...(machine.cores === null
            ? []
            : [
                machine.cpu === null
                  ? `${machine.cores} ${machine.cores === 1 ? "core" : "cores"}`
                  : `CPU ${coresWords(machine.cpu)} of ${machine.cores} ${machine.cores === 1 ? "core" : "cores"}`,
              ]),
          ...(machine.load === null ? [] : [`load ${machine.load}`]),
          ...(machine.memory === null
            ? []
            : [
                machine.free === null
                  ? `${sizeWords(machine.memory)} of memory`
                  : `memory ${sizeWords(Math.max(0, machine.memory - machine.free))} of ${sizeWords(machine.memory)} in use`,
              ]),
          ...(machine.swap === null
            ? []
            : [machine.swap === 0 ? "no swap in use" : `swap ${sizeWords(machine.swap)} in use`]),
        ];
  return [
    ...(share.length === 0
      ? []
      : [`on its machine: its OS account holds ${share.join(", ")} (measured ${moment(load.at)})`]),
    ...(lasting === null || lasting.count === 0
      ? []
      : [
          `running for more than a day outside its session: ${lasting.count} ${lasting.count === 1 ? "process" : "processes"}, ${sizeWords(lasting.memory)}: ${named
            .map(
              (one) =>
                `${one.name} (${sizeWords(one.memory)}, ${one.days} ${one.days === 1 ? "day" : "days"})`,
            )
            .join(", ")}${more > 0 ? `, and ${more} more` : ""}`,
        ]),
    ...(whole.length === 0 ? [] : [`its machine as a whole: ${whole.join(", ")}`]),
  ];
}

/**
 * Where an account works that works in its product's cloud (ADR-0391), and the address of its
 * conversation there, or that it is not known. Nothing of one that works on a machine, whose
 * runner's line says which.
 */
function formatAgentPlace(agent: Pick<RestAgent, "place" | "runner">): string[] {
  const { place, runner } = agent;
  if (place?.works !== "cloud") {
    return [];
  }
  const machine = runner?.machine;
  const from =
    place.runner === "console"
      ? "run by this console"
      : machine === null || machine === undefined || machine.os === HOSTED_MACHINE.os
        ? "run from a machine"
        : `run from ${machine.name}`;
  return [
    `works: in its product's cloud, ${from}`,
    `conversation there: ${place.session ?? "address not known"}`,
  ];
}

/** What stands for a model or an effort nobody chose: whatever the product runs with by itself. */
const OWN_CHOICE = "the product's own";

/**
 * What of an account does not work as its runner last said, which its reader looks for before how
 * it runs: the wake sources that fail, the jobs that did not end well, a product's sign-in that
 * ended. The rest of the account's lines say none of it again.
 */
function brokenOf(runner: RestAgentRunner, now: number): string[] {
  return [
    ...(runner.sources ?? []).filter((one) => one.state === "failing").map(formatWakeSource),
    ...(runner.jobs ?? []).filter(jobFailed).map((job) => `job ${formatRunnerJob(job)}`),
    ...(runner.signIn !== undefined && Date.parse(runner.signIn.endsAt) <= now
      ? [`its product's sign-in ended ${moment(runner.signIn.endsAt)}`]
      : []),
  ];
}
const jobFailed = (job: NonNullable<RestAgentRunner["jobs"]>[number]): boolean =>
  job.ended === "failed" || job.ended === "timeout" || job.ended === "unstarted";

/**
 * One agent account in full: its line, how it stands, what its runner last said of itself and
 * what was chosen for it, where the asker is answered that, and whether they supervise it.
 */
export function formatAgent(
  agent: RestAgent,
  now: number,
  /** Where it listens at a messenger by its own word (ADR-0190), where the asker reads that. */
  listens: readonly RestListen[] = [],
  /** How its conversation stands (ADR-0233, ADR-0265), where the asker reads its transcript. */
  conversation?: RestAgentConversation | undefined,
  /** How it takes whom at a messenger by its own word (ADR-0355), where the asker reads that. */
  writers: NonNullable<RestListens["writers"]> = [],
  /** The wakes it keeps that come again (ADR-0397), where the asker reads what it keeps. */
  wakes: readonly RestOwnWake[] = [],
): string {
  const { runner } = agent;
  const broken = runner === null ? [] : brokenOf(runner, now);
  const sources = (runner?.sources ?? []).filter((one) => one.state !== "failing");
  const jobs = (runner?.jobs ?? []).filter((job) => !jobFailed(job));
  return [
    formatAgentLine(agent),
    `state: ${formatAgentState(agent, now)}`,
    ...(broken.length === 0 ? [] : ["does not work:", ...broken.map((line) => `  ${line}`)]),
    ...formatAgentPlace(agent),
    ...formatAgentUsage(agent.usage, now, agent.place?.works === "cloud"),
    ...(conversation === undefined ? [] : [`conversation: ${formatConversation(conversation)}`]),
    ...(runner === null
      ? []
      : [
          ...(runner.machine === null
            ? []
            : [
                runner.machine.os === HOSTED_MACHINE.os
                  ? `runner: ${runner.runner ?? "?"} at the console`
                  : `runner: ${runner.runner ?? "?"} on ${runner.machine.name} (${runner.machine.os}), as ${runner.machine.user}`,
                // Only where a login session keeps it (ADR-0292): what a logout would end.
                ...[formatKept(runner.kept, runner.machine.user)].filter(
                  (line): line is string => line !== undefined,
                ),
              ]),
          // What its runner last measured of its machine (ADR-0293).
          ...formatLoad(runner.load),
          ...(runner.product === null
            ? []
            : [
                `product: ${runner.product.name} ${runner.product.version ?? "of a version it did not say"}`,
              ]),
          // When its product's sign-in ends, where its runner knows (ADR-0261), and by whose word.
          ...(runner.signIn === undefined || Date.parse(runner.signIn.endsAt) <= now
            ? []
            : [
                `sign-in: ends ${moment(runner.signIn.endsAt)} (${
                  runner.signIn.by === "secret"
                    ? "by the day its secret carries"
                    : runner.signIn.by === "product"
                      ? "as its product says"
                      : `by ${runner.signIn.by}`
                })`,
              ]),
          `set to: model ${runner.settings.model ?? OWN_CHOICE}, effort ${runner.settings.effort ?? OWN_CHOICE}`,
          ...(runner.running === null
            ? []
            : [
                `runs with: model ${runner.running.model ?? OWN_CHOICE}, effort ${runner.running.effort ?? OWN_CHOICE}`,
              ]),
          `signals: ${runner.delivered} of ${runner.latest} delivered`,
          ...(sources.length === 0
            ? []
            : [`wake sources beside the console: ${sources.map(formatWakeSource).join("; ")}`]),
          // The jobs its runner runs by itself (ADR-0295), a line each.
          ...(jobs.length === 0
            ? []
            : [
                "jobs its runner runs by itself:",
                ...jobs.map((job) => `  ${formatRunnerJob(job)}`),
              ]),
        ]),
    ...(wakes.length === 0
      ? []
      : [
          "its wakes that come again:",
          ...wakes.map(
            (wake) =>
              `  ${formatOwnWakeLine(wake, lineToRun(`console agent ${agent.person.handle} --json`))}`,
          ),
        ]),
    ...(agent.hours === undefined
      ? []
      : [
          `day: starts ${agent.hours.dayStart}${agent.hours.dayEnd === null ? ", with no end" : `, ends ${agent.hours.dayEnd}`}, in the workspace's time zone`,
        ]),
    ...(agent.accounts === undefined || Object.keys(agent.accounts).length === 0
      ? []
      : [
          `accounts elsewhere: ${Object.entries(agent.accounts)
            .map(([service, name]) => `${service} ${name}`)
            .join(", ")}`,
        ]),
    ...(listens.length === 0
      ? []
      : [
          // The console keeps the account's words alone: that its runner follows a thread again
          // since one of them is not among what it is told.
          `listens, by its own word${listens.some((kept) => ["letGo", "eitherLeftOut"].includes(listenKindOf(kept))) ? " (a thread let go is followed again once the account writes there or is named there, which is not said here)" : ""}:`,
          ...listens.map((kept) => `  ${formatListenLine(kept)}`),
        ]),
    ...(writers.length === 0
      ? []
      : [
          "takes a writer at a messenger, by its own word (a supervisor of its own wakes it whatever it says):",
          ...writers.map((word) => `  ${formatWriterLine(word)}`),
        ]),
    ...(agent.supervised
      ? ["You supervise it: an administrator, or above it in the reporting line."]
      : // The account itself is answered its hours, and nobody else who does not supervise it.
        agent.hours === undefined
        ? ["You do not supervise it."]
        : []),
  ].join("\n");
}

/**
 * What an agent account's product last said of what its subscription allows (ADR-0156), a line:
 * each window that still stands with how much of it is used and when it resets, then when the
 * product said so. Where it has said none that stands, nothing; or that it is not known, of an
 * account that works where nobody asks its product (`away`, ADR-0391).
 */
export function formatAgentUsage(usage: RestAgent["usage"], now: number, away = false): string[] {
  const standing = usageStanding(usage, now);
  if (standing.length === 0) {
    return away ? ["usage: not known"] : [];
  }
  // When they were said: once where the product said them together, beside each where not.
  const together = usageSaidTogether(standing);
  const windows = standing.map((window) => {
    const share =
      window.used === null
        ? usageNear(window)
          ? "near its limit"
          : "of a share its product did not say"
        : `${usedHundredths(window.used)}% used${window.used < 1 && usageNear(window) ? ", near its limit" : ""}`;
    return `${window.name} ${share}${window.resetsAt === null ? "" : `, resets ${moment(window.resetsAt)}`}${together === undefined ? `, said ${moment(window.at)}` : ""}`;
  });
  return [
    `usage: ${windows.join("; ")}${together === undefined ? "" : ` (as its product said ${moment(together)})`}`,
  ];
}

/**
 * A wake source as its runner last said it stands (ADR-0144): listening and since when, or not,
 * and why. One that listens says beside it what it asks: the account's other consoles (ADR-0394).
 */
export function formatWakeSource(source: NonNullable<RestAgentRunner["sources"]>[number]): string {
  const why = source.why === undefined ? "" : ` (${source.why})`;
  const stands =
    source.state === "connected"
      ? `${source.name} connected since ${moment(source.since)}${source.why === undefined ? "" : `, ${source.why}`}`
      : `${source.name} ${source.state}${why} since ${moment(source.since)}`;
  const gathered =
    source.gathering === undefined
      ? stands
      : `${stands}, ${formatGathering(source.gathering, source.name)}`;
  return source.outside === undefined ? gathered : `${gathered}; ${formatOutside(source.outside)}`;
}

/**
 * What people outside the console wrote to an account at a wake source's messenger in a day
 * (ADR-0354), as its runner last counted: how many messages, how many wakes those caused, how
 * many it left by its own word, how many wait to be handed over, and who wrote most, by the
 * account the messenger gives them. The day is the one every machine agrees on, from 00:00 UTC.
 */
export function formatOutside(
  outside: NonNullable<NonNullable<RestAgentRunner["sources"]>[number]["outside"]>,
): string {
  const count = (many: number, what: string): string => `${many} ${what}${many === 1 ? "" : "s"}`;
  const most = outside.most.map((one) => `${one.writer} ${one.messages}`).join(", ");
  return [
    `outside the console since ${moment(outside.day)}: ${count(outside.messages, "message")} in ${count(outside.wakes, "wake")}`,
    ...(outside.left === 0 ? [] : [`${outside.left} left by its word`]),
    ...(outside.waiting === 0 ? [] : [`${outside.waiting} waiting to be handed over`]),
    ...(most === "" ? [] : [`most from ${most}`]),
  ].join(", ");
}

/** How an account takes a writer by its own word (ADR-0355), in a few words. */
const WRITER_TAKEN: Record<string, string> = {
  now: "wakes you at once",
  gathered: "handed to you gathered",
  off: "left: neither woken for nor gathered, counted",
};

/** An account's word of a writer at a messenger (ADR-0355), a line as the command names one. */
export function formatWriterLine(word: NonNullable<RestListens["writers"]>[number]): string {
  const whom =
    word.writer === UNKNOWN_WRITERS
      ? `${word.source}, whoever the console can say nothing of there`
      : `${word.source}:${word.writer}`;
  return `${whom}  ${WRITER_TAKEN[word.how] ?? word.how}, since ${moment(word.at)}`;
}

/**
 * A job as its runner last said it (ADR-0295), in a line: how often it runs and what, when its
 * last run ended and how, what it wakes the agent for and since when that holds, and the runs
 * skipped because the one before was still going. A word a newer runner says is printed as it
 * came.
 */
export function formatRunnerJob(job: NonNullable<RestAgentRunner["jobs"]>[number]): string {
  const how =
    job.ended === "ok"
      ? "ended well"
      : job.ended === "failed"
        ? `failed${typeof job.code === "number" ? ` (exit code ${job.code})` : ""}`
        : job.ended === "timeout"
          ? "ended at its timeout"
          : job.ended === "unstarted"
            ? "its command could not be started"
            : (job.ended ?? "ended");
  const last = job.ranAt === null ? "has not run yet" : `last ran ${moment(job.ranAt)}, ${how}`;
  const what =
    job.wake === "failure"
      ? "a failure"
      : job.wake === "output"
        ? "what it writes"
        : job.wake === "either"
          ? "a failure or what it writes"
          : job.wake;
  const since = job.since === null ? "" : `, which holds since ${moment(job.since)}`;
  const skipped =
    job.skipped === 0 ? "" : `; ${job.skipped} run${job.skipped === 1 ? "" : "s"} skipped`;
  return `${job.name}: every ${job.every} min, ${job.command}; ${last}; wakes for ${what}${since}${skipped}`;
}

/**
 * The secret a wake source of the package's own reads a conversation with, by the source's
 * name, where that is another than the one it listens with: what an account whose store lacks
 * it keeps. A source of somebody else's keeps its token under a name of its own, which it says
 * to its account and the command does not know.
 */
const GATHERS_WITH: ReadonlyMap<string, string> = new Map([["slack", "slack.user_token"]]);

/**
 * The sources of the package's own that read a conversation with the token they listen with:
 * a bot at Discord reads every channel it sees, and nothing else is kept for its gathering. A
 * runner that says of one that it keeps no such token, as 0.8.1 did until the source had
 * listened for a minute, says only that the source had not looked yet.
 */
const READS_AS_IT_LISTENS: ReadonlySet<string> = new Set(["discord"]);

/**
 * Where what is written in a conversation an account follows is gathered for it, as a clause
 * of the line that answers the following (ADR-0323): by the source that listens there, with
 * the secret to keep where the package ships a source that reads with one of its own.
 */
export function gathersWhere(source: string): string {
  if (READS_AS_IT_LISTENS.has(source)) {
    return "where your bot reads that channel";
  }
  const kept = GATHERS_WITH.get(source);
  return `where your account reads that conversation and your store keeps the token that reads it${
    kept === undefined ? "" : ` (${kept})`
  }`;
}

/**
 * How a wake source's gathering stands (ADR-0216), as its runner last said: whether it runs,
 * which it does where the account's store keeps what the source reads a conversation with; how
 * many conversations hold something that waits to be read, and how many could not be read, the
 * messenger refusing the read or failing at it; and when it last gathered or began to. Where it
 * does not run, the line says what the account keeps for it to, for the source named where the
 * package ships that source: the token is its member's own, and nobody else's to make. A source
 * that reads with the token it listens with asks for none.
 */
export function formatGathering(
  gathering: NonNullable<NonNullable<RestAgentRunner["sources"]>[number]["gathering"]>,
  source?: string,
): string {
  if (!gathering.token && source !== undefined && READS_AS_IT_LISTENS.has(source)) {
    return "gathers nothing yet: its runner says how it gathers within two minutes of connecting";
  }
  if (!gathering.token) {
    const kept = source === undefined ? undefined : GATHERS_WITH.get(source);
    return `gathers nothing: its store keeps no token of its member to read a conversation with${
      kept === undefined
        ? ""
        : ` (the account keeps one itself: ${lineToRun(`console secret ${kept} --set`)}, as the skill running-an-agent says)`
    }`;
  }
  const conversations = (count: number): string => `${count} conversation${count === 1 ? "" : "s"}`;
  return [
    `gathers what is said in its conversations: ${conversations(gathering.waiting)} waiting to be read`,
    ...(gathering.refused === 0
      ? []
      : [`${conversations(gathering.refused)} that could not be read`]),
    gathering.at === null ? "nothing gathered yet" : `last gathered ${moment(gathering.at)}`,
  ].join(", ");
}

/** What a row of where an account listens is, in the words of its line (`listenKindOf`). */
const LISTEN_KINDS: Readonly<Record<ListenKind, string>> = {
  followed: "the thread followed",
  letGo: "the thread let go",
  conversationFollowed: "the conversation followed",
  leftOut: "left out of what is gathered",
  eitherFollowed: "the conversation or thread followed",
  eitherLeftOut: "left out of what is gathered, or the thread let go",
  consoleAsked: "another console, asked what it has for the account",
  consoleLeftOut: "another console, asked nothing",
};

/**
 * Where an agent account listens by its own word (ADR-0190, ADR-0216, ADR-0323), a line each
 * as the command names one: a thread followed, a thread let go, a conversation followed, a
 * conversation left out of what is gathered for the account. Where the source names a thread
 * by its own id as it names a conversation, as Discord's does, a row with no colon may be
 * either, and its line says both: the console keeps the name and cannot tell which.
 */
export function formatListenLine(listen: RestListen): string {
  return `${listen.source}:${listen.place}  ${LISTEN_KINDS[listenKindOf(listen)]}, since ${moment(listen.at)}`;
}

/** How it went with the last time a wake that comes again was raised (ADR-0397): never whether the work was done, which the console does not know. */
const WAKE_WENT: Readonly<Record<WakeEnd, string>> = {
  waiting: "still waiting to be taken",
  completed: "its turn completed",
  failed: "its turn failed",
  ended: "its turn was cut off",
  under_way: "its turn is under way",
};

/** How much of a wake's words its line says: of one raised once, what tells it from others; of one that comes again as much as most have, since they are said anew whole to change them. */
const WAKE_WORDS = { once: 120, again: 600 } as const;

/**
 * A wake an agent account keeps for later (ADR-0145): what it is called, when it is raised, and
 * the first words of what it says; of one that comes again (ADR-0397) how often, its next time,
 * how the last one went and since when it is kept as it is. Words that are cut of one that comes
 * again are said to be, with `inFull`, the command that prints them whole: whoever changes the wake
 * says them anew. No command prints one whose place was taken, and so its words are never cut.
 */
export function formatOwnWakeLine(wake: RestOwnWake, inFull: string | undefined): string {
  const words = wake.text.replaceAll(/\s+/g, " ").trim();
  const most =
    inFull === undefined
      ? Number.POSITIVE_INFINITY
      : WAKE_WORDS[wake.every === undefined ? "once" : "again"];
  const cut = words.length > most;
  const said = words.length === 0 ? "" : `  ${cut ? `${words.slice(0, most - 1)}…` : words}`;
  if (wake.every === undefined) {
    return `to come  ${wake.key}  ${moment(wake.at)}${said}`;
  }
  const whole = cut ? `\n  Its words whole: ${inFull}` : "";
  const { last, passed } = wake;
  const went =
    last === undefined
      ? "not raised yet"
      : `last ${moment(last.at)} as #${last.signal}${last.how === null ? "" : `, ${WAKE_WENT[last.how]}`}`;
  const more =
    passed === undefined
      ? ""
      : `, and came ${passed.times === 1 ? "once" : `${passed.times} times`} more meanwhile, from ${moment(passed.since)}`;
  return `comes again  ${wake.key}  ${everyWords(wake.every)}, next ${moment(wake.at)}; ${went}${more}; kept since ${moment(wake.createdAt)}${said}${whole}`;
}

/**
 * How an agent account stands (ADR-0085), in a few words: the state, since when, until when
 * where its runner said, as when a usage limit resets (ADR-0150), why, with the window a usage
 * limit stands in where its product said which (ADR-0232), and when its runner was last heard
 * from. The moment after `since` is the state's alone, and the reason stands apart
 * from it, after `why:`: with when it was said where that is another moment than the state's,
 * a turn that completed or a new conversation under a state that stayed, and with none where
 * it came with the state or the console keeps no moment for it. Of one its runner runs, it is
 * what the account is at (ADR-0332), then since when its runner runs it.
 */
export function formatAgentState(agent: RestAgent, now: number): string {
  const state = shownState(agent);
  if (state === undefined) {
    return isBeingSetUp(agent)
      ? "being set up in its product's cloud: its page at the console has the step that is next"
      : "no runner has been heard from yet";
  }
  const at = formatAgentWork(agent, now);
  if (at !== undefined) {
    const heard = state.heardAt === null ? "" : `, last heard from ${moment(state.heardAt)}`;
    return `${at}; its runner runs since ${moment(state.since)}${heard}`;
  }
  const said = reasonMoment(state);
  const until = state.until === null ? "" : `, until ${moment(state.until)}`;
  // Which window a usage limit stands in, where its product said (ADR-0232): a few hours, or the week.
  const window =
    state.reason === "usage_limit" ? usageLimitWindow(agent.usage, state.until) : undefined;
  const why =
    state.reason === null
      ? ""
      : `; why: ${state.state === "cut" ? "its work was cut, and its runner goes on with it by itself" : state.reason.replaceAll("_", " ")}${window === undefined ? "" : `, in its ${window} window`}${said === undefined ? "" : `, said ${moment(said)}`}`;
  const heard =
    state.heardAt === null ? "" : `; its runner was last heard from ${moment(state.heardAt)}`;
  return `${STATE_WORDS[state.state]} since ${moment(state.since)}${until}${why}${heard}`;
}

/** The word of how an agent account stands: the one on its badge on the pages (ADR-0332). */
const STATE_WORDS: Readonly<Record<ShownState["state"], string>> = {
  at_work: "at work",
  free: "free",
  cut: "interrupted",
  running: "running",
  stopped: "stopped",
  refused: "refused",
  failed: "failed",
  unheard: "unheard",
};

/** What began a turn, where its word alone (`TurnWaker`) says too little beside a line of an agent account. */
const BEGAN_BY: Readonly<Partial<Record<TurnWaker, string>>> = {
  agent: "another agent",
  own: "its own wake",
};

/**
 * What an account its runner runs is at (ADR-0332), in the words of its card on the pages: a
 * turn under way, since when, what began it and with how many sub-agents; the sub-agents that
 * go on past their turn; or free, since when; and when it was last active, where nothing was
 * heard of its work for a while. Nothing where its state says why it does not run.
 */
function formatAgentWork(agent: RestAgent, now: number): string | undefined {
  const work = shownWork(agent, now);
  if (work === undefined) {
    return undefined;
  }
  if (work.at === "ended" || work.at === "free") {
    const since = work.since === undefined ? "" : ` since ${moment(work.since)}`;
    return work.at === "free" ? `free${since}` : "free, just finished";
  }
  const quiet = work.quiet === undefined ? "" : `, last active ${moment(work.quiet)}`;
  const count = work.subagents;
  const subagents = count === 1 ? "1 sub-agent" : `${count} sub-agents`;
  if (work.at === "subagents") {
    const ended = work.turnEnded === undefined ? "" : `, its turn ended ${moment(work.turnEnded)}`;
    return `at work: ${subagents} since ${moment(work.since)}${ended}${quiet}`;
  }
  return `at work since ${moment(work.since)} (${BEGAN_BY[work.by] ?? work.by})${count === 0 ? "" : `, ${subagents}`}${quiet}`;
}

/**
 * One signal of an agent account's record (ADR-0085): its number, its kind, with a word where
 * it waits for what wakes the account next (ADR-0214), who sent it or where it came from, when,
 * and the first words of what it says.
 */
export function formatSignalLine(signal: RestSignal, delivered?: number): string {
  const who =
    signal.by === null
      ? `${signal.source}${signal.key === null ? "" : `: ${signal.key}`}`
      : `${calledOf(signal.by)}${signal.agent === null ? "" : ` through ${signal.agent}`}`;
  const set =
    signal.set === null
      ? ""
      : `  model ${signal.set.model ?? OWN_CHOICE}, effort ${signal.set.effort ?? OWN_CHOICE}`;
  const words = signal.text.replaceAll(/\s+/g, " ").trim();
  const said =
    words.length === 0 ? "" : `  ${words.length > 120 ? `${words.slice(0, 119)}…` : words}`;
  // Whether it is delivered, where the record says how far it is (ADR-0131): the product took
  // it or the record says what became of it, or it waits for that. An answer that does not
  // say, the one to a signal just sent, has nothing said here.
  const state =
    delivered === undefined ? "" : signal.number <= delivered ? "delivered  " : "waiting  ";
  const kind = signal.waits === true ? `${signal.kind} (waits)` : signal.kind;
  return `#${signal.number}  ${kind}  ${state}${who}  ${moment(signal.at)}${set}${said}`;
}

/** A count as a person reads one, its thousands set apart. */
const grouped = (count: number): string => count.toLocaleString("en-US");

/**
 * What turns cost in tokens, where the product counted them (ADR-0265): what their requests
 * read, how many of those from the product's cache, what they wrote, and the conversation as
 * the last request read it; each but the first where the product said.
 */
const tokensOf = (cost: {
  readonly read: number;
  readonly cached: number | null;
  readonly written: number | null;
  readonly context?: number | null | undefined;
}): string =>
  [
    `tokens: ${grouped(cost.read)} in${cost.cached === null ? "" : ` (${grouped(cost.cached)} cached)`}`,
    ...(cost.written === null ? [] : [`${grouped(cost.written)} out`]),
    ...(cost.context === null || cost.context === undefined
      ? []
      : [`context ${grouped(cost.context)}`]),
  ].join(", ");

/**
 * An agent account's conversation as it stands (ADR-0233, ADR-0265): how large it is in tokens,
 * as the last turn the product counted in it read it, then since when it runs and why from
 * then, through how many sessions.
 */
export function formatConversation(conversation: RestAgentConversation): string {
  const since =
    conversation.from === "compacted"
      ? `compacted by the product ${moment(conversation.since)}`
      : conversation.from === "kept"
        ? `the oldest of it the console keeps is of ${moment(conversation.since)}`
        : `began ${moment(conversation.since)}`;
  const sessions = conversation.sessions === 1 ? "" : `, through ${conversation.sessions} sessions`;
  const context = contextOf(conversation);
  return context === undefined || conversation.last === null
    ? `${since}${sessions}; no turn of it has a token count yet`
    : `context ${grouped(context)} tokens at its last counted turn, done ${moment(conversation.last.at)}; ${since}${sessions}`;
}

/** How long a turn ran, from its first event to its last. */
function lasted(from: string, to: string): string {
  const seconds = Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 1000));
  if (seconds < 60) {
    return `${seconds}s`;
  }
  const minutes = Math.floor(seconds / 60);
  return minutes < 60
    ? `${minutes}m ${String(seconds % 60).padStart(2, "0")}s`
    : `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

/** What a word of the runner's own that began a turn was for (ADR-0237), as a turn's line says it. */
const RUNNER_SAYS: Readonly<Record<string, string>> = {
  newer: "of a newer command",
  product: "to keep its product current",
  back: "back from a usage limit",
  cut: "to go on with what was cut",
  sign_in: "ahead of the end of its sign-in",
} satisfies Readonly<Record<RunnerWake, string>>;

/** Where a signal a turn was handed came from; of a member's word whose it was, where the console says it. */
function saidBy(signal: RestTurnSignal): string | null {
  if (signal.source !== "person" || signal.sender === undefined) {
    return signal.source;
  }
  const { is, name } = signal.sender;
  return is === "own" ? "its own" : is === "agent" ? `agent account ${name}` : `person ${name}`;
}

/** Whose act a wake of the board's is of, whoever commented say, where the console says it. */
const actedBy = ({ source, sender }: RestTurnSignal): readonly string[] =>
  source === "board" && sender !== undefined ? [`by ${sender.name}`] : [];

/**
 * One turn of an agent account (ADR-0233), a line: when it began, how long it ran and how it
 * ended, what woke it, the tools called in it, and what it cost in tokens where the product
 * counted (ADR-0265).
 */
export function formatTurnLine(turn: RestAgentTurn): string {
  const woke =
    turn.woke.length === 0
      ? "begun by the product itself"
      : `woken by ${turn.woke
          .map((signal) => {
            // A word of the runner's own (ADR-0237): no signal, and what it was for.
            if (signal.source === RUNNER_SOURCE && signal.number === null) {
              const said = RUNNER_SAYS[signal.kind ?? ""];
              return `the runner${said === undefined ? "" : ` (${said})`}`;
            }
            const from = saidBy(signal);
            const facts = [
              ...(from === null ? [] : [from]),
              ...(signal.key === null ? [] : [signal.key]),
            ].join(": ");
            const said = [facts, ...actedBy(signal), ...(signal.waited ? ["waited"] : [])].filter(
              (part) => part.length > 0,
            );
            return `${signal.number === null ? "a signal" : `#${signal.number}`}${signal.kind === null ? "" : ` ${signal.kind}`}${said.length === 0 ? "" : ` (${said.join(", ")})`}`;
          })
          .join(", ")}`;
  // What nobody said is said as that (ADR-0391): never as no tool, and never as a time.
  const calls = callsOf(turn);
  const others = subagentCallsOf(turn);
  const own = calls === undefined ? "tool calls not known" : plural(calls, "tool call");
  const tools =
    calledNoTool(turn) === true
      ? "no tool"
      : `${own}${others === undefined ? (calls === undefined ? "" : ", its sub-agents' not known") : others === 0 ? "" : `, ${others} more by sub-agents`}`;
  const cost =
    turn.read !== null
      ? `  ${tokensOf({ ...turn, read: turn.read })}`
      : turn.how === "under_way"
        ? ""
        : "  tokens not known";
  const took = endedUnheard(turn) ? "how long not known" : lasted(turn.begun, turn.last);
  const how = endedUnheard(turn) ? "end not known" : turn.how.replace("_", " ");
  return `${timeOfMoment(turn.begun)}  ${took}  ${how}  ${woke}  ${tools}${cost}`;
}

/**
 * The turns of an agent account (ADR-0233), the newest first: the conversation as it stands,
 * then under each day, in the workspace's time zone, what the day came to, the turns that
 * called no tool among them, and a line for each turn. `again` is the command that read them,
 * which the line for the turns before goes on from.
 */
export function formatTurns(read: RestAgentTurns, again: string): string {
  const days = new Map<string, RestAgentTurn[]>();
  for (const turn of read.items) {
    const day = dayOfMoment(turn.begun);
    days.set(day, [...(days.get(day) ?? []), turn]);
  }
  const oldest = read.items.at(-1);
  return [
    ...(read.conversation === null
      ? []
      : [`conversation: ${formatConversation(read.conversation)}`]),
    ...(read.items.length === 0 ? [`No turn since ${moment(read.since)}.`] : []),
    ...[...days].flatMap(([day, turns]) => {
      const { idle, toolsKnown } = turnSums(turns);
      const counted = turns.filter((turn) => turn.read !== null);
      // What the counted turns came to: what they read, and where every one of them said so,
      // how much of that from the cache and what they wrote.
      const sum = (of: (turn: RestAgentTurn) => number | null): number | null =>
        counted.reduce<number | null>((total, turn) => {
          const one = of(turn);
          return total === null || one === null ? null : total + one;
        }, 0);
      const cost = tokensOf({
        read: sum((turn) => turn.read) ?? 0,
        cached: sum((turn) => turn.cached),
        written: sum((turn) => turn.written),
      });
      return [
        `${day}: ${plural(turns.length, "turn")}${idle === 0 ? "" : `, ${idle} calling no tool`}${toolsKnown === turns.length ? "" : `, tool calls not known for ${turns.length - toolsKnown}`}${counted.length === 0 ? "" : `; ${cost}, by ${plural(counted.length, "turn")} the product counted`}`,
        ...turns.map((turn) => `  ${formatTurnLine(turn)}`),
      ];
    }),
    ...(read.more && oldest !== undefined
      ? [`More before: ${again} --before ${oldest.received}`]
      : []),
  ].join("\n");
}

/** One secret of an agent account's store (ADR-0087): its name, when it was set and by which side, and the day it ends on where one is known. Never its value. */
export function formatSecretLine(secret: RestAgentSecret): string {
  const facts = [
    `set ${moment(secret.setAt)}`,
    ...(secret.seeded ? ["seeded by a supervisor"] : []),
    ...(secret.expiresOn === null ? [] : [`ends on ${secret.expiresOn}`]),
    // Where it belongs (ADR-0208): the one host a browser types it at.
    ...(typeof secret.host === "string" ? [`belongs to ${secret.host}`] : []),
  ];
  return `${secret.name}  (${facts.join(", ")})`;
}

/** One sign-in approved for an agent account (ADR-0331): the secret, the two hosts, and who approved it. */
export function formatSecretApproval(approval: RestAgentSecretApproval): string {
  const who = approval.by === null ? "someone who is gone" : calledOf(approval.by);
  const through = approval.agent === null ? "" : ` through ${approval.agent}`;
  return `${approval.name}  ${approval.host} within ${approval.within}  (approved by ${who}${through}, ${moment(approval.at)})`;
}

/**
 * One secret offered to an agent account (ADR-0169): the offer's id, the name proposed, who
 * offers it and through which agent, and how it stands; and, on a line of its own, what the
 * offerer said it is for, as their words. Never its value.
 */
export function formatSecretOffer(offer: RestAgentSecretOffer): string {
  const who = offer.by === null ? "someone who is gone" : calledOf(offer.by);
  const ended = moment(offer.decidedAt ?? offer.endsAt);
  const stands =
    offer.state === "waiting"
      ? `waits until ${moment(offer.endsAt)}`
      : offer.state === "taken"
        ? `taken ${ended}${offer.takenAs === null || offer.takenAs === offer.name ? "" : ` as ${offer.takenAs}`}`
        : offer.state === "left"
          ? `left ${ended}`
          : `ran out ${ended}`;
  const facts = [
    `from ${who}${offer.agent === null ? "" : ` through ${offer.agent}`}`,
    `offered ${moment(offer.at)}`,
    stands,
    ...(offer.expiresOn === null ? [] : [`ends on ${offer.expiresOn}`]),
  ];
  const line = `${offer.id}  ${offer.name}  (${facts.join(", ")})`;
  return offer.note === null ? line : `${line}\n  ${who} says of it: ${offer.note}`;
}

/** The provider a listing names, as people call it. */
const HOST_NAMES = { gh: "GitHub", google: "Google" } as const;

/** One login let in that nobody has signed in with yet (ADR-0022). */
export function formatListingLine(listing: RestListing): string {
  return `${listing.login}  (let in at ${HOST_NAMES[listing.host]}, not signed in yet)`;
}

/** The member who keeps the skills, as the command looked them up: what they are called, and whether they are out. */
export interface KeeperCalled {
  readonly called: string;
  /** Out of the workspace for now: the notes wait for the administrators until they are back. */
  readonly away: boolean;
}

/**
 * Who keeps the organization's skills (ADR-0178), as the workspace says it: the keeper as they
 * are called, where the command looked them up, with the hour of their round; that the keeper
 * is out, when the notes wait for the administrators as they do with nobody named; or that
 * nobody keeps them. Nothing for a console that answers none of it.
 */
function keeperLine(workspace: RestWorkspace, keeper: KeeperCalled | undefined): string[] {
  const { keeperId, roundAt } = workspace.skills;
  if (keeperId === undefined) {
    return [];
  }
  if (keeperId === null) {
    return [
      `skills kept by: nobody  (the notes on the skills wait for the administrators: ${lineToRun("console skills --notes")}; ${lineToRun("console workspace pack-keeper <member>")} names a keeper)`,
    ];
  }
  if (keeper?.away === true) {
    return [
      `skills kept by: ${keeper.called}, who is out  (the notes on the skills wait for the administrators until they are back: ${lineToRun("console skills --notes")}; ${lineToRun("console workspace pack-keeper <member>")} names another)`,
    ];
  }
  const round =
    roundAt == null
      ? "no round is kept"
      : `told them at ${roundAt}, the hour of the round, while one is open: an agent account by a wake, a person by a notification`;
  return [
    `skills kept by: ${keeper?.called ?? "a member"}  (the notes on the skills wait for them: ${lineToRun("console skills --notes")}; ${round})`,
  ];
}

/**
 * The workspace as its Settings page shows it: what it is called, who sees whom, the week, the
 * time zone, where the skills come from and who keeps them, and what tokens may last. `keeper`
 * is the member who keeps the skills, where the command looked them up.
 */
/**
 * What the workspace says to whoever is not in (ADR-0346, ADR-0347), a line each: under the
 * sign-in page's words and on its refusal, and on the page of what the console keeps.
 */
export function formatWorkspacePublic(workspace: RestWorkspace): string[] {
  return [
    `sign-in note: ${workspace.signInNote ?? "none"}  link: ${workspace.signInLink ?? "none"}  (shown on the sign-in page, and to an account that was refused)`,
    `contact: ${workspace.contact ?? "none"}  policy: ${workspace.policyLink ?? "none"}  (shown on the page of what the console keeps, /kept, which anyone reads)`,
  ];
}

/** A count of bytes as the command prints one: the bytes, and in a unit a person reads where they are many. */
function bytesSaid(bytes: number): string {
  const units = ["KiB", "MiB", "GiB", "TiB"];
  let value = bytes;
  let unit = "";
  for (const next of units) {
    if (value < 1024) {
      break;
    }
    value /= 1024;
    unit = next;
  }
  return unit === ""
    ? `${bytes} bytes`
    : `${bytes} bytes (${value < 10 ? value.toFixed(1) : Math.round(value)} ${unit})`;
}

/** What the workspace's bounds are called, where the command prints them; a name it does not know stands as it is. */
const BOUND_SAID: Readonly<Record<string, string>> = {
  projects: "projects",
  people: "people",
  agentAccounts: "agent accounts",
  storedBytes: "files",
  plugins: "plugins on",
};

/**
 * What the workspace holds against what it may (ADR-0365), a line each: how much there is, the
 * bound where the deployment set one, and a word where what there is came near it or to it.
 */
export function formatWorkspaceUsage(usage: RestWorkspaceUsage): string {
  const said = (bound: string, value: number) =>
    bound === "storedBytes" ? bytesSaid(value) : String(value);
  return [
    "what the workspace holds:",
    ...usage.items.map((item) => {
      const name = Object.hasOwn(BOUND_SAID, item.bound)
        ? (BOUND_SAID[item.bound] ?? item.bound)
        : item.bound;
      if (item.limit === null) {
        return `  ${name}: ${said(item.bound, item.used)}`;
      }
      const stands = item.used >= item.limit ? "  full" : item.near ? "  nearly full" : "";
      return `  ${name}: ${said(item.bound, item.used)} of ${said(item.bound, item.limit)}${stands}`;
    }),
  ].join("\n");
}

/** Whether the workspace says anything to whoever is not in. */
const saysInPublic = (workspace: RestWorkspace): boolean =>
  [workspace.signInNote, workspace.signInLink, workspace.contact, workspace.policyLink].some(
    (one) => typeof one === "string",
  );

export function formatWorkspace(
  workspace: RestWorkspace,
  keeper?: KeeperCalled | undefined,
): string {
  const visibility = workspace.peopleVisibility ?? "everyone";
  const zone = workspace.timeZone ?? null;
  const token = workspace.skills.packToken ?? null;
  const services = namedServicesOf(workspace.services);
  return [
    `workspace ${workspace.name}`,
    `handle: ${workspace.handle ?? "none"}  domain: ${workspace.domain ?? "none"}  (what a name at a service is put together from, with an agent account's handle)`,
    ...(services.length === 0
      ? ["services: none  (what the agents' accounts are made at: identity, git, messenger)"]
      : services.map(
          ({ role, service }) =>
            `service ${role}: ${[
              service.kind ?? "?",
              ...Object.entries(service)
                .filter(([name]) => name !== "kind")
                .map(([name, value]) => `${name}=${value}`),
            ].join(", ")}`,
        )),
    `people visibility: ${visibility}  (${visibility === "everyone" ? "everyone sees everyone" : "a member sees only the people they share a project with; an administrator sees everyone"})`,
    // What `auto` means is said where the week is left to it, and not beside a day that was chosen.
    `week begins on: ${
      (workspace.weekStart ?? "auto") === "auto"
        ? "auto  (as each device has it; an agent account's briefing of the week on Monday)"
        : workspace.weekStart
    }`,
    `time zone: ${zone ?? "none"}  (${zone === null ? "moments are printed in UTC" : "moments are printed in it"})`,
    `language: ${workspace.language ?? "none"}  (${workspace.language === null ? "whoever has not chosen a language reads English, and the plugins write to them in it" : "whoever has not chosen a language reads it, and the plugins write to them in it"})`,
    `skills: ${workspace.skills.address ?? "no address of the organization's"}  at ${workspace.skills.source}`,
    ...keeperLine(workspace, keeper),
    `SkillCDN token: ${token === null ? "none" : `set ${moment(token.setAt)}`}  (${token === null ? "the organization's pack is read with none" : "the organization's pack is read with it by a project with no address and no token of its own"})`,
    `token days at most: ${workspace.tokenDaysAtMost ?? "a person chooses"}`,
    // Said where the workspace says any: the lines are whoever is not in's to read, on the pages.
    ...(saysInPublic(workspace) ? formatWorkspacePublic(workspace) : []),
  ].join("\n");
}

/** A note's text under its line: each line of it set in, so that a list of notes reads as one. */
const setIn = (text: string): string =>
  text
    .split("\n")
    .map((line) => `    ${line}`)
    .join("\n");

/** What a note is on, as a list groups it: the skill or the page, or that no skill fit. */
const NO_SKILL_FIT = "No skill fit";

/**
 * Who left a note and from where: the member, the agent they left it through, the project. A
 * member the console did not name, since the reader may not see them, is a member and no more.
 */
function noteLine(note: RestPackNote): string {
  const by = note.by === null ? "a member" : calledOf(note.by);
  const through = note.agent === null ? "" : ` through ${note.agent}`;
  const from = note.project === null ? "" : `, from ${note.project}`;
  const standing = note.state === "open" ? "" : `  ${note.state}`;
  return `  ${note.id}  ${dayOfMoment(note.at)}  ${by}${through}${from}${standing}`;
}

/** One note in a list: its line, what it says, and, once closed, what became of it. */
function formatPackNote(note: RestPackNote): string {
  return [
    noteLine(note),
    setIn(note.body),
    ...(note.outcome === null ? [] : [setIn(`-> ${note.outcome}`)]),
  ].join("\n");
}

/**
 * Whom the notes wait for, in a few words: the keeper as they are called, a keeper the console
 * did not name to this reader, or the administrators where nobody keeps the skills.
 */
const waitsFor = (kept: boolean, keeper: RestPerson | null): string =>
  keeper !== null
    ? `kept by ${calledOf(keeper)}`
    : kept
      ? "kept by a member"
      : "nobody keeps the organization's skills, so they wait for the administrators";

/**
 * The notes on the pack as `console skills --notes` lists them (ADR-0178): under a line that
 * says whose they are, how many are open and whom they wait for, each skill or page with its
 * notes, the oldest first, then the jobs no skill fit. `closing` is what the command says after
 * them: to whoever keeps the pack, how one is closed and where a keeper's work is written.
 */
export function formatPackNotes(
  notes: RestPackNotes,
  page: { readonly limit: number; readonly offset: number; readonly all: boolean },
  closing: readonly string[],
): string {
  const whose = notes.everyones ? "everyone's" : "your own";
  const head = `Notes on the skills, ${whose}: ${notes.open} open; ${waitsFor(notes.kept, notes.keeper)}.`;
  if (notes.items.length === 0) {
    return [
      head,
      page.offset > 0
        ? "No more on this page."
        : page.all
          ? "None was left."
          : "None is open here.",
      ...closing,
    ].join("\n");
  }
  const groups = new Map<string, RestPackNote[]>();
  for (const note of notes.items) {
    const key = note.path ?? NO_SKILL_FIT;
    groups.set(key, [...(groups.get(key) ?? []), note]);
  }
  // The jobs no skill fit come last: they ask for a skill that is not there, which is a person's to say.
  const ordered = [...groups].sort(
    ([a], [b]) => Number(a === NO_SKILL_FIT) - Number(b === NO_SKILL_FIT),
  );
  return (
    [
      head,
      ...ordered.flatMap(([key, items]) => [
        `${key}  (${items.length})`,
        ...items.map(formatPackNote),
      ]),
      ...closing,
    ].join("\n") + formatMore(notes.items.length === page.limit, page.limit, page.offset)
  );
}

/**
 * What leaving a note answers: its id, what it is on and whom it waits for. Where nobody keeps
 * the skills, that is said as something to pass on: a note nobody reads mends nothing.
 */
export function formatPackNoteLeft(left: RestPackNoteLeft): string {
  const on = left.note.path === null ? "that no skill fit" : `on ${left.note.path}`;
  if (left.keeper !== null) {
    return `Noted ${on} (note ${left.note.id}), for ${calledOf(left.keeper)}, who keeps the organization's skills.`;
  }
  return left.kept
    ? `Noted ${on} (note ${left.note.id}), for the member who keeps the organization's skills.`
    : `Noted ${on} (note ${left.note.id}). Nobody keeps the organization's skills, so it waits for an administrator, who reads it with ${lineToRun("console skills --notes")}: where you report this work, say that a note waits and nobody keeps the skills.`;
}

/** What closing a note answers: how it ended, and what was said of it. */
export function formatPackNoteClosed(note: RestPackNote): string {
  return `Note ${note.id} is ${note.state}: ${note.outcome ?? ""}`;
}

/**
 * One member of the workspace, as `console person <member>` reads one: their line of the listing,
 * the teams they are in, and who reports to them; for an agent account, what says how it stands.
 */
export function formatPerson(
  person: RestPerson,
  everyone: readonly RestPerson[],
  teams: readonly RestTeam[],
): string {
  const manager = everyone.find((one) => one.id === person.managerId);
  const theirs = teams.filter((team) => team.memberIds.includes(person.id));
  const reports = everyone.filter((one) => one.managerId === person.id);
  return [
    formatPersonLine(
      person,
      person.managerId === null
        ? undefined
        : manager === undefined
          ? "a member not shown to you"
          : calledOf(manager),
    ),
    ...(theirs.length === 0 ? [] : [`teams: ${theirs.map((team) => team.key).join(", ")}`]),
    ...(reports.length === 0
      ? []
      : [`those who report to them: ${reports.map(calledOf).join(", ")}`]),
    ...(person.kind === "agent" && typeof person.handle === "string"
      ? [`how the account stands: ${lineToRun(`console agent ${person.handle}`)}`]
      : []),
  ].join("\n");
}

/** One team, as `console team <key>` reads one: its key and name, and a line for each who is in it, with what they do. */
export function formatTeam(team: RestTeam, everyone: readonly RestPerson[]): string {
  const of = new Map(everyone.map((person) => [person.id, person]));
  return [
    `${team.key}  ${team.name}  ${plural(team.memberIds.length, "member")}`,
    ...team.memberIds.map((id) => {
      const person = of.get(id);
      return `  ${person === undefined ? "a member not shown to you" : formatPersonLine(person)}`;
    }),
  ].join("\n");
}

/** One member of a project: their login, what they are in it, and since when. */
export function formatMemberLine(member: RestMember): string {
  return `${calledOf(member.person)}  ${member.role}  (since ${dayOfMoment(member.addedAt)})`;
}

/** The line under a page of a listing that has more after it: how to ask for the next page. */
export function formatMore(more: boolean, limit: number, offset: number): string {
  return more ? `\n... more: --offset ${offset + limit}` : "";
}

/**
 * What a member is called in a line: an agent account by its handle, `@mira`, which the command
 * takes wherever it takes a login (ADR-0084), so that a line tells an agent account from a
 * person; a person by their login.
 */
export const calledOf = (person: {
  readonly login: string;
  readonly handle?: string | null | undefined;
}): string => (typeof person.handle === "string" ? `@${person.handle}` : person.login);

/** The members at work on a task as a line calls them, in the order they came to it. */
const logins = (people: readonly RestPerson[]): string => people.map(calledOf).join(", ");

export function formatTaskLine(task: RestTaskBrief): string {
  const notes = [`owner ${calledOf(task.owner)}`];
  if (task.workers.length > 0) {
    notes.push(`workers ${logins(task.workers)}`);
  }
  if (task.category !== null) {
    notes.push(task.category.key);
  }
  if (task.dueOn !== null) {
    notes.push(`due ${task.dueOn}`);
  }
  if (task.openDecisions > 0) {
    notes.push(`${plural(task.openDecisions, "decision")} waiting`);
  }
  if (task.archivedAt !== null) {
    notes.push("archived");
  }
  return `#${task.number}  ${task.state}  ${task.priority}  ${task.title}  (${notes.join("; ")})`;
}

/**
 * Where a task stands, as the second line of its head has it: its state, how pressing it is
 * where that is not the usual, what it is sorted into and its days, whole as the options take
 * them; whose it is and who works on it; and who judges it, where a reviewer is named
 * (ADR-0215): where none is, its owner does, and the line says nothing more.
 */
const standingLine = (task: RestTask, workers = logins): string =>
  [
    [
      task.doneAt === null ? task.state : `${task.state} since ${moment(task.doneAt)}`,
      ...(task.priority === "normal" ? [] : [task.priority]),
      ...(task.category === null ? [] : [`category ${task.category.key}`]),
      ...(task.startsOn === null ? [] : [`starts ${task.startsOn}`]),
      ...(task.dueOn === null ? [] : [`due ${task.dueOn}`]),
      ...(task.archivedAt === null ? [] : [`archived ${moment(task.archivedAt)}`]),
    ].join(", "),
    `owner ${calledOf(task.owner)}`,
    task.workers.length === 0 ? "no workers" : `workers ${workers(task.workers)}`,
    ...(task.reviewer === null ? [] : [`reviewer ${calledOf(task.reviewer)}`]),
  ].join(" · ");

/** What of a task's neighbours was read: the task it is part of and the goal it works towards. */
export interface TaskNeighbours {
  readonly parent?: Pick<RestTask, "number" | "title"> | undefined;
  readonly goal?: Pick<RestGoal, "title"> | undefined;
}

/** What a task is part of and works towards, a line each: by name where it was read, by its id where not. */
const belongsLines = (task: RestTask, near: TaskNeighbours = {}): string[] => [
  ...(task.parentId === null
    ? []
    : [
        `part of: ${near.parent === undefined ? task.parentId : `#${near.parent.number} ${near.parent.title}`}`,
      ]),
  ...(task.goalId === null ? [] : [`goal: ${near.goal?.title ?? task.goalId}`]),
];

/** The lines of a task's head under its first: where it stands, its page, what it belongs to. */
const underTitle = (
  task: RestTask,
  page: string | undefined,
  workers = logins,
  near?: TaskNeighbours,
): string[] => [
  standingLine(task, workers),
  ...(page === undefined ? [] : [pageLine(page)]),
  ...belongsLines(task, near),
];

/**
 * The head of a task, as `console task <n>` begins: its number and title, where it stands, the
 * address of its page and what it belongs to, and nothing of its body, its comments or its runs.
 * A task is named by its number, and its id is in `--json`. What a command that wrote on a task
 * answers with (ADR-0218): the caller holds what it typed, and reads here what the task is now.
 * `workers` says them, every one where nothing else is said.
 */
export const formatTaskHead = (
  task: RestTask,
  page?: string,
  near?: TaskNeighbours,
  workers = logins,
): string => [`#${task.number} ${task.title}`, ...underTitle(task, page, workers, near)].join("\n");

/** The first line `console task new` prints: the number, which the next command takes. */
export const formatTaskNumbered = (task: RestTask): string =>
  `Task #${task.number} written: ${task.title}`;

/**
 * What `console task new` answers (ADR-0218): the number first, on a line that says the task
 * is written, then the rest of its head, where it stands as the console wrote it, the state
 * among it where none was said, and never the body, which the caller has just typed.
 */
export const formatTaskWritten = (task: RestTask, page?: string, near?: TaskNeighbours): string =>
  [formatTaskNumbered(task), ...underTitle(task, page, logins, near)].join("\n");

/**
 * What `console task edit` answers (ADR-0218): which fields it sent, by the words of their
 * flags, then the task's head as it stands now. The fields are the ones sent, which is what
 * the command knows without a second read; the head shows what became of them.
 */
export function formatTaskChanged(
  task: RestTask,
  fields: readonly string[],
  page?: string,
  near?: TaskNeighbours,
): string {
  return `Changed on #${task.number}: ${fields.join(", ")}.\n${formatTaskHead(task, page, near)}`;
}

/**
 * What `console comment` answers (ADR-0218): that it is written, on which task, and each file
 * put in it by the name the console keeps it under; never the words, which the caller typed.
 */
export function formatCommented(
  task: Pick<RestTask, "number" | "title">,
  comment: RestComment,
): string {
  const names = comment.files.map((attached) => attached.file.name);
  return `Commented on #${task.number} ${task.title}${names.length === 0 ? "" : `, with ${names.join(", ")}`}.`;
}

/** How many of a comment's calls that tell nobody are said by name. */
export const UNCALLED_AT_MOST = 5;

/** A word after an `@` that tells nobody (ADR-0338), with the names near it. */
export interface Uncalled {
  readonly word: string;
  readonly near: readonly string[];
  /** Why it does, or each reason there may be. */
  readonly why: readonly WhyUncalled[];
}

const UNCALLED_SINCE: Record<WhyUncalled, string> = {
  nobody: "nobody who may work in the project is called so",
  several: "several who may work in the project are called so",
  elsewhere: "that member may not work in this project",
  unread: "no call is read right after the name before it, put a space before the @",
  past: `it is past the ${MAX_COMMENT_MENTIONS} a comment keeps`,
  otherwise:
    "this console, of another version than the command, reads no call there: put a space on each side of it",
};

/** Why a word tells nobody, as the line of it says: the reason, or each there may be. */
const uncalledSince = ({ why }: Uncalled): string =>
  why
    .map((one, nth) => {
      const said = nth > 0 && one === "several" ? "several are" : UNCALLED_SINCE[one];
      return nth === 0 ? said : `, ${nth === why.length - 1 ? "or " : ""}${said}`;
    })
    .join("");

/**
 * What the calls of a comment came to (ADR-0338), as lines under what a command answers of it:
 * whom it names, who are told, on one line, whom it names past as many as a comment keeps, who
 * are not, on another, and a line for each word that looks like a call and names nobody, with the
 * names near it. Nothing where it calls nobody.
 */
export function formatCalls(
  mentions: readonly RestMention[],
  unknown: readonly Uncalled[],
  left: readonly Pick<RestMention, "login" | "handle">[] = [],
): string {
  const named = [...new Set(mentions.map(calledOf))];
  const past = left.slice(0, UNCALLED_AT_MOST).map(calledOf).join(", ");
  const more = left.length - UNCALLED_AT_MOST;
  return [
    ...(named.length === 0
      ? []
      : [
          `It names ${named.join(", ")}, who ${named.length === 1 ? "is" : "are"} told, unless they turned that off.`,
        ]),
    ...(left.length === 0
      ? []
      : [
          `It names ${left.length} more after the ${MAX_COMMENT_MENTIONS} a comment keeps, who ${left.length === 1 ? "is" : "are"} told nothing: ${past}${more > 0 ? ` and ${more} more` : ""}.`,
        ]),
    ...unknown
      .slice(0, UNCALLED_AT_MOST)
      .map(
        (one) =>
          `@${one.word} tells nobody: ${uncalledSince(one)}.${one.near.length === 0 ? "" : ` Near it: ${one.near.join(", ")}`}`,
      ),
    ...(unknown.length > UNCALLED_AT_MOST
      ? [`${unknown.length - UNCALLED_AT_MOST} more words after an @ tell nobody either.`]
      : []),
  ]
    .map((line) => `\n${line}`)
    .join("");
}

/**
 * What `console task pass` and `console task back` answer (ADR-0215): the verdict and where it
 * left the task, on one line, and that the words are on the task as a comment where there were
 * any; never the words, which the caller typed. Where a decision about the task still waits
 * (ADR-0255), a second line says so, with the line that names it: a verdict is held to no
 * answer, and whoever gave one learns that a question was left open.
 */
export function formatVerdict(given: RestVerdict, verdict: TaskVerdict, read?: string): string {
  const { task, comment } = given;
  const waiting =
    task.openDecisions > 0 && read !== undefined
      ? `\n${plural(task.openDecisions, "decision")} about it still ${task.openDecisions === 1 ? "waits" : "wait"} for an answer: ${read}`
      : "";
  return `${verdict === "pass" ? "Passed" : "Sent back"} #${task.number} ${task.title}: it is ${task.state} now${comment === null ? "" : ", and your words are a comment on it"}.${waiting}`;
}

const SAID_BY: Readonly<Record<RestTaskSaidBy["did"], string>> = {
  gave: "given to you by",
  wrote: "written by",
  changed: "changed since by",
};

/** Whose word a task is to the agent account that reads it (ADR-0260), on a line of its own; none to a person, whom the console tells nothing of it. */
const saidByLines = (task: RestTask): string[] =>
  task.saidBy === undefined || task.saidBy.length === 0
    ? []
    : [
        task.saidBy
          .map(({ did, by, plugin, supervisor }) => {
            const name = by === null ? `the plugin ${plugin ?? "of this console"}` : calledOf(by);
            return `${SAID_BY[did]} ${namedTo(name, supervisor)}`;
          })
          .join("; "),
      ];

/** What stands in a task's lines in place of a body left out, where the caller has just written it (ADR-0218). */
const bodyLeftOut = (task: RestTask): string =>
  `body: as this command wrote it, left out here; ${lineToRun(`console task ${task.number}`)} prints it`;

/** The most characters `console task <n>` prints of a task's comments, the newest first counted, unless it is told how many: the newest is printed whatever it holds. */
export const COMMENTS_UNLESS_SAID = 1_500;
/** The most decided decisions `console task <n>` names, and the most characters it prints of what one asked and of what was answered. */
const DECIDED_AT_MOST = 3;
const DECIDED_WORDS_AT_MOST = 120;

/** What is printed of a task beside itself: only what the command read. */
export interface TaskPrint extends TaskNeighbours {
  /** The address of the task's page at the console, where the command knows it: what a person is given to open. */
  readonly page?: string | undefined;
  /** Whether the task tells the member anything (ADR-0157), where the command read it. */
  readonly follow?: RestTaskFollow | null;
  /** The decisions about it, those that wait first, and how many there are. */
  readonly decisions?: Pick<RestDecisions, "items" | "total">;
  readonly runs?: { readonly items: readonly (RestRunBrief | RestRun)[]; readonly more: boolean };
  readonly comments?: readonly RestComment[];
  /** What runs handed in on it, where the runs themselves are not printed. */
  readonly handedIn?: readonly HandedIn[];
  /** How many of the comments, the newest: as many as `COMMENTS_UNLESS_SAID` holds where nothing is said. */
  readonly most?: number | "all";
  /** Left out where the caller has just written it (`task new --take`, ADR-0218): a line says so in its place. */
  readonly body?: "whole" | "left out";
}

/** What waits on a task and the latest of what was decided about it, a line each, with the line that lists the rest. */
function decisionLines(
  task: RestTask,
  { items, total }: Pick<RestDecisions, "items" | "total">,
): string[] {
  const decided = items.filter((decision) => decision.answer !== null);
  const named = decided.slice(0, DECIDED_AT_MOST);
  const left = total - (items.length - decided.length) - named.length;
  const read = (decision: RestDecision) => lineToRun(`console decision ${decision.id}`);
  return [
    ...items
      .filter((decision) => decision.answer === null)
      .map(
        (decision) =>
          `waits for ${deciderLogins(decision)} since ${moment(decision.createdAt)}, asked by ${asker(decision)}: ${decision.question} (${read(decision)})`,
      ),
    ...named.map((decision) => {
      const { answer } = decision;
      const label = decision.options.find((option) => option.id === answer?.option)?.label;
      const chosen = cut(label ?? answer?.option ?? "", DECIDED_WORDS_AT_MOST);
      // What was said with an answer is where its condition stands: without it the line says
      // more than was allowed.
      const note = cut(answer?.note ?? "", DECIDED_WORDS_AT_MOST);
      return `decided by ${answer === null ? "" : calledOf(answer.by)}: ${cut(decision.question, DECIDED_WORDS_AT_MOST)} -> ${chosen}${note === "" ? "" : `, and says: ${note}`} (${read(decision)})`;
    }),
    ...(left > 0
      ? [`${left} more decided: ${lineToRun(`console decisions --task ${task.number}`)}`]
      : []),
  ];
}

/**
 * The runs open on a task, a line each; of those that are over the latest and how it ended,
 * since whoever judges the task reads a failure otherwise than a finish, and how many more.
 */
function runLines(
  task: RestTask,
  { items, more }: { readonly items: readonly (RestRunBrief | RestRun)[]; readonly more: boolean },
): string[] {
  const [last, ...before] = items.filter((run) => run.endedAt !== null);
  return [
    ...items
      .filter((run) => run.endedAt === null)
      .map(
        (run) =>
          `run open: ${run.agent} for ${calledOf(run.person)}, ${runNotes(run).join(", ")} (${lineToRun(`console run ${run.id}`)})`,
      ),
    ...(last === undefined
      ? []
      : [
          `last run ${last.status}: ${last.agent} for ${calledOf(last.person)}, ${runNotes(last).join(", ")} (${lineToRun(`console run ${last.id}`)})`,
        ]),
    ...(before.length === 0 && !more
      ? []
      : [
          `${more ? "more than " : ""}${plural(before.length, "run")} before it: ${lineToRun(`console runs --task ${task.number}`)}`,
        ]),
  ];
}

/**
 * The newest of a task's comments, as many as were asked for, under a line that says which of
 * them these are and how all are read, where some are left out. They are numbered from the
 * first, so that a reader who holds some knows which are new.
 */
function commentLines(
  task: RestTask,
  comments: readonly RestComment[],
  handedIn: readonly HandedIn[],
  most: number | "all" | undefined,
): string[] {
  if (comments.length === 0) {
    return ["no comments"];
  }
  const said = comments.map((comment, nth) =>
    formatComment(comment, nth + 1, (file) => fileLine(task, comments, handedIn, comment, file)),
  );
  let first = most === "all" ? 0 : Math.max(0, said.length - (most ?? said.length));
  if (most === undefined) {
    let held = 0;
    for (let nth = said.length - 1; nth >= 0; nth -= 1) {
      held += said[nth]?.length ?? 0;
      if (held > COMMENTS_UNLESS_SAID && nth < said.length - 1) {
        first = nth + 1;
        break;
      }
    }
  }
  if (first >= said.length) {
    return [`${plural(said.length, "comment")}: ${allComments(task)}`];
  }
  const which =
    first === said.length - 1
      ? `comment ${said.length} of ${said.length}`
      : `comments ${first + 1} to ${said.length} of ${said.length}`;
  return [
    first === 0 ? "comments:" : `${which} (all: ${allComments(task)}):`,
    ...said.slice(first),
  ];
}

/** The line that prints every comment of a task. */
const allComments = (task: RestTask): string =>
  lineToRun(`console task ${task.number} --comments all`);

/**
 * What `console task <n> --comments` prints, for a reader who holds the task already: one line
 * of where it stands, what waits on it among it, and the comments that were asked for.
 */
export function formatTaskComments(
  task: RestTask,
  comments: readonly RestComment[],
  most: number | "all",
  handedIn: readonly HandedIn[] = [],
): string {
  const stands = [
    task.state,
    ...(task.dueOn === null ? [] : [`due ${task.dueOn}`]),
    ...(task.openDecisions === 0 ? [] : [`${plural(task.openDecisions, "decision")} waiting`]),
    ...(task.openRuns === 0 ? [] : [`${plural(task.openRuns, "run")} open`]),
  ].join(", ");
  return [
    `#${task.number} ${task.title} · ${stands}`,
    ...commentLines(task, comments, handedIn, most),
  ].join("\n");
}

/**
 * One task, with what was read beside it: what waits on it and who works on it before the
 * comments, of which it prints the newest and says how the rest are read (ADR-0218).
 */
export function formatTask(task: RestTask, print: TaskPrint = {}): string {
  const { page, follow, decisions, runs, comments, most, handedIn, body = "whole" } = print;
  const lines = [
    `#${task.number} ${task.title}`,
    ...underTitle(task, page, logins, print),
    ...saidByLines(task),
    ...(task.agent === null ? [] : [`written through: ${task.agent}`]),
    // Only where the member turned it on or off for this task: as their settings have it is
    // what they would expect.
    ...(follow == null || !(follow.on ? follow.all : follow.usual)
      ? []
      : [`notifications: ${follow.on ? "on" : "off"}, ${toldOfTask(follow)}`]),
  ];
  if (task.links.length > 0) {
    lines.push("links:");
    for (const link of task.links) {
      lines.push(`  ${link.label === null ? link.url : `${link.label}: ${link.url}`}`);
    }
  }
  if (task.body.trim().length > 0) {
    lines.push(...(body === "whole" ? ["", task.body.trimEnd()] : [bodyLeftOut(task)]));
  }
  const waits = [
    ...(decisions === undefined ? [] : decisionLines(task, decisions)),
    ...(runs === undefined ? [] : runLines(task, runs)),
  ];
  if (waits.length > 0) {
    lines.push("", ...waits);
  }
  if (comments !== undefined) {
    lines.push(
      "",
      ...commentLines(task, comments, handedIn ?? handedInBy(runs?.items ?? []), most),
    );
  }
  return lines.join("\n");
}

/**
 * One comment of the discussion: which it is, counted from the first, who said it, through
 * which agent and when; the whole word, set in; and each file put in it with the command that
 * reads it. Its id, which no command takes, is in `--json`.
 */
function formatComment(
  comment: RestComment,
  nth: number,
  read: (file: RestComment["files"][number]) => string,
): string {
  const who =
    comment.agent === null
      ? calledOf(comment.author)
      : `${calledOf(comment.author)} as ${comment.agent}`;
  return [
    `${nth} · ${who}, ${moment(comment.createdAt)}`,
    ...(comment.body.trim().length > 0 ? [indent(comment.body)] : []),
    ...comment.files.map(
      (attached) => `  file ${attached.file.name} (${attached.file.size} bytes): ${read(attached)}`,
    ),
  ].join("\n");
}

/** A file a run handed in, by what says whether a name means it: its name and when it was handed in. */
export interface HandedIn {
  readonly name: string;
  readonly at: string;
}

/** The files some runs handed in. */
export const handedInBy = (runs: readonly (RestRunBrief | RestRun)[]): HandedIn[] =>
  runs.flatMap((run) =>
    run.artifacts.flatMap((artifact) =>
      artifact.file === null ? [] : [{ name: artifact.file.name, at: artifact.createdAt }],
    ),
  );

/**
 * The command that reads a file of a comment: by its task and its name where the name is one word
 * of letters, digits, dots, hyphens and underscores, which every shell takes as it is, and nothing
 * later on the task has that name, another comment's file or one a run handed in, which would be
 * the one the name means; else by its id.
 */
function fileLine(
  task: RestTask,
  comments: readonly RestComment[],
  handedIn: readonly HandedIn[],
  comment: RestComment,
  file: RestComment["files"][number],
): string {
  const { name } = file.file;
  const latest = comments.flatMap((one) => one.files).findLast((one) => one.file.name === name);
  const later = handedIn.some(
    (one) => one.name === name && Date.parse(one.at) >= Date.parse(comment.createdAt),
  );
  return lineToRun(
    /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) && latest?.id === file.id && !later
      ? `console file ${task.number} ${name}`
      : `console file ${file.id}`,
  );
}

/** What a line of a run says of it: how much it reported and handed in, what it waits for, and when it was last heard from. */
function runNotes(run: RestRunBrief | RestRun): string[] {
  // A run of a listing comes without its reports, counted (`?brief=true`); a run read whole,
  // with them.
  const reports = "reportCount" in run ? run.reportCount : run.reports.length;
  const notes = [plural(reports, "report"), plural(run.artifacts.length, "artifact")];
  if (run.endedAt === null) {
    // A run that is over waits for nothing, though it was waiting when it ended.
    if (run.waitingFor !== null) {
      notes.push(`waiting for decision ${run.waitingFor}`);
    }
    notes.push(`last heard ${moment(run.lastHeardAt)}`);
  }
  return notes;
}

export function formatRunLine(run: RestRunBrief | RestRun): string {
  const notes = runNotes(run);
  return `${run.id}  ${run.status}  ${run.agent} for ${calledOf(run.person)}  task #${run.taskNumber}  (${notes.join(", ")})`;
}

/** One run in full; with where each file handed in is read, when the caller knows. */
export function formatRun(run: RestRun, fileUrl?: (artifactId: string) => string): string {
  const lines = [
    formatRunLine(run),
    `started: ${moment(run.startedAt)}${run.endedAt === null ? "" : `  ended: ${moment(run.endedAt)}`}`,
  ];
  if (run.summary !== null) {
    lines.push("", "summary:", indent(run.summary));
  }
  if (run.reports.length > 0) {
    lines.push("", "reports:");
    for (const report of run.reports) {
      lines.push(`  [${moment(report.createdAt)}]`, indent(report.body));
    }
  }
  if (run.artifacts.length > 0) {
    lines.push("", "artifacts:");
    for (const artifact of run.artifacts) {
      lines.push(`  ${formatArtifact(artifact, fileUrl)}`);
    }
  }
  return lines.join("\n");
}

/** What was handed in: the link, or the file with its size and where its bytes are read. */
export function formatArtifact(
  artifact: RestArtifact,
  fileUrl?: (artifactId: string) => string,
): string {
  const what =
    artifact.file === null
      ? (artifact.url ?? "")
      : `${artifact.file.name} (${artifact.file.size} bytes, ${artifact.file.contentType}${fileUrl === undefined ? "" : `; read at ${fileUrl(artifact.id)}`}; ${lineToRun(`console file ${artifact.id}`)})`;
  return artifact.label === null ? what : `${artifact.label}: ${what}`;
}

/** When a part of the rules was written and by whom, where a page says; nothing for the console's own. */
function rulesFacts(page: RestRules["page"]): string {
  return page === null
    ? ""
    : ` (v${page.version}, by ${writer(page.updatedBy, page.agent)}; ${moment(page.updatedAt)})`;
}

/** A part of the rules that has a text: what it is, who wrote it where someone did, and the text as it stands. */
const formatRulesPart = (head: string, page: RestRules["page"], body: string): string =>
  `${head}${rulesFacts(page)}:\n\n${body.trimEnd()}`;

/**
 * The parts of the rules as they are printed for whoever reads them (ADR-0120): what the
 * project adds where the command works in one and it adds something, the plugins' lines in the
 * language they are read in, what the organization adds where it adds something, and the
 * console's rules, which always hold.
 */
function rulesParts(rules: RestProjectRules | RestRules, language: string | null | undefined) {
  const named = "workspace" in rules;
  const workspace = named ? rules.workspace : rules;
  const project = named && rules.project.source !== "none" ? rules.project : undefined;
  const count = rules.plugins?.length ?? 0;
  const added = workspace.added ?? null;
  return {
    /** Whether the command works in a project: its rules were asked for, whether it adds any or not. */
    named,
    workspace,
    /** What the project adds, where it adds something. */
    own: project !== undefined && project.body !== null ? project : undefined,
    plugins:
      rules.plugins === undefined || count === 0
        ? undefined
        : formatRulesPlugins(rules.plugins, language),
    pluginCount: count,
    /** What the organization adds, where it adds something. */
    added: added === null ? undefined : added,
    /** The console's rules by themselves. */
    console: workspace.own ?? "",
  };
}

/**
 * The mark of the rules (ADR-0119): the first eight hex characters of a SHA-256 over what they
 * say to whoever reads them: the workspace's text whole, which is the console's rules with
 * what the organization adds (ADR-0120), what the project adds, and the plugins' lines, in the
 * language they are read in. A session that was shown the rules holds their mark, and a later
 * take of that session leaves out the rules the mark stands for; nothing but having been shown
 * them gives it. When they were written and by whom is no part of it: the same rules have the
 * same mark, and a project that adds nothing has the workspace's.
 */
export function rulesMark(
  rules: RestProjectRules | RestRules,
  language?: string | null | undefined,
): string {
  // With nothing at hand: the flags a line of the plugins' takes here are no part of what the
  // rules say, and the same rules have the same mark wherever they are read.
  const parts = withAtHand(undefined, () => rulesParts(rules, language));
  return createHash("sha256")
    .update(
      JSON.stringify([
        (parts.workspace.body ?? "").trimEnd(),
        parts.own === undefined ? null : (parts.own.body ?? "").trimEnd(),
        parts.plugins ?? null,
      ]),
    )
    .digest("hex")
    .slice(0, 8);
}

/**
 * The rules that hold, under a first line that says what follows (ADR-0119): the mark, the parts
 * in their order, which holds where they differ, and how a take in this session leaves them out.
 * What differs stands first and what always holds last (ADR-0120): what the project adds with
 * the plugins' lines, then what the organization adds, then the console's rules. An agent that
 * had read the long part once cut every later print at its head, and never saw what stood
 * after it; and where they differ it is the earlier part that holds. Who adds nothing has no
 * part, and is not said.
 */
export function formatRules(
  rules: RestProjectRules | RestRules,
  language?: string | null | undefined,
): string {
  const parts = rulesParts(rules, language);
  const mark = rulesMark(rules, language);
  const named = [
    ...(parts.own === undefined ? [] : ["what this project adds"]),
    ...(parts.plugins === undefined
      ? []
      : [
          `${plural(parts.pluginCount, "plugin")} ${!parts.named ? "you may use" : parts.own === undefined ? "bound to this project" : "bound to it"}`,
        ]),
    ...(parts.added === undefined ? [] : ["what the organization adds"]),
    "the console's",
  ];
  const follows =
    named.length === 1
      ? "the console's, and nothing is added to them."
      : `${named.join(", then ")}. Where they differ, the earlier holds.`;
  // The mark ends the line bare, so that it is copied as it is.
  const later = parts.named
    ? ` Once read, a take in this session leaves them out: ${lineToRun(`console take <number> --rules ${mark}`)}`
    : " No project is named here: what one adds stands before them.";
  return [
    `Rules ${mark}: ${follows}${later}`,
    ...(parts.own === undefined
      ? []
      : ["", formatRulesPart("What this project adds", parts.own.page, parts.own.body ?? "")]),
    ...(parts.plugins === undefined ? [] : ["", parts.plugins]),
    ...(parts.added === undefined
      ? []
      : ["", formatRulesPart("What this organization adds", parts.added.page, parts.added.body)]),
    "",
    formatRulesPart("The console's rules, which always hold", null, parts.console),
  ].join("\n");
}

/** What a take says, before the task, where it was told the mark the rules have (ADR-0119): they are left out. */
export const formatRulesLeftOut = (mark: string): string =>
  `Rules ${mark}: as this session read them, and left out. ${lineToRun("console rules")} prints them.`;

/**
 * What a take says, before the task, where it was told a mark the rules do not have (ADR-0119):
 * the rules then follow the task whole, as they do without a mark.
 */
export const formatRulesChanged = (given: string): string =>
  `The rules are not the ones marked ${given}: they changed since, or that mark is of another project's. They follow whole after the task, under the mark they have now.`;

/** How far a goal is, from its tasks: the done, the at work, and the rest, in one phrase. */
function progressOf(goal: RestGoal): string {
  const counts = goal.taskCounts;
  const total = counts.idea + counts.ready + counts.in_progress + counts.in_review + counts.done;
  const working = counts.in_progress + counts.in_review;
  return `${counts.done}/${total} done${working === 0 ? "" : `, ${working} in progress`}${counts.dropped === 0 ? "" : `, ${counts.dropped} dropped`}`;
}

/** One goal: its id, its state, its title, its category, its days, and how far it is. */
export function formatGoalLine(goal: RestGoal): string {
  const notes = [
    ...(goal.category === null ? [] : [goal.category.key]),
    ...(goal.startsOn === null ? [] : [`starts ${goal.startsOn}`]),
    goal.dueOn === null ? "no target day" : `due ${goal.dueOn}`,
    progressOf(goal),
  ];
  return `${goal.id}  ${goal.state}  ${goal.title}  (${notes.join("; ")})`;
}

/**
 * The head of a goal, as `console goal <id>` begins: its id and title, its state, category and
 * days, who set it, and how far it is; never its body. What a command that wrote on a goal
 * answers with (ADR-0218).
 */
export const formatGoalHead = (goal: RestGoal): string =>
  [
    `goal ${goal.id}: ${goal.title}`,
    `state: ${goal.state}  category: ${goal.category?.key ?? "none"}  starts: ${goal.startsOn ?? "none"}  due: ${goal.dueOn ?? "none"}  set by: ${calledOf(goal.createdBy)}${through(goal.agent)}`,
    `progress: ${progressOf(goal)}`,
  ].join("\n");

/**
 * What `console goal edit` answers (ADR-0218): which fields it sent, by the words of their
 * flags, then the goal's head as it stands now, never its body.
 */
export const formatGoalChanged = (goal: RestGoal, fields: readonly string[]): string =>
  `Changed on goal ${goal.id}: ${fields.join(", ")}.\n${formatGoalHead(goal)}`;

/** One goal in full; with the tasks that work towards it, when given. */
export function formatGoal(goal: RestGoal, tasks?: readonly RestTaskBrief[]): string {
  const lines = [formatGoalHead(goal)];
  if (goal.body.trim().length > 0) {
    lines.push("", goal.body.trimEnd());
  }
  if (tasks !== undefined) {
    lines.push("", tasks.length === 0 ? "tasks: none" : "tasks:");
    for (const task of tasks) {
      lines.push(`  ${formatTaskLine(task)}`);
    }
  }
  return lines.join("\n");
}

/** One category: its key, what people call it, and its colour. */
export function formatCategoryLine(category: RestCategory): string {
  return `${category.key}  ${category.name}  (${category.color})`;
}

/** What a plate is printed with, beside itself. */
interface PlateReader {
  /** Today, by the workspace's clock where it is known: what a task due before it is late by. */
  readonly today: string;
  /** The login of whoever reads their own plate, where it is known: a run of theirs is said as theirs. */
  readonly login?: string | undefined;
}

/** Who is at work on a task of a plate, in a few words; how many runs are open on it where the console says no more. */
function atWork(task: RestTask, runs: RestWork["runs"], reader: PlateReader): string[] {
  if (runs === undefined) {
    return task.openRuns === 0 ? [] : [`${plural(task.openRuns, "run")} open`];
  }
  const open = runs.filter((run) => run.taskId === task.id);
  if (open.length === 0) {
    // Said of a task that is called work and has nobody at it.
    return task.state === "in_progress" ? ["no run"] : [];
  }
  return open.map((run) => {
    const whose = run.person.login === reader.login ? "your" : `${calledOf(run.person)}'s`;
    return `${whose} run ${run.waitingFor === null ? "is open" : "waits for a decision"}`;
  });
}

/**
 * One task of a plate, in a line: where it stands before what it is called, who is at work on
 * it, what waits on it and by when it is due, so that what comes next is chosen from the list.
 */
function plateLine(
  { project, task }: RestWork["tasks"][number],
  runs: RestWork["runs"],
  reader: PlateReader,
  /** Whether the list is of what is up for a verdict: each is in review, for whom the list names. */
  verdict = false,
): string {
  const judge = task.reviewer ?? task.owner;
  // Those a run waits for are said with the run: what is counted beside it is every other.
  const ofRuns = new Set(
    (runs ?? []).flatMap((run) =>
      run.taskId === task.id && run.waitingFor !== null ? [run.waitingFor] : [],
    ),
  ).size;
  const others = task.openDecisions - ofRuns;
  const stands = [
    ...(verdict
      ? []
      : [
          task.state === "in_review" && judge.login !== reader.login
            ? `in_review, ${calledOf(judge)} judges`
            : task.state,
        ]),
    ...atWork(task, runs, reader),
    ...(others > 0
      ? [`${plural(others, ofRuns === 0 ? "decision" : "other decision")} waiting`]
      : []),
    ...(task.dueOn === null
      ? []
      : [`due ${task.dueOn}${task.dueOn < reader.today ? " and late" : ""}`]),
    ...(task.priority === "normal" ? [] : [task.priority]),
  ];
  return `  ${project.key} #${task.number}  ${stands.length === 0 ? "" : `${stands.join(", ")}  `}${task.title}`;
}

/** The tasks of a plate that are not up for the verdict of whose it is: those stand in a list of their own. */
const toWorkOn = (work: Pick<RestWork, "tasks" | "reviews">): RestWork["tasks"] =>
  work.tasks.filter(({ task }) => !work.reviews.some((review) => review.task.id === task.id));

/**
 * What is on a person's plate, what waits for them first: the decisions that wait for their
 * answer, the tasks that are up for their verdict where there are any (ADR-0215), and their open
 * tasks, each with who is at work on it.
 */
export function formatWork(work: RestWork, reader: PlateReader): string {
  const lines: string[] =
    work.decisions.length === 0
      ? ["No decision waits for you."]
      : [
          "decisions that wait for you:",
          ...work.decisions.map(
            ({ project, decision }) =>
              `  ${project.key}  ${decision.question} (asked by ${asker(decision)}${addressed(decision)}, since ${moment(decision.createdAt)}; ${lineToRun(`console decision ${decision.id}`)})`,
          ),
        ];
  const { reviews, runs } = work;
  const tasks = toWorkOn(work);
  if (reviews.length > 0) {
    // A review with a decision about its task waiting (ADR-0255) is judged after the answer:
    // said where there is one, since a session that begins here asked nothing itself.
    const waits = reviews.some(({ task }) => task.openDecisions > 0);
    lines.push(
      "",
      `up for your verdict, given with ${lineToRun("console task pass")} or ${lineToRun("console task back")}${waits ? "; one with a decision waiting, after its answer" : ""}:`,
    );
    lines.push(...reviews.map((one) => plateLine(one, runs, reader, true)));
  }
  lines.push(
    "",
    ...(tasks.length === 0
      ? ["No open task is yours to work on."]
      : ["tasks you work on:", ...tasks.map((one) => plateLine(one, runs, reader))]),
  );
  return lines.join("\n");
}

/**
 * Another person's plate: their open tasks, each with its project, and what is up for their
 * verdict where there is any (ADR-0253), so that whoever oversees them sees what waits on them;
 * no decisions, which wait for anyone.
 */
export function formatPersonWork(
  person: Parameters<typeof calledOf>[0],
  work: RestPersonWork,
  today: string,
): string {
  const called = calledOf(person);
  const line = (verdict: boolean) => (one: RestWork["tasks"][number]) =>
    plateLine(one, work.runs, { today }, verdict);
  const tasks = toWorkOn(work);
  const lines =
    tasks.length === 0
      ? [`No open task is ${called}'s to work on.`]
      : [`tasks ${called} works on:`, ...tasks.map(line(false))];
  if (work.reviews.length > 0) {
    lines.push("", `up for ${called}'s verdict:`, ...work.reviews.map(line(true)));
  }
  return lines.join("\n");
}

/** The agent a thing came through, beside the person (ADR-0056); nothing when they did it themselves. */
const through = (agent: string | null): string => (agent === null ? "" : ` through ${agent}`);

/** The logins of everyone a decision is addressed to, with commas between. */
export const deciderLogins = (decision: RestDecision): string =>
  decision.deciders.map(calledOf).join(", ");

/** Whom a decision is for, where that is not the one who asked alone (ADR-0042, ADR-0057). */
const addressed = (decision: RestDecision, people = logins): string =>
  decision.deciders.every((person) => person.id === decision.raisedBy.id)
    ? ""
    : `, for ${people(decision.deciders)}`;

/**
 * One decision in a line, with when it was asked: a decision that waits holds a run, and whoever
 * is told what is on their plate is told since when each one waits.
 */
export function formatDecisionLine(decision: RestDecision): string {
  const state = decision.answer === null ? "waiting" : `answered ${decision.answer.option}`;
  return `${decision.id}  ${state}  ${decision.question}  (asked by ${asker(decision)}${addressed(decision)}, at ${moment(decision.createdAt)})`;
}

/**
 * The most characters `console task <number> --brief` prints, whatever the task carries
 * (ADR-0218), which a test holds it to: what is past it is cut and counted here, never the
 * bound raised to fit.
 */
export const TASK_BRIEF_AT_MOST = 2_400;
/** The most decisions a task's brief names, and the most characters it prints of a question and of a run's summary. */
const BRIEF_DECISIONS_AT_MOST = 3;
const BRIEF_QUESTION_AT_MOST = 120;
const BRIEF_SUMMARY_AT_MOST = 200;
/** The most people a line of a task's brief names, the workers or whom a decision is for: the rest are counted. */
const BRIEF_PEOPLE_AT_MOST = 3;

/** Words on one line, no longer than so many characters: what is past them is an ellipsis. */
function cut(words: string, atMost: number): string {
  const flat = words.replaceAll(/\s+/g, " ").trim();
  return flat.length > atMost ? `${firstOf(flat, atMost - 1)}…` : flat;
}

/** The first few people of a line of a brief, by name, and how many more there are. */
const someOf = (people: readonly RestPerson[]): string =>
  people.length <= BRIEF_PEOPLE_AT_MOST
    ? logins(people)
    : `${logins(people.slice(0, BRIEF_PEOPLE_AT_MOST))} and ${people.length - BRIEF_PEOPLE_AT_MOST} more`;

/** What a task's brief is made of, beside the task: what waits on it, its latest run, its discussion. */
export interface TaskBrief {
  /** The decisions about the task that wait, the first of them. */
  readonly waiting: readonly RestDecision[];
  /** The latest run on it, or nothing where none ever began. */
  readonly run: RestRunBrief | undefined;
  readonly comments: readonly RestComment[];
  /** The address of the task's page, where the command knows it. */
  readonly page: string | undefined;
  /** What it is part of and works towards, by name where that was read. */
  readonly near?: TaskNeighbours | undefined;
  /** The command that reads the task whole, as a line to run. */
  readonly whole: string;
}

/**
 * A task in brief (ADR-0218), for a reader whose question is where it stands: its head, the
 * decisions that wait on it, its latest run with how it stands or ended, how many comments it
 * has and when the last was written, and the command that reads it whole. Never the body, a
 * comment's words or a report; a question and a summary are a line each, cut, and a line of
 * people names the first few. Whatever is still past the bound, people's names as long as a
 * login may be, is cut there and counted, and the line that reads the task whole is kept.
 */
export function formatTaskBrief(task: RestTask, brief: TaskBrief): string {
  const lines = [formatTaskHead(task, brief.page, brief.near, someOf)];
  const waiting = Math.max(task.openDecisions, brief.waiting.length);
  lines.push(waiting === 0 ? "decisions waiting: none" : `decisions waiting: ${waiting}`);
  const named = brief.waiting.slice(0, BRIEF_DECISIONS_AT_MOST);
  for (const decision of named) {
    lines.push(
      `  ${decision.id}  ${cut(decision.question, BRIEF_QUESTION_AT_MOST)}  (asked by ${asker(decision)}${addressed(decision, someOf)}, at ${moment(decision.createdAt)})`,
    );
  }
  if (waiting > named.length) {
    lines.push(`  ... ${waiting - named.length} more`);
  }
  const { run } = brief;
  if (run === undefined) {
    lines.push("runs: none");
  } else {
    lines.push(`latest run: ${formatRunLine(run)}`);
    if (run.endedAt !== null) {
      lines.push(
        `  ended: ${moment(run.endedAt)}${run.summary === null ? "" : `  summary: ${cut(run.summary, BRIEF_SUMMARY_AT_MOST)}`}`,
      );
    }
  }
  const last = brief.comments.at(-1);
  lines.push(
    last === undefined
      ? "comments: none"
      : `comments: ${brief.comments.length}, the last by ${calledOf(last.author)} at ${moment(last.createdAt)}`,
  );
  const whole = `Its body and its latest comments: ${brief.whole}`;
  const said = lines.join("\n");
  if (said.length + 1 + whole.length <= TASK_BRIEF_AT_MOST) {
    return `${said}\n${whole}`;
  }
  // The note's count is five digits at the most, which the room kept for it allows.
  const kept = firstOf(said, Math.max(0, TASK_BRIEF_AT_MOST - whole.length - 70));
  return `${kept}\n... cut here: ${said.length - kept.length} characters more\n${whole}`;
}

/** The options, one a line; the person's own answer, when they wrote one, is the last and says so. */
export function formatOptions(decision: RestDecision): string {
  return decision.options
    .map(
      (option) =>
        `  ${option.id}) ${option.label}${option.key === undefined ? "" : `  [${option.key}]`}${option.own === true ? "  (the person's own answer, not one given)" : ""}`,
    )
    .join("\n");
}

/**
 * The answer, with who gave it, and that it is an answer of their own when it is; or that there
 * is none yet. An answer written for a person by their agent says what they chose and is no
 * copy of what they said (ADR-0210), so the line does not call it their words.
 */
export function formatAnswer(decision: RestDecision): string {
  const { answer, revision } = decision;
  // Beside the text it is of (ADR-0055), and nowhere the text is not printed: an answer that
  // names it is to a question that was read.
  const lines = [
    revision === undefined
      ? answeredLine(decision)
      : `${answeredLine(decision)} Changed since it was asked: answer it with --revision ${revision}.`,
  ];
  if (answer !== null && answer.note !== null && answer.note.length > 0) {
    lines.push(`Note: ${answer.note}`);
  }
  return lines.join("\n");
}

/** The answer on one line, its note left out; or whom the decision waits for. */
function answeredLine(decision: RestDecision): string {
  const { answer } = decision;
  if (answer === null) {
    return `waits for ${deciderLogins(decision)}.${decision.cost?.mayAnswer === false ? " Not yours to answer." : ""}`;
  }
  const chosen = decision.options.find((option) => option.id === answer.option);
  return `Answered: ${answer.option}) ${chosen?.label ?? answer.option}${chosen?.own === true ? ", their own answer" : ""}, by ${namedTo(`${calledOf(answer.by)}${through(answer.agent)}`, answer.supervisor, decision.cost !== undefined)} at ${moment(answer.at)}`;
}

/** Who wrote what followed a decision, through what, and to an agent account whether they supervise it. */
const followedBy = (by: RestPerson, decision: RestDecision): string =>
  namedTo(`${calledOf(by)}${through(decision.outcomeAgent)}`, decision.outcomeSupervisor);

/** The first lines of a decision, whole or where it stands: its question, who asked it and when, and its page. */
const decisionHead = (decision: RestDecision, page: string | undefined): string[] => [
  `decision ${decision.id}: ${decision.question}`,
  `asked by ${asker(decision)}${addressed(decision)}${decision.taskNumber === null ? "" : `, about task #${decision.taskNumber}`}, at ${moment(decision.createdAt)}`,
  // What an agent account may not do on its own word (ADR-0374).
  ...(decision.cost === undefined ? [] : [`cost: ${decision.cost.for}`]),
  ...(page === undefined ? [] : [pageLine(page)]),
];

/**
 * What a command that wrote on a decision answers (ADR-0218): `console answer`, and
 * `console decision <id>` with `--outcome` or `--to`. Its first lines, as the decision whole
 * begins, then where it stands now: its answer, or whom it waits for, and who wrote what followed
 * and when. Never its body, its options, an answer's note or what followed, which the caller has
 * just typed or read before it wrote; `console decision <id>` prints the decision whole.
 */
export function formatDecisionStands(
  decision: RestDecision,
  options: { readonly page?: string | undefined } = {},
): string {
  const lines = [...decisionHead(decision, options.page), answeredLine(decision)];
  if (decision.outcome !== null && decision.outcome.trim().length > 0) {
    // Who wrote it and when, where the board kept it.
    const by = decision.outcomeBy === null ? "" : ` by ${followedBy(decision.outcomeBy, decision)}`;
    const at = decision.outcomeAt === null ? "" : ` at ${moment(decision.outcomeAt)}`;
    lines.push(`what followed: written${by}${at}`);
  }
  return lines.join("\n");
}

/**
 * The address of a task's or a decision's page, on a line of its own: what an agent gives a
 * person to open, in place of the console's front page, or of a number a git host would take
 * for an issue of its own.
 */
export const pageLine = (page: string): string => `page: ${page}`;

/**
 * One decision in full. A decision reached at its own address (ADR-0068), outside the project the
 * command works in, names its files with the command that reads them there, by the decision too:
 * the project's own address knows nothing of it.
 */
export function formatDecision(
  decision: RestDecision,
  options: {
    readonly atItsAddress?: boolean;
    /** The address of the decision's page at the console, where the command knows it. */
    readonly page?: string | undefined;
  } = {},
): string {
  const reads = (fileId: string): string =>
    options.atItsAddress === true
      ? lineToRun(`console file ${fileId} --decision ${decision.id}`)
      : lineToRun(`console file ${fileId}`);
  const lines = decisionHead(decision, options.page);
  if (decision.body.trim().length > 0) {
    lines.push("", decision.body.trimEnd());
  }
  // The files put on it (ADR-0055), each with the command that reads it.
  const { files } = decision;
  if (files.length > 0) {
    lines.push(
      "",
      ...files.map(
        (attached) =>
          `file: ${attached.file.name} (${attached.file.size} bytes, ${attached.file.contentType}): ${reads(attached.id)}`,
      ),
    );
  }
  lines.push("", "options:", formatOptions(decision), "", formatAnswer(decision));
  if (decision.outcome !== null && decision.outcome.trim().length > 0) {
    lines.push("", "what followed:", indent(decision.outcome));
    if (decision.outcomeBy !== null && decision.outcomeAt !== null) {
      lines.push(
        indent(
          `written by ${followedBy(decision.outcomeBy, decision)} at ${moment(decision.outcomeAt)}`,
        ),
      );
    }
  }
  return lines.join("\n");
}

/** Who wrote a version, and through which agent. */
const writer = (by: Pick<RestPerson, "login" | "handle">, agent: string | null): string =>
  agent === null ? calledOf(by) : `${agent} for ${calledOf(by)}`;

/** One document in a list: its path, its title, its version, who wrote it last and when. */
export function formatDocumentLine(document: RestDocumentSummary): string {
  const notes = [`v${document.version}`, `by ${writer(document.updatedBy, document.agent)}`];
  if (document.archivedAt !== null) {
    notes.push("archived");
  }
  return `${document.path}  ${document.title}  (${notes.join(", ")}; ${moment(document.updatedAt)})`;
}

/** A folder's folders and pages, or the pages a search found. */
export function formatDocuments(listing: RestDocuments): string {
  if (listing.folders.length === 0 && listing.items.length === 0) {
    return "No pages here.";
  }
  const lines = listing.folders.map((folder) => `${folder}/`);
  for (const document of listing.items) {
    lines.push(formatDocumentLine(document));
  }
  return lines.join("\n");
}

/** One document in full: its latest version, what it links to, what refers to it, and its files. */
export function formatDocument(
  document: RestDocument,
  fileUrl?: (fileId: string) => string,
): string {
  const lines = [
    `${document.path}: ${document.title}`,
    `version ${document.version}, by ${writer(document.updatedBy, document.agent)} at ${moment(document.updatedAt)}${document.archivedAt === null ? "" : `; archived ${moment(document.archivedAt)}`}`,
    `id: ${document.id}`,
  ];
  if (document.body.trim().length > 0) {
    lines.push("", document.body.trimEnd());
  }
  if (document.links.length > 0) {
    lines.push("", "refers to:");
    for (const link of document.links) {
      lines.push(
        `  ${link.path}${link.title === null ? "  (no page there yet)" : `  ${link.title}`}`,
      );
    }
  }
  if (document.backlinks.length > 0) {
    lines.push("", "referred to by:");
    for (const backlink of document.backlinks) {
      lines.push(
        `  ${backlink.kind} ${backlink.kind === "task" ? `#${backlink.number ?? "?"}` : (backlink.path ?? backlink.id)}  ${backlink.title}`,
      );
    }
  }
  if (document.files.length > 0) {
    lines.push("", "files:");
    for (const attached of document.files) {
      const where = fileUrl === undefined ? "" : `; read at ${fileUrl(attached.id)}`;
      const what = `${attached.file.name} (${attached.file.size} bytes, ${attached.file.contentType}${where})`;
      lines.push(`  ${attached.label === null ? what : `${attached.label}: ${what}`}`);
    }
  }
  return lines.join("\n");
}

export function formatVersionLine(version: RestVersionSummary): string {
  return `v${version.number}  ${version.title}  (by ${writer(version.author, version.agent)}; ${moment(version.createdAt)})`;
}

/** One version of a document, with its body as it was. */
export function formatVersion(path: string, version: RestVersion): string {
  const lines = [`${path}: ${version.title}`, formatVersionLine(version)];
  if (version.body.trim().length > 0) {
    lines.push("", version.body.trimEnd());
  }
  return lines.join("\n");
}

/** The text of one path across the pages a skill came in: the fragments joined in order. */

// ---- The plugins (docs/specs/plugins/rest-and-command.md, "The command") ----

/** A text in the person's language, else in English, else the first the manifest has; nothing for none. */
export function localized(
  texts: Readonly<Record<string, string>> | null | undefined,
  language: string | null | undefined,
): string {
  if (texts === null || texts === undefined) {
    return "";
  }
  const tag = language ?? "en";
  return texts[tag] ?? texts[tag.split("-")[0] ?? tag] ?? texts.en ?? Object.values(texts)[0] ?? "";
}

/** What a notice of a plugin is to its reader, before its name: a tone this command does not know is one to know. */
const NOTICE_WORDS: Readonly<Record<string, string>> = { todo: "to do", warning: "warning" };

/** A notice as it stands for the reader, of every item it is about, the last shown first. */
type NoticeOfItems = readonly [RestPluginNotice, ...RestPluginNotice[]];

/** The notices of a plugin, each once, with all it stands for. */
function noticesByKey(plugin: Pick<RestPlugin, "notices">): readonly NoticeOfItems[] {
  const notices = new Map<string, NoticeOfItems>();
  for (const notice of plugin.notices ?? []) {
    const before = notices.get(notice.key);
    notices.set(notice.key, before === undefined ? [notice] : [...before, notice]);
  }
  return [...notices.values()];
}

/** What a notice says, and by which item where a command sees to it, which may ask for that. */
const noticeSays = (
  { item, command, description }: RestPluginNotice,
  language: string | null | undefined,
): string =>
  `${localized(description, language)}${command === null || item === "" ? "" : ` (${item})`}`;

/** What each of a notice that stands more than once, or for an item, says, a line each: nothing for one about one thing alone, whose name says it. */
export const noticeItemLines = (
  notices: readonly RestPluginNotice[],
  language: string | null | undefined,
): string[] =>
  notices.length === 1 && notices[0]?.item === ""
    ? []
    : notices.map((notice) => `  ${noticeSays(notice, language)}`);

/**
 * A plugin's notice (ADR-0337), as what it is to the reader, its name, of how many things it is
 * where of several, and where it is seen to: with its command, whole, where it has one, on its
 * page of the console where a person sees to it there alone, and nowhere where it is only read.
 * With its key where `keyed`, for what takes it.
 */
function noticeLine(
  plugin: string,
  [notice, ...others]: NoticeOfItems,
  language: string | null | undefined,
  { keyed = false }: { readonly keyed?: boolean } = {},
): string {
  const several = others.length === 0 ? "" : ` (${others.length + 1} of them)`;
  const what = Object.hasOwn(NOTICE_WORDS, notice.tone) ? NOTICE_WORDS[notice.tone] : "notice";
  const way =
    notice.command !== null
      ? `, ${lineToRun(`console plugin ${plugin} ${notice.command}`)}`
      : notice.page !== null
        ? `, on the console's page ${pluginHref(plugin, notice.page)}`
        : "";
  return `${what}${keyed ? ` (${notice.key})` : ""}: ${localized(notice.name, language)}${several}${way}`;
}

/** One plugin in a line: its key, its name and version, its state, the roles held in it, its problems, and what it has to say to the reader. */
export function formatPluginLine(plugin: RestPlugin, language: string | null | undefined): string {
  const notes = [
    plugin.roles.length === 0 ? undefined : `roles: ${plugin.roles.join(", ")}`,
    plugin.console === null || plugin.console === undefined
      ? undefined
      : `console: ${plugin.console}`,
    plugin.problems.length === 0 ? undefined : `problems: ${plugin.problems.join("; ")}`,
    ...noticesByKey(plugin).map((notice) => noticeLine(plugin.key, notice, language)),
  ].filter((note): note is string => note !== undefined);
  return `${plugin.key}  ${localized(plugin.name, language)} ${plugin.version}  ${plugin.state}${notes.length === 0 ? "" : `  ${notes.join("  ")}`}`;
}

/** The plugins one may use, a line each, and how to go on. */
export function formatPlugins(plugins: RestPlugins, language: string | null | undefined): string {
  if (plugins.items.length === 0) {
    return "This console has no plugins you may use.";
  }
  return [
    ...plugins.items.map((plugin) => formatPluginLine(plugin, language)),
    "",
    `One plugin, with its commands: ${lineToRun("console plugin <key>")}. One command in full: ${lineToRun("console plugin <key> help <command>")}.`,
  ].join("\n");
}

/**
 * How a command or a query of a plugin is given, as help prints it: the positionals, then the
 * flags. In brief, for a listing that would be long with them all, the positionals and the
 * required flags alone, the rest as `[options]`, since `help <command>` has them.
 */
export function formatOperationUsage(
  key: string,
  operation: RestPluginOperation,
  { brief = false }: { readonly brief?: boolean } = {},
): string {
  const entries = Object.entries(operation.args);
  const shown = brief ? entries.filter(([, arg]) => arg.positional || !arg.optional) : entries;
  const usage = [
    ...shown.filter(([, arg]) => arg.positional).map(([name, arg]) => argUsage(name, arg)),
    ...shown.filter(([, arg]) => !arg.positional).map(([name, arg]) => argUsage(name, arg)),
    ...(brief && shown.length < entries.length ? ["[options]"] : []),
  ];
  return lineToRun(
    `console plugin ${key} ${operation.name}${usage.map((part) => ` ${part}`).join("")}`,
  );
}

/** What an argument takes, in a line: its form, its type with its bounds, and what it is for. */
function formatArgLine(name: string, arg: RestPluginArg): string {
  const kind = (description: RestPluginArg): string => {
    switch (description.type) {
      case "text":
      case "markdown":
        return `${description.type}${description.max === undefined ? "" : `, up to ${description.max} characters`}${description.secret === true ? ", hidden in the event" : ""}`;
      case "number": {
        const bounds = [
          description.integer === true ? "whole" : undefined,
          description.min === undefined ? undefined : `from ${description.min}`,
          description.max === undefined ? undefined : `to ${description.max}`,
        ].filter((bound): bound is string => bound !== undefined);
        return `number${bounds.length === 0 ? "" : ` (${bounds.join(", ")})`}`;
      }
      case "boolean":
        return "true or false; the flag alone is true";
      case "enum":
        return `one of ${(description.options ?? []).join(", ")}`;
      case "day":
        return "a day as YYYY-MM-DD";
      case "person":
        return "a login, or me";
      case "project":
        return "a project's key";
      case "record":
        return `the id of a record of ${description.collection ?? "a collection"}`;
      case "file":
        return "a file: --file <path>, or - for standard input";
      case "list":
        return `a list of ${description.of === undefined ? "items" : kind(description.of)}${description.max === undefined ? "" : `, up to ${description.max}`}; the flag given again, or commas between`;
      default:
        return description.type;
    }
  };
  const about = arg.about === undefined ? "" : `: ${arg.about}`;
  return `  ${argUsage(name, arg)}  ${kind(arg)}${arg.optional ? ", optional" : ""}${about}`;
}

/** How many characters the lines of a plugin's commands take with every option, before the options are left to the help of each. */
const PLUGIN_USAGES_AT_MOST = 1_500;

/**
 * The commands and queries of a plugin, each with what it is for, and what the help of one adds:
 * with every option where that is quickly read, so that one is typed from its line with no page
 * of its own opened first, and else in brief.
 */
function operationLines({ key, operations }: Pick<RestPluginDetail, "key" | "operations">): {
  readonly lines: readonly string[];
  readonly more: string;
} {
  const whole = operations.map((operation) => formatOperationUsage(key, operation));
  const brief = whole.reduce((length, line) => length + line.length, 0) > PLUGIN_USAGES_AT_MOST;
  const usages = brief
    ? operations.map((operation) => formatOperationUsage(key, operation, { brief }))
    : whole;
  return {
    lines: operations.flatMap(({ kind, about }, at) => [
      usages[at] ?? "",
      `    ${kind === "query" ? "[query] " : ""}${about}`,
    ]),
    more: `${brief ? "One in full, with every option" : "What an argument takes, where its name does not say it"}: ${lineToRun(`console plugin ${key} help <command>`)}.`,
  };
}

/** One command or query of a plugin in full, as `console help <command>` prints one; or every one in a line. */
export function formatPluginHelp(detail: RestPluginDetail, name: string | undefined): string {
  if (name === undefined) {
    if (detail.operations.length === 0) {
      return `${detail.key} has no command or query you may run.`;
    }
    const { lines, more } = operationLines(detail);
    return [...lines, "", more].join("\n");
  }
  const operation = detail.operations.find((candidate) => candidate.name === name);
  if (operation === undefined) {
    return `${detail.key} has no command or query ${name} you may run.`;
  }
  const args = Object.entries(operation.args);
  const parts = [
    formatOperationUsage(detail.key, operation),
    "",
    `${operation.kind === "query" ? "A query: reads only, and answers JSON. " : "A command. "}${operation.about}`,
  ];
  if (args.length > 0) {
    parts.push(
      "",
      "Arguments (a positional one by its place, the others as --<name> <value> or --<name>=<value>):",
      ...args.map(([argName, arg]) => formatArgLine(argName, arg)),
    );
  }
  if (operation.roles !== null) {
    parts.push("", `Roles: ${operation.roles.join(", ")}`);
  }
  parts.push(
    "",
    operation.kind === "query"
      ? "Prints the answer as JSON; a query that answers a file saves it under its name."
      : `Prints what the command says; --json prints its data. A command that raised a decision prints its id and exits with 3: ${lineToRun("console decision <id> --wait 100")} waits for the answer.`,
  );
  return parts.join("\n");
}

/** When a secret was set, from where where it was sealed from an answer, and when it expires: never what it holds. */
function secretStanding(standing: {
  readonly setAt: string | null;
  readonly source: string | null;
  readonly expiresAt: string | null;
}): string {
  return `set${standing.setAt === null ? "" : ` ${moment(standing.setAt)}`}${
    standing.source === null || standing.source === "administrator"
      ? ""
      : ` from ${standing.source}`
  }${standing.expiresAt === null ? "" : `, expires ${moment(standing.expiresAt)}`}`;
}

/**
 * A setting in a line: its key and type, what it holds or whether it is set, and its name; for a
 * secret kept per key (ADR-0111), how many keys of how many, and a line under it for each key.
 */
export function formatPluginSettingLine(
  setting: RestPluginSetting,
  language: string | null | undefined,
): string {
  if (setting.keyed !== null && setting.keys !== null) {
    return [
      `  ${setting.key} (secret, per key): ${setting.keys.length} of ${setting.keyed.max} keys  ${localized(setting.name, language)}`,
      ...setting.keys.map((kept) => `    ${kept.key}: ${secretStanding(kept)}`),
    ].join("\n");
  }
  const holds =
    setting.type === "secret"
      ? setting.set
        ? secretStanding(setting)
        : "not set"
      : setting.set
        ? setting.value === null
          ? "set"
          : JSON.stringify(setting.value)
        : setting.default === null
          ? "not set"
          : `default ${JSON.stringify(setting.default)}`;
  return `  ${setting.key} (${setting.type}${setting.required ? ", required" : ""}): ${holds}  ${localized(setting.name, language)}`;
}

/** A grant in a line: its id, the role, whom it is to, since when. */
export function formatPluginGrantLine(grant: RestPluginGrant): string {
  const whom =
    grant.plugin !== null
      ? `the plugin ${grant.plugin}`
      : grant.team !== null
        ? `the team ${grant.team.key}`
        : grant.person !== null
          ? `person ${calledOf(grant.person)}`
          : grant.project !== null
            ? `the members of ${grant.project.key}`
            : "everyone";
  return `${grant.id}  ${grant.role} to ${whom}  since ${moment(grant.createdAt)}`;
}

/** A team in a line (ADR-0073): its key (ADR-0074), its name, how many are in it, and their logins. */
export function formatTeamLine(team: RestTeam, loginOf: ReadonlyMap<string, string>): string {
  const logins = team.memberIds.map((id) => loginOf.get(id) ?? id);
  const count = team.memberIds.length === 1 ? "1 member" : `${team.memberIds.length} members`;
  return `${team.key}  ${team.name}  ${count}${logins.length === 0 ? "" : `: ${logins.join(", ")}`}`;
}

/**
 * A job of a plugin in a line (ADR-0128): its name and how often it runs, how its last run went
 * and since when it has failed where it keeps failing, and when it runs next.
 */
export function formatPluginJobLine(job: RestPluginJob): string {
  const schedule = `every ${job.every}${job.at === null ? "" : ` at ${job.at}`}`;
  const last =
    job.lastRunAt === null || job.lastOutcome === null
      ? "has not run yet"
      : `last run ${moment(job.lastRunAt)}: ${job.lastOutcome}${
          job.lastOutcome === "failed" && job.failedSince !== null
            ? `, failing since ${moment(job.failedSince)}`
            : ""
        }`;
  return `  ${job.name}  ${schedule}  ${last}  next: ${job.nextAt === null ? "not scheduled" : moment(job.nextAt)}`;
}

/** What an event of a plugin says, after its kind: what failed, which command and how it ended, else what it carries. */
function pluginEventSays(event: RestEvent): string {
  const data = event.data;
  if (event.kind === "plugin.failed") {
    return data.problem ?? "";
  }
  if (event.kind === "plugin.command") {
    return `${data.command ?? "?"} ${data.outcome ?? "?"}${data.code === undefined ? "" : ` (${data.code})`}${
      data.durationMs === undefined ? "" : `, ${data.durationMs} ms`
    }`;
  }
  const carried = JSON.stringify(data);
  return carried === "{}" ? "" : carried.length > 300 ? `${carried.slice(0, 300)}...` : carried;
}

/** Who did what an event says, as a line names them: the member, with the agent they acted as, whoever runs the console, or the console. */
const eventBy = (event: RestEvent): string =>
  event.actor === null
    ? byNoMember(event).replace(/^[A-Z]/, (first) => first.toLowerCase())
    : `${calledOf(event.actor)}${event.agent === null ? "" : ` as ${event.agent}`}`;

/** One event of a plugin in a line: its number, when, its kind, who did it and through what, and what it says. */
export function formatPluginEventLine(event: RestEvent): string {
  const says = pluginEventSays(event);
  return `#${event.id}  ${moment(event.createdAt)}  ${event.kind}  ${eventBy(event)}${says === "" ? "" : `  ${says}`}`;
}

/**
 * A page of a plugin's events, newest first (ADR-0128), of one kind where one was asked for:
 * what `console plugin <key> events` prints, with how to read on. The console answers what the
 * caller may read and says nothing of the rest, so an empty page is said as that, and never as
 * a plugin that has no events.
 */
export function formatPluginEvents(
  key: string,
  page: RestEvents,
  asked: { readonly kind: string | undefined; readonly limit: number; readonly offset: number },
): string {
  if (page.items.length === 0) {
    const none = `No ${asked.kind === undefined ? "" : `${asked.kind} `}event of ${key} that you may read${
      asked.offset > 0 ? ", that far back" : ""
    }.`;
    return `${none}${formatMore(page.more, asked.limit, asked.offset)}`;
  }
  return `${page.items.map(formatPluginEventLine).join("\n")}${formatMore(page.more, asked.limit, asked.offset)}`;
}

/**
 * One notification in a line (ADR-0157): its id, which `--read` takes; whether the member read
 * it; when; why they are told, the kind and that they turned the task on where that is why; the
 * project's key where it happened in one; and what happened, who did it and then the feed's own
 * sentence for the event. What an event carries is what someone wrote, so the line is kept one.
 * A task is named in the sentence by its number; a decision is not, so its id follows, which
 * the commands that read and answer it take.
 */
export function formatNotificationLine(notification: RestNotification): string {
  const { event, project } = notification;
  const why = `${notification.kind}${notification.followed ? " (followed)" : ""}`;
  const says = describeEvent(event, en, moment);
  // What the console told of its own accord says itself what it is of (ADR-0404).
  const happened = (
    event.kind === "workspace.notified" ? says : `${eventBy(event)} ${says}`
  ).replaceAll(/\s+/g, " ");
  const decision = event.decisionId === null ? "" : `  (decision ${event.decisionId})`;
  return `${notification.id}  ${notification.readAt === null ? "unread" : "read"}  ${moment(notification.createdAt)}  ${why}  ${project === null ? "" : `${project.key}  `}${happened}${decision}`;
}

/**
 * A page of one's notifications, the newest first: a line each, then how many are not read
 * yet, with what marks them read where some are, and how the next page is asked for.
 */
export function formatNotifications(
  page: RestNotifications,
  asked: { readonly unread: boolean; readonly limit: number; readonly offset: number },
): string {
  const more = formatMore(page.more, asked.limit, asked.offset);
  if (page.items.length === 0) {
    return `${asked.unread ? "No unread notifications" : "No notifications"}${asked.offset > 0 ? " that far back" : ""}.${more}`;
  }
  const unread =
    page.unread === 0
      ? "None unread."
      : `${page.unread} unread. Mark read: ${lineToRun("console notifications --read <id> [<id>...]")}, or --read-all.`;
  return `${page.items.map(formatNotificationLine).join("\n")}\n${unread}${more}`;
}

/** How many of what stands a listing of notifications says before it: the rest is said by its number. */
const NOTICES_SAID = 5;

/**
 * What stands for the member that broke or is about to end (ADR-0404), over their notifications:
 * a line each, the gravest first; nothing at all where nothing does.
 */
export function formatStandingNotices(standing: RestNotices | undefined): string {
  const lines = (standing?.items ?? []).flatMap((notice) => {
    const says = noticeWords(notice, en, moment)?.says.replaceAll(/\s+/g, " ");
    return says === undefined ? [] : [`- ${says}`];
  });
  const rest = lines.length - NOTICES_SAID + (standing?.more ?? 0);
  return lines.length === 0
    ? ""
    : `To look at, until it is mended:\n${lines.slice(0, NOTICES_SAID).join("\n")}${rest > 0 ? `\nand ${rest} more` : ""}\n\n`;
}

/** What each kind of notification is of (`NOTIFICATION_KINDS`), in a few words said to the member. */
const NOTIFICATION_KIND_WORDS: Readonly<Record<NotificationKind, string>> = {
  assigned: "a task was given to you, as its owner or to work on",
  ready: "a task you work on is ready to begin",
  review: "a task went up for your verdict, or one you work on or own came out of review",
  moved: "a task you own went from one state to another",
  changed: "the title, the body or the days of a task of yours changed",
  mentioned: "a comment names you, on whatever task: @ and what you are called by",
  commented: "someone wrote on a task of yours",
  archived: "a task of yours was put away",
  decision: "a decision waits for you",
  answered: "a decision you raised was answered",
  agent:
    "an agent account that reports to you, or a sign-in or a connection of it, broke, is about to end or is mended, or it raised a decision for you; and a token of yours ends",
  plugin:
    "a plugin has something to say to you, an account to link before you use it say, told once",
  added: "you were put in a project, as its member or its owner",
  skills:
    "for whoever keeps the organization's skills: notes on them wait, told at the hour of the keeper's round",
  workspace:
    "for an administrator: who is in cannot be checked at GitHub or Google, a plugin does not work, or the workspace is nearly full",
  joined: "for an administrator: someone came in",
};

const onOrOff = (value: boolean): string => (value ? "on" : "off");

/**
 * What a member is told of (ADR-0157): a line per kind, on or off, with what it is of and, where
 * they chose otherwise, what it is for a member who chose nothing; then the projects they are
 * told nothing of, and whether what an agent of their own did as them counts. The kinds stand
 * in the vocabulary's order, and one a newer console answers after them, by its name alone.
 */
export function formatNotificationSettings(settings: RestNotificationSettings): string {
  const known: readonly string[] = NOTIFICATION_KINDS;
  const kinds = [
    ...NOTIFICATION_KINDS.filter((kind) => Object.hasOwn(settings.kinds, kind)),
    ...Object.keys(settings.kinds).filter((kind) => !known.includes(kind)),
  ];
  const words: Readonly<Record<string, string | undefined>> = NOTIFICATION_KIND_WORDS;
  return [
    ...kinds.map((kind) => {
      const told = settings.kinds[kind] === true;
      const usual = settings.defaults[kind];
      const what = words[kind];
      return `${kind}  ${onOrOff(told)}${what === undefined ? "" : `  ${what}`}${usual === undefined || usual === told ? "" : `  (default: ${onOrOff(usual)})`}`;
    }),
    `projects off: ${settings.projectsOff.length === 0 ? "none" : settings.projectsOff.map((project) => `${project.key} (${project.name})`).join(", ")}`,
    `own agents: ${onOrOff(settings.ownAgents)}  (${settings.ownAgents ? "what an agent of your own did as you is told to you too" : "what an agent of your own did as you is not told to you"})`,
  ].join("\n");
}

/** What holds of a task's notifications for a member (ADR-0157), in the words that follow on or off. */
const toldOfTask = (follow: RestTaskFollow): string =>
  follow.on
    ? follow.all
      ? "turned on by you: you are told of everything that happens on it"
      : "as your settings have it"
    : follow.usual
      ? "turned off by you: you are told of it only where a comment names you"
      : "as your settings have it";

/**
 * Whether a task tells a member anything, once they turned its notifications on or off
 * (ADR-0157), in a line, with what turns them the other way.
 */
export function formatTaskFollow(
  task: Pick<RestTask, "number" | "title">,
  follow: RestTaskFollow,
): string {
  const named = `Notifications of #${task.number} ${task.title} are ${follow.on ? "on" : "off"}`;
  const other = follow.on
    ? `Turn them off: ${lineToRun(`console task mute ${task.number}`)}`
    : `Turn them on: ${lineToRun(`console task follow ${task.number}`)}`;
  if (follow.on ? !follow.all : !follow.usual) {
    return `${named}, as your settings have it${follow.on ? `: you are told of it by the kinds you have on (${lineToRun("console notify")})` : ""}. ${other}`;
  }
  return `${named}: ${follow.on ? "you are told of everything that happens on it" : "you are told of it only where a comment names you"}. ${other}`;
}

/** One plugin in full: what it is, how it stands, what one may run, its skills and its settings; to an agent account, how it closes a notice too. */
export function formatPlugin(
  detail: RestPluginDetail,
  language: string | null | undefined,
  account: boolean,
): string {
  const name = localized(detail.name, language);
  const lines = [`${detail.key}: ${name} ${detail.version}, ${detail.state}`];
  const description = localized(detail.description, language);
  if (description.length > 0) {
    lines.push(description);
  }
  const note = localized(detail.agentNote, language);
  if (note.length > 0) {
    lines.push(`For agents: ${note}`);
  }
  if (detail.problems.length > 0) {
    lines.push(`problems: ${detail.problems.join("; ")}`);
  }
  if (detail.console !== null) {
    lines.push(`Runs on consoles ${detail.console}.`);
  }
  lines.push(
    detail.roles.length === 0
      ? "You hold no role in it."
      : `Your roles in it: ${detail.roles.join(", ")}.`,
  );
  for (const items of noticesByKey(detail)) {
    const [notice, ...others] = items;
    const line = noticeLine(detail.key, items, language, { keyed: true });
    // One with a command is over by it; any other once it is read, which an agent account says of
    // its own. What stands for a person is theirs to read and to close, and not their agent's.
    const close =
      account && notice.command === null
        ? ` Once read: ${lineToRun(`console plugin ${detail.key} close-notice ${notice.key}`)}`
        : "";
    const about = others.length === 0 ? ` ${noticeSays(notice, language)}` : "";
    lines.push(
      `${line.charAt(0).toUpperCase()}${line.slice(1)}.${about}${close}`,
      ...(others.length === 0 ? [] : noticeItemLines(items, language)),
    );
  }
  if (detail.board !== null) {
    lines.push(`Board project: ${detail.board.key} (${detail.board.name}).`);
  } else if (detail.boardNeeds !== "none") {
    // What `enable --board new` would make, where the plugin proposes one: its key and name,
    // and the mark it names for it (ADR-0155).
    const proposed = detail.boardDefaults;
    const mark =
      proposed === null
        ? ""
        : [
            proposed.glyph === null ? undefined : `the icon ${proposed.glyph}`,
            proposed.color === null ? undefined : `on ${proposed.color}`,
          ]
            .filter((word) => word !== undefined)
            .join(" ");
    lines.push(
      proposed === null
        ? "Board project: none yet."
        : `Board project: none yet. enable --board new makes ${proposed.key} (${localized(proposed.name, language)})${mark === "" ? "" : `, marked with ${mark}`}.`,
    );
  }
  lines.push("");
  if (detail.operations.length === 0) {
    lines.push("No command or query you may run.");
  } else {
    const listed = operationLines(detail);
    lines.push("Commands and queries:", ...listed.lines.map((line) => `  ${line}`), listed.more);
  }
  if (detail.skills !== null) {
    lines.push(
      "",
      `Skills: ${lineToRun(`console plugin ${detail.key} skills`)} lists them; ${lineToRun(`console plugin ${detail.key} skill <path>`)} reads one. Read the one that fits before the first command.`,
    );
  }
  // A plugin without jobs has nothing printed of them, not an empty block.
  if (detail.jobs.length > 0) {
    lines.push(
      "",
      `Jobs (what went wrong in one: ${lineToRun(`console plugin ${detail.key} events --kind plugin.failed`)}):`,
      ...detail.jobs.map(formatPluginJobLine),
    );
  }
  if (detail.settings.length > 0) {
    lines.push(
      "",
      "Settings:",
      ...detail.settings.map((setting) => formatPluginSettingLine(setting, language)),
    );
  }
  if (detail.grants !== null) {
    lines.push(
      "",
      detail.grants.length === 0
        ? "Grants: none; the default role, where the manifest names one, is everyone's."
        : "Grants:",
      ...detail.grants.map((grant) => `  ${formatPluginGrantLine(grant)}`),
    );
  }
  lines.push(...formatPluginAsks(detail, language));
  return lines.join("\n");
}

/**
 * The roles the plugin asks of other plugins (ADR-0072), each with how it stands and, where not
 * granted, the command that grants it; nothing where it asks none.
 */
export function formatPluginAsks(
  detail: RestPluginDetail,
  language: string | null | undefined,
): string[] {
  const asks = detail.asks ?? [];
  if (asks.length === 0) {
    return [];
  }
  return [
    "",
    "Asks of other plugins:",
    ...asks.map((ask) => {
      const standing =
        ask.state === "granted"
          ? "granted"
          : ask.state === "unavailable"
            ? `${ask.plugin} is not enabled`
            : `not granted; ${lineToRun(`console plugin ${ask.plugin} grant ${ask.role} --plugin ${detail.key}`)}`;
      return `  ${ask.role} of ${ask.plugin}: ${standing}  ${localized(ask.why, language)}`;
    }),
  ];
}

/** What a command or a query answered, as the command prints it. */
export function formatInvocation(result: RestPluginInvocation): string {
  if (result.kind === "query") {
    return result.data === undefined ? "null" : JSON.stringify(result.data, null, 2);
  }
  const text = result.text.length === 0 ? "Done." : result.text;
  if (result.waiting === null) {
    return text;
  }
  const where =
    result.project === null || result.project === undefined
      ? ""
      : ` in the project ${result.project}`;
  return `${text}\ndecision id: ${result.waiting}\nThe decision waits for a person${where}: ${lineToRun(`console decision ${result.waiting} --wait 100`)}`;
}

/** A record's data on one line, cut where it runs long. */
function compactData(data: Readonly<Record<string, unknown>>): string {
  const text = JSON.stringify(data);
  return text.length > 200 ? `${text.slice(0, 197)}...` : text;
}

/** A record in a line: its id, its version, when it last changed, whether it is put away, its data. */
export function formatPluginRecordLine(record: RestPluginRecord): string {
  return `${record.id}  v${record.version}  ${moment(record.updatedAt)}${record.archivedAt === null ? "" : "  archived"}  ${compactData(record.data)}`;
}

/** A page of records, and how the next is asked for. */
export function formatPluginRecords(page: RestPluginRecordPage): string {
  if (page.items.length === 0) {
    return "No records.";
  }
  const lines = page.items.map(formatPluginRecordLine);
  if (page.after !== null) {
    lines.push(`More: --after ${page.after}`);
  }
  return lines.join("\n");
}

/** One record in full, or one version of it as it was. */
export function formatPluginRecord(record: RestPluginRecordRead): string {
  if (!("id" in record)) {
    return [
      `version ${record.version}, ${moment(record.at)}, by ${record.by ?? "the console"}`,
      JSON.stringify(record.data, null, 2),
    ].join("\n");
  }
  const facts = [
    `id: ${record.id}  collection: ${record.collection}  version: ${record.version}`,
    `created: ${moment(record.createdAt)} by ${record.createdBy ?? "the console"}  updated: ${moment(record.updatedAt)} by ${record.updatedBy ?? "the console"}`,
  ];
  if (record.project !== null) {
    facts.push(`project: ${record.project}`);
  }
  if (record.owner !== null) {
    facts.push(`owner: ${record.owner}`);
  }
  if (record.archivedAt !== null) {
    facts.push(`archived: ${moment(record.archivedAt)}`);
  }
  return [...facts, JSON.stringify(record.data, null, 2)].join("\n");
}

/** The versions of a record, newest first, a line each. */
export function formatPluginRecordVersions(versions: RestPluginRecordVersions): string {
  if (versions.items.length === 0) {
    return "No versions.";
  }
  return versions.items
    .map(
      (version) =>
        `v${version.version}  ${moment(version.at)}  by ${version.by ?? "the console"}  ${compactData(version.data)}`,
    )
    .join("\n");
}

/** The plugins named after the rules: a line each, with the sentence for agents and where to start. */
export function formatRulesPlugins(
  plugins: readonly RestRulesPlugin[],
  language: string | null | undefined,
): string {
  return [
    "## Plugins",
    "",
    ...plugins.map((plugin) => {
      const note = localized(plugin.agentNote, language) || localized(plugin.description, language);
      return `- ${plugin.key} (${localized(plugin.name, language)}): ${note} Start with ${lineToRun(`console plugin ${plugin.key}`)}.`;
    }),
  ].join("\n");
}
