import type { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { setImmediate } from "node:timers/promises";
import { MAX_FILE_BYTES } from "@skillcdn/console/api";

// A request can be answered before its body was read: who asks is not signed in, the file is too
// large. What is left of the body then stands on the connection between that answer and the next
// request, which is another client's where a proxy keeps the connection for all of its own. So
// the rest is let go by, unread and kept nowhere, and since a sender may send for ever, that has
// an end: past it the answer says `Connection: close`, and nobody sends a next request there.

/**
 * The most bytes let go by, ahead of an answer and once more behind one that closes: twice the
 * largest file a route takes. So a file that was refused leaves the connection as it was, one
 * that is too large by as much again among them; more than that is no file meant for a console.
 */
const LET_GO_BYTES = 2 * MAX_FILE_BYTES;
/**
 * The longest an answer waits for them, and a closing connection stays open behind it: about what
 * a line of a hundred megabits a second takes for so many. Whoever is slower is answered then, and
 * connects anew.
 */
const LET_GO_MS = 2_000;

/**
 * Lets the rest of a body go by within the bounds, and answers whether nothing more of it comes:
 * it is over, or the connection is gone. What goes no further by then is left where it stands.
 * Whoever listened for its bytes no longer hears them, or they would be kept where nobody reads
 * them any more: a route has read what it reads of a body by the time it answers.
 */
function letGoBy(incoming: IncomingMessage, withinMs: number): Promise<boolean> {
  const { socket } = incoming;
  if (incoming.readableEnded || socket.destroyed) {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    let bytes = 0;
    const settle = (over: boolean): void => {
      clearTimeout(timer);
      socket.off("close", done);
      incoming.pause();
      resolve(over);
    };
    const done = (): void => settle(true);
    const timer = setTimeout(settle, withinMs, false);
    socket.once("close", done);
    incoming.once("end", done);
    incoming.removeAllListeners("data");
    incoming.on("data", (part: Uint8Array) => {
      bytes += part.length;
      if (bytes > LET_GO_BYTES) {
        settle(false);
      }
    });
    incoming.resume();
  });
}

/**
 * Readies the connection of a request for the next one, ahead of the head of its answer: the rest
 * of its body goes by, or the answer says that the connection closes. It then closes from this
 * side first, and is taken down once the sender is through or has had its time: taken down while
 * bytes still come, the answer would be lost on whoever sends them.
 */
export async function readyForNext(
  incoming: IncomingMessage,
  outgoing: ServerResponse,
  letGoMs: number = LET_GO_MS,
): Promise<void> {
  if (incoming.complete && incoming.readableLength === 0) {
    return;
  }
  // Whoever asked for the body a moment ago takes hold of it only now, and would hold it again.
  await setImmediate();
  const within = Number(incoming.headers["content-length"] ?? 0) <= LET_GO_BYTES;
  if (within && (await letGoBy(incoming, letGoMs))) {
    return;
  }
  outgoing.setHeader("connection", "close");
  const { socket } = incoming;
  const destroySoon = socket.destroySoon;
  let closing = false;
  // Node calls it behind an answer that closes, and the server's adapter again half a second later.
  socket.destroySoon = () => {
    if (!closing) {
      closing = true;
      socket.end();
      void letGoBy(incoming, letGoMs).then((over) => {
        destroySoon.call(socket);
        if (!over) {
          // The server waits here for the sender to hang up (`connections.ts`). One that goes on
          // sending does not: its connection goes as Node has it, once the answer has left.
          Socket.prototype.destroySoon.call(socket);
        }
      });
    }
  };
}
