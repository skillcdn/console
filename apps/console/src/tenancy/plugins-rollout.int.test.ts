import process from "node:process";
import { projectPath, REST_ROUTES } from "@skillcdn/console/api";
import { pino } from "pino";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { CONNECT_MS } from "../db/client.js";
import { connections } from "../testing/connections.js";
import { HOST_START_MS, type Kiosk, kiosksOf, SLOW, WAIT } from "../testing/kiosks.js";
import { HOST_ENTRY, hostsUp } from "../testing/plugins.js";
import { answered } from "../testing/workspaces.js";
import { rollOutWorkspaces } from "./rollout.js";

// A rollout over workspaces that each have the next version's plugin on (ADR-0372): `migrate`
// brings each one's records along after its schema, and one that cannot be brought along is that
// workspace's alone. Needs PostgreSQL and the compiled host.

describe("one plugin on in two workspaces", () => {
  const kiosks = kiosksOf(process.env, ["north", "south"]);
  const { ask, run, dataOf, notesOf, at } = kiosks;
  let north: Kiosk;
  let south: Kiosk;
  beforeAll(() => {
    north = kiosks.of("north");
    south = kiosks.of("south");
  });

  it("has its records upgraded by a rollout, a workspace's failure its own", SLOW, async () => {
    for (const words of ["one", "two"]) {
      await dataOf(north, ["keep", words]);
    }
    await dataOf(south, ["keep", "three"]);
    await kiosks.serving.stop();
    expect(await hostsUp()).toBe(0);
    // Both as an image with the plugin's first version left them, one with a note no upgrade reads.
    const words = [
      [north, "refuse the upgrade"],
      [south, "from the south"],
    ] as const;
    const lines: Record<string, unknown>[] = [];
    const logger = pino(
      { level: "info" },
      { write: (line: string) => void lines.push(JSON.parse(line) as Record<string, unknown>) },
    );
    // From the same start again where the server was late to a workspace, and for nothing else.
    const opened: ReturnType<typeof connections>[number][] = [];
    const outcome = await answered(async () => {
      for (const [side, said] of words) {
        await at(side, "update plugin_installs set version = '0.0.0', data_version = 1");
        await at(side, "delete from plugin_records where data->>'how' in ('heard', 'worked')");
        await at(
          side,
          `update plugin_records set data = jsonb_set(data, '{words}', '${JSON.stringify(said)}')`,
        );
      }
      lines.length = 0;
      const asked = connections();
      const rolled = await rollOutWorkspaces(
        kiosks.deployment.configWith(kiosks.environment()),
        logger,
        {
          plugins: { hostEntry: HOST_ENTRY, startMs: HOST_START_MS },
        },
      ).finally(() => vi.restoreAllMocks());
      opened.push(...asked);
      const behind = lines.find((line) => line.msg === "workspace left behind");
      if (behind !== undefined) {
        throw new Error(String(behind.why));
      }
      return rolled;
    });
    expect(outcome).toEqual({ left: 0 });
    // A plugin's role waits as long to be let in as whoever runs the word does (words-wait.int.test.ts).
    expect(opened).toContainEqual({ as: "console-plugin_kiosk", waits: CONNECT_MS });
    expect(opened.filter(({ waits }) => waits < CONNECT_MS)).toEqual([]);
    const upgrades = lines.filter((line) => line.msg === "plugin upgrades applied");
    expect(upgrades).toHaveLength(2);
    expect(upgrades).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ slug: "north", level: 50, steps: 0, behind: ["kiosk"] }),
        expect.objectContaining({ slug: "south", level: 30, steps: 1, failed: 0 }),
      ]),
    );
    expect(lines.at(-1)).toMatchObject({
      msg: "workspaces migrated",
      behind: [],
      pluginUpgrades: { steps: 1, behind: { north: ["kiosk"] } },
    });
    expect(await hostsUp()).toBe(0);

    // An image that carries no plugins at all says of each workspace which of its will not run.
    const named = await answered(async () => {
      lines.length = 0;
      await rollOutWorkspaces(kiosks.deployment.configWith({}), logger);
      const behind = lines.find((line) => line.msg === "workspace left behind");
      if (behind !== undefined) {
        throw new Error(String(behind.why));
      }
      return lines.filter((line) => line.msg === "an enabled plugin will not run after this");
    });
    expect(named).toHaveLength(2);
    expect(named).toEqual(
      expect.arrayContaining(
        ["north", "south"].map((slug) =>
          expect.objectContaining({ level: 40, slug, plugin: "kiosk" }),
        ),
      ),
    );

    // Served again, by a process whose jobs keep running for a workspace in use.
    await kiosks.serve();
    await vi.waitFor(async () => {
      expect((await run(south, ["notes"])).status).toBe(200);
      expect((await run(north, ["notes"])).status).toBe(200);
    }, WAIT);
    // Late to answer the server may be; nothing else keeps either from being served.
    const unserved = kiosks.serving.lines.filter(({ msg }) =>
      String(msg).startsWith("a workspace is not served"),
    );
    expect(unserved.filter(({ msg }) => !String(msg).endsWith("did not answer"))).toEqual([]);
    expect(await notesOf(south)).toEqual([`${south.sign}: from the south, upgraded`]);
    // The two it had kept, as the upgrade that was refused found them.
    const untouched = Array.from({ length: 2 }, () => `${north.sign}: refuse the upgrade`);
    expect(await notesOf(north)).toEqual(untouched);
    const project = await ask(south, "POST", REST_ROUTES.projects, { key: "ops", name: "Ops" });
    expect(project.status, project.text).toBe(201);
    await vi.waitFor(
      () =>
        expect(kiosks.serving.lines).toContainEqual(
          expect.objectContaining({ msg: "workspace awake: its jobs run", slug: "south" }),
        ),
      WAIT,
    );
    const task = await ask(south, "POST", projectPath("ops", "tasks"), { title: "Sweep the shop" });
    expect(task.status, task.text).toBe(201);
    await vi.waitFor(
      async () => expect(await notesOf(south)).toContain("heard: Sweep the shop"),
      WAIT,
    );
    expect(await notesOf(north)).toEqual(untouched);
  });
});
