import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ownRunnerModules } from "./modules.js";
import {
  KEPT_LOGS,
  logKeeper,
  MAX_LOG_BYTES,
  TASK_NAME,
  taskDefinition,
  taskNameOf,
  taskScheduler,
  taskScript,
} from "./task-scheduler.js";
import type { ServiceInput } from "./types.js";

// The service that keeps a runner running on Windows: what it says to write and to run. Nothing
// is written and nothing is run here, and whether the system takes the task is seen on a machine;
// but for what keeps the log, which the system's own shell runs against a folder of the test's
// own, on Windows alone, since no other system has that shell.

const BACK = String.fromCodePoint(0x5c);
const at = (...parts: readonly string[]): string => parts.join(BACK);

const HOME = at("C:", "Users", "mira");
const DESK = at(HOME, "desk");
const NODE = at("C:", "Program Files", "nodejs", "node.exe");
const MAIN = at(
  HOME,
  "AppData",
  "Roaming",
  "npm",
  "node_modules",
  "@skillcdn",
  "console",
  "dist",
  "cli",
  "main.js",
);
const INPUT: ServiceInput = {
  desk: DESK,
  home: HOME,
  uid: undefined,
  user: "mira",
  program: [
    NODE,
    MAIN,
    "runner",
    "--url",
    "https://console.acme.example",
    "--account",
    "mira@acme.example",
  ],
  path: `${at("C:", "Program Files", "nodejs")};${at("C:", "Windows", "System32")}`,
};
const FOLDER = at(HOME, "AppData", "Local", "skillcdn-console");
const DEFINITION = at(FOLDER, "runner-task.xml");
const LOG = at(FOLDER, "runner.log");
const NAME = "SkillCDN Console Runner (mira)";

/** What the definition has the system's shell run: the one word after `-Command`. */
function scriptIn(definition: string): string {
  const line = definition.split("\r\n").find((one) => one.includes("<Arguments>")) ?? "";
  const text = line
    .replace(/^\s*<Arguments>/, "")
    .replace(/<\/Arguments>$/, "")
    .replaceAll(/&#x([0-9A-F]+);/g, (_, point: string) =>
      String.fromCodePoint(Number.parseInt(point, 16)),
    )
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
  const opened = text.indexOf('"');
  return text.slice(opened + 1, text.lastIndexOf('"'));
}

describe("the task-scheduler service", () => {
  it("is the package's service for Windows, beside the others", () => {
    const modules = ownRunnerModules({ user: "mira" });
    expect(modules.services.names()).toEqual([
      "launchd",
      "launchd-daemon",
      "systemd-user",
      "task-scheduler",
    ]);
    expect(modules.services.get("task-scheduler")?.platforms).toEqual(["win32"]);
    // A task is the machine's, in one list for every account: it is called by whose it is.
    expect(TASK_NAME).toBe("SkillCDN Console Runner");
    expect(taskNameOf("mira")).toBe(NAME);
  });

  it("plans a task of the OS account's own: its definition in the account's folder, registered, and started now", () => {
    const plan = taskScheduler.plan(INPUT);
    if ("problem" in plan) {
      throw new Error(plan.problem);
    }
    expect(plan.files.map((file) => [file.path, file.mode])).toEqual([[DEFINITION, 0o644]]);
    const register = {
      command: "schtasks",
      args: ["/Create", "/TN", NAME, "/XML", DEFINITION, "/F"],
    };
    expect(plan.commands).toEqual([
      register,
      { command: "schtasks", args: ["/End", "/TN", NAME], mayFail: true },
      { command: "schtasks", args: ["/Run", "/TN", NAME] },
    ]);
    // Nothing of it needs an administrator's rights: every command is the scheduler's own, about
    // the account's own task, and no file is outside the account's home.
    expect(
      plan.commands.every((step) => step.command === "schtasks" && step.args[2] === NAME),
    ).toBe(true);
    expect(plan.files.every((file) => file.path.startsWith(`${HOME}${BACK}`))).toBe(true);
    // A definition written again is the task once it is registered again, which ends nothing.
    expect(plan.reread).toEqual([register]);
    expect(plan.log).toBe(LOG);
    expect(plan.failing).toContain("registered by the OS account it runs as");
    expect(plan.reload).toBe(
      "when the task is next started: when the OS account next logs on, or once the task is ended and run again.",
    );
    // A home said with its last separator is the same home.
    const slashed = taskScheduler.plan({ ...INPUT, home: `${HOME}${BACK}` });
    expect("problem" in slashed ? [] : slashed.files.map((file) => file.path)).toEqual([
      DEFINITION,
    ]);
  });

  it("defines a task that starts when the account logs on, as that account, with none of a task's limits", () => {
    const definition = taskDefinition(INPUT, LOG);
    const lines = definition.split("\r\n");
    // The system reads a definition that names no encoding in the machine's own: it names none,
    // and holds no letter beyond the ones every encoding shares.
    expect(lines[0]).toBe('<?xml version="1.0"?>');
    expect([...definition].every((sign) => (sign.codePointAt(0) ?? 0) < 0x7f)).toBe(true);
    expect(definition.endsWith("</Task>\r\n")).toBe(true);
    // When the account logs on, and as the account that registers it: none is named to run as.
    expect(definition).toContain(
      [
        "    <LogonTrigger>",
        "      <Enabled>true</Enabled>",
        "      <UserId>mira</UserId>",
        "    </LogonTrigger>",
      ].join("\r\n"),
    );
    expect(definition).toContain(
      [
        '    <Principal id="Author">',
        "      <LogonType>InteractiveToken</LogonType>",
        "      <RunLevel>LeastPrivilege</RunLevel>",
        "    </Principal>",
      ].join("\r\n"),
    );
    // A task is ended after three days, kept from a battery and run below everything else
    // unless it says otherwise, and a second start while it runs starts nothing.
    for (const setting of [
      "<MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>",
      "<DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>",
      "<StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>",
      "<ExecutionTimeLimit>PT0S</ExecutionTimeLimit>",
      "<Priority>5</Priority>",
    ]) {
      expect(lines).toContain(`    ${setting}`);
    }
    // What it starts is the system's own shell, in no window, with one word to run.
    expect(lines).toContain(
      `      <Command>%SystemRoot%${at("", "System32", "WindowsPowerShell", "v1.0", "powershell.exe")}</Command>`,
    );
    const action = lines.find((line) => line.includes("<Arguments>")) ?? "";
    expect(action).toContain(
      '<Arguments>-NoProfile -NonInteractive -WindowStyle Hidden -Command "',
    );
    expect(action.endsWith('"</Arguments>')).toBe(true);
    expect(scriptIn(definition)).toBe(taskScript(INPUT, LOG));
  });

  it("has the shell start the runner in the desk, keep its lines, start it again when it ends, and leave no second one", () => {
    const script = taskScript(INPUT, LOG);
    expect(script.split("; ")).toEqual([
      "$ErrorActionPreference = 'Continue'",
      "[Console]::OutputEncoding = [Text.Encoding]::UTF8",
      `$log = '${LOG}'`,
      // What keeps a line: the log put aside first where it is full, to a spare name, and the
      // ones put aside before moved on only once that worked, three of them kept.
      "function Keep($line) { try { $now = [IO.FileInfo]$log",
      "if ($now.Exists -and $now.Length -ge 4194304) { $spare = $log + '.0'",
      "if (-not [IO.File]::Exists($spare)) { [IO.File]::Move($log, $spare) }",
      "$last = $log + '.3'",
      "if ([IO.File]::Exists($last)) { [IO.File]::Delete($last) }",
      "for ($i = 2",
      "$i -ge 0",
      "$i--) { $from = $log + '.' + $i",
      "if ([IO.File]::Exists($from)) { [IO.File]::Move($from, $log + '.' + ($i + 1)) } } } } catch { }",
      "[IO.File]::AppendAllText($log, [string]$line + [Environment]::NewLine) }",
      `$runner = '${NODE}'`,
      `$words = @('${MAIN}', 'runner', '--url', 'https://console.acme.example', '--account', 'mira@acme.example')`,
      // A runner left by a task that was ended: the same program, started with the same words
      // to their end, and no other account's, whose words end otherwise.
      "$tail = ' ' + (($words | ForEach-Object { if ($_ -match ' ') { [char]34 + $_ + [char]34 } else { $_ } }) -join ' ')",
      "foreach ($left in @(Get-CimInstance Win32_Process)) { if ($left.ExecutablePath -eq $runner -and $left.CommandLine -and $left.CommandLine.EndsWith($tail, [StringComparison]::OrdinalIgnoreCase)) { & taskkill.exe /F /T /PID $left.ProcessId 2>&1 | Out-Null } }",
      // The PATH the machine was set up with, and the process that keeps the runner, by number.
      `$env:PATH = '${INPUT.path}'`,
      "$env:CONSOLE_RUNNER_KEEPER = [string]$PID",
      // In the desk or not at all.
      `try { Set-Location -LiteralPath '${DESK}' -ErrorAction Stop } catch { Keep $_`,
      "exit 1 }",
      "while ($true) { & $runner @words 2>&1 | ForEach-Object { Keep $_ }",
      "Start-Sleep -Seconds 10 }",
    ]);
    // One word of a command line: no quote of that line is in it, and no percent sign, which
    // the system would read a variable's name between.
    expect(script).not.toContain('"');
    expect(script).not.toContain("%");
    expect(taskScript({ ...INPUT, path: undefined }, LOG)).not.toContain("$env:PATH");
  });

  it("bounds the log: four megabytes, and three put aside, in a function that holds no quote and no percent sign", () => {
    expect(MAX_LOG_BYTES).toBe(4 * 1024 * 1024);
    expect(KEPT_LOGS).toBe(3);
    expect(taskScript(INPUT, LOG)).toContain(logKeeper());
    for (const keeper of [logKeeper(), logKeeper(200, 2), logKeeper(1, 1)]) {
      expect(keeper).not.toContain('"');
      expect(keeper).not.toContain("%");
      expect(keeper.startsWith("function Keep($line) { try {")).toBe(true);
      // Whatever becomes of putting the log aside, the line is kept.
      expect(
        keeper.endsWith(
          "} catch { }; [IO.File]::AppendAllText($log, [string]$line + [Environment]::NewLine) }",
        ),
      ).toBe(true);
    }
    expect(logKeeper(200, 2)).toContain("$now.Length -ge 200");
    expect(logKeeper(200, 2)).toContain("$last = $log + '.2'");
    expect(logKeeper(200, 2)).toContain("for ($i = 1;");
    // The log is moved before any log put aside is let go or moved on: one that cannot be
    // moved, held by whatever reads it, costs none of them.
    for (const keeper of [logKeeper(), logKeeper(200, 2)]) {
      const moved = keeper.indexOf("[IO.File]::Move($log, $spare)");
      expect(moved).toBeGreaterThan(0);
      expect(moved).toBeLessThan(keeper.indexOf("[IO.File]::Delete("));
      expect(moved).toBeLessThan(keeper.indexOf("[IO.File]::Move($from"));
    }
  });

  /**
   * Runs lines through the keeper in the system's own shell, against a log of the test's own
   * that is full at two hundred bytes, two put aside; each line is thirty bytes. Answers what
   * the shell printed, and what the folder holds afterwards, the oldest line first.
   */
  const kept = (folder: string, steps: readonly string[]) => {
    const log = join(folder, "runner.log");
    const script = [
      `$log = '${log}'`,
      logKeeper(200, 2),
      "function Line($n) { Keep ('line ' + $n.ToString('00') + ' ' + ('x' * 20)) }",
      // What the folder holds, as names and sizes on one line.
      `function Held { [Console]::Out.WriteLine(((Get-ChildItem -LiteralPath '${folder}' | Sort-Object Name | ForEach-Object { $_.Name + '=' + $_.Length }) -join ',')) }`,
      ...steps,
    ].join("; ");
    const ran = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
      encoding: "utf8",
    });
    const linesOf = (name: string): number[] =>
      readFileSync(join(folder, name), "utf8")
        .split(/\r?\n/)
        .filter((line) => line.length > 0)
        .map((line) => (/^line (\d\d) x{20}$/.test(line) ? Number(line.slice(5, 7)) : Number.NaN));
    const names = readdirSync(folder).sort();
    return {
      status: ran.status,
      printed: ran.stdout.split(/\r?\n/).filter((line) => line.length > 0),
      stderr: ran.stderr,
      names,
      // The oldest first: the logs put aside from the highest number down, then the log.
      numbers: [...names].reverse().flatMap((name) => linesOf(name)),
    };
  };

  it.runIf(process.platform === "win32")(
    "loses no log put aside while the log is held by whatever reads it, and puts it aside once it is let go",
    () => {
      const folder = mkdtempSync(join(tmpdir(), "console-runner-log-"));
      try {
        const ran = kept(folder, [
          // Twenty lines: two logs put aside, of seven lines each, and six in the log.
          "1..20 | ForEach-Object { Line $_ }",
          "Held",
          // Something reads the log, and lets nobody move it; the runner goes on writing.
          "$reader = [IO.File]::Open($log, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::ReadWrite)",
          "21..40 | ForEach-Object { Line $_ }",
          "Held",
          // It lets go: the next line puts the log aside.
          "$reader.Dispose()",
          "Line 41",
          "Held",
        ]);
        expect(ran.status, ran.stderr).toBe(0);
        expect(ran.printed).toEqual([
          "runner.log=180,runner.log.1=210,runner.log.2=210",
          // Held: every line was added to the log as it is, and both logs put aside are there.
          "runner.log=780,runner.log.1=210,runner.log.2=210",
          // Let go: put aside whole, the oldest gone, and no spare name left behind.
          "runner.log=30,runner.log.1=780,runner.log.2=210",
        ]);
        expect(ran.names).toEqual(["runner.log", "runner.log.1", "runner.log.2"]);
        // No line twice, none missing between the first kept and the last written.
        expect(ran.numbers).toEqual(Array.from({ length: 34 }, (_, index) => 8 + index));
      } finally {
        rmSync(folder, { recursive: true, force: true });
      }
    },
    60_000,
  );

  it.runIf(process.platform === "win32")(
    "goes on from a log put aside to its spare name where the oldest could not be let go, and loses no line",
    () => {
      const folder = mkdtempSync(join(tmpdir(), "console-runner-log-"));
      try {
        const ran = kept(folder, [
          "1..20 | ForEach-Object { Line $_ }",
          // Something reads the oldest log put aside, and lets nobody remove it.
          "$reader = [IO.File]::Open($log + '.2', [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::ReadWrite)",
          "21..30 | ForEach-Object { Line $_ }",
          "Held",
          "$reader.Dispose()",
          "Line 31",
          "Held",
          "Line 32",
          "Held",
        ]);
        expect(ran.status, ran.stderr).toBe(0);
        expect(ran.printed).toEqual([
          // The log was put aside to its spare name, and stays there while the oldest is held:
          // the log after it is added to as it is.
          "runner.log=270,runner.log.0=210,runner.log.1=210,runner.log.2=210",
          // Let go: the logs put aside move on, the spare name among them.
          "runner.log=300,runner.log.1=210,runner.log.2=210",
          // And the next line puts the log aside as ever.
          "runner.log=30,runner.log.1=300,runner.log.2=210",
        ]);
        expect(ran.numbers).toEqual(Array.from({ length: 18 }, (_, index) => 15 + index));
      } finally {
        rmSync(folder, { recursive: true, force: true });
      }
    },
    60_000,
  );

  it.runIf(process.platform === "win32")(
    "puts a full log aside and lets the oldest go, in the system's own shell: the last lines are kept, in order",
    () => {
      const folder = mkdtempSync(join(tmpdir(), "console-runner-log-"));
      try {
        const log = join(folder, "runner.log");
        // Sixty lines of thirty bytes each, into a log that is full at two hundred, two put aside.
        const script = [
          `$log = '${log}'`,
          logKeeper(200, 2),
          "1..60 | ForEach-Object { Keep ('line ' + $_.ToString('00') + ' ' + ('x' * 20)) }",
        ].join("; ");
        const ran = spawnSync(
          "powershell.exe",
          ["-NoProfile", "-NonInteractive", "-Command", script],
          { encoding: "utf8" },
        );
        expect(ran.status, ran.stderr).toBe(0);
        expect(readdirSync(folder).sort()).toEqual(["runner.log", "runner.log.1", "runner.log.2"]);
        const linesOf = (name: string) =>
          readFileSync(join(folder, name), "utf8")
            .split(/\r?\n/)
            .filter((line) => line.length > 0);
        // Never more than the bound and the line that filled it.
        for (const name of ["runner.log", "runner.log.1", "runner.log.2"]) {
          expect(statSync(join(folder, name)).size, name).toBeLessThanOrEqual(200 + 30);
        }
        // The oldest first: what was put aside before, then after, then the log; no line twice,
        // none missing between the first kept and the last written.
        const kept = [
          ...linesOf("runner.log.2"),
          ...linesOf("runner.log.1"),
          ...linesOf("runner.log"),
        ];
        const numbers = kept.map((line) => Number(line.slice(5, 7)));
        expect(numbers.at(-1)).toBe(60);
        expect(numbers[0]).toBeGreaterThan(1);
        expect(numbers).toEqual(
          Array.from({ length: numbers.length }, (_, index) => (numbers[0] ?? 0) + index),
        );
        expect(kept.every((line) => /^line \d\d x{20}$/.test(line))).toBe(true);
        // And the task's whole line, with that function in it, is a line the shell reads.
        const whole = join(folder, "task.txt");
        writeFileSync(whole, taskScript(INPUT, LOG), "utf8");
        const parsed = spawnSync(
          "powershell.exe",
          [
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            `$errors = $null; [void][System.Management.Automation.Language.Parser]::ParseInput([IO.File]::ReadAllText('${whole}'), [ref]$null, [ref]$errors); if ($errors.Count -gt 0) { $errors | ForEach-Object { $_.Message }; exit 1 }`,
          ],
          { encoding: "utf8" },
        );
        expect(parsed.status, `${parsed.stdout}${parsed.stderr}`).toBe(0);
      } finally {
        rmSync(folder, { recursive: true, force: true });
      }
    },
    60_000,
  );

  it("writes what a path or a login holds as words of the shell and as text of the definition", () => {
    const curled = String.fromCodePoint(0x2019);
    const korean = String.fromCodePoint(0xcc45, 0xc0c1);
    const hostile: ServiceInput = {
      ...INPUT,
      desk: at("D:", `O'Brien${curled}s <desk> & %TEMP% $(x) ${korean}`),
      program: [NODE, "runner", "--account", "a'; Remove-Item x; '\r\nb"],
      path: at("C:", "50%"),
    };
    const script = taskScript(hostile, LOG);
    // A quote the shell reads as the end of a word is said twice, the curled one as the plain
    // one; and a percent sign, which the system would fill a variable in at, is never written.
    expect(script).toContain(
      `Set-Location -LiteralPath ('D:${BACK}O''Brien${curled}${curled}s <desk> & ' + [char]37 + 'TEMP' + [char]37 + ' $(x) ${korean}') -ErrorAction Stop`,
    );
    expect(script).toContain("$words = @('runner', '--account', 'a''; Remove-Item x; '' b')");
    expect(script).toContain(`$env:PATH = ('C:${BACK}50' + [char]37 + '')`);
    expect(script).not.toContain("%");
    expect(script).not.toMatch(/[\r\n]/);
    // In the definition, what the XML would read is said as itself, and a letter beyond the
    // shared ones by its number.
    const definition = taskDefinition(hostile, LOG);
    expect(definition).toContain("&lt;desk&gt; &amp; ");
    expect(definition).toContain("&#x2019;&#x2019;s");
    expect(definition).toContain("&#xCC45;&#xC0C1;");
    expect([...definition].every((sign) => (sign.codePointAt(0) ?? 0) < 0x7f)).toBe(true);
    expect(scriptIn(definition)).toBe(script);
    expect(
      taskDefinition({ ...INPUT, user: `${String.fromCodePoint(0xbbf8, 0xb77c)} & <co>` }, LOG),
    ).toContain("<UserId>&#xBBF8;&#xB77C; &amp; &lt;co&gt;</UserId>");
  });

  it("says why it cannot plan: an account without a name a task can carry, no program, a quote, or too long a line", () => {
    const unnamed = { problem: "the system does not say the name of this OS account" };
    expect(taskScheduler.plan({ ...INPUT, user: undefined })).toEqual(unnamed);
    expect(taskScheduler.plan({ ...INPUT, user: "  " })).toEqual(unnamed);
    expect(taskScheduler.plan({ ...INPUT, user: at("ACME", "mira") })).toEqual(unnamed);
    expect(taskScheduler.plan({ ...INPUT, program: [] })).toEqual({
      problem: "nothing says how the runner is started",
    });
    expect(taskScheduler.plan({ ...INPUT, desk: at("D:", 'a "desk"') })).toEqual({
      problem: "a path or a name holds a quote, which a task's command line does not carry",
    });
    expect(taskScheduler.plan({ ...INPUT, path: "x;".repeat(16_000) })).toEqual({
      problem: "what starts the runner is longer than a task's command line carries",
    });
    // A name with a space in it is a name: the task is called by it, and the trigger names it.
    const spaced = taskScheduler.plan({ ...INPUT, user: " Mira Kim " });
    expect("problem" in spaced ? [] : spaced.commands[0]?.args.slice(0, 3)).toEqual([
      "/Create",
      "/TN",
      "SkillCDN Console Runner (Mira Kim)",
    ]);
    expect("problem" in spaced ? "" : spaced.files[0]?.text).toContain("<UserId>Mira Kim</UserId>");
  });
});
