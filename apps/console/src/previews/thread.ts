import { Worker } from "node:worker_threads";
import { type PreviewEdge, previewBytesAtMost } from "@skillcdn/console/api";
import type { Logger } from "../logger.js";
import { pictureSizeOf } from "../picture-size.js";
import type { DrawRefusal, PreviewType } from "./draw.js";
import type { PreviewDone, PreviewJob, PreviewReady } from "./preview-worker.js";

// The thread that draws previews (ADR-0287), one for a process and one picture at a time, within
// a time, for whoever holds previews of its own: a console, or each of the workspaces a process
// serves. It keeps what it is asked and nothing of what it answered, and takes those who ask in
// turn, one picture each, so that however many one of them asks for, another waits for what is
// being drawn and for one picture of each that came before it, never for a queue.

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
/** How long the thread stays with nothing to draw before it is ended, its memory with it. */
export const PREVIEW_IDLE_MS = 60_000;

/**
 * How many bytes of pictures wait for the thread at most, those of everyone who draws with it
 * together: what the queue of a console by itself holds, sixteen of the largest files.
 */
export const PREVIEW_WAITING_BYTES = 160 * 1024 * 1024;

export interface PreviewThreadOptions {
  /** The compiled thread, `dist/previews/preview-worker.js`; another in tests. */
  readonly worker: URL;
  readonly logger?: Logger | undefined;
  readonly timeMs?: number | undefined;
  readonly idleMs?: number | undefined;
  readonly workAtMost?: number | undefined;
  readonly sideAtMost?: number | undefined;
  readonly waitingBytes?: number | undefined;
}

/** What came of a picture the thread was asked to draw. */
export type Drawing =
  | {
      readonly kind: "drawn";
      readonly type: PreviewType;
      readonly width: number;
      readonly height: number;
      readonly bytes: Uint8Array;
    }
  /** Not drawn; `held` where the picture is what failed, and is not to be tried again for a while. */
  | { readonly kind: "none"; readonly reason: DrawRefusal; readonly held: boolean }
  /** Whoever asked let go of it, or the thread is closed. */
  | { readonly kind: "let_go" };

export interface DrawingAsked {
  /** Whose it is among those of the one that asks: a person's id, a plugin's key. */
  readonly asker: string;
  readonly sha256: string;
  readonly edge: PreviewEdge;
  readonly bytes: Uint8Array;
  /** Where a word about this picture is logged; the thread's own where left out. */
  readonly logger?: Logger | undefined;
}

interface Job extends DrawingAsked {
  readonly id: number;
  readonly owner: object;
  readonly done: (drawing: Drawing) => void;
}

const LET_GO: Drawing = { kind: "let_go" };
const failed = (held: boolean): Drawing => ({ kind: "none", reason: "failed", held });

export class PreviewThread {
  readonly #options: PreviewThreadOptions;
  /** What waits of each that asks, in the order their turns come. */
  readonly #turns = new Map<object, Job[]>();
  #drawing: (Job & { readonly timer: NodeJS.Timeout }) | undefined;
  #worker: Worker | undefined;
  #idle: NodeJS.Timeout | undefined;
  /** Whether the thread running now said it was ready: one that never did says nothing of a picture. */
  #ready = false;
  #nextId = 1;
  #closed = false;

  constructor(options: PreviewThreadOptions) {
    this.#options = options;
  }

  /** Whether the thread is running now. */
  get running(): boolean {
    return this.#worker !== undefined;
  }

  /** The most bytes drawing one preview may hold. */
  get workAtMost(): number {
    return this.#options.workAtMost ?? PREVIEW_WORK_BYTES;
  }

  /** The longest side a picture may say it has. */
  get sideAtMost(): number {
    return this.#options.sideAtMost ?? PREVIEW_SIDE_AT_MOST;
  }

  /** What waits of `owner`, without the picture being drawn: how much is its own to bound. */
  waiting(owner: object): readonly DrawingAsked[] {
    return this.#turns.get(owner) ?? [];
  }

  /**
   * Whether `bytes` more of `owner`'s may wait. One that has nothing waiting is let in however
   * much the others have there: it waits for one turn of each, and never for their queues.
   */
  roomFor(owner: object, bytes: number): boolean {
    if (this.waiting(owner).length === 0) {
      return true;
    }
    let held = bytes;
    for (const waiting of this.#turns.values()) {
      for (const job of waiting) {
        held += job.bytes.length;
      }
    }
    return held <= (this.#options.waitingBytes ?? PREVIEW_WAITING_BYTES);
  }

  /** Draws a picture for `owner` once its turn comes. Never rejects. */
  draw(owner: object, asked: DrawingAsked): Promise<Drawing> {
    if (this.#closed) {
      return Promise.resolve(LET_GO);
    }
    const drawn = new Promise<Drawing>((done) => {
      const job = { ...asked, id: this.#nextId++, owner, done };
      const waiting = this.#turns.get(owner);
      if (waiting === undefined) {
        this.#turns.set(owner, [job]);
      } else {
        waiting.push(job);
      }
    });
    this.#next();
    return drawn;
  }

  /**
   * Lets go of everything `owner` asked for: what waits is not drawn, and what is being drawn is
   * answered to nobody and ends within its time, the thread being others' as well.
   */
  letGo(owner: object): void {
    const waiting = this.#turns.get(owner) ?? [];
    this.#turns.delete(owner);
    for (const job of waiting) {
      job.done(LET_GO);
    }
    if (this.#drawing?.owner === owner) {
      this.#drawing.done(LET_GO);
    }
  }

  /** Ends the thread, and lets go of whatever anybody asked for; nothing is drawn after. */
  async close(): Promise<void> {
    this.#closed = true;
    for (const owner of [...this.#turns.keys()]) {
      this.letGo(owner);
    }
    if (this.#drawing !== undefined) {
      clearTimeout(this.#drawing.timer);
      this.#drawing.done(LET_GO);
      this.#drawing = undefined;
    }
    clearTimeout(this.#idle);
    const worker = this.#worker;
    this.#worker = undefined;
    await worker?.terminate();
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

  /** The picture whose turn it is: the first that waits of whoever was drawn for longest ago. */
  #take(): Job | undefined {
    for (const [owner, waiting] of this.#turns) {
      const job = waiting.shift();
      if (waiting.length === 0) {
        this.#turns.delete(owner);
      }
      if (job !== undefined) {
        return job;
      }
    }
    return undefined;
  }

  #next(): void {
    if (this.#drawing !== undefined || this.#closed) {
      return;
    }
    const job = this.#take();
    clearTimeout(this.#idle);
    if (job === undefined) {
      this.#idle = setTimeout(() => {
        const worker = this.#worker;
        this.#worker = undefined;
        void worker?.terminate();
      }, this.#options.idleMs ?? PREVIEW_IDLE_MS);
      this.#idle.unref();
      return;
    }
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
        workAtMost: this.workAtMost,
        sideAtMost: this.sideAtMost,
      },
    };
    try {
      this.#thread().postMessage(sent, [bytes.buffer]);
    } catch (error) {
      this.#loggerOf(job)?.warn(
        { err: error instanceof Error ? error.message : String(error) },
        "the preview thread could not be started",
      );
      this.#lose(failed(false));
    }
  }

  #loggerOf(job: DrawingAsked | undefined): Logger | undefined {
    return job?.logger ?? this.#options.logger;
  }

  /** Answers the picture being drawn, and goes on with the next: whoever it was drawn for waits its turn behind the others. */
  #end(drawing: Drawing): void {
    const job = this.#drawing;
    if (job === undefined) {
      return;
    }
    clearTimeout(job.timer);
    this.#drawing = undefined;
    const waiting = this.#turns.get(job.owner);
    if (waiting !== undefined) {
      this.#turns.delete(job.owner);
      this.#turns.set(job.owner, waiting);
    }
    job.done(drawing);
    this.#next();
  }

  /** The same, where the thread that drew it is of no more use: the next picture starts another. */
  #lose(drawing: Drawing): void {
    const worker = this.#worker;
    this.#worker = undefined;
    void worker?.terminate();
    this.#end(drawing);
  }

  #answered(worker: Worker, done: PreviewDone): void {
    const job = this.#drawing;
    if (worker !== this.#worker || job === undefined || done.id !== job.id) {
      return;
    }
    this.#end(this.#checked(job, done));
  }

  /**
   * What the thread answered, believed only as far as its bytes say it: a PNG or a JPEG of the
   * size it says and within the bytes the size allows; anything else is a preview not drawn.
   */
  #checked(job: Job, done: PreviewDone): Drawing {
    const { drawn } = done;
    if (drawn.kind === "none") {
      return { kind: "none", reason: drawn.reason, held: drawn.reason === "failed" };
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
      this.#loggerOf(job)?.error(
        { sha256: job.sha256, edge: job.edge },
        "a preview did not come back as the thread said it was drawn",
      );
      return failed(true);
    }
    return {
      kind: "drawn",
      type: drawn.type,
      width: drawn.width,
      height: drawn.height,
      bytes: drawn.bytes,
    };
  }

  /** The picture being drawn took too long: its thread is ended, and the next starts another. */
  #tooLong(): void {
    const job = this.#drawing;
    if (job === undefined) {
      return;
    }
    this.#loggerOf(job)?.warn(
      { sha256: job.sha256, edge: job.edge },
      "a preview took too long to draw; its thread was ended",
    );
    this.#lose(failed(true));
  }

  /** The thread ended or failed under a picture: that picture is not tried again for a while. */
  #lost(worker: Worker, error: unknown): void {
    if (worker !== this.#worker) {
      return;
    }
    const job = this.#drawing;
    this.#loggerOf(job)?.warn(
      { sha256: job?.sha256, err: error instanceof Error ? error.message : String(error) },
      "the preview thread ended",
    );
    if (job === undefined) {
      this.#worker = undefined;
      return;
    }
    this.#lose(failed(this.#ready));
  }
}
