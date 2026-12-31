import {
  type ChangeEvent,
  type FormEvent,
  memo,
  type NamedExoticComponent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { HOSTED_MACHINE, needsCloudSession, type RestAgentHosting } from "../agent-hosting.js";
import { machineInUse, machineMeasured, machineSystem, partOf } from "../agent-machines.js";
import {
  AGENT_CONVERSATIONS,
  AGENT_RUNS,
  type AgentSettingKey,
  type AgentSettings,
  agentSettingsSchema,
  COSTS_ITSELF,
  GATHERED_UNLESS_SAID,
  MAX_COST_MEMBERS,
  MAX_GATHER_EVERY,
  MAX_OUTSIDERS_A_DAY,
  MAX_OUTSIDERS_AN_HOUR,
  MIN_GATHER_EVERY,
  maySetSetting,
  type RestAgentSettingsInput,
  type RestCostMember,
  SHIPPED_DRIVERS,
  SHIPPED_WAKE_SOURCES,
} from "../agent-settings.js";
import {
  coresWords,
  isBeingSetUp,
  lengthParts,
  machineUseTone,
  reasonMoment,
  type ShownState,
  type ShownWork,
  shownState,
  shownWork,
} from "../agent-state.js";
import {
  type AgentState,
  ERASED_LOGIN,
  type FileUpload,
  isSecretName,
  MAX_AGENT_SECRET_BYTES,
  MAX_AGENT_SECRET_NAME_LENGTH,
  MAX_ELSEWHERE_NAME_LENGTH,
  MAX_FILE_BYTES,
  MAX_SECRET_FILE_BYTES,
  MAX_SECRET_OFFER_NOTE_LENGTH,
  MAX_SIGNAL_ATTACHMENTS,
  MAX_SIGNAL_LENGTH,
  type RestAgent,
  type RestAgentRunner,
  type RestAgentSecret,
  type RestAgentSecretAccess,
  type RestAgentSecretApproval,
  type RestAgentSecretOffer,
  type RestAgentSession,
  type RestAgentUsageWindow,
  type RestListen,
  type RestListens,
  type RestPerson,
  type RestSignal,
  type RestTranscriptEvent,
  type RestWorkspaceServices,
  type RunnerLine,
  restAgentPatchSchema,
  SECRET_OFFER_DAYS,
  type SecretFileRefusal,
  saysTurnOver,
  secretOfFile,
  shownAgent,
  shownAgentName,
  UNKNOWN_WRITERS,
  usageLimitWindow,
  usageNear,
  usageSaidTogether,
  usageStanding,
  usageWindowName,
  usedHundredths,
} from "../api.js";
import {
  environmentPasted,
  isNoEnvironment,
  repositoryPasted,
  sessionPasted,
} from "../cloud-place.js";
import { today } from "../dates.js";
import { type Messages, useLanguage, useWords } from "../i18n/index.js";
import { listenPlaceOf, listensInOrder } from "../listen-kind.js";
import type { SecretApprovalAsked } from "../router.js";
import { placeHrefOf } from "../services.js";
import { firstOf as cutTo } from "../text.js";
import { AgentHostingLine } from "./agent-hosting.js";
import { type Changing, useChanging } from "./changed.js";
import { FigureTable } from "./charts.js";
import { useClock } from "./clock.js";
import { DecidersField } from "./decision-form.js";
import { Field, unlessTold, wrongSoFar } from "./field.js";
import { isPicture } from "./files.js";
import { hiddenWritten, Shown } from "./hidden.js";
import { Markdown } from "./markdown.js";
import { RECORD_PAGE_SIZE, SHORT_PAGE_SIZE, ShowMore, useMoreWords, usePaged } from "./paged.js";
import { Lightbox, type PictureState, PictureThumb, thumbOf, usePicture } from "./pictures.js";
import { standsAbove } from "./reporting-line.js";
import { runnerLine } from "./runner-line.js";
import { afterRecorded, afterTold, takenBy } from "./taken.js";
import {
  Avatar,
  Badge,
  Button,
  Callout,
  Chip,
  cx,
  formatBytes,
  Meter,
  PersonChip,
  Spinner,
  shownName,
  Time,
} from "./ui.js";

// The parts of an agent account's page (ADR-0085, ADR-0086): how it stands, what it is doing as
// it happens, read as a conversation in a pane that follows its end, what a supervisor says to
// it, shown as waiting until the agent takes it, what changes how it stands, its sessions, and
// what its runner said of itself. What the agent said is read as Markdown, rendered to elements
// and never to HTML, with no picture fetched from elsewhere; everything else its product printed,
// a thought, a tool's call and its answer, a note, is shown as text, in a block that keeps its
// spaces and its lines (ADR-0141). What a sub-agent did is read under the call that started it.
// A picture of the session is shown by its address at the console, and any other file is offered
// to save.

/**
 * How an agent stands, in a word, with the tone of it. At work and free are told apart by more
 * than their tone, as the badge of what is under way has its dot (ADR-0332).
 */
const STATE_TONES: Readonly<
  Record<ShownState["state"], "accent" | "success" | "neutral" | "warning" | "danger">
> = {
  at_work: "accent",
  free: "success",
  running: "success",
  cut: "warning",
  stopped: "neutral",
  refused: "warning",
  failed: "danger",
  unheard: "warning",
};

/**
 * What an agent account's product last said of what its subscription allows (ADR-0156): a
 * window a line, by the name its driver gives it, with how much of it is used and when it
 * resets. One near its limit is marked, and one used up. `usage` is the windows that still
 * stand (`usageStanding`); `said` adds when the product said so, where there is room.
 */
export function AgentUsage(props: {
  readonly usage: readonly RestAgentUsageWindow[];
  readonly said?: boolean | undefined;
}) {
  const all = useWords();
  const words = all.agents.usage;
  const { notKnown } = all.common;
  // When they were said: once for all where the product said them together, and beside each
  // where it did not, so that a window kept from days ago does not read as said just now.
  const together = usageSaidTogether(props.usage);
  const said = (iso: string) => (
    <>
      {words.said.before}
      <Time iso={iso} precision="clock" />
      {words.said.after}
    </>
  );
  return (
    <div className="sc-agent-usage">
      {props.usage.map((window, place) => {
        // A name is what a runner sent: read as a word of the pack only where the pack itself
        // holds it, and no key by itself, since two windows may be named alike.
        const name = usageWindowName(words, window.name);
        const near = usageNear(window);
        const hundredths = window.used === null ? undefined : usedHundredths(window.used);
        const resets = window.resetsAt !== null && (
          <>
            {words.resets.before}
            <Time iso={window.resetsAt} precision="week" />
            {words.resets.after}
          </>
        );
        const apart = props.said === true && together === undefined && said(window.at);
        return (
          <Meter
            // biome-ignore lint/suspicious/noArrayIndexKey: the windows are told apart by their place
            key={place}
            label={name}
            share={window.used ?? undefined}
            figure={hundredths === undefined ? (near ? words.near : notKnown) : `${hundredths}%`}
            tone={
              hundredths !== undefined && hundredths >= 100
                ? "danger"
                : near
                  ? "warning"
                  : undefined
            }
            note={
              resets === false && apart === false ? undefined : (
                <>
                  {resets}
                  {resets !== false && apart !== false && " · "}
                  {apart}
                </>
              )
            }
          />
        );
      })}
      {props.said === true && together !== undefined && (
        <span className="sc-progress-words">{said(together)}</span>
      )}
    </div>
  );
}

/**
 * An agent account's allowance as a fact of a member's card (ADR-0156), on the agents' list and
 * among the people alike: the windows that still stand at `now`, a meter each, under the fact's
 * name; nothing where its product said none that stands, and of an account that works in its
 * product's cloud that it is not known (ADR-0391), since nobody asks its product there. Of one
 * that is being set up there is nothing to know yet.
 */
export function AgentUsageFact(props: {
  readonly usage: RestAgent["usage"];
  readonly place?: RestAgent["place"];
  readonly state?: RestAgent["state"] | undefined;
  /** The moment the windows are read at; now where left out. */
  readonly now?: number | undefined;
}) {
  const all = useWords();
  const words = all.agents.accounts;
  const usage = usageStanding(props.usage, props.now ?? Date.now());
  if (usage.length === 0) {
    return props.place?.works !== "cloud" || isBeingSetUp(props) ? null : (
      <div className="sc-person-fact">
        <dt>{words.usage}</dt>
        <dd>{all.common.notKnown}</dd>
      </div>
    );
  }
  return (
    <div className="sc-person-fact sc-agent-card-usage">
      <dt>{words.usage}</dt>
      <dd>
        <AgentUsage usage={usage} />
      </dd>
    </div>
  );
}

/**
 * Why an agent account stands as it does, in the page's words: of a usage limit, with the window
 * it stands in where its product said which (ADR-0232), by the name the usage shows it under.
 */
export function stateReasonWords(
  words: Messages["agents"],
  state: Pick<NonNullable<RestAgent["state"]>, "reason" | "until">,
  usage: RestAgent["usage"],
): string | undefined {
  if (state.reason === null) {
    return undefined;
  }
  const reasons: Readonly<Record<string, string>> = words.page.state.reasons;
  const reason = reasons[state.reason] ?? state.reason;
  const window = state.reason === "usage_limit" ? usageLimitWindow(usage, state.until) : undefined;
  return window === undefined
    ? reason
    : words.page.state.usageLimitIn(usageWindowName(words.usage, window));
}

/**
 * What an account its runner runs is at, in the page's words (ADR-0332): how long, and with how
 * many sub-agents; then since when and what began it, or when its last turn ended. Work under
 * way that nothing was heard of for a while says that in the second's place.
 */
export function workWords(
  words: Messages["agents"]["page"],
  work: ShownWork,
  now: number,
): { readonly said: string; readonly more: ReactNode } {
  const at = words.work;
  /** How long it is since a moment; nothing under a minute, or where none is known. */
  const length = (since: string | undefined): string | undefined => {
    const parts = since === undefined ? undefined : lengthParts(since, now);
    return parts && at.length(parts.days, parts.hours, parts.minutes);
  };
  const moment = (around: { readonly before: string; readonly after: string }, iso: string) => (
    <>
      {around.before}
      <Time iso={iso} precision="clock" />
      {around.after}
    </>
  );
  if (work.at === "ended" || work.at === "free") {
    const free = length(work.since);
    return {
      said: work.at === "ended" ? at.ended : free === undefined ? at.freeNow : at.free(free),
      more: work.turnEnded === undefined ? undefined : moment(at.lastTurn, work.turnEnded),
    };
  }
  const lasted = length(work.since);
  const going = lasted === undefined ? at.begun : at.going(lasted);
  const subagents = work.subagents === 0 ? [] : [at.subagents(work.subagents)];
  const silent = length(work.quiet);
  const quiet = silent !== undefined && <Badge tone="warning">{at.quiet(silent)}</Badge>;
  if (work.at === "subagents") {
    return {
      said: [...subagents, going].join(" · "),
      more:
        quiet || (work.turnEnded === undefined ? undefined : moment(at.turnEnded, work.turnEnded)),
    };
  }
  return {
    said: [going, ...subagents].join(" · "),
    more: quiet || (
      <>
        {moment(at.started, work.since)}
        {" · "}
        {words.turns.wakers[work.by]}
      </>
    ),
  };
}

/**
 * The state of an agent account as a badge: the word, and where there is room since when it
 * stands so, right after the word it is the moment of, then why, with when that was said where
 * it is another moment than the state's. Of one its runner runs, the word is whether it is at
 * work, and beside it what it is at, then in a line under it since when its runner runs it
 * (ADR-0332).
 */
export function AgentStateBadge(props: {
  readonly state: RestAgent["state"];
  /** What the account is at, where the console says it. */
  readonly work?: RestAgent["work"];
  /** The moment it is read at; the page's own clock where left out. */
  readonly now?: number | undefined;
  /** With since when it stands so, why, and when its runner was last heard from. */
  readonly full?: boolean | undefined;
  /** What its product last said of its allowance: names the window a usage limit stands in. */
  readonly usage?: RestAgent["usage"];
}) {
  const agents = useWords().agents;
  const words = agents.page.state;
  const now = useClock(props.now);
  const state = shownState(props);
  if (state === undefined) {
    // Where there is room, an account no runner has spoken for says so as the others say how they
    // stand: a word in a badge, and why beside it.
    return props.full === true ? (
      <span className="sc-agent-state">
        <Badge tone="neutral" kind="state">
          {words.unset}
        </Badge>
        <span className="sc-note">{words.none}</span>
      </span>
    ) : null;
  }
  const reason = stateReasonWords(agents, state, props.usage);
  const said = reasonMoment(state);
  const work = shownWork(props, now);
  const badge = (
    <Badge
      tone={STATE_TONES[state.state]}
      kind="state"
      live={state.state === "at_work" || state.state === "running"}
      title={work === undefined ? reason : undefined}
    >
      {words[state.state]}
    </Badge>
  );
  if (props.full !== true) {
    return badge;
  }
  const heard = state.heardAt !== null && (
    <>
      {" · "}
      {words.heard} <Time iso={state.heardAt} precision="clock" />
    </>
  );
  if (work !== undefined) {
    const { said: at, more } = workWords(agents.page, work, now);
    const { runs } = agents.page.work;
    return (
      <>
        <span className="sc-agent-state">
          {badge}
          <span className="sc-note">
            {at}
            {more !== undefined && (
              <>
                {" · "}
                {more}
              </>
            )}
          </span>
        </span>
        <span className="sc-note">
          {runs.before}
          <Time iso={state.since} precision="clock" />
          {runs.after}
          {heard}
        </span>
      </>
    );
  }
  return (
    <span className="sc-agent-state">
      {badge}
      <span className="sc-note">
        {words.since.before}
        <Time iso={state.since} precision="clock" />
        {words.since.after}
        {state.until !== null && (
          <>
            {" · "}
            {words.until.before}
            <Time iso={state.until} precision="clock" />
            {words.until.after}
          </>
        )}
        {reason !== undefined && (
          <>
            {" · "}
            {reason}
            {said !== undefined && (
              <>
                {words.reasonAt.before}
                <Time iso={said} precision="clock" />
                {words.reasonAt.after}
              </>
            )}
          </>
        )}
        {heard}
      </span>
    </span>
  );
}

/**
 * How an account stands that this console is to run and that never began, in the place of its
 * state: that it is being set up, which step is next where the console says what it waits for,
 * and the way to the page of the steps (ADR-0393).
 */
export function AgentBeingSetUp(props: {
  /** What it waits for before it can begin; left out while it is not read. */
  readonly waits?: string | null | undefined;
  /** Where its steps are; left out on that page itself. */
  readonly href?: string | undefined;
}) {
  const words = useWords().agents.page;
  const next: Readonly<Record<string, string>> = words.state.nextSteps;
  const { waits } = props;
  return (
    <span className="sc-agent-state">
      <Badge tone="neutral" kind="state">
        {words.state.setting_up}
      </Badge>
      <span className="sc-note">
        {waits !== null && waits !== undefined && Object.hasOwn(next, waits)
          ? next[waits]
          : words.state.notBegun}
        {props.href !== undefined && (
          <>
            {" "}
            <a href={props.href}>{words.start.hosted.goOn}</a>
          </>
        )}
      </span>
    </span>
  );
}

export interface TranscriptViewProps {
  readonly events: readonly RestTranscriptEvent[];
  /**
   * What the events are of: the session's id. A text read whole is kept under it, so that it is
   * never shown for the event of the same number in another session. Left out where a view shows
   * one list of events and no other.
   */
  readonly of?: string | undefined;
  /** Where the bytes of a picture of the session are read. */
  readonly fileHref: (fileId: string) => string;
  /** Reads the whole text of an event whose row keeps its beginning alone. */
  readonly onReadWhole?: ((n: number) => Promise<string>) | undefined;
  /** The account whose session this is: its picture stands beside what it said. */
  readonly agent?: RestPerson | undefined;
  /**
   * Whether the session is one whose agent is at work: a sub-agent the record neither answers
   * nor ends is then running, and its row counts its time. Left out, no sub-agent is.
   */
  readonly live?: boolean | undefined;
  /**
   * The files that came with a signal, by its number, where the page has read the account's
   * record: what a supervisor sent that is no picture is offered to save from there.
   */
  readonly signalFiles?: ((number: number) => readonly SignalFile[] | undefined) | undefined;
  /** Where the bytes of a file of a signal are read. */
  readonly signalFileHref?: ((number: number, fileId: string) => string) | undefined;
  readonly empty?: ReactNode;
  /**
   * What stands at the conversation's foot, rows of its list: the words that wait to be taken,
   * and the sign that the agent is at work.
   */
  readonly foot?: ReactNode;
}

/** A file that came with a signal, as the account's record names it. */
export interface SignalFile {
  readonly id: string;
  readonly name: string;
  readonly size: number;
  readonly contentType: string;
}

/** What a runner says of an event that is said apart from the rest: the tool it names. */
const TOOL = "tool";

/**
 * One thing of a session as a person reads it: what the agent was told, what woke it, what it
 * said and thought, a tool's call with what it answered and what was asked of it, and a note for
 * everything else, a status, an error, an event that was sealed. A call that started a sub-agent
 * holds what that sub-agent did, as things of its own (ADR-0141).
 */
export type TalkItem =
  | {
      readonly type: "told" | "wake" | "said" | "thought" | "note";
      readonly event: RestTranscriptEvent;
    }
  | {
      readonly type: "tool";
      /** The call, its answer and what was asked before it ran, each where the session has it. */
      readonly call: RestTranscriptEvent | undefined;
      readonly result: RestTranscriptEvent | undefined;
      readonly permission: RestTranscriptEvent | undefined;
      /**
       * What the sub-agent this call started did, in order: the events that name the call as
       * their parent, read as a conversation of their own. Nothing for a call that started none.
       */
      readonly steps?: readonly TalkItem[] | undefined;
      /**
       * When the turn or the session the call ran in ended, where that came before its answer;
       * for a sub-agent that goes on in the background, when its session ended before it did.
       */
      readonly endedAt?: string | undefined;
      /**
       * The event of the sub-agent's that says it ended, and how (`over`, ADR-0161): the last
       * of them, and none where the sub-agent did something after it, as one started again does.
       */
      readonly over?: RestTranscriptEvent | undefined;
    };

/** The most characters of a sub-agent's name that a label shows. */
const MAX_SUBAGENT_LABEL = 40;
/** The most characters of a sub-agent's name that its own row shows: what a runner writes of one. */
const MAX_SUBAGENT_NAME = 80;

/** The call an event names as the one that started the sub-agent it is of, or nothing. */
const parentOf = (event: RestTranscriptEvent | undefined): string | undefined => {
  const parent = event?.data.parent;
  return typeof parent === "string" && parent.length > 0 ? parent : undefined;
};

/**
 * Whose an event is, where a sub-agent made it (ADR-0131): what the call that started the
 * sub-agent called it, an empty name where the runner knew only that call, and nothing for an
 * event of the session's own, which is every event of a runner that does not say.
 */
export function subagentOf(event: RestTranscriptEvent | undefined): string | undefined {
  if (parentOf(event) === undefined) {
    return undefined;
  }
  const name = event?.data.subagent;
  return typeof name === "string" ? cutTo(name.trim(), MAX_SUBAGENT_LABEL) : "";
}

const idOf = (event: RestTranscriptEvent): string | undefined => {
  const id = event.data.id;
  return typeof id === "string" && id.length > 0 ? id : undefined;
};

/** Whether an event is the record's word that a turn completed, or that the session ended. */
const saysDone = (event: RestTranscriptEvent): boolean =>
  event.kind === "status" &&
  (event.data.turn === "completed" || typeof event.data.ended === "string");

/** Whether an event is where a turn ended, done or not, or the session did. */
const endsTurn = (event: RestTranscriptEvent): boolean =>
  event.sealed === null && (saysDone(event) || saysTurnOver(event));

/** Whether an event is a sub-agent's word that it ended: a runner writes how under `over` (ADR-0161). */
const saysOver = (event: RestTranscriptEvent): boolean =>
  event.kind === "status" && typeof event.data.over === "string";

/**
 * The kinds of event by which a sub-agent that ended is at work again: what it says, thinks and
 * calls, and its own word that it was started again. A tool's answer is none: a product that
 * stops a sub-agent in the middle of a call says first that it ended, and then what became of
 * the call.
 */
const AT_WORK: ReadonlySet<string> = new Set(["assistant", "thinking", "tool_call", "status"]);

type ToolItem = Extract<TalkItem, { type: "tool" }>;

/**
 * Whether a call was answered with the word that its sub-agent goes on in the background
 * (`background` on its answer, ADR-0161): the answer is then not the sub-agent's, which goes on
 * past it, and past the turn it was started in.
 */
const goesOn = (item: ToolItem): boolean => item.result?.data.background === true;

/** Things in the order they are read: the session's own, or one sub-agent's. */
type TalkLineOf = TalkItem[];

/** Where a tool thing stands: the line it is in, and its place there. */
interface TalkPlace {
  readonly line: TalkLineOf;
  readonly at: number;
}

/**
 * The events of a session as the things a person reads, in order. A tool's call, what it
 * answered and what was asked before it ran are one thing, joined by the id the product gave
 * them; a call under an id whose call is done is another call, as an agent that numbers its
 * calls anew at every turn has it. What carries no id joins the call before it that waits.
 *
 * What a sub-agent did is read under the call that started it (ADR-0141): an event that names a
 * call the session holds as its parent is a step of that call, in a line of the call's own, and
 * not a thing of the line the call stands in. A call that says it starts a sub-agent (`starts`)
 * has such a line from the first, empty; one a runner of before wrote has it from the first
 * event that names it. An event that names a call the events do not hold stays where it stood.
 * A turn or a session that ended ends every sub-agent still open in it, but for one that goes on
 * in the background (ADR-0161): its own line says when it ended, and nothing but its session's
 * end ends it before. Every other call that had no answer by then was cut there too.
 */
export function talkOf(events: readonly RestTranscriptEvent[]): TalkItem[] {
  const top: TalkLineOf = [];
  /** The tool things that still wait for something, by the id they are open under. */
  const open = new Map<string, TalkPlace>();
  /** The last call under each id, done or not: what a sub-agent's event names as its parent. */
  const calls = new Map<string, TalkPlace>();
  /** The line of each sub-agent, by the id of the call that started it. */
  const lines = new Map<string, TalkLineOf>();
  /** The session's own calls, and those that started a sub-agent, that nothing ended yet, as far as the events read say. */
  let running: TalkPlace[] = [];
  const toolAt = (place: TalkPlace | undefined): ToolItem | undefined => {
    const item = place === undefined ? undefined : place.line[place.at];
    return item !== undefined && item.type === "tool" ? item : undefined;
  };
  /** The last tool thing of a line that still waits for an answer, where nothing names an id. */
  const waiting = (line: TalkLineOf): TalkPlace | undefined => {
    for (let at = line.length - 1; at >= 0; at -= 1) {
      const item = line[at];
      if (item === undefined || item.type !== "tool") {
        return undefined;
      }
      if (item.result === undefined) {
        return { line, at };
      }
    }
    return undefined;
  };
  const set = (place: TalkPlace, tool: ToolItem): void => {
    place.line[place.at] = tool;
  };
  const push = (line: TalkLineOf, tool: ToolItem): TalkPlace => {
    line.push(tool);
    return { line, at: line.length - 1 };
  };
  /** The line of the sub-agent a call started, begun where it has none yet. */
  const lineOf = (id: string, place: TalkPlace): TalkLineOf => {
    const begun = lines.get(id);
    if (begun !== undefined) {
      return begun;
    }
    const line: TalkLineOf = [];
    lines.set(id, line);
    const tool = toolAt(place);
    if (tool !== undefined) {
      set(place, { ...tool, steps: line });
      if (!running.includes(place)) {
        running.push(place);
      }
    }
    return line;
  };
  for (const event of events) {
    // Whose line the event is of: the sub-agent's whose call it names, where the session holds
    // that call, and the session's own otherwise.
    const parent = parentOf(event);
    const starter = parent === undefined ? undefined : calls.get(parent);
    const line = parent === undefined || starter === undefined ? top : lineOf(parent, starter);
    // What a sub-agent's own line says of its end stands until the sub-agent does something
    // after it, as one that was started again does: then it is at work again.
    const begun = toolAt(starter);
    if (starter !== undefined && begun !== undefined && event.sealed === null) {
      const over = saysOver(event) ? event : AT_WORK.has(event.kind) ? undefined : begun.over;
      set(starter, { ...begun, over });
    }
    // A sealed event says who sealed it and why, wherever it stood.
    if (event.sealed !== null) {
      line.push({ type: "note", event });
      continue;
    }
    if (event.kind === "person") {
      line.push({ type: "told", event });
    } else if (event.kind === "wake") {
      line.push({ type: "wake", event });
    } else if (event.kind === "assistant") {
      line.push({ type: "said", event });
    } else if (event.kind === "thinking") {
      line.push({ type: "thought", event });
    } else if (event.kind === "tool_call") {
      const id = idOf(event);
      const held = id === undefined ? undefined : open.get(id);
      const asked = toolAt(held);
      let place: TalkPlace;
      if (held !== undefined && asked !== undefined && asked.call === undefined) {
        set(held, { ...asked, call: event });
        place = held;
      } else {
        place = push(line, { type: "tool", call: event, result: undefined, permission: undefined });
        if (id !== undefined) {
          open.set(id, place);
        }
      }
      if (id !== undefined) {
        // Another call under the id is another call, with a sub-agent of its own or none.
        calls.set(id, place);
        lines.delete(id);
      }
      // What a sub-agent called ends with the sub-agent, whose own place is kept here.
      if (line === top) {
        running.push(place);
      }
      if (id !== undefined && typeof event.data.starts === "string") {
        lineOf(id, place);
      }
    } else if (event.kind === "tool_result") {
      const id = idOf(event);
      const held = id === undefined ? waiting(line) : open.get(id);
      const called = toolAt(held);
      if (held !== undefined && called !== undefined && called.result === undefined) {
        set(held, { ...called, result: event });
        if (id !== undefined) {
          open.delete(id);
        }
      } else {
        line.push({ type: "tool", call: undefined, result: event, permission: undefined });
      }
    } else if (event.kind === "permission") {
      const id = idOf(event);
      const held = id === undefined ? undefined : open.get(id);
      const called = toolAt(held);
      if (
        held !== undefined &&
        called !== undefined &&
        called.permission === undefined &&
        called.result === undefined
      ) {
        set(held, { ...called, permission: event });
      } else {
        const place = push(line, {
          type: "tool",
          call: undefined,
          result: undefined,
          permission: event,
        });
        if (id !== undefined) {
          open.set(id, place);
        }
      }
    } else {
      line.push({ type: "note", event });
      // Where the session's own line says a turn ended, or the session did, nothing started in
      // it goes on: a call that was not answered by then is ended there, and the sub-agent it
      // started with it. A sub-agent that goes on in the background goes on past a turn's end,
      // and is ended by its session's alone.
      if (parent === undefined && endsTurn(event)) {
        const session = typeof event.data.ended === "string";
        const still: TalkPlace[] = [];
        for (const place of running) {
          const tool = toolAt(place);
          if (tool === undefined) {
            continue;
          }
          if (goesOn(tool) && !session) {
            still.push(place);
          } else if (
            (goesOn(tool) ? tool.over === undefined : tool.result === undefined) &&
            tool.endedAt === undefined
          ) {
            set(place, { ...tool, endedAt: event.at });
          }
        }
        running = still;
      }
    }
  }
  return top;
}

/**
 * What the agent is at while a turn is under way: thinking, at a tool, or at work between the two.
 */
export type Working =
  | { readonly at: "thinking" | "working" }
  | { readonly at: "tool"; readonly tool: string | undefined };

/** How a sub-agent stands: at work, done, failed, or ended with the turn or the session it ran in. */
export type SubAgentState = "running" | "done" | "failed" | "ended";

/** A sub-agent as the record alone says it (ADR-0141). */
export interface SubAgent {
  /** The number of the event that began it: what it is told apart by. */
  readonly n: number;
  /** What the call that started it calls it; empty where nothing says. */
  readonly name: string;
  readonly startedAt: string;
  readonly state: SubAgentState;
  /** How long it ran, or has run so far, in whole seconds. */
  readonly seconds: number;
  /** How many tools it called. */
  readonly calls: number;
  /** What it is at, while it runs. */
  readonly at: Working | undefined;
}

/** The first event of a thing: what it is numbered and timed by. */
const firstOf = (item: TalkItem): RestTranscriptEvent | undefined =>
  item.type === "tool" ? (item.call ?? item.permission ?? item.result) : item.event;

/** The moments a thing holds, as numbers; none for one that reads as no moment. */
const momentsOf = (item: TalkItem): number[] =>
  (item.type === "tool" ? [item.call, item.permission, item.result] : [item.event]).flatMap(
    (event) => {
      const at = event === undefined ? Number.NaN : Date.parse(event.at);
      return Number.isFinite(at) ? [at] : [];
    },
  );

/** Whether what was asked of a call was answered with anything but leave to run. */
const refusedOf = (item: ToolItem): boolean => {
  const answer = item.permission?.data.answer;
  return typeof answer === "string" && answer.length > 0 && answer !== "allowed";
};

/** What a sub-agent is at, by its steps: its last tool that was not answered, a thought, or the work between. */
function atOf(steps: readonly TalkItem[]): Working {
  for (let at = steps.length - 1; at >= 0; at -= 1) {
    const step = steps[at];
    if (
      step !== undefined &&
      step.type === "tool" &&
      step.call !== undefined &&
      step.result === undefined &&
      !refusedOf(step)
    ) {
      const tool = step.call.data[TOOL];
      return { at: "tool", tool: typeof tool === "string" && tool.length > 0 ? tool : undefined };
    }
  }
  return steps[steps.length - 1]?.type === "thought" ? { at: "thinking" } : { at: "working" };
}

/**
 * The sub-agent a call started, read off the record alone (ADR-0141): what the call calls it, or
 * what its events do where a runner of before wrote them; when it started; how it stands, done
 * or failed by the call's answer, ended where its turn or its session ended first, and at work
 * otherwise, which only an open session's is (`live`); how long it ran, to its answer, to where
 * it was ended or to the last thing it did, and to `now` while it runs; how many tools it
 * called; and what it is at. Nothing for a thing that is no call that started a sub-agent.
 *
 * One that goes on in the background (ADR-0161) is not answered for by its call's answer, which
 * says only that it was started: it stands by its own word that it ended, done, failed or
 * stopped, is ended where its session ended first, and is at work otherwise, whatever turn
 * ended meanwhile.
 */
export function subAgentOf(
  item: TalkItem,
  input: { readonly now: number; readonly live: boolean },
): SubAgent | undefined {
  if (item.type !== "tool" || item.steps === undefined) {
    return undefined;
  }
  const first = firstOf(item);
  if (first === undefined) {
    return undefined;
  }
  const steps = item.steps;
  const said = item.call?.data.starts;
  const named = typeof said === "string" ? said : steps.map(firstOf).find(Boolean)?.data.subagent;
  const name = typeof named === "string" ? cutTo(named.trim(), MAX_SUBAGENT_NAME) : "";
  const started = Date.parse(first.at);
  // What the sub-agent answered: the call's answer, but for one that says the sub-agent goes on.
  const answer = goesOn(item) ? undefined : item.result;
  const how = item.over?.data.over;
  const cut = item.endedAt === undefined ? Number.NaN : Date.parse(item.endedAt);
  const state: SubAgentState =
    answer !== undefined
      ? answer.data.error === true
        ? "failed"
        : "done"
      : item.over !== undefined
        ? how === "failed"
          ? "failed"
          : how === "stopped"
            ? "ended"
            : "done"
        : item.endedAt !== undefined || refusedOf(item) || !input.live
          ? "ended"
          : "running";
  const until =
    state === "running"
      ? input.now
      : answer !== undefined
        ? Date.parse(answer.at)
        : item.over !== undefined
          ? Date.parse(item.over.at)
          : item.endedAt !== undefined
            ? cut
            : Math.max(started, ...steps.flatMap(momentsOf));
  const seconds = Math.floor((until - started) / 1000);
  return {
    n: first.n,
    name,
    startedAt: first.at,
    state,
    seconds: Number.isFinite(seconds) && seconds > 0 ? seconds : 0,
    calls: steps.filter((step) => step.type === "tool" && step.call !== undefined).length,
    at: state === "running" ? atOf(steps) : undefined,
  };
}

/** The sub-agents among things and under them, in the order they were started. */
function subAgentsIn(
  items: readonly TalkItem[],
  input: { readonly now: number; readonly live: boolean },
): SubAgent[] {
  return items.flatMap((item) => {
    const one = subAgentOf(item, input);
    return one === undefined || item.type !== "tool"
      ? []
      : [one, ...subAgentsIn(item.steps ?? [], input)];
  });
}

/**
 * The sub-agents at work in an open session, read off its events alone, in the order they were
 * started: those a call of the turn under way started that was not answered yet, and those that
 * go on in the background, whatever turn started them, until each says it ended (ADR-0161).
 * None where the session has no event; none but those in the background where its last turn is
 * over.
 */
export function atWorkOf(events: readonly RestTranscriptEvent[], now: number): readonly SubAgent[] {
  return subAgentsIn(talkOf(events), { now, live: true }).filter((one) => one.state === "running");
}

/**
 * Whether the events read hold what a sub-agent did and not the call that started it: the call
 * then stands before them, as it does once a sub-agent has worked for long, and what it did is
 * read under it only once the events before are read too.
 */
export function lacksStarter(events: readonly RestTranscriptEvent[]): boolean {
  const calls = new Set<string>();
  for (const event of events) {
    const id = event.kind === "tool_call" ? idOf(event) : undefined;
    if (id !== undefined) {
      calls.add(id);
    }
  }
  return events.some((event) => {
    const parent = parentOf(event);
    return parent !== undefined && !calls.has(parent);
  });
}

/**
 * Whether a turn is under way, and what the agent is at, read off a session's events alone:
 * the record says where a turn ends (`turn: "completed"` on a status) and where the session
 * does, so whatever follows the last of those is a turn that is not done. A turn that was
 * stopped and says no completion was stopped for what the next began with, at once: the agent
 * is at that one, and at nothing the one before had called. Nothing where the session has no
 * event yet, or its last turn is over. What a sub-agent does says nothing of what the agent
 * itself is at, which is the call that started it: its events are passed over.
 */
export function workingOf(events: readonly RestTranscriptEvent[]): Working | undefined {
  /** The calls that were answered, by the id the product gave them. */
  const answered = new Set<string>();
  for (let at = events.length - 1; at >= 0; at -= 1) {
    const event = events[at];
    if (event === undefined || event.sealed !== null || parentOf(event) !== undefined) {
      continue;
    }
    if (event.kind === "status") {
      if (saysDone(event) || event.data.line === ("limit_reached" satisfies RunnerLine)) {
        return undefined;
      }
      if (saysTurnOver(event)) {
        return { at: "thinking" };
      }
      continue;
    }
    if (event.kind === "tool_result") {
      const id = idOf(event);
      if (id === undefined) {
        return { at: "working" };
      }
      answered.add(id);
      continue;
    }
    if (event.kind === "tool_call") {
      const id = idOf(event);
      return id !== undefined && answered.has(id)
        ? { at: "working" }
        : { at: "tool", tool: word(event.data[TOOL]) };
    }
    if (event.kind === "permission") {
      continue;
    }
    if (event.kind === "error") {
      return undefined;
    }
    if (answered.size > 0) {
      return { at: "working" };
    }
    return event.kind === "assistant" ? { at: "working" } : { at: "thinking" };
  }
  return undefined;
}

/** The number of the last signal a session's events say the agent took, or nothing where none says. */
export function takenOf(events: readonly RestTranscriptEvent[]): number | undefined {
  let most: number | undefined;
  for (const event of events) {
    const number = event.data.signal;
    if (
      (event.kind === "person" || event.kind === "wake") &&
      typeof number === "number" &&
      (most === undefined || number > most)
    ) {
      most = number;
    }
  }
  return most;
}

/**
 * The words sent that the agent has not taken: the tells, the interrupts that carry words or
 * files, and the resets that carry words, a supervisor's or the account's own (ADR-0154),
 * which a new conversation begins with, after the last signal the record says it took, the
 * oldest first. A signal is taken in order, so everything up to that one was.
 */
export function waitingOf(signals: readonly RestSignal[], taken: number): readonly RestSignal[] {
  return signals
    .filter(
      (signal) =>
        signal.number > taken &&
        signal.source === "person" &&
        (signal.kind === "tell" || signal.kind === "interrupt" || signal.kind === "reset") &&
        (signal.text.trim().length > 0 || signal.attachments.length > 0),
    )
    .slice()
    .sort((a, b) => a.number - b.number);
}

/**
 * Why the words sent and not taken wait, as `TalkWaiting` says it: by how the agent stands,
 * what it is at (`workingOf`), whether the account's own reset is among them, and whether its
 * product takes a message within a turn. Words that all wait (ADR-0214) begin no turn: at
 * rest, under a product that takes none within a turn, and in a turn with no tool call under
 * way, which the runner hands them over in no sooner than the next, they are read with whatever
 * wakes the agent next.
 */
export function waitingWhyOf(at: {
  readonly state: string | undefined;
  readonly working: Working | undefined;
  readonly waiting: readonly RestSignal[];
  /** Whether the account's own reset is among what waits, which waits for the turn to end. */
  readonly anew: boolean;
  /** Whether the product takes a message within a turn, as its runner said; nothing where it said nothing. */
  readonly steers: boolean | undefined;
}): TalkWaitingProps["why"] {
  if (at.state === "stopped" || at.state === "unheard") {
    return at.state;
  }
  const held = at.waiting.length > 0 && at.waiting.every((signal) => signal.waits === true);
  if (at.working === undefined) {
    return held ? "next" : "soon";
  }
  if (at.anew) {
    return "turn";
  }
  if (held && (at.steers === false || at.working.at !== "tool")) {
    return "next";
  }
  return at.steers === false ? "turn" : "call";
}

/** Whether a signal is a reset the account itself sent (ADR-0154): who sent it tells it from a supervisor's. */
export const isOwnReset = (signal: RestSignal, account: string): boolean =>
  signal.kind === "reset" && signal.source === "person" && signal.by?.id === account;

/**
 * The account's own reset that waits (ADR-0154), or nothing. It waits for the turn under way
 * to end, whatever its product takes in a turn and whatever was taken after it, so the count
 * of what was taken does not say it: taking it ends the session, so one sent since the open
 * session began waits still, the last of them standing for those before it. `began` is when
 * the open session began; with none open, nothing waits so.
 */
export function ownResetWaiting(
  signals: readonly RestSignal[],
  account: string,
  began: string | undefined,
): RestSignal | undefined {
  const from = began === undefined ? Number.NaN : Date.parse(began);
  return signals
    .filter((signal) => isOwnReset(signal, account) && Date.parse(signal.at) >= from)
    .sort((a, b) => a.number - b.number)
    .at(-1);
}

/** The words sent to an account that still wait, and whether its own reset is among them. */
export function stillWaiting(at: {
  readonly signals: readonly RestSignal[];
  /** The id of the account the words were sent to. */
  readonly account: string;
  /** When the open session began; nothing where none is open. */
  readonly began: string | undefined;
  /** The number of the last signal the record of the session shown says was taken. */
  readonly taken: number | undefined;
  /** The number of the last signal the account's runner says it delivered. */
  readonly delivered: number;
}): { readonly waiting: readonly RestSignal[]; readonly anew: boolean } {
  // Signals are taken in order: everything up to the last one the record says was taken is.
  // Where the record says none, what the runner says is delivered counts as taken: what the
  // product took, or the record of an earlier session says was never read (ADR-0131).
  const open = at.began !== undefined;
  const floor = open ? (at.taken ?? at.delivered) : Math.max(at.taken ?? 0, at.delivered);
  // The account's own reset waits for the turn under way to end, whatever its product takes
  // in a turn and whatever was taken after it (ADR-0154): taking it ends the session, so one
  // sent since the open session began waits still, the last of them for those before it.
  const anew = ownResetWaiting(at.signals, at.account, at.began);
  const others = waitingOf(
    at.signals.filter((signal) => !isOwnReset(signal, at.account)),
    floor,
  );
  return { waiting: anew === undefined ? others : [...others, anew], anew: anew !== undefined };
}

/** The texts read whole in a session: the session they were read in, and each by its event's number. */
export interface WholeTexts {
  readonly of: string | undefined;
  readonly texts: Readonly<Record<number, string>>;
}

/** Nothing read whole yet. */
export const NO_WHOLE: WholeTexts = { of: undefined, texts: {} };

/**
 * The whole text of an event, where it was read whole in the session shown. Every session
 * numbers its events from one, so a text read in another session is another event's, and is
 * never answered for this one.
 */
export function wholeOf(kept: WholeTexts, of: string | undefined, n: number): string | undefined {
  return kept.of === of ? kept.texts[n] : undefined;
}

/** What is kept once a text was read whole in a session: with the others read in it, without those of another. */
export function withWhole(
  kept: WholeTexts,
  of: string | undefined,
  n: number,
  text: string,
): WholeTexts {
  return { of, texts: { ...(kept.of === of ? kept.texts : {}), [n]: text } };
}

/**
 * A session's events with the ones before them put first: those up to where the events shown
 * begin, and none that is shown already, so that a page read twice adds its events once.
 */
export function withEarlier(
  current: readonly RestTranscriptEvent[],
  earlier: readonly RestTranscriptEvent[],
  from: number,
): readonly RestTranscriptEvent[] {
  const shown = new Set(current.map((event) => event.n));
  return [...earlier.filter((event) => event.n <= from && !shown.has(event.n)), ...current];
}

/** How far from its end a conversation may stand and still be followed, in pixels. */
export const FOLLOW_SLACK = 72;

/** Whether whoever reads a pane is at its end, give or take a line: there the pane follows what arrives. */
export function followsEnd(pane: {
  readonly scrollHeight: number;
  readonly scrollTop: number;
  readonly clientHeight: number;
}): boolean {
  return pane.scrollHeight - pane.scrollTop - pane.clientHeight <= FOLLOW_SLACK;
}

/**
 * Whether a pane goes on following its end once it scrolled: at its end it does; away from it
 * by the hand of whoever reads, a wheel, a finger, a key or the bar, it does not; and away from
 * it by itself it goes on as it was. A pane moves by itself whenever the conversation changes
 * how tall it is, taller by what arrives and shorter while it is read again, and it is told so
 * after the fact, when the conversation may have changed once more: where the pane stands says
 * nothing then of who moved it.
 */
export function followsAfter(
  following: boolean,
  byHand: boolean,
  pane: {
    readonly scrollHeight: number;
    readonly scrollTop: number;
    readonly clientHeight: number;
  },
): boolean {
  if (followsEnd(pane)) {
    return true;
  }
  return byHand ? false : following;
}

/** How long after a wheel, a touch, a key or a press on the pane a scroll is taken for the reader's own, in milliseconds. */
export const HAND_MS = 1200;

/** The first line of a text, for a row that shows one: cut where it is long. */
function firstLine(text: string, most = 160): string {
  const line = text.split("\n").find((one) => one.trim().length > 0) ?? "";
  return line.length > most ? `${cutTo(line, most)}…` : line;
}

/**
 * The first line of what was said, for a row that shows one: without the marks its Markdown
 * begins a heading, a quotation or an item of a list with, and those it sets code and weight
 * off by, which a line alone would show bare.
 */
export function saidLine(text: string): string {
  const line = text.split("\n").find((one) => one.trim().length > 0) ?? "";
  return firstLine(
    line
      .replace(/^\s*(?:#{1,6}\s+|>\s*|[-*+]\s+|\d{1,9}[.)]\s+)/, "")
      .replaceAll("**", "")
      .replaceAll("`", ""),
  );
}

/** A fact of an event as a word, or nothing where it is none. */
const word = (value: unknown): string | undefined =>
  typeof value === "string" && value.length > 0 ? value : undefined;

/**
 * What the record names in a word of its own, a signal's kind, an answer, a fact's name, in the
 * page's words: the pack's word for it, or the word as it came where the pack has none, as for
 * what a newer runner writes. Only a word the pack itself holds counts: what a runner sends is
 * data, and a name every object has is no word of the pack.
 */
export function wordOf(words: Readonly<Record<string, string>>, name: string): string {
  return Object.hasOwn(words, name) ? (words[name] ?? name) : name;
}

/** A length of time as a clock says it, from whole seconds: `0:07`, `12:40`, `1:02:05`. */
export function clockOf(seconds: number): string {
  const whole = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const two = (value: number): string => String(value).padStart(2, "0");
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  return hours > 0
    ? `${hours}:${two(minutes)}:${two(whole % 60)}`
    : `${minutes}:${two(whole % 60)}`;
}

/**
 * How long something has run since a moment, as a clock that ticks by itself: the page counts
 * the seconds, and the record is not read again for them.
 */
function RunningFor(props: { readonly since: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return <>{clockOf((now - Date.parse(props.since)) / 1000)}</>;
}

/** What an agent or a sub-agent is at, in the page's words: a thought, a tool by its name, or the work between. */
function workingWord(
  words: {
    readonly thinking: string;
    readonly working: string;
    readonly tool: (name: string) => string;
  },
  working: Working | undefined,
): string {
  if (working === undefined) {
    return words.working;
  }
  if (working.at === "tool") {
    return working.tool === undefined ? words.working : words.tool(hiddenWritten(working.tool));
  }
  return words[working.at];
}

/**
 * What every line of a conversation is handed, the same from one render of the view to the
 * next, so that a line is drawn again only when what it shows changed.
 */
export interface TalkHands {
  /** Where the bytes of a picture of the session are read. */
  readonly fileHref: (fileId: string) => string;
  /** Where the bytes of a file of a signal are read, where the view was told. */
  readonly signalFileHref: ((number: number, fileId: string) => string) | undefined;
  /** Reads the whole text of an event, where the view can. */
  readonly readWhole: ((n: number) => void) | undefined;
  readonly openPicture: PictureState["open"];
}

export interface TalkLineProps {
  readonly one: TalkItem;
  readonly hands: TalkHands;
  /** The account's picture, beside what it said. */
  readonly agent: RestPerson | undefined;
  /** When the turn the line ends began, for a line that ends one. */
  readonly began: string | undefined;
  /** The files that came with what the agent was told, as the account's record names them. */
  readonly files: readonly SignalFile[] | undefined;
  /** The line's text read whole: its own, or its call's for a tool. */
  readonly whole: string | undefined;
  /** A tool's answer read whole. */
  readonly wholeAnswer: string | undefined;
  /** The event of the line whose whole text is being read, by its number. */
  readonly reading: number | undefined;
  /** The day it is: a moment of today is said by its hour alone, so a new day draws the lines again. */
  readonly today: string;
  /**
   * When the line before this one was: a line of the same day says its hour alone, and the day
   * is said once, on the first line of it. The first line is read against today.
   */
  readonly after: string | undefined;
  /**
   * What the sub-agent the line's call started did, a line each, for a call that started one
   * (ADR-0141): drawn inside the line, each again only when it changed.
   */
  readonly steps?: readonly TalkStep[] | undefined;
  /**
   * For a call that started a sub-agent or has no answer: whether the session is one whose agent
   * is at work, so that what the record does not end is running. Said on no other line.
   */
  readonly live?: boolean | undefined;
  /** Whether the line stands under the sub-agent that made it: whose it is, is then not said again. */
  readonly inside?: boolean | undefined;
}

/** A line of a conversation with the number it is told apart by. */
export type TalkStep = TalkLineProps & { readonly key: number };

/** Whether two things of a session are the same events: a thing is made anew each time the events are read through. */
function sameItem(a: TalkItem, b: TalkItem): boolean {
  if (a.type === "tool" || b.type === "tool") {
    // What a sub-agent did is compared as the lines it is drawn in, and not here.
    return (
      a.type === "tool" &&
      b.type === "tool" &&
      a.call === b.call &&
      a.result === b.result &&
      a.permission === b.permission &&
      a.endedAt === b.endedAt &&
      a.over === b.over
    );
  }
  return a.type === b.type && a.event === b.event;
}

/** Whether two lists of a signal's files name the same files: the record is read again every few seconds. */
function sameFiles(
  a: readonly SignalFile[] | undefined,
  b: readonly SignalFile[] | undefined,
): boolean {
  if (a === b) {
    return true;
  }
  return (
    a !== undefined &&
    b !== undefined &&
    a.length === b.length &&
    a.every((file, index) => {
      const other = b[index];
      return (
        other !== undefined &&
        file.id === other.id &&
        file.name === other.name &&
        file.size === other.size &&
        file.contentType === other.contentType
      );
    })
  );
}

/** Whether the lines of two sub-agents would be drawn the same: as many, each the same line. */
function sameSteps(
  a: readonly TalkStep[] | undefined,
  b: readonly TalkStep[] | undefined,
): boolean {
  if (a === undefined || b === undefined) {
    return a === b;
  }
  return (
    a.length === b.length &&
    a.every((line, index) => {
      const other = b[index];
      return other !== undefined && line.key === other.key && sameLine(line, other);
    })
  );
}

/** Whether a line would be drawn the same: then it is not drawn again. */
export function sameLine(a: TalkLineProps, b: TalkLineProps): boolean {
  return (
    sameItem(a.one, b.one) &&
    a.hands === b.hands &&
    a.agent === b.agent &&
    a.began === b.began &&
    sameFiles(a.files, b.files) &&
    a.whole === b.whole &&
    a.wholeAnswer === b.wholeAnswer &&
    a.reading === b.reading &&
    a.today === b.today &&
    a.after === b.after &&
    a.live === b.live &&
    a.inside === b.inside &&
    sameSteps(a.steps, b.steps)
  );
}

/** When the turn an event ends began, by the event's number: the first thing the agent was sent after the turn before. */
export function turnStarts(events: readonly RestTranscriptEvent[]): ReadonlyMap<number, string> {
  const starts = new Map<number, string>();
  let since: string | undefined;
  for (const event of events) {
    if (event.kind === "status" && event.data.turn === "completed") {
      if (since !== undefined) {
        starts.set(event.n, since);
      }
      since = undefined;
    } else if ((event.kind === "person" || event.kind === "wake") && since === undefined) {
      since = event.at;
    }
  }
  return starts;
}

/**
 * What each line of a conversation is given, in order, with the number it is told apart by:
 * its own events, and of everything the view holds only what the line itself shows, so that a
 * line's props say the same until the line would be drawn otherwise. A call that started a
 * sub-agent is given the lines of what that sub-agent did, made the same way.
 */
export function talkLinesOf(input: {
  readonly items: readonly TalkItem[];
  readonly hands: TalkHands;
  readonly agent: RestPerson | undefined;
  readonly began: ReadonlyMap<number, string>;
  readonly signalFiles: TranscriptViewProps["signalFiles"];
  readonly whole: WholeTexts;
  /** The session the events are of. */
  readonly of: string | undefined;
  /** The event whose whole text is being read, by its number. */
  readonly reading: number | undefined;
  readonly today: string;
  /** Whether the session is one whose agent is at work: left out, it is not. */
  readonly live?: boolean | undefined;
}): readonly TalkStep[] {
  const { whole, of, reading } = input;
  const linesOf = (
    items: readonly TalkItem[],
    inside: boolean,
    from: string | undefined,
    live: boolean,
  ): TalkStep[] => {
    let before = from;
    return items.flatMap((one) => {
      const main = one.type === "tool" ? one.call : one.event;
      const answer = one.type === "tool" ? one.result : undefined;
      const first = firstOf(one);
      if (first === undefined) {
        return [];
      }
      const signal = one.type === "told" ? one.event.data.signal : undefined;
      const after = before;
      before = first.at;
      const steps =
        one.type === "tool" && one.steps !== undefined
          ? {
              // What a sub-agent called runs no longer than the sub-agent does.
              steps: linesOf(
                one.steps,
                true,
                first.at,
                subAgentOf(one, { now: 0, live })?.state === "running",
              ),
              live,
            }
          : one.type === "tool" && one.result === undefined
            ? { live: live && one.endedAt === undefined }
            : {};
      return [
        {
          key: first.n,
          one,
          hands: input.hands,
          // The account's picture stands beside what it said, and nowhere else: what a
          // sub-agent said is a step, with no picture, and is not drawn again for one.
          agent:
            one.type === "said" && subagentOf(one.event) === undefined ? input.agent : undefined,
          began: one.type === "tool" ? undefined : input.began.get(one.event.n),
          files: typeof signal === "number" ? input.signalFiles?.(signal) : undefined,
          whole: main === undefined ? undefined : wholeOf(whole, of, main.n),
          wholeAnswer: answer === undefined ? undefined : wholeOf(whole, of, answer.n),
          reading:
            reading !== undefined && (reading === main?.n || reading === answer?.n)
              ? reading
              : undefined,
          today: input.today,
          after,
          ...steps,
          ...(inside ? { inside: true } : {}),
        },
      ];
    });
  };
  return linesOf(input.items, false, undefined, input.live === true);
}

/**
 * One line of a conversation. It is drawn again only when its own events, its own texts read
 * whole or what it is handed changed: a session of thousands of events draws one line for an
 * event that arrives, not all of them.
 */
const TalkLine: NamedExoticComponent<TalkLineProps> = memo(function Line(
  props: TalkLineProps,
): ReactNode {
  const pack = useLanguage();
  const all = pack.messages;
  const words = all.agents.page.live;
  const { one, hands } = props;
  const kinds: Readonly<Record<string, string>> = words.kinds;
  /**
   * The words of an event, whole where they were read whole, with the way to read the rest: as
   * text that keeps its spaces and its lines, or, for what the agent said (`said`), as Markdown
   * rendered to elements, with no picture fetched (ADR-0141).
   */
  const text = (
    event: RestTranscriptEvent,
    className: string,
    read: string | undefined,
    said = false,
  ): ReactNode => {
    const shown = read ?? event.text;
    const readWhole = hands.readWhole;
    return (
      <>
        {shown.length > 0 &&
          (said ? (
            <Markdown source={shown} picturesAsLinks marksHidden />
          ) : (
            <pre className={className}>
              <Shown text={shown} />
            </pre>
          ))}
        {event.whole !== null && read === undefined && (
          <p className="sc-talk-cut sc-fine">
            {words.cutAt(formatBytes(event.whole))}{" "}
            {readWhole !== undefined && (
              <Button
                variant="ghost"
                size="sm"
                disabled={props.reading === event.n}
                onClick={() => readWhole(event.n)}
              >
                {words.whole}
              </Button>
            )}
          </p>
        )}
      </>
    );
  };
  const pictures = (event: RestTranscriptEvent | undefined): ReactNode =>
    event === undefined || event.files.length === 0 ? null : (
      <ul className="sc-talk-pictures">
        {event.files.map((file) => (
          <li key={file.id}>
            <PictureThumb
              picture={{
                src: hands.fileHref(file.id),
                thumb: thumbOf(hands.fileHref(file.id)),
                alt: file.name,
                name: file.name,
                size: file.size,
              }}
              onOpen={hands.openPicture}
            />
          </li>
        ))}
      </ul>
    );
  const when = (event: RestTranscriptEvent): ReactNode => (
    <Time iso={event.at} precision="clock" against={props.after} />
  );
  if (one.type === "tool") {
    const first = one.call ?? one.permission ?? one.result;
    if (first === undefined) {
      return null;
    }
    const name = word(one.call?.data[TOOL]) ?? word(one.permission?.data[TOOL]);
    const failed = one.result?.data.error === true;
    const answer = word(one.permission?.data.answer);
    const refused = answer !== undefined && answer !== "allowed";
    // Leave the runner answered for, or the product refused by itself, is a line of the runner's
    // own: why, and what it was asked for.
    const own = one.permission && runnerLine(one.permission, pack);
    const asked = own?.rest ?? one.permission?.text ?? "";
    const line = firstLine(
      one.call?.text ?? (one.permission === undefined ? (one.result?.text ?? "") : asked),
    );
    const permission = one.permission !== undefined && (
      <p className="sc-talk-note-line">
        <span>
          <Shown
            text={[
              kinds.permission ?? "",
              own?.text ?? (answer === undefined ? "" : wordOf(words.answers, answer)),
              asked,
            ]
              .filter((part) => part.length > 0)
              .join(" · ")}
          />
        </span>
      </p>
    );
    // Whose the call is, where a sub-agent made it: read off the line's own events, as
    // everything a line shows is, so that it is drawn again only when they are others. Under
    // the sub-agent that made it, it is not said again.
    const sub = props.inside === true ? undefined : subagentOf(first);
    // A call that started a sub-agent is that sub-agent's row: what it is called, how much it
    // did and how it stands; opened, what it was started with, what it did, a line each, and
    // what it answered.
    const started = subAgentOf(one, { now: 0, live: props.live === true });
    if (started !== undefined) {
      const steps = props.steps ?? [];
      const calls = words.agent.calls(started.calls);
      // What it is called: by the call, by its events, or as the tool that started it is.
      const called = started.name.length === 0 ? (name ?? kinds.tool_call) : started.name;
      return (
        <li
          className={cx(
            "sc-talk-item",
            "sc-talk-step",
            "sc-talk-tool",
            (started.state === "failed" || refused) && "sc-talk-tool-failed",
          )}
          data-n={first.n}
        >
          <details className="sc-talk-tool-fold">
            <summary className="sc-talk-tool-head sc-talk-agent-head">
              <span className="sc-name sc-talk-agent-name" title={hiddenWritten(called ?? "")}>
                <Shown text={called ?? ""} />
              </span>
              {sub !== undefined && <Badge>{words.subagent(hiddenWritten(sub))}</Badge>}
              {refused ? (
                <Badge tone="warning">{words.toolRefused}</Badge>
              ) : started.state === "running" ? (
                <Badge tone="success" kind="state" live>
                  {words.agent.states.running}
                </Badge>
              ) : started.state === "failed" ? (
                <Badge tone="danger">{words.agent.states.failed}</Badge>
              ) : (
                <Badge>{words.agent.states[started.state]}</Badge>
              )}
              {when(first)}
              <span className="sc-muted sc-talk-agent-facts">
                <span className="sc-talk-kind">{words.agent.label}</span>
                {started.state === "running" ? (
                  <>
                    {workingWord(words.working, started.at)} · {calls} ·{" "}
                    <RunningFor since={started.startedAt} />
                  </>
                ) : (
                  `${calls} · ${clockOf(started.seconds)}`
                )}
              </span>
            </summary>
            <div className="sc-talk-tool-body">
              {permission}
              {one.call !== undefined && text(one.call, "sc-talk-code", props.whole)}
              {steps.length > 0 && (
                <ol className="sc-talk sc-talk-steps" aria-label={words.agent.steps}>
                  {steps.map(({ key, ...step }) => (
                    <TalkLine key={key} {...step} />
                  ))}
                </ol>
              )}
              {one.result !== undefined &&
                text(one.result, "sc-talk-code sc-talk-code-answer", props.wholeAnswer)}
            </div>
          </details>
          {pictures(one.result)}
        </li>
      );
    }
    return (
      <li
        className={cx(
          "sc-talk-item",
          "sc-talk-step",
          "sc-talk-tool",
          (failed || refused) && "sc-talk-tool-failed",
        )}
        data-n={first.n}
      >
        <details className="sc-talk-tool-fold">
          <summary className="sc-talk-tool-head">
            <code className="sc-talk-tool-name">
              <Shown text={name ?? kinds.tool_call ?? ""} />
            </code>
            <span className="sc-talk-tool-line">
              <Shown text={line} />
            </span>
            {sub !== undefined && <Badge>{words.subagent(hiddenWritten(sub))}</Badge>}
            {failed && <Badge tone="danger">{words.toolFailed}</Badge>}
            {refused && <Badge tone="warning">{words.toolRefused}</Badge>}
            {one.result === undefined && one.call !== undefined && !refused && (
              <span className="sc-muted">
                {props.live === true ? words.toolRunning : words.toolEndUnknown}
              </span>
            )}
            {when(first)}
          </summary>
          <div className="sc-talk-tool-body">
            {permission}
            {one.call !== undefined && text(one.call, "sc-talk-code", props.whole)}
            {one.result !== undefined &&
              text(one.result, "sc-talk-code sc-talk-code-answer", props.wholeAnswer)}
          </div>
        </details>
        {pictures(one.result)}
      </li>
    );
  }
  const { event } = one;
  if (event.sealed !== null) {
    return (
      <li className="sc-talk-item sc-talk-note sc-fine" data-n={event.n}>
        <span className="sc-talk-note-line">
          {words.sealed(
            event.sealed.by === null ? "?" : shownName(event.sealed.by, all.people.removed),
            event.sealed.reason,
          )}
        </span>
        {when(event)}
      </li>
    );
  }
  if (one.type === "told") {
    const number = typeof event.data.signal === "number" ? event.data.signal : undefined;
    const kind = word(event.data.kind);
    // A session writes who told it by the login it was handed, and through what: of a member who
    // was erased meanwhile those are the console's own tokens (ADR-0352), said in the reader's words.
    const agent = word(event.data.agent);
    const through = agent === undefined ? undefined : shownAgentName(agent, all.people.anAgent);
    const unseen = word(event.data.unseen);
    const others = word(event.data.files);
    const listed =
      number === undefined
        ? undefined
        : props.files?.filter((file) => !isPicture(file.contentType));
    const by = word(event.data.by);
    const who = by === ERASED_LOGIN ? all.people.removed : (by ?? words.kinds.person);
    // An interrupt with no words of its own stopped the turn so that what waited is read: a
    // note of who did, and no message.
    if (
      kind === "interrupt" &&
      event.text.length === 0 &&
      event.files.length === 0 &&
      others === undefined
    ) {
      return (
        <li className="sc-talk-item sc-talk-note sc-fine" data-n={event.n}>
          <span className="sc-talk-note-line">
            {words.interrupted(who)}
            {when(event)}
          </span>
        </li>
      );
    }
    const signalFileHref = hands.signalFileHref;
    return (
      <li className="sc-talk-item sc-talk-told" data-n={event.n}>
        <div className="sc-talk-bubble">
          {text(event, "sc-talk-text", props.whole)}
          {pictures(event)}
          {listed !== undefined && listed.length > 0 ? (
            <ul className="sc-chosen-files" aria-label={words.files}>
              {listed.map((file) => (
                <li key={file.id} className="sc-chosen-file">
                  {signalFileHref === undefined || number === undefined ? (
                    <span>{file.name}</span>
                  ) : (
                    <a href={signalFileHref(number, file.id)} download={file.name}>
                      {file.name}
                    </a>
                  )}{" "}
                  <span className="sc-muted">{formatBytes(file.size)}</span>
                </li>
              ))}
            </ul>
          ) : (
            others !== undefined && (
              <p className="sc-talk-note-line">
                {words.files}: {hiddenWritten(others)}
              </p>
            )
          )}
          {unseen !== undefined && (
            <p className="sc-talk-note-line sc-talk-unseen">
              {words.unseen(hiddenWritten(unseen))}
            </p>
          )}
        </div>
        <div className="sc-talk-meta sc-fine">
          <span className="sc-name">{who}</span>
          {through !== undefined && <span>{words.through(through)}</span>}
          {kind !== undefined && kind !== "tell" && (
            <Badge>{wordOf(words.signalKinds, kind)}</Badge>
          )}
          {when(event)}
        </div>
        {event.data.unread === true && (
          <p className="sc-talk-note-line sc-talk-unread">{words.unread}</p>
        )}
      </li>
    );
  }
  if (one.type === "said") {
    const sub = subagentOf(event);
    // What a sub-agent said is a step of the work, and not the agent's word to whoever reads:
    // folded as a thought is, under the sub-agent's name where it stands apart from its row.
    if (sub !== undefined) {
      return (
        <li className="sc-talk-item sc-talk-step sc-talk-thought" data-n={event.n}>
          <details className="sc-talk-tool-fold">
            <summary className="sc-talk-tool-head">
              <span className="sc-talk-kind">{kinds.assistant}</span>
              <span className="sc-talk-tool-line">
                <Shown text={saidLine(event.text)} />
              </span>
              {props.inside !== true && <Badge>{words.subagent(hiddenWritten(sub))}</Badge>}
              {when(event)}
            </summary>
            <div className="sc-talk-tool-body">
              {text(event, "sc-talk-text", props.whole, true)}
              {pictures(event)}
            </div>
          </details>
        </li>
      );
    }
    return (
      <li className="sc-talk-item sc-talk-said" data-n={event.n}>
        {props.agent !== undefined && <Avatar person={props.agent} size="sm" />}
        <div className="sc-talk-prose">
          {text(event, "sc-talk-text", props.whole, true)}
          {pictures(event)}
        </div>
        {when(event)}
      </li>
    );
  }
  if (one.type === "thought") {
    const sub = props.inside === true ? undefined : subagentOf(event);
    return (
      <li className="sc-talk-item sc-talk-step sc-talk-thought" data-n={event.n}>
        <details className="sc-talk-tool-fold">
          <summary className="sc-talk-tool-head">
            <span className="sc-talk-kind">{kinds.thinking}</span>
            <span className="sc-talk-tool-line">
              <Shown text={firstLine(event.text)} />
            </span>
            {sub !== undefined && <Badge>{words.subagent(hiddenWritten(sub))}</Badge>}
            {when(event)}
          </summary>
          <div className="sc-talk-tool-body">{text(event, "sc-talk-text", props.whole)}</div>
        </details>
      </li>
    );
  }
  // Where a turn ended: a line, with how long the agent was at it where the record says when it began.
  if (event.kind === "status" && event.data.turn === "completed") {
    const from = props.began;
    const seconds =
      from === undefined
        ? undefined
        : Math.max(0, Math.round((Date.parse(event.at) - Date.parse(from)) / 1000));
    return (
      <li className="sc-talk-item sc-talk-turn" data-n={event.n}>
        <span className="sc-talk-note-line">
          {words.turnDone(Number.isFinite(seconds) ? seconds : undefined)}
          {when(event)}
        </span>
      </li>
    );
  }
  // A wake, a status, an error, and whatever a newer runner calls otherwise: a note between.
  // What the note's own words say already, how a session or a sub-agent ended and what cut the
  // agent at work, is not said twice as a fact.
  // The id of the call that started a sub-agent is for joining, and says nothing to a reader;
  // whose a note is, is not said again under the sub-agent that made it.
  // A line of the runner's own is said in the reader's language, with the product's words of
  // why, where it gave any, under it as they came.
  const full = props.whole ?? event.text;
  const own = runnerLine({ kind: event.kind, data: event.data, text: full }, pack);
  const facts = Object.entries(event.data).filter(
    ([name, fact]) =>
      fact !== null &&
      (own === undefined
        ? name !== "signal" &&
          name !== "kind" &&
          name !== "ended" &&
          name !== "over" &&
          name !== "cut" &&
          name !== "line" &&
          name !== "parent"
        : own.shows(name)) &&
      !(name === "subagent" && props.inside === true),
  );
  const said = own?.rest ?? full;
  const lines = said.split("\n").filter((line) => line.trim().length > 0);
  const short = own === undefined && lines.length === 1 ? lines[0] : own?.text;
  return (
    <li
      className={cx(
        "sc-talk-item",
        "sc-talk-note",
        "sc-fine",
        event.kind === "error" && "sc-talk-note-error",
      )}
      data-n={event.n}
    >
      <span className="sc-talk-note-line">
        <span className="sc-talk-kind">{kinds[event.kind] ?? event.kind}</span>
        {facts.map(([name, fact]) => (
          <span key={name} className="sc-talk-fact">
            <Shown text={`${wordOf(words.facts, name)} ${String(fact)}`} />
          </span>
        ))}
        {short !== undefined && (
          <span>
            <Shown text={short} />
          </span>
        )}
        {when(event)}
      </span>
      {lines.length > (own === undefined ? 1 : 0) &&
        text(
          { ...event, text: said },
          "sc-talk-text sc-talk-text-note",
          props.whole === undefined ? undefined : said,
        )}
      {pictures(event)}
    </li>
  );
}, sameLine);

/**
 * A session as a conversation: what the agent was told at the right, as whoever said it wrote
 * it, with the files that came with it; what the agent said at the left, beside its picture; its
 * thoughts folded; a tool's call and what it answered as one row that opens, the steps of a turn
 * close together; a sub-agent as one row that opens on what it did; a wake, a status and an
 * error as notes between, and a line where a turn ended, with how long it took. A picture opens
 * large over the page. What the agent said is Markdown rendered to elements; everything else its
 * product printed is text, and nothing of either is ever HTML (ADR-0141). Each line is drawn
 * once and again only when it changed, however long the session is.
 */
export function TranscriptView(props: TranscriptViewProps) {
  const words = useWords().agents.page.live;
  const shown = usePicture();
  // What was read whole belongs to the session it was read in: the events of another carry the
  // same numbers, and a view that goes on to show them must show none of this.
  const [whole, setWhole] = useState<WholeTexts>(NO_WHOLE);
  const [reading, setReading] = useState<
    { readonly of: string | undefined; readonly n: number } | undefined
  >(undefined);
  const of = props.of;
  const showing = useRef(of);
  showing.current = of;
  // What the view is given may be made anew by whoever renders it; the lines are handed the
  // same hands each time, which reach for what was given last.
  const given = useRef(props);
  given.current = props;
  const readWhole = useCallback(
    (n: number) => {
      const load = given.current.onReadWhole;
      if (load === undefined) {
        return;
      }
      setReading({ of, n });
      void load(n)
        .then((text) => {
          // An answer that arrives once another session is shown is that session's no more.
          if (showing.current === of) {
            setWhole((current) => withWhole(current, of, n, text));
          }
        })
        .catch(() => undefined)
        .finally(() =>
          setReading((current) =>
            current !== undefined && current.of === of && current.n === n ? undefined : current,
          ),
        );
    },
    [of],
  );
  const reads = props.onReadWhole !== undefined;
  const hasSignalFiles = props.signalFileHref !== undefined;
  const openPicture = shown.open;
  const hands = useMemo<TalkHands>(
    () => ({
      fileHref: (fileId) => given.current.fileHref(fileId),
      signalFileHref: hasSignalFiles
        ? (number, fileId) => given.current.signalFileHref?.(number, fileId) ?? ""
        : undefined,
      readWhole: reads ? readWhole : undefined,
      openPicture,
    }),
    [hasSignalFiles, reads, readWhole, openPicture],
  );
  const events = props.events;
  const items = useMemo(() => talkOf(events), [events]);
  const began = useMemo(() => turnStarts(events), [events]);
  if (events.length === 0) {
    return (
      <>
        {props.empty ?? null}
        {props.foot !== undefined && props.foot !== null && (
          <ol className="sc-talk" aria-label={words.transcript}>
            {props.foot}
          </ol>
        )}
      </>
    );
  }
  const lines = talkLinesOf({
    items,
    hands,
    agent: props.agent,
    began,
    signalFiles: props.signalFiles,
    whole,
    of,
    reading: reading !== undefined && reading.of === of ? reading.n : undefined,
    today: today(),
    live: props.live,
  });
  return (
    <>
      <ol className="sc-talk" aria-label={words.transcript}>
        {lines.map(({ key, ...line }) => (
          <TalkLine key={key} {...line} />
        ))}
        {props.foot}
      </ol>
      <Lightbox picture={shown.shown} onClose={shown.close} />
    </>
  );
}

export interface TalkWaitingProps {
  /** The words that wait, the oldest first: `waitingOf` says which. */
  readonly signals: readonly RestSignal[];
  /**
   * Why they wait, which says when they are handed over: a turn under way that the product
   * takes a message in (`call`) or takes none in (`turn`), which is also what the account's
   * own reset waits for whatever its product takes in a turn; an agent that is stopped, a
   * runner not heard from, or nothing but the moment it takes to hand them over (`soon`);
   * or, of words that wait (ADR-0214) and no tool call they are handed into, whatever wakes
   * the agent next (`next`): `waitingWhyOf` says which.
   */
  readonly why: "call" | "turn" | "stopped" | "unheard" | "soon" | "next";
  /** Where the bytes of a file of a signal are read. */
  readonly fileHref?: ((number: number, fileId: string) => string) | undefined;
  readonly busy?: boolean | undefined;
  /**
   * Stops the turn under way so that what waits is read now. Left out, or with no turn to
   * stop, there is no such way.
   */
  readonly onInterrupt?: (() => void) | undefined;
}

/**
 * What was said and the agent has not taken yet, at the foot of the conversation: each as it
 * will stand there, quieter, with what it was where it was more than a tell and when it is
 * read; and under the last, while a turn is under way, the way to have them read now. Rows of
 * the conversation's list.
 */
export function TalkWaiting(props: TalkWaitingProps) {
  const words = useWords().agents.page.live;
  const removed = useWords().people.removed;
  const waits = words.waiting;
  if (props.signals.length === 0) {
    return null;
  }
  const stops = props.onInterrupt !== undefined && (props.why === "call" || props.why === "turn");
  return (
    <>
      {props.signals.map((signal, index) => {
        const last = index === props.signals.length - 1;
        const pictures = signal.attachments.filter((file) => isPicture(file.contentType));
        const others = signal.attachments.filter((file) => !isPicture(file.contentType));
        return (
          <li
            key={signal.number}
            className="sc-talk-item sc-talk-told sc-talk-waiting"
            data-signal={signal.number}
          >
            <div className="sc-talk-bubble">
              {signal.text.length > 0 && (
                <pre className="sc-talk-text">
                  <Shown text={signal.text} />
                </pre>
              )}
              {pictures.length > 0 && props.fileHref !== undefined && (
                <ul className="sc-talk-pictures">
                  {pictures.map((file) => (
                    <li key={file.id}>
                      <img
                        src={props.fileHref?.(signal.number, file.id)}
                        alt={file.name}
                        title={`${file.name} · ${formatBytes(file.size)}`}
                        loading="lazy"
                      />
                    </li>
                  ))}
                </ul>
              )}
              {others.length > 0 && (
                <ul className="sc-chosen-files" aria-label={words.files}>
                  {others.map((file) => (
                    <li key={file.id} className="sc-chosen-file">
                      <span>{file.name}</span>{" "}
                      <span className="sc-muted">{formatBytes(file.size)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="sc-talk-meta sc-fine">
              <span className="sc-name">
                {signal.by === null ? words.kinds.person : shownName(signal.by, removed)}
              </span>
              {signal.kind !== "tell" && <Badge>{wordOf(words.signalKinds, signal.kind)}</Badge>}
              <Time iso={signal.at} precision="clock" />
            </div>
            {last && (
              <p className="sc-talk-wait sc-fine" role="status">
                <span>{waits[props.why]}</span>
                {stops && (
                  <Button
                    size="sm"
                    disabled={props.busy === true}
                    title={waits.interruptHint}
                    onClick={props.onInterrupt}
                  >
                    {waits.interrupt}
                  </Button>
                )}
              </p>
            )}
          </li>
        );
      })}
    </>
  );
}

/**
 * The sign that the agent is at work while a turn is under way: its picture, three dots, and
 * what it is at, a thought, a tool by its name, or the work between. Where sub-agents run, it
 * says how many, with each under it: its name, what it is at, how many tools it called and how
 * long it has run, which the page counts by itself (ADR-0141). Sub-agents that go on in the
 * background are at work past the turn that started them (ADR-0161), and the sign stands for
 * them alone then. Of an account at the console whose message waits for its turn (ADR-0380) it
 * says that and for how long, with no dots: nobody is at work yet. A row of the conversation's
 * list; nothing where no turn is under way, no sub-agent is at work and no message waits so.
 */
export function TalkWorking(props: {
  readonly working: Working | undefined;
  readonly agent?: RestPerson | undefined;
  /** The sub-agents at work in the session: `atWorkOf` says which. */
  readonly agents?: readonly SubAgent[] | undefined;
  /** Since when a message of the account waits for its turn at the console; nothing where none does. */
  readonly queuedAt?: string | undefined;
}) {
  const live = useWords().agents.page.live;
  const words = live.working;
  const { working } = props;
  const agents = props.agents ?? [];
  if (props.queuedAt !== undefined && agents.length === 0) {
    return (
      <li className="sc-talk-item sc-talk-working sc-note" role="status">
        {props.agent !== undefined && <Avatar person={props.agent} size="sm" />}
        <span>{words.queued}</span>
        <span aria-live="off">
          <RunningFor since={props.queuedAt} />
        </span>
      </li>
    );
  }
  if (working === undefined && agents.length === 0) {
    return null;
  }
  return (
    <li
      className={cx(
        "sc-talk-item",
        "sc-talk-working",
        "sc-note",
        agents.length > 0 && "sc-talk-working-agents",
      )}
      role="status"
    >
      {props.agent !== undefined && <Avatar person={props.agent} size="sm" />}
      <span className="sc-talk-dots" aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
      <span>{agents.length > 0 ? words.agents(agents.length) : workingWord(words, working)}</span>
      {agents.length > 0 && (
        // A clock that ticks is not read out at every second.
        <ul className="sc-talk-agents" aria-live="off">
          {agents.map((one) => (
            <li key={one.n} className="sc-talk-agents-row">
              <span className="sc-name sc-talk-agent-name">
                <Shown text={one.name.length === 0 ? live.agent.label : one.name} />
              </span>
              <span className="sc-talk-agents-facts">
                {workingWord(words, one.at)} · {live.agent.calls(one.calls)} ·{" "}
                <RunningFor since={one.startedAt} />
              </span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export interface ChatPaneProps {
  /** What the pane is called to a screen reader. */
  readonly label: string;
  /** The conversation: whatever is read in the pane, which scrolls by itself. */
  readonly children: ReactNode;
  /** The box to speak in, at the pane's foot, always in sight. */
  readonly composer?: ReactNode;
  /**
   * Changes when whoever reads said something: the pane goes to its end and follows from
   * there, wherever they had scrolled to.
   */
  readonly said?: number | undefined;
}

/**
 * A conversation in a pane of its own, as a chat is read: it scrolls within the pane, with the
 * box to speak in at its foot. The pane follows the conversation's end while whoever reads is
 * there, leaves them where they are once they scrolled up to read, and then offers the way
 * back to the latest, saying when something arrived meanwhile.
 */
export function ChatPane(props: ChatPaneProps) {
  const words = useWords().agents.page.live;
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const whole = useRef<HTMLElement>(null);
  /** Whether the pane follows its end: true until whoever reads scrolls away from it. */
  const follows = useRef(true);
  /** Until when a scroll is taken for the reader's own: set by what a hand does to the pane. */
  const hand = useRef(0);
  const [away, setAway] = useState(false);
  const [fresh, setFresh] = useState(false);
  const toEnd = () => {
    const pane = scroller.current;
    if (pane !== null) {
      follows.current = true;
      pane.scrollTop = pane.scrollHeight;
      setAway(false);
      setFresh(false);
    }
  };
  // The pane is as tall as the window leaves under what stands over it on the page, so that
  // the box to speak in is in sight without scrolling: where it begins is measured, here and
  // whenever the page is drawn again or the window changes, and the stylesheet takes it from there.
  useEffect(() => {
    const measure = () => {
      const pane = whole.current;
      if (pane !== null) {
        const top = Math.round(pane.getBoundingClientRect().top + window.scrollY);
        pane.style.setProperty("--sc-chat-top", `${top}px`);
      }
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  });
  useEffect(() => {
    const pane = scroller.current;
    const inner = content.current;
    if (pane === null || inner === null) {
      return;
    }
    const now = () => (typeof performance === "undefined" ? Date.now() : performance.now());
    const onHand = () => {
      hand.current = now() + HAND_MS;
    };
    const onScroll = () => {
      const byHand = now() < hand.current;
      const goes = followsAfter(follows.current, byHand, pane);
      follows.current = goes;
      setAway(!goes);
      if (goes) {
        setFresh(false);
        // Moved by itself while it follows: the conversation changed under it, so back to its end.
        if (!byHand && !followsEnd(pane)) {
          pane.scrollTop = pane.scrollHeight;
        }
      } else if (byHand) {
        // A finger let go goes on scrolling for a while: each step of it is still the reader's.
        hand.current = now() + HAND_MS;
      }
    };
    pane.addEventListener("scroll", onScroll, { passive: true });
    const hands = ["wheel", "touchstart", "touchmove", "pointerdown", "keydown"] as const;
    for (const name of hands) {
      pane.addEventListener(name, onHand, { passive: true });
    }
    // What arrives, and a picture that loads late, change how tall the conversation is: the
    // pane goes with it while it is followed, and says that there is more where it is not.
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(() => {
            if (follows.current) {
              pane.scrollTop = pane.scrollHeight;
            } else {
              setFresh(true);
            }
          });
    observer?.observe(inner);
    pane.scrollTop = pane.scrollHeight;
    return () => {
      pane.removeEventListener("scroll", onScroll);
      for (const name of hands) {
        pane.removeEventListener(name, onHand);
      }
      observer?.disconnect();
    };
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `said` is the trigger
  useEffect(() => {
    if (props.said !== undefined && props.said > 0) {
      toEnd();
    }
  }, [props.said]);
  return (
    <section className="sc-panel sc-chat" aria-label={props.label} ref={whole}>
      <div className="sc-chat-scroll" ref={scroller}>
        <div className="sc-chat-content" ref={content}>
          {props.children}
        </div>
      </div>
      {away && (
        <div className="sc-chat-latest">
          <Button size="sm" onClick={toEnd}>
            {fresh ? words.latestNew : words.latest}
          </Button>
        </div>
      )}
      {props.composer !== undefined && props.composer !== null && (
        <div className="sc-chat-foot">{props.composer}</div>
      )}
    </section>
  );
}

/**
 * The files of a tell with the ones just chosen added: a file that is there already is not
 * added again, so that nothing is sent twice.
 */
export function withChosen(current: readonly File[], chosen: readonly File[]): readonly File[] {
  const same = (one: File, other: File): boolean =>
    one.name === other.name && one.size === other.size && one.lastModified === other.lastModified;
  const added: File[] = [];
  for (const file of chosen) {
    if (![...current, ...added].some((one) => same(one, file))) {
      added.push(file);
    }
  }
  return [...current, ...added];
}

/** The files of a tell without the one at a place: what the way out of its chip leaves. */
export function withoutChosen(current: readonly File[], at: number): readonly File[] {
  return current.filter((_, index) => index !== at);
}

/**
 * Whether a key pressed in the box tells what is written: Enter alone, as the boxes of agent
 * products have it, with Shift for a new line; and never while a word is still being composed,
 * as Korean is, where Enter ends the composing and not the message.
 */
export function tellsWith(event: {
  readonly key: string;
  readonly shiftKey?: boolean;
  readonly isComposing?: boolean;
  readonly keyCode?: number;
}): boolean {
  // 229 is what a browser says of a key pressed while composing, where it says nothing else.
  return (
    event.key === "Enter" &&
    event.shiftKey !== true &&
    event.isComposing !== true &&
    event.keyCode !== 229
  );
}

/** A picture pasted from a clipboard is called `image.png` by every browser: a name of its own, by the moment. */
export function pastedName(file: File, at: Date): string {
  if (file.name !== "image.png" && file.name.length > 0) {
    return file.name;
  }
  const two = (value: number): string => String(value).padStart(2, "0");
  const stamp = `${at.getFullYear()}${two(at.getMonth() + 1)}${two(at.getDate())}-${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}`;
  const ending = file.type === "image/jpeg" ? "jpg" : (file.type.split("/")[1] ?? "png");
  return `pasted-${stamp}.${ending}`;
}

/** How tall the box grows with what is written in it, before it scrolls. */
const MAX_BOX_PIXELS = 280;

/** A picture is shown small beside its name where it is no larger than this: a larger one is named alone. */
const MAX_PREVIEW_BYTES = 4 * 1024 * 1024;

export interface SignalComposerProps {
  /** How the agent stands: a stopped agent is told nothing until it is started again, and the box says so. */
  readonly state: AgentState | undefined;
  /**
   * Whether the agent's product takes a picture (`offers.images`): where it takes none, a
   * picture is handed over as a file in its desk, and the box says so before it is sent.
   */
  readonly images?: boolean | undefined;
  readonly busy?: boolean | undefined;
  /** What went wrong with what was sent last, as a line under the box. */
  readonly note?: ReactNode;
  /**
   * Tells the agent what was written, with the files chosen. Where it answers whether the tell
   * was taken, itself or as a promise, `false` or a failure keeps the words and the files in the
   * box, to be sent again, and the box is emptied only once the tell was taken; where it answers
   * nothing, the box is emptied as it is sent.
   */
  readonly onSend: (text: string, files: readonly FileUpload[]) => unknown;
}

/**
 * What a supervisor says to the agent, as the box of a chat is: one box with the words, the
 * files chosen, pasted or dropped on it above them, a picture shown small and any other file by
 * its name, each taken out again from its chip, and under the words the way to choose files and
 * the way to send. Enter tells; Shift with Enter is a new line. What is told stands in the
 * conversation at once, as waiting until the agent takes it, and the way to have it read now is
 * there, beside it: the box has none. What changes how the agent stands, a stop, a restart, a
 * reset, is not said here: `AgentControls` has it.
 */
export function SignalComposer(props: SignalComposerProps) {
  const words = useWords().agents.page.tell;
  const [text, setText] = useState("");
  const [files, setFiles] = useState<readonly File[]>([]);
  const [previews, setPreviews] = useState<Readonly<Record<string, string>>>({});
  const [over, setOver] = useState(false);
  /** Whether a tell is on its way: nothing more is sent until the console answered. */
  const [sending, setSending] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  // The box grows with what is written in it, lines that wrap among them, up to a bound.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `text` is the trigger
  useEffect(() => {
    const area = box.current;
    if (area !== null) {
      area.style.height = "auto";
      area.style.height = `${Math.min(area.scrollHeight + 2, MAX_BOX_PIXELS)}px`;
    }
  }, [text]);
  const said = text.trim();
  const busy = props.busy === true;
  const tooMany = files.length > MAX_SIGNAL_ATTACHMENTS;
  const tooLarge = files.reduce((total, file) => total + file.size, 0) > MAX_FILE_BYTES;
  const keyOf = (file: File): string => `${file.name}-${file.size}-${file.lastModified}`;
  const add = (chosen: readonly File[]) => {
    if (chosen.length === 0) {
      return;
    }
    setFiles((current) => withChosen(current, chosen));
    // A picture is read here to be shown small: the page's policy takes a picture as data.
    for (const file of chosen) {
      if (
        isPicture(file.type) &&
        file.size <= MAX_PREVIEW_BYTES &&
        typeof FileReader !== "undefined"
      ) {
        const reader = new FileReader();
        reader.onload = () => {
          const read = reader.result;
          if (typeof read === "string") {
            setPreviews((current) => ({ ...current, [keyOf(file)]: read }));
          }
        };
        reader.readAsDataURL(file);
      }
    }
  };
  const send = () => {
    const written = text;
    const sent = files;
    const answer = props.onSend(
      said,
      sent.map((file) => ({ name: file.name, bytes: file, contentType: file.type })),
    );
    setSending(true);
    // What was written stays until the console took it: a refusal, or a request that failed,
    // leaves the words and the files where they are, with what went wrong said under them.
    void takenBy(answer).then((taken) => {
      setSending(false);
      if (!taken) {
        return;
      }
      setText((current) => afterTold(current, written));
      setFiles((current) => current.filter((file) => !sent.includes(file)));
      setPreviews((current) =>
        Object.fromEntries(
          Object.entries(current).filter(([key]) => !sent.some((file) => keyOf(file) === key)),
        ),
      );
    });
  };
  const ready = said.length > 0 && !tooMany && !tooLarge && !busy && !sending;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (ready) {
      send();
    }
  };
  const stopped = props.state === "stopped";
  const unseen = props.images === false && files.some((file) => isPicture(file.type));
  return (
    <form
      className={cx("sc-signal-composer", over && "sc-signal-composer-over")}
      aria-label={words.aria}
      onSubmit={submit}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes("Files")) {
          event.preventDefault();
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        if (event.dataTransfer.files.length > 0) {
          event.preventDefault();
          add([...event.dataTransfer.files]);
        }
        setOver(false);
      }}
    >
      <div className="sc-signal-box">
        {files.length > 0 && (
          <ul className="sc-chosen-files sc-signal-files" aria-label={words.files}>
            {files.map((file, index) => {
              const preview = previews[keyOf(file)];
              return (
                <li key={keyOf(file)} className="sc-chosen-file">
                  {preview !== undefined && (
                    <img className="sc-signal-thumb" src={preview} alt="" />
                  )}
                  <span className="sc-signal-file-name">{file.name}</span>{" "}
                  <span className="sc-muted">{formatBytes(file.size)}</span>{" "}
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={words.removeFile(file.name)}
                    onClick={() => setFiles((current) => withoutChosen(current, index))}
                  >
                    ×
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
        <textarea
          ref={box}
          className="sc-signal-text"
          aria-label={words.placeholder}
          placeholder={stopped ? words.placeholderStopped : words.placeholder}
          value={text}
          maxLength={MAX_SIGNAL_LENGTH}
          rows={1}
          onChange={(event) => setText(event.target.value)}
          onPaste={(event) => {
            const pasted = [...event.clipboardData.files];
            if (pasted.length > 0) {
              event.preventDefault();
              const now = new Date();
              add(
                pasted.map((file) => new File([file], pastedName(file, now), { type: file.type })),
              );
            }
          }}
          onKeyDown={(event) => {
            // On a screen that is touched, Enter is the keyboard's new line: the button tells.
            if (
              typeof window !== "undefined" &&
              window.matchMedia?.("(pointer: coarse)").matches === true
            ) {
              return;
            }
            if (
              tellsWith({
                key: event.key,
                shiftKey: event.shiftKey,
                isComposing: event.nativeEvent.isComposing,
                keyCode: event.keyCode,
              })
            ) {
              event.preventDefault();
              if (ready) {
                send();
              }
            }
          }}
        />
        <div className="sc-signal-row">
          <label className="sc-button sc-button-ghost sc-button-sm sc-file-choice">
            {words.attach}
            <input
              className="sc-file-input"
              type="file"
              multiple
              onChange={(event) => {
                add([...(event.target.files ?? [])]);
                // The box is emptied, so that a file taken out can be chosen again.
                event.target.value = "";
              }}
            />
          </label>
          <Button type="submit" variant="primary" size="sm" disabled={!ready}>
            {words.send}
          </Button>
        </div>
      </div>
      {tooMany && (
        <p className="sc-form-error" role="alert">
          {words.tooMany(MAX_SIGNAL_ATTACHMENTS)}
        </p>
      )}
      {tooLarge && (
        <p className="sc-form-error" role="alert">
          {words.tooLarge(formatBytes(MAX_FILE_BYTES))}
        </p>
      )}
      {files.length > 0 && said.length === 0 && <p className="sc-field-hint">{words.needsWords}</p>}
      {unseen && <p className="sc-field-hint">{words.unseen}</p>}
      {props.note !== undefined && <p className="sc-field-hint">{props.note}</p>}
    </form>
  );
}

/** What a supervisor sends from the controls: a wake, and what changes how the agent stands. */
export type AgentControl = "wake" | "stop" | "restart" | "reset";

export interface AgentControlsProps {
  /** How the agent stands, by which what is offered is chosen: a running agent is stopped, one that is not is started again. */
  readonly state: AgentState | undefined;
  readonly busy?: boolean | undefined;
  /**
   * Sends a wake, a stop, a restart or a reset, with the words for the agent where any were
   * written. What it answers says whether the signal was taken, as the box to speak in is
   * answered: `false`, or a request that failed, leaves the words where they are.
   */
  readonly onSend: (kind: AgentControl, text: string) => unknown;
  /** What was sent last, as a line under the ways. */
  readonly note?: ReactNode;
  /** Whether its product works where no turn is ended from here (ADR-0391): said with the stop. */
  readonly away?: boolean | undefined;
}

/**
 * What a supervisor sends an agent apart from what is said to it: a wake, which says there is
 * something to do, as `console agent wake <handle>` does, and is offered while no stop stands,
 * since a stopped agent reads nothing until it is started again; and what changes how the
 * agent stands: a stop, which holds until it is started again; a restart, which goes on with
 * the same conversation; a reset, which begins a new one and is asked twice. Each with words
 * for the agent, where its supervisor has any, and with what it does said under it.
 */
export function AgentControls(props: AgentControlsProps) {
  const words = useWords().agents.page.tell;
  const [text, setText] = useState("");
  const [resetting, setResetting] = useState(false);
  const busy = props.busy === true;
  const send = (kind: AgentControl) => {
    const answer = props.onSend(kind, text.trim());
    setResetting(false);
    // The words stay until the console took the signal, as what is told does.
    void takenBy(answer).then((taken) => {
      if (taken) {
        setText("");
      }
    });
  };
  const running = props.state === "running";
  const stopped = props.state === "stopped";
  return (
    <div className="sc-agent-controls">
      <label className="sc-field">
        <span className="sc-field-label">{words.controlWords}</span>
        <input
          className="sc-input"
          value={text}
          maxLength={MAX_SIGNAL_LENGTH}
          placeholder={words.controlWordsPlaceholder}
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      <div className="sc-agent-controls-ways">
        {!stopped && (
          <Button size="sm" disabled={busy} onClick={() => send("wake")}>
            {words.wake}
          </Button>
        )}
        {!running && (
          <Button size="sm" disabled={busy} onClick={() => send("restart")}>
            {words.restart}
          </Button>
        )}
        {!stopped && (
          <Button size="sm" disabled={busy} onClick={() => send("stop")}>
            {words.stop}
          </Button>
        )}
        {resetting ? (
          <>
            <Button variant="danger" size="sm" disabled={busy} onClick={() => send("reset")}>
              {words.resetConfirm}
            </Button>
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => setResetting(false)}>
              {words.cancel}
            </Button>
          </>
        ) : (
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => setResetting(true)}>
            {words.reset}
          </Button>
        )}
      </div>
      {props.note !== undefined && props.note !== null && (
        <p className="sc-field-hint" role="status">
          {props.note}
        </p>
      )}
      {resetting ? (
        <Callout tone="warning">{words.resetWarning}</Callout>
      ) : (
        <ul className="sc-agent-controls-says">
          {!stopped && (
            <li>
              <b>{words.wake}</b> {words.wakeHint}
            </li>
          )}
          {!running && (
            <li>
              <b>{words.restart}</b> {words.restartHint}
            </li>
          )}
          {!stopped && (
            <li>
              <b>{words.stop}</b> {words.stopHint}
              {props.away === true && ` ${words.stopAway}`}
            </li>
          )}
          <li>
            <b>{words.reset}</b> {words.resetHint}
          </li>
        </ul>
      )}
    </div>
  );
}

export interface AgentChoiceProps {
  readonly runner: RestAgentRunner | null;
  readonly busy?: boolean | undefined;
  /** Sets what is named; `null` for the product's own again. */
  readonly onSet: (choice: { model?: string | null; effort?: string | null }) => void;
}

/** The model and the level of effort an agent runs with, chosen from what its product offers. */
export function AgentChoice(props: AgentChoiceProps) {
  const words = useWords().agents.page.choice;
  const { runner } = props;
  const offers = runner?.offers ?? null;
  if (
    runner === null ||
    offers === null ||
    (offers.models.length === 0 && offers.efforts.length === 0)
  ) {
    return <p className="sc-field-hint">{words.none}</p>;
  }
  const select = (
    label: string,
    name: "model" | "effort",
    offered: readonly string[],
    chosen: string | null,
  ) =>
    offered.length === 0 ? null : (
      <label className="sc-field sc-agent-choice-field">
        <span className="sc-field-label">{label}</span>
        <select
          className="sc-input"
          value={chosen ?? ""}
          disabled={props.busy === true}
          onChange={(event) =>
            props.onSet({ [name]: event.target.value === "" ? null : event.target.value })
          }
        >
          <option value="">{words.own}</option>
          {/* What is chosen stays choosable when the product offers it no more. */}
          {[...new Set([...offered, ...(chosen === null ? [] : [chosen])])].map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>
      </label>
    );
  const running = runner.running;
  return (
    <div className="sc-agent-choice">
      {select(words.model, "model", offers.models, runner.settings.model)}
      {select(words.effort, "effort", offers.efforts, runner.settings.effort)}
      {running !== null && (running.model !== null || running.effort !== null) && (
        <p className="sc-field-hint">
          {words.runsWith(running.model ?? words.own, running.effort ?? words.own)}
        </p>
      )}
    </div>
  );
}

export interface AgentSessionListProps {
  readonly sessions: readonly RestAgentSession[];
  readonly href: (session: RestAgentSession) => string;
  readonly empty?: ReactNode;
}

/**
 * An agent account's sessions, the newest first, a row each that leads to it: when it began and
 * ended, how it ended, what it ran and where, and how much it holds.
 */
export function AgentSessionList(props: AgentSessionListProps) {
  const words = useWords().agents.page.sessions;
  if (props.sessions.length === 0) {
    return <>{props.empty ?? null}</>;
  }
  const ends: Readonly<Record<string, string>> = words.ends;
  return (
    <ul className="sc-agent-sessions" aria-label={words.title}>
      {props.sessions.map((session) => (
        <li key={session.id} className="sc-agent-session">
          <span className="sc-agent-session-when">
            <a className="sc-agent-session-link" href={props.href(session)}>
              <Time iso={session.startedAt} />
            </a>
            {session.endedAt !== null && (
              <span className="sc-agent-session-until">
                {" – "}
                <Time iso={session.endedAt} precision="clock" against={session.startedAt} />
              </span>
            )}
          </span>
          <span className="sc-agent-session-badges">
            {session.ended === null ? (
              <Badge tone="success" kind="state">
                {words.open}
              </Badge>
            ) : (
              <Badge tone={session.ended === "crashed" ? "danger" : "neutral"}>
                {ends[session.ended] ?? session.ended}
              </Badge>
            )}
            {session.away && <Badge tone="warning">{words.away}</Badge>}
          </span>
          <span className="sc-agent-session-facts sc-note">
            {[
              `${session.product.name}${session.product.version === null ? "" : ` ${session.product.version}`}`,
              ...(session.model === null ? [] : [session.model]),
              ...(session.resumed ? [words.resumed] : []),
              session.machine.os === HOSTED_MACHINE.os ? words.atConsole : session.machine.name,
            ].join(" · ")}
          </span>
          <span className="sc-agent-session-count">
            {words.events(session.events)}
            {/* What of it its reader does not read here (ADR-0230), where some of it is read. */}
            {!session.away &&
              session.older !== null &&
              ` · ${words.older[session.older.kept](session.older.upTo)}`}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Above a session's events, what of it its reader does not read here (ADR-0230): that its events
 * are put away; or that those older than a week are kept for administrators, or those older
 * than thirty days put away. Nothing where they read every one.
 */
export function SessionOlder(props: { readonly session: RestAgentSession }) {
  const words = useWords().agents.page.live;
  const { away, older } = props.session;
  if (away) {
    return <Callout tone="warning">{words.away}</Callout>;
  }
  return older === null ? null : <p className="sc-field-hint">{words.older[older.kept]}</p>;
}

/**
 * Above a session's events, what of the agent's work its record cannot hold (ADR-0391): that its
 * product tells no tool call at all, or tells them once a turn is over. Nothing of a session
 * whose record holds each call as it is made.
 */
export function SessionToolCalls(props: { readonly session: RestAgentSession }) {
  const words = useWords().agents.page.live.toolCalls;
  const { tools } = props.session.product;
  return tools === undefined ? null : <p className="sc-field-hint">{words[tools]}</p>;
}

export interface AgentSessionsMoreProps {
  /** Whether the account has sessions before those shown. */
  readonly more: boolean;
  /**
   * How many sessions the account has before those shown, as the console counts them
   * (ADR-0275): the way to them says it, and how many a press reads, `RECORD_PAGE_SIZE`; left
   * out, only that there are more.
   */
  readonly rest?: number | undefined;
  /** Whether the last read of the sessions before those shown failed: said under the way to read them, which stays. */
  readonly failed?: boolean | undefined;
  /** Reads the sessions before those shown. */
  readonly onMore: () => void;
}

/**
 * Under an agent account's sessions, the way to the ones before them. A read of them that
 * failed is said and takes the way away from nobody: a failure is not the account's first
 * session.
 */
export function AgentSessionsMore(props: AgentSessionsMoreProps) {
  const words = useWords().agents.page.sessions;
  const moreWords = useMoreWords();
  return (
    <>
      {props.more && (
        <Button variant="ghost" size="sm" onClick={props.onMore}>
          {moreWords(props.rest, RECORD_PAGE_SIZE)}
        </Button>
      )}
      {props.failed === true && (
        <p className="sc-field-hint" role="alert">
          {words.couldNotLoadMore}
        </p>
      )}
    </>
  );
}

/** What is said of a runner a login session keeps, by the service that keeps it: the pack's words for one it knows, and the name as it came for another. */
function keptWords(
  words: {
    readonly launchd: string;
    readonly "systemd-user": string;
    readonly "task-scheduler": string;
    readonly other: (by: string) => string;
  },
  by: string,
): string {
  return by === "launchd" || by === "systemd-user" || by === "task-scheduler"
    ? words[by]
    : words.other(by);
}

/** How many of the processes that last a page lists before it is asked for the rest. */
export const LASTING_SHOWN = 3;

/**
 * Whether a runner measured anything a page says (ADR-0293, ADR-0298): a figure of its OS
 * account's, or of its machine's where the reader is answered the machine. A look that found
 * nothing, a Windows runner's read by who is no administrator, is no section of a page.
 */
export function runnerMeasured(runner: RestAgentRunner | null): boolean {
  const load = runner?.load;
  if (load === undefined) {
    return false;
  }
  const { account, machine } = load;
  return (
    account.processes !== null ||
    account.memory !== null ||
    account.cpu !== null ||
    (account.lasting !== null && account.lasting.count > 0) ||
    (machine !== undefined &&
      (machine.cpu !== null || machine.memory !== null || machine.swap !== null))
  );
}

/** When a runner last measured its machine, as the head of what it measured says it. */
export function AgentMachineUseAt(props: { readonly runner: RestAgentRunner | null }) {
  const words = useWords().agents.page.settings.runner.use;
  const at = props.runner?.load?.at;
  if (at === undefined) {
    return null;
  }
  return (
    <span className="sc-fine">
      {words.measured.before}
      <Time iso={at} precision="clock" />
      {words.measured.after}
    </span>
  );
}

/** A share as the page writes it, in whole hundredths, with a word for one that would read as none. */
export const percentWords = (
  words: Messages["agents"]["page"]["settings"]["runner"]["use"],
  share: number,
) => (share > 0 && share < 0.005 ? words.belowOne : words.percent(Math.round(share * 100)));

/**
 * A machine as a whole, every account's work on it: its CPU over its memory, as meters against
 * what it has, then its swap and its load in a line; nothing where nothing of it was measured.
 */
export function MachineMeters(props: {
  readonly machine: NonNullable<NonNullable<RestAgentRunner["load"]>["machine"]>;
}) {
  const words = useWords().agents.page.settings.runner.use;
  const { cores, load, memory, swap } = props.machine;
  const { busy, used, held } = machineInUse(props.machine);
  const below = [
    ...(swap === null ? [] : [swap === 0 ? words.noSwap : words.swap(formatBytes(swap))]),
    ...(load === null ? [] : [words.loadOf(load)]),
  ];
  return (
    <>
      {(busy !== undefined || cores !== null) && (
        <Meter
          label={words.cpu}
          note={cores === null ? undefined : words.cores(cores)}
          share={busy}
          figure={busy === undefined ? undefined : percentWords(words, busy)}
          tone={machineUseTone(busy)}
        />
      )}
      {memory !== null && (
        <Meter
          label={words.memory}
          share={held}
          figure={
            used === undefined
              ? formatBytes(memory)
              : words.usedOf(formatBytes(used), formatBytes(memory))
          }
          tone={machineUseTone(held)}
        />
      )}
      {below.length > 0 && <p className="sc-fine">{below.join(" · ")}</p>}
    </>
  );
}

/**
 * What a runner last measured of its machine (ADR-0293, ADR-0298), in two parts told apart:
 * the machine as a whole, every account's work on it, where the reader is answered it, and
 * this account's share. Each says its CPU over its memory, as meters drawn against what the
 * machine has, so that the two are read against one another: what is in use, never what is
 * left. Where the machine is not answered, the account's figures stand without their bars. A
 * meter takes the warning tone from four fifths of what the machine has and the danger tone
 * from nine tenths (ADR-0301, `machineUseTone`), the machine's and the account's alike, so
 * that a machine near its end is seen before it is read. Under them, the account's processes
 * that have run for more than a day outside its session, as a table, the largest first: a
 * few, and the rest the runner named at a press. A figure the runner's system gives none of
 * is left out, and a part with nothing to say with it.
 */
export function AgentMachineUse(props: { readonly runner: RestAgentRunner | null }) {
  const words = useWords().agents.page.settings.runner.use;
  const [all, setAll] = useState(false);
  const { runner } = props;
  const load = runner?.load;
  if (load === undefined || !runnerMeasured(runner)) {
    return null;
  }
  const { account, machine } = load;
  const cores = machine?.cores ?? null;
  const memory = machine?.memory ?? null;
  const whole = machine !== undefined && machineMeasured(machine);
  // A count of work is hundredths of one core: against as many hundreds as the machine has cores.
  const own = partOf(account.cpu, cores === null ? null : cores * 100);
  const held = partOf(account.memory, memory);
  const lasting = account.lasting !== null && account.lasting.count > 0 ? account.lasting : null;
  const shown = lasting === null ? [] : all ? lasting.named : lasting.named.slice(0, LASTING_SHOWN);
  const user = runner?.machine?.user;
  return (
    <div className="sc-agent-use">
      <div className="sc-agent-use-parts">
        {whole && (
          <section className="sc-agent-use-part" aria-label={words.machine}>
            <h3 className="sc-subtitle">{words.machine}</h3>
            <MachineMeters machine={machine} />
          </section>
        )}
        {(account.cpu !== null || account.memory !== null || account.processes !== null) && (
          <section
            className="sc-agent-use-part"
            aria-label={user === undefined ? words.account : words.accountOf(user)}
          >
            <h3 className="sc-subtitle">
              {user === undefined ? words.account : words.accountOf(user)}
            </h3>
            {account.cpu !== null && (
              <Meter
                label={words.cpu}
                note={own === undefined ? undefined : words.coresUsed(coresWords(account.cpu))}
                share={own}
                figure={
                  own === undefined
                    ? words.coresUsed(coresWords(account.cpu))
                    : percentWords(words, own)
                }
                tone={machineUseTone(own)}
              />
            )}
            {account.memory !== null && (
              <Meter
                label={words.memory}
                share={held}
                figure={
                  held === undefined || memory === null
                    ? formatBytes(account.memory)
                    : words.usedOf(formatBytes(account.memory), formatBytes(memory))
                }
                tone={machineUseTone(held)}
              />
            )}
            {account.processes !== null && (
              <p className="sc-fine">{words.processes(account.processes)}</p>
            )}
          </section>
        )}
      </div>
      {lasting !== null && (
        <section className="sc-agent-use-lasting" aria-label={words.lasting}>
          <h3 className="sc-subtitle sc-agent-use-lasting-head">
            {words.lasting}
            <Badge tone="warning">
              {words.lastingOf(lasting.count, formatBytes(lasting.memory))}
            </Badge>
          </h3>
          {shown.length > 0 && (
            <FigureTable
              caption={words.lastingCaption}
              columns={[words.program, words.held, words.ran]}
              rows={shown.map((one, at) => ({
                // Two processes of one program are two rows: told apart by their place.
                id: `${at} ${one.name}`,
                label: one.name,
                values: [formatBytes(one.memory), words.days(one.days)],
              }))}
            />
          )}
          {!all && lasting.named.length > shown.length && (
            <ShowMore
              rest={lasting.named.length - shown.length}
              pageSize={lasting.named.length - shown.length}
              onMore={() => setAll(true)}
            />
          )}
          {(all || lasting.named.length <= LASTING_SHOWN) &&
            lasting.count > lasting.named.length && (
              <p className="sc-fine-faint">{words.unnamed(lasting.count - lasting.named.length)}</p>
            )}
        </section>
      )}
    </div>
  );
}

/**
 * The jobs a runner runs by itself, as it last said (ADR-0295), a row each: its name with how
 * its last run ended and how often it runs; its command, the runner's own line, shown as text
 * to be read; and under it when it last ran, with what exit code where it failed, since when
 * what it wakes its agent for holds, how many runs were skipped, and what it wakes for. A word
 * of a newer runner is shown as it came. Nothing where the runner says no job.
 */
export function AgentJobList(props: { readonly runner: RestAgentRunner | null }) {
  const words = useWords().agents.page.settings.runner;
  const jobs = props.runner?.jobs ?? [];
  if (jobs.length === 0) {
    return null;
  }
  // What is said of a job's runs, on one line that wraps as text does: a dot between two.
  const saidOf = (job: (typeof jobs)[number]): ReactNode[] => {
    const said: ReactNode[] = [];
    const say = (key: string, what: ReactNode): void => {
      if (said.length > 0) {
        said.push(" · ");
      }
      said.push(<span key={key}>{what}</span>);
    };
    if (job.ranAt !== null) {
      say(
        "ran",
        <>
          {words.jobRan.before}
          <Time iso={job.ranAt} precision="clock" />
          {words.jobRan.after}
        </>,
      );
    }
    if (job.ended === "failed" && typeof job.code === "number") {
      say("code", words.jobCode(job.code));
    }
    if (job.since !== null) {
      say(
        "since",
        <>
          {words.jobSince.before}
          <Time iso={job.since} precision="clock" />
          {words.jobSince.after}
        </>,
      );
    }
    if (job.skipped > 0) {
      say("skipped", words.jobSkipped(job.skipped));
    }
    say("wakes", wordOf(words.jobWakes, job.wake));
    return said;
  };
  return (
    <ul className="sc-agent-jobs sc-divided" aria-label={words.jobsTitle}>
      {jobs.map((job) => (
        <li key={job.name} className="sc-agent-job">
          <div className="sc-agent-job-head">
            <span className="sc-name">{job.name}</span>
            <Badge
              tone={
                job.ended === null
                  ? "neutral"
                  : job.ended === "ok"
                    ? job.since === null
                      ? "success"
                      : "warning"
                    : "danger"
              }
            >
              {job.ended === null ? words.jobNotRun : wordOf(words.jobEnds, job.ended)}
            </Badge>
            <span className="sc-fine sc-agent-job-every">{words.jobEvery(job.every)}</span>
          </div>
          <pre className="sc-code">{job.command}</pre>
          <p className="sc-fine">{saidOf(job)}</p>
        </li>
      ))}
    </ul>
  );
}

/**
 * What an agent's runner last said of itself: where it runs and as whom, what keeps it where a
 * login does, with what it runs, where its record stands, and how its wake sources stand. What
 * it measured of its machine and the jobs it runs are parts of their own (`AgentMachineUse`,
 * `AgentJobList`).
 */
export function AgentRunnerFacts(props: { readonly runner: RestAgentRunner | null }) {
  const words = useWords().agents.page.settings.runner;
  const { runner } = props;
  if (runner === null || (runner.machine === null && runner.product === null)) {
    return <p className="sc-field-hint">{words.none}</p>;
  }
  // Why a source does not listen: in the reader's language where the reason has a name the pack
  // has words for, and in the source's own words otherwise.
  const whyOf = (source: NonNullable<RestAgentRunner["sources"]>[number]): string | undefined => {
    if (source.reason === undefined || !Object.hasOwn(words.sourceReasons, source.reason)) {
      return source.why;
    }
    const why = wordOf(words.sourceReasons, source.reason);
    // Of the other consoles the source's own line says which.
    return source.reason === "signed_out" && source.why !== undefined
      ? `${why}: ${source.why}`
      : why;
  };
  const facts: [string, ReactNode][] = [
    ...(runner.machine === null
      ? []
      : runner.machine.os === HOSTED_MACHINE.os
        ? ([[words.machine, words.atConsole]] as [string, ReactNode][])
        : ([
            [words.machine, `${runner.machine.name} · ${machineSystem(runner.machine.os)}`],
            [words.user, runner.machine.user],
          ] as [string, ReactNode][])),
    // What keeps it, said only where a login session of its OS account does (ADR-0292): what a
    // logout would end, with what has it outlive one.
    ...(runner.kept?.login === true && runner.kept.by !== null
      ? ([[words.kept, keptWords(words.keptInLogin, runner.kept.by)]] as [string, ReactNode][])
      : []),
    ...(runner.runner === null ? [] : ([[words.version, runner.runner]] as [string, ReactNode][])),
    ...(runner.product === null
      ? []
      : ([
          [
            words.product,
            <span key="product" className="sc-agent-product">
              {runner.product.name}
              {runner.product.version !== null && ` ${runner.product.version}`}
            </span>,
          ],
        ] as [string, ReactNode][])),
    [words.signals, words.delivered(runner.delivered, runner.latest)],
    // The wake sources its runner keeps beside the console's own, as it last said (ADR-0144):
    // each by its module's name, with how it stands and why where it does not listen.
    ...(runner.sources === undefined || runner.sources.length === 0
      ? []
      : ([
          [
            words.sources,
            // A line for each: what is said of one is not read as the next one's.
            <div key="sources">
              {runner.sources.map((source) => (
                <div key={source.name}>
                  <span className="sc-agent-product">
                    {wordOf(words.sourceNames, source.name)}
                    <Badge
                      tone={
                        source.state === "connected"
                          ? "success"
                          : source.state === "failing"
                            ? "danger"
                            : "warning"
                      }
                    >
                      {wordOf(words.sourceStates, source.state)}
                    </Badge>
                    {whyOf(source) !== undefined && (
                      <span className="sc-muted">{whyOf(source)}</span>
                    )}
                  </span>
                  {source.outside !== undefined && outsideSaid(source.outside) && (
                    <div className="sc-small sc-muted">
                      {outsideLine(words.outside, source.outside)}
                      {" · "}
                      <Time iso={source.outside.day} precision="day" />
                    </div>
                  )}
                </div>
              ))}
            </div>,
          ],
        ] as [string, ReactNode][])),
  ];
  return (
    <dl className="sc-person-facts sc-agent-runner-facts">
      {facts.map(([name, value]) => (
        <div key={name} className="sc-person-fact">
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export interface AgentElsewhereListProps {
  readonly accounts: Readonly<Record<string, string>> | undefined;
  readonly busy?: boolean | undefined;
  /**
   * Records what the account is called at a service, as `console agent <handle> --account
   * <service>=<name>` does: a second at the same service takes the first one's place. Where it
   * answers whether the console took it, itself or as a promise, `false` or a failure keeps what
   * was typed in the fields, to be sent again, and they are emptied only once it was taken;
   * where it answers nothing, they are emptied as it is sent. Left out, the list is read and
   * takes none.
   */
  readonly onRecord?: ((service: string, name: string) => unknown) | undefined;
  /** Takes the account at a service off the list. Left out, nothing is taken off. */
  readonly onRemove?: ((service: string) => void) | undefined;
}

/**
 * The accounts an agent account holds elsewhere (ADR-0089): what it is called at each service,
 * as it or a supervisor recorded them, and no secret. What to close when the account is taken
 * out. Where the page gives the ways, a supervisor records one here and takes one off, through
 * the route the command uses (ADR-0184).
 */
export function AgentElsewhereList(props: AgentElsewhereListProps) {
  const words = useWords().agents.page.settings.elsewhere;
  const held = Object.entries(props.accounts ?? {});
  const [service, setService] = useState("");
  const [name, setName] = useState("");
  const busy = props.busy === true;
  const { onRecord, onRemove } = props;
  const problem = useId();
  // Held to what the console takes of one, by the schema its route reads the change with.
  const takes = (at: string, called: string) =>
    restAgentPatchSchema.safeParse({ accounts: { [at.trim()]: called } }).success;
  const ready = takes(service, name.trim());
  const wrong = service.trim() !== "" && !takes(service, "mira");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (onRecord === undefined || busy || !ready) {
      return;
    }
    const sent = { service: service.trim(), name: name.trim() };
    const answer = onRecord(sent.service, sent.name);
    // What was typed stays until the console took it, as what is told does: a refusal, one
    // account too many say, leaves it in the fields with what went wrong said by the page.
    void takenBy(answer).then((taken) => {
      setService((current) => afterRecorded(current, sent.service, taken));
      setName((current) => afterRecorded(current, sent.name, taken));
    });
  };
  return (
    <div>
      {held.length === 0 ? (
        <p className="sc-field-hint">{words.empty}</p>
      ) : (
        <dl className="sc-person-facts sc-agent-runner-facts" aria-label={words.title}>
          {held.map(([at, called]) => (
            <div key={at} className="sc-person-fact">
              <dt>{at}</dt>
              {onRemove === undefined ? (
                <dd>{called}</dd>
              ) : (
                <dd>
                  <span className="sc-agent-elsewhere-name">{called}</span>
                  <Button variant="ghost" size="sm" disabled={busy} onClick={() => onRemove(at)}>
                    {words.remove}
                  </Button>
                </dd>
              )}
            </div>
          ))}
        </dl>
      )}
      {onRecord !== undefined && (
        <form className="sc-agent-elsewhere-form" aria-label={words.addAria} onSubmit={submit}>
          <input
            className="sc-input"
            aria-label={words.service}
            placeholder={words.service}
            value={service}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={wrong}
            aria-describedby={wrong ? problem : undefined}
            onChange={(event) => setService(event.target.value.toLowerCase())}
          />
          <input
            className="sc-input"
            aria-label={words.name}
            placeholder={words.name}
            value={name}
            maxLength={MAX_ELSEWHERE_NAME_LENGTH}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => setName(event.target.value)}
          />
          <Button type="submit" disabled={busy || !ready}>
            {words.add}
          </Button>
          {wrong && (
            <span id={problem} className="sc-form-error" role="alert">
              {words.serviceProblem}
            </span>
          )}
        </form>
      )}
      <p className="sc-field-hint">{words.intro}</p>
    </div>
  );
}

type RunnerOutside = NonNullable<NonNullable<RestAgentRunner["sources"]>[number]["outside"]>;

/** Whether a day's counts of a source say anything: a source nobody outside wrote at has no line. */
const outsideSaid = (outside: RunnerOutside): boolean =>
  outside.messages > 0 || outside.left > 0 || outside.waiting > 0;

/**
 * What people outside the console wrote to the account at a source in a day (ADR-0354), in a
 * line: how many messages in how many wakes, then how many it left by its own word, how many
 * wait to be handed over and who wrote most, each only where there is one. Counts, and the ids
 * a messenger gives, which the runner sent and are shown as words.
 */
function outsideLine(
  words: {
    readonly counts: (messages: number, wakes: number) => string;
    readonly left: (count: number) => string;
    readonly waiting: (count: number) => string;
    readonly most: (writers: string) => string;
  },
  outside: RunnerOutside,
): string {
  return [
    words.counts(outside.messages, outside.wakes),
    ...(outside.left > 0 ? [words.left(outside.left)] : []),
    ...(outside.waiting > 0 ? [words.waiting(outside.waiting)] : []),
    ...(outside.most.length > 0
      ? [words.most(outside.most.map((one) => `${one.writer} (${one.messages})`).join(", "))]
      : []),
  ].join(" · ");
}

type WriterWord = NonNullable<RestListens["writers"]>[number];

export interface AgentListenListProps {
  /** Where the account listens, as the console answered; left out until it did. */
  readonly listens: readonly RestListen[] | undefined;
  /** How it takes whom at a messenger by its own word (ADR-0355); none from a console of before. */
  readonly writers?: readonly WriterWord[] | undefined;
  /** Whether the read failed: said in the list's place, apart from an account that listens nowhere. */
  readonly failed?: boolean | undefined;
  /** The services of the workspace, by which a place at one of its messengers is opened there. */
  readonly services?: RestWorkspaceServices | undefined;
}

/** One half of where an account listens, under its name with how many it is: a few rows, and the rest a press at a time. */
function ListenGroup(props: {
  readonly title: string;
  readonly listens: readonly RestListen[];
  readonly services: RestWorkspaceServices | undefined;
}) {
  const words = useWords().agents.page.settings.listens;
  const { shown, rest, more } = usePaged(props.listens, SHORT_PAGE_SIZE);
  if (props.listens.length === 0) {
    return null;
  }
  return (
    <section className="sc-agent-listen-group" aria-label={props.title}>
      <h3 className="sc-subtitle">
        {props.title} <span className="sc-column-count">{props.listens.length}</span>
      </h3>
      <ul className="sc-divided sc-agent-secret-list">
        {shown.map((listen) => {
          const name = `${listen.source}:${listen.place}`;
          const href = placeHrefOf(props.services, listen);
          return (
            <li key={name} className="sc-small sc-agent-secret">
              <code className="sc-agent-listen-place">
                {href === undefined ? (
                  name
                ) : (
                  <a href={href} target="_blank" rel="noopener noreferrer">
                    {name}
                  </a>
                )}
              </code>
              <span className="sc-muted">
                {words.places[listenPlaceOf(listen)]}
                {" · "}
                <Time iso={listen.at} precision="day" />
              </span>
            </li>
          );
        })}
      </ul>
      <ShowMore rest={rest} pageSize={SHORT_PAGE_SIZE} onMore={more} />
    </section>
  );
}

/** Whom the account takes another way than it would by itself (ADR-0355): a row a writer, by the account a messenger gives them, with how and the day it said so. */
function WriterGroup(props: { readonly writers: readonly WriterWord[] }) {
  const words = useWords().agents.page.settings.listens;
  const { shown, rest, more } = usePaged(props.writers, SHORT_PAGE_SIZE);
  if (props.writers.length === 0) {
    return null;
  }
  return (
    <section className="sc-agent-listen-group" aria-label={words.writers}>
      <h3 className="sc-subtitle">
        {words.writers} <span className="sc-column-count">{props.writers.length}</span>
      </h3>
      <ul className="sc-divided sc-agent-secret-list">
        {shown.map((one) => {
          const name = `${one.source}:${one.writer}`;
          return (
            <li key={name} className="sc-small sc-agent-secret">
              {/* Of whoever the console can say nothing of there, the messenger is named and nobody. */}
              <code className="sc-agent-listen-place">
                {one.writer === UNKNOWN_WRITERS ? one.source : name}
              </code>
              <span className="sc-muted">
                {one.writer === UNKNOWN_WRITERS && `${words.unknown} · `}
                {/* A way a newer console keeps is shown as it came. */}
                {wordOf(words.hows, one.how)}
                {" · "}
                <Time iso={one.at} precision="day" />
              </span>
            </li>
          );
        })}
      </ul>
      <ShowMore rest={rest} pageSize={SHORT_PAGE_SIZE} onMore={more} />
    </section>
  );
}

/**
 * What an agent account said of where it listens at a messenger (ADR-0190, ADR-0216,
 * ADR-0323), to be read (ADR-0209): what it follows, then what it left out of what is gathered
 * for it or let go of, a row each as the account's command names one, with whether it is a
 * conversation or a thread and the day it was said, in the order `listensInOrder` says. A place
 * at a messenger the workspace names is opened there from its row, since an id says nothing to
 * a person. Nothing here changes it, and the page names no command: what a page says is what is
 * needed, never who does it (ADR-0184). A place is a name the account sent, shown as words.
 * Under them, whom it takes another way than it would by itself (ADR-0355), read the same.
 */
export function AgentListenList(props: AgentListenListProps) {
  const words = useWords().agents.page.settings.listens;
  const { listens } = props;
  const writers = props.writers ?? [];
  const order = useMemo(() => listensInOrder(listens ?? []), [listens]);
  return (
    <div>
      {listens === undefined ? (
        props.failed === true ? (
          <p className="sc-field-hint" role="alert">
            {words.couldNotLoad}
          </p>
        ) : (
          <Spinner label={words.loading} />
        )
      ) : listens.length === 0 && writers.length === 0 ? (
        <p className="sc-field-hint">{words.empty}</p>
      ) : (
        <div className="sc-agent-listens">
          <ListenGroup title={words.followed} listens={order.followed} services={props.services} />
          <ListenGroup title={words.left} listens={order.left} services={props.services} />
          <WriterGroup writers={writers} />
        </div>
      )}
      <p className="sc-field-hint">{words.intro}</p>
    </div>
  );
}

export interface AgentSecretOfferListProps {
  readonly offers: readonly RestAgentSecretOffer[];
}

/** What a secret offered to an account stands as, in the tone a badge says it in. */
const OFFER_TONES = {
  waiting: "accent",
  taken: "success",
  left: "neutral",
  lapsed: "neutral",
} as const;

/**
 * The secrets offered to an agent account (ADR-0169), a row each: the name proposed, who offers
 * it and when, and how the offer stands. Never a value.
 */
export function AgentSecretOfferList(props: AgentSecretOfferListProps) {
  const words = useWords().agents.page.offers;
  const removed = useWords().people.removed;
  return (
    <ul className="sc-divided sc-agent-secret-list" aria-label={words.title}>
      {props.offers.map((offer) => (
        <li key={offer.id} className="sc-small sc-agent-secret">
          <code>{offer.name}</code>
          <span className="sc-muted">
            {offer.by === null ? words.someone : shownName(offer.by, removed)}
            {" · "}
            <Time iso={offer.at} precision="day" />
            {offer.takenAs !== null && offer.takenAs !== offer.name && (
              <>
                {" · "}
                {words.takenAs(offer.takenAs)}
              </>
            )}
          </span>
          <Badge tone={OFFER_TONES[offer.state]} kind="state">
            {words.state[offer.state]}
          </Badge>
        </li>
      ))}
    </ul>
  );
}

/** A file chosen as a secret's value: what it is called and how large it is, to show, and its text, to send. */
interface ChosenSecret {
  readonly name: string;
  readonly bytes: number;
  readonly value: string;
}

/** Why a file a person chose stands for no value: what the file is, or that it could not be read here. */
type SecretFileProblem = SecretFileRefusal | "unread";

/**
 * The value of a secret on a form of the page (ADR-0184): typed unseen, or the text of a file
 * the person chose, a `.env` of several lines among them, as the command takes one with
 * `--file`. The file is read here, as bytes, and what it comes to is held until the form is sent
 * or the file taken out; one that is no value, too large, no text or empty, is refused with why
 * and nothing of it is kept. What was typed and what a file holds are never both the value.
 */
function useSecretValue() {
  const [typed, setTyped] = useState("");
  const [chosen, setChosen] = useState<ChosenSecret>();
  const [problem, setProblem] = useState<SecretFileProblem>();
  /** The file asked for last: one chosen after another is the one that stands, whichever is read first. */
  const asked = useRef(0);
  const refuse = (why: SecretFileProblem) => {
    setChosen(undefined);
    setProblem(why);
  };
  const choose = (file: File | undefined) => {
    if (file === undefined) {
      return;
    }
    asked.current += 1;
    const mine = asked.current;
    setProblem(undefined);
    // A file past what a value may ever be is refused by its size, unread.
    if (file.size > MAX_SECRET_FILE_BYTES) {
      refuse("too_large");
      return;
    }
    if (typeof FileReader === "undefined") {
      refuse("unread");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (mine !== asked.current) {
        return;
      }
      const read = reader.result;
      if (!(read instanceof ArrayBuffer)) {
        refuse("unread");
        return;
      }
      const found = secretOfFile(new Uint8Array(read));
      if ("refused" in found) {
        refuse(found.refused);
        return;
      }
      setTyped("");
      setChosen({ name: file.name, bytes: file.size, value: found.value });
    };
    reader.onerror = () => {
      if (mine === asked.current) {
        refuse("unread");
      }
    };
    reader.readAsArrayBuffer(file);
  };
  return {
    /** The value as it would be sent: the file's text where one is chosen, else what was typed. */
    value: chosen?.value ?? typed,
    typed,
    chosen,
    problem,
    type: (value: string) => {
      setTyped(value);
      setProblem(undefined);
    },
    choose,
    /** Takes the file out, or empties the form once it was sent. */
    clear: () => {
      asked.current += 1;
      setTyped("");
      setChosen(undefined);
      setProblem(undefined);
    },
  };
}

export interface SecretValueInputProps {
  /** What the field is called, for whoever does not see it. */
  readonly label: string;
  readonly placeholder?: string | undefined;
  /** What was typed, shown as dots. */
  readonly typed: string;
  /** The file chosen in the place of what is typed: its name and how large it is, and never its text. */
  readonly chosen: { readonly name: string; readonly bytes: number } | undefined;
  readonly disabled?: boolean | undefined;
  readonly onType: (value: string) => void;
  /** Takes the chosen file out, and the field is typed into again. */
  readonly onClear: () => void;
}

/**
 * Where a secret's value stands on a form: a field typed unseen, or, once a file was chosen,
 * the file by its name with the way to take it out. A file's name is text a person brought, and
 * is drawn as text.
 */
export function SecretValueInput(props: SecretValueInputProps) {
  const words = useWords().agents.page.secretFile;
  const { chosen } = props;
  if (chosen === undefined) {
    return (
      <input
        className="sc-input"
        type="password"
        aria-label={props.label}
        placeholder={props.placeholder}
        value={props.typed}
        autoComplete="new-password"
        disabled={props.disabled}
        onChange={(event) => props.onType(event.target.value)}
      />
    );
  }
  return (
    <ul className="sc-chosen-files" aria-label={props.label}>
      <li className="sc-chosen-file sc-agent-secret-file">
        <span className="sc-agent-secret-file-name">{chosen.name}</span>{" "}
        <span className="sc-muted">{formatBytes(chosen.bytes)}</span>{" "}
        <Button
          variant="ghost"
          size="sm"
          aria-label={words.remove(chosen.name)}
          disabled={props.disabled}
          onClick={props.onClear}
        >
          ×
        </Button>
      </li>
    </ul>
  );
}

export interface SecretValueMoreProps {
  readonly disabled?: boolean | undefined;
  /** Called with the file a person chose as the value. */
  readonly onChoose: (file: File | undefined) => void;
  /**
   * The day the value ends on: `null` where it ends on none, which is how a form begins; else
   * what the date field gives, empty until a day is entered.
   */
  readonly expiresOn: string | null;
  readonly onExpiresOn: (day: string | null) => void;
}

/**
 * Under a secret's fields, what the command says with flags (ADR-0184): the way to choose a
 * file as the value (`--file`), and the day the value ends on (`--expires`), which a token made
 * for a time has and most secrets have not. So that it ends on no day is what stands chosen, in
 * words, and the day's field is there only once a person says the value has one: an empty date
 * field said nothing of what leaving it empty means. The day is the value's own, never an
 * offer's, which waits its days whatever is said here.
 */
export function SecretValueMore(props: SecretValueMoreProps) {
  const words = useWords().agents.page.secretFile;
  const dated = props.expiresOn !== null;
  return (
    <div className="sc-agent-secret-more">
      <label className="sc-button sc-button-ghost sc-button-sm sc-file-choice">
        {words.choose}
        <input
          className="sc-file-input"
          type="file"
          disabled={props.disabled}
          onChange={(event) => {
            props.onChoose(event.target.files?.[0]);
            // The box is emptied, so that a file taken out can be chosen again.
            event.target.value = "";
          }}
        />
      </label>
      <label className="sc-field sc-field-inline">
        <span className="sc-field-label">{words.ends}</span>
        <select
          className="sc-input"
          value={dated ? "day" : "none"}
          disabled={props.disabled}
          onChange={(event) => props.onExpiresOn(event.target.value === "day" ? "" : null)}
        >
          <option value="none">{words.endsNever}</option>
          <option value="day">{words.endsOnDay}</option>
        </select>
      </label>
      {dated && (
        <label className="sc-field sc-field-inline">
          <span className="sc-field-label">{words.expiresOn}</span>
          <input
            className="sc-input"
            type="date"
            // A day was asked for: the form is not sent without one, or the value would be kept
            // as one that never ends.
            required
            value={props.expiresOn ?? ""}
            disabled={props.disabled}
            onChange={(event) => props.onExpiresOn(event.target.value)}
          />
        </label>
      )}
    </div>
  );
}

/** Why a chosen file stands for no value, as a line under the form. Nothing of the file but that. */
export function SecretFileProblemLine(props: { readonly problem: SecretFileProblem | undefined }) {
  const words = useWords().agents.page.secretFile;
  if (props.problem === undefined) {
    return null;
  }
  return (
    <p className="sc-form-error" role="alert">
      {props.problem === "too_large"
        ? words.tooLarge(formatBytes(MAX_AGENT_SECRET_BYTES))
        : props.problem === "not_text"
          ? words.notText
          : props.problem === "empty"
            ? words.empty
            : words.unread}
    </p>
  );
}

/** The name of a secret as it is typed, `git.` on the way to `git.token` no mistake yet: what the field holds, and what it is given. */
function useSecretName() {
  const [name, setName] = useState("");
  const [typing, setTyping] = useState(false);
  return {
    name,
    setName,
    wrong: wrongSoFar(name.trim(), isSecretName, typing),
    field: {
      className: "sc-input",
      value: name,
      maxLength: MAX_AGENT_SECRET_NAME_LENGTH,
      autoComplete: "off",
      spellCheck: false,
      onChange: (event: ChangeEvent<HTMLInputElement>) => setName(event.target.value.toLowerCase()),
      onFocus: () => setTyping(true),
      onBlur: () => setTyping(false),
    },
  };
}

export interface AgentSecretOfferFormProps {
  /** What the account is called, for the line that says what becomes of an offer. */
  readonly account: string;
  readonly busy?: boolean | undefined;
  /**
   * Offers a secret: the account takes it or leaves it, and nobody reads the value back. Where
   * it answers whether the console took the offer, itself or as a promise, `false` or a failure
   * keeps what was typed in the form, the value among it, to be sent again, and the form is
   * emptied only once it was taken; where it answers nothing, it is emptied as it is sent.
   */
  readonly onOffer: (offer: {
    readonly name: string;
    readonly value: string;
    readonly note: string | undefined;
    /** The day the value ends on, where one was said. */
    readonly expiresOn: string | undefined;
  }) => unknown;
}

/**
 * The way a member offers an agent account a secret (ADR-0169): its name, its value, typed
 * unseen or the text of a file chosen here (ADR-0184), the day it ends on where it has one, and
 * what it is for.
 */
export function AgentSecretOfferForm(props: AgentSecretOfferFormProps) {
  const page = useWords().agents.page;
  const words = page.offers;
  const { name, setName, wrong, field: named } = useSecretName();
  const secret = useSecretValue();
  const [expiresOn, setExpiresOn] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const busy = props.busy === true;
  const ready = isSecretName(name.trim()) && secret.value.length > 0;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!ready || busy) {
      return;
    }
    const sent = { name: name.trim(), note: note.trim() };
    const answer = props.onOffer({
      name: sent.name,
      value: secret.value,
      note: sent.note.length === 0 ? undefined : sent.note,
      expiresOn: expiresOn === null || expiresOn === "" ? undefined : expiresOn,
    });
    // What was typed stays until the console took it, as an account held elsewhere does: a
    // refusal leaves the form as it was, the value among it, which nobody types twice gladly,
    // with what went wrong said by the page.
    void takenBy(answer).then((taken) => {
      setName((current) => afterRecorded(current, sent.name, taken));
      setNote((current) => afterRecorded(current, sent.note, taken));
      if (taken) {
        secret.clear();
        setExpiresOn(null);
      }
    });
  };
  // A field is its label's while it is typed into; a chosen file has a button of its own, which
  // a label would press.
  const ValueField = secret.chosen === undefined ? "label" : "div";
  return (
    <form className="sc-form" aria-label={words.offerAria} onSubmit={submit}>
      <div className="sc-field-row">
        <Field label={words.name} problem={wrong ? page.secretNameProblem : undefined}>
          {(field) => <input {...named} {...field} placeholder={words.namePlaceholder} />}
        </Field>
        <ValueField className="sc-field">
          <span className="sc-field-label">{words.value}</span>
          <SecretValueInput
            label={words.value}
            typed={secret.typed}
            chosen={secret.chosen}
            disabled={busy}
            onType={secret.type}
            onClear={secret.clear}
          />
        </ValueField>
      </div>
      <SecretValueMore
        disabled={busy}
        onChoose={secret.choose}
        expiresOn={expiresOn}
        onExpiresOn={setExpiresOn}
      />
      <SecretFileProblemLine problem={secret.problem} />
      <label className="sc-field">
        <span className="sc-field-label">{words.note}</span>
        <input
          className="sc-input"
          value={note}
          maxLength={MAX_SECRET_OFFER_NOTE_LENGTH}
          autoComplete="off"
          onChange={(event) => setNote(event.target.value)}
        />
      </label>
      <p className="sc-field-hint">{words.intro(props.account, SECRET_OFFER_DAYS)}</p>
      <div className="sc-form-actions">
        <Button type="submit" variant="primary" disabled={busy || !ready}>
          {words.offer}
        </Button>
      </div>
    </form>
  );
}

export interface AgentSecretListProps {
  readonly secrets: readonly RestAgentSecret[];
  readonly busy?: boolean | undefined;
  /**
   * Seeds a secret, write-only: only the account reads the value back. With the day the value
   * ends on, where one was said. Where it answers whether the console took it, itself or as a
   * promise, `false` or a failure keeps the name and the value in the fields, to be sent again,
   * and they are emptied only once it was taken; where it answers nothing, as it is sent.
   */
  readonly onSeed: (name: string, value: string, expiresOn?: string) => unknown;
  readonly onRemove: (name: string) => void;
}

/**
 * The names of an agent account's secrets, and the way a supervisor seeds one or removes one:
 * the value typed unseen, or the text of a file chosen here, as the command takes one with
 * `--file` (ADR-0184). Never a value.
 */
export function AgentSecretList(props: AgentSecretListProps) {
  const { agents, common } = useWords();
  const page = agents.page;
  const words = page.settings.secrets;
  const { name, setName, wrong, field: named } = useSecretName();
  const problem = useId();
  const secret = useSecretValue();
  const [expiresOn, setExpiresOn] = useState<string | null>(null);
  const busy = props.busy === true;
  const ready = isSecretName(name.trim()) && secret.value.length > 0;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!ready || busy) {
      return;
    }
    const sent = name.trim();
    const answer =
      expiresOn === null || expiresOn === ""
        ? props.onSeed(sent, secret.value)
        : props.onSeed(sent, secret.value, expiresOn);
    // What was typed stays until the console took it: a refusal leaves the name and the value
    // in the fields, with what went wrong said by the page.
    void takenBy(answer).then((taken) => {
      setName((current) => afterRecorded(current, sent, taken));
      if (taken) {
        secret.clear();
        setExpiresOn(null);
      }
    });
  };
  return (
    <div>
      {props.secrets.length === 0 ? (
        <p className="sc-field-hint">{words.empty}</p>
      ) : (
        <ul className="sc-divided sc-agent-secret-list" aria-label={words.title}>
          {props.secrets.map((secret) => (
            <li key={secret.name} className="sc-small sc-agent-secret">
              <code>{secret.name}</code>
              <span className="sc-muted">
                <Time iso={secret.setAt} precision="day" />
                {secret.seeded && ` · ${words.seeded}`}
                {secret.expiresOn !== null && ` · ${words.expires(secret.expiresOn)}`}
              </span>
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => {
                  if (window.confirm(common.removeSecretAsk(secret.name))) {
                    props.onRemove(secret.name);
                  }
                }}
              >
                {words.remove}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form className="sc-agent-secret-form" aria-label={words.seedAria} onSubmit={submit}>
        <div className="sc-field">
          <input
            {...named}
            aria-label={words.name}
            placeholder={words.namePlaceholder}
            aria-invalid={wrong}
            aria-describedby={wrong ? problem : undefined}
          />
          {wrong && (
            <span id={problem} className="sc-form-error" role="alert">
              {page.secretNameProblem}
            </span>
          )}
        </div>
        <SecretValueInput
          label={words.value}
          placeholder={words.value}
          typed={secret.typed}
          chosen={secret.chosen}
          disabled={busy}
          onType={secret.type}
          onClear={secret.clear}
        />
        <Button type="submit" disabled={busy || !ready}>
          {words.seed}
        </Button>
        <SecretValueMore
          disabled={busy}
          onChoose={secret.choose}
          expiresOn={expiresOn}
          onExpiresOn={setExpiresOn}
        />
      </form>
      <SecretFileProblemLine problem={secret.problem} />
      <p className="sc-field-hint">{words.intro}</p>
    </div>
  );
}

/**
 * How what a link asks to be approved stands against what the console keeps (ADR-0331): to be
 * approved; approved already; or not to be, the account keeping no such secret, or one that
 * belongs to another host.
 */
export function approvalStanding(
  asked: SecretApprovalAsked,
  secrets: readonly RestAgentSecret[],
  approvals: readonly RestAgentSecretApproval[],
): "asked" | "already" | "missing" | "elsewhere" {
  const secret = secrets.find((one) => one.name === asked.name);
  if (secret === undefined) {
    return "missing";
  }
  if (secret.host !== null && secret.host !== asked.host) {
    return "elsewhere";
  }
  return approvals.some(
    (one) => one.name === asked.name && one.host === asked.host && one.within === asked.within,
  )
    ? "already"
    : "asked";
}

export interface AgentApprovalProps {
  /** The agent, as people call it. */
  readonly account: string;
  /** What the link asks, or `unread` for one whose values are none. */
  readonly asked: SecretApprovalAsked | "unread";
  readonly secrets: readonly RestAgentSecret[];
  readonly approvals: readonly RestAgentSecretApproval[];
  /** Whether it was approved here just now, which is said in words of its own. */
  readonly justNow?: boolean | undefined;
  readonly busy?: boolean | undefined;
  readonly onApprove: () => void;
}

/** What a link asks of a supervisor on the page: its name, its question where it has one, and what stands under it. */
export const AskedPanel = (props: {
  readonly label: string;
  readonly title?: string | undefined;
  readonly children: ReactNode;
}) => (
  <section className="sc-panel sc-agent-approval" aria-label={props.label}>
    <h2 className="sc-section-title">{props.title ?? props.label}</h2>
    {props.children}
  </section>
);

/**
 * What the link of an agent account asks its supervisor (ADR-0331): to let its browser type a
 * secret into a sign-in that a page of another address shows. The two addresses stand here
 * whole, as the browser spells them, since telling them from a look-alike is what the person
 * is asked for; and nothing else of the link does. The console keeps no request, so the page
 * asks and says of nobody that they want it: anybody writes such a link. What cannot be approved has no button.
 */
export function AgentApproval(props: AgentApprovalProps) {
  const words = useWords().agents.page.settings.approvals;
  const { account, asked } = props;
  const standing =
    asked === "unread" ? asked : approvalStanding(asked, props.secrets, props.approvals);
  if (asked !== "unread" && standing === "asked") {
    return (
      <AskedPanel label={words.title} title={words.asks(account, asked.within)}>
        <p>{words.wrote(account)}</p>
        <p>{words.what(account, asked.host, asked.name)}</p>
        <p>{words.careful}</p>
        <div className="sc-form-actions">
          <Button variant="primary" disabled={props.busy === true} onClick={props.onApprove}>
            {words.approve}
          </Button>
        </div>
        <p className="sc-field-hint">{words.after}</p>
      </AskedPanel>
    );
  }
  const said =
    asked === "unread"
      ? words.unread(account)
      : standing === "missing"
        ? words.noSecret(account, asked.name)
        : standing === "elsewhere"
          ? words.elsewhere(
              account,
              asked.name,
              props.secrets.find((one) => one.name === asked.name)?.host ?? "",
            )
          : props.justNow === true
            ? words.approved(account, asked.within)
            : words.already;
  return (
    <AskedPanel label={words.title}>
      <Callout tone={standing === "already" ? "info" : "danger"}>{said}</Callout>
    </AskedPanel>
  );
}

export interface AgentApprovalListProps {
  readonly approvals: readonly RestAgentSecretApproval[];
  readonly busy?: boolean | undefined;
  readonly onRevoke: (approval: RestAgentSecretApproval) => void;
}

/**
 * The sign-ins approved for an agent account (ADR-0331), a row each: the site, whose sign-in
 * box it shows and with which secret, both addresses whole, who approved it and when, and the
 * way to take it back.
 */
export function AgentApprovalList(props: AgentApprovalListProps) {
  const all = useWords();
  const words = all.agents.page.settings.approvals;
  if (props.approvals.length === 0) {
    return <p className="sc-field-hint">{words.empty}</p>;
  }
  return (
    <ul className="sc-divided sc-agent-secret-list" aria-label={words.list}>
      {props.approvals.map((one) => (
        <li key={one.id} className="sc-agent-approval-row">
          <div className="sc-agent-approval-what">
            <span className="sc-name">{one.within}</span>
            <span className="sc-small">
              {words.box(one.host)} · {one.name}
            </span>
            <span className="sc-fine">
              {one.by === null
                ? all.agents.page.settings.record.someone
                : shownName(one.by, all.people.removed)}
              {one.agent !== null && (
                <>
                  {" "}
                  <span
                    className="sc-feed-agent"
                    title={shownAgentName(one.agent, all.people.anAgent)}
                  >
                    {all.feed.as(shownAgent(one.agent, all.people.anAgent))}
                  </span>
                </>
              )}
              {" · "}
              <Time iso={one.at} />
            </span>
          </div>
          <Button
            variant="ghost"
            size="sm"
            disabled={props.busy === true}
            onClick={() => props.onRevoke(one)}
          >
            {words.revoke}
          </Button>
        </li>
      ))}
    </ul>
  );
}

/**
 * What was done to a secret, in the tone a badge says it in: a value put in and a sign-in
 * approved stand out, a reading is the everyday.
 */
const ACCESS_TONES = {
  set: "accent",
  read: "neutral",
  removed: "warning",
  approved: "accent",
  revoked: "warning",
  said: "warning",
} as const;

export interface AgentSecretAccessListProps {
  /** The lines read so far, the newest first. */
  readonly accesses: readonly RestAgentSecretAccess[];
  /** Whether the record has lines before these. */
  readonly more?: boolean | undefined;
  /**
   * How many lines the record has before these, as the console counts them (ADR-0275): the way
   * to them says it, and how many a press reads, `RECORD_PAGE_SIZE`; left out, only that there
   * are more.
   */
  readonly rest?: number | undefined;
  readonly busy?: boolean | undefined;
  /** Reads the lines before these; left out, the list offers no way to. */
  readonly onMore?: (() => void) | undefined;
  /** Whether the last read of the lines before these failed: said under the way to read them, which stays. */
  readonly failed?: boolean | undefined;
}

/**
 * Where a value was let through, by the page's own names (ADR-0398): a messenger, a project by its
 * key, the decisions; nothing for what is sent to an agent account, which is said by who that is.
 */
function placeSaid(place: string, all: Messages): string | undefined {
  const sources: Readonly<Record<string, string>> = all.agents.page.settings.runs.sources;
  const [, first, second] = place.split("/");
  switch (first) {
    case undefined:
      return sources[place] ?? place;
    case "projects":
      return second;
    case "agents":
      return undefined;
    case "decisions":
      return all.nav.decisions;
    default:
      return place;
  }
}

/**
 * The account's record of its secret store (ADR-0087), a row each, the newest first: which
 * secret, what was done to it, a value put in, read or removed, or let through in the agent's
 * own words, where and to whom (ADR-0398), who did it and through which agent, and when. As the
 * console answers it to the account's supervisors, and never a value.
 */
export function AgentSecretAccessList(props: AgentSecretAccessListProps) {
  const all = useWords();
  const words = all.agents.page.settings.record;
  const moreWords = useMoreWords();
  return (
    <div>
      {props.accesses.length === 0 ? (
        <p className="sc-field-hint">{words.empty}</p>
      ) : (
        <ul className="sc-divided sc-agent-secret-list" aria-label={words.title}>
          {props.accesses.map((line) => {
            const where = [
              line.place === null ? undefined : placeSaid(line.place, all),
              line.to === null ? undefined : shownName(line.to, all.people.removed),
            ].filter((one) => one !== undefined);
            return (
              <li key={line.id} className="sc-small sc-agent-secret">
                <code>{line.name}</code>
                {line.host !== null && line.within !== null && (
                  <span className="sc-agent-approval-pair">
                    {line.within} · {all.agents.page.settings.approvals.box(line.host)}
                  </span>
                )}
                {where.length > 0 && (
                  <span className="sc-agent-approval-pair">{where.join(" · ")}</span>
                )}
                <span className="sc-muted">
                  {line.by === null ? words.someone : shownName(line.by, all.people.removed)}
                  {line.agent !== null && (
                    <>
                      {" "}
                      <span
                        className="sc-feed-agent"
                        title={shownAgentName(line.agent, all.people.anAgent)}
                      >
                        {all.feed.as(shownAgent(line.agent, all.people.anAgent))}
                      </span>
                    </>
                  )}
                  {" · "}
                  <Time iso={line.at} />
                </span>
                <Badge tone={ACCESS_TONES[line.action]} kind="state">
                  {words.action[line.action]}
                </Badge>
              </li>
            );
          })}
        </ul>
      )}
      {props.more === true && props.onMore !== undefined && (
        <Button variant="ghost" size="sm" disabled={props.busy === true} onClick={props.onMore}>
          {moreWords(props.rest, RECORD_PAGE_SIZE)}
        </Button>
      )}
      {props.failed === true && (
        <p className="sc-field-hint" role="alert">
          {words.couldNotLoad}
        </p>
      )}
      <p className="sc-field-hint">{words.intro}</p>
    </div>
  );
}

/**
 * The fields of the form over an account's settings (ADR-0385), each as its field holds it: a
 * choice by its word, a number as it is typed, the empty text for one left to its default.
 */
export interface SettingFields {
  readonly runs: string;
  readonly driver: string;
  readonly conversation: string;
  /** The wake sources beside the console's own: a list, so that one somebody else adds meanwhile is not taken off again. */
  readonly wake: readonly string[];
  readonly gatherEvery: string;
  readonly outsidersEvery: string;
  readonly outsidersHour: string;
  readonly outsidersDay: string;
  readonly cloudEnvironment: string;
  readonly cloudSession: string;
  readonly cloudRepository: string;
  /** Who decides what costs money (ADR-0374). */
  readonly costs: string;
  /** Who else than its supervisors, by id: a list, as `wake` is one. */
  readonly costMembers: readonly string[];
}

const numberText = (value: number | undefined): string => (value === undefined ? "" : `${value}`);

/** What the form shows of the settings as the console keeps them: a key left out as its default. */
export function settingFieldsOf(settings: AgentSettings): SettingFields {
  return {
    runs: settings.runs ?? "machine",
    driver: settings.driver ?? SHIPPED_DRIVERS[0],
    conversation: settings.conversation ?? "continuous",
    wake: (settings.wake ?? []).filter((source) => source !== "console"),
    gatherEvery: numberText(settings.gather?.every),
    outsidersEvery: numberText(settings.gather?.outsiders?.every),
    outsidersHour: numberText(settings.gather?.outsiders?.hour),
    outsidersDay: numberText(settings.gather?.outsiders?.day),
    cloudEnvironment: settings.cloud?.environment ?? "",
    cloudSession: settings.cloud?.session ?? "",
    cloudRepository: settings.cloud?.repository ?? "",
    costs: settings.costs === COSTS_ITSELF ? COSTS_ITSELF : "supervisors",
    costMembers: Array.isArray(settings.costs) ? settings.costs : [],
  };
}

/** The entries of `words` that say something: none of them where every field of theirs is empty. */
const saidOf = (words: Readonly<Record<string, unknown>>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(words).filter(([, value]) => value !== undefined));

/**
 * What the changed fields of the form make of the settings: every key one of them is of, said
 * whole as the form now holds it. A group nothing is left of is said with nothing in it, and never
 * as put back to its default (`null`), which would take with it what the console keeps of it and
 * does not read: the page says above the form that this stays. A key no changed field is of is not
 * said, so that what another changed meanwhile stays.
 */
export function settingsChangeOf(
  fields: SettingFields,
  changed: Partial<SettingFields>,
): RestAgentSettingsInput["settings"] {
  const has = (...names: readonly (keyof SettingFields)[]) => names.some((name) => name in changed);
  const number = (text: string) => (text.trim() === "" ? undefined : Number(text));
  const word = (text: string) => (text.trim() === "" ? undefined : text.trim());
  // What the fields hold is the console's to take or refuse, by the one schema both read.
  return {
    ...(has("runs") ? { runs: fields.runs } : {}),
    ...(has("driver") ? { driver: fields.driver } : {}),
    ...(has("conversation") ? { conversation: fields.conversation } : {}),
    ...(has("wake") ? { wake: fields.wake.length === 0 ? null : ["console", ...fields.wake] } : {}),
    ...(has("gatherEvery", "outsidersEvery", "outsidersHour", "outsidersDay")
      ? {
          gather: saidOf({
            every: number(fields.gatherEvery),
            outsiders: saidOf({
              every: number(fields.outsidersEvery),
              hour: number(fields.outsidersHour),
              day: number(fields.outsidersDay),
            }),
          }),
        }
      : {}),
    ...(has("cloudEnvironment", "cloudSession", "cloudRepository")
      ? {
          cloud: saidOf({
            environment: word(cloudSaid("environment", fields.cloudEnvironment)),
            session: word(cloudSaid("session", fields.cloudSession)),
            repository: word(cloudSaid("repository", fields.cloudRepository)),
          }),
        }
      : {}),
    ...(has("costs", "costMembers")
      ? {
          costs:
            fields.costs === COSTS_ITSELF
              ? COSTS_ITSELF
              : fields.costMembers.length === 0
                ? null
                : fields.costMembers,
        }
      : {}),
  } as RestAgentSettingsInput["settings"];
}

/** The words under `cloud`, each with its field. */
const CLOUD_FIELDS = {
  environment: "cloudEnvironment",
  session: "cloudSession",
  repository: "cloudRepository",
} as const;
type CloudKey = keyof typeof CLOUD_FIELDS;

/** What a field of them says to the settings: as the steps read what a person brings, and else as it was typed. */
const cloudSaid = (key: CloudKey, value: string): string => PASTED[key](value) ?? value.trim();
const PASTED: Readonly<Record<CloudKey, (text: string) => string | undefined>> = {
  environment: environmentPasted,
  session: sessionPasted,
  repository: repositoryPasted,
};

/**
 * What each driver the package ships reads of `cloud`, where its product works on its
 * provider's machines (docs/specs/runner/settings.md): the others read none of it.
 */
const CLOUD_READ: Readonly<Record<string, readonly CloudKey[]>> = {
  "claude-cloud": ["session"],
  "codex-cloud": ["environment", "session"],
};

/** The words under `cloud` a driver reads: of one the package does not ship nothing is known, and all of them are offered. */
const cloudReadBy = (driver: string): readonly CloudKey[] =>
  CLOUD_READ[driver] ??
  ((SHIPPED_DRIVERS as readonly string[]).includes(driver)
    ? []
    : (Object.keys(CLOUD_FIELDS) as CloudKey[]));

/**
 * Puts one on a list of the form, a wake source or a member, or takes it off. The change is begun
 * again from what stands now, so that one somebody else added while the form was open, which it
 * shows, can be taken off like any other.
 */
export function tickOne(
  form: Changing<SettingFields>,
  stands: SettingFields,
  name: "wake" | "costMembers",
  one: string,
  ticked: boolean,
): void {
  const list = { ...stands, ...form.laidOn(stands) }[name];
  form.change({ [name]: stands[name] });
  form.change({ [name]: ticked ? [...list, one] : list.filter((kept) => kept !== one) });
}

export interface AgentRunSettingsProps {
  /** The account's settings as the console keeps them. */
  readonly settings: AgentSettings;
  /** `false` where no runner took its desk's `runner.json` into them yet: until then the file counts. */
  readonly moved?: boolean | undefined;
  /** What the console keeps of them and does not read, by name: a later release's words. */
  readonly notRead?: readonly string[] | undefined;
  /**
   * Whether the console runs accounts itself, and how this one stands there (ADR-0380). Left
   * out, or where it runs none, running at the console is not offered.
   */
  readonly hosting?: RestAgentHosting | undefined;
  /**
   * Who looks: the account itself, or one who supervises it. Each is offered the fields that
   * are theirs to say, and reads the rest (ADR-0385).
   */
  readonly who: "account" | "supervisor";
  /** Who the members are that `costs` names, whether its reader sees them otherwise or not. */
  readonly costMembers?: readonly RestCostMember[] | undefined;
  /** The members its reader sees, whom they may name; the account, which is not one to name; and its manager, who answers without being named. */
  readonly people?: readonly RestPerson[] | undefined;
  readonly account?: string | undefined;
  readonly manager?: RestPerson | null | undefined;
  readonly busy?: boolean | undefined;
  /** Says what was changed: every key whole, `null` for its default again. */
  readonly onSave: (settings: RestAgentSettingsInput["settings"]) => void;
}

/**
 * Whom an account's supervisors may name for its costs (ADR-0374): who is in, but for the
 * account and whoever reports to it, whom it tells what to do.
 */
export function mayAnswerCosts(
  account: string | undefined,
  people: readonly RestPerson[],
): readonly RestPerson[] {
  return people.filter(
    (person) =>
      person.status === "active" &&
      person.id !== account &&
      (account === undefined || !standsAbove(account, person, people)),
  );
}

/**
 * How an agent account runs, as the console keeps it (ADR-0385): where, by which driver, how
 * its conversation goes on, what wakes it beside the console, what is gathered for it and where
 * a product works that works on its provider's machines, each changed here; how it stands at a
 * messenger and which secrets a session is handed, read here and said with the command.
 */
export function AgentRunSettings(props: AgentRunSettingsProps) {
  const words = useWords().agents.page.settings.runs;
  const { settings, who, hosting } = props;
  const stands = settingFieldsOf(settings);
  const form = useChanging(stands);
  // What is shown is what is sent: what was changed here laid on what stands, a list with what
  // somebody else put on it and took off it meanwhile.
  const changed = form.laidOn(stands);
  const fields: SettingFields = { ...stands, ...changed };
  const off = (key: AgentSettingKey) => props.busy === true || !maySetSetting(who, key);
  const choice = (
    name: "runs" | "driver" | "conversation" | "costs",
    label: string,
    options: readonly string[],
    named: Readonly<Record<string, string>>,
    hint?: ReactNode,
  ) => (
    <Field label={label} problem={undefined} hint={hint}>
      {(field) => (
        <select
          {...field}
          className="sc-input"
          value={fields[name]}
          disabled={off(name)}
          onChange={(event) => form.change({ [name]: event.target.value })}
        >
          {/* What is kept stays choosable where the package ships none of that name. */}
          {[...new Set([...options, stands[name], fields[name]])].map((value) => (
            <option key={value} value={value}>
              {named[value] ?? value}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
  const minutes = (
    name: "gatherEvery" | "outsidersEvery" | "outsidersHour" | "outsidersDay",
    label: string,
    bounds: { readonly unlessSaid: number; readonly least: number; readonly most: number },
  ) => (
    <Field label={label} problem={undefined}>
      {(field) => (
        <input
          {...field}
          className="sc-input"
          type="number"
          inputMode="numeric"
          step={1}
          min={bounds.least}
          max={bounds.most}
          placeholder={`${bounds.unlessSaid}`}
          value={fields[name]}
          disabled={off("gather")}
          onChange={(event) => form.change({ [name]: event.target.value })}
        />
      )}
    </Field>
  );
  /** A name the provider gives, held to what the settings take of one before it is sent. */
  const named = (key: CloudKey, label: string, wrong: string) => {
    const needed =
      key === "session" && needsCloudSession(fields.driver)
        ? words.cloudSessionNeeded
        : key === "environment" && fields.driver === "codex-cloud"
          ? words.cloudEnvironmentNeeded
          : undefined;
    const name = CLOUD_FIELDS[key];
    const value = cloudSaid(key, fields[name]);
    const taken =
      agentSettingsSchema.safeParse({ cloud: { [key]: value } }).success &&
      !(key === "environment" && isNoEnvironment(value));
    const problem = value === "" || taken ? undefined : wrong;
    return (
      <Field key={key} label={label} problem={problem} hint={needed}>
        {(field) => (
          <input
            {...field}
            ref={unlessTold(problem)}
            className="sc-input"
            autoComplete="off"
            spellCheck={false}
            value={fields[name]}
            disabled={off("cloud")}
            onChange={(event) => form.change({ [name]: event.target.value })}
          />
        )}
      </Field>
    );
  };
  // Only a product that works on its provider's machines is told where, each its own words: the
  // fields stand for the driver that reads them, and one changed here for as long as it is.
  const clouds: Readonly<Record<CloudKey, readonly [label: string, wrong: string]>> = {
    environment: [words.cloudEnvironment, words.cloudName],
    session: [words.cloudSession, words.cloudSessionName],
    repository: [words.cloudRepository, words.cloudRepositoryName],
  };
  const elsewhere = (Object.keys(CLOUD_FIELDS) as CloudKey[]).filter(
    (key) => cloudReadBy(fields.driver).includes(key) || CLOUD_FIELDS[key] in changed,
  );
  const people = props.people ?? [];
  const costMembers = fields.costMembers.flatMap(
    (id): RestCostMember | RestPerson | readonly never[] =>
      [...(props.costMembers ?? []), ...people].find((person) => person.id === id) ?? [],
  );
  const manager = props.manager?.status === "active" ? props.manager : undefined;
  // Its supervisors answer without being named, and nobody takes one off here.
  const supervisors = (
    <>
      {manager !== undefined && (
        <Chip>
          <PersonChip person={manager} />
        </Chip>
      )}
      <Chip>{manager === undefined ? words.costMembersSupervisors : words.costMembersAbove}</Chip>
    </>
  );
  const handed = [
    ...Object.entries(settings.secrets?.env ?? {}),
    ...Object.entries(settings.secrets?.files ?? {}).map(
      ([file, secret]) => [`work/${file}`, secret] as const,
    ),
  ];
  return (
    <form
      className="sc-form"
      onSubmit={(event) => {
        event.preventDefault();
        props.onSave(settingsChangeOf(fields, changed));
      }}
    >
      {props.moved === false && settings.runs !== "hosted" && <Callout>{words.notMoved}</Callout>}
      {props.notRead !== undefined && props.notRead.length > 0 && (
        <Callout>{words.notRead(props.notRead.join(", "))}</Callout>
      )}
      <div className="sc-form-part">
        <div className="sc-field-row">
          {choice(
            "runs",
            words.where,
            AGENT_RUNS.filter((place) => place !== "hosted" || hosting?.up === true),
            words.places,
            fields.runs === "hosted" && hosting !== undefined ? (
              <AgentHostingLine hosting={hosting} driver={fields.driver} />
            ) : undefined,
          )}
          {choice(
            "driver",
            words.driver,
            SHIPPED_DRIVERS,
            words.drivers,
            fields.runs === "hosted" ? words.driverHintAtConsole : words.driverHint,
          )}
          {choice("conversation", words.conversation, AGENT_CONVERSATIONS, words.conversations)}
        </div>
        <fieldset className="sc-field" disabled={off("wake")}>
          <legend className="sc-field-label">{words.wake}</legend>
          <div className="sc-toggle-chips">
            {[...new Set([...SHIPPED_WAKE_SOURCES, ...stands.wake, ...fields.wake])].map(
              (source) => (
                <label key={source} className="sc-toggle-chip">
                  <input
                    type="checkbox"
                    checked={fields.wake.includes(source)}
                    onChange={(event) =>
                      tickOne(form, stands, "wake", source, event.target.checked)
                    }
                  />
                  {(words.sources as Readonly<Record<string, string>>)[source] ?? source}
                </label>
              ),
            )}
          </div>
        </fieldset>
      </div>
      {elsewhere.length > 0 && (
        <section className="sc-form-part" aria-label={words.cloud}>
          <h3 className="sc-eyebrow">{words.cloud}</h3>
          <div className="sc-field-row">{elsewhere.map((key) => named(key, ...clouds[key]))}</div>
        </section>
      )}
      <section className="sc-form-part" aria-label={words.gathered}>
        <h3 className="sc-eyebrow">{words.gathered}</h3>
        <div className="sc-field-row">
          {minutes("gatherEvery", words.gatherEvery, {
            unlessSaid: GATHERED_UNLESS_SAID.every,
            least: MIN_GATHER_EVERY,
            most: MAX_GATHER_EVERY,
          })}
          {minutes("outsidersEvery", words.outsidersEvery, {
            unlessSaid: GATHERED_UNLESS_SAID.outsiders.every,
            least: MIN_GATHER_EVERY,
            most: MAX_GATHER_EVERY,
          })}
          {minutes("outsidersHour", words.outsidersHour, {
            unlessSaid: GATHERED_UNLESS_SAID.outsiders.hour,
            least: 0,
            most: MAX_OUTSIDERS_AN_HOUR,
          })}
          {minutes("outsidersDay", words.outsidersDay, {
            unlessSaid: GATHERED_UNLESS_SAID.outsiders.day,
            least: 0,
            most: MAX_OUTSIDERS_A_DAY,
          })}
        </div>
      </section>
      <section className="sc-form-part" aria-label={words.costs}>
        <h3 className="sc-eyebrow">{words.costs}</h3>
        <div className="sc-field-row">
          {choice("costs", words.costsDecide, ["supervisors", COSTS_ITSELF], words.costsBy)}
        </div>
        {fields.costs === COSTS_ITSELF ? (
          <div className="sc-field">
            <span className="sc-field-label">{words.costMembersItself}</span>
            <div className="sc-chips">{supervisors}</div>
          </div>
        ) : (
          <DecidersField<RestCostMember | RestPerson>
            label={words.costMembers}
            hint={words.costMembersAlso}
            fixed={supervisors}
            noteOf={(member) =>
              "answers" in member && !member.answers ? words.costMemberOut : undefined
            }
            most={MAX_COST_MEMBERS}
            value={costMembers}
            people={mayAnswerCosts(props.account, people)}
            busy={off("costs")}
            onChange={(chosen) => {
              const ids = chosen.map((person) => person.id);
              const added = ids.find((id) => !fields.costMembers.includes(id));
              const taken = costMembers.find((person) => !ids.includes(person.id))?.id;
              const one = added ?? taken;
              if (one !== undefined) {
                tickOne(form, stands, "costMembers", one, added !== undefined);
              }
            }}
          />
        )}
      </section>
      <dl className="sc-facts sc-facts-plain">
        <div>
          <dt>{words.status}</dt>
          <dd>
            {settings.status === false
              ? words.statusOff
              : settings.status === undefined
                ? words.statusPlain
                : words.statusOwn}
          </dd>
        </div>
        <div>
          <dt>{words.secrets}</dt>
          <dd>
            {handed.length === 0
              ? words.secretsNone
              : handed.map(([to, secret]) => `${to}: ${secret}`).join(", ")}
          </dd>
        </div>
      </dl>
      <p className="sc-field-hint">
        {words.intro} {words.byCommand[who]}
      </p>
      <div className="sc-form-actions">
        <Button type="submit" disabled={props.busy === true || Object.keys(changed).length === 0}>
          {words.save}
        </Button>
      </div>
    </form>
  );
}
