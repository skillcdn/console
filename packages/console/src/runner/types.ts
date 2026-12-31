import type {
  AgentStateReason,
  ToolCallsSaid,
  TranscriptKind,
  WakeSourceReason,
  WriterHow,
} from "../vocabulary.js";
import type { WakePart } from "../wake-text.js";
import type { TurnRead } from "./turn-read.js";

// What the runner's modules are to one another (ADR-0085, docs/specs/runner.md): a driver speaks
// to one product, a wake source raises wakes from outside the console, a service keeps the
// runner running, a boundary keeps one agent apart from another on a machine. The runner knows
// the interfaces and nothing of what is behind them.

/** One of several places a wake source listens at, by its host, and how it stands: a word of no writer's. */
export interface WakePlace {
  readonly name: string;
  readonly state: "connected" | "waiting";
  readonly reason?: WakeSourceReason;
}

/** A fact about a block of a transcript: a word, a number, a yes or no. */
export type Fact = string | number | boolean | null;

/** A picture, as a supervisor sends one with a tell and as a tool returns one. */
export interface Picture {
  readonly name: string;
  readonly contentType: string;
  readonly bytes: Uint8Array;
  /**
   * Where the runner wrote it, from the desk, for a picture that came with a signal: what a
   * product that takes a picture as a file is handed. Nothing for a picture a tool returned.
   */
  readonly path?: string | undefined;
}

/**
 * What a driver says while its product runs: a block of the transcript before its number, or
 * one of the driver's own words to the runner.
 */
export type DriverEvent =
  | {
      readonly type: "event";
      readonly kind: TranscriptKind;
      readonly text: string;
      readonly data?: Readonly<Record<string, Fact>> | undefined;
      readonly pictures?: readonly Picture[] | undefined;
    }
  /** What the session runs with, as the product said when it started. */
  | {
      readonly type: "running";
      readonly model: string | null;
      readonly effort: string | null;
      readonly version: string | null;
    }
  /**
   * The id the product resumes the conversation from next time. With `anew`, the product was
   * asked to go on with a conversation and began this one in its place, since it kept the other
   * no more or goes on with none (ADR-0166): the runner then takes the agent's conversation to
   * have begun with the session, which holds nothing it was handed before. With `model`, the
   * model the conversation was begun with, `null` for none said, by a driver whose product
   * keeps a conversation's model for its life and does not say it (ADR-0382): the runner keeps
   * it with the conversation, and says it to the session that goes on (`begunWith`). With
   * `unbegun`, the driver began the conversation and no turn is known to have begun in it: the
   * runner keeps that too, until a message is said to be taken.
   */
  | {
      readonly type: "conversation";
      readonly id: string;
      readonly anew?: boolean | undefined;
      readonly model?: string | null | undefined;
      readonly unbegun?: true | undefined;
    }
  /**
   * The product took a message: the oldest it was sent and had not said so of. Said once for
   * every message sent, when the product reads it, so that a message handed over in a turn is
   * on the record where the agent came to it and not where it was written. `begins` is true
   * where a turn began with it that could only once every turn before it in the conversation was
   * over (ADR-0384): said by a driver whose product works on where the runner cannot reach, so
   * that a turn nobody was told the end of is not said to run still.
   */
  | { readonly type: "taken"; readonly begins?: true | undefined }
  /**
   * A turn completed: the agent is done with what it was sent, and waits for more. With what the
   * turn read, where the product counts it (ADR-0233).
   */
  | {
      readonly type: "turn_completed";
      readonly tokens?: TurnTokens | undefined;
      /**
       * `false` where nothing said that the turn completed and its driver waits for it no
       * longer (ADR-0383): a product that works on a machine the runner cannot reach, whose
       * session reported nothing of the turn. The driver said so in a line of its own, and the
       * runner writes no word of a completion.
       */
      readonly known?: false | undefined;
      /**
       * How many of the messages the session was handed the end is an end for, counted from its
       * first (ADR-0384): the runner takes those as read, and no other. The runner reads the
       * word of an end some time after the driver said it, and a message handed over in between
       * is the next turn's, which the product may yet refuse. Left out by a driver that says an
       * event no sooner than the runner reads it: every message handed over by then.
       */
      readonly messages?: number | undefined;
      /**
       * What the turn read of the runner's messages, by the lines of the runner's own in them
       * (ADR-0384), where the product works on a machine the runner cannot reach and its session
       * reported so: the end is an end for those, whichever session of the runner's handed them
       * over, and `messages` counts none then.
       */
      readonly read?: TurnRead | undefined;
    }
  /**
   * The product put the conversation so far in fewer words of its own, as one does whose
   * conversation grew long (ADR-0166): what the agent was handed before, it holds as a summary
   * at best. Said by a driver whose product says so, and never by another.
   */
  | { readonly type: "compacted" }
  /**
   * How many sub-agents are at work in the background of the session, as the product lists
   * them (ADR-0162): said as that changes, from the first that is. A driver whose product lists
   * none says it never, and its sessions are waited for by their turns alone.
   */
  | { readonly type: "background"; readonly agents: number }
  /**
   * The product began a turn, one it starts by itself to hand the agent what a sub-agent in
   * the background did among them. Said once a sub-agent was said to be at work there.
   */
  | { readonly type: "turn_started" }
  /**
   * The agent cannot go on: the model refused, or the product failed; with why, in the
   * heartbeat's words. For a usage limit (`usage_limit`), `until` is when the product says the
   * limit resets, where it says: the runner brings the agent back then by itself. `exit` is how
   * the product's process ended, where that is all there is to say of why (ADR-0321): `ended`
   * follows, and an agent that was at work is brought back for it. `messages` is how many of the
   * session's messages were handed over by then, counted from its first, where the session goes
   * on: one handed over after is another call's, under a desk away (ADR-0384). `runs` is true
   * where a turn that began with a message before goes on for all that, as under a driver whose
   * calls are refused while an earlier one's turn runs: its end is said when it comes, and what
   * it began with is not called ended meanwhile.
   */
  | {
      readonly type: "cannot_go_on";
      readonly state: "refused" | "failed";
      readonly reason: AgentStateReason;
      readonly until?: number | undefined;
      readonly exit?: { readonly code: number | null; readonly signal: string | null } | undefined;
      readonly messages?: number | undefined;
      readonly runs?: boolean | undefined;
    }
  /**
   * How much of what the product's subscription allows is used, as the product said it: a
   * window each. Said whenever the product says so, and never by a driver whose product says
   * nothing of it, of which the runner then knows nothing.
   */
  | { readonly type: "usage"; readonly windows: readonly UsageWindow[] }
  /**
   * The product wrote something the driver has no reading for (ADR-0182): `what` names its kind
   * in a few words of the driver's own, a line, and never what the product wrote, and `kind` is
   * the name the product has for it, where that is a plain word. Said once for
   * a kind in a session, by a driver whose product's output has no kind a client is to pass
   * over: under a protocol that names such kinds, a driver says it never.
   */
  | { readonly type: "unknown"; readonly what: string; readonly kind?: string }
  /**
   * Whether the product took a message is not known (ADR-0384): the oldest it was sent and the
   * driver had not said `taken` of, as that word is counted. Said by a driver that hands a
   * message over in a call of its own and lost the call before the product said that a turn
   * began with it, and never where the product refused the message, which is certain. `what` is
   * what the product wrote as the call ended, as an event shows it, bounded and through the
   * session's `cutEnd`; empty where it wrote nothing. The runner hands such a message over no
   * second time by itself.
   */
  | { readonly type: "outcome_unknown"; readonly what: string }
  /**
   * The product is not handed these pictures, of messages it was sent, though the session had
   * made them ready (`DriverSession.keep`): it refused a call that carried them. The messages
   * go to it in their other words (`DriverMessage.unshown`). Said before the product takes
   * them, so that the record says of each picture that the agent was not shown it.
   */
  | { readonly type: "unshown"; readonly pictures: readonly Picture[] }
  /** The product's process is gone: by itself, or mid-turn. Always the last. */
  | { readonly type: "ended"; readonly how: "exited" | "crashed" };

/**
 * What a turn of the session's own cost, in tokens as its product counted them (ADR-0233,
 * ADR-0265): every request of the turn read its conversation whole, so `read` is the sum over
 * them; `cached` is how many of those the product read from its cache, and `written` what the
 * requests wrote, thoughts among it, each where the product said; `context` is the
 * conversation as the turn's last request read it, where the product said. A sub-agent's
 * requests are its own conversation's and are in none.
 */
export interface TurnTokens {
  readonly read: number;
  readonly cached: number | undefined;
  readonly written: number | undefined;
  readonly context: number | undefined;
}

/** A count of tokens as a product gives one: a whole number, not below 0. */
export const countOf = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;

/** A count summed with what a request more counted, where it counted any: what is not known stays so. */
export const countedMore = (
  sum: number | undefined,
  more: number | undefined,
): number | undefined => (more === undefined ? sum : (sum ?? 0) + more);

/**
 * A window of what a product's subscription allows, which resets: the short one and the week
 * of Claude Code, say. Everything signed in with the subscription draws on it, a session and
 * each of its sub-agents alike.
 */
export interface UsageWindow {
  /** What the window is called, in a few plain words of the driver's for the product's own. */
  readonly name: string;
  /** How much of it is used, from 0 to 1; nothing where the product does not say. */
  readonly used: number | undefined;
  /** When it resets, in milliseconds since the epoch; nothing where the product does not say. */
  readonly resetsAt: number | undefined;
  /** Whether the product itself says the window is near its limit, whatever the share used. */
  readonly near?: boolean | undefined;
  /**
   * Whether the window is of a part of the allowance and not of the plan whole, one model's
   * week say: the agent is told of it in words of its own, since its limit is that part's,
   * and what it does about it is its own to decide.
   */
  readonly part?: boolean | undefined;
  /**
   * Whether the window is of a quota kept apart from the one the session draws on, another
   * model's say, as the Codex driver reads a bucket other than the plan's: said on to the
   * console as every window is, and told to the agent at no share of it, since nothing here
   * knows that the session's requests are counted on it.
   */
  readonly apart?: boolean | undefined;
}

/** A message for the agent: `now` stops the turn first, `next` goes after the tool call under way. */
export interface DriverMessage {
  readonly text: string;
  readonly images: readonly Picture[];
  /**
   * What the message reads as where the product is handed none of its pictures after all: each
   * is named as not shown, where `text` says that it was, with what the agent opens or runs for
   * it. Said with every message that carries pictures to a session that makes them ready ahead
   * (`DriverSession.keep`), whose product may refuse one all the same.
   */
  readonly unshown?: string | undefined;
  /**
   * What stands ahead of the message where the product begins a conversation with it, on a
   * machine as old as its environment (ADR-0409), and in no message after that one. The driver
   * alone knows which that is, as it hands it over: a conversation it was to go on with may be
   * gone. Said under a desk away; a driver that begins none from here has no use for it.
   */
  readonly first?: string | undefined;
  readonly priority: "now" | "next";
}

/**
 * What a product's own session reported of itself through the console (ADR-0381, ADR-0383),
 * where the product works on a machine the runner cannot reach and its driver reads no process
 * of it: one report, with its words as the console sent them on the account's stream. They are
 * what an agent's session sent, untrusted data: a driver parses them by a schema, bounds what
 * it keeps, and runs nothing of them.
 */
export interface DriverReport {
  readonly text: string;
}

/** One process of the product, or one stretch of calls to a product that works elsewhere. */
export interface DriverSession {
  send(message: DriverMessage): Promise<void>;
  /** Stops the turn under way, and nothing else. */
  interrupt(): Promise<void>;
  /** The model and the effort, where the product takes them in a running session; false where it does not. */
  set(choice: {
    readonly model?: string | null | undefined;
    readonly effort?: string | null | undefined;
  }): Promise<boolean>;
  /** Ends the process: asked first, then made to. */
  stop(): Promise<void>;
  /**
   * Whether this session's product takes a picture, where that is known only of a session: an
   * agent says what it takes when it starts. Nothing while it is not known, and left out by a
   * driver whose product always answers as `can.images` says.
   */
  images?(): boolean | undefined;
  /**
   * Makes a picture ready for the product ahead of the message that carries it, where that can
   * fail on the runner's machine: a file the driver writes for the product's command to read
   * (ADR-0382). True where the product will be handed it; false where it will not, and the
   * runner then says of it in the message that it was not shown, in place of that it was. Left
   * out by a driver whose product is handed a picture's bytes with the message.
   */
  keep?(picture: Picture): Promise<boolean>;
  /**
   * Takes what the product's own session reported through the console (ADR-0381), and says
   * what it reads of it as events, as it does of what a process writes. Left out by a driver
   * that reads its product's process, which is told nothing this way. `false` says that the
   * session reads none any more, since it is over or ends: the runner keeps the report for the
   * session after.
   */
  told?(report: DriverReport): boolean;
  /** What the product does, as whole blocks, until it ends. Read once. */
  readonly events: AsyncIterable<DriverEvent>;
}

export interface StartOptions {
  /** The desk: the directory the product works in. */
  readonly cwd: string;
  /** What is added to the product's environment: the secrets the account's settings map to variables. */
  readonly env: Readonly<Record<string, string>>;
  readonly model: string | null;
  readonly effort: string | null;
  /** The conversation to go on with, or nothing for a new one. */
  readonly resume: string | undefined;
  /**
   * Whether the conversation before was let go, at a reset or with a new day (ADR-0166), and
   * the product named none since: a driver whose settings name a conversation to begin from
   * (ADR-0382) begins a new one all the same. Nothing is said where none was let go.
   */
  readonly fresh?: boolean | undefined;
  /**
   * The model the conversation to go on with was begun with, `null` for none said, where its
   * driver said so as it named the conversation (`conversation` with `model`); nothing where
   * none did.
   */
  readonly begunWith?: string | null | undefined;
  /**
   * That no turn is known to have begun in the conversation to go on with, which its driver
   * opened (`conversation` with `unbegun`): what is said first of all in a conversation is
   * still to be said in it.
   */
  readonly unbegun?: true | undefined;
  /**
   * When the conversation to go on with began, in milliseconds since the epoch (ADR-0166),
   * where the runner knows: for a driver that says of a conversation which one it is.
   */
  readonly begunAt?: number | undefined;
  /**
   * The permission mode the product is started in, in the product's own word, as `runner.json`
   * names it; the driver's own for a run nobody attends where nothing names one.
   */
  readonly permissions?: string | undefined;
  /**
   * The agent's browser, as `runner.json` names it; a driver that starts its product with none
   * takes nothing of it.
   */
  readonly browser?: string | undefined;
  /**
   * What is the account's own, as the runner read it when the session began (ADR-0188): for a
   * driver whose product checks each action by rules of its own and takes a word on where it
   * works. A driver whose product takes none takes nothing of it.
   */
  readonly own?: Own | undefined;
  /**
   * What cuts a text to what the transcript shows of it. A driver cuts whatever it shows a
   * part of through this, and never by itself first; left out, a text is cut as it is.
   */
  readonly cut?: Cut | undefined;
  /**
   * What keeps the end of a text to what the transcript shows of it, the secrets out first: the
   * end of what the product wrote on its standard error, which says why it ended. A driver shows
   * that through this (`errorsShown`); left out, a text is cut as it is.
   */
  readonly cutEnd?: Cut | undefined;
}

/**
 * What is an agent account's own, as a product's own check of an action is told it (ADR-0188):
 * the console the account works at and the accounts it holds at other services (ADR-0089). Both
 * are words somebody wrote, the account itself among them: a driver that says them on says each
 * as one word, bounded, and never as a sentence of its own.
 */
export interface Own {
  /** The host of the console's address, with its port where the address names one. */
  readonly console?: string | undefined;
  /** What the account is called at each service it holds an account at, by the service. */
  readonly accounts?: Readonly<Record<string, string>> | undefined;
}

/**
 * A text within `most` characters as the transcript shows it, ended by the mark of a cut where
 * it was longer: the account's secrets are taken out first and the text is cut after, so that
 * no part of one stands at the cut. `more` says that the text is itself the beginning of a
 * longer one, which the driver kept to a bound: its last characters may begin a secret, and
 * are not shown.
 */
export type Cut = (text: string, most: number, more?: boolean) => string;

/** A text cut as it is, with the mark of a cut: what a driver cuts with where it was handed nothing to cut with. */
export const plainCut: Cut = (text, most) =>
  text.length > most ? `${text.slice(0, most)}…` : text;

/** The end of a text kept as it is, begun by the mark of a cut: what a driver keeps the end of a text with where it was handed nothing to. */
export const plainCutEnd: Cut = (text, most, more = false) =>
  text.length > most || more ? `…${text.slice(Math.max(0, text.length - most))}` : text;

/** How much of the end of what a product wrote on its standard error an event shows. */
export const MAX_ERRORS_SHOWN = 4000;

/**
 * What a product wrote on its standard error as an event shows it: its end, within
 * `MAX_ERRORS_SHOWN`, kept through `cutEnd`, so that the secrets are out before it is cut. A
 * text whose beginning the child let go begins with the mark of a cut (`Child.errors`), and its
 * first characters may be the end of a secret: they are not shown.
 */
export function errorsShown(errors: string, cutEnd: Cut): string {
  const text = errors.trim();
  const more = text.startsWith("…");
  return cutEnd(more ? text.slice(1) : text, MAX_ERRORS_SHOWN, more);
}

/** What the installed product is and offers, asked without starting a session. */
export interface Probe {
  readonly version: string | undefined;
  readonly models: readonly string[];
  readonly efforts: readonly string[];
  /** Said by a driver of a product that may answer and name no version: whether it answered. */
  readonly answered?: boolean | undefined;
}

/** The module that speaks to one product. */
export interface Driver {
  readonly name: string;
  /**
   * What the driver lacks of what whoever runs it was to say, before any session can begin: a
   * few words that name it and where it is said, as "the session it works in (cloud.session)".
   * Left out where it lacks nothing. A running runner takes no change to a driver that lacks
   * something (ADR-0385).
   */
  readonly lacks?: string | undefined;
  /** What the product is called, and the versions of it the driver was tried with. */
  readonly product: { readonly name: string; readonly tried: readonly string[] };
  readonly can: {
    /** Whether a message reaches the agent after the tool call under way, and a turn is stopped for one. */
    readonly steer: boolean;
    /** Whether a message carries pictures the product sees. */
    readonly images: boolean;
    /** Whether the product takes a picture as a file in the desk, by its path, where others take its bytes. */
    readonly imageFiles?: boolean | undefined;
    /** Whether a conversation is gone on with from one session to the next. */
    readonly resume: boolean;
    /** Whether the model and the effort are taken in a running session. */
    readonly set: boolean;
    /**
     * Whether a message the driver said was taken stands in the product's conversation from
     * then on, whatever became of the turn: the driver says `taken` when the product says the
     * message back out of its conversation, or began a turn with it. Where it does, what the
     * product took as a usage limit was reached is named to the agent in the same session and
     * not said a second time (ADR-0166). Left out, or false, for a driver that says `taken` when
     * it handed the message over: the runner then says such a message whole again.
     */
    readonly holdsTaken?: boolean | undefined;
    /**
     * `false` where no conversation begins from here (ADR-0383): the conversation is one the
     * account's settings name, made by a person where the product works, and every session of
     * the runner's goes on with it. The runner then begins none for a new day or week, a reset
     * lets go of what waited and keeps the conversation, and the agent and the record are told
     * that it goes on, never that it is new. Left out by a driver that begins one.
     */
    readonly anew?: false | undefined;
  };
  /**
   * Where the product works (ADR-0381): `away` for a product that works on a machine the runner
   * cannot reach, a provider's own, with the desk's repository checked out there. The runner
   * then writes nothing for the product on its own machine and runs nothing for it there: no
   * file of a signal, no secret as a variable or a file, no browser, no commit and no push. Left
   * out by a driver whose product works in the desk the runner was started in.
   */
  readonly desk?: "away" | undefined;
  /**
   * Whether the account's settings name the conversation its first session goes on with
   * (ADR-0382), one that was begun elsewhere: which model it runs is then not the runner's to
   * say. Left out by a driver that is named none.
   */
  readonly named?: boolean | undefined;
  /**
   * The conversation every session of it goes on in, by the id it says of it (`conversation`),
   * where that is none of the runner's to choose (ADR-0383): the runner then knows before its
   * first message that the one it kept is another, and names nothing there that only that one
   * holds. Left out by a driver that goes on with the conversation it is asked to.
   */
  readonly opens?: string | undefined;
  /**
   * The environment of the product's cloud a new conversation begins in, as the account's
   * settings name it, by a driver whose conversations stay in the one they began in: where it
   * is another than the conversation kept began in, the runner lets that one go, once
   * (ADR-0409). Left out by any other driver, and where the settings name none that reads.
   */
  readonly environment?: string | undefined;
  /**
   * What the driver knows of the tools its product calls (ADR-0391), where it does not say each
   * as it is called: `reported` with the end of a turn, or `unsaid`, never. The runner says it
   * with the session's product, and whoever counts a turn's calls then says "not known" where
   * a count of nought would be a guess. Left out by a driver that says each call.
   */
  readonly tools?: ToolCallsSaid | undefined;
  /**
   * The product's permission modes, in its own words: what runs without asking. `unattended` is
   * the one the driver starts the product in where `runner.json` names none, and `least` the
   * one it starts it in where what is named is none of the product's.
   */
  readonly permissions: {
    readonly modes: readonly string[];
    readonly unattended: string;
    readonly least: string;
  };
  /**
   * The product's sign-in as the runner watches it (ADR-0261). Left out by a driver of whose
   * product's sign-in nothing is known: nothing is said ahead of its end.
   */
  readonly signIn?:
    | {
        /** The variable the product reads a token of its own from, which the account's settings map a secret to. */
        readonly variable?: string | undefined;
        /** The name the command keeps such a token under in the account's store, where a desk names none. */
        readonly secret?: string | undefined;
        /** Whether the product renews its sign-in by itself: it is watched, and nothing is said ahead. */
        readonly renews?: boolean | undefined;
        /** The longest-lived sign-in the product offers, a sentence for the agent. */
        readonly longest?: string | undefined;
        /**
         * Asks the product when its sign-in ends, with what a session is started with: nothing
         * where it does not say, is not signed in or did not answer in time, and `unasked`
         * where its process never began, whether it waited for its place too long or `letGo`
         * said that nobody waits for the answer any more. Never rejects, and nothing the product
         * printed is kept beyond the moment.
         */
        ends?(
          env: Readonly<Record<string, string>>,
          letGo?: AbortSignal,
        ): Promise<{ readonly endsAt: string } | "unasked" | undefined>;
      }
    | undefined;
  probe(): Promise<Probe>;
  start(options: StartOptions): DriverSession;
}

/** A child process as a driver needs one: lines in, lines out, and how it ended. */
export interface Child {
  /**
   * When its process began: `true` then, or `false` once it never will. Left out where it begins
   * as it is asked for. The console's own runner starts one once there is room for it, which may
   * be long after: no wait of a driver's counts that time (`waitFrom`), and what a process that
   * never began was handed was sent to nobody (`beganOf`).
   */
  readonly started?: Promise<boolean> | undefined;
  /** One line on its standard input. */
  write(line: string): Promise<void>;
  /** Closes its standard input: nothing more is coming. */
  end(): void;
  /** Its standard output, a line at a time, until it closes. Read once. */
  readonly lines: AsyncIterable<string>;
  /**
   * The end of what it wrote on its standard error, bounded: where its beginning was let go, it
   * begins with the mark of a cut (`…`), since what it begins with may be the end of a secret.
   */
  errors(): string;
  kill(signal: "SIGINT" | "SIGTERM" | "SIGKILL"): void;
  /** How it ended: its exit code, or the signal that ended it; or why it never started. Never rejects. */
  readonly exited: Promise<{
    readonly code: number | null;
    readonly signal: string | null;
    readonly error?: string | undefined;
  }>;
}

/** Starts a child process. One whose command is not there to start says so when it is asked how it ended. */
export type Spawn = (
  command: string,
  args: readonly string[],
  options: { readonly cwd: string; readonly env: Readonly<Record<string, string>> },
) => Child;

/**
 * How a command run to its end ended (ADR-0295): by itself, with its exit code or the signal
 * that ended it; at the time it was given, ended by whoever ran it; or never started, with why.
 */
export interface CommandEnd {
  readonly code: number | null;
  readonly signal: string | null;
  /** Why it never started. */
  readonly error?: string | undefined;
  /** Whether it was ended at the time it was given. */
  readonly timedOut: boolean;
  /**
   * The end of what it wrote, on its standard output and its standard error as the two came,
   * held to a bound as it was read: nothing of a long output is kept beyond it.
   */
  readonly output: string;
  /** Whether more came before what was kept: it may then begin inside a word, or inside a secret. */
  readonly cut: boolean;
  /** Whether it wrote anything but blank space on its standard output. */
  readonly wrote: boolean;
}

/**
 * Runs a command to its end, with no shell between and nothing on its standard input: for a
 * job of the runner's (ADR-0295). Given `timeoutMs`, after which it is ended with whatever it
 * started; `keep`, the characters kept of the end of what it writes; and what ends it before
 * its time, when the runner stops. Never rejects: what could not be started says so in how it
 * ended.
 */
export type RunCommand = (
  command: string,
  args: readonly string[],
  options: {
    readonly cwd: string;
    readonly env: Readonly<Record<string, string>>;
    readonly timeoutMs: number;
    readonly keep: number;
    readonly signal?: AbortSignal | undefined;
  },
) => Promise<CommandEnd>;

/** A socket a wake source listens on: messages of text in, messages of text out. */
export interface WakeSocket {
  /** What arrives, a message at a time, until the socket closes. Read once. */
  readonly messages: AsyncIterable<string>;
  send(text: string): void;
  /**
   * Closes it. With `code`, the other side is told that number as why, one of those a client
   * may give (1000, or 3000 to 4999): a messenger may read a session as ended by one and as
   * interrupted by another. A host that tells none closes as it always did.
   */
  close(code?: number): void;
  /**
   * How the socket was closed, once it was: the number the other side gave for it and its
   * words, which are the other side's own and never a line of a source's. A source that goes by
   * why a messenger ended a connection reads it after `messages` ended. Left out by a host that
   * does not say, and never settled where the socket ended with no closing at all: a source
   * waits for it a moment and no longer.
   */
  readonly closed?: Promise<{ readonly code: number; readonly reason: string }> | undefined;
}

// A part of a wake a source raises (ADR-0163): declared with how the parts are written as a
// signal's text, which the console writes too.
export type { WakePart } from "../wake-text.js";

/**
 * A part of a wake as its source raises it: a line that names who wrote what the wake is for
 * says with `outside` that they are somebody outside the agent's organization (ADR-0373), and one
 * of what was said before it, which is information, does not. The runner goes by it in what it
 * says of such people, and it is in no text.
 */
export type RaisedPart = WakePart | { readonly says: string; readonly outside: boolean };

/**
 * A wake as a wake source raises one: `parts` where the source says something itself, who wrote
 * and where say, beside what was written; `text` where all of it is someone else's words.
 */
export type RaisedWake = {
  /**
   * Whether the wake waits (ADR-0214): it begins no turn, and the agent reads it with whatever
   * wakes it next, or in a turn under way. Left out, the wake wakes.
   */
  readonly waits?: boolean | undefined;
} & (
  | { readonly key: string; readonly parts: readonly RaisedPart[] }
  | { readonly key: string; readonly text: string }
);

/**
 * What a source read of where one of its wakes was raised, for the account's own command
 * (`console agent messages`): the parts to print, as a wake carries them, or why it read
 * nothing, in a short name: `no_token` where the account keeps nothing to read with,
 * `not_a_conversation` and `not_a_moment` where what was named is none, and otherwise the
 * messenger's own word. `says` is the source's own sentence for it, where it has one: why, and
 * what the account can do about it, never a word the messenger wrote.
 */
export type WakeRead =
  | { readonly ok: true; readonly parts: readonly WakePart[] }
  | { readonly ok: false; readonly why: string; readonly says?: string | undefined };

/**
 * What a source answers the account's own command that sends (`console agent say`, ADR-0192):
 * that the words were sent, under which moment, and what others wrote there between the check
 * and the sending, where they did; that nothing was sent because others wrote there since the
 * message the account read last, with what they wrote, as parts to print, and the moment to
 * send again after; or why nothing was sent, in a short name: `no_token`, `not_a_conversation`,
 * `not_a_moment`, `no_words`, `too_long`, `no_threads` where a thread was asked of a messenger
 * that opens none by a name, and otherwise the messenger's own word or a short name of the
 * source's. `unknown` says that the
 * messenger was asked to send and gave no answer that can be read: the words may stand there
 * all the same, and whoever sends again without looking sends them twice.
 *
 * A source whose messenger holds less in a message than a sending takes sends the words as
 * several, in order (ADR-0326): `parts` says how many where they were more than one, and
 * `message` is the last. `place` names where the words stand where the sending made the place,
 * a thread it opened, as a wake's key names one after the source's name. Where one of several
 * messages was not sent, or the first into a thread just opened, `stands` says what does:
 * how many of how many, the moment to send the rest after, and the words not sent, which the
 * command keeps as it keeps words a check refused (ADR-0218); `otherwise`, that they were
 * refused for what they say and are to be written otherwise; `chars`, how many characters of
 * the words given stand, for where the command cannot keep the rest; and `place`, where the
 * rest goes where that is another place than the one named, a thread the sending opened or the
 * conversation itself where the first message alone was an answer to one of it. `says` is the
 * source's own sentence for why, with what the account can do, or beside `unknown` how the
 * account looks where the command's own read does not serve, and `notes` what else it says, a
 * line each: never a word the messenger wrote.
 */
export type WakeSaid =
  | {
      readonly sent: true;
      readonly message: string;
      readonly crossed?: readonly WakePart[] | undefined;
      readonly parts?: number | undefined;
      readonly place?: string | undefined;
      readonly notes?: readonly string[] | undefined;
    }
  | { readonly sent: false; readonly since: readonly WakePart[]; readonly seen: string }
  | {
      readonly sent: false;
      readonly why: string;
      readonly says?: string | undefined;
      readonly unknown?: true | undefined;
      readonly stands?:
        | {
            readonly parts: number;
            readonly of: number;
            readonly seen: string;
            readonly rest: string;
            readonly otherwise?: true | undefined;
            readonly chars?: number | undefined;
            readonly place?: string | undefined;
          }
        | undefined;
      readonly notes?: readonly string[] | undefined;
      readonly crossed?: readonly WakePart[] | undefined;
    };

/** An account at a source's messenger, as a message names whoever wrote it: by the messenger's ids for the workspace and the account. */
export interface WakeAccount {
  readonly workspace: string;
  readonly account: string;
  /**
   * How that workspace stands to the message (ADR-0394): the one it was written in, where left
   * out; `beside`, another the source is in, by which the writer may be known; `direct`, one of
   * those where it was written in none, to the account directly. The account's own console is
   * asked of every one; what another console says counts by it (`elsewhereOf`).
   */
  readonly place?: "beside" | "direct" | undefined;
}

/**
 * Who an account at a messenger is to the agent, as the console says it (ADR-0164): `told` where
 * the console is told the accounts of that workspace at all, and the member the account is, by
 * their login, with what kind of member they are and whether they supervise the agent; `null`
 * for an account that is no member's as far as the console is told. `administrator` and `line`
 * say how: an administrator, and where in the agent's reporting line the member stands, its
 * `manager`, anyone further `above`, a `report` of its own or anyone further `below`.
 */
export interface WakeWriter extends WakeAccount {
  readonly told: boolean;
  readonly member: {
    readonly login: string | null;
    readonly kind: "person" | "agent";
    readonly supervisor: boolean;
    readonly administrator?: boolean | undefined;
    readonly line?: "manager" | "above" | "report" | "below" | null | undefined;
  } | null;
  /**
   * What the other consoles the account is a member of say of it (ADR-0394), each that is told
   * of its workspace, where the account's own knows nobody for whoever wrote.
   */
  readonly elsewhere?: readonly WriterElsewhere[] | undefined;
}

/** What another console the account is a member of says of a writer (ADR-0394). It names nobody a supervisor. */
export interface WriterElsewhere {
  /** That console, by its host. */
  readonly at: string;
  /** Who they are there; `null` for no member of it, and nothing where it was not to be asked now. */
  readonly member:
    | {
        readonly login: string | null;
        readonly kind: "person" | "agent";
        readonly administrator: boolean;
      }
    | null
    | undefined;
}

/**
 * A place the account said a word of (ADR-0190, ADR-0216, ADR-0323), as the console keeps it
 * for a wake source and that source spells its places: a thread of a conversation it follows
 * or let go, or a conversation it follows or left out of what is gathered for it. What
 * following a conversation means is the source's own: one whose messenger makes an account a
 * member of each conversation gathers every one unless it is left out, and reads nothing in
 * the word.
 */
export interface WakeListen {
  readonly conversation: string;
  /** The thread the word is of; left out, the word is of the conversation whole. */
  readonly thread?: string | undefined;
  /** Whether the word lets the thread go, or leaves the conversation out; without it, the thread or the conversation is followed. */
  readonly off: boolean;
  /** When it was said, in milliseconds since the epoch; `0` where nothing says. */
  readonly at: number;
}

/**
 * How an account takes what a writer at a messenger says to it, by its own word (ADR-0355):
 * `now`, it wakes at once, someone outside the console too; `gathered`, it is handed over
 * gathered, a member's too; `off`, it is neither, and counted. No word is the source's own
 * rule: a member at once, an outsider gathered.
 */
export type { WriterHow };

/**
 * What an account said of a writer, as the console keeps it for a wake source: the account as
 * the source spells one, or `UNKNOWN_WRITERS` for everyone there the console can say nothing of.
 */
export interface WakeWriterWord {
  readonly writer: string;
  readonly how: WriterHow;
  /** When it was said, in milliseconds since the epoch; `0` where nothing says. */
  readonly at: number;
}

/**
 * A writer whose words an administrator removed at the console (ADR-0357): the digest of the
 * source's name and their account (`writerDigest`), and the moment it is said until, which is
 * another where they were removed again.
 */
export interface WakeWriterRemoved {
  readonly digest: string;
  readonly until: string;
}

/** What a wake source is given of the runner and of the machine. */
export interface WakeHost {
  /** A secret of the account's store, by name; nothing where it keeps none. */
  secret(name: string): Promise<string | undefined>;
  /**
   * What the account said of where it listens (ADR-0190, ADR-0216, ADR-0323), the places of
   * this source alone: a reply in a thread it follows wakes the agent, a conversation it left
   * out is not gathered for it, and one it follows is, where the source gathers by that. Asked
   * at every event, since the account says it anew while the source runs, with
   * `console agent listen`.
   */
  listens(): readonly WakeListen[];
  /**
   * What the account said of how it takes a writer (ADR-0355), the writers of this source
   * alone, asked at every message as `listens` is. Left out by a host that keeps none: every
   * writer is then taken by the source's own rule.
   */
  writerWords?(): readonly WakeWriterWord[];
  /**
   * Whose words an administrator removed at the console a while ago (ADR-0357), the oldest
   * first: the source lets go once of what it holds of each. Asked as `writerWords` is, the
   * same list until the account's words were read again; nothing while the console was not
   * asked yet, and left out by a host that hears of none.
   */
  removedWriters?(): readonly WakeWriterRemoved[] | undefined;
  /**
   * What the account's settings say of what people outside the console write
   * (`gather.outsiders`, ADR-0354): how often it is handed over, in milliseconds, how many wakes
   * at once one of them causes within an hour, and all of them within a day. Each left out is
   * the source's own.
   */
  outsiders?(): {
    readonly every?: number | undefined;
    readonly hour?: number | undefined;
    readonly day?: number | undefined;
  };
  /** Whether a turn of the agent's is under way: what someone outside the console writes breaks into none (ADR-0356). Left out by a host that cannot say. */
  atWork?(): boolean;
  /**
   * Whether a wake this source raised under that key is not handed to the product yet: one that
   * waits (ADR-0214) is held until something wakes the agent, and a source that raised one for
   * want of a turn to break into looks here whether it was read. Left out by a host that
   * cannot say, where a source raises nothing that waits for that reason.
   */
  holds?(key: string): boolean;
  /**
   * Says the day's counts of what people outside the console wrote to the account (ADR-0354),
   * which the heartbeat carries while the source listens: counts, a moment and a few accounts
   * by their ids, never a name and never a word of a message. Left out by a host that shows
   * none.
   */
  outside?(said: {
    readonly day: number;
    readonly messages: number;
    readonly wakes: number;
    readonly left: number;
    readonly waiting: number;
    readonly most: readonly { readonly writer: string; readonly messages: number }[];
  }): void;
  /**
   * Raises a wake: the console records it, and it reaches the agent in order, the source's own
   * lines under the session's mark and everything else as someone else's words. Answers
   * whether the console took it: a wake raised past what the console takes within an hour is
   * not taken, and reaches nobody by that raise. Where the console could not be reached at
   * all it rejects: each source catches that and takes the wake as not taken. A source that
   * reads back what was written while nothing listened raises it again (ADR-0325), in four
   * passes at the most, and lets it go then; any other lets it go at once.
   */
  raise(wake: RaisedWake): Promise<boolean>;
  /**
   * The moment, in milliseconds since the epoch, by the runner's clock: what a source counts
   * an interval of its own by. Left out by a host that says none, where a source does nothing
   * at an interval.
   */
  now?(): number;
  /**
   * How long a source lets what it gathers wait before it hands it over (ADR-0216), in
   * milliseconds, as the account's settings say (`gather`). Left out, the source's own default.
   */
  gatherEvery?(): number;
  /**
   * Says that the source took a message it will raise a wake for (ADR-0170), before it reads
   * anything for that wake: the agent is shown as thinking it over from here, and not from when
   * the wake went up, which is as much later as those reads take. Answers what ends the word,
   * called once the wake was raised or will not be: one that went up is shown from then on as
   * any wake on its way is, and one that did not leaves nothing shown. A word never ended
   * lapses by itself within the minute. Left out by a host that shows nothing before a wake.
   */
  heard?(): () => void;
  /**
   * What the source keeps from one run of its own to the next, under names of its own, and from
   * one runner to the one started after it where the machine keeps it (ADR-0166): the ids and
   * the moments of what it brought the agent, of what waits to be handed over gathered
   * (ADR-0216), and of its own listening, which it writes about once a minute while a
   * connection stands (ADR-0325). Never a secret, and never a word of a message. One map for
   * every run of a source in one runner. A name and what stands under it are two hundred
   * characters each at the most: of a longer one the runner started after finds neither.
   */
  readonly kept: Map<string, string>;
  /**
   * When the conversation the agent goes on with began, in milliseconds since the epoch
   * (ADR-0166): at a reset, with a new day where the desk says so, in a session whose product
   * goes on with none, and when the product put it in fewer words. What the agent was handed
   * before that moment its conversation holds no more, so a source counts nothing from before
   * it as brought. 0 where nothing says when; left out by a host that says nothing of it, which
   * a source reads as 0.
   */
  began?(): number;
  /** A line for whoever reads the runner's own output: never what a message says. */
  log(line: string): void;
  /**
   * Says how the source stands, which the account's page shows (ADR-0144): listening, or not
   * yet, with why in a few words of the source's own. Never what a message says. `reason` is
   * the name of the reason where it is one of these: the page says it in its reader's language
   * in place of the words, which the command shows. `places` says how each stands, where it
   * listens at several of which one can fail alone, those that matter most first.
   */
  stands(
    state: "connected" | "waiting",
    why?: string,
    reason?: WakeSourceReason,
    places?: readonly WakePlace[],
  ): void;
  /**
   * Says how the source's gathering stands (ADR-0216), which the heartbeat carries while the
   * source listens and `console agent <handle>` shows: whether the account's store keeps what
   * the source reads a conversation with, how many conversations hold something that waits to
   * be read, how many could not be read (`refused`), the messenger refusing the read or failing
   * at it, and when it last gathered or began to, in milliseconds since the epoch. Counts and a moment: never a conversation's name, and never
   * a word of a message. Left out by a host that shows none.
   */
  gathers?(said: {
    readonly reads: boolean;
    readonly waiting: number;
    readonly refused: number;
    readonly at: number | undefined;
  }): void;
  /**
   * Asks an address of the source's messenger. `body` is what a call that writes sends, as its
   * text. Of the answer, what it says as JSON, and beside it the status of the answer and its
   * headers where the host has them: a messenger that asks to be left alone for a while says so
   * there.
   */
  fetch(
    url: string,
    init: {
      readonly method: string;
      readonly headers: Readonly<Record<string, string>>;
      readonly body?: string | undefined;
      readonly signal: AbortSignal;
    },
  ): Promise<{
    json(): Promise<unknown>;
    readonly status?: number | undefined;
    readonly headers?: { get(name: string): string | null } | undefined;
  }>;
  socket(url: string): WakeSocket;
  /** Waits so long, or less where the signal ends the wait. */
  wait(ms: number, signal: AbortSignal): Promise<void>;
  /**
   * Who accounts at the source's messenger are, as the console knows them (ADR-0164), in the
   * order asked: the one way a source learns that an account is a member's, or a supervisor's.
   * It is the console's answer to the account's own sign-in, and nothing a message, a name or
   * the messenger says stands in for it. Left out, or rejecting, where the console says nothing
   * of it, one older than this say: the source then says of an account what the messenger does.
   */
  writers?(accounts: readonly WakeAccount[], signal: AbortSignal): Promise<readonly WakeWriter[]>;
}

/**
 * How an agent stands to whoever waits for it where a wake source listens (ADR-0170), as the
 * runner says it and the source shows it where it can:
 *
 * - `idle`: nothing to show. With `last`, the runner ends and says nothing after it: what the
 *   source showed is taken back now or not at all;
 * - `thinking`: what that source raised reached the runner, and the turn it began is under way;
 * - `working`: the agent has been at work for longer than the settings give a turn before it
 *   is said, whatever woke it, sub-agents in its background among it;
 * - `limited`: the usage limit of its product stopped it, until the moment `until` where the
 *   product said one, in milliseconds since the epoch.
 */
export type AgentStatus =
  | { readonly state: "idle"; readonly last?: boolean | undefined }
  | { readonly state: "thinking" }
  | { readonly state: "working" }
  | { readonly state: "limited"; readonly until?: number | undefined };

/**
 * What the settings say of how each of them is shown, under `status`: an emoji by its name
 * and a line of words, each the source's own where the desk says none. `back` is what the
 * words of `limited` go on with where the moment is known, `{time}` in it standing for the
 * moment.
 */
export interface StatusWords {
  readonly thinking?: StatusLook | undefined;
  readonly working?: StatusLook | undefined;
  readonly limited?: (StatusLook & { readonly back?: string | undefined }) | undefined;
}
export interface StatusLook {
  readonly emoji?: string | undefined;
  readonly text?: string | undefined;
}

/** A module that raises wakes from outside the console. `console`, the console's own stream of signals, is the runner's own. */
export interface WakeSource {
  readonly name: string;
  /**
   * Listens until it ends or the signal does, raising a wake for what is said to the agent. A
   * source that ended is started again by the runner, after a while. `console` has none.
   */
  run?(host: WakeHost, signal: AbortSignal): Promise<void>;
  /**
   * The place the words after the source's name in a key name (ADR-0190), as the source's wakes
   * spell a conversation and a thread of one, or nothing for what names none: asked by the
   * account's own command before the console is told where the account listens, and by the
   * runner of what the console keeps. Left out by a source that listens nowhere by a word.
   */
  place?(
    where: string,
  ): { readonly conversation: string; readonly thread?: string | undefined } | undefined;
  /**
   * The account the words after the source's name in a word of a writer name (ADR-0355), as the
   * source's wakes spell whoever wrote, or nothing for what names none: asked by the account's
   * own command before the console is told, and by the runner of what the console keeps. Left
   * out by a source that takes every writer alike.
   */
  writer?(named: string): string | undefined;
  /**
   * Reads the latest of what was said where a wake of the source's was raised, named as the
   * wake's key names it after the source's own name: for the account's own command, where a wake
   * carried less than the agent needs. Left out by a source that reads nothing.
   */
  read?(
    host: Pick<WakeHost, "secret" | "fetch" | "writers"> & Partial<Pick<WakeHost, "kept">>,
    where: string,
    options: {
      /** How many of the latest messages are asked for, held to the source's own bounds; its own number where none is said. */
      readonly limit?: number | undefined;
      /** After how many characters of one message it is cut, with `--full` named beside it; where none is said, `--full` was asked for: each is given whole, up to what a message at the messenger holds, and every command the answer names says `--full` too. */
      readonly most?: number | undefined;
      /** The moment of a message, as the messenger spells one: what was written after it alone is read. */
      readonly after?: string | undefined;
      /**
       * A command of the console's as the account runs it next: with where the console is and
       * who acts there, as the command that asks was given them. A source writes each command
       * it names in its answer through it; left out, the command stands as it is.
       */
      readonly line?: ((command: string) => string) | undefined;
      /** The moment the read is asked at, in milliseconds since the epoch: how long ago a message was written is said by it. */
      readonly now: number;
      readonly signal: AbortSignal;
    },
  ): Promise<WakeRead>;
  /**
   * Sends the account's words where a wake of the source's was raised, as the account itself
   * (ADR-0192), named as the wake's key names the place after the source's own name: for the
   * account's own command, which hands it what the source keeps as the runner last wrote it,
   * where it finds that. Told the last message the account read there (`seen`), it checks
   * at the moment of sending, and sends nothing where anyone else wrote there since. Left out by
   * a source that sends nothing.
   */
  say?(
    host: Pick<WakeHost, "secret" | "fetch" | "writers"> & Partial<Pick<WakeHost, "kept">>,
    where: string,
    options: {
      /** The words to send, in Markdown as it is written everywhere. */
      readonly words: string;
      /** The moment of the last message the account read there, as the messenger spells one; left out, nothing is checked. */
      readonly seen?: string | undefined;
      /**
       * The name of a thread to open there and send the words into (ADR-0326), at a messenger
       * where a thread is another thing than a reply; a source whose messenger has none such
       * sends nothing and says so (`no_threads`). Left out, none is opened.
       */
      readonly thread?: string | undefined;
      /** With `thread`: a thread only its members read, the accounts the words name among them. */
      readonly private?: boolean | undefined;
      /** As a read takes it. */
      readonly line?: ((command: string) => string) | undefined;
      /** The moment it is asked at, in milliseconds since the epoch: how long ago a message was written is said by it. */
      readonly now: number;
      readonly signal: AbortSignal;
    },
  ): Promise<WakeSaid>;
  /**
   * Who alone reads what is said at a place, beside the account itself (ADR-0398): the other end
   * of a direct conversation, as one account of each workspace the console may know them by, as
   * the source asks who wrote. Nobody where more read there or may later, a channel, a group, a
   * thread of either, where the other end is of another organization, or where the messenger does
   * not say. The account's own command asks before it lets a secret through there, and a source
   * that leaves this out lets none.
   */
  onlyReader?(
    host: Pick<WakeHost, "secret" | "fetch"> & Partial<Pick<WakeHost, "kept">>,
    where: string,
    options: { readonly signal: AbortSignal },
  ): Promise<readonly WakeAccount[]>;
  /**
   * Shows how the agent stands, where the source's messenger has a place for it (ADR-0170): the
   * runner decides which, and the source how. Said when it changes, and again every half
   * minute while it stands, so that a source keeps what it shows from lapsing and tries again
   * what failed; with the host the source runs with, the same one every time. It never rejects
   * for what the messenger answered, and what it cannot show costs the agent nothing: said
   * once, in the runner's lines. Left out by a source that shows nothing.
   */
  show?(
    host: Pick<WakeHost, "secret" | "fetch" | "wait" | "log" | "kept">,
    status: AgentStatus,
    options: {
      /** What the settings say of the emoji and the words. */
      readonly words: StatusWords;
      /** The language of the workspace, where the runner knows it: the source's own words are in it where it has them. */
      readonly language?: string | undefined;
      /** The moment, in milliseconds since the epoch. */
      now(): number;
      /** A moment as people read one, in the workspace's zone: the hour and the minute, with the day where it is not within the day to come. */
      time(at: number): string;
      /** Ends when the runner does, and with the last thing said a few seconds after it. */
      readonly signal: AbortSignal;
    },
  ): Promise<void>;
}

/** What a service is told of the runner it keeps running. */
export interface ServiceInput {
  /** The desk, absolute: where the runner is started. */
  readonly desk: string;
  /** The home directory of the OS account the runner runs in, and the account's number where the system has one. */
  readonly home: string;
  readonly uid: number | undefined;
  /** The name of that OS account, for a service that names it: a task of Windows is the machine's, called by whose it is. */
  readonly user?: string | undefined;
  /** What starts the runner: the runtime, the command and its words, absolute where they are files. */
  readonly program: readonly string[];
  /** Where the runner's process, and the product it starts, look for programs. */
  readonly path: string | undefined;
}

/** A command a service has run. */
export interface ServiceCommand {
  readonly command: string;
  readonly args: readonly string[];
  /** What is added to the environment it runs in. */
  readonly env?: Readonly<Record<string, string>> | undefined;
  readonly mayFail?: boolean | undefined;
  /** For one that may fail: what is left to do where it did, in a sentence. */
  readonly otherwise?: string | undefined;
  /**
   * How many times it is tried, a second apart, until it succeeds: for the first command after
   * one the system answers before it has done what was asked. Once where nothing is said.
   */
  readonly tries?: number | undefined;
}

/**
 * What a service writes and runs to keep a runner running. Nothing of `files` and `commands`
 * needs an administrator's rights; what does is said apart, as `administrator`.
 */
export interface ServicePlan {
  /** Whole files, each with the mode it is written in. */
  readonly files: readonly {
    readonly path: string;
    readonly text: string;
    readonly mode: number;
  }[];
  /**
   * Commands, in order; one that fails where nothing was there before says so. One that may fail
   * and did says what is left to do, where it names it: the setup prints that, and goes on.
   */
  readonly commands: readonly ServiceCommand[];
  /**
   * What has the system read files written again, without ending the runner that may be
   * running under the service: run by a refresh that changed one. None where the system reads
   * a file only when it loads the service.
   */
  readonly reread?: readonly ServiceCommand[] | undefined;
  /** Where the runner's own lines are kept, for whoever looks when it is not heard from. */
  readonly log: string;
  /** What to look at when a command did not succeed, in a sentence. */
  readonly failing: string;
  /** When files written again are read, where the commands are not run: the end of a sentence. */
  readonly reload: string;
  /**
   * What is left to an administrator of the machine, where the service takes one (ADR-0189):
   * the unit as the system reads it, which the account reads and only an administrator writes;
   * the text it holds once that is done, which one of `files` holds too; and the one whole
   * line, for a shell of the administrator's own, that puts it there and loads it, in plain
   * commands whose every word is written out (ADR-0305). Whoever sets the machine up runs none
   * of it and says the line, until the unit holds that text.
   */
  readonly administrator?:
    | { readonly unit: string; readonly text: string; readonly line: string }
    | undefined;
}

/**
 * The variable a service's keeper names its own process in, by number, on a system that ends a
 * keeper and leaves what it started: a runner told so looks for that process, and stops when it
 * is gone.
 */
export const KEEPER_VARIABLE = "CONSOLE_RUNNER_KEEPER";

/**
 * What a process sees of itself that says what keeps it (ADR-0292): its environment, the
 * process that started it, by number, its OS account with that account's home, and whether a
 * file is there.
 */
export interface KeeperLook {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly parent: number;
  readonly user: string;
  readonly home: string;
  exists(path: string): Promise<boolean>;
}

/** What keeps a runner running, as the runner says it of itself (ADR-0292). */
export interface RunnerKept {
  /** The service that keeps it, by its name; `null` where none of the command's does. */
  readonly by: string | null;
  /**
   * Whether what keeps it ends with a login session of its OS account: `true` where a logout,
   * or the end of what draws the screen, ends the runner until the account logs in again;
   * `false` where it outlives every login; `null` where nothing says.
   */
  readonly login: boolean | null;
}

/** A module that keeps the runner running across restarts of the machine. */
export interface Service {
  readonly name: string;
  /** The platforms it keeps a runner running on, as the runtime names them (`darwin`). */
  readonly platforms: readonly string[];
  /**
   * Whether a setup writes it only where it is named (ADR-0189): one that takes an
   * administrator of the machine, say. Of the others, the first of a platform by name is what a
   * setup writes where none is named.
   */
  readonly named?: boolean | undefined;
  /**
   * Whether the runner it keeps is in no login of its OS account: started with the machine,
   * with nobody logged in, and so with no screen and no keychain a login unlocks.
   */
  readonly withoutLogin?: boolean | undefined;
  /** What to write and to run; or why it cannot, in a few words. */
  plan(input: ServiceInput): ServicePlan | { readonly problem: string };
  /**
   * The `PATH` in a file this service planned before, for a setup that runs again and goes on
   * from it; nothing where the file holds none, and `null` where it says one in a way that is not
   * known for sure, as whoever changed it by hand may have. `home` is that of the OS account. A
   * service that has none of this is written the `PATH` the setup runs with, each time.
   */
  pathIn?(text: string, home: string): string | null | undefined;
  /**
   * Whether it keeps the process that asks, by what that process sees of itself, and whether a
   * runner kept so ends with a login session of its OS account (ADR-0292). Nothing where it
   * does not keep the process. A service that cannot tell has none of this, and a runner on its
   * platform then says nothing of what keeps it unless another service says it does.
   */
  keeping?(seen: KeeperLook): Promise<{ readonly login: boolean | null } | undefined>;
}

/** A module that keeps one agent apart from another on a machine, and says whose the runner is. */
export interface Boundary {
  readonly name: string;
  /** The OS account the runner runs in. */
  user(): string;
}
