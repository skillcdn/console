import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";
import { projectPath, REST_ROUTES, restPluginsSchema } from "@skillcdn/console/api";
import { describe, expect, it, vi } from "vitest";
import { type Kiosk, kiosksOf, SLOW, WAIT } from "../testing/kiosks.js";

// A plugin whose module did not load as a workspace was opened (ADR-0372): a host that was late
// on a machine with much to do is enough for it. The workspace stays open the whole time, as one
// that is in use does, and has the plugin once the module loads.

/** How long a module that did not load is not asked for again here. */
const FAILED_FOR_MS = 4_000;

describe("a plugin whose module did not load as its workspace was opened", () => {
  const kiosks = kiosksOf(process.env, ["north"], {}, { failedForMs: FAILED_FOR_MS });
  const { ask, run, at, notesOf } = kiosks;
  const kinds = async (side: Kiosk): Promise<string[]> =>
    (
      await at<{ kind: string }>(
        side,
        "select kind from events where kind in ('plugin.failed', 'plugin.recovered') order by id",
      )
    ).map(({ kind }) => kind);
  const said = (msg: string) => kiosks.serving.lines.filter((line) => line.msg === msg);

  it(
    "is asked for again by the next call and by the look for hooks, and has missed nothing",
    SLOW,
    async () => {
      const north = kiosks.of("north");
      const project = await ask(north, "POST", REST_ROUTES.projects, { key: "ops", name: "Ops" });
      expect(project.status, project.text).toBe(201);
      // Its place in the feed is kept from before.
      await vi.waitFor(async () => {
        expect(
          await at(north, "select 1 from plugin_cursors where plugin_key = 'kiosk'"),
        ).toHaveLength(1);
      }, WAIT);
      await kiosks.serving.stop();

      const module = join(
        kiosks.environment().PLUGINS_DIR ?? "",
        "node_modules",
        "console-plugin-kiosk",
        "server",
        "index.js",
      );
      const whole = await readFile(module, "utf8");
      await writeFile(module, 'throw new Error("not yet");\n');
      await kiosks.serve();

      const refused = await run(north, ["notes"]);
      expect([refused.status, refused.json()]).toMatchObject([
        503,
        { error: { code: "plugin.unavailable" } },
      ]);
      await vi.waitFor(async () => expect(await kinds(north)).toContain("plugin.failed"), WAIT);
      // Asked again while it is down, for its hooks and by whoever calls: told once, and never by
      // a process a call.
      const task = await ask(north, "POST", projectPath("ops", "tasks"), {
        title: "Mend the door",
      });
      expect(task.status, task.text).toBe(201);
      await vi.waitFor(
        () => expect(said("a plugin failed to load").length).toBeGreaterThanOrEqual(2),
        WAIT,
      );
      const failed = (await kinds(north)).length;
      expect((await run(north, ["notes"])).status).toBe(503);
      expect(
        said("the hooks and jobs of a plugin wait until its module loads").length,
      ).toBeGreaterThan(0);
      expect(
        said("the hooks and jobs of a plugin wait until its module loads").length,
      ).toBeLessThanOrEqual(2);

      await writeFile(module, whole);
      const since = performance.now();
      await vi.waitFor(async () => expect((await run(north, ["notes"])).status).toBe(200), WAIT);
      // The unit that stands has it: no other was opened for it, and no call was asked for longer
      // than a module that failed is let be and one is read.
      expect(performance.now() - since).toBeLessThan(FAILED_FOR_MS + 60_000);
      const listed = restPluginsSchema.parse((await ask(north, "GET", REST_ROUTES.plugins)).json());
      expect(listed.items.find(({ key }) => key === "kiosk")).toMatchObject({
        state: "enabled",
        problems: [],
      });
      // What happened while it was down is told to its hook, and its board says that it works again.
      await vi.waitFor(async () => {
        expect(await notesOf(north)).toEqual(expect.arrayContaining(["heard: Mend the door"]));
      }, WAIT);
      const told = await kinds(north);
      expect(told.filter((kind) => kind === "plugin.failed").length).toBe(failed);
      expect(told.at(-1)).toBe("plugin.recovered");
      expect(told.filter((kind) => kind === "plugin.recovered").length).toBeLessThanOrEqual(failed);
    },
  );
});
