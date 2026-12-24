import { createHash } from "node:crypto";
import { LAUNCHD_LABEL, launchdUnit, pathInLaunchdUnit, underLaunchd } from "./launchd.js";
import type { Service } from "./types.js";

// The service that keeps a runner running on a Mac nobody is logged in at (ADR-0189): a launch
// daemon, a unit of the machine's own, which the system starts with the machine and runs as the
// agent's OS account (`UserName`), never as whoever installed it. A daemon is put there by an
// administrator, once, and a setup has no administrator's rights: so the module plans the unit
// as a file in the account's home, which the account writes itself, and the one line that
// installs it and loads it, which whoever sets the machine up says and does not run. The line
// is plain commands and nothing else (ADR-0305): whoever runs it, a person or an agent account
// that administers the Mac, and what checks a command before an agent's product runs it, reads
// every word that root is to run. Written from the system's own documentation,
// launchd.plist(5) and launchctl(1), beside `launchd`, the launch agent of the account's own
// login, which stays what a setup writes where no service is named.

/** A name of an OS account that a label, a path and a line for a shell carry as it is. */
const USER = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,63}$/;

/** What the daemon is called: the machine keeps one list for every account, so it is called by whose it is. */
export const launchdDaemonLabel = (user: string): string => `${LAUNCHD_LABEL}.${user}`;

/** A word of the line as a POSIX shell takes it whole: in single quotes where it holds more than a plain word. */
const word = (text: string): string =>
  /^[A-Za-z0-9_@%+=:,./-]+$/.test(text) ? text : `'${text.replaceAll("'", "'\\''")}'`;

/** What the line says, as a shell takes it whole: a home in it is read as text, whatever it holds. */
const say = (text: string): string => `echo ${word(text)}`;

/**
 * How long the line waits before each try to load the unit, in seconds. The system takes a
 * unit out by ending its process, and until that process is gone it refuses the unit that
 * comes in its place (`Bootstrap failed: 5: Input/output error`). A process that does not end
 * when it is asked to is killed after the unit's `exit timeout`, which `launchctl print` says:
 * twenty seconds, and five for a unit written before 0.8.0. So a runner whose agent is at rest
 * is gone by the first try, one at work by the second, and any by the third.
 */
const LOAD_WAITS = [3, 7, 15] as const;

/**
 * How long after the unit is loaded the line looks whether the runner runs, in seconds. Right
 * after the load the system names a process even where the program is not there or ends at
 * once. It starts one that ended again ten seconds after its last start, and such a program
 * reads as running then too: so the look comes between the two.
 */
const RUNS_AFTER = 5;

/** Whether a path holds what no line carries: a line break, or another character nobody sees. */
const unsayable = (path: string): boolean =>
  [...path].some((letter) => {
    const code = letter.codePointAt(0) ?? 0;
    return code < 0x20 || code === 0x7f;
  });

export const launchdDaemon: Service = {
  name: "launchd-daemon",
  platforms: ["darwin"],
  // It takes an administrator of the machine, so nobody is given it without asking.
  named: true,
  withoutLogin: true,
  plan(input) {
    if (input.uid === undefined) {
      return { problem: "the system does not say the number of this OS account" };
    }
    if (input.user === undefined || !USER.test(input.user)) {
      return {
        problem:
          "a daemon is called by its OS account, and the name of this one is not letters, digits, periods, hyphens and underscores, sixty-four at the most",
      };
    }
    if (input.program.length === 0) {
      return { problem: "nothing says how the runner is started" };
    }
    if (unsayable(input.home)) {
      return { problem: "the home of this OS account is no path a line for a shell carries" };
    }
    const label = launchdDaemonLabel(input.user);
    // The unit as the account writes it, in the folder the command keeps its own files in, and
    // as the system reads it, where only an administrator writes.
    const copy = `${input.home}/.config/skillcdn-console/${label}.plist`;
    const unit = `/Library/LaunchDaemons/${label}.plist`;
    // The runner's lines are where they are under the launch agent: one runner for an account.
    const log = `${input.home}/Library/Logs/${LAUNCHD_LABEL}.log`;
    const text = launchdUnit(input, log, { label, user: input.user });
    const agent = `${input.home}/Library/LaunchAgents/${LAUNCHD_LABEL}.plist`;
    const sum = createHash("sha256").update(text, "utf8").digest("hex");
    // A file of root's own, in root's home: nobody else reads or writes there, and the system
    // loads nothing from it.
    const staged = `/var/root/${label}.plist.new`;
    // Where the launch agent's unit is put, out of the folder a login loads its units from.
    const aside = `${input.home}/.config/skillcdn-console/${LAUNCHD_LABEL}.plist.aside`;
    const load = `sudo launchctl bootstrap system ${unit}`;
    const [first, ...later] = LOAD_WAITS;
    const install = [
      // The copy is a file of the account's own, so whatever runs as the account could have
      // written another unit there since the setup said the line, one that names no account
      // and so runs as root, or a link to a file only root reads. So nothing is installed from
      // it as it stands: it is read once into a file of root's own, which only root reads;
      `sudo install -o root -g wheel -m 600 ${word(copy)} ${staged}`,
      // that file is checked against the sum of the unit the setup wrote, which the line carries;
      `echo "${sum}  ${staged}" | sudo shasum -a 256 -c - >/dev/null`,
      // and the checked file alone is given the unit's name, whole and at once. The system
      // loads a daemon only from a file that is the administrator's and that nobody else writes.
      `sudo chmod 644 ${staged}`,
      `sudo mv -f ${staged} ${unit}`,
    ].join(" && ");
    const loaded = [
      // A unit taken out a moment ago is refused until its process is gone: tried again,
      // further apart each time, and only the last try says why it failed.
      `{ sleep ${first}; ${load} 2>/dev/null${later
        .map(
          (wait, index) =>
            ` || { sleep ${wait}; ${load}${index === later.length - 1 ? "" : " 2>/dev/null"}; }`,
        )
        .join("")}; }`,
      // What the system holds is asked of the system, whatever a try ended with.
      `sudo launchctl print system/${label} >/dev/null 2>&1`,
    ].join(" && ");
    // What the system has of the service, for whoever is to find out why it does not run.
    const held = `sudo launchctl print system/${label}`;
    // Said with a failure, on the line's other channel: what runs the line reads its end so.
    const fails = (text: string): string => `{ ${say(text)} >&2; false; }`;
    const line = [
      // The install first of all, so that a copy that does not check leaves the machine as it was.
      `{ ${install} || ${fails("Nothing was installed: run the setup again, and the line it says then.")}; }`,
      `{ ${[
        // The launch agent of the account's own login, where the account was set up with one:
        // it is taken out and its unit put aside, by the account itself, so that no login
        // starts a second runner and root moves nothing in a home. Each fails where there is
        // nothing to take out, which is nothing to say.
        `sudo launchctl bootout gui/${input.uid}/${LAUNCHD_LABEL} 2>/dev/null`,
        `sudo -u ${input.user} mv -f ${word(agent)} ${word(aside)} 2>/dev/null`,
        // A unit is read when it is loaded and never again: the daemon loaded before goes out.
        `sudo launchctl bootout system/${label} 2>/dev/null`,
        `${loaded} || ${fails(`The unit is installed and not loaded: the runner of ${input.user} is down. Run this line again in a minute. Where it ends so again, this says what the system has of it: ${held}`)}`,
      ].join("; ")}; }`,
      // Loaded is not running: the system holds a service whose program is gone, or ends as it
      // starts, as it holds any other. Run again, the line would load the same and end the same,
      // so this end says where the reason is.
      `{ sleep ${RUNS_AFTER}; ${held} 2>/dev/null | grep -q "state = running" && ${say(`The unit is installed and loaded, and the runner runs, as ${input.user}.`)} || ${fails(
        `The unit is installed and loaded, and the runner of ${input.user} does not run. Its log says why (sudo tail -n 20 ${word(log)}), or, where that says nothing of now, what the system has of it (${held}). Run this line again once the reason is gone: before that it ends the same. Where the unit names a program or a folder that is gone, run the setup again, and the line it says then.`,
      )}; }`,
    ].join(" && ");
    return {
      files: [{ path: copy, text, mode: 0o644 }],
      // Nothing the account runs itself: what loads a daemon is the administrator's line.
      commands: [],
      administrator: { unit, text, line },
      log,
      failing:
        "A launch daemon is loaded by an administrator of the machine: the line the setup says, run in a shell of their own.",
      reload: "once an administrator of the machine has run the line that installs it.",
    };
  },
  pathIn: pathInLaunchdUnit,
  // A daemon is the machine's own: no login of the account starts it and none ends it.
  async keeping(seen) {
    if (!USER.test(seen.user)) {
      return undefined;
    }
    const label = launchdDaemonLabel(seen.user);
    return (await underLaunchd(seen, label, `/Library/LaunchDaemons/${label}.plist`))
      ? { login: false }
      : undefined;
  },
};
