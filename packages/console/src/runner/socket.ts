import type { WakeSocket } from "./types.js";

/**
 * Opens a socket for a wake source, by the runtime's own client: the messages of text it
 * carries, until it closes, and how it was closed. For whoever hosts a runner, the command and
 * the console's own role alike.
 */
export function openWakeSocket(url: string): WakeSocket {
  const socket = new WebSocket(url);
  const waiting: string[] = [];
  let closed = false;
  let wake: (() => void) | undefined;
  const turn = (): void => {
    wake?.();
    wake = undefined;
  };
  socket.addEventListener("message", (event) => {
    if (typeof event.data === "string") {
      waiting.push(event.data);
      turn();
    }
  });
  const end = (): void => {
    closed = true;
    turn();
  };
  // How it was closed, for a source that goes by the number a messenger gives: the number
  // and the other side's words for it, held to a length.
  const closing = new Promise<{ readonly code: number; readonly reason: string }>((said) => {
    socket.addEventListener("close", (event) => {
      said({
        code: Number.isSafeInteger(event.code) ? event.code : 0,
        reason: typeof event.reason === "string" ? event.reason.slice(0, 200) : "",
      });
    });
  });
  socket.addEventListener("close", end);
  socket.addEventListener("error", end);
  return {
    messages: (async function* () {
      for (;;) {
        const next = waiting.shift();
        if (next !== undefined) {
          yield next;
        } else if (closed) {
          return;
        } else {
          await new Promise<void>((resolve) => {
            wake = resolve;
          });
        }
      }
    })(),
    send(text) {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(text);
      }
    },
    close(code) {
      end();
      try {
        // A number a client may not give is given as none: the socket is closed all the same.
        if (code !== undefined && (code === 1000 || (code >= 3000 && code <= 4999))) {
          socket.close(code);
        } else {
          socket.close();
        }
      } catch {
        // Closed already, or never opened: there is nothing to close.
      }
    },
    closed: closing,
  };
}
