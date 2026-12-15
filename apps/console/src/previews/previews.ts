import { Worker } from "node:worker_threads";
import { type PreviewEdge, previewBytesAtMost } from "@skillcdn/console/api";
import type { Logger } from "../logger.js";
import { pictureSizeOf } from "../picture-size.js";
import { type DrawRefusal, type PreviewType, workOf } from "./draw.js";
import type { PreviewDone, PreviewJob, PreviewReady } from "./preview-worker.js";

// The previews of pictures the console keeps (ADR-0287), for whoever may read the picture: its
// pages, its API and the command, and the plugins. Every caller has found the file and decided
// that the asker may read it before anything here is asked; this weighs the picture by its
// header, answers what it already holds, and draws the rest in one thread of its own, one picture
// at a time, within a time, a queue and a share of the queue for each asker. Nothing it holds is
// kept anywhere but in this process's memory, so that a file taken away leaves no preview of it
// behind, and nothing it holds makes an answer differ: another process answers the same.

/**
 * The most bytes drawing one preview may hold, reckoned from the picture's header (`workOf`):
 * a phone's photograph of twelve million pixels fits, one of twenty-four does not (ADR-0287).
 */
export const PREVIEW_WORK_BYTES = 320 * 1024 * 1024;
/** The longest side a picture may say it has to be drawn from. */
export const PREVIEW_SIDE_AT_MOST = 16_384;
/** The heap the thread's own objects may take, past which it is ended: the pixels are outside it. */
export const PREVIEW_HEAP_MB = 192;
/** How long one picture may take to draw before its thread is ended and another started. */
export const PREVIEW_TIME_MS = 15_000;
/** How many pictures wait while one is drawn, and how many of them one asker's may be. */
export const PREVIEW_WAITING_AT_MOST = 16;
export const PREVIEW_WAITING_PER_ASKER = 4;
/** How many bytes of previews are kept, for whoever asks for the same again. */
export const PREVIEW_CACHE_BYTES = 32 * 1024 * 1024;
/** How long a picture that failed to draw is not tried again, and how many are remembered. */
export const PREVIEW_FAILED_MS = 10 * 60 * 1000;
export const PREVIEW_FAILED_AT_MOST = 1000;
/** How long the thread stays with nothing to draw before it is ended, its memory with it. */
export const PREVIEW_IDLE_MS = 60_000;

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

export interface PreviewsOptions {
  /** The compiled thread, `dist/previews/preview-worker.js`; another in tests. */
  readonly worker: URL;
  readonly logger?: Logger | undefined;
  readonly timeMs?: number | undefined;
  readonly waitingAtMost?: number | undefined;
  readonly waitingPerAsker?: number | undefined;
  readonly cacheBytes?: number | undefined;
  readonly failedMs?: number | undefined;
  readonly idleMs?: number | undefined;
  readonly workAtMost?: number | undefined;
  readonly sideAtMost?: number | undefined;
  readonly now?: (() => number) | undefined;
}

interface Job {
  readonly id: number;
  readonly asker: string;
  readonly sha256: string;
  readonly edge: PreviewEdge;
  readonly bytes: Uint8Array;
  readonly done: (answer: PreviewAnswer) => void;
}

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
  readonly #waiting: Job[] = [];
  #drawing: (Job & { readonly timer: NodeJS.Timeout }) | undefined;
  #worker: Worker | undefined;
  #idle: NodeJS.Timeout | undefined;
  /** Whether the thread running now said it was ready: one that never did says nothing of a picture. */
  #ready = false;
  #nextId = 1;
  #closed = false;

  constructor(options: PreviewsOptions) {
    this.#options = options;
    this.#now = options.now ?? Date.now;
  }

  /** How many bytes of previews are kept now. */
  get keptBytes(): number {
    return this.#keptBytes;
  }

  /** Whether the thread is running now. */
  get running(): boolean {
    return this.#worker !== undefined;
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
    if (work > this.#workAtMost || Math.max(size.width, size.height) > this.#sideAtMost) {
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
    const waitingOfAsker = this.#waiting.filter((job) => job.asker === asker).length;
    if (
      this.#waiting.length >= (this.#options.waitingAtMost ?? PREVIEW_WAITING_AT_MOST) ||
      waitingOfAsker >= (this.#options.waitingPerAsker ?? PREVIEW_WAITING_PER_ASKER)
    ) {
      return none("busy");
    }
    const drawn = new Promise<PreviewAnswer>((done) => {
      this.#waiting.push({ id: this.#nextId++, asker, sha256, edge, bytes, done });
    });
    this.#next();
    return drawn;
  }

  /** Ends the thread, and answers whatever waits as too much asked; nothing is drawn after. */
  async close(): Promise<void> {
    this.#closed = true;
    for (const job of this.#waiting.splice(0)) {
      job.done(none("busy"));
    }
    if (this.#drawing !== undefined) {
      clearTimeout(this.#drawing.timer);
      this.#drawing.done(none("busy"));
      this.#drawing = undefined;
    }
    clearTimeout(this.#idle);
    const worker = this.#worker;
    this.#worker = undefined;
    await worker?.terminate();
  }

  get #workAtMost(): number {
    return this.#options.workAtMost ?? PREVIEW_WORK_BYTES;
  }

  get #sideAtMost(): number {
    return this.#options.sideAtMost ?? PREVIEW_SIDE_AT_MOST;
  }

  /** The thread, started where none runs: with nothing of the process's environment. */
  #thread(): Worker {
    if (this.#worker !== undefined) {
      return this.#worker;
    }
    const worker = new Worker(this.#options.worker, {
      env: {},
      resourceLimits: { maxOldGenerationSizeMb: PREVIEW_HEAP_MB, maxYoungGenerationSizeMb: 32 },
    });
    this.#ready = false;
    // It never holds the process up: shutdown ends it, and so does a while with nothing to draw.
    worker.unref();
    worker.on("message", (said: PreviewDone | PreviewReady) => {
      if ("ready" in said) {
        this.#ready = worker === this.#worker;
        return;
      }
      this.#answered(worker, said);
    });
    worker.on("error", (error: unknown) => this.#lost(worker, error));
    worker.on("messageerror", (error: unknown) => this.#lost(worker, error));
    worker.on("exit", (code: number) => this.#lost(worker, new Error(`exited with ${code}`)));
    this.#worker = worker;
    return worker;
  }

  #next(): void {
    if (this.#drawing !== undefined || this.#closed) {
      return;
    }
    const job = this.#waiting.shift();
    if (job === undefined) {
      clearTimeout(this.#idle);
      this.#idle = setTimeout(() => {
        const worker = this.#worker;
        this.#worker = undefined;
        void worker?.terminate();
      }, this.#options.idleMs ?? PREVIEW_IDLE_MS);
      this.#idle.unref();
      return;
    }
    clearTimeout(this.#idle);
    const timer = setTimeout(() => this.#tooLong(), this.#options.timeMs ?? PREVIEW_TIME_MS);
    timer.unref();
    const drawing = { ...job, timer };
    this.#drawing = drawing;
    // A copy of its own, handed over: the caller's bytes stay the caller's.
    const bytes = new Uint8Array(job.bytes);
    const sent: PreviewJob = {
      id: job.id,
      request: {
        bytes,
        edge: job.edge,
        bytesAtMost: previewBytesAtMost(job.edge),
        workAtMost: this.#workAtMost,
        sideAtMost: this.#sideAtMost,
      },
    };
    try {
      this.#thread().postMessage(sent, [bytes.buffer]);
    } catch (error) {
      this.#options.logger?.warn(
        { err: error instanceof Error ? error.message : String(error) },
        "the preview thread could not be started",
      );
      this.#end(drawing, none("failed"), false);
    }
  }

  #answered(worker: Worker, done: PreviewDone): void {
    const job = this.#drawing;
    if (worker !== this.#worker || job === undefined || done.id !== job.id) {
      return;
    }
    clearTimeout(job.timer);
    this.#drawing = undefined;
    const answer = this.#checked(job, done);
    if (answer.kind === "preview") {
      this.#keep(`${job.sha256}:${job.edge}`, answer);
    } else if (answer.reason === "failed") {
      this.#fail(job.sha256);
    }
    job.done(answer);
    this.#next();
  }

  /**
   * What the thread answered, believed only as far as its bytes say it: a PNG or a JPEG of the
   * size it says and within the bytes the size allows; anything else is a preview not drawn.
   */
  #checked(job: Job, done: PreviewDone): PreviewAnswer {
    const { drawn } = done;
    if (drawn.kind === "none") {
      return none(drawn.reason);
    }
    const said = pictureSizeOf(drawn.bytes);
    if (
      said === undefined ||
      said.type !== drawn.type ||
      said.width !== drawn.width ||
      said.height !== drawn.height ||
      said.turn !== 1 ||
      Math.max(said.width, said.height) > job.edge ||
      drawn.bytes.length > previewBytesAtMost(job.edge)
    ) {
      this.#options.logger?.error(
        { sha256: job.sha256, edge: job.edge },
        "a preview did not come back as the thread said it was drawn",
      );
      return none("failed");
    }
    return {
      kind: "preview",
      type: drawn.type,
      width: drawn.width,
      height: drawn.height,
      bytes: drawn.bytes,
      drawn: true,
    };
  }

  /** The picture being drawn took too long: its thread is ended, and the next starts another. */
  #tooLong(): void {
    const job = this.#drawing;
    if (job === undefined) {
      return;
    }
    this.#options.logger?.warn(
      { sha256: job.sha256, edge: job.edge },
      "a preview took too long to draw; its thread was ended",
    );
    this.#end(job, none("failed"));
  }

  /** The thread ended or failed under a picture: that picture is not tried again for a while. */
  #lost(worker: Worker | undefined, error: unknown): void {
    if (worker !== this.#worker || worker === undefined) {
      return;
    }
    const job = this.#drawing;
    this.#options.logger?.warn(
      { sha256: job?.sha256, err: error instanceof Error ? error.message : String(error) },
      "the preview thread ended",
    );
    if (job === undefined) {
      this.#worker = undefined;
      return;
    }
    this.#end(job, none("failed"), this.#ready);
  }

  #end(
    job: Job & { readonly timer: NodeJS.Timeout },
    answer: PreviewAnswer,
    picturesFault = true,
  ): void {
    clearTimeout(job.timer);
    this.#drawing = undefined;
    const worker = this.#worker;
    this.#worker = undefined;
    void worker?.terminate();
    if (picturesFault) {
      this.#fail(job.sha256);
    }
    job.done(answer);
    this.#next();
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
