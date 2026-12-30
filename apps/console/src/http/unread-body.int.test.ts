import { randomBytes } from "node:crypto";
import { projectPath, REST_ROUTES, restRunSchema, restTaskSchema } from "@skillcdn/console/api";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "../db/client.js";
import { blobs } from "../db/schema.js";
import { apiOf, bearer, boardOf, formOf, fromPages } from "../testing/api.js";
import { createFixtureProvider } from "../testing/fixture-provider.js";
import { createHarness, type Harness, type HarnessOptions } from "../testing/harness.js";
import { inParts, oneConnection } from "../testing/one-connection.js";
import { startServer } from "./server.js";

// The whole console over a real connection, refusing what is large before it read it: the next
// request on the connection is answered there, whatever the workspace's set says of `protect`,
// and nothing of what went by is kept (`unread-body.ts`, whose bounds `unread-body.test.ts`
// holds). Needs PostgreSQL.

const OPTIONS: HarnessOptions = {
  providers: [createFixtureProvider("gh")],
  listed: ["alice", "bob"],
  admins: ["alice"],
};
const h = boardOf(process.env.TEST_DATABASE_URL, OPTIONS);
const board = projectPath("atlas");
const FILE_BYTES = 1_000_000;

let alice: string;
let bob: string;
let run: string;

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  await h.project(alice, { key: "atlas", name: "Atlas", visibility: "workspace" });
  const api = apiOf(h);
  const task = await api.sendAs(restTaskSchema, alice, "POST", `${board}/tasks`, {
    title: "Measure the line",
  });
  run = (await api.sendAs(restRunSchema, alice, "POST", `${board}/runs`, { taskId: task.id })).id;
});

const plenty = { pointsPerMinute: 6000, burst: 6000, atOnce: 60, busyMsPerMinute: 600_000 };
const LIMITS: readonly [string, HarnessOptions["limits"]][] = [
  ["in no set", undefined],
  [
    "in a set that names no protect",
    { own: { quotas: { projectsPerWorkspace: 50 }, until: undefined } },
  ],
  ["in a set that names one", { protect: { ...plenty, credential: plenty } }],
];

describe.each(LIMITS)("a workspace %s", (_, limits) => {
  let served: Harness;
  let server: Awaited<ReturnType<typeof startServer>>;

  beforeAll(async () => {
    served = createHarness(h.testDatabase, { ...OPTIONS, limits });
    server = await startServer({
      fetch: served.app.fetch,
      host: "127.0.0.1",
      port: 0,
      keepAliveMs: 65_000,
      requestTimeoutMs: 60_000,
      logger: pino({ level: "silent" }),
    });
  });

  afterAll(async () => {
    await server?.close(AbortSignal.timeout(5000));
    await served?.close();
  });

  it.each([
    {
      said: "a length",
      way: (body: Uint8Array) => ({ headers: { "content-length": body.length }, sent: body }),
    },
    {
      said: "no length",
      way: (body: Uint8Array) => ({
        headers: { "transfer-encoding": "chunked" },
        sent: inParts(body),
      }),
    },
  ])(
    "answers the next request where it refused a file that said $said, and keeps the one it takes",
    async ({ way }) => {
      const form = new Response(
        formOf({}, [
          { name: "line.bin", type: "application/octet-stream", bytes: randomBytes(FILE_BYTES) },
        ]),
      );
      const type = { "content-type": form.headers.get("content-type") ?? "" };
      const { headers, sent } = way(new Uint8Array(await form.arrayBuffer()));
      const kept = () => drizzleOf(h.testDatabase.database).$count(blobs);
      const before = await kept();
      const at = await oneConnection(server.port);
      const post = async (
        path: string,
        as: Record<string, string>,
      ): Promise<[number, string | undefined]> => {
        at.ask("POST", path, { ...as, ...type, ...headers });
        const [reply] = await Promise.all([at.reply(), at.send(sent)]);
        return [reply.status, reply.headers.connection];
      };
      const next = async (): Promise<number> => {
        at.ask("GET", REST_ROUTES.me, { cookie: alice });
        return (await at.reply()).status;
      };
      try {
        const files = `${board}/runs/${run}/files`;
        const refusals: [string, Record<string, string>, number][] = [
          [files, bearer("nobody's"), 401],
          [files, fromPages(bob), 403],
          [`${board}/runs/00000000-0000-4000-8000-000000000000/files`, fromPages(alice), 404],
          [REST_ROUTES.projects, fromPages(alice), 413],
        ];
        for (const [path, as, status] of refusals) {
          expect(await post(path, as)).toEqual([status, "keep-alive"]);
          expect(await next()).toBe(200);
        }
        expect(await kept()).toBe(before);
        expect(await post(files, fromPages(alice))).toEqual([201, "keep-alive"]);
        expect(await next()).toBe(200);
        expect(await kept()).toBe(before + 1);
      } finally {
        at.destroy();
      }
    },
  );
});
