import process from "node:process";
import { pluginPath, REST_ROUTES } from "@skillcdn/console/api";
import { pino } from "pino";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { setWorkspaceState } from "../db/control/workspaces.js";
import {
  ALWAYS_QUIET,
  KIOSK_CONSENT,
  type Kiosk,
  kiosksOf,
  SLOW,
  WAIT,
} from "../testing/kiosks.js";
import { removeWorkspace } from "./removal.js";

// What becomes of a workspace's plugins as it is suspended, served again or taken away
// (ADR-0372): their hosts end and none is started, and every other workspace's go on. Each has
// workspaces of its own. Needs PostgreSQL and the compiled host.

describe("a workspace that is deleted", () => {
  const kiosks = kiosksOf(process.env, ["north", "south"]);
  const { run, dataOf, notesOf } = kiosks;
  let north: Kiosk;
  let south: Kiosk;
  beforeAll(() => {
    north = kiosks.of("north");
    south = kiosks.of("south");
  });

  /** The sessions of the server that hold a workspace's plugin's role. */
  const pluginSessions = async (kiosk: Kiosk): Promise<number> => {
    const { rows } = await kiosks.deployment.admin.query<{ n: number }>(
      "select count(*)::int as n from pg_stat_activity where usename like $1",
      [`${kiosk.row.databaseName}\\_p\\_%`],
    );
    return rows[0]?.n ?? -1;
  };
  /** The roles the server has of a workspace, its own and its plugins'. */
  const rolesOf = async (kiosk: Kiosk): Promise<readonly string[]> => {
    const { rows } = await kiosks.deployment.admin.query<{ name: string }>(
      "select rolname::text as name from pg_roles where starts_with(rolname, $1) order by 1",
      [kiosk.row.databaseName],
    );
    return rows.map((row) => row.name);
  };

  it(
    "leaves no process, no role and no schema of a workspace that is deleted, and the other's as they were",
    SLOW,
    async () => {
      await dataOf(south, ["keep", "from the south"]);
      expect(await dataOf(south, ["visit", "stan"])).toMatchObject({ role: expect.any(String) });
      // What it was asked in is given back two seconds later: counted as soon as it answered.
      await vi.waitFor(async () => {
        expect(await dataOf(north, ["visit", "nell"])).toMatchObject({ role: expect.any(String) });
        expect(await pluginSessions(north)).toBeGreaterThan(0);
      }, WAIT);
      expect(kiosks.hostsOf(north).length).toBeGreaterThan(0);
      expect(await rolesOf(north)).toEqual([
        north.row.databaseName,
        `${north.row.databaseName}_p_kiosk`,
      ]);
      await setWorkspaceState(kiosks.deployment.control, north.row.id, "closed");
      const removed = await removeWorkspace(
        {
          config: kiosks.deployment.config,
          control: kiosks.deployment.control,
          logger: pino({ level: "silent" }),
          now: new Date(),
          settle: async () => {},
          atOnce: true,
        },
        north.row.slug,
      );
      expect(removed.refused, removed.said).toBe(false);
      await vi.waitFor(async () => {
        expect((await run(north, ["notes"])).status).toBe(404);
        expect(kiosks.hostsOf(north)).toEqual([]);
      }, WAIT);
      expect(await pluginSessions(north)).toBe(0);
      expect(await rolesOf(north)).toEqual([]);
      const { rows } = await kiosks.deployment.admin.query(
        "select 1 from pg_database where datname = $1",
        [north.row.databaseName],
      );
      expect(rows).toHaveLength(0);
      expect(await rolesOf(south)).toHaveLength(2);
      expect(await notesOf(south)).toEqual([`${south.sign}: from the south`]);
    },
  );
});

describe.each([
  ["is in use", {}],
  ["nobody uses", { worker: ALWAYS_QUIET }],
] as const)("a workspace that %s and is suspended", (_called, options) => {
  const kiosks = kiosksOf(process.env, ["closed", "open"], options);
  const { ask, run, dataOf, at } = kiosks;
  let closed: Kiosk;
  let open: Kiosk;
  beforeAll(() => {
    closed = kiosks.of("closed");
    open = kiosks.of("open");
  });

  /** How often the plugin's job ran, by the notes it left. */
  const worked = async (kiosk: Kiosk): Promise<number> =>
    (await at(kiosk, "select 1 from plugin_records where data->>'how' = 'worked'")).length;
  const due = (kiosk: Kiosk) =>
    at(kiosk, "update plugin_jobs set next_at = now() - interval '1 second'");
  /** The sessions the server has at a workspace's database, whoever's they are. */
  const sessionsAt = async (kiosk: Kiosk): Promise<number> => {
    const { rows } = await kiosks.deployment.admin.query<{ n: number }>(
      "select count(*)::int as n from pg_stat_activity where datname = $1",
      [kiosk.row.databaseName],
    );
    return rows[0]?.n ?? -1;
  };

  it(
    "runs none of its plugin until it is served again, and writes nothing of it",
    SLOW,
    async () => {
      const states = async () =>
        (await at<{ state: string }>(closed, "select state from plugin_installs")).map(
          ({ state }) => state,
        );
      const consentTo = (consent: readonly string[]) =>
        at(closed, "update plugin_installs set consent = $1::jsonb", [JSON.stringify(consent)]);
      const asked = async (): Promise<readonly unknown[]> => {
        const answer = await ask(closed, "GET", pluginPath("kiosk", "queries", "kept"));
        return [answer.status, answer.json()];
      };

      // At work in both: its job ran, and somebody asked something of it a moment ago.
      await Promise.all(
        [open, closed].map(async (kiosk) => {
          await vi.waitFor(async () => {
            const planned = await at(kiosk, "select 1 from plugin_jobs where next_at is not null");
            expect(planned).toHaveLength(1);
          }, WAIT);
          await due(kiosk);
          await vi.waitFor(async () => expect(await worked(kiosk)).toBe(1), WAIT);
        }),
      );
      await dataOf(closed, ["keep", "before it closes"]);
      expect((await asked())[0]).toBe(200);
      expect(kiosks.hostsOf(closed).length).toBeGreaterThan(0);

      // Nothing that served it is left, a pass that had begun among it, whose sessions are its own
      // until it is over, and nobody asks anything of it yet: no unit of it is built until then.
      await setWorkspaceState(kiosks.deployment.control, closed.row.id, "suspended");
      await vi.waitFor(async () => {
        expect(kiosks.hostsOf(closed)).toEqual([]);
        expect(await sessionsAt(closed)).toBe(0);
      }, WAIT);
      // As a new version of the plugin that asks more would find its consent. Whoever takes stock
      // of the plugins of one that is served writes that it waits, rightly: hence not before.
      await consentTo(KIOSK_CONSENT.filter((one) => one !== "jobs"));
      expect((await run(closed, ["notes"])).status).toBe(403);
      // Read as it stands by the unit built of it now, and nothing written of that.
      expect(await asked()).toMatchObject([409, { error: { code: "plugin.needs_consent" } }]);
      expect(await states()).toEqual(["enabled"]);

      await consentTo(KIOSK_CONSENT);
      expect(await asked()).toMatchObject([403, { error: { code: "workspace.suspended" } }]);
      const listed = await ask(closed, "GET", REST_ROUTES.plugins);
      expect(listed.json()).toMatchObject({ items: [{ key: "kiosk", state: "enabled" }] });
      await vi.waitFor(() => expect(kiosks.hostsOf(closed)).toEqual([]), WAIT);

      // Its job is due before the other's, and what runs the other's passes it over.
      const started = kiosks.hostsStarted(closed);
      await due(closed);
      await due(open);
      await vi.waitFor(async () => expect(await worked(open)).toBe(2), WAIT);
      expect(await worked(closed)).toBe(1);
      expect(kiosks.hostsStarted(closed)).toEqual(started);

      await setWorkspaceState(kiosks.deployment.control, closed.row.id, "active");
      await vi.waitFor(async () => {
        expect(await asked()).toEqual([
          200,
          expect.arrayContaining([`${closed.sign}: before it closes`]),
        ]);
        expect(await worked(closed)).toBe(2);
      }, WAIT);
      expect((await run(closed, ["notes"])).status).toBe(200);
    },
  );
});
