import { readFile, stat } from "node:fs/promises";

// The files of pages that this app hands over itself: a plugin's bundle, and the stylesheet of
// its frames. They are anybody's to fetch, so one is held once, however many are being sent it,
// as `@skillcdn/console/web` holds the files of the console's own pages.

/**
 * Reads files, each into one buffer for as long as anybody holds it. One that changed on the disk
 * is another file, and one that could not be read is read anew for whoever asks next.
 */
export function createPageFiles(): (path: string) => Promise<Uint8Array> {
  const held = new Map<string, WeakRef<Uint8Array>>();
  const reading = new Map<string, Promise<Uint8Array>>();
  const read = async (path: string, name: string): Promise<Uint8Array> => {
    try {
      const bytes = await readFile(path);
      // Of those nobody holds any more, what is left is their names.
      for (const [other, ref] of held) {
        if (ref.deref() === undefined) {
          held.delete(other);
        }
      }
      held.set(name, new WeakRef(bytes));
      return bytes;
    } finally {
      reading.delete(name);
    }
  };
  return async (path) => {
    const { size, mtimeMs } = await stat(path);
    const name = `${path} ${size} ${mtimeMs}`;
    const there = held.get(name)?.deref();
    if (there !== undefined) {
      return there;
    }
    let under = reading.get(name);
    if (under === undefined) {
      under = read(path, name);
      reading.set(name, under);
    }
    return under;
  };
}

/** How much of a body is handed over at a time. */
const PIECE_BYTES = 64 * 1024;

/**
 * Bytes one behind another as a body that is taken a piece at a time, none of them a copy: a body
 * given whole is copied for each answer, and held whole until whoever asked has read it.
 */
export function inPieces(parts: readonly Uint8Array[]): ReadableStream<Uint8Array> {
  const pieces = (function* () {
    for (const part of parts) {
      for (let from = 0; from < part.length; from += PIECE_BYTES) {
        yield part.subarray(from, from + PIECE_BYTES);
      }
    }
  })();
  return new ReadableStream(
    {
      pull(controller) {
        const { value, done } = pieces.next();
        if (done === true) {
          controller.close();
        } else {
          controller.enqueue(value);
        }
      },
    },
    { highWaterMark: 0 },
  );
}
