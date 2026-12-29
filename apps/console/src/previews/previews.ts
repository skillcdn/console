import { type PreviewEdge, previewBytesAtMost } from "@skillcdn/console/api";
import type { Logger } from "../logger.js";
import { pictureSizeOf } from "../picture-size.js";
import { type DrawRefusal, type PreviewType, workOf } from "./draw.js";
import { PreviewThread, type PreviewThreadOptions } from "./thread.js";

// The previews of pictures the console keeps (ADR-0287), for whoever may read the picture: its
// pages, its API and the command, and the plugins. Every caller has found the file and decided
// that the asker may read it before anything here is asked; this weighs the picture by its
// header, answers what it already holds, and has the rest drawn in a thread, one picture at a
// time (`PreviewThread`), within a queue and a share of the queue for each asker. Nothing it
// holds is kept anywhere but in this process's memory, so that a file taken away leaves no
// preview of it behind, and nothing it holds makes an answer differ: another process answers the
// same. In a process that serves several workspaces each has previews of its own, and the thread
// alone is all of theirs (ADR-0360): what is kept, what failed and what waits is a workspace's,
// and the bytes of all that waits have one bound, since they are held in one process's memory.

/** How many pictures wait while one is drawn, and how many of them one asker's may be. */
export const PREVIEW_WAITING_AT_MOST = 16;
export const PREVIEW_WAITING_PER_ASKER = 4;
/** How many bytes of previews are kept, for whoever asks for the same again. */
export const PREVIEW_CACHE_BYTES = 32 * 1024 * 1024;
/** How long a picture that failed to draw is not tried again, and how many are remembered. */
export const PREVIEW_FAILED_MS = 10 * 60 * 1000;
export const PREVIEW_FAILED_AT_MOST = 1000;

/** Why there is no preview: not a kind one is drawn of, too large, too much asked at once, or not drawn. */
export type PreviewRefusal = DrawRefusal | "busy";

export type PreviewAnswer =
  | {
      readonly kind: "preview";
      readonly type: PreviewType;
      readonly width: number;
      readonly height: number;
      readonly bytes: Uint8Array;
      /** Whether it was drawn; else it is the picture as it is kept, already within the size. */
      readonly drawn: boolean;
    }
  | { readonly kind: "none"; readonly reason: PreviewRefusal };

export interface PreviewsBounds {
  readonly logger?: Logger | undefined;
  readonly waitingAtMost?: number | undefined;
  readonly waitingPerAsker?: number | undefined;
  readonly cacheBytes?: number | undefined;
  readonly failedMs?: number | undefined;
  readonly now?: (() => number) | undefined;
}

/** With `thread`, the process's own, which others draw with as well and whoever made it closes; else what one of its own is started with. */
export type PreviewsOptions = PreviewsBounds &
  ({ readonly thread: PreviewThread } | PreviewThreadOptions);

const none = (reason: PreviewRefusal): PreviewAnswer => ({ kind: "none", reason });

export class Previews {
  readonly #options: PreviewsOptions;
  readonly #now: () => number;
  /** Previews drawn, by the picture's hash and the size, in the order last used. */
  readonly #kept = new Map<string, PreviewAnswer & { kind: "preview" }>();
  #keptBytes = 0;
  /** The pictures that could not be drawn, by hash, with when they may be tried again. */
  readonly #failed = new Map<string, number>();
  readonly #inFlight = new Map<string, Promise<PreviewAnswer>>();
  readonly #thread: PreviewThread;
  #closed = false;

  constructor(options: PreviewsOptions) {
    this.#options = options;
    this.#now = options.now ?? Date.now;
    this.#thread = "thread" in options ? options.thread : new PreviewThread(options);
  }

  /** How many bytes of previews are kept now. */
  get keptBytes(): number {
    return this.#keptBytes;
  }

  /** Whether the thread is running now. */
  get running(): boolean {
    return this.#thread.running;
  }

  /**
   * The preview of a picture at a size, for `asker` (a person's id, a plugin's key): one kept,
   * the picture's own bytes where they are already within the size, or one drawn now. `load`
   * reads the picture's bytes, and is called only where nothing kept answers.
   */
  async of(
    sha256: string,
    load: () => Promise<Uint8Array>,
    edge: PreviewEdge,
    asker: string,
  ): Promise<PreviewAnswer> {
    if (this.#closed) {
      return none("busy");
    }
    const key = `${sha256}:${edge}`;
    const kept = this.#kept.get(key);
    if (kept !== undefined) {
      this.#kept.delete(key);
      this.#kept.set(key, kept);
      return kept;
    }
    const failedUntil = this.#failed.get(sha256);
    if (failedUntil !== undefined) {
      if (failedUntil > this.#now()) {
        return none("failed");
      }
      this.#failed.delete(sha256);
    }
    // Whoever asks for the same while it is made waits for the same answer: each has been let read it.
    const pending = this.#inFlight.get(key);
    if (pending !== undefined) {
      return pending;
    }
    const made = this.#make(sha256, load, edge, asker).finally(() => this.#inFlight.delete(key));
    this.#inFlight.set(key, made);
    return made;
  }

  async #make(
    sha256: string,
    load: () => Promise<Uint8Array>,
    edge: PreviewEdge,
    asker: string,
  ): Promise<PreviewAnswer> {
    const bytes = await load();
    const size = pictureSizeOf(bytes);
    if (size === undefined) {
      return none("unsupported");
    }
    const work = workOf(size, edge);
    if (work === undefined) {
      return none("unsupported");
    }
    if (
      work > this.#thread.workAtMost ||
      Math.max(size.width, size.height) > this.#thread.sideAtMost
    ) {
      return none("too_large");
    }
    // A picture already a preview is its own: upright, still, within the side and the bytes.
    if (
      !size.animated &&
      size.turn === 1 &&
      Math.max(size.width, size.height) <= edge &&
      bytes.length <= previewBytesAtMost(edge)
    ) {
      return {
        kind: "preview",
        type: size.type,
        width: size.width,
        height: size.height,
        bytes,
        drawn: false,
      };
    }
    const waiting = this.#thread.waiting(this);
    if (
      this.#closed ||
      waiting.length >= (this.#options.waitingAtMost ?? PREVIEW_WAITING_AT_MOST) ||
      waiting.filter((job) => job.asker === asker).length >=
        (this.#options.waitingPerAsker ?? PREVIEW_WAITING_PER_ASKER) ||
      !this.#thread.roomFor(this, bytes.length)
    ) {
      return none("busy");
    }
    const drawing = await this.#thread.draw(this, {
      asker,
      sha256,
      edge,
      bytes,
      logger: this.#options.logger,
    });
    if (drawing.kind === "let_go") {
      return none("busy");
    }
    if (drawing.kind === "none") {
      if (drawing.held) {
        this.#fail(sha256);
      }
      return none(drawing.reason);
    }
    const answer = { ...drawing, kind: "preview", drawn: true } as const;
    this.#keep(`${sha256}:${edge}`, answer);
    return answer;
  }

  /**
   * Answers whatever waits as too much asked, and keeps nothing; nothing is drawn after. The
   * thread ends with it where it is its own.
   */
  async close(): Promise<void> {
    this.#closed = true;
    this.#kept.clear();
    this.#keptBytes = 0;
    this.#failed.clear();
    if ("thread" in this.#options) {
      this.#thread.letGo(this);
    } else {
      await this.#thread.close();
    }
  }

  #fail(sha256: string): void {
    this.#failed.delete(sha256);
    this.#failed.set(sha256, this.#now() + (this.#options.failedMs ?? PREVIEW_FAILED_MS));
    while (this.#failed.size > PREVIEW_FAILED_AT_MOST) {
      const oldest = this.#failed.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      this.#failed.delete(oldest);
    }
  }

  #keep(key: string, answer: PreviewAnswer & { kind: "preview" }): void {
    const most = this.#options.cacheBytes ?? PREVIEW_CACHE_BYTES;
    if (answer.bytes.length > most) {
      return;
    }
    this.#kept.set(key, answer);
    this.#keptBytes += answer.bytes.length;
    while (this.#keptBytes > most) {
      const oldest = this.#kept.entries().next().value;
      if (oldest === undefined) {
        break;
      }
      this.#kept.delete(oldest[0]);
      this.#keptBytes -= oldest[1].bytes.length;
    }
  }
}

/** The compiled thread, beside this module once built; the tests name it in `dist/`. */
export const PREVIEW_WORKER = new URL("./preview-worker.js", import.meta.url);
