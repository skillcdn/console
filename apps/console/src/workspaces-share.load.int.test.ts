import process from "node:process";
import { REST_ROUTES } from "@skillcdn/console/api";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { formOf } from "./testing/api.js";
import { noise, pngOf } from "./testing/picture-pixels.js";
import { formBody, inProject, type Seeded, seedWorkspace } from "./testing/workspace-seed.js";
import { workspacesOf } from "./testing/workspaces.js";
import { type Serving, serveWorkspaces } from "./testing/workspaces-api.js";

// How much slower one workspace answers while another is asked for all it can be (ADR-0371):
// `pnpm test:load`. Two workspaces share a process, its one thread and the thread that draws
// previews; each has its own pool and its own role. What is held here is that the quiet one is
// answered, whole and by its own; how fast is written out as figures and held nowhere, since a
// machine under a check says nothing of it.

// The thread that draws previews is compiled: the process of these tests names the built one.
vi.mock("./previews/previews.js", async (original) => ({
  ...(await original<typeof import("./previews/previews.js")>()),
  PREVIEW_WORKER: new URL("../dist/previews/preview-worker.js", import.meta.url),
}));

const deployment = workspacesOf(process.env.TEST_DATABASE_URL, ["acme", "globex"]);
/** How long the quiet one is asked under each load, and how many ask of the other at once. */
const FOR_MS = 5_000;
const AT_ONCE = 48;

let serving: Serving;
let acme: Seeded;
let globex: Seeded;

beforeAll(async () => {
  serving = await serveWorkspaces(deployment.config);
  await vi.waitFor(async () => expect((await serving.ask("probe", "/readyz")).status).toBe(200), {
    timeout: 60_000,
    interval: 50,
  });
  const [one, other] = deployment.workspaces;
  if (one === undefined || other === undefined) {
    throw new Error("the deployment was made with no two workspaces");
  }
  acme = await seedWorkspace(deployment, serving, one);
  globex = await seedWorkspace(deployment, serving, other);
});
afterAll(async () => {
  await serving?.stop();
});

/** What the quiet one asks: a page's reads, one after the other, as one person's browser does. */
const readsOf = (of: Seeded): readonly string[] => [
  REST_ROUTES.me,
  inProject(of.refs.project, "tasks"),
  inProject(of.refs.project, "tasks", of.refs.task),
  REST_ROUTES.notifications,
];

type Load = (turn: number) => Promise<number>;

/** The quiet one's answers for a while, while `AT_ONCE` ask of the other without a pause. */
async function under(load: Load | undefined) {
  let going = true;
  const answered = new Map<number, number>();
  const loading =
    load === undefined
      ? []
      : Array.from({ length: AT_ONCE }, async (_, asker) => {
          for (let turn = asker; going; turn += AT_ONCE) {
            const status = await load(turn);
            answered.set(status, (answered.get(status) ?? 0) + 1);
          }
        });
  const took: number[] = [];
  const page = { cookie: globex.ada.cookie };
  const until = performance.now() + FOR_MS;
  while (performance.now() < until) {
    for (const path of readsOf(globex)) {
      const from = performance.now();
      const { status, text } = await serving.ask(globex.host, path, { headers: page });
      took.push(performance.now() - from);
      expect(status, text).toBe(200);
      expect(text).not.toContain(acme.mark);
    }
  }
  going = false;
  await Promise.all(loading);
  took.sort((a, b) => a - b);
  const at = (part: number): number =>
    Math.round((took[Math.min(took.length - 1, Math.floor(took.length * part))] ?? 0) * 10) / 10;
  return {
    asked: took.length,
    p50: at(0.5),
    p95: at(0.95),
    most: at(1),
    others: Object.fromEntries(answered),
  };
}

describe("one workspace, while another is asked for all it can be", () => {
  it("is answered: the figures are written out", async () => {
    const page = { cookie: acme.ada.cookie, origin: acme.origin };
    const statusOf = async (path: string, init: Parameters<Serving["ask"]>[2] = {}) =>
      (await serving.ask(acme.host, path, { ...init, headers: { ...page, ...init.headers } }))
        .status;
    const picture = await formBody(
      formOf({}, [{ name: "large.png", type: "image/png", bytes: pngOf(1600, 1200, noise(7)) }]),
    );
    const kept = await serving.ask(
      acme.host,
      inProject(acme.refs.project, "docs", acme.refs.doc, "files"),
      { method: "POST", headers: { ...page, "content-type": picture.type }, body: picture.body },
    );
    const file = (kept.json() as { files: { id: string }[] }).files.at(-1)?.id ?? "";
    const reads = readsOf(acme);
    const figures = {
      alone: await under(undefined),
      // What needs no database but the asker's session.
      nobody: await under(() => serving.ask(acme.host, REST_ROUTES.me).then((a) => a.status)),
      reads: await under((turn) => statusOf(reads[turn % reads.length] ?? "")),
      writes: await under((turn) =>
        statusOf(inProject(acme.refs.project, "tasks"), {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ title: `Task ${turn}`, body: "x".repeat(20_000) }),
        }),
      ),
      files: await under(() =>
        statusOf(inProject(acme.refs.project, "docs", acme.refs.doc, "files", file)),
      ),
      previews: await under((turn) =>
        statusOf(
          `${inProject(acme.refs.project, "docs", acme.refs.doc, "files", file)}?preview=${[512, 1024][turn % 2]}`,
        ),
      ),
    };
    process.stdout.write(`${JSON.stringify(figures, undefined, 1)}\n`);
  });
});
