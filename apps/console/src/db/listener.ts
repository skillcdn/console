import { Client } from "pg";
import type { Logger } from "../logger.js";
import { sslOf } from "./client.js";
import { AGENTS_CHANNEL } from "./queries/agent-runners.js";
import { EVENTS_CHANNEL } from "./queries/events.js";

// A connection of its own that listens for the nudge every change to the board sends with its
// commit (`recordEvent`), so that a process learns of a change any process made. The pool is not
// used for it: a listening connection is held for the life of the process.

export interface EventListener {
  /** Stops listening. Resolves once the connection is closed. */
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
  const { connectionString, logger, onNudge, onAgentNudge } = options;
  const onMissed = options.onMissed ?? (() => onNudge(""));
  const firstDelay = options.reconnectDelayMs ?? 1000;
  const askEveryMs = options.askEveryMs ?? ASK_EVERY_MS;
  const answerWithinMs = options.answerWithinMs ?? ANSWER_WITHIN_MS;
  let client: Client | undefined;
  /** The connection that is being made, which does not listen yet. */
  let making: Client | undefined;
  let closed = false;
  /** Whether it was connected before. */
  let before = false;
  let delay = firstDelay;
  /** The next try to connect, or, while it is connected, the next question. */
  let timer: ReturnType<typeof setTimeout> | undefined;

  const connect = async (): Promise<void> => {
    if (closed) {
      return;
    }
    const next = new Client({
      connectionString,
      ssl: sslOf(options.ca),
      application_name: "console-listener",
      connectionTimeoutMillis: answerWithinMs,
      query_timeout: answerWithinMs,
      keepAlive: true,
    });
    next.on("notification", (message) => {
      if (message.channel === AGENTS_CHANNEL) {
        onAgentNudge?.(message.payload === "" ? undefined : message.payload);
      } else {
        onNudge(message.payload ?? "");
      }
    });
    const lost = (error?: unknown): void => {
      if (client !== next) {
        return;
      }
      client = undefined;
      if (closed) {
        return;
      }
      logger.warn({ err: error, retryInMs: delay }, "the events listener lost its connection");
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
      await next.query(`listen ${EVENTS_CHANNEL}`);
      if (onAgentNudge !== undefined) {
        await next.query(`listen ${AGENTS_CHANNEL}`);
      }
    } catch (error) {
      await next.end().catch(() => {});
      if (!closed) {
        logger.warn({ err: error, retryInMs: delay }, "the events listener could not connect");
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
    // Whatever was missed while connecting is found by asking now.
    if (before) {
      onMissed();
    } else {
      onNudge("");
    }
    before = true;
    onAgentNudge?.(undefined);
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
