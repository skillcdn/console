import { describe, expect, it } from "vitest";
import { ownRunnerModules } from "./modules.js";

// The modules the package ships, each list once: what each of them is, its own file holds.

describe("the package's modules of the runner", () => {
  const modules = ownRunnerModules({ user: "mira" });

  it("are the drivers of three products, the console's own source of wakes and two messengers', and the OS account as the boundary", () => {
    expect(modules.drivers.names()).toEqual([
      "acp",
      "claude",
      "claude-cloud",
      "codex",
      "codex-cloud",
    ]);
    expect(modules.wakeSources.names()).toEqual(["console", "discord", "slack"]);
    expect(modules.boundaries.names()).toEqual(["os-user"]);
    expect(modules.boundaries.get("os-user")?.user()).toBe("mira");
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
