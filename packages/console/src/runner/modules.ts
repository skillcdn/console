import { createAcpDriver } from "./acp.js";
import { createClaudeDriver } from "./claude.js";
import { createClaudeCloudDriver } from "./claude-cloud.js";
import { createCodexDriver } from "./codex.js";
import { createCodexCloudDriver } from "./codex-cloud.js";
import { CONSOLES, consoles } from "./consoles.js";
import { discord } from "./discord.js";
import { launchd } from "./launchd.js";
import { launchdDaemon } from "./launchd-daemon.js";
import { createRunnerModules, type RunnerModules } from "./registry.js";
import { slack } from "./slack.js";
import { systemdUser } from "./systemd-user.js";
import { taskScheduler } from "./task-scheduler.js";

/**
 * The modules the package ships (ADR-0085): the drivers `claude` and `codex`, `acp` for
 * whichever product speaks the Agent Client Protocol, and `codex-cloud` and `claude-cloud` for
 * Codex and Claude Code at work on their providers' machines (ADR-0382, ADR-0383); `console`,
 * the console's own
 * stream of signals, which every runner listens to, `consoles`, what the account's other
 * consoles have for it (ADR-0394), which a runner asks where there are any, and `slack` and `discord`, each of which
 * raises a wake for what is said to the agent at that messenger; `launchd`, `systemd-user` and `task-scheduler`, the
 * services that keep a runner running on macOS, on Linux and on Windows, and `launchd-daemon`,
 * the one a setup writes for a Mac nobody is logged in at where it is named (ADR-0189); and
 * `os-user`, the boundary that keeps one agent apart from another by the OS account each runs
 * in.
 */
export function ownRunnerModules(machine: { readonly user: string }): RunnerModules {
  const modules = createRunnerModules();
  modules.drivers.register("acp", createAcpDriver);
  modules.drivers.register("claude", createClaudeDriver);
  modules.drivers.register("claude-cloud", createClaudeCloudDriver);
  modules.drivers.register("codex", createCodexDriver);
  modules.drivers.register("codex-cloud", createCodexCloudDriver);
  modules.wakeSources.register("console", { name: "console" });
  modules.wakeSources.register(CONSOLES, consoles);
  modules.wakeSources.register("slack", slack);
  modules.wakeSources.register("discord", discord);
  modules.services.register("launchd", launchd);
  modules.services.register("launchd-daemon", launchdDaemon);
  modules.services.register("systemd-user", systemdUser);
  modules.services.register("task-scheduler", taskScheduler);
  modules.boundaries.register("os-user", { name: "os-user", user: () => machine.user });
  return modules;
}
