import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { AgentCloudPage, KeptEnvironments, KeptProductSignIn } from "./agent-cloud.js";
import type { RestAgentHosting, RestAgentPlace } from "./agent-hosting.js";
import { type SettingSaid, settingsSaid } from "./agent-settings.js";
import { isBeingSetUp, needsLook, shownWork } from "./agent-state.js";
import { followSession, type StreamStanding } from "./agent-stream.js";
import { periodStart, readTurnsSince, type TurnPeriod } from "./agent-turns.js";
import {
  type ConsoleClient,
  hasLogin,
  isLoginAt,
  type RestAgent,
  type RestAgentInvitationMade,
  type RestAgentSecret,
  type RestAgentSecretAccess,
  type RestAgentSecretApproval,
  type RestAgentSession,
  type RestAgentSessions,
  type RestPerson,
  type RestProvider,
  type RestSession,
  type RestSignal,
  type RestTranscriptEvent,
  type RestWorkspace,
  type RestWorkspaceServices,
  usageStanding,
} from "./api.js";
import { AgentAway, placeWords, runsWithoutMachine } from "./components/agent-hosting.js";
import {
  AgentApproval,
  AgentApprovalList,
  AgentBeingSetUp,
  AgentChoice,
  type AgentControl,
  AgentControls,
  AgentElsewhereList,
  AgentJobList,
  AgentListenList,
  AgentMachineUse,
  AgentMachineUseAt,
  AgentRunnerFacts,
  AgentRunSettings,
  AgentSecretAccessList,
  AgentSecretList,
  AgentSecretOfferForm,
  AgentSecretOfferList,
  AgentSessionList,
  AgentSessionsMore,
  AgentStateBadge,
  AgentUsage,
  atWorkOf,
  ChatPane,
  lacksStarter,
  runnerMeasured,
  SessionOlder,
  SessionToolCalls,
  SignalComposer,
  stillWaiting,
  TalkWaiting,
  TalkWorking,
  TranscriptView,
  takenOf,
  waitingWhyOf,
  withEarlier,
  wordOf,
  workingOf,
} from "./components/agent-page.js";
import { AgentSettingsAsked } from "./components/agent-settings-asked.js";
import { AgentTurnsView, TurnPeriodPicker, turnPeriodsFor } from "./components/agent-turns.js";
import { AgentWakeList } from "./components/agent-wakes.js";
import { AgentLoginForm, AgentPictureSave } from "./components/agents.js";
import { useChanging } from "./components/changed.js";
import { RECORD_PAGE_SIZE, restOf, useRun } from "./components/paged.js";
import {
  AgentHandOver,
  AgentInvitationPanel,
  AgentStartSteps,
  handOverTo,
} from "./components/setup.js";
import {
  Avatar,
  Button,
  Callout,
  cx,
  EmptyState,
  LinkButton,
  PersonChip,
  personName,
  Spinner,
  Time,
} from "./components/ui.js";
import { useWords } from "./i18n/index.js";
import { keeperOf } from "./kept.js";
import { MAX_TURNS_PAGE_LIMIT } from "./limits.js";
import { type AgentTab, agentHref, PATHS, type SecretApprovalAsked, setupHref } from "./router.js";
import { saysGone, useAction } from "./use-action.js";
import { useRead } from "./use-read.js";

// An agent account's page (ADR-0085, ADR-0086): how it stands, what it is doing as it happens
// with the way to say something to it, its sessions, its plate, and what is kept of it. Its
// supervisors read all of it; whoever only sees the account reads how it stands.

/** How many of a session's last events the page reads first, and how many more a step back reads. */
const TAIL = 200;
/**
 * How many steps back the page reads, quietly, for what the conversation's foot says: the last
 * word the agent took, and the call that started a sub-agent, where the events shown hold
 * neither.
 */
const LOOK_BACK_STEPS = 5;

/** The name that says something of the account's page changed (ADR-0316). */
const agentName = (handle: string): string => `agent:${handle}`;

/** The views a person goes between; the page an account is set up on is led to where it has a use. */
type ShownTab = Exclude<AgentTab, "cloud">;
const TABS: readonly ShownTab[] = ["live", "work", "sessions", "turns", "settings"];

/** What a session's events say to whoever puts something at the conversation's foot. */
interface SessionRead {
  /** The events shown, and those before them that were read back for the foot. */
  readonly events: readonly RestTranscriptEvent[];
  /** The number of the last signal these events say the agent took; nothing where they say none. */
  readonly taken: number | undefined;
}

/**
 * The events of one session: its last ones first, the ones before on asking, and what is
 * appended as it happens while the session is open.
 */
function SessionTranscript(props: {
  readonly client: ConsoleClient;
  readonly handle: string;
  readonly session: RestAgentSession;
  /** The account, whose picture stands beside what it said. */
  readonly agent: RestAgent["person"];
  /** The account's record of signals, where the page around reads it: read here where it does not. */
  readonly signals?: readonly RestSignal[] | undefined;
  /** What stands at the conversation's foot, from what the session's events say. */
  readonly foot?: ((read: SessionRead) => ReactNode) | undefined;
  /**
   * Whether the agent is at work in the session, where the page around knows how it stands: a
   * sub-agent the record does not end is then running. Left out, an open session's is.
   */
  readonly working?: boolean | undefined;
  /** Told when the console says the session is over. */
  readonly onEnded?: (() => void) | undefined;
}) {
  const words = useWords().agents.page.live;
  const { client, handle, session, onEnded } = props;
  const given = props.signals;
  const own = given === undefined;
  // The files that came with the signals the session was sent: what is no picture is offered to
  // save from the signal's own address, which the account's record names.
  const readSignals = useCallback(
    (signal: AbortSignal) =>
      own ? client.signals(handle, { limit: 100 }, signal) : Promise.resolve(undefined),
    [client, handle, own],
  );
  const read = useRead(keeperOf(client), readSignals, { on: agentName(handle) });
  const sent = given ?? read.value?.items;
  const filesOf = (number: number) => sent?.find((one) => one.number === number)?.attachments;
  const [events, setEvents] = useState<readonly RestTranscriptEvent[]>([]);
  const [from, setFrom] = useState(0);
  const [problem, setProblem] = useState(false);
  /** How the stream stands: the page says so once it has been away for longer than a moment. */
  const [standing, setStanding] = useState<StreamStanding>("waiting");
  /** Whether the events before the first one shown are being read: asked for once at a time. */
  const [readingEarlier, setReadingEarlier] = useState(false);
  /** The events before those shown that were read for the foot alone, and stand nowhere else. */
  const [behind, setBehind] = useState<readonly RestTranscriptEvent[]>([]);
  const ended = useRef(onEnded);
  ended.current = onEnded;
  const open = session.ended === null;
  // How many events the session holds and whether it is open are read when a session is first
  // shown, and not followed: the page asks every few seconds how the session stands, and the
  // count it is answered grows with every event, which is no reason to read the session again
  // from its start under whoever is reading it. What arrives comes by the stream.
  const count = useRef(session.events);
  count.current = session.events;
  // The events up to this number are none its reader reads here (ADR-0230): nothing is asked
  // for at or before it.
  const floor = session.older?.upTo ?? 0;
  const lowest = useRef(floor);
  lowest.current = floor;
  const opened = useRef(open);
  opened.current = open;
  /** The session shown, for what is answered after another one took its place. */
  const shown = useRef(session.id);
  shown.current = session.id;
  useEffect(() => {
    const after = Math.max(lowest.current, count.current - TAIL);
    setEvents([]);
    setFrom(after);
    setProblem(false);
    setStanding("waiting");
    setReadingEarlier(false);
    setBehind([]);
    // What is there is read, and what arrives is followed; a stream that closed for good, as
    // one does while the console restarts, is opened again from the last event read.
    return followSession({
      client,
      handle,
      session: session.id,
      after,
      open: () => opened.current,
      onEvents: (fresh) => setEvents((current) => [...current, ...fresh]),
      onStanding: setStanding,
      onProblem: () => setProblem(true),
      onEnded: () => ended.current?.(),
    });
  }, [client, handle, session.id]);
  // What stands at the conversation's foot is read off what is shown and, where that does not
  // say it, off the events before, a step at a time and a few at most: the last signal the agent
  // took, by which the words that still wait are told, and the call that started a sub-agent
  // (ADR-0161), which one that has worked for long has far back. None of them is shown, so that
  // nothing moves under whoever reads, and one that could not be read is left at that.
  const all = behind.length === 0 ? events : withEarlier(events, behind, from);
  const taken = takenOf(all);
  const upTo = Math.min(from, (behind[0]?.n ?? Number.POSITIVE_INFINITY) - 1);
  const looks =
    props.foot !== undefined &&
    open &&
    events.length > 0 &&
    upTo > floor &&
    from - upTo < LOOK_BACK_STEPS * TAIL &&
    (taken === undefined || lacksStarter(all));
  useEffect(() => {
    if (!looks) {
      return;
    }
    const controller = new AbortController();
    const after = Math.max(floor, upTo - TAIL);
    client
      .transcript(handle, session.id, { after, limit: upTo - after }, controller.signal)
      .then((page) => {
        if (!controller.signal.aborted) {
          setBehind((current) => [...page.items, ...current]);
        }
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [looks, upTo, floor, client, handle, session.id]);
  const earlier = () => {
    if (readingEarlier) {
      return;
    }
    const after = Math.max(floor, from - TAIL);
    const of = session.id;
    setReadingEarlier(true);
    void client
      .transcript(handle, of, { after, limit: from - after })
      .then((page) => {
        // An answer that arrives once another session is shown is not this one.
        if (shown.current !== of) {
          return;
        }
        setEvents((current) => withEarlier(current, page.items, from));
        setFrom(after);
      })
      .catch(() => {
        if (shown.current === of) {
          setProblem(true);
        }
      })
      .finally(() => {
        if (shown.current === of) {
          setReadingEarlier(false);
        }
      });
  };
  return (
    <section className="sc-agent-transcript" aria-label={words.transcript}>
      <SessionOlder session={session} />
      <SessionToolCalls session={session} />
      {problem && <Callout tone="danger">{words.couldNotLoad}</Callout>}
      {open && typeof EventSource === "undefined" && (
        <p className="sc-field-hint">{words.notLive}</p>
      )}
      {from > floor && (
        <Button variant="ghost" size="sm" disabled={readingEarlier} onClick={earlier}>
          {words.earlier}
        </Button>
      )}
      <TranscriptView
        key={session.id}
        of={session.id}
        events={events}
        agent={props.agent}
        fileHref={(fileId) => client.transcriptFileUrl(handle, session.id, fileId)}
        signalFiles={filesOf}
        signalFileHref={(number, fileId) => client.signalFileUrl(handle, number, fileId)}
        onReadWhole={async (n) => (await client.transcriptText(handle, session.id, n)).text}
        live={props.working ?? open}
        // What is older says what it is above, and a session whose events are all older is not empty.
        empty={session.away || floor > 0 ? null : <p className="sc-field-hint">{words.empty}</p>}
        foot={props.foot?.({ events: all, taken })}
      />
      {/* At the conversation's end, where what is new would stand and a pane that follows it looks. */}
      {open && standing === "lost" && (
        <p className="sc-field-hint" role="status">
          {words.lost}
        </p>
      )}
    </section>
  );
}

/**
 * What the provider an account signs in through is called: the one of the deployment's whose
 * logins the account's is shaped as, an address at Google, a name at the git host.
 */
export function providerOf(login: string, providers: readonly RestProvider[]): string {
  return (
    providers.find((one) => isLoginAt(one.key, login))?.label ??
    (login.includes("@") ? "Google" : "GitHub")
  );
}

/** A setup handed over by a press of this window: to whom, and which invitation stood then. */
interface HandedOver {
  readonly to: RestPerson;
  readonly over: string | undefined;
}

const handedOver = new WeakMap<object, Map<string, HandedOver>>();
/**
 * The setups handed over in this window, by who pressed and the account's handle: kept past the
 * page, which whoever pressed leaves for the one of whom it went to, and gone with the window.
 */
function handedOverOf(client: object): Map<string, HandedOver> {
  let of = handedOver.get(client);
  if (of === undefined) {
    of = new Map();
    handedOver.set(client, of);
  }
  return of;
}

/** To whom an account's setup can be handed, and whom this window handed it to. */
interface HandOver {
  readonly to: readonly RestAgent[];
  readonly pressed: HandedOver | undefined;
  readonly onPressed: (pressed: HandedOver) => void;
}

/**
 * An agent account's way onto a machine, for a supervisor: until its runner was heard from, its
 * setup handed to an agent (ADR-0336) and the steps from an account just added to one at work;
 * and its invitation, read and made here.
 */
function AgentStart(props: {
  readonly client: ConsoleClient;
  readonly agent: RestAgent;
  readonly handle: string;
  /** Whether the console is held through a token, which reads no sign-in. */
  readonly viaToken: boolean;
  /** What the provider the account signs in through is called. */
  readonly provider: string;
  readonly handOver: HandOver;
  /** Whether it stands among the settings, where nothing leads to them. */
  readonly amongSettings?: boolean | undefined;
  /** The way to give the account a login, where it has none and whoever looks may. */
  readonly giveLogin: ReactNode;
}) {
  const words = useWords().agents.page.start;
  const { client, agent, handle, viaToken, handOver } = props;
  const { busy, error, act } = useAction();
  const readInvitation = useCallback(
    (signal: AbortSignal) => client.agentInvitation(handle, signal),
    [client, handle],
  );
  const invitation = useRead(keeperOf(client), readInvitation);
  // The invitation just made: its code is shown this once, and is gone with the page.
  const [made, setMade] = useState<RestAgentInvitationMade | undefined>(undefined);
  const heard = agent.state !== null && agent.state !== undefined;
  const readSignIns = useCallback(
    (signal: AbortSignal) =>
      viaToken || heard ? Promise.resolve(undefined) : client.agentSignIns(handle, signal),
    [client, handle, viaToken, heard],
  );
  const signIns = useRead(keeperOf(client), readSignIns, { on: agentName(handle) });
  // Whether the console runs accounts itself, and this one (ADR-0380): such a one takes no machine.
  const readHosting = useCallback(
    (signal: AbortSignal) => client.agentHosting(handle, signal),
    [client, handle],
  );
  const hosting = useRead(keeperOf(client), readHosting, { on: agentName(handle) }).value;
  const standing = invitation.failed === undefined ? invitation.value?.invitation : null;
  // What the console knows says first whom the setup went to: whoever it can be handed to and
  // made the invitation that stands has it, whoever looks. A press since then is newer.
  const { pressed } = handOver;
  const maker = handOver.to.find(({ person }) => person.id === standing?.by?.id)?.person;
  const handed =
    pressed !== undefined && pressed.over === standing?.createdAt
      ? pressed.to
      : (maker ?? pressed?.to);
  const panel = (
    <AgentInvitationPanel
      invitation={standing}
      made={made}
      intro={heard}
      guideHref={setupHref}
      busy={busy}
      onInvite={() =>
        void act(async () => {
          setMade(await client.inviteAgent(handle));
          invitation.again();
        })
      }
      onRevoke={() =>
        void act(async () => {
          await client.revokeAgentInvitation(handle);
          setMade(undefined);
          invitation.again();
        })
      }
    />
  );
  const problem = error !== undefined && <Callout tone="danger">{error}</Callout>;
  if (heard) {
    return (
      <>
        {problem}
        {panel}
      </>
    );
  }
  const atConsole = (said: { readonly says: string; readonly goOn: string }) => (
    <p>
      {said.says}
      {props.amongSettings !== true && (
        <>
          {" "}
          <a href={agentHref(handle, "cloud")}>{said.goOn}</a>
        </>
      )}
    </p>
  );
  if (hosting?.hosted === true) {
    return atConsole(words.hosted);
  }
  return (
    <div className="sc-agent-start">
      {problem}
      {hosting?.up === true && atConsole(words.orHosted)}
      <AgentHandOver
        handle={agent.person.handle ?? handle}
        to={handOver.to}
        origin={typeof window === "undefined" ? "" : window.location.origin}
        handed={handed}
        // Until the invitation is read it is not known whether somebody has the setup already.
        busy={busy || standing === undefined}
        onHandOver={(to, text) =>
          act(async () => {
            await client.sendSignal(to.handle ?? "", { kind: "tell", text });
            handOver.onPressed({ to, over: standing?.createdAt });
          })
        }
      />
      <div>
        <h3 className="sc-subtitle">{words.steps}</h3>
        <p className="sc-field-hint">{words.stepsIntro}</p>
      </div>
      <AgentStartSteps
        login={agent.person.login}
        provider={props.provider}
        signedIn={hasLogin(agent.person.login) && agent.person.invited !== true}
        firstSignIn={agent.firstSignIn}
        invited={made !== undefined || (standing !== null && standing !== undefined)}
        onMachine={(signIns.value?.items ?? []).some((one) => one.kind === "command")}
        heard={heard}
        invitation={panel}
        giveLogin={props.giveLogin}
      />
    </div>
  );
}

/** The state of an account that is being set up at the console: with the step that is next, as the console says what it waits for. */
function AgentSettingUp(props: {
  readonly client: ConsoleClient;
  readonly handle: string;
  /** Whether the page of the steps is the one shown. */
  readonly atSteps: boolean;
}) {
  const { client, handle } = props;
  const readHosting = useCallback(
    (signal: AbortSignal) => client.agentHosting(handle, signal),
    [client, handle],
  );
  const hosting = useRead(keeperOf(client), readHosting, { on: agentName(handle) });
  return (
    <AgentBeingSetUp
      waits={hosting.value?.waits}
      href={props.atSteps ? undefined : agentHref(handle, "cloud")}
    />
  );
}

/** How an account stands that works in its product's cloud (ADR-0391), beside what it is doing. */
function AgentAwayPanel(props: {
  readonly client: ConsoleClient;
  readonly agent: RestAgent;
  readonly handle: string;
  readonly place: RestAgentPlace;
  /** How it stands at the console; left out while it is not read, and of one that does not run there. */
  readonly hosting: RestAgentHosting | undefined;
}) {
  const words = useWords().agents.place;
  const { client, agent, handle, place } = props;
  const on = agentName(handle);
  const readSignIns = useCallback(
    (signal: AbortSignal) => client.productSignIns(handle, signal),
    [client, handle],
  );
  const readSettings = useCallback(
    (signal: AbortSignal) => client.agentSettings(handle, signal),
    [client, handle],
  );
  const signIns = useRead(keeperOf(client), readSignIns, { on });
  const settings = useRead(keeperOf(client), readSettings, { on });
  const driver = settings.value?.settings.driver ?? agent.runner?.product?.driver ?? "";
  return (
    <section className="sc-panel" aria-label={words.title}>
      <h2 className="sc-section-title">{words.title}</h2>
      <AgentAway
        place={place}
        runner={agent.runner}
        driver={driver}
        hosting={props.hosting}
        signIn={
          signIns.value === undefined
            ? undefined
            : (signIns.value.items.find((item) => item.driver === driver) ?? null)
        }
        settingsHref={agentHref(handle, "cloud")}
      />
    </section>
  );
}

/** What the agent is doing now, and what its supervisor says to it. */
function AgentLive(props: {
  readonly client: ConsoleClient;
  readonly agent: RestAgent;
  readonly handle: string;
  /** Whether the console is held through a token, which reads no sign-in. */
  readonly viaToken: boolean;
  /** What the provider the account signs in through is called. */
  readonly provider: string;
  readonly handOver: HandOver;
  readonly giveLogin: ReactNode;
  /** Whether the conversation stands by itself, on the page an account is set up on, whether it was heard from or not. */
  readonly alone?: boolean | undefined;
  readonly onChanged: () => void;
}) {
  const words = useWords().agents.page;
  const { client, agent, handle, onChanged } = props;
  const { busy, error, act } = useAction();
  const [note, setNote] = useState<string | undefined>(undefined);
  /** Counts what was said here: the pane goes to its end with each. */
  const [said, setSaid] = useState(0);
  const read = useCallback(
    (signal: AbortSignal) => client.agentSessions(handle, { limit: 1 }, signal),
    [client, handle],
  );
  const sessions = useRead(keeperOf(client), read, { on: agentName(handle) });
  const session = sessions.value?.items[0];
  const heard = props.alone === true || (agent.state !== null && agent.state !== undefined);
  // The account's record of signals: what was told and not taken yet stands at the
  // conversation's foot, and the files of a signal are named there.
  const readSignals = useCallback(
    (signal: AbortSignal) =>
      heard ? client.signals(handle, { limit: 100 }, signal) : Promise.resolve(undefined),
    [client, handle, heard],
  );
  const record = useRead(keeperOf(client), readSignals, { on: agentName(handle) });
  const signals = record.value?.items;
  // What the conversation and the panel beside it say of one the console runs: that it waits, say.
  const atConsole = agent.place?.runner === "console";
  const readHosting = useCallback(
    (signal: AbortSignal) =>
      atConsole ? client.agentHosting(handle, signal) : Promise.resolve(undefined),
    [client, handle, atConsole],
  );
  const hosting = useRead(keeperOf(client), readHosting, { on: agentName(handle) }).value;
  const state = agent.state?.state;
  const delivered = agent.runner?.delivered ?? 0;
  const send = (kind: AgentControl, text: string) =>
    act(async () => {
      const sent = await client.sendSignal(handle, {
        kind,
        ...(text.length === 0 ? {} : { text }),
      });
      setNote(words.tell.sent(sent.number, wordOf(words.live.signalKinds, sent.kind)));
      onChanged();
      sessions.again();
      record.again();
    });
  /** The rows at the conversation's foot: what waits to be taken, and the sign that the agent is at work. */
  const foot = (events: readonly RestTranscriptEvent[], taken: number | undefined): ReactNode => {
    const open = session !== undefined && session.ended === null;
    const working = open && state === "running" ? workingOf(events) : undefined;
    // A sub-agent that goes on in the background is at work past the turn that started it
    // (ADR-0161): read of an agent at work in an open session, a turn under way or none.
    const agents = open && state === "running" ? atWorkOf(events, Date.now()) : undefined;
    const { waiting, anew } = stillWaiting({
      signals: signals ?? [],
      account: agent.person.id,
      began: open ? session.startedAt : undefined,
      taken,
      delivered,
    });
    const why = waitingWhyOf({
      state,
      working,
      waiting,
      anew,
      steers: agent.runner?.offers?.steer,
    });
    return (
      <>
        <TalkWorking
          working={working}
          agent={agent.person}
          agents={agents}
          queuedAt={hosting?.queuedAt ?? undefined}
        />
        <TalkWaiting
          signals={waiting}
          why={why}
          fileHref={(number, fileId) => client.signalFileUrl(handle, number, fileId)}
          busy={busy}
          onInterrupt={
            working === undefined
              ? undefined
              : () =>
                  void act(async () => {
                    await client.sendSignal(handle, { kind: "interrupt" });
                    record.again();
                  })
          }
        />
      </>
    );
  };
  const composer = (
    <SignalComposer
      state={state}
      images={agent.runner?.offers?.images}
      busy={busy}
      note={
        error === undefined ? undefined : (
          <span className="sc-form-error" role="alert">
            {error}
          </span>
        )
      }
      // The box keeps what was written until this says the console took it.
      onSend={(text, pictures) =>
        act(async () => {
          await client.sendSignal(handle, { kind: "tell", text }, pictures);
          setSaid((count) => count + 1);
          record.again();
          onChanged();
          sessions.again();
        })
      }
    />
  );
  const talk =
    sessions.value === undefined ? (
      sessions.failed === undefined ? (
        <div className="sc-loading">
          <Spinner label={words.loading} />
        </div>
      ) : (
        <Callout tone="danger">{words.live.couldNotLoad}</Callout>
      )
    ) : !heard ? (
      // An account no runner has spoken for has no session to show and is told nothing yet:
      // what stands between it and its first one is shown in its place.
      <section className="sc-panel" aria-label={words.start.title}>
        <h2 className="sc-section-title">{words.start.title}</h2>
        <AgentStart
          client={client}
          agent={agent}
          handle={handle}
          viaToken={props.viaToken}
          provider={props.provider}
          handOver={props.handOver}
          giveLogin={props.giveLogin}
        />
      </section>
    ) : (
      <ChatPane label={words.live.transcript} composer={composer} said={said}>
        {session === undefined ? (
          <TranscriptView
            events={[]}
            fileHref={() => ""}
            empty={
              <EmptyState title={words.live.noSession.title} body={words.live.noSession.body} />
            }
            foot={foot([], undefined)}
          />
        ) : (
          <>
            {session.ended !== null && (
              <p className="sc-field-hint sc-agent-live-lead">{words.live.last}</p>
            )}
            <SessionTranscript
              key={session.id}
              client={client}
              handle={handle}
              session={session}
              agent={agent.person}
              signals={signals ?? []}
              working={session.ended === null && state === "running"}
              foot={({ events, taken }) => foot(events, taken)}
              onEnded={() => {
                sessions.again();
                onChanged();
              }}
            />
          </>
        )}
      </ChatPane>
    );
  if (props.alone === true) {
    return talk;
  }
  return (
    <div className="sc-agent-live">
      <div className="sc-agent-live-main">{talk}</div>
      <aside className="sc-agent-live-side">
        {agent.place?.works === "cloud" && (
          <AgentAwayPanel
            client={client}
            agent={agent}
            handle={handle}
            place={agent.place}
            hosting={hosting}
          />
        )}
        {session !== undefined && (
          <section className="sc-panel" aria-label={words.live.now}>
            <h2 className="sc-section-title">{words.live.now}</h2>
            <AgentSessionList
              sessions={[session]}
              href={(one) => agentHref(handle, "sessions", one.id)}
            />
          </section>
        )}
        {heard && (
          <section className="sc-panel" aria-label={words.controls.title}>
            <h2 className="sc-section-title">{words.controls.title}</h2>
            <AgentControls
              state={state}
              busy={busy}
              onSend={send}
              note={note}
              away={agent.place?.works === "cloud"}
            />
          </section>
        )}
        <section className="sc-panel" aria-label={words.choice.title}>
          <h2 className="sc-section-title">{words.choice.title}</h2>
          <AgentChoice
            runner={agent.runner}
            busy={busy}
            onSet={(choice) =>
              void act(async () => {
                const sent = await client.sendSignal(handle, { kind: "set", set: choice });
                setNote(words.tell.sent(sent.number, wordOf(words.live.signalKinds, sent.kind)));
                onChanged();
              })
            }
          />
        </section>
      </aside>
    </div>
  );
}

/** The agent's sessions, the newest first; or one of them, read whole. */
function AgentSessions(props: {
  readonly client: ConsoleClient;
  readonly handle: string;
  readonly session: string | undefined;
  /** The account, whose picture stands beside what it said. */
  readonly agent: RestAgent["person"];
}) {
  const words = useWords().agents.page;
  const { client, handle, session } = props;
  /** Whether the last read of the sessions before those shown failed. */
  const [unread, setUnread] = useState(false);
  const read = useCallback(
    async (signal: AbortSignal) =>
      session === undefined
        ? {
            list: await client.agentSessions(handle, { limit: RECORD_PAGE_SIZE }, signal),
            one: undefined,
          }
        : { list: undefined, one: await client.agentSession(handle, session, signal) },
    [client, handle, session],
  );
  const found = useRead(keeperOf(client), read, { on: agentName(handle) });
  // The last page that was read says what is left (ADR-0275).
  const { run, more } = useRun<RestAgentSession, RestAgentSessions>(found.value?.list);
  if (found.value === undefined) {
    return found.failed === undefined ? (
      <div className="sc-loading">
        <Spinner label={words.loading} />
      </div>
    ) : (
      <Callout tone="danger">{words.live.couldNotLoad}</Callout>
    );
  }
  if (found.value.one !== undefined) {
    return (
      <>
        <nav className="sc-doc-crumbs sc-agent-crumbs" aria-label={words.sessions.title}>
          <a href={agentHref(handle, "sessions")}>{words.sessions.back}</a>
        </nav>
        <div className="sc-panel sc-agent-session-panel">
          <AgentSessionList
            sessions={[found.value.one]}
            href={() => agentHref(handle, "sessions", session)}
          />
        </div>
        <SessionTranscript
          key={found.value.one.id}
          client={client}
          handle={handle}
          session={found.value.one}
          agent={props.agent}
          onEnded={found.again}
        />
      </>
    );
  }
  const all = run?.items ?? [];
  const lastPage = run?.last;
  // A page before a moment counts what is from there on: what is left is past its own rows.
  const rest =
    lastPage === undefined
      ? 0
      : restOf({ total: lastPage.total, more: lastPage.more, held: lastPage.items.length });
  const earlier = () => {
    const before = all.at(-1)?.startedAt;
    setUnread(false);
    void client
      .agentSessions(handle, { before, limit: RECORD_PAGE_SIZE })
      .then(more)
      // A read that failed is said and ends nothing: the sessions before are there to ask for again.
      .catch(() => setUnread(true));
  };
  return (
    <>
      {all.length === 0 ? (
        <EmptyState title={words.sessions.empty.title} body={words.sessions.empty.body} />
      ) : (
        <div className="sc-panel sc-agent-session-panel">
          <AgentSessionList sessions={all} href={(one) => agentHref(handle, "sessions", one.id)} />
          <AgentSessionsMore
            more={rest === undefined || rest > 0}
            rest={rest}
            failed={unread}
            onMore={earlier}
          />
        </div>
      )}
    </>
  );
}

/**
 * Where the account's turns went over a stretch, and how large its conversation is (ADR-0233,
 * ADR-0236): read when the view opens and when another stretch is chosen, the console's pages
 * of turns one after the other from the stretch's start. The figures of a stretch stand until
 * those of the one chosen after it are read.
 */
function AgentTurns(props: {
  readonly client: ConsoleClient;
  readonly handle: string;
  /** Whether the reader administers the workspace, and reads 30 days back where anyone else reads a week. */
  readonly administrator: boolean;
  /** Whether the head of the page shows the account's usage. */
  readonly usageShown: boolean;
  /** The account as the head of the page has it: what goes on now is counted up to now. */
  readonly agent: RestAgent;
}) {
  const words = useWords().agents.page.turns;
  const { client, handle } = props;
  const [period, setPeriod] = useState<TurnPeriod>("week");
  const read = useCallback(
    async (signal: AbortSignal) => {
      const now = new Date();
      const asked = periodStart(period, now).toISOString();
      const turns = await readTurnsSince(
        (query) => client.agentTurns(handle, query, signal),
        asked,
        MAX_TURNS_PAGE_LIMIT,
      );
      return { period, now, asked, turns };
    },
    [client, handle, period],
  );
  const found = useRead(keeperOf(client), read);
  const value = found.value?.period === period ? found.value : undefined;
  return (
    <div className="sc-agent-turns">
      <TurnPeriodPicker
        period={period}
        periods={turnPeriodsFor(props.administrator)}
        onPeriod={setPeriod}
      />
      {value !== undefined ? (
        <AgentTurnsView
          key={period}
          read={value.turns}
          period={period}
          now={value.now}
          asked={value.asked}
          usageShown={props.usageShown}
          work={shownWork(props.agent)}
        />
      ) : found.failed === undefined ? (
        <div className="sc-loading">
          <Spinner label={words.loading} />
        </div>
      ) : (
        <Callout tone="danger">{words.couldNotLoad}</Callout>
      )}
    </div>
  );
}

/**
 * The account's record of its secret store (ADR-0087), under its secrets: the last lines, read
 * when the page opens and again when a secret was put in or removed here, and the ones before
 * them on asking. The console answers the record to the account's supervisors, who are the
 * ones this view is shown to.
 */
function AgentSecretRecord(props: {
  readonly client: ConsoleClient;
  readonly handle: string;
  /** Counts what was done to the store on this page: the record is read again with each. */
  readonly turn: number;
}) {
  const words = useWords().agents.page.settings.record;
  const { client, handle, turn } = props;
  const [earlier, setEarlier] = useState<{
    readonly items: readonly RestAgentSecretAccess[];
    readonly more: boolean;
    /** What is left past the last page read, as the console counts it (ADR-0275). */
    readonly rest: number | undefined;
  }>();
  const [reading, setReading] = useState(false);
  /** Whether the last read of the lines before those shown failed. */
  const [unread, setUnread] = useState(false);
  const read = useCallback(
    (signal: AbortSignal) =>
      client.agentSecretAccesses(handle, { limit: RECORD_PAGE_SIZE }, signal),
    [client, handle],
  );
  const found = useRead(keeperOf(client), read);
  const again = found.again;
  // What was read back before stands for a record that has since grown: it is read anew.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `turn` is the trigger
  useEffect(() => {
    if (turn > 0) {
      setEarlier(undefined);
      setUnread(false);
      again();
    }
  }, [turn]);
  const lines = [...(found.value?.items ?? []), ...(earlier?.items ?? [])];
  const more = earlier?.more ?? found.value?.more ?? false;
  const rest =
    earlier === undefined
      ? found.value === undefined
        ? 0
        : restOf({
            total: found.value.total,
            more: found.value.more,
            held: found.value.items.length,
          })
      : earlier.rest;
  const readEarlier = () => {
    const before = lines.at(-1)?.id;
    if (before === undefined || reading) {
      return;
    }
    setReading(true);
    setUnread(false);
    void client
      .agentSecretAccesses(handle, { before, limit: RECORD_PAGE_SIZE })
      .then((page) =>
        setEarlier((current) => ({
          items: [...(current?.items ?? []), ...page.items],
          more: page.more,
          // A page before a line counts what is from there on: what is left is past its rows.
          rest: restOf({ total: page.total, more: page.more, held: page.items.length }),
        })),
      )
      // A read that failed is said and ends nothing: the lines before are there to ask for again.
      .catch(() => setUnread(true))
      .finally(() => setReading(false));
  };
  return (
    <section className="sc-panel" aria-label={words.title}>
      <h2 className="sc-section-title">{words.title}</h2>
      {found.value === undefined ? (
        found.failed === undefined ? (
          <Spinner label={words.loading} />
        ) : (
          <p className="sc-field-hint">{words.couldNotLoad}</p>
        )
      ) : (
        <AgentSecretAccessList
          accesses={lines}
          more={more}
          rest={rest}
          busy={reading}
          failed={unread}
          onMore={readEarlier}
        />
      )}
    </section>
  );
}

/**
 * The sign-ins approved for the account (ADR-0331), with the way to take one back; and over
 * them, where the page was opened by the account's own link, what it asks to be approved.
 * Nothing is approved by opening the link: a press here is, and what is sent is what is shown.
 */
function AgentApprovals(props: {
  readonly client: ConsoleClient;
  readonly agent: RestAgent;
  readonly handle: string;
  readonly asked: SecretApprovalAsked | "unread" | undefined;
  /** The account's secrets as the page read them; nothing until it has. */
  readonly secrets: readonly RestAgentSecret[] | undefined;
  /** Whether they could not be read: nothing is approved then. */
  readonly unread: boolean;
  /** Told of an approval given or taken back, which the record under it has a line of. */
  readonly onStored: () => void;
}) {
  const words = useWords().agents.page.settings.approvals;
  const { client, handle, asked, secrets, onStored } = props;
  const { busy, error, act } = useAction();
  const read = useCallback(
    (signal: AbortSignal) => client.agentSecretApprovals(handle, signal),
    [client, handle],
  );
  const found = useRead(keeperOf(client), read);
  const listed = found.value?.items;
  /** The approval given here, with the list it was given over, until it is taken back. */
  const [given, setGiven] = useState<{
    readonly approval: RestAgentSecretApproval;
    readonly over: readonly RestAgentSecretApproval[] | undefined;
  }>();
  // What was approved here stands at once; once the list is read again, that says what stands.
  const approvals =
    listed !== undefined && given !== undefined && given.over === listed
      ? [given.approval, ...listed]
      : listed;
  const approve = (pair: SecretApprovalAsked) =>
    void act(async () => {
      setGiven({ approval: await client.approveAgentSecret(handle, pair), over: listed });
      found.again();
      onStored();
    });
  const revoke = (one: RestAgentSecretApproval) =>
    void act(async () => {
      await client.revokeAgentSecret(handle, one.id);
      setGiven((current) => (current?.approval.id === one.id ? undefined : current));
      found.again();
      onStored();
    });
  const reading =
    found.failed !== undefined || props.unread ? (
      <p className="sc-field-hint">{words.couldNotLoad}</p>
    ) : (
      <Spinner label={words.loading} />
    );
  return (
    <>
      {error !== undefined && <Callout tone="danger">{error}</Callout>}
      {asked !== undefined &&
        (approvals === undefined || secrets === undefined ? (
          <section className="sc-panel" aria-label={words.title}>
            <h2 className="sc-section-title">{words.title}</h2>
            {reading}
          </section>
        ) : (
          <AgentApproval
            account={personName(props.agent.person)}
            asked={asked}
            secrets={secrets}
            approvals={approvals}
            justNow={given !== undefined}
            busy={busy}
            onApprove={() => {
              if (asked !== "unread") {
                approve(asked);
              }
            }}
          />
        ))}
      <section className="sc-panel" aria-label={words.list}>
        <h2 className="sc-section-title">{words.list}</h2>
        {approvals === undefined ? (
          reading
        ) : (
          <AgentApprovalList approvals={approvals} busy={busy} onRevoke={revoke} />
        )}
      </section>
    </>
  );
}

/** How many offers that no longer wait a member is shown of their own, beside those that wait. */
const OFFERS_SHOWN_AFTER = 3;

/**
 * Under an agent's plate, for whoever sees the account and supervises it not (ADR-0169): the
 * way to offer it a secret, and how their own offers stand. For the account itself, what it was
 * offered that waits, which it takes or leaves with its command.
 */
function AgentOffers(props: {
  readonly client: ConsoleClient;
  readonly agent: RestAgent;
  readonly handle: string;
  /** Whether the page is the account's own. */
  readonly own: boolean;
}) {
  const words = useWords().agents.page.offers;
  const { client, agent, handle, own } = props;
  const { busy, error, act } = useAction();
  const read = useCallback(
    (signal: AbortSignal) =>
      own ? client.secretOffers(signal) : client.agentSecretOffers(handle, signal),
    [client, handle, own],
  );
  const found = useRead(keeperOf(client), read);
  const all = found.value?.items ?? [];
  const waiting = all.filter((offer) => offer.state === "waiting");
  const shown = own
    ? waiting
    : [
        ...waiting,
        ...all.filter((offer) => offer.state !== "waiting").slice(0, OFFERS_SHOWN_AFTER),
      ];
  if (own && shown.length === 0) {
    return null;
  }
  return (
    <section className="sc-panel" aria-label={own ? words.title : words.offerTitle}>
      <h2 className="sc-section-title">{own ? words.title : words.offerTitle}</h2>
      {error !== undefined && <Callout tone="danger">{error}</Callout>}
      {shown.length > 0 && <AgentSecretOfferList offers={shown} />}
      {own ? (
        <p className="sc-field-hint">
          {words.own(typeof window === "undefined" ? "" : window.location.origin)}
        </p>
      ) : (
        <AgentSecretOfferForm
          account={personName(agent.person)}
          busy={busy}
          // Answered with whether the console took it: the form keeps what was typed where not.
          onOffer={(offer) =>
            act(async () => {
              await client.offerAgentSecret(handle, {
                name: offer.name,
                value: offer.value,
                ...(offer.note === undefined ? {} : { note: offer.note }),
                ...(offer.expiresOn === undefined ? {} : { expiresOn: offer.expiresOn }),
              });
              found.again();
            })
          }
        />
      )}
    </section>
  );
}

/**
 * Where the account listens at a messenger by its own word (ADR-0190), read by its supervisors
 * and by the account itself, and changed nowhere on the page (ADR-0209).
 */
function AgentListens(props: {
  readonly client: ConsoleClient;
  readonly handle: string;
  /** The services of the workspace, by which a place at one of its messengers is opened there. */
  readonly services: RestWorkspaceServices | undefined;
}) {
  const words = useWords().agents.page.settings.listens;
  const { client, handle } = props;
  const read = useCallback(
    (signal: AbortSignal) => client.listens(handle, signal),
    [client, handle],
  );
  const found = useRead(keeperOf(client), read);
  return (
    <section className="sc-panel" aria-label={words.title}>
      <h2 className="sc-section-title">{words.title}</h2>
      <AgentListenList
        listens={found.value?.items}
        writers={found.value?.writers}
        failed={found.failed !== undefined}
        services={props.services}
      />
    </section>
  );
}

/**
 * What the account wakes itself for again and again (ADR-0397), read by its supervisors, who may
 * take one away: the account keeps each itself, by its own command.
 */
function AgentWakes(props: { readonly client: ConsoleClient; readonly handle: string }) {
  const words = useWords().agents.page.settings.wakes;
  const { client, handle } = props;
  const { busy, error, act } = useAction();
  const read = useCallback(
    (signal: AbortSignal) => client.ownWakes(handle, signal),
    [client, handle],
  );
  const found = useRead(keeperOf(client), read, { on: agentName(handle) });
  return (
    <section className="sc-panel" aria-label={words.title}>
      <h2 className="sc-section-title">{words.title}</h2>
      {error !== undefined && <Callout tone="danger">{error}</Callout>}
      <AgentWakeList
        wakes={found.value?.items}
        failed={found.failed !== undefined}
        busy={busy}
        onRemove={(key) =>
          void act(async () => {
            // One that is gone already is gone from the list too.
            await client.cancelOwnWake(key, handle).finally(found.again);
          })
        }
      />
    </section>
  );
}

/**
 * How the account runs, as the console keeps it (ADR-0385): read and changed by whoever
 * supervises it and by the account itself, each for the settings that are theirs to say.
 */
function AgentRuns(props: {
  readonly client: ConsoleClient;
  readonly handle: string;
  readonly who: "account" | "supervisor";
  /** The account's own id, and the members who may be named to answer for what it costs. */
  readonly account: string;
  readonly people: readonly RestPerson[] | undefined;
  /** Whom the account reports to, who answers that without being named; `null` where whoever reads this is not shown them. */
  readonly manager: RestPerson | null;
}) {
  const words = useWords().agents.page.settings.runs;
  const { client, handle } = props;
  const { busy, error, act } = useAction();
  const read = useCallback(
    (signal: AbortSignal) => client.agentSettings(handle, signal),
    [client, handle],
  );
  const found = useRead(keeperOf(client), read, { on: agentName(handle) });
  const kept = found.value;
  // How it stands at the console (ADR-0380). Where that cannot be read, the page offers no more
  // than it did before there was such a place.
  const readHosting = useCallback(
    (signal: AbortSignal) => client.agentHosting(handle, signal),
    [client, handle],
  );
  const hosting = useRead(keeperOf(client), readHosting, { on: agentName(handle) });
  return (
    <section className="sc-panel" aria-label={words.title}>
      <h2 className="sc-section-title">{words.title}</h2>
      {error !== undefined && <Callout tone="danger">{error}</Callout>}
      {props.who === "supervisor" &&
        (hosting.value?.up === true || hosting.value?.hosted === true) && (
          <p className="sc-agent-cloud-way">
            <a href={agentHref(handle, "cloud")}>{words.steps}</a>
          </p>
        )}
      {kept === undefined ? (
        found.failed !== undefined && <p className="sc-field-hint">{words.couldNotLoad}</p>
      ) : (
        <AgentRunSettings
          settings={kept.settings}
          moved={kept.moved}
          notRead={kept.notRead}
          hosting={hosting.value}
          who={props.who}
          costMembers={kept.costMembers}
          people={props.people}
          account={props.account}
          manager={props.manager}
          busy={busy}
          onSave={(settings) =>
            void act(async () => {
              // The keys that were changed, each whole: refused where the settings were said
              // anew since this page read them, which it then shows as they are. What this page
              // did not read of them stays, though its console may know it.
              await client.setAgentSettings(handle, settingsSaid(kept, settings)).finally(() => {
                found.again();
                hosting.again();
              });
            })
          }
        />
      )}
    </section>
  );
}

/**
 * What the account's link asks to be changed of its settings, over everything else of them, and
 * the press that saves it. It is laid on the settings as they stand, read again where somebody
 * changed them meanwhile, and what is sent is what is shown.
 */
function AgentAsked(props: {
  readonly client: ConsoleClient;
  readonly agent: RestAgent;
  readonly handle: string;
  readonly asked: readonly SettingSaid[] | "unread";
  readonly people: readonly RestPerson[] | undefined;
}) {
  const words = useWords().agents.page.settings.runs;
  const { client, agent, handle, people } = props;
  const { busy, error, act } = useAction();
  const [saved, setSaved] = useState(false);
  const read = useCallback(
    (signal: AbortSignal) => client.agentSettings(handle, signal),
    [client, handle],
  );
  const found = useRead(keeperOf(client), read, { on: agentName(handle) });
  const kept = found.value;
  return (
    <div className="sc-agent-approvals">
      {error !== undefined && <Callout tone="danger">{error}</Callout>}
      {kept === undefined || people === undefined ? (
        <section className="sc-panel" aria-label={words.asked.title}>
          <h2 className="sc-section-title">{words.asked.title}</h2>
          {found.failed === undefined ? (
            <Spinner label={words.asked.title} />
          ) : (
            <p className="sc-field-hint">{words.couldNotLoad}</p>
          )}
        </section>
      ) : (
        <AgentSettingsAsked
          name={personName(agent.person)}
          account={agent.person.id}
          asked={props.asked}
          kept={kept}
          people={people}
          justNow={saved}
          busy={busy}
          onSave={(change) =>
            void act(async () => {
              await client
                .setAgentSettings(handle, settingsSaid(kept, change))
                .finally(found.again);
              setSaved(true);
            })
          }
        />
      )}
    </div>
  );
}

/**
 * The sign-in of its product, for an account that runs at the console (ADR-0387), linked there
 * by whoever supervises it. Nothing where the account runs on a machine and none is linked.
 */
function AgentProductSignIns(props: { readonly client: ConsoleClient; readonly handle: string }) {
  const words = useWords().agents.page.settings.signIn;
  const { client, handle } = props;
  const on = agentName(handle);
  const readSettings = useCallback(
    (signal: AbortSignal) => client.agentSettings(handle, signal),
    [client, handle],
  );
  const settings = useRead(keeperOf(client), readSettings, { on });
  const readHosting = useCallback(
    (signal: AbortSignal) => client.agentHosting(handle, signal),
    [client, handle],
  );
  const hosting = useRead(keeperOf(client), readHosting, { on });
  const read = useCallback(
    (signal: AbortSignal) => client.productSignIns(handle, signal),
    [client, handle],
  );
  const found = useRead(keeperOf(client), read, { on });
  const kept = settings.value?.settings;
  const signIns = found.value;
  if (
    kept === undefined ||
    signIns === undefined ||
    (kept.runs !== "hosted" && signIns.items.length === 0)
  ) {
    return null;
  }
  return (
    <section className="sc-panel" aria-label={words.title}>
      <h2 className="sc-section-title">{words.title}</h2>
      <KeptProductSignIn
        client={client}
        handle={handle}
        signIns={signIns}
        driver={kept.driver ?? ""}
        links={signIns.changes && kept.runs === "hosted" && hosting.value?.up === true}
        unlinks={signIns.changes}
        onChanged={found.again}
      />
    </section>
  );
}

/**
 * Where its product works away from every machine, and its command is signed in there
 * (ADR-0390). Nothing where its product works on its runner's machine and none was made.
 */
function AgentEnvironmentsPanel(props: {
  readonly client: ConsoleClient;
  readonly handle: string;
}) {
  const words = useWords().agents.page.settings.environments;
  const { client, handle } = props;
  const on = agentName(handle);
  const readSettings = useCallback(
    (signal: AbortSignal) => client.agentSettings(handle, signal),
    [client, handle],
  );
  const settings = useRead(keeperOf(client), readSettings, { on });
  const read = useCallback(
    (signal: AbortSignal) => client.agentEnvironments(handle, signal),
    [client, handle],
  );
  const found = useRead(keeperOf(client), read, { on });
  const items = found.value?.items;
  if (
    items === undefined ||
    (items.length === 0 && !runsWithoutMachine(settings.value?.settings.driver ?? ""))
  ) {
    return null;
  }
  return (
    <section className="sc-panel" aria-label={words.title}>
      <h2 className="sc-section-title">{words.title}</h2>
      <KeptEnvironments
        client={client}
        handle={handle}
        environments={items}
        changes={found.value?.changes === true}
        onChanged={found.again}
      />
    </section>
  );
}

/** What is kept of the agent: its runner, where it is signed in and where it listens, what it runs with, its secrets by name, its persona. */
function AgentSettings(props: {
  readonly client: ConsoleClient;
  readonly agent: RestAgent;
  readonly handle: string;
  /** Whether the console is held through a token, which reads no sign-in. */
  readonly viaToken: boolean;
  /** What the provider the account signs in through is called. */
  readonly provider: string;
  readonly services: RestWorkspaceServices | undefined;
  readonly people: readonly RestPerson[] | undefined;
  readonly handOver: HandOver;
  readonly giveLogin: ReactNode;
  /** What the address asks to be approved (ADR-0331). */
  readonly approval: SecretApprovalAsked | "unread" | undefined;
  /** What it asks to be changed of the settings (ADR-0418). */
  readonly change: readonly SettingSaid[] | "unread" | undefined;
  readonly onChanged: () => void;
}) {
  const words = useWords();
  const page = words.agents.page;
  const { client, agent, handle, viaToken, onChanged } = props;
  const { busy, error, act } = useAction();
  const readSecrets = useCallback(
    (signal: AbortSignal) => client.agentSecrets(handle, signal),
    [client, handle],
  );
  const secrets = useRead(keeperOf(client), readSecrets);
  /** Counts what this page did to the store, for the record under it to be read again. */
  const [stored, setStored] = useState(0);
  const readOffers = useCallback(
    (signal: AbortSignal) => client.agentSecretOffers(handle, signal),
    [client, handle],
  );
  const offers = useRead(keeperOf(client), readOffers);
  /** What members offered the account that it has neither taken nor left (ADR-0169). */
  const offered = (offers.value?.items ?? []).filter((offer) => offer.state === "waiting");
  const readSignIns = useCallback(
    (signal: AbortSignal) =>
      viaToken ? Promise.resolve(undefined) : client.agentSignIns(handle, signal),
    [client, handle, viaToken],
  );
  const signIns = useRead(keeperOf(client), readSignIns, { on: agentName(handle) });
  const persona = { name: agent.person.name ?? "", title: agent.person.title ?? "" };
  const personaForm = useChanging(persona);
  const { name, title } = personaForm.here;
  const hours = { dayStart: agent.hours?.dayStart ?? "", dayEnd: agent.hours?.dayEnd ?? "" };
  const hoursForm = useChanging(hours);
  const { dayStart, dayEnd } = hoursForm.here;
  const hoursChanged = hoursForm.laidOn(hours);
  const hoursUnchanged = Object.keys(hoursChanged).length === 0;
  const saveHours = (event: FormEvent) => {
    event.preventDefault();
    void act(async () => {
      // The one of the two that was changed: an empty field is no hour.
      await client.updateAgent(
        handle,
        Object.fromEntries(
          Object.entries(hoursChanged).map(([hour, at]) => [hour, at === "" ? null : at]),
        ),
      );
      onChanged();
    });
  };
  const kept: readonly RestAgentSecret[] = secrets.value?.items ?? [];
  const where: readonly RestSession[] = signIns.value?.items ?? [];
  const unchanged = name.trim() === persona.name && title.trim() === persona.title;
  const savePersona = (event: FormEvent) => {
    event.preventDefault();
    // As they are sent, so that they are no change any more once they stand.
    personaForm.change({ name: name.trim(), title: title.trim() });
    void act(async () => {
      await client.updateAgent(handle, {
        ...(name.trim() === persona.name ? {} : { name: name.trim() }),
        ...(title.trim() === persona.title ? {} : { title: title.trim() || null }),
      });
      onChanged();
    });
  };
  const approvals = (
    <AgentApprovals
      // Another link is another question: what was approved by the one before is not said of it.
      key={JSON.stringify(props.approval ?? null)}
      client={client}
      agent={agent}
      handle={handle}
      asked={props.approval}
      secrets={secrets.value?.items}
      unread={secrets.failed !== undefined}
      onStored={() => setStored((count) => count + 1)}
    />
  );
  // Two columns where there is room: who the agent is, when it works and where it is signed in at
  // the left, how it runs and what it holds at the right; one column, in that order, where not.
  return (
    <div className="sc-agent-settings">
      {error !== undefined && <Callout tone="danger">{error}</Callout>}
      {/* What the agent's link asks stands first, over the list it is taken back in. */}
      {props.approval !== undefined && <div className="sc-agent-approvals">{approvals}</div>}
      {props.change !== undefined && (
        <AgentAsked
          // Another link is another change: what was saved by the one before is not said of it.
          key={JSON.stringify(props.change)}
          client={client}
          agent={agent}
          handle={handle}
          asked={props.change}
          people={props.people}
        />
      )}
      <div className="sc-agent-settings-column">
        <section className="sc-panel" aria-label={page.settings.persona.title}>
          <h2 className="sc-section-title">{page.settings.persona.title}</h2>
          <AgentPictureSave person={agent.person} busy={busy} />
          <dl className="sc-person-facts sc-agent-runner-facts">
            <div className="sc-person-fact">
              <dt>{words.agents.accounts.login}</dt>
              <dd>
                {hasLogin(agent.person.login)
                  ? `${agent.person.login} · ${props.provider}`
                  : words.agents.accounts.noLogin}
              </dd>
            </div>
          </dl>
          <form className="sc-agent-persona" onSubmit={savePersona}>
            <label className="sc-field">
              <span className="sc-field-label">{page.settings.persona.name}</span>
              <input
                className="sc-input"
                value={name}
                onChange={(event) => personaForm.change({ name: event.target.value })}
              />
            </label>
            <label className="sc-field">
              <span className="sc-field-label">{page.settings.persona.role}</span>
              <input
                className="sc-input"
                value={title}
                onChange={(event) => personaForm.change({ title: event.target.value })}
              />
            </label>
            <Button type="submit" disabled={busy || unchanged || name.trim().length === 0}>
              {page.settings.persona.save}
            </Button>
          </form>
        </section>
        <section className="sc-panel" aria-label={page.settings.hours.title}>
          <h2 className="sc-section-title">{page.settings.hours.title}</h2>
          <form className="sc-agent-persona" onSubmit={saveHours}>
            <label className="sc-field">
              <span className="sc-field-label">{page.settings.hours.start}</span>
              <input
                className="sc-input"
                type="time"
                value={dayStart}
                onChange={(event) => hoursForm.change({ dayStart: event.target.value })}
              />
            </label>
            <label className="sc-field">
              <span className="sc-field-label">{page.settings.hours.end}</span>
              <input
                className="sc-input"
                type="time"
                value={dayEnd}
                onChange={(event) => hoursForm.change({ dayEnd: event.target.value })}
              />
            </label>
            <Button type="submit" disabled={busy || hoursUnchanged}>
              {page.settings.hours.save}
            </Button>
          </form>
          <p className="sc-field-hint">{page.settings.hours.intro}</p>
        </section>
        <AgentWakes client={client} handle={handle} />
        <section className="sc-panel" aria-label={page.settings.elsewhere.title}>
          <h2 className="sc-section-title">{page.settings.elsewhere.title}</h2>
          <AgentElsewhereList
            accounts={agent.accounts}
            busy={busy}
            // Answered with whether the console took it: the form keeps what was typed where not.
            onRecord={(service, called) =>
              act(async () => {
                await client.updateAgent(handle, { accounts: { [service]: called } });
                onChanged();
              })
            }
            onRemove={(service) =>
              void act(async () => {
                await client.updateAgent(handle, { accounts: { [service]: null } });
                onChanged();
              })
            }
          />
        </section>
        <section className="sc-panel" aria-label={page.settings.signIns.title}>
          <h2 className="sc-section-title">{page.settings.signIns.title}</h2>
          {viaToken || signIns.failed !== undefined ? (
            <p className="sc-field-hint">{page.settings.signIns.couldNotLoad}</p>
          ) : where.length === 0 ? (
            <p className="sc-field-hint">{page.settings.signIns.empty}</p>
          ) : (
            <ul className="sc-divided sc-agent-secret-list">
              {where.map((one) => (
                <li key={one.id} className="sc-small sc-agent-secret">
                  <span>
                    {one.kind === "command"
                      ? words.sessions.command(one.name ?? "")
                      : one.browser !== null && one.platform !== null
                        ? words.sessions.on(one.browser, one.platform)
                        : (one.browser ?? one.platform ?? words.sessions.unknownBrowser)}
                  </span>
                  <span className="sc-muted">
                    <Time iso={one.lastSeenAt} />
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() =>
                      void act(async () => {
                        await client.endAgentSignIn(handle, one.id);
                        signIns.again();
                      })
                    }
                  >
                    {words.sessions.end}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <AgentListens client={client} handle={handle} services={props.services} />
      </div>
      <div className="sc-agent-settings-column">
        <section className="sc-panel" aria-label={page.settings.runner.title}>
          <h2 className="sc-section-title">{page.settings.runner.title}</h2>
          <AgentRunnerFacts runner={agent.runner} />
          <AgentChoice
            runner={agent.runner}
            busy={busy}
            onSet={(choice) =>
              void act(async () => {
                await client.sendSignal(handle, { kind: "set", set: choice });
                onChanged();
              })
            }
          />
        </section>
        <AgentRuns
          client={client}
          handle={handle}
          who="supervisor"
          account={agent.person.id}
          people={props.people}
          manager={agent.manager}
        />
        <AgentProductSignIns client={client} handle={handle} />
        <AgentEnvironmentsPanel client={client} handle={handle} />
        {/* What the runner measured of its machine, and the jobs it runs by itself, each a
            section of its own where the runner said any (ADR-0298). */}
        {runnerMeasured(agent.runner) && (
          <section className="sc-panel" aria-label={page.settings.runner.use.title}>
            <div className="sc-section-head">
              <h2 className="sc-section-title">{page.settings.runner.use.title}</h2>
              <AgentMachineUseAt runner={agent.runner} />
            </div>
            <AgentMachineUse runner={agent.runner} />
          </section>
        )}
        {(agent.runner?.jobs?.length ?? 0) > 0 && (
          <section className="sc-panel" aria-label={page.settings.runner.jobsTitle}>
            <h2 className="sc-section-title">{page.settings.runner.jobsTitle}</h2>
            <AgentJobList runner={agent.runner} />
          </section>
        )}
        <section className="sc-panel" aria-label={page.settings.machine.title}>
          <h2 className="sc-section-title">
            {agent.state === null ? page.start.title : page.settings.machine.title}
          </h2>
          <AgentStart
            client={client}
            agent={agent}
            handle={handle}
            viaToken={viaToken}
            provider={props.provider}
            handOver={props.handOver}
            amongSettings
            giveLogin={props.giveLogin}
          />
        </section>
        <section className="sc-panel" aria-label={page.settings.secrets.title}>
          <h2 className="sc-section-title">{page.settings.secrets.title}</h2>
          <AgentSecretList
            secrets={kept}
            busy={busy}
            // Answered with whether the console took it: the fields keep what was typed where not.
            onSeed={(secret, value, expiresOn) =>
              act(async () => {
                await client.seedAgentSecret(handle, secret, {
                  value,
                  ...(expiresOn === undefined ? {} : { expiresOn }),
                });
                secrets.again();
                setStored((count) => count + 1);
              })
            }
            onRemove={(secret) =>
              void act(async () => {
                await client.removeAgentSecret(handle, secret);
                secrets.again();
                setStored((count) => count + 1);
              })
            }
          />
        </section>
        {props.approval === undefined && approvals}
        <AgentSecretRecord client={client} handle={handle} turn={stored} />
        {offered.length > 0 && (
          <section className="sc-panel" aria-label={page.offers.title}>
            <h2 className="sc-section-title">{page.offers.title}</h2>
            <AgentSecretOfferList offers={offered} />
            <p className="sc-field-hint">{page.offers.waits(personName(agent.person))}</p>
          </section>
        )}
      </div>
    </div>
  );
}

export interface AgentPageProps {
  readonly handle: string;
  readonly tab: AgentTab;
  readonly session: string | undefined;
  readonly client: ConsoleClient;
  /** Whether the console is held through a token: such a console reads no sign-in. */
  readonly viaToken: boolean;
  /** The providers people sign in through here, by which an account's login is said to be at one. */
  readonly providers?: readonly RestProvider[] | undefined;
  /** The services of the workspace, by which a place at one of its messengers is opened there. */
  readonly services?: RestWorkspaceServices | undefined;
  /** The workspace, by which an account's desk and its login are called (ADR-0393). */
  readonly workspace?: RestWorkspace | undefined;
  /** The agent's plate, which the console draws as it draws a person's. */
  readonly work: (agent: RestAgent) => ReactNode;
  /** The member who looks at the page, by their id: the account itself is offered no secret of its own. */
  readonly me?: string | undefined;
  /** Whether that member administers the workspace: they read an account's turns 30 days back (ADR-0230). */
  readonly administrator?: boolean | undefined;
  /**
   * The agent accounts and the people as the console keeps them, by which the setup of an
   * account is offered to the agent accounts that can take it (ADR-0336). Left out, to none.
   */
  readonly agents?: readonly RestAgent[] | undefined;
  readonly people?: readonly RestPerson[] | undefined;
  /** What the address asks to be approved, on the settings (ADR-0331). */
  readonly approval?: SecretApprovalAsked | "unread" | undefined;
  /** What the address asks to be changed of the account's settings, on them too (ADR-0418). */
  readonly change?: readonly SettingSaid[] | "unread" | undefined;
}

/**
 * What a view of an agent's page shows to whoever opens it: its work to anyone who sees the
 * account, and the rest, what it is doing, its sessions and what is kept of it, its picture and
 * the names of its secrets among them, to its supervisors alone. Whoever only sees the account
 * and opens its page, from the people's list say, is shown its work, which is theirs to read;
 * a view named in an address that is not theirs to open says so.
 */
export function agentViewOf(tab: AgentTab, supervised: boolean): AgentTab | "closed" {
  if (supervised || tab === "work") {
    return tab;
  }
  return tab === "live" ? "work" : "closed";
}

/** What stands in the page's place where the account is not there, or could not be read. */
export function AgentUnread(props: { readonly failure: unknown }) {
  const all = useWords();
  const words = all.agents.page;
  const gone = saysGone(props.failure);
  return (
    <EmptyState
      title={gone ? words.notFound.title : words.live.couldNotLoad}
      body={gone ? words.notFound.body : undefined}
      action={<LinkButton href={PATHS.agents}>{all.nav.agents}</LinkButton>}
    />
  );
}

export function AgentPage(props: AgentPageProps) {
  const all = useWords();
  const words = all.agents.page;
  const { handle, tab, client } = props;
  const read = useCallback((signal: AbortSignal) => client.agent(handle, signal), [client, handle]);
  // With every beat too: when its runner was last heard from is named by nobody.
  const found = useRead(keeperOf(client), read, { on: agentName(handle), again: "often" });
  const pressedAs = `${props.me ?? ""}:${handle}`;
  const [pressed, setPressed] = useState(() => handedOverOf(client).get(pressedAs));
  const giving = useAction();
  const agent = found.value;
  if (agent === undefined) {
    if (found.failed === undefined) {
      return (
        <div className="sc-loading">
          <Spinner label={words.loading} />
        </div>
      );
    }
    return <AgentUnread failure={found.failed} />;
  }
  const { person } = agent;
  const labels: Readonly<Record<ShownTab, string>> = words.tabs;
  const provider = providerOf(person.login, props.providers ?? []);
  const view = agentViewOf(tab, agent.supervised);
  const handOver: HandOver = {
    to: handOverTo(person, props.agents ?? [], props.people ?? []),
    pressed,
    onPressed: (now) => {
      handedOverOf(client).set(pressedAs, now);
      setPressed(now);
    },
  };
  // An account made for the cloud has no login (ADR-0393): an administrator gives it one, once.
  const giveLogin = !hasLogin(person.login) && props.administrator === true && (
    <>
      {giving.error !== undefined && <Callout tone="danger">{giving.error}</Callout>}
      <AgentLoginForm
        handle={person.handle ?? handle}
        providers={props.providers ?? []}
        workspace={props.workspace}
        busy={giving.busy}
        onGive={(login) =>
          void giving.act(async () => {
            await client.updateAgent(handle, login);
            found.again();
          })
        }
      />
    </>
  );
  // What its product last said of its allowance (ADR-0156), a window whose reset has passed left out.
  const usage = usageStanding(agent.usage, Date.now());
  // Where it works, for whoever reads its runner (ADR-0391).
  const works = placeWords(all.agents.place, agent);
  return (
    <>
      <header className="sc-panel sc-agent-header">
        <div className="sc-agent-head">
          <Avatar person={person} size="xl" />
          <div className="sc-agent-head-who">
            <div className="sc-agent-head-name">
              <h1 className="sc-page-title">{personName(person)}</h1>
              <span className="sc-muted">@{person.handle}</span>
            </div>
            {(person.title ?? "") !== "" && <p className="sc-lead">{person.title}</p>}
            {isBeingSetUp(agent) ? (
              <AgentSettingUp client={client} handle={handle} atSteps={view === "cloud"} />
            ) : (
              <AgentStateBadge state={agent.state} work={agent.work} usage={agent.usage} full />
            )}
          </div>
          <dl className="sc-facts-row sc-agent-head-facts">
            {usage.length > 0 ? (
              <div className="sc-agent-head-usage">
                <dt>{all.agents.accounts.usage}</dt>
                <dd>
                  <AgentUsage usage={usage} said />
                </dd>
              </div>
            ) : (
              // Nobody asks its product of one that works in the cloud (ADR-0391).
              agent.place?.works === "cloud" &&
              !isBeingSetUp(agent) && (
                <div>
                  <dt>{all.agents.accounts.usage}</dt>
                  <dd>{all.common.notKnown}</dd>
                </div>
              )
            )}
            {works !== undefined && (
              <div>
                <dt>{all.agents.place.label}</dt>
                <dd>{works}</dd>
              </div>
            )}
            <div>
              <dt>{all.people.manager}</dt>
              <dd>
                {agent.manager === null ? (
                  <span className="sc-muted">{all.agents.accounts.managerUnseen}</span>
                ) : (
                  <PersonChip person={agent.manager} />
                )}
              </dd>
            </div>
          </dl>
        </div>
      </header>
      {/* Whoever only sees the account reads its plate, and is offered no view they cannot open. */}
      {agent.supervised && (
        <nav className="sc-subtabs sc-agent-views" aria-label={words.tabs.aria}>
          {TABS.map((one) => (
            <a
              key={one}
              className={cx("sc-tab", one === tab && "sc-tab-current")}
              href={agentHref(handle, one)}
              aria-current={one === tab ? "page" : undefined}
            >
              {labels[one]}
            </a>
          ))}
        </nav>
      )}
      {view === "work" ? (
        <>
          {props.work(agent)}
          {/* A supervisor seeds a secret among what is kept of the agent; anyone else offers one. */}
          {!agent.supervised && props.me !== undefined && (
            <AgentOffers
              client={client}
              agent={agent}
              handle={handle}
              own={props.me === person.id}
            />
          )}
        </>
      ) : view === "closed" ? (
        <div className="sc-agent-closed">
          <EmptyState title={words.notSupervised.title} body={words.notSupervised.body} />
          {tab === "settings" && props.approval !== undefined && (
            <Callout tone="info">{words.settings.approvals.supervisors}</Callout>
          )}
          {tab === "settings" && props.change !== undefined && (
            <Callout tone="info">{words.settings.runs.asked.supervisors}</Callout>
          )}
          {/* How it runs and where it listens are the account's own to read too, signed in as
              itself (ADR-0385, ADR-0209). */}
          {tab === "settings" && props.me === person.id && !props.viaToken && (
            <>
              <AgentRuns
                client={client}
                handle={handle}
                who="account"
                account={person.id}
                people={props.people}
                manager={agent.manager}
              />
              <AgentListens client={client} handle={handle} services={props.services} />
            </>
          )}
          {/* The address a supervisor seeds a secret at is the one an agent hands to whoever
              has one for it (ADR-0184): whoever supervises it not offers one there. */}
          {tab === "settings" && props.me !== undefined && (
            <AgentOffers
              client={client}
              agent={agent}
              handle={handle}
              own={props.me === person.id}
            />
          )}
        </div>
      ) : view === "live" ? (
        <AgentLive
          client={client}
          agent={agent}
          handle={handle}
          viaToken={props.viaToken}
          provider={provider}
          handOver={handOver}
          giveLogin={giveLogin}
          onChanged={found.again}
        />
      ) : view === "cloud" ? (
        <section className="sc-panel" aria-label={words.cloud.title}>
          <h2 className="sc-section-title">{words.cloud.title}</h2>
          <AgentCloudPage
            client={client}
            agent={agent}
            handle={handle}
            on={agentName(handle)}
            talk={
              <AgentLive
                client={client}
                agent={agent}
                handle={handle}
                viaToken={props.viaToken}
                provider={provider}
                handOver={handOver}
                giveLogin={giveLogin}
                alone
                onChanged={found.again}
              />
            }
            giveLogin={giveLogin === false ? undefined : giveLogin}
            onChanged={found.again}
          />
        </section>
      ) : view === "turns" ? (
        <AgentTurns
          client={client}
          handle={handle}
          administrator={props.administrator === true}
          usageShown={usage.length > 0}
          agent={agent}
        />
      ) : view === "sessions" ? (
        <AgentSessions
          client={client}
          handle={handle}
          session={props.session}
          agent={agent.person}
        />
      ) : (
        <AgentSettings
          client={client}
          agent={agent}
          handle={handle}
          viaToken={props.viaToken}
          provider={provider}
          services={props.services}
          people={props.people}
          handOver={handOver}
          giveLogin={giveLogin}
          approval={props.approval}
          change={props.change}
          onChanged={found.again}
        />
      )}
    </>
  );
}

/**
 * The agents that report to a person and that someone has to look at, on that person's plate:
 * each with how it stands and the way to its page, so that whoever manages several is told once
 * where to look.
 */
export function AgentsNeedingYou(props: {
  readonly agents: readonly RestAgent[];
  readonly me: string | undefined;
}) {
  const words = useWords().agents.needYou;
  const waiting = props.agents.filter(
    (agent) =>
      agent.manager?.id === props.me && agent.person.status === "active" && needsLook(agent),
  );
  if (props.me === undefined || waiting.length === 0) {
    return null;
  }
  return (
    <section className="sc-panel sc-agents-need-you" aria-label={words.title}>
      <h2 className="sc-section-title">{words.title}</h2>
      <p className="sc-field-hint">{words.intro}</p>
      <ul className="sc-divided sc-agent-secret-list">
        {waiting.map((agent) => (
          <li key={agent.person.id} className="sc-small sc-agent-secret">
            <a className="sc-agent-need-link" href={agentHref(agent.person.handle ?? "")}>
              <Avatar person={agent.person} size="sm" />
              {personName(agent.person)}
            </a>
            <AgentStateBadge state={agent.state} usage={agent.usage} full />
          </li>
        ))}
      </ul>
    </section>
  );
}
