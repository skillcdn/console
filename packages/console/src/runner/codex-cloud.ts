import { ENVIRONMENT_PAGES, environmentAddress, isNoEnvironment } from "../cloud-place.js";
import { codexProbe, SIGN_IN, word } from "./codex.js";
import { cloudEnvironmentOf } from "./config.js";
import { beganOf, wait, waitFrom } from "./process.js";
import {
  conversationAnew,
  errorLine,
  limitMet,
  lineEvent,
  noSessionSince,
  notSignedIn,
  notStarted,
  processEnded,
  turnFailed,
  withWhy,
} from "./record-line.js";
import type { DriverHost, Scratch } from "./registry.js";
import {
  type Child,
  type Driver,
  type DriverEvent,
  type DriverMessage,
  type DriverSession,
  errorsShown,
  type Picture,
  plainCut,
  plainCutEnd,
  type StartOptions,
  type TurnTokens,
} from "./types.js";
import { saysUsageLimit } from "./usage.js";

// The `codex-cloud` driver (docs/specs/runner/the-codex-cloud-driver.md; ADR-0382): Codex at
// work on its provider's machines, spoken to by the product's own binary, unmodified, on the
// runner's. A session starts no process. A message is one call of `codex exec --cloud`, which
// begins a thread there or goes on with one, prints what the agent says as JSON, a line each,
// and ends with the turn; the words go in on its standard input, never as an argument. The
// call runs in a folder of the driver's own, which holds nothing but the pictures of its
// messages, so that nothing of the desk is the command's to read, and is handed no secret.
//
// Written from what the binary did when it was run signed in (0.180.0-alpha.5.1, on Windows,
// 2026-12-28): a thread begun and gone on with, the words on standard input, a picture with a
// thread begun and with one gone on with, a turn that failed for its model, a call ended in a
// turn and the thread gone on with after, and each refusal the driver reads, in the product's
// own words. 0.180.0 since, on Linux under a console's own runner (2026-12-31), in an
// environment of an account's. What the binary prints is data: read by shape, never run, and shown through the
// session's cut.

/** The words every call begins with: the product's own run of one turn, on its provider's machines. */
const CLOUD = ["exec", "--cloud"] as const;
/** What every call ends with: events as JSON, no repository asked of the folder, and the words on standard input. */
const READS = ["--json", "--skip-git-repo-check"] as const;
/**
 * The levels of effort the product takes for a turn there, as it says them where it refuses
 * another (`Unsupported --effort level for --cloud. Try low, medium, or high.`). Another level
 * is left unsaid, and the thread's own stands.
 */
const EFFORTS: readonly string[] = ["low", "medium", "high"];
/** The product takes no message for a thread while a turn runs in it: nothing was sent. */
const ACTIVE = /already has an active turn/i;
/**
 * What it says where nobody is signed in to it, beside what the `codex` driver reads as that:
 * its own words, seen, and the status a service answers with to a caller it does not know,
 * which was not seen.
 */
const SIGNED_OUT = /sign in with chatgpt|RpcStatus \{ code: 16\b/i;
/**
 * The provider takes no such thread: the id is none of a thread's, or it answers the step that
 * opens one with its status for an argument it refuses, which is what it answered for a thread
 * it does not keep (both seen), or with the one for what is not there (not seen). Another
 * status, of a service that could not be reached say, leaves the conversation as it is.
 */
const NO_THREAD =
  /requires a thread UUID|thread\/resume failed[\s\S]{0,400}RpcStatus \{ code: (?:3|5)\b/i;
/**
 * The provider begins no thread in the environment it was named: the step that begins one is
 * answered with its status for an argument it refuses, which is what it answered for an
 * environment it does not have (seen), or with the one for what is not there, or for what the
 * caller may not use (neither seen). It does not say which argument, nor why.
 */
const NO_PLACE = /thread\/start failed[\s\S]{0,400}RpcStatus \{ code: (?:3|5|7)\b/i;
/**
 * The step that asks for a turn, as the product names a step that failed (`thread/start
 * failed`, `thread/resume failed`, both seen): a call that ends naming this one may have sent
 * the message, whatever it printed. Not seen.
 */
const TURN_ASKED = /\bturn\/start\b/i;
/**
 * How long a message waits before it is tried again while a turn runs in its thread: five
 * seconds, ten, twenty, then every minute. A turn there is not the runner's to stop, and may
 * be one that a call before this one began.
 */
const HOLD_MS: readonly number[] = [5_000, 10_000, 20_000, 60_000];
/** For how long in all: past it the message is the runner's again, to try after its cool-down. */
const HOLD_AT_MOST_MS = 2 * 3_600_000;
/**
 * How long a call that was asked to end is given before it is ended by force. Asked first,
 * always: the command may be a script in front of the program, as a registry installs it,
 * which passes on what it is asked and cannot pass on that it was ended by force. The program
 * then stays with the output open, and the call is read to no end.
 */
const END_MS = 2_000;
/** How long a call is given to end by itself once it said its turn over, before it is ended. */
const OVER_MS = 10_000;
/**
 * How long a call is given to name its thread. The real product named one 27 to 36 seconds
 * after a call began: ten minutes is a provider that does not answer, and none that is slow.
 * Nothing was sent by then, since the product prints the thread before it asks for a turn, so
 * the call is ended and its message is the runner's again; without the bound a call that
 * prints nothing and does not end holds every signal after it, for as long as the runner runs.
 */
const OPEN_MS = 10 * 60_000;
/**
 * What the record says of a call the driver ended at an interrupt before it named a thread.
 * The product refused nothing, and is not said to have: the driver ended the call itself.
 */
const INTERRUPTED =
  "The call was ended at an interrupt, before the product named a conversation: nothing was sent, and what it carried is handed over again.";
/** Why a call was ended that named no thread in the time one is given: the words under the record's line. */
const NOT_NAMED =
  "The call named no conversation in the time a call is given for it, and was ended: nothing was sent.";
/** How many kinds the driver says it has no reading for. */
const MAX_UNKNOWN = 8;
/**
 * The product refused a call for a file it could not read, in the system's own words and
 * language with the system's number after them, and nothing before them: what it says of a
 * picture it was named, before it opens a thread (seen: `(os error 2)`).
 */
const FILE_REFUSED = /(?:^|\n)Error: [^:\n]*\(os error \d+\)$/;
/**
 * The product refused a call for a picture it read and does not take, before it opened a
 * thread: one that is none to it, or whose data does not decode (both seen, of a file that
 * holds no picture and of a PNG that is broken inside). It says nothing of the next picture.
 */
const PICTURE_REFUSED =
  /(?:^|\n)Error: (?:unsupported image `|failed to decode image at picture-\d)/;
/**
 * What it says before it opens a thread, or as it does, that is of something else than a
 * picture: the step that opens the thread, which comes after the pictures were read, the
 * thread, the environment and the model it keeps, the effort, and a word of the call it does
 * not take. That nobody is signed in and that a limit is reached are read apart.
 */
const OF_SOMETHING_ELSE =
  /\bthread\/(?:start|resume)\b|\bthread UUID\b|\bsaved environment\b|--effort\b|unexpected argument/i;
/** What the record says as a call that carried pictures is made again without them. */
const PICTURES_REFUSED =
  "The product refused a call that carried pictures, before it named a conversation: nothing was sent, and what it carried is handed over again without them.";
/** The ending a picture's file is given, by its kind: a name of the driver's own, never the sender's. */
const PICTURE_ENDINGS: Readonly<Record<string, string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
};

type Json = Record<string, unknown>;
/**
 * What one call said: whether it printed the thread, a `thread.started` line of its own and no
 * other line, since the product prints the thread before it asks for a turn (ADR-0382); and of
 * its turn, that it completed, with what it read, or why it failed.
 */
interface Turn {
  /** Whether the call printed a line of any kind on its standard output. */
  printed: boolean;
  opened: boolean;
  done: boolean;
  failed?: string;
  tokens?: TurnTokens | undefined;
}
const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const count = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined;

/**
 * What a turn read, as the product counted it: nothing where it counted nothing, which is what
 * it prints of every turn on its provider's machines (ADR-0391).
 */
function tokensOf(usage: unknown): TurnTokens | undefined {
  if (!isObject(usage)) {
    return undefined;
  }
  const read = count(usage.input_tokens);
  return read === undefined || read === 0
    ? undefined
    : {
        read,
        cached: count(usage.cached_input_tokens),
        written: count(usage.output_tokens),
        context: undefined,
      };
}

/** Why no thread is begun, where the settings name no environment that one begins in: the product would take its default machine, which holds nothing of the account's, and the turn would end well there. */
const NO_ENVIRONMENT =
  "Without one the product begins in its default machine, with no desk and no sign-in to the console, so nothing was sent. Say the address of the account's environment on its page at the console, or its whole id as cloud.environment.";

/** The words a call is started with: for a thread to go on with, or for one to begin. */
export function cloudArguments(asked: {
  readonly thread: string | undefined;
  readonly environment: string | undefined;
  readonly model: string | undefined;
  readonly effort: string | undefined;
  readonly pictures: readonly string[];
}): string[] {
  return [
    ...CLOUD,
    // A thread keeps the environment and the model it began with: the product refuses either
    // beside `resume`, before anything is sent.
    ...(asked.thread === undefined
      ? asked.environment === undefined
        ? []
        : ["--env", asked.environment]
      : ["resume", asked.thread]),
    // Each picture by its own flag, an option after the last: the flag takes every word up to one.
    ...asked.pictures.flatMap((path) => ["-i", path]),
    ...READS,
    ...(asked.thread !== undefined || asked.model === undefined ? [] : ["-m", asked.model]),
    ...(asked.effort === undefined ? [] : ["--effort", asked.effort]),
    "-",
  ];
}

/** How one call ended, for what the session does next. */
type Outcome =
  /** The turn is over: it completed, or the product said that it failed. */
  | "over"
  /** A turn runs in the thread: nothing was sent, and the message is tried again. */
  | "active"
  /** The provider has the thread no more: a new one begins, with the same message. */
  | "anew"
  /**
   * The driver ended the call at an interrupt before it named a thread: nothing was sent and
   * the product refused nothing, so what it carried is handed over again at once, with what waits.
   */
  | "interrupted"
  /**
   * The product refused the call before it named a thread, and a picture it carried may be why:
   * nothing was sent, and what it carried is handed over again at once without its pictures.
   */
  | "unshown"
  /** The session cannot go on, and said why. */
  | "ended"
  /** The session is being stopped. */
  | "stopped"
  /** Nothing says whether the product took the message, or the limit stopped it: the session waits for the next. */
  | "waits";

function sessionOf(
  host: {
    readonly spawn: DriverHost["spawn"];
    readonly command: string;
    readonly cwd: string;
    readonly scratch: DriverHost["scratch"];
    /** Whether the product refused a picture as a file, of whichever session of the driver, and what says that it did. */
    readonly pictures: { refused(): boolean; refuse(): void };
    /** Whether it was not said yet, by whichever session of the driver, that this conversation is in use and the one the settings name is not. */
    readonly notUsed: (conversation: string) => boolean;
    /** The environment a thread begins in, as the settings name it. */
    readonly environment: string | undefined;
    /** The thread the account's settings name: where its conversation begins, while the runner keeps none. */
    readonly named: string | undefined;
    /** Whether the settings name, as either of the two, something that is none: nothing is begun in its place. */
    readonly misnamed: { readonly environment: boolean; readonly thread: boolean };
    readonly holdMs: readonly number[];
    readonly holdAtMostMs: number;
    readonly overMs: number;
    /** The clock the session waits by: the machine's, or a test's. */
    readonly now: () => number;
    readonly wait: (ms: number) => Promise<"timeout">;
    readonly openMs: number;
  },
  options: StartOptions,
): DriverSession {
  const said: DriverEvent[] = [];
  let reader: (() => void) | undefined;
  const emit = (...events: DriverEvent[]): void => {
    said.push(...events);
    reader?.();
    reader = undefined;
  };
  async function* events(): AsyncGenerator<DriverEvent> {
    for (;;) {
      const next = said.shift();
      if (next === undefined) {
        await new Promise<void>((resolve) => {
          reader = resolve;
        });
        continue;
      }
      yield next;
      if (next.type === "ended") {
        return;
      }
    }
  }

  const cut = options.cut ?? plainCut;
  const cutEnd = options.cutEnd ?? plainCutEnd;
  /**
   * The thread the session goes on with, once one is known: the conversation the runner keeps,
   * or, where it keeps none and let none go, the one the account's settings name. A reset
   * begins a thread of its own (ADR-0382): the settings say where a conversation begins, and
   * not what it is for ever. Another one named since is gone to, once (ADR-0392): the runner
   * then lets its own go, and none is resumed.
   */
  let thread = word(options.resume) ?? (options.fresh === true ? undefined : host.named);
  /**
   * The model the thread was begun with, `null` for none said: the one of the call that began
   * it, or what the runner kept with the conversation. Nothing while it is not known, of a
   * thread that was not begun under this driver's eyes: the product does not say which model a
   * thread runs.
   */
  let threadModel: string | null | undefined =
    word(options.resume) === undefined ? undefined : options.begunWith;
  /** Whether no turn is known to have begun in the thread: what is said as a conversation begins is still to be said. */
  let isNew = thread === undefined || options.unbegun === true;
  /** The call under way that begins a thread, with the model it said: the one the thread it opens runs. */
  let opening: { readonly model: string | null } | undefined;
  /** The conversation the runner holds for the session: the one it asked for, then the last one said to it. */
  let known = word(options.resume);
  let choice = { model: word(options.model), effort: word(options.effort) };
  /** The messages no call was begun with yet. */
  let waiting: DriverMessage[] = [];
  /** How many messages the session was handed: with none of them waiting, what a turn's end is an end for. */
  let given = 0;
  /** Whether a call, or the wait before one is tried again, is under way. */
  let busy = false;
  /** The call under way, and whether the product said in it that a turn began. */
  let child: Child | undefined;
  let began = false;
  /** Ends the call under way as one that named no thread, at an interrupt or once its time is over: nothing where it named one, or none is under way. */
  let giveUp: ((why: "interrupt" | "time") => void) | undefined;
  /** Whether the session is over, and whether it was told to end. */
  let over = false;
  let stopping = false;
  /** What ends a wait at once where the session is stopped in it. */
  let wake: (() => void) | undefined;
  let folder: Scratch | undefined;
  let making: Promise<Scratch> | undefined;
  /** The pictures kept as files, each under its name, and the numbers of the names taken. */
  const kept = new WeakMap<Picture, { readonly name: string; readonly number: number }>();
  const numbers = new Set<number>();
  /** The pictures of messages under way that the product is not handed: each message goes in its other words. */
  const leftOut = new WeakSet<Picture>();
  let opened = false;
  /** Whether it was said, of the turn under way, that nothing here stops it; and which models were said to wait for a new conversation. */
  let goesOnSaid = false;
  const modelsSaid = new Set<string>();
  const unknown = new Set<string>();
  /** What the last call's turn read, where the product counted it. */
  let lastTokens: TurnTokens | undefined;
  /** The calls under way, one after another, for whoever waits for the last to end. */
  let pumping: Promise<void> | undefined;

  const effortOf = (): string | undefined =>
    choice.effort !== undefined && EFFORTS.includes(choice.effort) ? choice.effort : undefined;
  const runs = (): DriverEvent => ({
    type: "running",
    // A thread keeps the model it began with, which the product does not say: the one this
    // driver began it with where that is known, and nothing else of a thread gone on with.
    // While a call opens a thread, the model of that call, whatever was chosen since.
    model:
      thread !== undefined
        ? (threadModel ?? null)
        : opening !== undefined
          ? opening.model
          : (choice.model ?? null),
    effort: effortOf() ?? null,
    version: null,
  });

  /**
   * Says, once for a model in a session, that the thread does not run the model chosen
   * (ADR-0382): as it is chosen, and as the thread is named, for a choice made while the thread
   * opened or before a session that goes on with a thread begun with another. Where the model
   * the thread began with is not known, the one the session started with stands for it.
   */
  const saysKept = (): void => {
    const model = choice.model;
    const stands = threadModel === undefined ? word(options.model) : threadModel;
    if (thread === undefined || model === undefined || model === stands || modelsSaid.has(model)) {
      return;
    }
    modelsSaid.add(model);
    emit(
      lineEvent(
        "model_kept",
        "The product keeps the model a conversation began with: the model chosen is taken once a new conversation begins.",
        { model },
      ),
    );
  };

  const end = (how: "exited" | "crashed"): void => {
    if (over) {
      return;
    }
    over = true;
    waiting = [];
    emit({ type: "ended", how });
    void folder?.remove();
  };

  /** Ends a call: asked first, and by force where it has not ended a while after. */
  const endCall = async (mine: Child): Promise<void> => {
    mine.kill("SIGTERM");
    if ((await Promise.race([mine.exited, host.wait(END_MS)])) === "timeout") {
      mine.kill("SIGKILL");
    }
  };

  /** The session cannot go on: said once, with why, and the session is over. */
  const cannot = (why: DriverEvent, reason: "start" | "sign_in"): Outcome => {
    emit(why, { type: "cannot_go_on", state: "failed", reason });
    end("crashed");
    return "ended";
  };

  /** The agent cannot go on for now: the runner keeps what was sent for its return, what waits here among it, and the session stays. */
  const waitsWith = (why: DriverEvent, reason: "usage_limit" | "crashed"): Outcome => {
    waiting = [];
    emit(why, { type: "cannot_go_on", state: "failed", reason, messages: given });
    return "waits";
  };
  const limited = (why: string): Outcome => waitsWith(limitMet(why), "usage_limit");

  /** Says once that the product printed something of a kind the driver has no reading for, a few kinds at the most. */
  const unread = (what: string, kind?: string): void => {
    if (!unknown.has(what) && unknown.size < MAX_UNKNOWN) {
      unknown.add(what);
      emit({ type: "unknown", what, ...(kind === undefined ? {} : { kind }) });
    }
  };

  /** One line of what the call printed. */
  const read = (line: string, messages: number, turn: Turn): void => {
    let event: unknown;
    try {
      event = JSON.parse(line);
    } catch {
      event = undefined;
    }
    if (!isObject(event) || typeof event.type !== "string") {
      if (line.trim().length > 0) {
        unread("a line that is no event of its stream");
      }
      return;
    }
    switch (event.type) {
      case "thread.started": {
        turn.opened = true;
        const id = word(typeof event.thread_id === "string" ? event.thread_id : undefined);
        if (id === undefined) {
          return;
        }
        const first = !opened;
        opened = true;
        thread = id;
        if (opening !== undefined) {
          // The thread this call began runs the model the call said, whatever was chosen since.
          threadModel = opening.model;
          opening = undefined;
        }
        if (first || id !== known) {
          const anew = known !== undefined && known !== id;
          known = id;
          emit(
            // One begun in place of the conversation the runner holds is a new one to the
            // runner. The model it was begun with is the runner's to keep with it.
            {
              type: "conversation",
              id,
              ...(anew ? { anew: true } : {}),
              ...(threadModel === undefined ? {} : { model: threadModel }),
              ...(isNew ? { unbegun: true } : {}),
            },
            ...(first
              ? [
                  lineEvent("started", "The product started.", {
                    model: threadModel ?? null,
                    effort: effortOf() ?? null,
                    version: null,
                  }),
                ]
              : []),
          );
        }
        saysKept();
        return;
      }
      case "turn.started": {
        if (!began) {
          began = true;
          isNew = false;
          emit(
            ...Array.from(
              { length: messages },
              (): DriverEvent => ({ type: "taken", begins: true }),
            ),
          );
        }
        return;
      }
      case "item.completed": {
        const item = isObject(event.item) ? event.item : {};
        if (item.type === "agent_message") {
          if (typeof item.text === "string" && item.text.length > 0) {
            const phase = word(typeof item.phase === "string" ? item.phase : undefined);
            emit({
              type: "event",
              kind: "assistant",
              text: item.text,
              ...(phase === undefined ? {} : { data: { phase } }),
            });
          }
          return;
        }
        const kind = word(typeof item.type === "string" ? item.type : undefined);
        unread(
          kind === undefined
            ? "an item of a kind with no plain name"
            : `an item of the kind "${kind}"`,
          kind,
        );
        return;
      }
      case "item.started":
      case "item.updated":
        return;
      case "turn.completed": {
        turn.done = true;
        turn.tokens = tokensOf(event.usage);
        return;
      }
      case "turn.failed": {
        const error = isObject(event.error) ? event.error : {};
        turn.failed = typeof error.message === "string" ? error.message : "";
        return;
      }
      case "error": {
        if (typeof event.message === "string" && event.message.length > 0) {
          emit({ type: "event", kind: "error", text: cut(event.message, 4000) });
        }
        return;
      }
      default: {
        const kind = word(event.type);
        unread(
          kind === undefined
            ? "an event of a kind with no plain name"
            : `an event of the kind "${kind}"`,
          kind,
        );
      }
    }
  };

  /** The driver's own folder, made once where the host makes one: the calls run in it, and the pictures are its files. */
  const folderOf = async (): Promise<Scratch | undefined> => {
    if (folder !== undefined || host.scratch === undefined) {
      return folder;
    }
    making ??= host.scratch();
    try {
      const made = await making;
      if (over) {
        // The session ended while it was made: nothing is left behind.
        void made.remove();
        return undefined;
      }
      folder = made;
    } finally {
      making = undefined;
    }
    return folder;
  };

  /**
   * Keeps a picture as a file of the driver's own folder, under a name of the driver's own and
   * never the sender's: what the command reads one from, by that name alone, from the folder
   * it runs in. Nothing where the product is handed none: a kind the driver has no ending for,
   * no folder, a file that could not be written, a product that refused one as a file.
   */
  const keepPicture = async (picture: Picture): Promise<string | undefined> => {
    if (over || host.pictures.refused()) {
      return undefined;
    }
    const had = kept.get(picture);
    if (had !== undefined) {
      return had.name;
    }
    const ending = PICTURE_ENDINGS[picture.contentType];
    if (ending === undefined) {
      return undefined;
    }
    // The lowest number free, taken before the file is written: two kept at once are two files.
    let number = 1;
    while (numbers.has(number)) {
      number += 1;
    }
    numbers.add(number);
    const name = `picture-${number}.${ending}`;
    try {
      const mine = await folderOf();
      if (mine === undefined) {
        throw new Error("no folder");
      }
      await mine.write(name, picture.bytes);
    } catch {
      numbers.delete(number);
      return undefined;
    }
    kept.set(picture, { name, number });
    return name;
  };

  /** The names of the pictures of messages whose call is over are free: the files of one call are written over by the next. */
  const release = (messages: readonly DriverMessage[]): void => {
    for (const picture of messages.flatMap((message) => [...message.images])) {
      const had = kept.get(picture);
      if (had !== undefined) {
        numbers.delete(had.number);
        kept.delete(picture);
      }
    }
  };

  /** Leaves pictures out of the messages they came with, and says so to the runner, once for each. */
  const leaveOut = (pictures: readonly Picture[]): void => {
    const more = pictures.filter((picture) => !leftOut.has(picture));
    for (const picture of more) {
      leftOut.add(picture);
    }
    if (more.length > 0) {
      emit({ type: "unshown", pictures: more });
    }
  };

  /** The names of a message's pictures as files of the folder; nothing where one is left out, or cannot be one. */
  const namesOf = async (images: readonly Picture[]): Promise<string[] | undefined> => {
    const names: string[] = [];
    for (const picture of images) {
      const name = leftOut.has(picture) ? undefined : await keepPicture(picture);
      if (name === undefined) {
        return undefined;
      }
      names.push(name);
    }
    return names;
  };

  /**
   * What a call carries together with what came since: the words of whoever stops for them first,
   * as an interrupt's are read, then its own, then the rest.
   */
  const together = (
    carried: readonly DriverMessage[],
    more: readonly DriverMessage[],
  ): DriverMessage[] => [
    ...more.filter((message) => message.priority === "now"),
    ...carried,
    ...more.filter((message) => message.priority !== "now"),
  ];

  /**
   * What waits and can go with a call whose words are not written yet. A picture is of its
   * arguments: it stays for the next call, and with it whatever came after, a message to stop for
   * among it. The runner counts what the product took from the oldest on (`told.ts`), so a call
   * never carries a message that came after one it leaves behind.
   */
  const takeAlong = (): DriverMessage[] => {
    const pictured = waiting.findIndex((message) => message.images.length > 0);
    return waiting.splice(0, pictured === -1 ? waiting.length : pictured);
  };

  /**
   * One call: the messages as one turn's words, read to its end. One that waits for its process
   * to begin takes along what comes meanwhile, and `messages` grows by it.
   */
  const call = async (messages: DriverMessage[]): Promise<Outcome> => {
    if (thread === undefined && host.misnamed.thread && options.fresh !== true) {
      return cannot(
        noSessionSince(
          "thread",
          "the account's settings name one that is no conversation of Codex's, and none was begun in its place. Take cloud.session out of them, or name the id of one of Codex's there.",
        ),
        "start",
      );
    }
    if (thread === undefined && host.environment === undefined) {
      return cannot(
        noSessionSince(
          "environment",
          `the account's settings name ${host.misnamed.environment ? "an environment that does not read as one" : "no environment to begin one in"}. ${NO_ENVIRONMENT}`,
        ),
        "start",
      );
    }
    try {
      await folderOf();
    } catch (error) {
      return cannot(
        notStarted(error instanceof Error ? error.message : "no folder could be made for it"),
        "start",
      );
    }
    // Each picture as a file of that folder, however many: one the runner had kept ahead of
    // its message is that file already. A message is handed over with all of its pictures or,
    // where one cannot be, with none and in its other words: it never says of a picture that
    // it was shown where the product was not handed it.
    const pictures: string[] = [];
    const unshown = new Set<DriverMessage>();
    for (const message of messages) {
      const names = await namesOf(message.images);
      if (names === undefined) {
        leaveOut(message.images);
        unshown.add(message);
      } else {
        pictures.push(...names);
      }
    }
    // Asked to stop meanwhile: nothing is started, and nothing was sent.
    if (stopping) {
      return "stopped";
    }
    const args = cloudArguments({
      thread,
      environment: host.environment,
      model: choice.model,
      effort: effortOf(),
      pictures,
    });
    const turn: Turn = { printed: false, opened: false, done: false };
    began = false;
    opening = thread === undefined ? { model: choice.model ?? null } : undefined;
    let mine: Child;
    try {
      mine = host.spawn(host.command, args, { cwd: folder?.path ?? host.cwd, env: {} });
    } catch (error) {
      return cannot(notStarted(error instanceof Error ? error.message : "", host.command), "start");
    }
    child = mine;
    // A call that names no thread sent nothing, and is the driver's to end: once the time it
    // is given for that is over, counted from when its process began, or at an interrupt. One
    // that named its thread is left alone, whatever its turn takes.
    // One that waits for its process to begin holds nothing back: ended, it would stand behind
    // everybody who came since. It keeps its place, and takes along what it was stopped for.
    let gaveUp: "interrupt" | "time" | undefined;
    const runsNow = beganOf(mine);
    const abandon = (why: "interrupt" | "time"): void => {
      if (gaveUp === undefined && !turn.opened && child === mine && runsNow()) {
        gaveUp = why;
        void endCall(mine);
      }
    };
    giveUp = abandon;
    void Promise.race([mine.exited, waitFrom(mine, host.openMs, host.wait)]).then((how) => {
      if (how === "timeout") {
        abandon("time");
      }
    });
    if (mine.started !== undefined && (await mine.started) && !stopping) {
      messages.splice(0, messages.length, ...together(messages, takeAlong()));
    }
    // The words on its standard input, and nothing after them: the turn begins when it closes.
    const first = isNew ? messages[0]?.first : undefined;
    const words = messages.map((message) =>
      unshown.has(message) ? (message.unshown ?? message.text) : message.text,
    );
    await mine
      .write([...(first === undefined ? [] : [first]), ...words].join("\n\n"))
      .catch(() => undefined);
    mine.end();
    try {
      let leaving = false;
      for await (const line of mine.lines) {
        turn.printed ||= line.trim().length > 0;
        read(line, messages.length, turn);
        if (!leaving && (turn.done || turn.failed !== undefined)) {
          // The turn is over, and the call with it: one that stays is ended, so that the
          // next message is not kept waiting behind it.
          leaving = true;
          void Promise.race([mine.exited, host.wait(host.overMs)]).then((how) => {
            if (how === "timeout") {
              void endCall(mine);
            }
          });
        }
      }
    } catch {
      // Its output broke: how it ended says the rest.
    }
    const exit = await mine.exited;
    child = undefined;
    opening = undefined;
    giveUp = undefined;
    lastTokens = turn.tokens;
    if (turn.done) {
      return "over";
    }
    const written = mine.errors();
    const shown = errorsShown(written, cutEnd);
    if (turn.failed !== undefined) {
      // The product said the turn failed, after it began: the agent has what it was sent.
      const why = cut(turn.failed, 4000);
      if (SIGN_IN.test(turn.failed) || SIGNED_OUT.test(turn.failed)) {
        return cannot(notSignedIn(why), "sign_in");
      }
      if (saysUsageLimit(turn.failed)) {
        return limited(why);
      }
      // A failure in any other words is no answer either (ADR-0384).
      return waitsWith(turnFailed(why), "crashed");
    }
    // Words that name the step that asks for a turn leave open whether one was asked for: such a
    // call is never made again by itself, whoever ended it.
    const asked = TURN_ASKED.test(written);
    if (stopping) {
      // Ended by the session's own stop. A turn that began goes on where the product works.
      if (began) {
        emit(
          lineEvent(
            "turn_goes_on",
            "The turn goes on where the product works: what the agent does in the rest of it is not on this record.",
            { seen: false },
          ),
        );
      } else if (turn.opened || asked) {
        // The thread was open as the call was ended, or the product names that step: sent or
        // not, nothing tells (ADR-0384).
        const what = asked ? shown : "";
        emit(...messages.map((): DriverEvent => ({ type: "outcome_unknown", what })));
      }
      return "stopped";
    }
    if (began) {
      // The call ended in a turn, which goes on where the product works: the runner brings
      // the agent back, and the thread takes its message once that turn is over (ADR-0321).
      emit(
        processEnded(exit, shown),
        lineEvent(
          "turn_goes_on",
          "The turn goes on where the product works: what the agent does in the rest of it is not on this record.",
          { seen: false },
        ),
        {
          type: "cannot_go_on",
          state: "failed",
          reason: "crashed",
          exit: { code: exit.code, signal: exit.signal },
        },
      );
      end("crashed");
      return "ended";
    }
    if (gaveUp === "interrupt" && !turn.opened && !asked) {
      // Ended here at an interrupt, before it named a thread: nothing was sent, and the
      // product refused nothing. Said as that, and handed over again at once: no cool-down is
      // the runner's to wait out, and a try a reset gave is not used up.
      emit(lineEvent("call_interrupted", INTERRUPTED));
      return "interrupted";
    }
    if (gaveUp !== undefined && !turn.opened && !asked) {
      // It named no thread in the time one is given: nothing was sent, and the runner sends
      // it again after its cool-down, as after a product that did not answer.
      return cannot(
        errorLine("turn_refused", withWhy("The product refused the turn.", NOT_NAMED)),
        "start",
      );
    }
    if (exit.error !== undefined) {
      return cannot(notStarted(exit.error, host.command), "start");
    }
    // No turn began. What the product says of why tells whether anything was sent.
    if (ACTIVE.test(written)) {
      return "active";
    }
    if (SIGN_IN.test(written) || SIGNED_OUT.test(written)) {
      return cannot(notSignedIn(shown), "sign_in");
    }
    if (saysUsageLimit(written)) {
      return limited(shown);
    }
    if (!turn.opened && thread !== undefined && thread !== host.named && NO_THREAD.test(written)) {
      // The provider keeps no such thread, and nothing was sent: said, and a new one begun
      // with the same message, as the `codex` driver begins one. A thread the account's
      // settings name is theirs to mend, and is refused as it is below.
      emit(conversationAnew("product", shown));
      thread = undefined;
      isNew = true;
      threadModel = undefined;
      modelsSaid.clear();
      return "anew";
    }
    const unread = FILE_REFUSED.test(written.trimEnd());
    if (
      !turn.opened &&
      pictures.length > 0 &&
      !asked &&
      (unread ||
        PICTURE_REFUSED.test(written) ||
        // A form nobody has seen: the product printed nothing, and its words are of nothing
        // the driver knows. A picture may be why, and no picture is worth a message that is
        // refused at every try, with every signal after it behind it.
        (!turn.printed && !OF_SOMETHING_ELSE.test(written)))
    ) {
      // The pictures are read before a thread is opened, so nothing was sent.
      emit(lineEvent("pictures_refused", withWhy(PICTURES_REFUSED, shown)));
      if (unread) {
        // It could not read a file the driver wrote for it, which is the machine's doing and
        // not the picture's: no session of this driver hands it one from here on.
        host.pictures.refuse();
      }
      leaveOut(messages.flatMap((message) => [...message.images]));
      return "unshown";
    }
    if (!turn.opened && !asked && thread === undefined && NO_PLACE.test(written)) {
      // The product's words are a status and no reason: what may be wrong, and where to look, is
      // said before them.
      const page = environmentAddress(host.environment) ?? ENVIRONMENT_PAGES["codex-cloud"];
      return cannot(
        noSessionSince(
          "refused",
          withWhy(
            `it began none in the environment the account's settings name, which may be gone, or not this account's to use. See whether it is still there: ${page}`,
            shown,
          ),
          { page },
        ),
        "start",
      );
    }
    if (!turn.opened && !asked) {
      // It printed no thread, whatever else it printed: a turn is asked for on an open thread alone,
      // so none was, and the message is the runner's to send again. Its words say why, an
      // argument it does not take or a thread it could not open among them.
      return cannot(
        errorLine("turn_refused", withWhy("The product refused the turn.", shown)),
        "start",
      );
    }
    // The thread was open, or the product names the step that asks for a turn, and no turn was
    // said to begin: sent or not, nothing tells (ADR-0384).
    emit(...messages.map((): DriverEvent => ({ type: "outcome_unknown", what: shown })));
    return "waits";
  };

  /** A wait that the session's stop ends at once. */
  const pause = async (ms: number): Promise<void> => {
    await Promise.race([
      host.wait(ms),
      new Promise<void>((resolve) => {
        wake = resolve;
      }),
    ]);
    wake = undefined;
  };

  /** Hands over what waits, a call a turn, each after the one before it ended. */
  const pump = async (): Promise<void> => {
    if (busy || over || stopping) {
      return;
    }
    busy = true;
    try {
      while (!over && !stopping && waiting.length > 0) {
        let messages = waiting.splice(0);
        const since = host.now();
        goesOnSaid = false;
        for (let tries = 0; ; tries += 1) {
          let outcome = await call(messages);
          while (
            (outcome === "anew" || outcome === "interrupted" || outcome === "unshown") &&
            !over &&
            !stopping
          ) {
            if (outcome === "interrupted") {
              // Handed over again at once with what waits.
              messages = together(messages, waiting.splice(0));
            }
            // After `anew`, once: the call that begins a thread names none to go on with. After
            // `unshown`, once for the pictures it carried: the call that follows carries none.
            outcome = await call(messages);
          }
          if (outcome !== "active") {
            if (outcome === "over" && !over) {
              // An end for the messages that went in a call by now, and for none that waits.
              // Said as the session is stopped too: the call may stay a while after its turn.
              emit({
                type: "turn_completed",
                tokens: lastTokens,
                messages: given - waiting.length,
              });
            }
            break;
          }
          if (tries === 0) {
            emit(
              lineEvent(
                "turn_waits",
                "The product takes no message while a turn runs where it works: what was sent waits, and is tried again until that turn is over.",
              ),
            );
          }
          if (host.now() - since >= host.holdAtMostMs) {
            cannot(
              errorLine(
                "turn_refused",
                withWhy(
                  "The product refused the turn.",
                  "A turn runs in the conversation where the product works, and has for as long as the message was held.",
                ),
              ),
              "start",
            );
            break;
          }
          await pause(host.holdMs[Math.min(tries, host.holdMs.length - 1)] ?? 60_000);
          if (over || stopping) {
            break;
          }
          // What came meanwhile is the same turn's.
          messages = [...messages, ...waiting.splice(0)];
        }
        release(messages);
      }
    } finally {
      busy = false;
    }
  };
  // Nothing is started: the session is open, and says what it runs with.
  emit(runs());
  if (known !== undefined && host.named !== undefined && known !== host.named) {
    // The settings name a thread and the runner goes on with the one it keeps: said, so that
    // whoever named it does not look for the agent there.
    if (host.notUsed(known)) {
      const since =
        options.begunAt === undefined ? undefined : new Date(options.begunAt).toISOString();
      emit(
        lineEvent(
          "session_not_used",
          `The account's settings name a session of the product's, ${host.named}, that is not the one in use: the conversation goes on in ${known}${since === undefined ? "" : `, since ${since}`}. The agent goes to a session named as it is named, once: a new conversation begun since does not go back to it.`,
          { named: host.named, session: known, ...(since === undefined ? {} : { since }) },
        ),
      );
    }
  }

  return {
    events: events(),
    // A picture is a file the command reads on the runner's machine: taken where the driver
    // has a folder of its own to write one in, until the product refuses one as a file.
    images: () => host.scratch !== undefined && !host.pictures.refused(),
    keep: async (picture) => (await keepPicture(picture)) !== undefined,
    async send(message) {
      if (over || stopping) {
        throw new Error("the session takes no more input");
      }
      given += 1;
      waiting.push(message);
      if (message.priority === "now") {
        // A message to stop for, while a call names no thread yet: that call has sent nothing,
        // and is ended as at an interrupt. This message goes with what it carried, ahead of it.
        // So it does with a call that waits to begin, which is not ended.
        giveUp?.("interrupt");
      }
      if (message.priority === "now" && child !== undefined && began && !goesOnSaid) {
        // Nothing here stops a turn there: said once, and the message is the next turn's.
        goesOnSaid = true;
        emit(
          lineEvent(
            "turn_goes_on",
            "The turn was not stopped: it runs where the product works, and nothing here stops one. What was sent is read once it is over.",
          ),
        );
      }
      // One hand-over at a time: the one under way takes what waits when its call is over.
      if (!busy) {
        pumping = pump();
      }
    },
    async interrupt() {
      // A call that named no thread yet has sent nothing: it is ended, the record says so,
      // and what it carried is handed over again. One that waits to begin keeps its place.
      giveUp?.("interrupt");
      if (child !== undefined && began && !goesOnSaid) {
        goesOnSaid = true;
        emit(
          lineEvent(
            "turn_goes_on",
            "The turn was not stopped: it runs where the product works, and nothing here stops one. It goes on to its end.",
          ),
        );
      }
    },
    async set(next) {
      choice = {
        model: next.model === undefined ? choice.model : word(next.model),
        effort: next.effort === undefined ? choice.effort : word(next.effort),
      };
      saysKept();
      emit(runs());
      return true;
    },
    async stop() {
      if (over) {
        return;
      }
      stopping = true;
      wake?.();
      const mine = child;
      if (mine !== undefined) {
        // Its input is closed already, and a call in a turn ends with the turn alone: it is told.
        await endCall(mine);
      }
      // What the call's end says is said before the session's.
      await pumping?.catch(() => undefined);
      end("exited");
    },
  };
}

/** The builds of the binary the driver is said to go with: run against it signed in, each turn on the provider's machines (2026-12-31, on Linux). */
const TRIED: readonly string[] = ["0.180.0"];

export function createCodexCloudDriver(host: DriverHost): Driver {
  const command = host.command ?? "codex";
  const probe = codexProbe(host, command);
  const place = cloudEnvironmentOf(host.cloud?.environment);
  // Half of an environment's name and a running machine's own are none to the provider.
  const environment = place === undefined || isNoEnvironment(place) ? undefined : place;
  const named = word(host.cloud?.session);
  // Whether the product refused a picture as a file: of the driver, since the session it was
  // refused in is over by then, and for as long as this runner runs.
  let refused = false;
  // The conversations of which it was said that they are in use and the one named is not.
  const inUse = new Set<string>();
  return {
    name: "codex-cloud",
    product: { name: "Codex", tried: TRIED },
    // No message is put into a turn, and none stops one: a call is a turn. A picture is a
    // file the command reads. A conversation is a thread, gone on with by its id. The effort
    // is said with each call; the model with the one that begins a thread.
    can: { steer: false, images: true, resume: true, set: true, holdsTaken: true },
    desk: "away",
    named: named !== undefined,
    environment,
    // The command prints what the agent says, and none of what it runs.
    tools: "unsaid",
    // What runs unasked there is the environment's own: the command takes no word of it.
    permissions: { modes: ["environment"], unattended: "environment", least: "environment" },
    signIn: { renews: true },
    async probe() {
      const offered = await probe();
      return {
        version: offered.version,
        models: offered.models,
        efforts: offered.efforts.filter((effort) => EFFORTS.includes(effort)),
      };
    },
    start(options) {
      return sessionOf(
        {
          spawn: host.spawn,
          command,
          cwd: host.cwd,
          scratch: host.scratch,
          pictures: {
            refused: () => refused,
            refuse: () => {
              refused = true;
            },
          },
          notUsed: (conversation) => !inUse.has(conversation) && inUse.add(conversation).size > 0,
          environment,
          named,
          misnamed: {
            environment: host.cloud?.environment !== undefined && environment === undefined,
            thread: host.cloud?.session !== undefined && named === undefined,
          },
          holdMs: host.timing?.holdMs ?? HOLD_MS,
          holdAtMostMs: host.timing?.holdAtMostMs ?? HOLD_AT_MOST_MS,
          overMs: host.timing?.overMs ?? OVER_MS,
          openMs: host.timing?.openMs ?? OPEN_MS,
          now: host.clock?.now ?? Date.now,
          wait: host.clock?.wait ?? wait,
        },
        options,
      );
    },
  };
}
