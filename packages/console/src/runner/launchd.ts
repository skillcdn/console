import type { KeeperLook, Service, ServiceInput } from "./types.js";

// The service that keeps a runner running on macOS (ADR-0085): a launch agent of the agent's
// own OS account, loaded into that account's own domain. It needs no administrator's rights,
// and so it runs while the account is logged in at the machine: that the account is logged in
// when the machine starts is for whoever prepares the machine. Written from the system's own
// documentation, launchd.plist(5) and launchctl(1); the module says what to write and what to
// run, and whoever sets the machine up does it.

/** What the unit is called: one runner for an OS account, which is one agent's. */
export const LAUNCHD_LABEL = "ai.skillcdn.console.runner";

/**
 * How long the system waits for a runner it asked to end before it kills it, in seconds. It is
 * five where a unit says nothing, and a runner whose agent is at work needs more: its product is
 * given five to end by itself and two after it was asked to, and the session is closed at the
 * console after that. Killed before, it left its session open for the next runner to find.
 */
export const EXIT_SECONDS = 20;

/** A text inside the unit's XML. */
const escaped = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const unescaped = (text: string): string =>
  text.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");
const string = (text: string, indent: string): string =>
  `${indent}<string>${escaped(text)}</string>`;

/**
 * The unit: the runner started in the desk when the account logs in, and again whenever it
 * ends. With `daemon`, the same as a unit of the machine's own (ADR-0189), under the label
 * given: started with the machine and run as the OS account named, and told that account's
 * home and name, which a login says to what it starts and nothing says to a daemon.
 */
export function launchdUnit(
  input: ServiceInput,
  log: string,
  daemon?: { readonly label: string; readonly user: string } | undefined,
): string {
  // A unit starts with the system's few folders to look in: the product, and what the agent
  // runs, are found where they were when the machine was set up.
  const environment: (readonly [string, string])[] = [];
  if (input.path !== undefined) {
    environment.push(["PATH", input.path]);
  }
  if (daemon !== undefined) {
    environment.push(["HOME", input.home], ["USER", daemon.user], ["LOGNAME", daemon.user]);
  }
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    "<dict>",
    "  <key>Label</key>",
    string(daemon?.label ?? LAUNCHD_LABEL, "  "),
    // Never the administrator who installed it: the account the runner is.
    ...(daemon === undefined ? [] : ["  <key>UserName</key>", string(daemon.user, "  ")]),
    "  <key>ProgramArguments</key>",
    "  <array>",
    ...input.program.map((word) => string(word, "    ")),
    "  </array>",
    "  <key>WorkingDirectory</key>",
    string(input.desk, "  "),
    ...(environment.length === 0
      ? []
      : [
          "  <key>EnvironmentVariables</key>",
          "  <dict>",
          ...environment.flatMap(([name, value]) => [
            `    <key>${name}</key>`,
            string(value, "    "),
          ]),
          "  </dict>",
        ]),
    "  <key>RunAtLoad</key>",
    "  <true/>",
    "  <key>KeepAlive</key>",
    "  <true/>",
    "  <key>ExitTimeOut</key>",
    `  <integer>${EXIT_SECONDS}</integer>`,
    "  <key>StandardOutPath</key>",
    string(log, "  "),
    "  <key>StandardErrorPath</key>",
    string(log, "  "),
    "</dict>",
    "</plist>",
    "",
  ].join("\n");
}

/** The `PATH` in a unit, as `launchdUnit` writes one; `null` for one that is written otherwise. */
export function pathInLaunchdUnit(text: string): string | null | undefined {
  const said = /<key>PATH<\/key>\s*<string>([^<]*)<\/string>/.exec(text)?.[1];
  return said !== undefined ? unescaped(said) : text.includes("<key>PATH</key>") ? null : undefined;
}

/**
 * Whether the system's launcher keeps the process that asks under `label` (ADR-0292): one that
 * is the launcher's own child, by the name the launcher hands what it starts, and where it hands
 * none, by the unit being where the launcher reads it. A shell of the agent's is handed its
 * runner's name on, and is no child of the launcher.
 */
export async function underLaunchd(
  seen: KeeperLook,
  label: string,
  unit: string,
): Promise<boolean> {
  if (seen.parent !== 1) {
    return false;
  }
  const named = seen.env.XPC_SERVICE_NAME;
  // What a shell starts is handed a nought, or the name of the program the shell is in.
  if (named !== undefined && named.length > 0) {
    return named === label;
  }
  return await seen.exists(unit);
}

export const launchd: Service = {
  name: "launchd",
  platforms: ["darwin"],
  plan(input) {
    if (input.uid === undefined) {
      return { problem: "the system does not say the number of this OS account" };
    }
    if (input.program.length === 0) {
      return { problem: "nothing says how the runner is started" };
    }
    const unit = `${input.home}/Library/LaunchAgents/${LAUNCHD_LABEL}.plist`;
    const log = `${input.home}/Library/Logs/${LAUNCHD_LABEL}.log`;
    const domain = `gui/${input.uid}`;
    return {
      files: [{ path: unit, text: launchdUnit(input, log), mode: 0o644 }],
      commands: [
        // A unit is read when it is loaded and never again: the one loaded before is taken out
        // first, which fails where none was.
        { command: "launchctl", args: ["bootout", `${domain}/${LAUNCHD_LABEL}`], mayFail: true },
        { command: "launchctl", args: ["bootstrap", domain, unit] },
      ],
      log,
      failing:
        "A launch agent is loaded into the login session of its OS account: log in at the machine as that account, and have the machine log it in when it starts.",
      reload: "when the OS account next logs in, or the machine starts again.",
    };
  },
  pathIn: pathInLaunchdUnit,
  // A launch agent lives in the login session it was loaded into: the session's end is its own,
  // whether the account logged out or what draws the screen ended under it.
  async keeping(seen) {
    const unit = `${seen.home}/Library/LaunchAgents/${LAUNCHD_LABEL}.plist`;
    return (await underLaunchd(seen, LAUNCHD_LABEL, unit)) ? { login: true } : undefined;
  },
};
