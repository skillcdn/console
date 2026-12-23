import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { launchdDaemon, launchdDaemonLabel } from "./launchd-daemon.js";
import { programs } from "./testing/programs.js";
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

/** The file of root's own that the copy is read into, checked in, and given the unit's name from. */
const STAGED = "/var/root/ai.skillcdn.console.runner.mira.plist.new";
const LOAD = `sudo launchctl bootstrap system ${UNIT}`;
const PRINTED = "sudo launchctl print system/ai.skillcdn.console.runner.mira";
const RUNS = "The unit is installed and loaded, and the runner runs, as mira.";
const notRunning = (log = "/Users/mira/Library/Logs/ai.skillcdn.console.runner.log") =>
  `The unit is installed and loaded, and the runner of mira does not run. Its log says why (sudo tail -n 20 ${log}), or, where that says nothing of now, what the system has of it (${PRINTED}). Run this line again once the reason is gone: before that it ends the same. Where the unit names a program or a folder that is gone, run the setup again, and the line it says then.`;
const NOT_LOADED =
  "The unit is installed and not loaded: the runner of mira is down. Run this line again in a minute. Where it ends so again, this says what the system has of it: sudo launchctl print system/ai.skillcdn.console.runner.mira";
const NOT_INSTALLED = "Nothing was installed: run the setup again, and the line it says then.";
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

  it("says the one line an administrator runs: the unit installed as the setup wrote it and no other, the launch agent out, loaded, and whether it runs", () => {
    const plan = planOf(INPUT);
    const line = plan.administrator?.line ?? "";
    expect(line).toBe(
      [
        `{ ${[
          `sudo install -o root -g wheel -m 600 ${COPY} ${STAGED}`,
          `echo "${sumOf(plan.files[0]?.text)}  ${STAGED}" | sudo shasum -a 256 -c - >/dev/null`,
          `sudo chmod 644 ${STAGED}`,
          `sudo mv -f ${STAGED} ${UNIT}`,
        ].join(" && ")} || { echo '${NOT_INSTALLED}' >&2; false; }; }`,
        `{ ${[
          "sudo launchctl bootout gui/502/ai.skillcdn.console.runner 2>/dev/null",
          "sudo -u mira mv -f /Users/mira/Library/LaunchAgents/ai.skillcdn.console.runner.plist /Users/mira/.config/skillcdn-console/ai.skillcdn.console.runner.plist.aside 2>/dev/null",
          "sudo launchctl bootout system/ai.skillcdn.console.runner.mira 2>/dev/null",
          `{ sleep 3; ${LOAD} 2>/dev/null || { sleep 7; ${LOAD} 2>/dev/null; } || { sleep 15; ${LOAD}; }; } && ${PRINTED} >/dev/null 2>&1 || { echo '${NOT_LOADED}' >&2; false; }`,
        ].join("; ")}; }`,
        `{ sleep 5; ${PRINTED} 2>/dev/null | grep -q "state = running" && echo '${RUNS}' || { echo '${notRunning()}' >&2; false; }; }`,
      ].join(" && "),
    );
    // The copy is the account's to write, and what runs as the account could write another
    // unit there before an administrator runs the line, one that names no account and runs as
    // root: nothing is installed from the copy as it stands. It is read into a file of root's
    // own, that only root reads, checked there against the sum of the unit this setup wrote,
    // and that file is given the unit's name.
    expect(line).not.toContain(`${COPY} ${UNIT}`);
    expect(line.split(COPY)).toHaveLength(2);
    expect(STAGED.startsWith("/var/root/")).toBe(true);
    // A copy that does not check ends the line before anything is taken out or loaded.
    expect(line.indexOf("shasum -a 256 -c")).toBeLessThan(line.indexOf("launchctl bootout"));
    expect(line).toContain(`false; }; } && { sudo launchctl bootout`);
    // The sum is of this unit: another desk is another unit, and another sum.
    const other = planOf({ ...INPUT, desk: "/Users/mira/another" });
    expect(other.administrator?.line).toContain(`echo "${sumOf(other.files[0]?.text)}  `);
    expect(sumOf(other.files[0]?.text)).not.toBe(sumOf(plan.files[0]?.text));
    // One line, whatever a home holds: a word a shell would read as more than one is quoted.
    const spaced = planOf({ ...INPUT, home: "/Volumes/Agents Disk/it's mira" });
    expect(spaced.administrator?.line).not.toContain("\n");
    expect(spaced.administrator?.line).toContain(
      "sudo -u mira mv -f '/Volumes/Agents Disk/it'\\''s mira/Library/LaunchAgents/ai.skillcdn.console.runner.plist' '/Volumes/Agents Disk/it'\\''s mira/.config/skillcdn-console/ai.skillcdn.console.runner.plist.aside' 2>/dev/null; ",
    );
    expect(spaced.administrator?.line).toContain(
      `-m 600 '/Volumes/Agents Disk/it'\\''s mira/.config/skillcdn-console/ai.skillcdn.console.runner.mira.plist' ${STAGED} && echo "${sumOf(spaced.files[0]?.text)}  ${STAGED}"`,
    );
    const hostile = planOf({ ...INPUT, home: "/Users/mira; rm -rf / #$(id)`id`" }).administrator;
    // Everything of the home stands inside one pair of quotes, where a shell reads nothing.
    expect(hostile?.line).toContain(
      "sudo -u mira mv -f '/Users/mira; rm -rf / #$(id)`id`/Library/LaunchAgents/ai.skillcdn.console.runner.plist' '/Users/mira; rm -rf / #$(id)`id`/.config/skillcdn-console/ai.skillcdn.console.runner.plist.aside' 2>/dev/null; sudo launchctl bootout system/",
    );
    expect(hostile?.line).toContain(
      "-m 600 '/Users/mira; rm -rf / #$(id)`id`/.config/skillcdn-console/ai.skillcdn.console.runner.mira.plist' /var/root/",
    );
  });

  it("says the line in plain commands, every word of them written out, for whoever runs it and whatever checks it first (ADR-0305)", () => {
    const line = planOf(INPUT).administrator?.line ?? "";
    // No script handed to a shell, which a reader and a product's own check of a command take
    // on trust, and nothing a shell works out as it goes: a variable, a command's output.
    expect(line).not.toMatch(/\b(?:sh|bash|zsh|env|eval|exec|xargs)\b/);
    expect(line).not.toMatch(/[$`\\\n]/);
    // Nothing is removed: what must go is moved, by the account whose file it is and never by
    // root, or is written over where only root writes.
    expect(line).not.toMatch(/\brm\b/);
    expect(line.match(/\bmv -f\b/g)).toHaveLength(2);
    expect(line).toContain("sudo -u mira mv -f /Users/mira/Library/LaunchAgents/");
    // Each command is one this list names, and each runs as root but the one the account runs.
    const commands = line
      .replaceAll(/"[^"]*"|'[^']*'/g, '""')
      .split(/&&|\|\||[;|{}]/)
      .map((part) => part.trim())
      .filter((part) => part.length > 0)
      .map((part) => part.replace(/^sudo (?:-u mira )?/, "").split(" ")[0]);
    expect([...new Set(commands)].sort()).toEqual(
      ["chmod", "echo", "false", "grep", "install", "launchctl", "mv", "shasum", "sleep"].sort(),
    );
    // The unit is tried three times, further apart each time, and only the last try's own words
    // are let through; then the runner has five seconds, half of what passes before the system
    // starts one again that ended.
    expect(line.split(LOAD)).toHaveLength(4);
    // The last try comes once the runner before is gone for certain, 20 seconds after it was
    // asked to end.
    expect(line.match(/sleep \d+/g)).toEqual(["sleep 3", "sleep 7", "sleep 15", "sleep 5"]);
    expect(line.split(`${LOAD} 2>/dev/null`)).toHaveLength(3);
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
    expect(unit).toContain("  <key>ExitTimeOut</key>\n  <integer>20</integer>");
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

// The line as a shell runs it. Nothing of a Mac is here: `sudo`, `install`, `shasum`, `sleep`
// and `launchctl` are stand-ins the script defines, and the two folders only root writes are
// folders of the test's own. What it shows is the line's own order, what runs after what, what
// a failure stops and what it ends by. What the system does with the unit is seen on a Mac.

/** Whether a POSIX shell is there to run the line: on every system the line is for, and where the release is checked. */
const SHELL = spawnSync("sh", ["-c", "exit 0"]).status === 0;

describe
  .runIf(SHELL)
  .concurrent(
    "the administrator's line, as a shell runs it with stand-ins for what only a Mac has (ADR-0305)",
    () => {
      const AGENT_UNIT = "<plist>the launch agent of a login</plist>\n";
      const BEFORE = "<plist>the daemon installed before</plist>\n";

      const shell = programs(3);

      /**
       * Runs the line for an account whose home is a folder of the test's. `takes` is the try at
       * which the system takes the unit, as it refuses one while the process of the unit it took
       * out is not gone; `state` what the system says of the service it then holds, `gone` where it
       * holds none; `copy` what became of the account's copy since the setup said the line.
       */
      async function run(
        over: {
          readonly takes?: number;
          readonly state?: string;
          readonly home?: string;
          readonly copy?: (path: string) => void;
        } = {},
      ) {
        const root = mkdtempSync(join(tmpdir(), "console-daemon-line-")).replaceAll("\\", "/");
        try {
          const home = `${root}/${over.home ?? "home"}`;
          const plan = planOf({ ...INPUT, home, desk: `${home}/desk` });
          const copy = plan.files[0]?.path ?? "";
          const text = plan.files[0]?.text ?? "";
          mkdirSync(dirname(copy), { recursive: true });
          writeFileSync(copy, text);
          over.copy?.(copy);
          const agent = `${home}/Library/LaunchAgents/ai.skillcdn.console.runner.plist`;
          const aside = `${home}/.config/skillcdn-console/ai.skillcdn.console.runner.plist.aside`;
          mkdirSync(dirname(agent), { recursive: true });
          writeFileSync(agent, AGENT_UNIT);
          mkdirSync(`${root}/root`);
          mkdirSync(`${root}/daemons`);
          const unit = `${root}/daemons/ai.skillcdn.console.runner.mira.plist`;
          writeFileSync(unit, BEFORE);
          const line = (plan.administrator?.line ?? "")
            .replaceAll("/var/root/", `${root}/root/`)
            .replaceAll("/Library/LaunchDaemons/", `${root}/daemons/`);
          const script = [
            `LOG='${root}/log'; TRIES=0; TAKES=${over.takes ?? 1}; STATE='${over.state ?? "running"}'`,
            // Root, or the account where the line says so: which, and for what, is kept.
            'sudo() { if [ "$1" = -u ]; then echo "as $2: $3" >> "$LOG"; shift 2; fi; "$@"; }',
            // `install -o root -g wheel -m <mode> <from> <to>`: a copy, in that mode.
            'install() { cp "$7" "$8" && chmod "$6" "$8"; }',
            'shasum() { if command -v sha256sum >/dev/null 2>&1; then sha256sum -c -; else command shasum "$@"; fi; }',
            'sleep() { echo "sleep $1" >> "$LOG"; }',
            'launchctl() { echo "launchctl $1 $2" >> "$LOG"; case "$1" in bootstrap) TRIES=$((TRIES + 1)); if [ "$TRIES" -ge "$TAKES" ]; then return 0; fi; echo "Bootstrap failed: 5: Input/output error" >&2; return 5;; print) [ "$TRIES" -ge "$TAKES" ] && [ "$STATE" != gone ] && echo "  state = $STATE";; *) return 1;; esac; }',
            line,
          ].join("\n");
          const ran = await shell("sh", ["-c", script]);
          const read = (path: string): string | undefined =>
            existsSync(path) ? readFileSync(path, "utf8") : undefined;
          return {
            home,
            status: ran.status,
            out: ran.stdout,
            err: ran.stderr,
            log: (read(`${root}/log`) ?? "").split("\n").filter((entry) => entry.length > 0),
            text,
            unit: read(unit),
            staged: existsSync(`${root}/root/ai.skillcdn.console.runner.mira.plist.new`),
            agent: read(agent),
            aside: read(aside),
          };
        } finally {
          rmSync(root, { recursive: true, force: true });
        }
      }
      const OUT = [
        "launchctl bootout gui/502/ai.skillcdn.console.runner",
        "as mira: mv",
        "launchctl bootout system/ai.skillcdn.console.runner.mira",
      ];
      const TRY = "launchctl bootstrap system";
      const PRINT = "launchctl print system/ai.skillcdn.console.runner.mira";
      /** What the line looks at once a try succeeded: whether the service is held, and then whether it runs. */
      const LOOKED = [PRINT, "sleep 5", PRINT];

      it("installs the unit the setup wrote, puts the launch agent's aside as the account, loads the unit and says that the runner runs", async () => {
        const ran = await run();
        expect(ran.err).toBe("");
        expect(ran.out).toBe(`${RUNS}\n`);
        expect(ran.status).toBe(0);
        // The unit is what the setup wrote, to the letter, and nothing is left of root's own file.
        expect(ran.unit).toBe(ran.text);
        expect(ran.staged).toBe(false);
        // The launch agent's unit is out of the folder a login loads from, and nothing is removed.
        expect(ran.agent).toBeUndefined();
        expect(ran.aside).toBe(AGENT_UNIT);
        expect(ran.log).toEqual([...OUT, "sleep 3", TRY, ...LOOKED]);
      });

      it("tries the unit again, further apart, while the system has not let go of the one it took out", async () => {
        const second = await run({ takes: 2 });
        expect(second.log).toEqual([...OUT, "sleep 3", TRY, "sleep 7", TRY, ...LOOKED]);
        expect(second.out).toBe(`${RUNS}\n`);
        // A try that is tried again says nothing: what it failed with is what the wait is for.
        expect(second.err).toBe("");
        expect(second.status).toBe(0);
        const third = await run({ takes: 3 });
        expect(third.log).toEqual([
          ...OUT,
          "sleep 3",
          TRY,
          "sleep 7",
          TRY,
          "sleep 15",
          TRY,
          ...LOOKED,
        ]);
        expect(third.out).toBe(`${RUNS}\n`);
        expect(third.err).toBe("");
        expect(third.status).toBe(0);
      });

      it("ends by saying that the runner is down, and what to do, where the unit was not loaded", async () => {
        // The system took the unit at no try: the last try's own words, then the line's.
        const never = await run({ takes: 9 });
        expect(never.log).toEqual([...OUT, "sleep 3", TRY, "sleep 7", TRY, "sleep 15", TRY]);
        expect(never.out).toBe("");
        expect(never.err).toBe(`Bootstrap failed: 5: Input/output error\n${NOT_LOADED}\n`);
        expect(never.status).toBe(1);
        // What was installed stays: the machine reads it when it next starts, and the line again.
        expect(never.unit).toBe(never.text);
        // A try that ended well is not believed by itself: the system is asked what it holds.
        const lost = await run({ state: "gone" });
        expect(lost.log).toEqual([...OUT, "sleep 3", TRY, PRINT]);
        expect(lost.out).toBe("");
        expect(lost.err).toBe(`${NOT_LOADED}\n`);
        expect(lost.status).toBe(1);
      });

      // What the system says of a service whose program is gone, or ended as it started: it holds
      // it as any other, and starts it again later.
      it.each(["not running", "spawn scheduled"])(
        "tells a service that is loaded and does not run (%s) from one that is not loaded, and says where the reason is",
        async (state) => {
          const ran = await run({ state });
          expect(ran.log).toEqual([...OUT, "sleep 3", TRY, ...LOOKED]);
          expect(ran.out).toBe("");
          expect(ran.err).toBe(
            `${notRunning(`${ran.home}/Library/Logs/ai.skillcdn.console.runner.log`)}\n`,
          );
          expect(ran.status).toBe(1);
          expect(ran.unit).toBe(ran.text);
        },
      );

      it.each<[string, (path: string) => void]>([
        // Written there since the setup said the line: a unit that names no account.
        [
          "another unit",
          (path) => writeFileSync(path, "<plist>a unit that runs as root</plist>\n"),
        ],
        ["one letter more", (path) => writeFileSync(path, `${readFileSync(path, "utf8")} `)],
        ["no copy at all", (path) => rmSync(path)],
      ])(
        "installs nothing from a copy that is not what the setup wrote (%s), and leaves the machine as it was",
        async (_, copy) => {
          const ran = await run({ copy });
          expect(ran.err).toContain(`${NOT_INSTALLED}\n`);
          expect(ran.err).not.toContain("loaded");
          expect(ran.out).toBe("");
          expect(ran.status).toBe(1);
          // The daemon installed before is there as it was, nothing was taken out, and the
          // launch agent's unit is where it was.
          expect(ran.unit).toBe(BEFORE);
          expect(ran.log).toEqual([]);
          expect(ran.agent).toBe(AGENT_UNIT);
          expect(ran.aside).toBeUndefined();
        },
      );

      it("runs so in a home whose name a shell would read as more than one word", async () => {
        const ran = await run({ home: "the home of mira's desk; echo no" });
        expect(ran.err).toBe("");
        expect(ran.out).toBe(`${RUNS}\n`);
        expect(ran.status).toBe(0);
        expect(ran.unit).toBe(ran.text);
        expect(ran.agent).toBeUndefined();
        expect(ran.aside).toBe(AGENT_UNIT);
        // The end that names the log names it as a shell takes it.
        const down = await run({ home: "the home of mira's desk; echo no", state: "not running" });
        expect(down.err).toBe(
          `${notRunning(`'${down.home.replace("'", "'\\''")}/Library/Logs/ai.skillcdn.console.runner.log'`)}\n`,
        );
        expect(down.out).toBe("");
      });
    },
  );
