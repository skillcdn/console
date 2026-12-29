import type { Client } from "pg";
import type { Logger } from "../logger.js";
import { AnsweredClient, sslOf } from "./client.js";
import { AGENTS_CHANNEL } from "./queries/agent-runners.js";
import { EVENTS_CHANNEL } from "./queries/events.js";

// A connection of its own that listens for the nudge every change to the board sends with its
// commit (`recordEvent`), so that a process learns of a change any process made. The pool is not
// used for it: a listening connection is held for the life of the process.

export interface EventListener {
  /**
   * Stops listening. Resolves once the connection is closed: some seconds at most where the
   * server says nothing any more, and at once where the time of its process is over.
   */
  close(): Promise<void>;
}

export interface EventListenerOptions {
  readonly connectionString: string;
  /** The authority the server's certificate is checked against, as the pool's is. */
  readonly ca?: string | undefined;
  readonly logger: Logger;
  /**
   * Called on every nudge, on no particular tick, with what the notification says: nothing where
   * the board changed, or whose own and what (`tellPeople`), or which plugin said something.
   */
  readonly onNudge: (payload: string) => void;
  /** Called when the connection is back after it was lost: nudges may have been missed. `onNudge`, where left out. */
  readonly onMissed?: (() => void) | undefined;
  /**
   * Called when an agent account has something new, with the account's id; with none when a
   * nudge may have been missed, and every account is to look. Left out, the channel is not
   * listened on.
   */
  readonly onAgentNudge?: ((accountId: string | undefined) => void) | undefined;
  /** How long to wait before connecting again after the connection is lost, at first. */
  readonly reconnectDelayMs?: number | undefined;
  /** How long after an answer the connection is asked again whether it is there. */
  readonly askEveryMs?: number | undefined;
  /** How long an answer, or a connection being made, is waited for. */
  readonly answerWithinMs?: number | undefined;
  /** Aborted when the time its process has to end is over: it hangs up then, and connects no more. */
  readonly over?: AbortSignal | undefined;
}

const MAX_RECONNECT_DELAY_MS = 30_000;
/**
 * A connection that only listens says nothing for hours, and one that was dropped on the way,
 * by a gateway that forgot it or a server that is gone, says as much: nobody is told of
 * anything any more, and nothing fails. So it is asked, as often as costs nothing.
 */
const ASK_EVERY_MS = 20_000;
const ANSWER_WITHIN_MS = 10_000;

/**
 * Listens on the events channel and keeps listening: a connection that is lost is made again,
 * with growing waits between attempts. Whatever happened while it was down, a subscriber finds
 * when it asks for what is after its cursor; the nudge only says to ask now.
 */
export function startEventListener(options: EventListenerOptions): EventListener {
  const { onNudge, onAgentNudge } = options;
  const onMissed = options.onMissed ?? (() => onNudge(""));
  return startChannelListener({
    connectionString: options.connectionString,
    ca: options.ca,
    logger: options.logger,
    what: "events",
    applicationName: "console-listener",
    channels: onAgentNudge === undefined ? [EVENTS_CHANNEL] : [EVENTS_CHANNEL, AGENTS_CHANNEL],
    onNotification: (channel, payload) => {
      if (channel === AGENTS_CHANNEL) {
        onAgentNudge?.(payload === "" ? undefined : payload);
      } else {
        onNudge(payload);
      }
    },
    // Whatever was missed while connecting is found by asking now.
    onListening: (again) => {
      if (again) {
        onMissed();
      } else {
        onNudge("");
      }
      onAgentNudge?.(undefined);
    },
    reconnectDelayMs: options.reconnectDelayMs,
    askEveryMs: options.askEveryMs,
    answerWithinMs: options.answerWithinMs,
    over: options.over,
  });
}

/** A connection that listens on channels of one database, whatever they carry. */
export interface ChannelListenerOptions {
  readonly connectionString: string;
  readonly ca?: string | undefined;
  readonly logger: Logger;
  /** What it listens for, as its lines in the log say it: `the <what> listener lost its connection`. */
  readonly what: string;
  /** What the connection calls itself in `pg_stat_activity`. */
  readonly applicationName: string;
  /** The channels, each a constant of the code: a name is written into the statement as it is. */
  readonly channels: readonly string[];
  /** Called on every notification, on no particular tick, with the channel and what it carried. */
  readonly onNotification: (channel: string, payload: string) => void;
  /**
   * Called each time the connection listens: `again` where it had listened before and was lost,
   * and notifications may have been missed.
   */
  readonly onListening: (again: boolean) => void;
  readonly reconnectDelayMs?: number | undefined;
  readonly askEveryMs?: number | undefined;
  readonly answerWithinMs?: number | undefined;
  readonly over?: AbortSignal | undefined;
}

/**
 * Listens on the channels named and keeps listening, on a connection of its own: one that is
 * lost is made again, with growing waits between attempts, and one that says nothing is asked
 * whether it is there. The board's events are listened for through it, and the control
 * database's changes where a deployment holds several workspaces (ADR-0363).
 */
export function startChannelListener(options: ChannelListenerOptions): EventListener {
  const { connectionString, logger, what } = options;
  const firstDelay = options.reconnectDelayMs ?? 1000;
  const askEveryMs = options.askEveryMs ?? ASK_EVERY_MS;
  const answerWithinMs = options.answerWithinMs ?? ANSWER_WITHIN_MS;
  let client: Client | undefined;
  /** The connection that is being made, which does not listen yet. */
  let making: Client | undefined;
  let closed = false;
  const ended = (): boolean => closed || options.over?.aborted === true;
  /** Whether it was connected before. */
  let before = false;
  let delay = firstDelay;
  /** The next try to connect, or, while it is connected, the next question. */
  let timer: ReturnType<typeof setTimeout> | undefined;

  const connect = async (): Promise<void> => {
    if (ended()) {
      return;
    }
    // The pools' kind of connection, which is hung up on after a goodbye nobody answers: one that
    // only listens may be dead for as long as it takes until it is asked, and nobody knows.
    const next = new AnsweredClient({
      connectionString,
      ssl: sslOf(options.ca),
      application_name: options.applicationName,
      connectionTimeoutMillis: answerWithinMs,
      query_timeout: answerWithinMs,
      keepAlive: true,
      over: options.over,
    });
    next.on("notification", (message) => {
      options.onNotification(message.channel, message.payload ?? "");
    });
    const lost = (error?: unknown): void => {
      if (client !== next) {
        return;
      }
      client = undefined;
      if (ended()) {
        return;
      }
      logger.warn({ err: error, retryInMs: delay }, `the ${what} listener lost its connection`);
      clearTimeout(timer);
      timer = setTimeout(() => void connect(), delay);
      timer.unref();
      delay = Math.min(delay * 2, MAX_RECONNECT_DELAY_MS);
    };
    const ask = async (): Promise<void> => {
      try {
        await next.query("select 1");
      } catch (error) {
        lost(error);
        // Closed at once, with the question it never answered.
        await next.end().catch(() => {});
        return;
      }
      if (client === next) {
        askLater();
      }
    };
    const askLater = (): void => {
      timer = setTimeout(() => void ask(), askEveryMs);
      timer.unref();
    };
    next.on("error", lost);
    next.on("end", () => lost());
    making = next;
    try {
      await next.connect();
      for (const channel of options.channels) {
        await next.query(`listen ${channel}`);
      }
    } catch (error) {
      await next.end().catch(() => {});
      if (!ended()) {
        logger.warn({ err: error, retryInMs: delay }, `the ${what} listener could not connect`);
        timer = setTimeout(() => void connect(), delay);
        timer.unref();
        delay = Math.min(delay * 2, MAX_RECONNECT_DELAY_MS);
      }
      return;
    } finally {
      making = undefined;
    }
    if (closed) {
      return;
    }
    client = next;
    delay = firstDelay;
    askLater();
    const again = before;
    before = true;
    options.onListening(again);
  };
  void connect();

  return {
    async close() {
      closed = true;
      clearTimeout(timer);
      const current = client ?? making;
      client = undefined;
      await current?.end().catch(() => {});
    },
  };
}
