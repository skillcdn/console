import { describe, expect, it } from "vitest";
import { GATHERED_UNLESS_SAID, SHIPPED_DRIVERS, SHIPPED_WAKE_SOURCES } from "../agent-settings.js";
import { DEFAULT_RUNNER_CONFIG } from "./config.js";
import { CONSOLES } from "./consoles.js";
import { OUTSIDERS_A_DAY, OUTSIDERS_AN_HOUR, OUTSIDERS_EVERY_MS } from "./messenger-outsiders.js";
import { GATHER_EVERY_MS } from "./messenger-queue.js";
import { ownRunnerModules } from "./modules.js";

// The modules the package ships, each list once: what each of them is, its own file holds.

describe("the package's modules of the runner", () => {
  const modules = ownRunnerModules({ user: "mira" });

  it("are the drivers of three products, the console's own source of wakes, the other consoles' and two messengers', and the OS account as the boundary", () => {
    expect(modules.drivers.names()).toEqual([
      "acp",
      "claude",
      "claude-cloud",
      "codex",
      "codex-cloud",
    ]);
    expect(modules.wakeSources.names()).toEqual(["console", "consoles", "discord", "slack"]);
    expect(modules.boundaries.names()).toEqual(["os-user"]);
    expect(modules.boundaries.get("os-user")?.user()).toBe("mira");
  });

  it("are what a page offers of them, with what a source goes by where the settings say nothing (ADR-0385)", () => {
    expect([...SHIPPED_DRIVERS].sort()).toEqual([...modules.drivers.names()].sort());
    expect(SHIPPED_DRIVERS[0]).toBe(DEFAULT_RUNNER_CONFIG.driver);
    // Two are nobody's to name: the console's own stream, and the other consoles (ADR-0394).
    expect(["console", CONSOLES, ...SHIPPED_WAKE_SOURCES].sort()).toEqual(
      [...modules.wakeSources.names()].sort(),
    );
    const minutes = (ms: number) => ms / 60_000;
    expect(GATHERED_UNLESS_SAID).toEqual({
      every: minutes(GATHER_EVERY_MS),
      outsiders: {
        every: minutes(OUTSIDERS_EVERY_MS),
        hour: OUTSIDERS_AN_HOUR,
        day: OUTSIDERS_A_DAY,
      },
    });
  });

  it("are a service for each system, and a second for a Mac nobody is logged in at, which a setup writes only where it is named", () => {
    expect(
      modules.services.names().map((name) => {
        const service = modules.services.get(name);
        return [name, service?.name, service?.platforms, service?.named === true];
      }),
    ).toEqual([
      ["launchd", "launchd", ["darwin"], false],
      ["launchd-daemon", "launchd-daemon", ["darwin"], true],
      ["systemd-user", "systemd-user", ["linux"], false],
      ["task-scheduler", "task-scheduler", ["win32"], false],
    ]);
  });
});
