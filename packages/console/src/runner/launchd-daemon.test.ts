import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { launchdDaemon, launchdDaemonLabel } from "./launchd-daemon.js";
import { ownRunnerModules } from "./modules.js";
import type { ServiceInput } from "./types.js";

// The service for a Mac nobody is logged in at (ADR-0189): what it says to write, and the line
// it leaves to an administrator. Nothing is written and nothing is run here, and whether the
// system takes the unit is seen on a Mac.

const INPUT: ServiceInput = {
  desk: "/Users/mira/desk",
  home: "/Users/mira",
  uid: 502,
  user: "mira",
  program: [
    "/usr/local/bin/node",
    "/usr/local/lib/node_modules/@skillcdn/console/dist/cli/main.js",
    "runner",
    "--url",
    "https://console.acme.example",
    "--account",
    "mira@acme.example",
  ],
  path: "/usr/local/bin:/usr/bin:/bin",
};
const COPY = "/Users/mira/.config/skillcdn-console/ai.skillcdn.console.runner.mira.plist";
const UNIT = "/Library/LaunchDaemons/ai.skillcdn.console.runner.mira.plist";

/** What the line has a shell of root's run: the copy read once, checked, and only then installed. */
const SCRIPT =
  'f=$(mktemp /tmp/skillcdn-console.XXXXXXXX) && cat "$1" > "$f" && echo "$2  $f" | shasum -a 256 -c - >/dev/null && install -o root -g wheel -m 644 "$f" "$3"; s=$?; rm -f "$f"; [ "$s" = 0 ] || echo "Nothing was installed: run the setup again, and the line it says then." >&2; exit "$s"';
const sumOf = (unit: string | undefined) =>
  createHash("sha256")
    .update(unit ?? "", "utf8")
    .digest("hex");

const planOf = (input: ServiceInput) => {
  const plan = launchdDaemon.plan(input);
  if ("problem" in plan) {
    throw new Error(plan.problem);
  }
  return plan;
};

describe("the launchd-daemon service (ADR-0189)", () => {
  it("is a service for macOS that a setup writes only where it is named, beside the one of a login", () => {
    const modules = ownRunnerModules({ user: "mira" });
    const mac = modules.services
      .names()
      .map((name) => modules.services.get(name))
      .filter((one) => one?.platforms.includes("darwin") === true);
    expect(mac.map((one) => one?.name)).toEqual(["launchd", "launchd-daemon"]);
    // What a setup writes where none is named is the first that asks for no name.
    expect(mac.find((one) => one?.named !== true)?.name).toBe("launchd");
    expect(launchdDaemon.named).toBe(true);
    expect(launchdDaemon.withoutLogin).toBe(true);
    expect(launchdDaemon.platforms).toEqual(["darwin"]);
    // The machine keeps one list for every account: a daemon is called by whose it is.
    expect(launchdDaemonLabel("mira")).toBe("ai.skillcdn.console.runner.mira");
  });

  it("plans the unit as a file of the account's own, and runs nothing: what loads it is an administrator's", () => {
    const plan = planOf(INPUT);
    expect(plan.files.map((file) => [file.path, file.mode])).toEqual([[COPY, 0o644]]);
    // Never in the folder a login loads its units from: the runner would start twice.
    expect(COPY).not.toContain("LaunchAgents");
    expect(plan.commands).toEqual([]);
    expect(plan.reread).toBeUndefined();
    // The runner's lines are where they are under the launch agent.
    expect(plan.log).toBe("/Users/mira/Library/Logs/ai.skillcdn.console.runner.log");
    expect(plan.administrator?.unit).toBe(UNIT);
    // What the system is to read is what the account wrote, to the letter.
    expect(plan.administrator?.text).toBe(plan.files[0]?.text);
    expect(plan.reload).toContain("an administrator");
    expect(plan.failing).toContain("an administrator");
  });

  it("says the one line an administrator runs: the unit installed as the setup wrote it and no other, the launch agent out, and loaded", () => {
    const plan = planOf(INPUT);
    const line = plan.administrator?.line ?? "";
    expect(line).toBe(
      [
        `sudo sh -c '${SCRIPT}' sh ${COPY} ${sumOf(plan.files[0]?.text)} ${UNIT}`,
        [
          "{ sudo launchctl bootout gui/502/ai.skillcdn.console.runner 2>/dev/null",
          "sudo rm -f /Users/mira/Library/LaunchAgents/ai.skillcdn.console.runner.plist",
          "sudo launchctl bootout system/ai.skillcdn.console.runner.mira 2>/dev/null",
          `sudo launchctl bootstrap system ${UNIT}; }`,
        ].join("; "),
      ].join(" && "),
    );
    // The copy is the account's to write, and what runs as the account could write another
    // unit there before an administrator runs the line, one that names no account and runs as
    // root: nothing is installed from the copy as it stands. It is read into a file of root's
    // own, checked against the sum of the unit this setup wrote, and that file is installed.
    expect(line).not.toContain(`-m 644 ${COPY}`);
    expect(line).toContain('install -o root -g wheel -m 644 "$f" "$3"');
    // A copy that does not check ends the line before anything is taken out or loaded.
    expect(line.indexOf("shasum -a 256 -c")).toBeLessThan(line.indexOf("launchctl bootout"));
    expect(line).toContain(`${UNIT} && { sudo launchctl bootout`);
    // The sum is of this unit: another desk is another unit, and another sum.
    const other = planOf({ ...INPUT, desk: "/Users/mira/another" });
    expect(other.administrator?.line).toContain(` ${sumOf(other.files[0]?.text)} `);
    expect(sumOf(other.files[0]?.text)).not.toBe(sumOf(plan.files[0]?.text));
    // One line, whatever a home holds: a word a shell would read as more than one is quoted.
    const spaced = planOf({ ...INPUT, home: "/Volumes/Agents Disk/it's mira" });
    expect(spaced.administrator?.line).not.toContain("\n");
    expect(spaced.administrator?.line).toContain(
      "sudo rm -f '/Volumes/Agents Disk/it'\\''s mira/Library/LaunchAgents/ai.skillcdn.console.runner.plist'",
    );
    expect(spaced.administrator?.line).toContain(
      `sh '/Volumes/Agents Disk/it'\\''s mira/.config/skillcdn-console/ai.skillcdn.console.runner.mira.plist' ${sumOf(spaced.files[0]?.text)} ${UNIT} && {`,
    );
    const hostile = planOf({ ...INPUT, home: "/Users/mira; rm -rf / #$(id)`id`" }).administrator;
    // Everything of the home stands inside one pair of quotes, where a shell reads nothing.
    expect(hostile?.line).toContain(
      "sudo rm -f '/Users/mira; rm -rf / #$(id)`id`/Library/LaunchAgents/ai.skillcdn.console.runner.plist'; sudo launchctl bootout system/",
    );
    expect(hostile?.line).toContain(
      "sh '/Users/mira; rm -rf / #$(id)`id`/.config/skillcdn-console/ai.skillcdn.console.runner.mira.plist' ",
    );
  });

  it("writes the unit: the runner as the OS account, started with the machine and again when it ends", () => {
    const unit = planOf(INPUT).files[0]?.text ?? "";
    expect(unit.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist ')).toBe(true);
    expect(unit.endsWith("</dict>\n</plist>\n")).toBe(true);
    expect(unit).toContain(
      "  <key>Label</key>\n  <string>ai.skillcdn.console.runner.mira</string>",
    );
    // Run as the account, never as the administrator who installed it.
    expect(unit).toContain("  <key>UserName</key>\n  <string>mira</string>");
    expect(unit).not.toMatch(/<string>root<\/string>/);
    expect(unit).toContain(
      [
        "  <key>ProgramArguments</key>",
        "  <array>",
        "    <string>/usr/local/bin/node</string>",
        "    <string>/usr/local/lib/node_modules/@skillcdn/console/dist/cli/main.js</string>",
        "    <string>runner</string>",
        "    <string>--url</string>",
        "    <string>https://console.acme.example</string>",
        "    <string>--account</string>",
        "    <string>mira@acme.example</string>",
        "  </array>",
      ].join("\n"),
    );
    expect(unit).toContain("  <key>WorkingDirectory</key>\n  <string>/Users/mira/desk</string>");
    // What a login says to what it starts, and nothing says to a daemon: where the account's
    // home is and what it is called, beside where programs are.
    expect(unit).toContain(
      [
        "  <key>EnvironmentVariables</key>",
        "  <dict>",
        "    <key>PATH</key>",
        "    <string>/usr/local/bin:/usr/bin:/bin</string>",
        "    <key>HOME</key>",
        "    <string>/Users/mira</string>",
        "    <key>USER</key>",
        "    <string>mira</string>",
        "    <key>LOGNAME</key>",
        "    <string>mira</string>",
        "  </dict>",
      ].join("\n"),
    );
    expect(planOf({ ...INPUT, path: undefined }).files[0]?.text).toContain(
      "  <dict>\n    <key>HOME</key>\n    <string>/Users/mira</string>",
    );
    expect(unit).toContain("  <key>RunAtLoad</key>\n  <true/>");
    expect(unit).toContain("  <key>KeepAlive</key>\n  <true/>");
    expect(unit).toContain(
      "  <key>StandardOutPath</key>\n  <string>/Users/mira/Library/Logs/ai.skillcdn.console.runner.log</string>",
    );
    // No secret and no token is in it: the runner signs in with what the command keeps, and
    // the product with what the runner hands it from the account's store.
    expect(unit).not.toMatch(/token|secret|password/i);
    // What a path or a login holds is text of the unit, never markup.
    const odd = planOf({
      ...INPUT,
      desk: "/Users/mira/R&D <desk>",
      program: ["/bin/node", "main.js", "runner", "--account", "a&b</string><key>Evil</key>"],
    }).files[0]?.text;
    expect(odd).toContain("<string>/Users/mira/R&amp;D &lt;desk&gt;</string>");
    expect(odd).not.toContain("<key>Evil</key>");
  });

  it("says why it cannot, and plans nothing for a name or a home that a label or a line does not carry", () => {
    expect(launchdDaemon.plan({ ...INPUT, uid: undefined })).toEqual({
      problem: "the system does not say the number of this OS account",
    });
    expect(launchdDaemon.plan({ ...INPUT, program: [] })).toEqual({
      problem: "nothing says how the runner is started",
    });
    const line = String.fromCodePoint(10);
    for (const user of [
      undefined,
      "",
      "mira smith",
      "mira/../root",
      "-mira",
      ".mira",
      "mira;id",
      "mira$(id)",
      `mira${line}root`,
      "m".repeat(65),
    ]) {
      const refused = launchdDaemon.plan({ ...INPUT, user });
      expect("problem" in refused && refused.problem, String(user).slice(0, 20)).toContain(
        "a daemon is called by its OS account",
      );
    }
    for (const user of ["mira", "mira.smith", "_mira", "mira-2", "M1ra_x"]) {
      expect("problem" in launchdDaemon.plan({ ...INPUT, user }), user).toBe(false);
    }
    for (const home of [
      `/Users/mira${line}sudo rm -rf /`,
      `/Users/${String.fromCodePoint(27)}[2J`,
    ]) {
      expect(launchdDaemon.plan({ ...INPUT, home })).toEqual({
        problem: "the home of this OS account is no path a line for a shell carries",
      });
    }
  });
});
