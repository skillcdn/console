import { mkdir, mkdtemp, rm, stat, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, posix, win32 } from "node:path";
import process from "node:process";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createSetupMachine,
  type NamedLook,
  namedByPath,
  openInBrowser,
  passingFolders,
  type Ran,
  type ScreenLook,
  screenOf,
  startedBy,
} from "./setup-machine.js";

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

describe("namedByPath", () => {
  /** A machine's files: those that are there, and the links that lead to them. */
  function lookOf(
    searchPath: string | undefined,
    files: readonly string[],
    links: Readonly<Record<string, string>> = {},
    over: Partial<Pick<NamedLook, "paths" | "passing">> = {},
  ): NamedLook {
    return {
      searchPath,
      paths: over.paths ?? posix,
      passing: over.passing ?? [],
      real: (path) => links[path] ?? (files.includes(path) ? path : undefined),
    };
  }
  const VERSIONED = "/Users/mira/.local/node-v24.1.0/bin/node";
  const LINKED = "/Users/mira/.local/node/bin/node";

  it("names a runtime kept behind a link by the link the PATH leads to it through", () => {
    // What the runtime says of itself is the folder of its version, which the next update removes.
    const look = lookOf("/Users/mira/.local/node/bin:/usr/bin:/bin", [VERSIONED], {
      [LINKED]: VERSIONED,
    });
    expect(namedByPath(VERSIONED, look)).toBe(LINKED);
  });

  it("names a runtime behind no link as it is: a system's own package, a folder of the PATH named by the version", () => {
    expect(
      namedByPath("/usr/bin/node", lookOf("/usr/local/bin:/usr/bin:/bin", ["/usr/bin/node"])),
    ).toBe("/usr/bin/node");
    expect(
      namedByPath(VERSIONED, lookOf("/Users/mira/.local/node-v24.1.0/bin:/usr/bin", [VERSIONED])),
    ).toBe(VERSIONED);
  });

  it("names it as it is where no folder of the PATH leads to it", () => {
    // Started by its whole path, with another runtime, or none, on the PATH.
    const other = "/usr/local/bin/node";
    expect(namedByPath(VERSIONED, lookOf("/usr/local/bin:/usr/bin", [VERSIONED, other]))).toBe(
      VERSIONED,
    );
    expect(namedByPath(VERSIONED, lookOf("/usr/bin:/bin", [VERSIONED]))).toBe(VERSIONED);
    expect(namedByPath(VERSIONED, lookOf(undefined, [VERSIONED]))).toBe(VERSIONED);
    expect(namedByPath(VERSIONED, lookOf("", [VERSIONED]))).toBe(VERSIONED);
    // A program that stands in for the runtime and starts it is another file: no name of this one.
    const shim = "/Users/mira/.manager/bin/node";
    expect(
      namedByPath(
        VERSIONED,
        lookOf("/Users/mira/.manager/bin:/usr/bin", [VERSIONED], {
          [shim]: "/Users/mira/.manager/bin/shim",
        }),
      ),
    ).toBe(VERSIONED);
    // A runtime whose own file does not read is named as it said.
    expect(namedByPath(VERSIONED, lookOf("/Users/mira/.local/node/bin", []))).toBe(VERSIONED);
  });

  it("takes the first folder that leads to the running runtime, past one that holds another", () => {
    const look = lookOf(
      "/opt/older/bin:/Users/mira/.local/node/bin:/Users/mira/.local/node-v24.1.0/bin",
      [VERSIONED, "/opt/older/bin/node"],
      { [LINKED]: VERSIONED },
    );
    expect(namedByPath(VERSIONED, look)).toBe(LINKED);
  });

  it("passes over a folder for temporary files, and one said from wherever the command runs", () => {
    // A link of one shell's own, which what manages the versions makes anew for every shell.
    const shell = "/run/user/502/versions/41_7/bin/node";
    const files = [VERSIONED];
    const links = { [shell]: VERSIONED, [LINKED]: VERSIONED, "bin/node": VERSIONED };
    const passing = ["/run/user/502", "/tmp"];
    expect(
      namedByPath(
        VERSIONED,
        lookOf("/run/user/502/versions/41_7/bin:/usr/bin", files, links, { passing }),
      ),
    ).toBe(VERSIONED);
    expect(
      namedByPath(
        VERSIONED,
        lookOf("/run/user/502/versions/41_7/bin:/Users/mira/.local/node/bin", files, links, {
          passing,
        }),
      ),
    ).toBe(LINKED);
    // A folder that only begins as a temporary one does is a folder as any other.
    const beside = "/tmpfiles/bin/node";
    expect(
      namedByPath(VERSIONED, lookOf("/tmpfiles/bin", files, { [beside]: VERSIONED }, { passing })),
    ).toBe(beside);
    expect(namedByPath(VERSIONED, lookOf("bin::.:/usr/bin", files, links))).toBe(VERSIONED);
  });

  it("goes by the system's own spelling on Windows: a link is taken, and the same path in other letters is not", () => {
    const real = String.raw`C:\Users\mira\AppData\Roaming\versions\v24.1.0\node.exe`;
    const linked = String.raw`C:\node\node.exe`;
    expect(
      namedByPath(
        real,
        lookOf(
          String.raw`C:\Windows\system32;C:\node`,
          [real],
          { [linked]: real },
          {
            paths: win32,
          },
        ),
      ),
    ).toBe(linked);
    const plain = String.raw`C:\Program Files\nodejs\node.exe`;
    const lower = String.raw`c:\program files\nodejs\node.exe`;
    expect(
      namedByPath(
        plain,
        lookOf(
          String.raw`c:\program files\nodejs\;C:\Windows`,
          [plain],
          { [lower]: plain },
          {
            paths: win32,
          },
        ),
      ),
    ).toBe(plain);
  });
});

describe("passingFolders", () => {
  it("names what each system keeps for temporary files, whatever this process was given, as it is spelled and as its links lead", () => {
    // A session has a place of its own, and a daemon is told of none: the system's own are named too.
    const mac = passingFolders({
      platform: "darwin",
      home: "/Users/mira",
      env: {},
      temporary: "/tmp/session-7",
      real: (path) => (/^\/(tmp|var)\b/.test(path) ? `/private${path}` : undefined),
    });
    expect(mac).toEqual([
      ...["/tmp/session-7", "/private/tmp/session-7", "/tmp", "/private/tmp"],
      ...["/var/tmp", "/private/var/tmp", "/var/folders", "/private/var/folders"],
    ]);
    const linux = passingFolders({
      platform: "linux",
      home: "/home/mira",
      env: { XDG_RUNTIME_DIR: "/srv/run/mira" },
      temporary: "/tmp",
      real: (path) => path,
    });
    expect(linux).toEqual(["/tmp", "/srv/run/mira", "/var/tmp", "/run/user"]);
    // A name the system shortened leads to the whole one.
    const windows = passingFolders({
      platform: "win32",
      home: String.raw`C:\Users\mira kim`,
      env: { SystemRoot: String.raw`D:\Windows` },
      temporary: String.raw`C:\Users\MIRAKI~1\AppData\Local\Temp`,
      real: (path) => path.replace("MIRAKI~1", "mira kim"),
    });
    expect(windows).toEqual([
      String.raw`C:\Users\MIRAKI~1\AppData\Local\Temp`,
      String.raw`C:\Users\mira kim\AppData\Local\Temp`,
      String.raw`D:\Windows\Temp`,
    ]);
  });
});

describe("startedBy", () => {
  const VERSION = "/home/mira/.local/share/versions/v24.1.0/installation";
  const MAIN = `${VERSION}/lib/node_modules/@skillcdn/console/dist/cli/main.js`;
  /** What npm puts beside a runtime, in the folder of its version, reached through a link as well. */
  const lookOf = (searchPath: string, folder: string, passing: readonly string[]): NamedLook => {
    const leads: Readonly<Record<string, string>> = {
      ...Object.fromEntries(
        [folder, `${VERSION}/bin`].flatMap((at) => [
          [`${at}/node`, `${VERSION}/bin/node`],
          [`${at}/console`, MAIN],
        ]),
      ),
      [MAIN]: MAIN,
      "/usr/local/bin/console": "/usr/local/lib/node_modules/@skillcdn/console/dist/cli/main.js",
      "/run/user/1000/console": "/usr/local/lib/node_modules/@skillcdn/console/dist/cli/main.js",
    };
    return { searchPath, paths: posix, passing, real: (path) => leads[path] };
  };

  it("names the command in the folder its runtime is named in, where that holds it: what one shell was given is gone with it", () => {
    const shell = "/run/user/1000/shells/one/bin";
    const file = `${VERSION}/bin/node`;
    expect(
      startedBy(file, `${shell}/console`, lookOf(`${shell}:/usr/bin`, shell, ["/run/user/1000"])),
    ).toEqual([`${VERSION}/bin/node`, `${VERSION}/bin/console`]);
    // A link that stays is what both are named by, whichever way the shell came to them.
    const stays = "/home/mira/.local/node/bin";
    const look = lookOf(`${stays}:/usr/bin`, stays, []);
    for (const by of [`${stays}/console`, `${VERSION}/bin/console`, MAIN]) {
      expect(startedBy(file, by, look)).toEqual([
        `${stays}/node`,
        by === MAIN ? MAIN : `${stays}/console`,
      ]);
    }
  });

  it("names it as it was started where it stands elsewhere, and never by a file of the name that is another", () => {
    const look = lookOf("/usr/local/bin:/usr/bin", "/nowhere", []);
    const file = `${VERSION}/bin/node`;
    expect(startedBy(file, MAIN, look)).toEqual([file, MAIN]);
    expect(startedBy(file, "/opt/console/dist/cli/main.js", look)[1]).toBe(
      "/opt/console/dist/cli/main.js",
    );
    // Found on the PATH, past the folder of a runtime that holds none.
    for (const by of ["/usr/local/bin/console", "/run/user/1000/console"]) {
      expect(startedBy("/usr/bin/node", by, look)).toEqual([
        "/usr/bin/node",
        "/usr/local/bin/console",
      ]);
    }
  });
});

describe("createSetupMachine", () => {
  const machine = createSetupMachine({}, undefined);
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "console-setup-machine-"));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("writes a file whole in the mode said, its folders made on the way, one that stood there in another too", async () => {
    const path = machine.path(dir, "desks", "mira", "token");
    expect(await machine.exists(path)).toBe(false);
    expect(await machine.read(path)).toBeUndefined();
    expect(await machine.holds(join(dir, "desks"))).toBe(false);
    await machine.write(path, "the first, and longer", 0o644);
    await machine.write(path, "the second", 0o600);
    expect(await machine.exists(path)).toBe(true);
    expect(await machine.read(path)).toBe("the second");
    // A person's own settings, saved with a mark no editor shows.
    await machine.write(path, "\uFEFF{}", 0o600);
    expect(await machine.read(path)).toBe("{}");
    await machine.write(path, "the second", 0o600);
    expect(await machine.holds(join(dir, "desks"))).toBe(true);
    // Windows has no such mode.
    if (process.platform !== "win32") {
      expect((await stat(path)).mode & 0o777).toBe(0o600);
      // With none said it is as it was.
      await machine.write(path, "the third");
      expect((await stat(path)).mode & 0o777).toBe(0o600);
    }
    await mkdir(join(dir, "empty"));
    expect(await machine.holds(join(dir, "empty"))).toBe(false);
  });

  // A link to a file is made on Windows by an administrator alone.
  it.skipIf(process.platform === "win32")(
    "says of each thing in a folder what it is, and of a link whether it leads to a folder",
    async () => {
      const at = join(dir, "linked");
      await mkdir(join(at, "folder"), { recursive: true });
      await machine.write(join(at, "file"), "", 0o600);
      for (const [name, to] of [
        ["to-folder", "folder"],
        ["to-file", "file"],
        ["to-nothing", "gone"],
      ] as const) {
        await symlink(to, join(at, name));
      }
      const held = [...((await machine.list(at)) ?? [])].sort((one, other) =>
        one.name.localeCompare(other.name),
      );
      expect(held).toEqual([
        { name: "file", is: "file" },
        { name: "folder", is: "folder" },
        { name: "to-file", is: "link", toFolder: false },
        { name: "to-folder", is: "link", toFolder: true },
        { name: "to-nothing", is: "link", toFolder: false },
      ]);
      expect(await machine.list(join(at, "gone"))).toBeUndefined();
    },
  );

  it("runs a program through no shell, with what is added to its environment, and keeps the end of what it says", async () => {
    const says =
      "process.stdout.write('x'.repeat(40000) + process.env.CONSOLE_ADDED + process.argv[1])";
    const ran = await machine.run(process.execPath, ["-e", says, " $(echo no) & echo no"], {
      env: { CONSOLE_ADDED: "added" },
    });
    expect(ran).toMatchObject({ code: 0, err: "" });
    expect(ran.out).toMatch(/xadded \$\(echo no\) & echo no$/);
    expect(ran.out).toHaveLength(16 * 1024);
    const failed = "process.stderr.write('no such thing'); process.exitCode = 3";
    expect(await machine.run(process.execPath, ["-e", failed])).toEqual({
      code: 3,
      out: "",
      err: "no such thing",
    });
  });

  it("answers for a program that is not there as for one that did not run", async () => {
    expect(await machine.run("console-has-no-such-program", [])).toEqual({
      code: null,
      out: "",
      err: expect.stringContaining("ENOENT"),
    });
  });
});
