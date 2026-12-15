import { parentPort } from "node:worker_threads";
import { type Drawn, type DrawRequest, drawPreview } from "./draw.js";

// The preview thread (ADR-0287): started by `Previews` with an empty environment, it draws one
// preview at a time and answers it, and holds nothing of the console's. Compiled to
// dist/previews/preview-worker.js.

/** What the thread is sent: a job's number, and what to draw. */
export interface PreviewJob {
  readonly id: number;
  readonly request: DrawRequest;
}

/** What it says once its code is loaded, before any job: a thread that never says it failed to start. */
export interface PreviewReady {
  readonly ready: true;
}

/** What it answers: the job's number, and the preview or why there is none. */
export interface PreviewDone {
  readonly id: number;
  readonly drawn: Drawn;
}

parentPort?.on("message", (job: PreviewJob) => {
  let drawn: Drawn;
  try {
    drawn = drawPreview(job.request);
  } catch {
    drawn = { kind: "none", reason: "failed" };
  }
  if (drawn.kind === "drawn") {
    // Bytes of their own, handed over and not copied: an encoder's may be a view of a pool.
    const bytes = new Uint8Array(drawn.bytes);
    const done: PreviewDone = { id: job.id, drawn: { ...drawn, bytes } };
    parentPort?.postMessage(done, [bytes.buffer]);
    return;
  }
  parentPort?.postMessage({ id: job.id, drawn } satisfies PreviewDone);
});

parentPort?.postMessage({ ready: true } satisfies PreviewReady);
