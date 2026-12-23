import { describe, expect, it } from "vitest";
import { ApiError } from "./client.js";
import type { ProjectGlance } from "./components/home.js";
import { createKeeper, KEPT_AGAIN_MS, KEPT_PACE_MS, KEPT_SETTLE_MS } from "./kept.js";
import { neverClient, neverProject } from "./testing/fakes.js";
import { idOf } from "./testing/fixtures.js";
import { createStage, settled } from "./testing/stage.js";
import { keepGlances } from "./use-glances.js";

const WEB = { id: idOf(50), key: "web" };
const OPS = { id: idOf(51), key: "ops" };

/** The front page over a console of the test's own, in a window that hears the names. */
function front() {
  const { view, now, later, ...moves } = createStage();
  const keeper = createKeeper({ view, now, later });
  keeper.live(true);
  const asked: string[] = [];
  const shown: Record<string, unknown> = {};
  /** What the console refuses the next reads with. */
  const so = { refusal: undefined as ApiError | undefined };
  const glances = keepGlances(
    (options) => keeper.keep(options),
    neverClient({
      project: (key) =>
        neverProject({
          glance: async () => {
            asked.push(key);
            if (so.refusal !== undefined) {
              throw so.refusal;
            }
            return `${key} ${asked.length}` as unknown as ProjectGlance;
          },
        }),
    }),
    (id, glance) => {
      shown[id] = glance;
    },
  );
  return { ...moves, keeper, asked, shown, so, glances };
}

describe("the boards the front page shows at a glance", () => {
  it("are read once each, however often the page says that it shows them", async () => {
    const page = front();
    page.glances.want([WEB]);
    page.glances.want([WEB, OPS]);
    page.glances.want([WEB, OPS]);
    await settled();
    expect(page.asked).toEqual(["web", "ops"]);
    expect(page.shown).toEqual({ [WEB.id]: "web 1", [OPS.id]: "ops 2" });
  });

  it("are read no more often than every half a minute, however much happens, and each for its own project", async () => {
    const page = front();
    page.glances.want([WEB, OPS]);
    await settled();
    for (let told = 0; told < 9; told += 1) {
      page.keeper.told(["project:web"]);
      await page.pass(KEPT_PACE_MS);
    }
    expect(page.asked).toEqual(["web", "ops"]);
    await page.pass(KEPT_AGAIN_MS);
    expect(page.asked).toEqual(["web", "ops", "web"]);
  });

  it("are read at once after a write of the window to their project", async () => {
    const page = front();
    page.glances.want([WEB, OPS]);
    await settled();
    page.keeper.wrote({ path: "/api/v1/projects/ops/tasks/7" });
    await page.pass(KEPT_SETTLE_MS);
    expect(page.asked).toEqual(["web", "ops", "ops"]);
  });

  it("are let be once their tile is shown no more, and all with the page", async () => {
    const page = front();
    page.glances.want([WEB, OPS]);
    await settled();
    page.glances.want([OPS]);
    page.keeper.told(["project:web"]);
    await page.pass(KEPT_AGAIN_MS * 2);
    expect(page.asked).toEqual(["web", "ops"]);
    page.glances.stop();
    page.keeper.told(["project:ops"]);
    await page.pass(KEPT_AGAIN_MS * 2);
    expect(page.asked).toEqual(["web", "ops"]);
  });

  it.each([
    [403, undefined],
    [404, undefined],
    // The session ended, or the console restarts: the page stays as it was.
    [401, "web 1"],
    [503, "web 1"],
  ])("answered %d, leave the tile showing %j", async (status, left) => {
    const page = front();
    page.glances.want([WEB]);
    await settled();
    page.so.refusal = new ApiError(status, "refused", "Refused by the test.");
    page.keeper.wrote({ path: "/api/v1/projects/web/tasks/7" });
    await page.pass(KEPT_SETTLE_MS);
    expect(page.asked).toHaveLength(2);
    expect(page.shown[WEB.id]).toBe(left);
  });
});
