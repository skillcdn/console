import { ServerResponse } from "node:http";
import type { Socket } from "node:net";
import { performance } from "node:perf_hooks";
import { takenOf } from "./outgoing.js";

// What is under way on each connection of the server, and how one is let go. Node has a word of
// its own for a connection with nothing under way, and it is not the one a stop can go by: an
// answer is over for Node as soon as it was given whole, though not a byte of it may have left. So
// the console keeps this itself, by one rule for every answer whatever it is made of: an answer
// is under way from its request until the system took its last byte, and its connection is then
// ended and waited for, since only the client's own end says that it has everything. What the
// system took and did not send yet is lost with a container's network, which goes with its process.

/**
 * How long an answer the system took whole has to arrive: a connection ended behind one is taken
 * down after that, and one that was answered longer ago has nothing left on its way. What the
 * system holds of an answer is a few megabytes, which a line of a megabit a second carries in it.
 */
const ARRIVES_WITHIN_MS = 30_000;
/**
 * How long nothing of an answer may be taken before its connection is taken down: whoever asked
 * is not there any more, or reads nothing on purpose, and what is left of the answer is held in
 * the process for as long. Taken is what the system took, which holds up to four megabytes ahead
 * of a client and asks for more only once a third of that is gone: somebody who reads three
 * kilobytes a second all the time has nothing taken for seven or eight minutes on end. How many
 * unread answers there may be is not this one's to bound (`protection.ts`).
 */
const STILL_AFTER_MS = 10 * 60_000;
/** How often it is looked at in that time. */
const LOOKS = 12;
/** How long a connection that never asked anything may still do so once the server closes. */
const ASKS_WITHIN_MS = 250;

interface Connection {
  /** The answers begun on it whose last byte the system has not taken. */
  underWay: number;
  /** The one begun last, which is sent last. */
  newest: ServerResponse | undefined;
  /** When the last one was over, and the bytes that had come by then; nothing before the first. */
  answered: { readonly at: number; readonly read: number } | undefined;
  /** Whether its newest answer is its last, and says so: nothing that comes behind it is answered. */
  last: boolean;
  /** Whether it was ended from this side. */
  ended: boolean;
  /** The bytes the system had taken at the last look, and how many looks running found no more of them taken with some waiting. */
  taken: number;
  still: number;
}

export interface Connections {
  /** Has the connection kept, from when it is made until it is gone. */
  keep(socket: Socket): void;
  /** What the server makes its answers of, so that each is counted, those Node gives by itself too. */
  readonly Answer: typeof ServerResponse;
  /**
   * Whether the request of an answer is to be looked at: not where its connection has said its
   * last, or it would be done with nobody told. It goes by unread then, its body too, and the
   * connection stays what it is to the answer before it.
   */
  takes(answer: ServerResponse): boolean;
  /** Told ahead of the head of an answer: while the server closes, the last on a connection says so. */
  ahead(answer: ServerResponse): void;
  /**
   * Begins the end: a connection goes once nothing is under way on it, now or later. One whose
   * next request has begun to come is given its answer first.
   */
  close(): void;
  /** Takes down every connection as it is. */
  cut(): void;
  /** How many are open. */
  readonly open: number;
}

export function createConnections({
  arrivesWithinMs = ARRIVES_WITHIN_MS,
  stillAfterMs = STILL_AFTER_MS,
}: {
  /** {@link ARRIVES_WITHIN_MS}, for tests. */
  readonly arrivesWithinMs?: number | undefined;
  /** {@link STILL_AFTER_MS}, for tests. */
  readonly stillAfterMs?: number | undefined;
} = {}): Connections {
  const kept = new Map<Socket, Connection>();
  let closing = false;
  /** One look at every connection after another, for as long as there are any. */
  let looking: NodeJS.Timeout | undefined;

  const look = (): void => {
    for (const [socket, connection] of kept) {
      const taken = takenOf(socket);
      connection.still =
        socket.writableLength > 0 && taken === connection.taken ? connection.still + 1 : 0;
      connection.taken = taken;
      if (connection.still === LOOKS) {
        socket.destroy();
      }
    }
  };

  /** Ends the connection from this side, and has it taken down where the client does not end it. */
  const end = (socket: Socket, connection: Connection): void => {
    if (connection.ended) {
      return;
    }
    connection.last = true;
    connection.ended = true;
    socket.end();
    // Node's own clock of a connection that is kept may be the shorter one.
    socket.setTimeout(0);
    const late = setTimeout(() => socket.destroy(), arrivesWithinMs);
    socket.once("close", () => clearTimeout(late));
  };

  /** Lets a connection go that was answered, unless there is more to answer on it. */
  const letGo = (socket: Socket, connection: Connection): void => {
    const { answered, last, underWay } = connection;
    if (answered === undefined || underWay > 0 || (!last && socket.bytesRead > answered.read)) {
      return;
    }
    if (performance.now() - answered.at < arrivesWithinMs) {
      end(socket, connection);
    } else {
      socket.destroy();
    }
  };

  const begin = (answer: ServerResponse, socket: Socket): void => {
    const connection = kept.get(socket);
    if (connection === undefined) {
      return;
    }
    connection.underWay += 1;
    connection.newest = answer;
    answer.once("close", () => {
      connection.underWay -= 1;
      connection.answered = { at: performance.now(), read: socket.bytesRead };
      if (closing) {
        letGo(socket, connection);
      }
    });
  };

  return {
    keep(socket) {
      const connection: Connection = {
        underWay: 0,
        newest: undefined,
        answered: undefined,
        last: false,
        ended: false,
        taken: 0,
        still: 0,
      };
      kept.set(socket, connection);
      looking ??= setInterval(look, stillAfterMs / LOOKS).unref();
      socket.once("close", () => {
        kept.delete(socket);
        if (kept.size === 0) {
          clearInterval(looking);
          looking = undefined;
        }
      });
      // Node calls it behind an answer that says its connection closes, and would take the
      // connection down with what the system still holds of that answer.
      socket.destroySoon = () => end(socket, connection);
    },
    Answer: class extends ServerResponse {
      constructor(...asked: ConstructorParameters<typeof ServerResponse>) {
        super(...asked);
        begin(this, asked[0].socket);
      }
    } as typeof ServerResponse,
    takes(answer) {
      const { req } = answer;
      if (kept.get(req.socket)?.last !== true) {
        return true;
      }
      // Left standing, its body would hide the client's own end behind it, and a connection taken
      // down with bytes that nobody read loses what the system still holds of the answer before.
      req.resume();
      return false;
    },
    ahead(answer) {
      const connection = kept.get(answer.req.socket);
      if (closing && connection?.newest === answer && !answer.headersSent) {
        answer.setHeader("connection", "close");
        connection.last = true;
      }
    },
    close() {
      closing = true;
      for (const [socket, connection] of kept) {
        letGo(socket, connection);
      }
      // One that was opened ahead of use: to Node it is busy, with a request to come.
      setTimeout(() => {
        for (const socket of kept.keys()) {
          if (socket.bytesRead === 0) {
            socket.destroy();
          }
        }
      }, ASKS_WITHIN_MS).unref();
    },
    cut() {
      for (const socket of kept.keys()) {
        socket.destroy();
      }
    },
    get open() {
      return kept.size;
    },
  };
}
