import { createHash } from "node:crypto";
import { LAUNCHD_LABEL, launchdUnit, underLaunchd } from "./launchd.js";
import type { Service } from "./types.js";

// The service that keeps a runner running on a Mac nobody is logged in at (ADR-0189): a launch
// daemon, a unit of the machine's own, which the system starts with the machine and runs as the
// agent's OS account (`UserName`), never as whoever installed it. A daemon is put there by an
// administrator, once, and a setup has no administrator's rights: so the module plans the unit
// as a file in the account's home, which the account writes itself, and the one line that
// installs it and loads it, which whoever sets the machine up says and does not run. Written
// from the system's own documentation, launchd.plist(5) and launchctl(1), beside `launchd`,
// the launch agent of the account's own login, which stays what a setup writes where no service
// is named.

/** A name of an OS account that a label, a path and a line for a shell carry as it is. */
const USER = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,63}$/;

/** What the daemon is called: the machine keeps one list for every account, so it is called by whose it is. */
export const launchdDaemonLabel = (user: string): string => `${LAUNCHD_LABEL}.${user}`;

/** A word of the line as a POSIX shell takes it whole: in single quotes where it holds more than a plain word. */
const word = (text: string): string =>
  /^[A-Za-z0-9_@%+=:,./-]+$/.test(text) ? text : `'${text.replaceAll("'", "'\\''")}'`;

/**
 * What installs the unit, run by a shell of root's with the copy, its sum and the unit as its
 * words. The copy is a file of the account's own, so whatever runs as the account could have
 * written another unit there since the setup said the line, one that names no account and so
 * runs as root, or a link to a file only root reads. So nothing is installed from it as it
 * stands: it is read once into a file of root's own, that file is checked against the sum of
 * the unit the setup wrote, which the line carries, and the checked file alone is installed.
 */
const INSTALL =
  'f=$(mktemp /tmp/skillcdn-console.XXXXXXXX) && cat "$1" > "$f" && echo "$2  $f" | shasum -a 256 -c - >/dev/null && install -o root -g wheel -m 644 "$f" "$3"; s=$?; rm -f "$f"; [ "$s" = 0 ] || echo "Nothing was installed: run the setup again, and the line it says then." >&2; exit "$s"';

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
    const line = [
      // The system loads a daemon only from a file that is the administrator's and that nobody
      // else writes: the unit this setup wrote, and nothing the copy came to hold since. First
      // of all, so that a copy that does not check leaves the machine as it was.
      `sudo sh -c ${word(INSTALL)} sh ${word(copy)} ${sum} ${word(unit)}`,
      [
        // The launch agent of the account's own login, where the account was set up with one:
        // it is taken out and its unit removed, so that no login starts a second runner. Each
        // fails where there is nothing to take out, which is nothing to say.
        `{ sudo launchctl bootout gui/${input.uid}/${LAUNCHD_LABEL} 2>/dev/null`,
        `sudo rm -f ${word(agent)}`,
        // A unit is read when it is loaded and never again: the daemon loaded before goes out.
        `sudo launchctl bootout system/${label} 2>/dev/null`,
        `sudo launchctl bootstrap system ${word(unit)}; }`,
      ].join("; "),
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
