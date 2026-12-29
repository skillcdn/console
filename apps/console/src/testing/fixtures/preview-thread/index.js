import { BroadcastChannel, parentPort } from "node:worker_threads";
import { drawPreview } from "../../../../dist/previews/draw.js";

// A preview thread for the tests of `Previews` (ADR-0287): it draws as the console's does, but a
// picture that carries a word of the tests' does what the word says: never answers, is held until
// the test lets it go, ends the thread, says a preview is a size it is not, or says whether the
// thread was handed anything of the process's environment.

const said = (bytes, word) => Buffer.from(bytes).includes(`fixture:${word}`);

parentPort?.on("message", (job) => {
  const { bytes } = job.request;
  if (said(bytes, "hang")) {
    for (;;) {
      // Never answers: what the time bound is for.
    }
  }
  if (said(bytes, "held")) {
    // Drawn once the test says so, on the channel it is told on that the picture is held.
    const channel = new BroadcastChannel("fixture:held");
    channel.onmessage = () => {
      channel.close();
      parentPort?.postMessage({ id: job.id, drawn: drawPreview(job.request) });
    };
    channel.postMessage("held");
    return;
  }
  if (said(bytes, "exit")) {
    process.exit(3);
  }
  if (said(bytes, "env")) {
    const reason = Object.keys(process.env).length === 0 ? "unsupported" : "failed";
    parentPort?.postMessage({ id: job.id, drawn: { kind: "none", reason } });
    return;
  }
  const drawn = drawPreview(job.request);
  if (said(bytes, "lie") && drawn.kind === "drawn") {
    parentPort?.postMessage({ id: job.id, drawn: { ...drawn, width: drawn.width + 1 } });
    return;
  }
  parentPort?.postMessage({ id: job.id, drawn });
});

parentPort?.postMessage({ ready: true });
