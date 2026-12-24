import type { Service, ServiceCommand, ServiceInput } from "./types.js";

// The service that keeps a runner running on Linux (ADR-0085): a unit of the agent's own OS
// account, kept by that account's own instance of systemd. It needs no administrator's rights.
// That instance is there while the account has a session, or always where lingering is on for
// the account, which also starts it with the machine: the account turns lingering on for
// itself where the system lets it, as Ubuntu does, and an administrator does where it does not.
// Written from the system's own documentation, systemd.unit(5), systemd.service(5),
// systemctl(1) and loginctl(1), and run on Ubuntu 24.04 with systemd 255; the module says what
// to write and what to run, and whoever sets the machine up does it.

/** What the unit is called: one runner for an OS account, which is one agent's. */
export const SYSTEMD_UNIT = "skillcdn-console-runner.service";

/** Where the system keeps that lingering is on for an OS account: a file by the account's name, which `loginctl enable-linger` puts there. */
export const LINGER_FOLDER = "/var/lib/systemd/linger";

/** How long the account's systemd is given to be there once lingering was asked for: tries, a second apart. */
const TRIES_AFTER_LINGER = 10;

/** A value of the unit on one line, with what the system would read as a specifier said as itself. */
const plain = (text: string): string => text.replaceAll(/[\r\n]+/g, " ").replaceAll("%", "%%");

/** A value as the unit quotes one: whole, whatever spaces and quotes it holds. */
const quoted = (text: string): string =>
  `"${plain(text).replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;

/**
 * A word of the command line: quoted, and a dollar sign said twice, since the system reads one
 * there as a variable of the environment. It reads none in a directory or in an assignment of
 * the environment, where a sign said twice would be two.
 */
const word = (text: string): string => quoted(text.replaceAll("$", "$$$$"));

/** The unit: the runner started in the desk with the account's session, and again whenever it ends. */
export function systemdUnit(input: ServiceInput): string {
  return [
    "[Unit]",
    "Description=The runner of an agent account of the SkillCDN Console",
    "After=network-online.target",
    "Wants=network-online.target",
    "",
    "[Service]",
    "Type=simple",
    // The rest of the line is the directory, as it is: the system reads no quotes there.
    `WorkingDirectory=${plain(input.desk)}`,
    `ExecStart=${input.program.map(word).join(" ")}`,
    // The product, and what the agent runs, are found where they were when the machine was set up.
    ...(input.path === undefined ? [] : [`Environment=${quoted(`PATH=${input.path}`)}`]),
    "Restart=always",
    "RestartSec=10",
    // A stop tells the runner alone, which ends its product, its jobs and an install in its own
    // order; what is left once it ended, or after the system's own limit, is killed. Told all at
    // once, as the system does by itself, an install is cut between the old command and the new.
    "KillMode=mixed",
    "",
    "[Install]",
    "WantedBy=default.target",
    "",
  ].join("\n");
}

/**
 * What a unit's `Environment=` lines say, in their order: those of the service's own section, a
 * line that ends in a backslash going on in the next one past any remark, as systemd.syntax(7)
 * has it.
 */
function environmentIn(text: string): readonly string[] {
  const said: string[] = [];
  let section = "";
  let begun = "";
  for (const line of text.split(/\r?\n/).map((one) => one.trimStart())) {
    if (/^[#;]/.test(line)) {
      continue;
    }
    if (/(?<!\\)(?:\\\\)*\\$/.test(line)) {
      begun += `${line.slice(0, -1)} `;
      continue;
    }
    const whole = `${begun}${line}`.trim();
    begun = "";
    section = /^\[(.*)\]$/.exec(whole)?.[1] ?? section;
    const value = /^Environment\s*=\s*(.*)$/.exec(whole)?.[1];
    if (value !== undefined && section === "Service") {
      said.push(value);
    }
  }
  return said;
}

/** What stands in quotes in such a line, anywhere in a word: what is between them is of the word. */
const QUOTED = /"((?:[^"\\]|\\["'\\])*)"|'((?:[^'\\]|\\["'\\])*)'/;

/** The words of such a line, bare or with quotes; nothing where one is spelled another way. */
function wordsOf(value: string): readonly string[] | undefined {
  const word = new RegExp(`\\s*((?:${QUOTED.source}|[^\\s"'\\\\])+)(?=\\s|$)`, "y");
  const words: string[] = [];
  while (word.lastIndex < value.length) {
    const said = word.exec(value)?.[1];
    if (said === undefined) {
      return undefined;
    }
    words.push(
      said.replaceAll(new RegExp(QUOTED, "g"), (_, one?: string, other?: string) =>
        (one ?? other ?? "").replaceAll(/\\(.)/g, "$1"),
      ),
    );
  }
  return words;
}

export const systemdUser: Service = {
  name: "systemd-user",
  platforms: ["linux"],
  plan(input) {
    if (input.program.length === 0) {
      return { problem: "nothing says how the runner is started" };
    }
    const unit = `${input.home}/.config/systemd/user/${SYSTEMD_UNIT}`;
    // The account's own systemd is reached through the folder the system keeps for the account,
    // which a shell entered from another account (`sudo -iu`) is not told of.
    const env = input.uid === undefined ? undefined : { XDG_RUNTIME_DIR: `/run/user/${input.uid}` };
    const own = (...args: readonly string[]): ServiceCommand => ({
      command: "systemctl",
      args: ["--user", ...args],
      ...(env === undefined ? {} : { env }),
    });
    return {
      files: [{ path: unit, text: systemdUnit(input), mode: 0o644 }],
      commands: [
        // Lingering first: it starts the account's systemd where the account has no session,
        // and the system answers before that systemd is there, so the command after it is
        // tried for a while.
        ...(input.uid === undefined
          ? []
          : [
              {
                command: "loginctl",
                args: ["enable-linger", String(input.uid)],
                mayFail: true,
                otherwise: `Lingering was not turned on for this OS account, so the runner runs while the account has a session and no longer, and does not start with the machine: have an administrator run loginctl enable-linger ${input.uid}.`,
              },
            ]),
        // The unit is read anew, turned on for the account's sessions to come, and started
        // now: started again where it ran already, with what was written.
        { ...own("daemon-reload"), tries: TRIES_AFTER_LINGER },
        own("enable", SYSTEMD_UNIT),
        own("restart", SYSTEMD_UNIT),
      ],
      // A unit written again is not read until the account's systemd is told to: telling it
      // ends nothing that runs.
      reread: [own("daemon-reload")],
      log: `the account's journal (journalctl --user -u ${SYSTEMD_UNIT})`,
      failing:
        "A unit of an OS account is kept by that account's own systemd, which is there while the account has a session, or always once lingering is on for it: log in as that account, or have an administrator turn lingering on for it (loginctl enable-linger), and run this again.",
      reload: "when the service is next started.",
    };
  },
  // As systemd reads it, whoever wrote the unit: the last `PATH` said, an empty line taking back
  // all that was, with `%h` for the home folder and a sign said twice for itself. Another of
  // systemd's words, or a line spelled in a way this does not know, leaves the `PATH` unread: a
  // folder misread is written back as one that is not there.
  pathIn(text, home) {
    let path: string | null | undefined;
    for (const value of environmentIn(text)) {
      const words = wordsOf(value);
      if (words === undefined) {
        path = /\bPATH=/.test(value) ? null : path;
        continue;
      }
      path =
        words.length === 0
          ? undefined
          : (words.findLast((word) => word.startsWith("PATH="))?.slice("PATH=".length) ?? path);
    }
    if (path === undefined || path === null) {
      return path;
    }
    return path.replaceAll(/%[%h]/g, "").includes("%")
      ? null
      : path.replaceAll(/%([%h])/g, (_, sign: string) => (sign === "h" ? home : "%"));
  },
  // The account's systemd says its own number to what it starts, in `MANAGERPID`
  // (systemd.exec(5)). What that starts is handed the word on, a shell in a terminal of the
  // desktop or the agent's own, so the process it started itself is the one whose parent it is.
  // It is there while the account has a session, and always where lingering is on for it.
  async keeping(seen) {
    if (seen.env.MANAGERPID !== String(seen.parent)) {
      return undefined;
    }
    if (!(await seen.exists(`${seen.home}/.config/systemd/user/${SYSTEMD_UNIT}`))) {
      return undefined;
    }
    // A name that is no file's name says nothing of lingering either way.
    if (!/^[A-Za-z0-9_][A-Za-z0-9._-]*\$?$/.test(seen.user)) {
      return { login: null };
    }
    return { login: !(await seen.exists(`${LINGER_FOLDER}/${seen.user}`)) };
  },
};
