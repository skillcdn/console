import { describe, expect, it } from "vitest";
import { ownRunnerModules } from "../runner/modules.js";
import { servicePath } from "./service-path.js";
import type { SetupMachine } from "./setup-machine.js";

// The PATH a setup writes into the runner's service (ADR-0335), by the folders alone: what is
// kept, what comes in and where, and what is left out. The setup's own tests hold that each
// service is written it.

/** A machine by its PATH: the files that are there, and where its links lead. */
function machineOf(
  platform: "darwin" | "linux" | "win32",
  searchPath: string | undefined,
  over: {
    readonly there?: readonly string[];
    readonly links?: Readonly<Record<string, string>>;
  } = {},
): SetupMachine {
  const windows = platform === "win32";
  const unused = () => {
    throw new Error("the PATH takes nothing of this");
  };
  return {
    platform,
    user: "mira",
    home: windows ? String.raw`C:\Users\mira` : platform === "linux" ? "/home/mira" : "/Users/mira",
    uid: 502,
    self: undefined,
    searchPath,
    passing: windows
      ? [String.raw`C:\Users\mira\AppData\Local\Temp`]
      : ["/tmp", "/private/tmp", "/run/user"],
    real: (path) => over.links?.[path] ?? path,
    exists: async (path) => over.there?.includes(path) === true,
    path: unused,
    read: unused,
    holds: unused,
    write: unused,
    run: unused,
    open: unused,
  };
}

describe("the PATH in a file of each service", () => {
  it("is read back as it was written, whatever a folder is called", () => {
    // Signs that end a word of XML, of a unit or of a shell, or are a variable to one.
    const curled = String.fromCodePoint(0x2018, 0x2019, 0x201a, 0x201b);
    const korean = String.fromCodePoint(0xb3c4, 0xad6c);
    const name = `it's ${curled}${curled} &amp; <b> $HOME $env:PATH %PATH% %% (${korean})`;
    const { services: modules } = ownRunnerModules({ user: "mira" });
    const services = modules.names().flatMap((one) => modules.get(one) ?? []);
    expect(services.map((one) => one.name).sort()).toEqual([
      ...["launchd", "launchd-daemon", "systemd-user", "task-scheduler"],
    ]);
    for (const service of services) {
      const windows = service.platforms.includes("win32");
      for (const path of windows
        ? [String.raw`C:\Program Files\nodejs`, String.raw`%USERPROFILE%\bin;C:\${name}\;D:\100%`]
        : ["/usr/bin", String.raw`/usr/bin:/opt/${name} "\n" \/bin:/opt/100%`]) {
        const plan = service.plan({
          desk: windows ? String.raw`C:\Users\mira\desk` : "/home/mira/desk",
          home: windows ? String.raw`C:\Users\mira` : "/home/mira",
          uid: 502,
          user: "mira",
          program: ["node", "main.js", "$env:PATH = 'no'"],
          path,
        });
        const files = "problem" in plan ? [] : plan.files;
        expect(
          files.map((file) => service.pathIn?.(file.text)),
          service.name,
        ).toEqual([path]);
      }
      // A file that says none, one of another kind and one cut in the middle hold none.
      for (const text of ["", "<plist></plist>", "Environment=HOME=/x", "$env:PATH = 'C:"]) {
        expect(service.pathIn?.(text), service.name).toBeUndefined();
      }
    }
    // As someone who changed the unit by hand may have written it.
    const unit = services.find((one) => one.name === "systemd-user");
    expect(unit?.pathIn?.("[Service]\nEnvironment=PATH=/usr/bin:/bin\n")).toBe("/usr/bin:/bin");
  });
});

describe("the PATH of the runner's service", () => {
  it("is the command's own where the service has none, each folder once", async () => {
    const machine = machineOf("linux", "/usr/local/bin:/usr/bin::/usr/bin/:/bin");
    expect(await servicePath(machine, undefined)).toEqual({
      path: "/usr/local/bin:/usr/bin:/bin",
      left: [],
    });
    expect(await servicePath(machineOf("linux", undefined), undefined)).toEqual({
      path: undefined,
      left: [],
    });
    expect((await servicePath(machineOf("linux", undefined), "/usr/bin:/bin")).path).toBe(
      "/usr/bin:/bin",
    );
  });

  it("keeps the folders the service has, in their order, whatever the PATH now has or lacks", async () => {
    const kept = "/Users/mira/.local/bin:/usr/local/bin:/usr/bin:/bin";
    for (const now of [
      "/usr/bin:/bin",
      "/bin:/usr/bin:/usr/local/bin:/Users/mira/.local/bin",
      "",
    ]) {
      expect((await servicePath(machineOf("darwin", now), kept)).path).toBe(kept);
    }
  });

  it("takes a folder that is new where it stands in the PATH now: one put in front is found first", async () => {
    // The folder of a newer runtime, in front as the older one was: the older stays behind it.
    const newer = machineOf("darwin", "/Users/mira/v24/bin:/usr/bin:/opt/tools:/bin:/opt/last");
    const { path } = await servicePath(newer, "/Users/mira/v22/bin:/usr/bin:/bin");
    expect(path).toBe("/Users/mira/v24/bin:/Users/mira/v22/bin:/usr/bin:/opt/tools:/bin:/opt/last");
    // And from then on nothing is new, from there or from the session the runner starts.
    expect((await servicePath(newer, path)).path).toBe(path);
    expect((await servicePath(machineOf("darwin", `/usr/bin:${path}`), path)).path).toBe(path);
  });

  it("leaves out what does not last, in the file as in the PATH: temporary folders, a product's own, and what a package puts there", async () => {
    const goes = [
      "/tmp/claude-501/bin",
      "/Users/mira/.claude/rm-guard/3f9a",
      "/Users/mira/.claude/plugins/cache/acme/tools/1.0.0/bin",
      "/Users/mira/.codex/tmp/arg0-macos/codex-arg0Xy12",
      "/Users/mira/v24/lib/node_modules/@openai/codex/node_modules/@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/codex-path",
      "/Users/mira/v24/lib/node_modules/npm/node_modules/@npmcli/run-script/lib/node-gyp-bin",
    ];
    const lasts = [
      "/Users/mira/.claude-tools/bin",
      "/Users/mira/tools/node_modules/.bin",
      "/tmpfiles/bin",
      "/usr/bin",
    ];
    const all = [...goes, ...lasts].join(":");
    expect(await servicePath(machineOf("darwin", all), undefined)).toEqual({
      path: lasts.join(":"),
      left: goes,
    });
    expect(await servicePath(machineOf("darwin", "/usr/bin"), all)).toEqual({
      path: lasts.join(":"),
      left: goes,
    });
  });

  it("never leaves out where a product's program is found, and names a link for one shell by what it leads to", async () => {
    // Claude Code in its own folder, Codex named by the folder of its package on Windows.
    const own = "/home/mira/.claude/local";
    expect(
      await servicePath(machineOf("linux", `${own}:/usr/bin`, { there: [`${own}/claude`] }), ""),
    ).toEqual({ path: `${own}:/usr/bin`, left: [] });
    const vendor = String.raw`C:\npm\node_modules\@openai\codex\vendor\codex`;
    expect(
      await servicePath(
        machineOf("win32", vendor, { there: [String.raw`${vendor}\codex.exe`] }),
        "",
      ),
    ).toEqual({ path: vendor, left: [] });
    // What manages the runtime's versions links them anew for every shell: the next shell's link
    // is the same folder, and adds none.
    const lasting = "/home/mira/.local/share/versions/v24/bin";
    const link = (shell: string) => `/run/user/1000/shells/${shell}/bin`;
    const shell = (id: string) =>
      machineOf("linux", `${link(id)}:/usr/bin`, { links: { [link(id)]: lasting } });
    const first = await servicePath(shell("41_7"), undefined);
    expect(first).toEqual({ path: `${lasting}:/usr/bin`, left: [] });
    expect(await servicePath(shell("52_9"), first.path)).toEqual(first);
  });

  it("reads a PATH of Windows as the system does: its delimiter, a letter's case and a last backslash", async () => {
    const kept = String.raw`C:\Program Files\nodejs\;C:\Windows\system32`;
    const now = [
      String.raw`C:\Users\mira\AppData\Local\Temp\claude\bin`,
      String.raw`c:\users\MIRA\.claude\rm-guard\3f9a`,
      String.raw`c:\program files\nodejs`,
      String.raw`D:\tools`,
      String.raw`C:\WINDOWS\System32`,
    ];
    expect(await servicePath(machineOf("win32", now.join(";")), kept)).toEqual({
      path: String.raw`C:\Program Files\nodejs\;D:\tools;C:\Windows\system32`,
      left: now.slice(0, 2),
    });
  });
});
