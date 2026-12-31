import { randomBytes } from "node:crypto";
import { request as httpRequest } from "node:http";
import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import { projectPath, REST_ROUTES, restMeSchema, restTaskSchema } from "@skillcdn/console/api";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { bucketEnvironment, ensureBucket, keysUnder, testBucket } from "../testing/bucket.js";
import { tokenIn } from "../testing/workspace-people.js";
import { deploymentOf } from "../testing/workspaces.js";
import { type Serving, serveWorkspaces } from "../testing/workspaces-api.js";
import { removeWorkspace } from "./removal.js";
import { runWorkspacesRole } from "./roles.js";

// What the operator's words do to a workspace while a process serves it (ADR-0370): the words are
// run as an operator runs them, and the workspace is asked over a socket, at its host, by whoever
// worked in it. Real databases and a real bucket.

const at = testBucket(process.env.TEST_S3_URL);
const files = `test-${randomBytes(4).toString("hex")}/`;
const deployment = deploymentOf(process.env.TEST_DATABASE_URL, {
  environment: { ...bucketEnvironment(at, files), SHUTDOWN_GRACE_SECONDS: "1" },
});
const logger = pino({ level: "silent" });
const WAIT = { timeout: 20_000, interval: 50 };
const hostOf = (slug: string): string => `${slug}.console.example.com`;
const bearer = (secret: string) => ({ authorization: `Bearer ${secret}` });
const PROJECT = projectPath("ops");
let serving: Serving;

beforeAll(async () => {
  await ensureBucket(at);
  serving = await serveWorkspaces(deployment.config, { registry: { refreshEveryMs: 500 } });
  await vi.waitFor(
    async () => expect((await serving.ask("probe", "/readyz")).status).toBe(200),
    WAIT,
  );
}, 120_000);

afterAll(async () => {
  await serving?.stop();
});

const say = (...words: string[]) =>
  runWorkspacesRole(deployment.config, logger, "admin", ["workspace", ...words]);

const post = (slug: string, token: string, path: string, body: unknown) =>
  serving.ask(hostOf(slug), path, {
    method: "POST",
    headers: { ...bearer(token), "content-type": "application/json" },
    body: JSON.stringify(body),
  });

const project = (slug: string, token: string, key: string) =>
  post(slug, token, REST_ROUTES.projects, { key, name: key });

describe("a workspace that is served while the operator's words change it", () => {
  it("is read and not changed once it is suspended, and is whole again once it is resumed", async () => {
    const token = await tokenIn(deployment, await deployment.make("paused"));
    expect((await project("paused", token, "ops")).status).toBe(201);

    expect(await say("suspend", "paused")).toMatchObject({ refused: false });
    await vi.waitFor(
      async () => expect((await project("paused", token, "no")).status).toBe(403),
      WAIT,
    );
    const read = await serving.ask(hostOf("paused"), REST_ROUTES.projects, {
      headers: bearer(token),
    });
    expect(read.status).toBe(200);
    expect(read.text).toContain("ops");

    expect(await say("resume", "paused")).toMatchObject({ refused: false });
    await vi.waitFor(
      async () => expect((await project("paused", token, "lab")).status).toBe(201),
      WAIT,
    );
    const me = restMeSchema.parse(
      (await serving.ask(hostOf("paused"), REST_ROUTES.me, { headers: bearer(token) })).json(),
    );
    expect(me.person).toMatchObject({ login: "ada", role: "admin" });
  }, 120_000);

  it("is opened by nobody once it is closed, and is as it was once it is opened again", async () => {
    const token = await tokenIn(deployment, await deployment.make("shut"));
    expect((await project("shut", token, "ops")).status).toBe(201);
    const of = (path: string) => serving.ask(hostOf("shut"), path, { headers: bearer(token) });
    const before = (await of(REST_ROUTES.me)).json();

    expect(await say("close", "shut")).toMatchObject({ refused: false });
    await vi.waitFor(async () => {
      const read = await of(REST_ROUTES.projects);
      expect([read.status, read.json()]).toEqual([
        403,
        { error: expect.objectContaining({ code: "workspace.closed" }) },
      ]);
    }, WAIT);
    expect((await project("shut", token, "no")).status).toBe(403);

    expect(await say("resume", "shut")).toMatchObject({ refused: false });
    await vi.waitFor(async () => expect((await of(REST_ROUTES.me)).status).toBe(200), WAIT);
    // The token made before is good, and what was there is there: nothing was asked to be made again.
    expect((await of(REST_ROUTES.me)).json()).toEqual(before);
    expect((await of(REST_ROUTES.projects)).text).toContain("ops");
    expect((await project("shut", token, "lab")).status).toBe(201);
  }, 120_000);

  it("is nobody's name once it is deleted, and keeps nothing of a file that was still coming in", async () => {
    const row = await deployment.make("gone");
    const token = await tokenIn(deployment, row);
    expect((await project("gone", token, "ops")).status).toBe(201);
    const task = restTaskSchema.parse(
      (await post("gone", token, `${PROJECT}/tasks`, { title: "Hand in a file" })).json(),
    );
    const comments = `${PROJECT}/tasks/${task.id}/comments`;
    // One that came in whole, which goes with the rest.
    const whole = upload("gone", token, comments, "whole");
    whole.finish();
    expect((await whole.answered).status).toBe(201);
    expect(await keysUnder(at, `${files}${row.blobPrefix}`)).toHaveLength(1);

    // One whose request was let in, and whose last bytes come once the workspace is gone: nothing
    // is asked of the database between them and the bucket.
    const late = upload("gone", token, comments, "late");
    // And one whose last bytes come as soon as the database is gone, which the process that has
    // the request may not have heard of yet.
    const early = upload("gone", token, comments, "early");
    await sleep(1_500);
    let answered: number | undefined;
    // Closed and deleted by words that follow one another: the process may have heard of neither.
    expect(await say("close", "gone")).toMatchObject({ refused: false });
    const gone = await removeWorkspace(
      {
        atOnce: true,
        config: deployment.config,
        control: deployment.control,
        logger,
        now: new Date(),
        settle: () => Promise.resolve(),
        afterStep: async (step) => {
          if (step === "database") {
            early.finish();
            answered = (await early.answered).status;
          }
        },
      },
      "gone",
    );
    expect(gone).toMatchObject({
      refused: false,
      // The one that came in whole, and no other.
      said: expect.stringContaining("1 file in the bucket"),
    });
    expect(answered).toBe(503);
    await vi.waitFor(
      async () =>
        expect((await serving.ask(hostOf("gone"), REST_ROUTES.me)).json()).toEqual({
          error: { code: "not_found", message: "There is nothing at this path." },
        }),
      WAIT,
    );
    await vi.waitFor(
      () =>
        expect(serving.lines).toContainEqual(
          expect.objectContaining({ workspace: row.id, msg: "a workspace's unit is closed" }),
        ),
      WAIT,
    );
    late.finish();
    const { status } = await late.answered;
    expect(await keysUnder(at, `${files}${row.blobPrefix}`)).toEqual([]);
    expect(status).toBe(503);
  }, 120_000);
});

/** A file handed in whose last bytes are held back until `finish`. */
function upload(
  slug: string,
  token: string,
  path: string,
  content: string,
): { finish(): void; readonly answered: Promise<{ readonly status: number }> } {
  const boundary = "a-boundary-of-the-tests";
  const begins = `--${boundary}\r\ncontent-disposition: form-data; name="file"; filename="${content}.txt"\r\ncontent-type: text/plain\r\n\r\n${content}`;
  const ends = `\r\n--${boundary}--\r\n`;
  let request: ReturnType<typeof httpRequest> | undefined;
  const answered = new Promise<{ status: number }>((resolve, reject) => {
    request = httpRequest(
      {
        host: "127.0.0.1",
        port: serving.port,
        path,
        method: "POST",
        headers: {
          host: hostOf(slug),
          ...bearer(token),
          "content-type": `multipart/form-data; boundary=${boundary}`,
          "content-length": String(begins.length + ends.length),
        },
        agent: false,
      },
      (response) => {
        response.resume();
        response.on("end", () => resolve({ status: response.statusCode ?? 0 }));
      },
    );
    request.on("error", reject);
    request.write(begins);
  });
  // Where the test ended before it asked, the server going is no failure of its own.
  answered.catch(() => {});
  return { answered, finish: () => void request?.end(ends) };
}
