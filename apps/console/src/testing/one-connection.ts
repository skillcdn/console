import { once } from "node:events";
import { connect } from "node:net";

// Test support: one connection to a server, kept, with what is sent on it said to the byte. A
// client of Node opens another where the first is gone, which is what a test of a connection that
// is kept wants to see and not to have mended. Not compiled.

export interface Reply {
  readonly status: number;
  /** By their names in small letters. */
  readonly headers: Readonly<Record<string, string>>;
  readonly text: string;
}

export interface OneConnection {
  /** Sends the head of a request, whose body, if it says it has one, is sent after it. */
  ask(method: string, path: string, headers?: Readonly<Record<string, string | number>>): void;
  /** Sends bytes as they are, and resolves once the system took them; rejects where the connection is gone before. */
  send(bytes: Uint8Array): Promise<void>;
  /** The next answer that has not been read here yet, a `100 Continue` among them; rejects where the connection is gone before one came whole. */
  reply(): Promise<Reply>;
  /** Resolves once the other side has said its last on the connection, on which this one can go on sending. */
  readonly over: Promise<void>;
  /** Resolves once the connection is no more, which this side hears of as it sends. */
  readonly gone: Promise<void>;
  /** Reads nothing from here on, so that what comes stays on its way; {@link OneConnection.read} goes on. */
  hold(): void;
  read(): void;
  /** Reads from here on, and waits so long after each piece that comes. */
  sip(everyMs: number): void;
  /** Says this side's last, and hears the other's out. */
  end(): void;
  /** Hangs up. */
  destroy(): void;
}

/** Bytes as a body of no length said beforehand carries them, `size` in each of its parts. */
export function inParts(bytes: Uint8Array, size = 64_000): Uint8Array {
  const parts: Uint8Array[] = [];
  for (let from = 0; from < bytes.length; from += size) {
    const part = bytes.subarray(from, from + size);
    parts.push(Buffer.from(`${part.length.toString(16)}\r\n`), part, Buffer.from("\r\n"));
  }
  return Buffer.concat([...parts, Buffer.from("0\r\n\r\n")]);
}

const HEAD_ENDS = "\r\n\r\n";
const PIECE_BYTES = 64 * 1024;

/** The body an answer begins with, of the length its head says or in parts, and the bytes it takes; nothing while it is not whole. */
function bodyIn(
  came: Buffer,
  headers: Readonly<Record<string, string>>,
): { readonly text: string; readonly bytes: number } | undefined {
  if (headers["transfer-encoding"] !== "chunked") {
    const bytes = Number(headers["content-length"] ?? 0);
    return came.length < bytes
      ? undefined
      : { text: came.subarray(0, bytes).toString("utf8"), bytes };
  }
  const parts: Buffer[] = [];
  let at = 0;
  for (;;) {
    const line = came.indexOf("\r\n", at);
    const size = Number.parseInt(came.subarray(at, line).toString("latin1"), 16);
    const end = line + 2 + size + 2;
    if (line === -1 || came.length < end) {
      return undefined;
    }
    if (size === 0) {
      return { text: Buffer.concat(parts).toString("utf8"), bytes: end };
    }
    parts.push(came.subarray(line + 2, line + 2 + size));
    at = end;
  }
}

export async function oneConnection(port: number): Promise<OneConnection> {
  const socket = connect({ host: "127.0.0.1", port, noDelay: true, allowHalfOpen: true });
  await once(socket, "connect");
  /** What came and is no answer's yet: a part of `held`, which has room for more behind it. */
  let came = Buffer.alloc(0);
  let held = came;
  let ended: string | undefined;
  let look: () => void = () => undefined;
  const gone = new Promise<void>((resolve) => {
    socket.once("close", () => resolve());
  });
  const over = new Promise<void>((resolve) => {
    const end = (how: string): void => {
      ended ??= how;
      look();
      resolve();
    };
    socket.once("end", () => end("ended"));
    socket.once("close", () => end("closed"));
    socket.on("error", (error) => end(`cut (${error.message})`));
  });
  socket.on("data", (part: Buffer) => {
    const bytes = came.length + part.length;
    if (came.byteOffset + bytes > held.byteOffset + held.length) {
      // Twice the room each time, or an answer of many megabytes is copied once for each part of it.
      held = Buffer.allocUnsafeSlow(2 * bytes);
      came.copy(held);
      came = held.subarray(0, came.length);
    }
    const from = came.byteOffset - held.byteOffset;
    part.copy(held, from + came.length);
    came = held.subarray(from, from + bytes);
    look();
  });

  /** The first answer of what came, taken off it, or nothing while it is not whole. */
  const take = (): Reply | undefined => {
    const ends = came.indexOf(HEAD_ENDS);
    if (ends === -1) {
      return undefined;
    }
    const [first = "", ...lines] = came.subarray(0, ends).toString("latin1").split("\r\n");
    const headers = Object.fromEntries(
      lines.map((line) => {
        const colon = line.indexOf(":");
        return [line.slice(0, colon).toLowerCase(), line.slice(colon + 1).trim()];
      }),
    );
    const body = bodyIn(came.subarray(ends + HEAD_ENDS.length), headers);
    if (body === undefined) {
      return undefined;
    }
    came = came.subarray(ends + HEAD_ENDS.length + body.bytes);
    return { status: Number(first.split(" ")[1]), headers, text: body.text };
  };

  return {
    over,
    gone,
    ask(method, path, headers = {}) {
      const lines = Object.entries({ host: "console.test", ...headers });
      socket.write(
        `${method} ${path} HTTP/1.1\r\n${lines.map(([name, value]) => `${name}: ${value}\r\n`).join("")}\r\n`,
      );
    },
    async send(bytes) {
      // Piece by piece: a system may take all of one write at once, however long nobody reads it.
      for (let from = 0; from < bytes.length; from += PIECE_BYTES) {
        await new Promise<void>((resolve, reject) => {
          socket.write(bytes.subarray(from, from + PIECE_BYTES), (error) =>
            error == null ? resolve() : reject(error),
          );
        });
      }
    },
    reply: () =>
      new Promise((resolve, reject) => {
        look = () => {
          const reply = take();
          if (reply !== undefined) {
            look = () => undefined;
            resolve(reply);
          } else if (ended !== undefined) {
            reject(new Error(`the connection was ${ended} before the answer came`));
          }
        };
        look();
      }),
    hold: () => void socket.pause(),
    read: () => void socket.resume(),
    sip: (everyMs) => {
      socket.on("data", () => {
        socket.pause();
        setTimeout(() => socket.resume(), everyMs);
      });
      socket.resume();
    },
    end: () => void socket.end(),
    destroy: () => void socket.destroy(),
  };
}
