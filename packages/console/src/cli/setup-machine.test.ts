import { describe, expect, it } from "vitest";
import { openInBrowser, type Ran, type ScreenLook, screenOf } from "./setup-machine.js";

/** A machine that answers each program from a table, and keeps what was run. */
function machineOf(
  platform: string,
  user: string,
  answers: Readonly<Record<string, Ran>>,
): ScreenLook & { readonly ran: string[][] } {
  const ran: string[][] = [];
  return {
    platform,
    user,
    ran,
    run: async (command, args) => {
      ran.push([command, ...args]);
      return answers[command] ?? { code: null, out: "", err: "did not start" };
    },
  };
}

const ok = (out = ""): Ran => ({ code: 0, out, err: "" });

describe("screenOf", () => {
  it("is the account's own where the account owns the Mac's console", async () => {
    const machine = machineOf("darwin", "mira", { stat: ok("mira\n") });
    expect(await screenOf(machine)).toBe("own");
    expect(machine.ran).toEqual([["stat", "-f", "%Su", "/dev/console"]]);
  });

  it("is none where nobody is logged in at the screen, or another account is", async () => {
    expect(await screenOf(machineOf("darwin", "mira", { stat: ok("root\n") }))).toBe("none");
    expect(await screenOf(machineOf("darwin", "mira", { stat: ok("admin\n") }))).toBe("none");
  });

  it("says nothing where the look fails, answers nothing, or the account has no name", async () => {
    const failed: Ran = { code: 1, out: "", err: "stat: /dev/console: No such file or directory" };
    expect(await screenOf(machineOf("darwin", "mira", { stat: failed }))).toBe("unknown");
    expect(await screenOf(machineOf("darwin", "mira", { stat: ok("  \n") }))).toBe("unknown");
    expect(await screenOf(machineOf("darwin", "mira", {}))).toBe("unknown");
    const nameless = machineOf("darwin", "unknown", { stat: ok("unknown\n") });
    expect(await screenOf(nameless)).toBe("unknown");
    expect(nameless.ran).toEqual([]);
  });

  it("looks at no other system", async () => {
    for (const platform of ["linux", "win32"]) {
      const machine = machineOf(platform, "mira", { stat: ok("root\n") });
      expect(await screenOf(machine)).toBe("unknown");
      expect(machine.ran).toEqual([]);
    }
  });
});

describe("openInBrowser", () => {
  const URL = "https://console.acme.example/connect?code=ABCD-EFGH";

  it("opens the page on a Mac whose screen is the account's", async () => {
    const machine = machineOf("darwin", "mira", { stat: ok("mira\n"), open: ok() });
    expect(await openInBrowser(machine, URL)).toBe(true);
    expect(machine.ran.at(-1)).toEqual(["open", URL]);
  });

  it("runs nothing and says no on a Mac whose screen is not the account's: a daemon's `open` ends with 0 and opens nothing", async () => {
    const machine = machineOf("darwin", "mira", { stat: ok("root\n"), open: ok() });
    expect(await openInBrowser(machine, URL)).toBe(false);
    expect(machine.ran).toEqual([["stat", "-f", "%Su", "/dev/console"]]);
  });

  it("believes the program's own end where the look says nothing", async () => {
    const blind = machineOf("darwin", "mira", { open: ok() });
    expect(await openInBrowser(blind, URL)).toBe(true);
    const refused = machineOf("darwin", "mira", {
      open: { code: 1, out: "", err: "Launch failed" },
    });
    expect(await openInBrowser(refused, URL)).toBe(false);
  });

  it("leaves Linux and Windows as they were", async () => {
    const linux = machineOf("linux", "mira", { "xdg-open": ok() });
    expect(await openInBrowser(linux, URL)).toBe(true);
    expect(linux.ran).toEqual([["xdg-open", URL]]);
    const windows = machineOf("win32", "mira", { rundll32: ok() });
    expect(await openInBrowser(windows, URL)).toBe(true);
    expect(windows.ran).toEqual([["rundll32", "url.dll,FileProtocolHandler", URL]]);
    const none = machineOf("linux", "mira", {});
    expect(await openInBrowser(none, URL)).toBe(false);
  });

  it("opens nothing on a system it knows no opener for", async () => {
    const machine = machineOf("freebsd", "mira", {});
    expect(await openInBrowser(machine, URL)).toBe(false);
    expect(machine.ran).toEqual([]);
  });
});
