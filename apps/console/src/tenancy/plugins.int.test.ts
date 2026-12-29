import { createHmac } from "node:crypto";
import process from "node:process";
import {
  pluginPath,
  projectPath,
  REST_ROUTES,
  restPluginFileHandleSchema,
} from "@skillcdn/console/api";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { NOTICES_AFTER_START_MS } from "../plugins/notices.js";
import {
  ALWAYS_QUIET,
  HOSTS_AT_MOST,
  KIOSK_CONSENT,
  type Kiosk,
  kiosksOf,
  SLOW,
  WAIT,
} from "../testing/kiosks.js";

// One plugin on in two workspaces of a deployment (ADR-0372), through the whole of it: the api
// that serves both and does the worker's work, each workspace's own database, and hosts of their
// own. What the one is told, keeps, sends and does is read back in it and looked for in the
// other. A rollout is in plugins-rollout.int.test.ts, a workspace that is suspended or taken away
// in plugins-ending.int.test.ts.

describe("one plugin on in two workspaces", () => {
  /** How far ahead of the machine the clock of the jobs stands. */
  let ahead = 0;
  const kiosks = kiosksOf(process.env, ["north", "south"], {
    worker: { ...ALWAYS_QUIET, clock: { now: () => new Date(Date.now() + ahead) } },
  });
  const { ask, run, dataOf, notesOf, at, sent } = kiosks;
  let north: Kiosk;
  let south: Kiosk;
  beforeAll(() => {
    north = kiosks.of("north");
    south = kiosks.of("south");
  });

  it(
    "is each workspace's own: its settings, its records, its schema and its files",
    SLOW,
    async () => {
      expect((await dataOf<{ kept: string[] }>(north, ["keep", "from the north"])).kept).toEqual([
        `${north.sign}: from the north`,
      ]);
      expect((await dataOf<{ kept: string[] }>(south, ["keep", "from the south"])).kept).toEqual([
        `${south.sign}: from the south`,
      ]);
      expect(await notesOf(north)).toEqual([`${north.sign}: from the north`]);

      // Its schema, through a role of its own at its own database.
      expect(await dataOf(north, ["visit", "nora"])).toEqual({
        visits: ["nora"],
        role: `${north.row.databaseName}_p_kiosk`,
      });
      expect(await dataOf(south, ["visit", "sami"])).toEqual({
        visits: ["sami"],
        role: `${south.row.databaseName}_p_kiosk`,
      });

      // A file kept with a record: at the other's address it is nothing.
      const boundary = "kiosk-boundary";
      const uploaded = await kiosks.serving.ask(north.row.host, pluginPath("kiosk", "files"), {
        method: "POST",
        headers: {
          authorization: `Bearer ${north.bearer}`,
          "content-type": `multipart/form-data; boundary=${boundary}`,
        },
        body: `--${boundary}\r\ncontent-disposition: form-data; name="file"; filename="plan.txt"\r\ncontent-type: text/plain\r\n\r\nthe north's plan\r\n--${boundary}--\r\n`,
      });
      expect(uploaded.status, uploaded.text).toBe(201);
      const { handle } = restPluginFileHandleSchema.parse(uploaded.json());
      const taken = await run(south, ["keep", "not mine"], { files: [handle] });
      expect(taken.status, taken.text).toBe(400);
      const { file } = await dataOf<{ file: string }>(north, ["keep", "with a plan"], {
        files: [handle],
      });
      const path = pluginPath("kiosk", "files", file);
      const read = await ask(north, "GET", path);
      expect([read.status, read.text]).toEqual([200, "the north's plan"]);
      expect((await ask(south, "GET", path)).status).toBe(404);
    },
  );

  it(
    "asks a service outside with its own secret, and answers a webhook signed with it",
    SLOW,
    async () => {
      sent.length = 0;
      const [mine, theirs] = await Promise.all([dataOf(north, ["ask"]), dataOf(south, ["ask"])]);
      expect(mine).toEqual({ account: kiosks.accountOf(north) });
      expect(theirs).toEqual({ account: kiosks.accountOf(south) });
      expect(sent.map((request) => request.headers["x-token"]).sort()).toEqual(
        [north.secret, south.secret].sort(),
      );

      const body = JSON.stringify({ event: "opened" });
      const signature = createHmac("sha256", north.secret).update(body).digest("hex");
      const hook = (side: Kiosk) =>
        kiosks.serving.ask(side.row.host, pluginPath("kiosk", "x", "inbound"), {
          method: "POST",
          headers: { "content-type": "application/json", "x-signature": signature },
          body,
        });
      const accepted = await hook(north);
      expect([accepted.status, accepted.json()]).toEqual([202, { sign: north.sign }]);
      expect((await hook(south)).status).toBe(401);
    },
  );

  it(
    "frames its pages at each workspace's own address, for that workspace's own pages",
    SLOW,
    async () => {
      const path = `${pluginPath("kiosk", "frame")}?page=counter`;
      for (const [side, other] of [
        [north, south],
        [south, north],
      ] as const) {
        const own = `https://${side.row.host}`;
        const framed = await ask(side, "GET", path, undefined, { referer: `${own}/plugins/kiosk` });
        expect(framed.status, framed.text).toBe(200);
        expect(framed.text).toContain(`src="${own}${pluginPath("kiosk")}/web/`);
        expect(framed.headers["content-security-policy"]).toContain(`frame-ancestors ${own};`);
        expect(framed.text).not.toContain(other.row.host);
        const elsewhere = { referer: `https://${other.row.host}/plugins/kiosk` };
        expect((await ask(side, "GET", path, undefined, elsewhere)).status).toBe(404);
      }
    },
  );

  it(
    "has its hooks, its jobs and its notices in a workspace nobody uses, each for its own",
    SLOW,
    async () => {
      const project = await ask(north, "POST", REST_ROUTES.projects, { key: "ops", name: "Ops" });
      expect(project.status, project.text).toBe(201);
      // Told of nothing from before it was on: its place in the feed is where the first pass found it.
      for (const side of [north, south]) {
        await vi.waitFor(async () => {
          const rows = await at(side, "select 1 from plugin_cursors where plugin_key = 'kiosk'");
          expect(rows).toHaveLength(1);
          expect(
            await at(side, "select 1 from plugin_jobs where next_at is not null"),
          ).toHaveLength(1);
        }, WAIT);
      }
      const task = await ask(north, "POST", projectPath("ops", "tasks"), {
        title: "Open the door",
      });
      expect(task.status, task.text).toBe(201);
      await at(north, "update plugin_jobs set next_at = now() - interval '1 second'");
      await dataOf(north, ["open"]);
      const told = (side: Kiosk) =>
        at(side, "select 1 from plugin_notices where notice = 'opening' and told_at is not null");

      await vi.waitFor(async () => {
        expect(await notesOf(north)).toEqual(
          expect.arrayContaining(["heard: Open the door", `worked: ${north.sign}`]),
        );
      }, WAIT);
      // A process tells of notices from three minutes after its start, whoever it tells.
      expect(await told(north)).toHaveLength(0);
      ahead = NOTICES_AFTER_START_MS;
      await vi.waitFor(async () => expect(await told(north)).toHaveLength(1), WAIT);

      expect(await notesOf(south)).toEqual([`${south.sign}: from the south`]);
      expect(await told(south)).toHaveLength(0);
      const [job] = await at<{ outcome: string }>(
        north,
        "select last_outcome as outcome from plugin_jobs where name = 'count'",
      );
      expect(job?.outcome).toBe("ok");
    },
  );

  it(
    "costs another workspace nothing where it floods the console or ends its host",
    SLOW,
    async () => {
      const timed = async (side: Kiosk): Promise<number> => {
        const began = performance.now();
        expect((await run(side, ["notes"])).status).toBe(200);
        return performance.now() - began;
      };
      await timed(south);
      const alone = Math.max(await timed(south), await timed(south), await timed(south));
      // Four calls that each ask for its notes three hundred times, over the pool of one workspace.
      let flooding = true;
      const floods = Promise.all(
        Array.from({ length: 4 }, () => run(north, ["flood", "--times", "300"])),
      ).finally(() => {
        flooding = false;
      });
      const beside: number[] = [];
      let mostConnections = 0;
      while (flooding) {
        beside.push(await timed(south));
        const { rows } = await kiosks.deployment.admin.query<{ n: number }>(
          "select count(*)::int as n from pg_stat_activity where datname = $1 and application_name = 'console-api'",
          [north.row.databaseName],
        );
        mostConnections = Math.max(mostConnections, rows[0]?.n ?? 0);
      }
      for (const flooded of await floods) {
        // Answered, or ended with the time a call has, and the others in its thread with it.
        expect([200, 503, 504]).toContain(flooded.status);
      }
      // The flood stays in its own workspace's pool, and nobody else's call waits for it: a call
      // that did would take as long as the flood.
      expect(mostConnections).toBeLessThanOrEqual(kiosks.deployment.config.control.poolMax);
      expect(beside.length).toBeGreaterThan(0);
      expect(Math.min(...beside)).toBeLessThan(Math.max(1_000, alone * 5));

      // It ends its own host: its next calls are refused for a moment, the other's go on.
      await run(north, ["crash"]);
      await vi.waitFor(
        () =>
          expect(kiosks.serving.lines).toContainEqual(
            expect.objectContaining({
              msg: "the plugin's host ended; the plugin is unavailable until it is back",
              workspace: north.row.id,
            }),
          ),
        WAIT,
      );
      expect(await notesOf(south)).toEqual([`${south.sign}: from the south`]);
      await vi.waitFor(async () => expect((await run(north, ["notes"])).status).toBe(200), WAIT);
      const up = [...kiosks.hostsOf(north), ...kiosks.hostsOf(south)];
      expect(up.length).toBeGreaterThan(0);
      expect(up.length).toBeLessThanOrEqual(HOSTS_AT_MOST);
    },
  );

  it("is turned off in one and goes on in the other", SLOW, async () => {
    const off = await ask(north, "POST", pluginPath("kiosk", "disable"));
    expect(off.status, off.text).toBe(200);
    const refused = await run(north, ["notes"]);
    expect([refused.status, refused.json()]).toMatchObject([
      409,
      { error: { code: "plugin.disabled" } },
    ]);
    expect(await notesOf(south)).toEqual([`${south.sign}: from the south`]);
    expect(await dataOf(south, ["visit", "sara"])).toMatchObject({ visits: ["sami", "sara"] });
    const on = await ask(north, "POST", pluginPath("kiosk", "enable"), {
      consent: KIOSK_CONSENT,
      board: null,
      projects: "all",
    });
    expect(on.status, on.text).toBe(200);
    expect(await dataOf(north, ["visit", "nils"])).toMatchObject({ visits: ["nora", "nils"] });
  });
});
