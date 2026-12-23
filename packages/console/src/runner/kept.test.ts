import { describe, expect, it } from "vitest";
import { keptBy } from "./kept.js";
import { LAUNCHD_LABEL, launchd } from "./launchd.js";
import { launchdDaemon, launchdDaemonLabel } from "./launchd-daemon.js";
import { LINGER_FOLDER, SYSTEMD_UNIT, systemdUser } from "./systemd-user.js";
import { taskScheduler } from "./task-scheduler.js";
import { KEEPER_VARIABLE, type KeeperLook, type Service } from "./types.js";

const SERVICES: readonly Service[] = [launchd, launchdDaemon, systemdUser, taskScheduler];

/** What a process sees of itself, with the files named there and no other. */
function look(
  seen: Partial<Omit<KeeperLook, "exists">> & { readonly files?: readonly string[] },
): KeeperLook {
  const files = new Set(seen.files ?? []);
  return {
    env: seen.env ?? {},
    parent: seen.parent ?? 4321,
    user: seen.user ?? "mira",
    home: seen.home ?? "/Users/mira",
    exists: async (path) => files.has(path),
  };
}

/** What a process sees that the account's own systemd started. */
const STARTED = { env: { INVOCATION_ID: "5f0c", MANAGERPID: "812" }, parent: 812 };

describe("what keeps a runner, as the runner finds it of itself", () => {
  it("a launch agent of the account's login is known by the name the launcher hands it, and ends with that login", async () => {
    const kept = await keptBy(
      SERVICES,
      "darwin",
      look({ env: { XPC_SERVICE_NAME: LAUNCHD_LABEL }, parent: 1 }),
    );
    expect(kept).toEqual({ by: "launchd", login: true });
  });

  it("a daemon of the machine's is known by its own label, and outlives every login", async () => {
    const kept = await keptBy(
      SERVICES,
      "darwin",
      look({ env: { XPC_SERVICE_NAME: launchdDaemonLabel("mira") }, parent: 1 }),
    );
    expect(kept).toEqual({ by: "launchd-daemon", login: false });
  });

  it("where the launcher hands no name, its own child is known by the unit that is there", async () => {
    const agent = `/Users/mira/Library/LaunchAgents/${LAUNCHD_LABEL}.plist`;
    const daemon = `/Library/LaunchDaemons/${launchdDaemonLabel("mira")}.plist`;
    expect(await keptBy(SERVICES, "darwin", look({ parent: 1, files: [agent] }))).toEqual({
      by: "launchd",
      login: true,
    });
    expect(await keptBy(SERVICES, "darwin", look({ parent: 1, files: [daemon] }))).toEqual({
      by: "launchd-daemon",
      login: false,
    });
    // The one written only where it is named is asked first: it is what the account moved to.
    expect(await keptBy(SERVICES, "darwin", look({ parent: 1, files: [agent, daemon] }))).toEqual({
      by: "launchd-daemon",
      login: false,
    });
  });

  it("a runner started by hand on a Mac is kept by no service, whatever units are there", async () => {
    const agent = `/Users/mira/Library/LaunchAgents/${LAUNCHD_LABEL}.plist`;
    // In a terminal the launcher's name is another's, or the nought it hands a shell.
    for (const named of ["0", "application.com.example.terminal.1234"]) {
      expect(
        await keptBy(
          SERVICES,
          "darwin",
          look({ env: { XPC_SERVICE_NAME: named }, parent: 1, files: [agent] }),
        ),
      ).toEqual({ by: null, login: null });
    }
    // Nor in a shell of the agent whose runner a unit keeps, which is handed the unit's name on.
    for (const env of [{}, { XPC_SERVICE_NAME: LAUNCHD_LABEL }]) {
      expect(await keptBy(SERVICES, "darwin", look({ env, parent: 812, files: [agent] }))).toEqual({
        by: null,
        login: null,
      });
    }
  });

  it("another account's daemon is not this account's", async () => {
    const kept = await keptBy(
      SERVICES,
      "darwin",
      look({ env: { XPC_SERVICE_NAME: launchdDaemonLabel("noor") }, parent: 1 }),
    );
    expect(kept).toEqual({ by: null, login: null });
  });

  it("a unit of the account's own systemd ends with the account's sessions unless lingering is on", async () => {
    const unit = `/home/mira/.config/systemd/user/${SYSTEMD_UNIT}`;
    const seen = { ...STARTED, home: "/home/mira" };
    expect(await keptBy(SERVICES, "linux", look({ ...seen, files: [unit] }))).toEqual({
      by: "systemd-user",
      login: true,
    });
    expect(
      await keptBy(SERVICES, "linux", look({ ...seen, files: [unit, `${LINGER_FOLDER}/mira`] })),
    ).toEqual({ by: "systemd-user", login: false });
  });

  it("on Linux a runner no systemd started, or one whose unit is not there, is kept by no service", async () => {
    const files = [`/home/mira/.config/systemd/user/${SYSTEMD_UNIT}`];
    for (const seen of [
      { files },
      // Typed in a terminal the account's systemd started, or in a shell of the agent whose
      // runner it keeps: both are handed what the system said to what it started itself.
      { ...STARTED, parent: 4321, files },
      { ...STARTED, files: [] },
    ]) {
      expect(await keptBy(SERVICES, "linux", look({ ...seen, home: "/home/mira" }))).toEqual({
        by: null,
        login: null,
      });
    }
  });

  it("an account whose name is no file's name says nothing of lingering", async () => {
    const unit = `/home/odd/.config/systemd/user/${SYSTEMD_UNIT}`;
    const kept = await keptBy(
      SERVICES,
      "linux",
      look({ ...STARTED, home: "/home/odd", user: "../odd", files: [unit] }),
    );
    expect(kept).toEqual({ by: "systemd-user", login: null });
  });

  it("a scheduled task's runner is told its keeper, and runs in the account's logon alone", async () => {
    const env = { [KEEPER_VARIABLE]: "7312" };
    expect(await keptBy(SERVICES, "win32", look({ env, parent: 7312 }))).toEqual({
      by: "task-scheduler",
      login: true,
    });
    // By hand, in a shell of the agent whose runner the task keeps among them.
    for (const seen of [{}, { env }]) {
      expect(await keptBy(SERVICES, "win32", look(seen))).toEqual({ by: null, login: null });
    }
  });

  it("says nothing where a service of the platform cannot tell", async () => {
    const mute: Service = {
      name: "own-keeper",
      platforms: ["linux"],
      plan: () => ({ problem: "not written here" }),
    };
    expect(await keptBy([...SERVICES, mute], "linux", look({}))).toBeUndefined();
    // One that can tell still says so, whatever the mute one keeps.
    const unit = `/home/mira/.config/systemd/user/${SYSTEMD_UNIT}`;
    expect(
      await keptBy(
        [...SERVICES, mute],
        "linux",
        look({ ...STARTED, home: "/home/mira", files: [unit] }),
      ),
    ).toEqual({ by: "systemd-user", login: true });
  });

  it("a platform with no service has a runner kept by none, and a look that fails says nothing of its service", async () => {
    expect(await keptBy(SERVICES, "freebsd", look({}))).toEqual({ by: null, login: null });
    const failing: KeeperLook = {
      ...look({ parent: 1 }),
      exists: async () => {
        throw new Error("no such look");
      },
    };
    expect(await keptBy(SERVICES, "darwin", failing)).toEqual({ by: null, login: null });
  });
});
