import { afterAll, it as base, beforeAll, expect, vi } from "vitest";
import { ApiError } from "../../client.js";
import { runnerLine } from "../../components/runner-line.js";
import { KOREAN } from "../../i18n/index.js";
import {
  type RestAgentSession,
  type RestAgentSessionInput,
  type RestListens,
  type RestRunnerHeartbeatInput,
  type RestSignal,
  type RestTranscriptEventInput,
  restRunnerHeartbeatInputSchema,
} from "../../schemas.js";
import type { RunnerLine } from "../../vocabulary.js";
import { DEFAULT_RUNNER_CONFIG, type RunnerConfig } from "../config.js";
import {
  createRunner,
  type RunnerClient,
  type RunnerOptions,
  type RunnerState,
} from "../runner.js";
import type {
  Driver,
  DriverEvent,
  DriverMessage,
  StartOptions,
  WakeHost,
  WakeSource,
} from "../types.js";

// The runner against a console and a product that are both the test's: what it asks of the
// one and hands the other, in order. The durations are shortened; nothing waits on a clock the
// test does not let run.

export const WHEN = "2026-11-10T14:02:11.000Z";
export const JANE = {
  id: "0199c4d8-0000-7000-8000-000000000001",
  host: "gh",
  login: "jane",
  name: "Jane",
  avatarUrl: null,
  role: "member",
  status: "active",
  createdAt: WHEN,
} as unknown as NonNullable<RestSignal["by"]>;
/** The agent account the runner is, where a test says which: what it sends itself is its own. */
export const MIRA = {
  ...JANE,
  id: "0199c4d8-0000-7000-8000-000000000002",
  login: "mira",
  name: "Mira",
  kind: "agent",
  handle: "mira",
} as unknown as NonNullable<RestSignal["by"]>;
export const TOKEN = "not-a-real-token-4f9a2c71";

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
export async function until(what: string, predicate: () => boolean, ms = 10_000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!predicate()) {
    if (Date.now() > deadline) {
      throw new Error(`waited in vain for ${what}`);
    }
    await sleep(5);
  }
}

/**
 * Gives the tests of a file one clock of their own in place of the machine's: it stands while there
 * is something to do, and leaps to the next timer where there is nothing. How long something lasts
 * is then what the runner waits by itself, to the millisecond, on a machine however slow, and a
 * wait of minutes takes none. A turn of the event loop takes a millisecond of it: one that took
 * none would let whoever asks for turn after turn hold the clock for ever. For tests that start no
 * process and read no file: the clock runs on while either is waited for.
 */
export function ownClock(): void {
  beforeAll(() => {
    vi.useFakeTimers();
    vi.stubGlobal("setImmediate", (then: (...given: unknown[]) => void, ...given: unknown[]) =>
      setTimeout(then, 1, ...given),
    );
    vi.setTimerTickMode("nextTimerAsync");
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
}

/**
 * A clock that runs as the machine's until the test holds it, and runs on from the moment the
 * test names: what the runner holds back until a moment, a usage limit say, is then decided by
 * the clock alone, however slowly the test runs, and not by how long its pauses last.
 */
export function heldClock() {
  let held: number | undefined;
  let ahead = 0;
  return {
    now: (): number => held ?? Date.now() + ahead,
    /** Stops the clock where it is, or at the moment named, and says where. */
    hold(at?: number): number {
      held = at ?? held ?? Date.now() + ahead;
      return held;
    },
    /** Lets so much time go by at once, held or not, as a machine's clock does over a sleep. */
    pass(ms: number): void {
      if (held === undefined) {
        ahead += ms;
      } else {
        held += ms;
      }
    },
    /** Sets it running again from a moment. */
    runFrom(at: number): void {
      ahead = at - Date.now();
      held = undefined;
    },
  };
}

/** A session of a product the test speaks for. */
export function fakeSession(options: StartOptions, can: { set: boolean }) {
  const sent: DriverMessage[] = [];
  const queue: DriverEvent[] = [];
  let waiting: (() => void) | undefined;
  let closed = false;
  const emit = (...events: DriverEvent[]) => {
    queue.push(...events);
    waiting?.();
  };
  const state = { interrupted: 0, stopped: false, set: [] as object[] };
  return {
    options,
    sent,
    state,
    emit,
    session: {
      send: async (message: DriverMessage) => {
        if (closed) {
          throw new Error("the process takes no more input");
        }
        sent.push(message);
      },
      interrupt: async () => {
        state.interrupted += 1;
      },
      set: async (choice: object) => {
        state.set.push(choice);
        return can.set;
      },
      stop: async () => {
        state.stopped = true;
        emit({ type: "ended", how: "exited" });
      },
      events: (async function* () {
        for (;;) {
          while (queue.length === 0) {
            await new Promise<void>((resolve) => {
              waiting = resolve;
            });
          }
          const event = queue.shift();
          if (event === undefined) {
            continue;
          }
          yield event;
          if (event.type === "ended") {
            closed = true;
            return;
          }
        }
      })(),
    },
  };
}

export function fakeDriver(
  over: {
    set?: boolean;
    /** Whether the product takes a picture; one that does where nothing is said. */
    images?: boolean;
    onStart?: (session: ReturnType<typeof fakeSession>) => void;
    /** What the product offers to choose from; two models and two levels of effort where nothing is said. */
    offers?: { models: readonly string[]; efforts: readonly string[] };
    /** Whether the product goes on with a conversation from one session to the next; one that does where nothing is said. */
    resume?: boolean;
    /** Whether a message the product took stands in its conversation whatever became of the turn; one of which it does where nothing is said. */
    holdsTaken?: boolean;
    /** The version the product says it is when asked, each time it is; the one the driver was tried with where nothing is said. */
    version?: string | (() => string);
    /** Whether the product takes a message within a turn; one that does where nothing is said. */
    steer?: boolean;
    /** The product's sign-in as the runner watches it (ADR-0261); a driver that knows nothing of it where nothing is said. */
    signIn?: Driver["signIn"];
    /** Where the product works, seen from the runner (ADR-0381); beside it where nothing is said. */
    desk?: Driver["desk"];
    /** What the product tells of its tool calls (ADR-0391); each as it is made where nothing is said. */
    tools?: Driver["tools"];
  } = {},
) {
  const sessions: ReturnType<typeof fakeSession>[] = [];
  const driver: Driver = {
    name: "claude",
    product: { name: "Claude Code", tried: ["2.1.0"] },
    can: {
      steer: over.steer ?? true,
      images: over.images ?? true,
      resume: over.resume ?? true,
      set: over.set ?? false,
      holdsTaken: over.holdsTaken ?? true,
    },
    permissions: { modes: ["auto", "dontAsk"], unattended: "auto", least: "dontAsk" },
    signIn: over.signIn,
    desk: over.desk,
    ...(over.tools === undefined ? {} : { tools: over.tools }),
    probe: async () => ({
      version: (typeof over.version === "function" ? over.version() : over.version) ?? "2.1.0",
      models: over.offers?.models ?? ["opus", "sonnet"],
      efforts: over.offers?.efforts ?? ["low", "high"],
    }),
    start(options) {
      const session = fakeSession(options, { set: over.set ?? false });
      sessions.push(session);
      over.onStart?.(session);
      return session.session;
    },
  };
  return { driver, sessions };
}

export type FakeSession = ReturnType<typeof fakeSession>;
export type FakeConsole = ReturnType<typeof fakeConsole>;
export type Made = ReturnType<typeof start>;

/** The id of the session begun `index`th, a UUID however many there are. */
const sessionId = (index: number): string =>
  `0199c4d8-0000-7000-8000-${String(index).padStart(12, "0")}`;

/** A console the test speaks for: what it was told, and what it sends. */
export function fakeConsole() {
  const beats: RestRunnerHeartbeatInput[] = [];
  const begun: RestAgentSessionInput[] = [];
  const ended: string[] = [];
  const streams: number[] = [];
  const kept = new Map<string, RestTranscriptEventInput[]>();
  const uploads: string[] = [];
  const signals: RestSignal[] = [];
  /** What the product's own session reported, as the stream sends each once. */
  const reports: string[] = [];
  /** The wakes the runner raised itself, from a wake source. */
  const raised: {
    source: string;
    key: string;
    text?: string | undefined;
    waits?: boolean | undefined;
  }[] = [];
  /** The wakes the account raised for itself: those of its runner's jobs (ADR-0295). */
  const ownWakes: { key?: string | undefined; text?: string | undefined }[] = [];
  const secrets = new Map<string, string>();
  /** When a secret was set and the day it carries, where a test says; set at one moment and with no day where it says nothing. */
  const secretSaid = new Map<string, { setAt: string; expiresOn: string | null }>();
  const read: string[] = [];
  /** The pictures of signals the runner asked for, as number and id. */
  const fetched: string[] = [];
  const listeners = new Set<() => void>();
  const says = {
    delivered: 0,
    state: undefined as "stopped" | undefined,
    settings: { model: null as string | null, effort: null as string | null },
    /** How many times the account's settings were said anew (ADR-0385); none from a console that keeps none. */
    settingsRevision: undefined as number | undefined,
    /** Whether the console says that the account is another runner's (ADR-0392). */
    elsewhere: false,
    /** What the next sending of a transcript is answered with, once. */
    refuse: undefined as ApiError | undefined,
    /** Whether the console refuses the runner's command as too old, at every heartbeat. */
    tooOld: false,
    sessions: 0,
    /** The ids of files of a signal the console answers no bytes of. */
    lost: new Set<string>(),
    /** The most bytes the console takes in one sending of a transcript, as its body is. */
    bodyLimit: 2 * 1024 * 1024,
    /** Whether the console is away: no transcript reaches it. */
    away: false,
    /** How many sendings of a transcript the console refused as too large. */
    tooLarge: 0,
    /** What the console refuses as more than an hour takes (ADR-0132), while it says so. */
    full: { events: false, sessions: false, wakes: false, ownWakes: false },
    /** How many times each was asked of the console, refused or not. */
    asked: { events: 0, sessions: 0, wakes: 0, ownWakes: 0 },
    /** Words the console refuses a wake of the account's own for, as a secret of its (ADR-0398). */
    holdsBack: undefined as string | undefined,
    /** Where the account listens by its own word (ADR-0190). */
    listens: { revision: 0, items: [] } as RestListens,
  };
  const sessionOf = (id: string, input?: RestAgentSessionInput): RestAgentSession => ({
    id,
    month: "2026-11",
    startedAt: WHEN,
    endedAt: null,
    ended: null,
    product: input?.product ?? {
      driver: "claude",
      name: "Claude Code",
      version: null,
      tried: false,
    },
    model: input?.model ?? null,
    effort: input?.effort ?? null,
    resumed: input?.resumed ?? false,
    machine: input?.machine ?? { name: "m", os: "o", user: "u" },
    events: kept.get(id)?.length ?? 0,
    lastEventAt: null,
    away: false,
    older: null,
  });
  const client: RunnerClient = {
    runnerHeartbeat: async (input) => {
      if (says.tooOld) {
        throw new ApiError(
          426,
          "client.outdated",
          "This command, 0.5.0, is older than this console takes (>=0.5.3 <0.6.0; the console is 0.5.3). Update it to 0.5.3.",
        );
      }
      // As the console does: a heartbeat that is not in its shape is refused whole.
      if (!restRunnerHeartbeatInputSchema.safeParse(input).success) {
        throw new ApiError(400, "request.invalid", "The request is not valid.");
      }
      beats.push(input);
      says.delivered = Math.max(says.delivered, input.delivered);
      return {
        latest: signals.length,
        delivered: says.delivered,
        settings: says.settings,
        state: says.state ?? input.state,
        listens: says.listens.revision,
        ...(says.settingsRevision === undefined ? {} : { settingsRevision: says.settingsRevision }),
        ...(says.elsewhere ? { elsewhere: true as const } : {}),
      };
    },
    // As the console does: where an account listens. The runner reads it and writes none: its
    // client has no way to (ADR-0216).
    listens: async () => says.listens,
    // As the console does: a wake the runner raises is recorded, by nobody, and sent back in order.
    raiseWake: async (input) => {
      says.asked.wakes += 1;
      if (says.full.wakes) {
        throw new ApiError(429, "signal.too_many", "As many wakes as an hour takes.");
      }
      raised.push(input);
      const signal: RestSignal = {
        number: signals.length + 1,
        kind: "wake",
        by: null,
        agent: null,
        plugin: null,
        source: input.source,
        key: input.key,
        text: input.text ?? "",
        set: null,
        attachments: [],
        at: new Date().toISOString(),
        // As the console does: the word is kept with the signal, and sent back with it.
        ...(input.waits === true ? { waits: true } : {}),
      };
      signals.push(signal);
      for (const listener of [...listeners]) {
        listener();
      }
      return signal;
    },
    // As the console does: a wake the account raises for itself is recorded as its own, under
    // its name, and sent back in order (ADR-0145); so is the wake of a job (ADR-0295).
    raiseOwnWake: async (input) => {
      says.asked.ownWakes += 1;
      if (says.holdsBack !== undefined && input.text?.includes(says.holdsBack)) {
        throw new ApiError(409, "secret.in_words", "What was written holds your secret env.");
      }
      if (says.full.ownWakes) {
        throw new ApiError(429, "signal.too_many", "As many wakes as an hour takes.");
      }
      ownWakes.push({ key: input.key, text: input.text });
      const signal: RestSignal = {
        number: signals.length + 1,
        kind: "wake",
        by: MIRA,
        agent: null,
        plugin: null,
        source: "person",
        key: input.key ?? null,
        text: input.text ?? "",
        set: null,
        attachments: [],
        at: new Date().toISOString(),
      };
      signals.push(signal);
      for (const listener of [...listeners]) {
        listener();
      }
      return { signal: { number: signal.number }, kept: null };
    },
    signalStream: (after, abort, heard) => {
      streams.push(after);
      return (async function* () {
        let cursor = after;
        while (!abort.aborted) {
          // As the console does: a report is sent once, to whoever reads the stream.
          for (const report of reports.splice(0)) {
            heard?.(report);
          }
          const next = signals.find((signal) => signal.number > cursor);
          if (next !== undefined) {
            cursor = next.number;
            yield next;
            continue;
          }
          await new Promise<void>((resolve) => {
            const done = () => {
              listeners.delete(done);
              resolve();
            };
            listeners.add(done);
            abort.addEventListener("abort", done, { once: true });
          });
        }
      })();
    },
    beginAgentSession: async (input) => {
      says.asked.sessions += 1;
      if (says.full.sessions) {
        throw new ApiError(429, "transcript.too_many_sessions", "As many sessions as an hour.");
      }
      begun.push(input);
      says.sessions += 1;
      const id = sessionId(says.sessions);
      kept.set(id, []);
      return sessionOf(id, input);
    },
    sendTranscript: async (id, input) => {
      says.asked.events += 1;
      if (says.full.events) {
        throw new ApiError(429, "transcript.too_many", "As many events as an hour takes.");
      }
      if (says.away) {
        throw new ApiError(0, "network", "The server could not be reached.");
      }
      // As the console does: the body is bounded as it is sent, whatever it holds.
      if (Buffer.byteLength(JSON.stringify(input)) > says.bodyLimit) {
        says.tooLarge += 1;
        throw new ApiError(413, "request.too_large", "The request is too large.");
      }
      if (says.refuse !== undefined) {
        const refusal = says.refuse;
        says.refuse = undefined;
        throw refusal;
      }
      const events = kept.get(id) ?? [];
      for (const event of input.events) {
        if (event.n === events.length + 1) {
          events.push(event);
        } else if (event.n > events.length + 1) {
          throw new ApiError(409, "transcript.gap", "A gap.");
        }
      }
      kept.set(id, events);
      return { last: events.length };
    },
    uploadTranscriptFile: async (_id, file) => {
      uploads.push(file.name);
      return {
        id: `0199c4d8-0000-7000-8000-0000000000f${uploads.length}`,
        name: file.name,
        size: 3,
        contentType: file.contentType ?? "image/png",
      };
    },
    endAgentSession: async (id, input) => {
      ended.push(input.how);
      return sessionOf(id);
    },
    agentSession: async (_handle, id) => sessionOf(id),
    secrets: async () => ({
      items: [...secrets.keys()].map((name) => ({
        name,
        setAt: secretSaid.get(name)?.setAt ?? WHEN,
        seeded: false,
        expiresOn: secretSaid.get(name)?.expiresOn ?? null,
        host: null,
      })),
    }),
    readSignalFile: async (number, fileId) => {
      fetched.push(`${number}/${fileId}`);
      if (says.lost.has(fileId)) {
        throw new ApiError(404, "file.not_found", "The file was not found.");
      }
      return { name: fileId, contentType: "image/png", bytes: Uint8Array.from([9, 8, 7]) };
    },
    secret: async (name) => {
      read.push(name);
      return {
        name,
        value: secrets.get(name) ?? "",
        setAt: WHEN,
        seeded: false,
        expiresOn: null,
        host: null,
      };
    },
  };
  /** The events the console has of the session begun `index`th, as number, kind and text. */
  const events = (index = 1) =>
    (kept.get(sessionId(index)) ?? []).map((event) => [event.n, event.kind, event.text]);
  /** What the runner's own lines of a name carry beside it, on the record of the session begun `index`th. */
  const lines = (name: RunnerLine, index = 1) =>
    (kept.get(sessionId(index)) ?? []).flatMap(({ data = {} }) => {
      const { line, ...facts } = data;
      return line === name ? [facts] : [];
    });
  /** The runner's own lines the console has that a page could not say in its reader's words (ADR-0012). */
  const unsaid = () =>
    [...kept.values()]
      .flat()
      .filter((event) => event.data?.line !== undefined)
      .filter(
        (event) =>
          runnerLine({ kind: event.kind, text: event.text, data: event.data ?? {} }, KOREAN) ===
          undefined,
      );
  return {
    client,
    unsaid,
    lines,
    beats,
    begun,
    ended,
    streams,
    kept,
    uploads,
    secrets,
    secretSaid,
    raised,
    ownWakes,
    read,
    fetched,
    says,
    /** Sends what the product's own session reported: on the stream, beside the signals. */
    report(text: string): void {
      reports.push(text);
      for (const listener of [...listeners]) {
        listener();
      }
    },
    /** Sends a signal: the next number of the record. */
    signal(over: Partial<RestSignal> = {}): RestSignal {
      const signal: RestSignal = {
        number: signals.length + 1,
        kind: "tell",
        by: JANE,
        agent: null,
        plugin: null,
        source: "person",
        key: null,
        text: "",
        set: null,
        attachments: [],
        at: new Date().toISOString(),
        ...over,
      };
      signals.push(signal);
      // As the console does: a choice is kept with the account, and the heartbeat answers it.
      if (signal.kind === "set" && signal.set !== null) {
        says.settings = signal.set;
      }
      for (const listener of [...listeners]) {
        listener();
      }
      return signal;
    },
    events,
    /** The same as lines, `kind: text`. */
    record: (index = 1) => events(index).map(([, kind, text]) => `${kind}: ${text}`),
    /** Waits for three more heartbeats: what the runner was about to do of itself, it has done by then. */
    quiet: () => {
      const most = beats.length + 3;
      return until("three more heartbeats", () => beats.length >= most);
    },
    /** Waits until so many turns of the first session are over on the record. */
    turnOver: (turns = 1) =>
      until(
        "the turn to be over",
        () => events().filter(([, , text]) => text === "The turn completed.").length >= turns,
      ),
  };
}

/** A wake source that listens to nothing: what the runner gives one, a test asks of its host. */
export function listening() {
  const hosts: WakeHost[] = [];
  const source: WakeSource = {
    name: "chat",
    async run(host, signal) {
      hosts.push(host);
      await host.wait(60_000, signal);
    },
  };
  return {
    source,
    /** What the `nth` run of it was handed, once it listens. */
    async host(nth = 1): Promise<WakeHost> {
      await until("the source to listen", () => hosts.length >= nth);
      return hosts[nth - 1] as WakeHost;
    },
  };
}

/** What a test says of its runner; the rest stands as it does for every one. */
export interface Over {
  config?: Partial<RunnerConfig>;
  /** The id of the account the runner is; a runner that knows of none where left out. */
  account?: string;
  /** What reads what is the account's own; a runner that reads none where left out. */
  own?: RunnerOptions["own"];
  driver?: Parameters<typeof fakeDriver>[0];
  /** A driver as it ships, over a process the test speaks for, in the place of the product it speaks for. */
  ships?: Driver;
  state?: RunnerState;
  /** Whether the machine gives the runner's state back, and takes it; both where left out. */
  stateFails?: "load" | "save";
  /** How long each writing of the state takes, which the runner waits for; no time where left out. */
  saveMs?: (state: RunnerState) => number;
  before?: (console: ReturnType<typeof fakeConsole>) => void;
  /** The wake sources the runner keeps beside the console's own. */
  sources?: readonly WakeSource[];
  /** Where what a wake source keeps outlasts the runner; a machine that keeps nothing where left out. */
  kept?: NonNullable<RunnerOptions["wakes"]>["kept"];
  /** How git ends for the autosave, by its first words; a desk that is a repository with nothing to save where left out. */
  git?: (
    args: readonly string[],
    handed?: Parameters<NonNullable<RunnerOptions["git"]>>[1],
  ) => number | null | Promise<number | null>;
  /** How long a push of the desk is given while the runner goes on, and how long at its end; its own durations where left out. */
  pushMs?: number;
  pushEndMs?: number;
  /** How long the runner's end waits for the console to answer what was under way, and what the end itself asks, and how long it lasts at the most; its own durations where left out. */
  underWayMs?: number;
  lastCallsMs?: number;
  endMs?: number;
  /** The version of the package on the machine, read again; a runner that never looks where left out. */
  installed?: () => Promise<string | undefined>;
  /** The command that installs the console's version here. */
  updateCommand?: () => string | undefined;
  /** What installs a version of the package the way the command was installed; a runner that installs nothing where left out. */
  install?: RunnerOptions["install"];
  /** How long the runner waits before it tries again a version it could not install; a day where left out. */
  installAgainMs?: number;
  /** The console's version as its last answer said it; a runner that is told none where left out. */
  consoleVersion?: () => string | undefined;
  /** The moment the console last said to ask it nothing before (ADR-0366); a runner that knows of none where left out. */
  askAgainAt?: () => number | undefined;
  /** The version of the package the runner runs from; 0.5.0 where left out. */
  version?: string;
  /** What keeps the runner, as it was found when it started (ADR-0292); nothing said where left out. */
  keeper?: { by: string | null; login: boolean | null };
  /** The package's changelog as it stands on the machine; a runner that is told none where left out. */
  changelog?: RunnerOptions["changelog"];
  /** How the desk's runner.json stands against the one the runner was started with; a runner that never looks where left out. */
  reconfigured?: RunnerOptions["reconfigured"];
  /** The most bytes that wait to be sent before the oldest are let go. */
  outboxBytes?: number;
  /** Paths the desk takes no file at, from the start. */
  refused?: readonly string[];
  /** The clock the runner reads; the machine's own where left out. */
  now?: () => number;
  /** When the machine started (ADR-0321); a runner that is told nothing of it where left out. */
  booted?: () => number;
  /** The language of the workspace, where the runner is told one. */
  language?: string;
  /** How the runner is told to write a moment that may be on another day; as it stands where left out. */
  moment?: RunnerOptions["moment"];
  /** The workspace's time zone, where the runner is told one. */
  zone?: string;
  /** How often the runner's heartbeat timer fires; every forty milliseconds where left out. */
  heartbeatMs?: number;
  /** How long the runner waits for sub-agents in the background, and for the turn that hands in a report; its own durations where left out. */
  subagentsMs?: number;
  reportMs?: number;
  /** How long after the agent was told to keep its product current it is told again; a week where left out. */
  productEveryMs?: number;
  /** How long before the runner asks for the stream of signals again, and how long it gives it to bring what was sent before; 10 milliseconds where left out. */
  reconnectMs?: number;
  /** How long the first cool-down lasts; 200 milliseconds where left out. */
  coolDownMs?: number;
  /** How long the longest lasts; half a second, or the first where that is longer, where left out. */
  maxCoolDownMs?: number;
  /** How long the runner waits for the console to take a picture; its own duration where left out. */
  pictureMs?: number;
  /** How often the runner looks at its product's sign-in; every six hours where left out. */
  signInLookMs?: number;
  /** How long the runner's end waits for a wake source with nothing on its way to the console, and how long in all for one that has; its own durations where left out. */
  sourcesEndMs?: number;
  sourcesAnswerMs?: number;
  /** What the jobs of runner.json need of the machine (ADR-0295); a runner that runs none where left out. */
  jobs?: RunnerOptions["jobs"];
  sessionEnv?: RunnerOptions["sessionEnv"];
  /** A look at the machine's load (ADR-0293); a runner that measures nothing where left out. */
  load?: RunnerOptions["load"];
  /** How long after it starts the runner first looks at its machine's load, and how long between two looks; its own durations where left out. */
  loadFirstMs?: number;
  loadEveryMs?: number;
}

/** A runner at work, with the console and the product it is between. */
function start(over: Over) {
  const console = fakeConsole();
  over.before?.(console);
  const product = fakeDriver(over.driver);
  const saved: RunnerState[] = [];
  const files = {
    written: [] as [string, string | Uint8Array][],
    removed: [] as string[],
    /** Paths the desk takes no file at, for a test of a desk that cannot be written. */
    refused: new Set<string>(over.refused),
  };
  const log: string[] = [];
  const gitted: string[] = [];
  /** What git was handed beside its arguments, by its first word. */
  const handedGit = new Map<string, Parameters<NonNullable<RunnerOptions["git"]>>[1]>();
  const runner = createRunner({
    git: async (args, handed) => {
      gitted.push(args.join(" "));
      handedGit.set(args[0] ?? "", handed);
      return over.git === undefined ? 0 : over.git(args, handed);
    },
    bounds: {
      ...(over.outboxBytes === undefined ? {} : { outboxBytes: over.outboxBytes }),
    },
    client: console.client,
    driver: over.ships ?? product.driver,
    config: { ...DEFAULT_RUNNER_CONFIG, ...over.config },
    account: over.account,
    own: over.own,
    cwd: "/home/mira/desk",
    machine: { name: "mac-mini", os: "Darwin 24.1.0", user: "mira" },
    kept: over.keeper,
    load: over.load,
    version: over.version ?? "0.5.0",
    changelog: over.changelog,
    installed: over.installed,
    updateCommand: over.updateCommand,
    install: over.install,
    consoleVersion: over.consoleVersion,
    askAgainAt: over.askAgainAt,
    reconfigured: over.reconfigured,
    now: over.now ?? (() => Date.now()),
    booted: over.booted,
    random: () => 0.5,
    time: () => "14:02",
    language: over.language,
    moment: over.moment,
    zone: over.zone,
    files: {
      write: async (path, text) => {
        if (files.refused.has(path)) {
          throw new Error("EACCES");
        }
        files.written.push([path, text]);
      },
      remove: async (path) => {
        files.removed.push(path);
      },
    },
    state: {
      // A state as a runner of this version wrote it, where a test's own says nothing of the
      // product: the agent was told to keep it current a moment ago (ADR-0206).
      load: async () => {
        if (over.stateFails === "load") {
          throw new Error("EACCES: hunter2");
        }
        return over.state === undefined
          ? undefined
          : {
              product: { said: (over.now ?? Date.now)(), under: over.version ?? "0.5.0" },
              ...over.state,
            };
      },
      save: async (state) => {
        if (over.stateFails === "save") {
          throw new Error("ENOSPC: hunter2");
        }
        if (over.saveMs !== undefined) {
          await sleep(over.saveMs(state));
        }
        saved.push(state);
      },
    },
    log: (line) => log.push(line),
    jobs: over.jobs,
    sessionEnv: over.sessionEnv,
    wakes: {
      sources: over.sources ?? [],
      ...(over.kept === undefined ? {} : { kept: over.kept }),
      fetch: async () => ({ json: async () => ({}) }),
      socket: () => {
        throw new Error("no socket is opened here");
      },
    },
    timing: {
      heartbeatMs: over.heartbeatMs ?? 40,
      batchMs: 10,
      groupWindowMs: 25,
      coolDownMs: over.coolDownMs ?? 200,
      maxCoolDownMs: over.maxCoolDownMs ?? Math.max(500, over.coolDownMs ?? 0),
      reconnectMs: over.reconnectMs ?? 10,
      holdMs: 150,
      maxHoldMs: 300,
      resetMarginMs: 30,
      ...(over.subagentsMs === undefined ? {} : { subagentsMs: over.subagentsMs }),
      ...(over.reportMs === undefined ? {} : { reportMs: over.reportMs }),
      ...(over.productEveryMs === undefined ? {} : { productEveryMs: over.productEveryMs }),
      ...(over.installAgainMs === undefined ? {} : { installAgainMs: over.installAgainMs }),
      ...(over.pictureMs === undefined ? {} : { pictureMs: over.pictureMs }),
      ...(over.signInLookMs === undefined ? {} : { signInLookMs: over.signInLookMs }),
      ...(over.sourcesEndMs === undefined ? {} : { sourcesEndMs: over.sourcesEndMs }),
      ...(over.sourcesAnswerMs === undefined ? {} : { sourcesAnswerMs: over.sourcesAnswerMs }),
      ...(over.pushMs === undefined ? {} : { pushMs: over.pushMs }),
      ...(over.pushEndMs === undefined ? {} : { pushEndMs: over.pushEndMs }),
      ...(over.underWayMs === undefined ? {} : { underWayMs: over.underWayMs }),
      ...(over.lastCallsMs === undefined ? {} : { lastCallsMs: over.lastCallsMs }),
      ...(over.endMs === undefined ? {} : { endMs: over.endMs }),
      // The jobs' clock is looked at often, so that a test waits for no second.
      jobsMs: 10,
      ...(over.loadFirstMs === undefined ? {} : { loadFirstMs: over.loadFirstMs }),
      ...(over.loadEveryMs === undefined ? {} : { loadEveryMs: over.loadEveryMs }),
    },
  });
  const done = runner.run();
  /** The agent's first session, once the message that begins it is in it. */
  const begun = async (text = "Begin."): Promise<FakeSession> => {
    console.signal({ text });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    return session;
  };
  return { console, product, saved, files, log, gitted, handedGit, runner, done, begun };
}

/**
 * A test of the runner. Its `setup` starts a runner of the test's own, as many as it asks for, each
 * stopped and waited for when the test is over: nothing is shared between two tests, so those of a
 * file run side by side, and what they wait for is waited for once.
 */
export const it = base.extend("setup", ({ onTestFinished }) => (over: Over = {}): Made => {
  if (!vi.isFakeTimers()) {
    throw new Error("a runner's short times are no test on the machine's clock: call ownClock()");
  }
  const made = start(over);
  onTestFinished(async () => {
    made.runner.stop();
    await made.done;
    // Whatever the test was of: each line the runner wrote carries what a page says it with.
    expect(made.console.unsaid()).toEqual([]);
  });
  return made;
});

/** The session started `index`th, once it was. */
export async function sessionOf(
  product: { readonly sessions: readonly FakeSession[] },
  index = 1,
): Promise<FakeSession> {
  await until(`session ${index} to start`, () => product.sessions.length >= index);
  const session = product.sessions[index - 1];
  if (session === undefined) {
    throw new Error("no session");
  }
  return session;
}
export const STARTED: DriverEvent[] = [
  { type: "running", model: "opus", effort: "high", version: "2.1.0" },
  { type: "conversation", id: "c-1" },
  { type: "event", kind: "status", text: "The product started." },
];

/** How a driver says that a usage limit stopped the agent, and until when where the product said it. */
export const usageLimit = (until?: number): DriverEvent => ({
  type: "cannot_go_on",
  state: "failed",
  reason: "usage_limit",
  ...(until === undefined ? {} : { until }),
});
