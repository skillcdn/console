import { win32 } from "node:path";
import { describe, expect, it } from "vitest";
import { ownRunnerModules } from "../runner/modules.js";
import { systemdUser } from "../runner/systemd-user.js";
import { servicePath, serviceProgram, serviceRuntime, shortened } from "./service-path.js";
import type { SetupMachine } from "./setup-machine.js";

// The PATH a setup writes into the runner's service (ADR-0335), by the folders alone: what is
// kept, what comes in and where, and what is left out. The setup's own tests hold that each
// service is written it.

/** A machine by its PATH: the files that are there, the folders that are not, and where its links lead. */
function machineOf(
  platform: "darwin" | "linux" | "win32",
  searchPath: string | undefined,
  over: {
    readonly there?: readonly string[];
    readonly gone?: readonly string[];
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
    real: (path) => (over.gone?.includes(path) === true ? undefined : (over.links?.[path] ?? path)),
    // A folder is there unless the test says otherwise; a program where it says so.
    exists: async (path) =>
      /[\\/](?:claude|codex|console)(?:\.exe|\.cmd)?$/.test(path)
        ? over.there?.includes(path) === true
        : over.gone?.includes(path) !== true,
    path: unused,
    read: unused,
    list: async () => undefined,
    holds: unused,
    write: unused,
    run: unused,
    open: unused,
  };
}

const HOME = "/home/mira";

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
          files.map((file) => service.pathIn?.(file.text, HOME)),
          service.name,
        ).toEqual([path]);
      }
      // A file that says none holds none, and one cut in the middle one that is not read.
      for (const text of ["", "<plist></plist>", "Environment=HOME=/x"]) {
        expect(service.pathIn?.(text, HOME), service.name).toBeUndefined();
      }
      const cut = {
        launchd: "<key>PATH</key><string>/usr",
        "launchd-daemon": "<key>PATH</key><string>/usr",
        "systemd-user": '[Service]\nEnvironment="PATH=/usr',
        "task-scheduler": "; $env:PATH = 'C:",
      };
      expect(
        service.pathIn?.(cut[service.name as keyof typeof cut], HOME),
        service.name,
      ).toBeNull();
    }
  });

  it("is read of a unit changed by hand as systemd reads it, and not at all where that is not known", () => {
    const pathIn = (...lines: readonly string[]) =>
      systemdUser.pathIn?.(["[Unit]", ...lines, ""].join("\n"), HOME);
    const BIN = "/usr/bin:/bin";
    for (const [lines, path] of [
      [["Environment=PATH=/usr/bin:/bin"], BIN],
      [["Environment = 'PATH=/usr/bin:/bin' "], BIN],
      // The word for the home folder, which is the one most written by hand, and a sign said twice.
      [["Environment=PATH=%h/.local/bin:/usr/bin"], `${HOME}/.local/bin:/usr/bin`],
      [['Environment="PATH=%h/a b:/opt/100%%"'], `${HOME}/a b:/opt/100%`],
      // Several variables on a line, the last PATH of several, and an empty line that takes back
      // what was said before it.
      [['Environment=LANG=C "PATH=/usr/bin:/bin" EDITOR=vi'], BIN],
      [["Environment=PATH=/old", "Environment=PATH=/new PATH=/usr/bin:/bin"], BIN],
      [["Environment=PATH=/old", "Environment="], undefined],
      [["Environment=PATH=/old", "Environment=", "Environment=PATH=/usr/bin:/bin"], BIN],
      // A line that goes on in the next, past a remark, and one that is a remark itself.
      [["Environment=LANG=C \\", "# the account's own", "  PATH=/usr/bin:/bin"], BIN],
      [["Environment=PATH=/usr/bin:/bin", "# Environment=PATH=/old \\", "Restart=always"], BIN],
      // Two backslashes at the end of a line are one of the value's: the next line is its own.
      [
        ["Environment=PATH=/usr/bin:/bin", "ExecStartPre=/bin/echo \\\\", "Environment=PATH=/new"],
        "/new",
      ],
      // Quotes within a word, as many write it by hand: they hold what is between them.
      [['Environment=PATH="/usr/bin:/bin"'], BIN],
      [["Environment=PATH='/a b':/usr/bin LANG=C"], "/a b:/usr/bin"],
      // What the reading does not know: another of systemd's words, a sign spelled by its
      // number, a quote left open.
      [["Environment=PATH=%t/bin:/usr/bin"], null],
      [["Environment=PATH=/opt/100%:/usr/bin"], null],
      [["Environment=PATH=/usr/bin", String.raw`Environment="PATH=/a\x20b:/usr/bin"`], null],
      [["Environment=PATH=/usr/bin", 'Environment="PATH=/a b:/usr/bin'], null],
      // Another variable that ends so, and a line that is not read and says no PATH.
      [["Environment=GOPATH=/go XPATH=/x"], undefined],
      [["Environment=PATH=/usr/bin:/bin", String.raw`Environment="GOPATH=/a\x20b"`], BIN],
    ] as const) {
      expect(pathIn("[Service]", ...lines), lines.join(" | ")).toBe(path);
    }
    // The environment of a service is said in its own section.
    expect(pathIn("Environment=PATH=/usr/bin", "[Service]", "Restart=always")).toBeUndefined();
  });
});

describe("the PATH of the runner's service", () => {
  it("is the command's own where the service has none, each folder once", async () => {
    const machine = machineOf("linux", "/usr/local/bin:/usr/bin::/usr/bin/:/bin");
    expect(await servicePath(machine, undefined)).toMatchObject({
      path: "/usr/local/bin:/usr/bin:/bin",
      left: [],
    });
    expect(await servicePath(machineOf("linux", undefined), undefined)).toMatchObject({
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
      // Of a project and of what a package run once was put in: its programs come and go with it.
      "/Users/mira/tools/node_modules/.bin",
      "/Users/mira/.npm/_npx/9f1c/node_modules/.bin",
    ];
    const lasts = ["/Users/mira/.claude-tools/bin", "/tmpfiles/bin", "/usr/bin"];
    const all = [...goes, ...lasts].join(":");
    expect(await servicePath(machineOf("darwin", all), undefined)).toMatchObject({
      path: lasts.join(":"),
      left: goes,
    });
    expect(await servicePath(machineOf("darwin", "/usr/bin"), all)).toMatchObject({
      path: lasts.join(":"),
      left: goes,
    });
  });

  it("never leaves out where a product's program is found, and names a link for one shell by what it leads to", async () => {
    // Claude Code in its own folder, Codex named by the folder of its package on Windows.
    const own = "/home/mira/.claude/local";
    expect(
      await servicePath(
        machineOf("linux", `${own}:/usr/bin`, { there: [`${own}/claude`] }),
        undefined,
      ),
    ).toMatchObject({ path: `${own}:/usr/bin`, left: [] });
    const vendor = String.raw`C:\npm\node_modules\@openai\codex\vendor\codex`;
    // As a program, and as the script npm makes of one there.
    for (const program of ["codex.exe", "claude.cmd"]) {
      expect(
        await servicePath(
          machineOf("win32", vendor, { there: [`${vendor}\\${program}`] }),
          undefined,
        ),
        program,
      ).toMatchObject({ path: vendor, left: [] });
    }
    // Any account of a Windows machine may make a folder at a drive's root, and put a program of
    // that name into it.
    for (const root of [String.raw`C:\node_modules\.bin`, String.raw`d:\node_modules\.bin`]) {
      const there = ["claude.exe", "console.cmd"].map((program) => `${root}\\${program}`);
      expect(
        await servicePath(machineOf("win32", `${root};C:\\tools`, { there }), root),
        root,
      ).toMatchObject({ path: "C:\\tools", left: [root] });
    }
    // What manages the runtime's versions links them anew for every shell: the next shell's link
    // is the same folder, and adds none.
    const lasting = "/home/mira/.local/share/versions/v24/bin";
    const link = (shell: string) => `/run/user/1000/shells/${shell}/bin`;
    const shell = (id: string) =>
      machineOf("linux", `${link(id)}:/usr/bin`, { links: { [link(id)]: lasting } });
    const first = await servicePath(shell("41_7"), undefined);
    expect(first).toMatchObject({ path: `${lasting}:/usr/bin`, left: [] });
    expect(await servicePath(shell("52_9"), first.path)).toEqual(first);
  });

  it("keeps where this command itself is installed in a project, by which the agent finds it", async () => {
    const own = "/home/mira/tools/node_modules/.bin";
    const once = "/home/mira/.npm/_npx/9f1c/node_modules/.bin";
    const path = `${own}:/usr/bin`;
    const machine = machineOf("linux", path, { there: [`${own}/console`] });
    for (const kept of [undefined, path, "/usr/bin"]) {
      expect(await servicePath(machine, kept), kept).toMatchObject({ path, left: [] });
    }
    const windows = String.raw`C:\tools\node_modules\.bin`;
    expect(
      await servicePath(
        machineOf("win32", windows, { there: [`${windows}\\console.cmd`] }),
        undefined,
      ),
    ).toMatchObject({ path: windows, left: [] });
    // Fetched for one run, it is gone after it, and would stand before the one that is installed.
    expect(
      await servicePath(
        machineOf("linux", `${once}:/usr/bin`, { there: [`${once}/console`] }),
        undefined,
      ),
    ).toMatchObject({ path: "/usr/bin", left: [once] });
  });

  it("takes in the link that stays where the service has the folder of a version, once, and says which folder it has by another name", async () => {
    const version = "/home/mira/.local/node-v24.1.0/bin";
    const link = "/home/mira/.local/node/bin";
    const links = { [link]: version };
    const now = machineOf("linux", `${link}:/usr/bin:/bin`, { links });
    const first = await servicePath(now, `${version}:/usr/bin:/bin`);
    expect(first).toMatchObject({
      path: `${link}:${version}:/usr/bin:/bin`,
      added: [link],
      doubled: [],
    });
    // Nothing is new after it, in the login and once the link leads to the next version.
    expect(await servicePath(now, first.path)).toMatchObject({ path: first.path, added: [] });
    const next = machineOf("linux", `${link}:/usr/bin:/bin`, {
      links: { [link]: "/home/mira/.local/node-v26.0.0/bin" },
      gone: [version],
    });
    expect(await servicePath(next, first.path)).toMatchObject({ path: first.path, added: [] });
    // A link anew for every shell beside such a folder: the first comes in, and no other.
    const shells = Array.from(
      { length: 10 },
      (_, id) => `/home/mira/.local/state/shells/${id}/bin`,
    );
    let path: string | undefined = `${version}:/usr/bin`;
    for (const shell of shells) {
      const all = Object.fromEntries([...shells, link].map((one) => [one, version]));
      const machine = machineOf("linux", `${shell}:/usr/bin`, { links: all });
      const looked = await servicePath(machine, path);
      path = looked.path;
      expect(path).toBe(`${shells[0]}:${version}:/usr/bin`);
      expect(looked.doubled).toEqual(shell === shells[0] ? [] : [{ folder: shell, as: shells[0] }]);
      // Which of two links stays is not known by their names: the one kept out is said.
      const lasting = await servicePath({ ...machine, searchPath: `${link}:/usr/bin` }, path);
      expect(lasting).toMatchObject({ path, doubled: [{ folder: link, as: shells[0] }] });
    }
  });

  it("tells the link that stays from the folder of a version in a home that is itself reached through a link", async () => {
    // As some systems have it: `/home` leads to `/var/home`, and every folder of the home with it.
    const version = "/home/mira/.local/node-v24.1.0/bin";
    const link = "/home/mira/.local/node/bin";
    const shells = ["/home/mira/.local/state/1/bin", "/home/mira/.local/state/2/bin"] as const;
    const real = `/var${version}`;
    const links = {
      [HOME]: `/var${HOME}`,
      ...Object.fromEntries([version, link, ...shells].map((folder) => [folder, real])),
      ...Object.fromEntries([version, link].map((folder) => [`${folder}/node`, `${real}/node`])),
    };
    const now = machineOf("linux", `/usr/bin:${link}`, { links });
    const first = await servicePath(now, `${version}:/usr/bin`);
    const path = `${version}:/usr/bin:${link}`;
    expect(first).toMatchObject({ path, added: [link], doubled: [] });
    expect(await servicePath(now, path)).toMatchObject({ path, added: [], doubled: [] });
    // The runtime is named by the link there too, though the folder of the version stands before it.
    expect(serviceRuntime(now, `${link}/node`, path)).toBe(`${link}/node`);
    // A link of the service's own is one there as anywhere: that of the next shell adds nothing.
    const next = machineOf("linux", `${shells[1]}:/usr/bin`, { links });
    expect(await servicePath(next, `${shells[0]}:/usr/bin`)).toMatchObject({
      path: `${shells[0]}:/usr/bin`,
      added: [],
      doubled: [{ folder: shells[1], as: shells[0] }],
    });
  });

  it("leaves out a folder that is no whole path, which is another wherever a service is started", async () => {
    const bare = ["node_modules/.bin", "./bin", ".", "~/bin"];
    const whole = { path: "/usr/bin:/bin", relative: bare };
    const all = ["/usr/bin", ...bare, "/bin"].join(":");
    expect(await servicePath(machineOf("linux", all), undefined)).toMatchObject(whole);
    expect(await servicePath(machineOf("linux", all), "/usr/bin:/bin")).toMatchObject(whole);
    expect(await servicePath(machineOf("linux", "/usr/bin"), all)).toMatchObject(whole);
    expect(
      await servicePath(machineOf("win32", String.raw`bin;C:\tools;D:here`), undefined),
    ).toMatchObject({ path: String.raw`C:\tools`, relative: ["bin", "D:here"] });
  });

  it("is made short enough by the folders that are not there, those behind first, and by no more of them than it takes", async () => {
    const machine = machineOf("linux", undefined, { gone: ["/dead/2", "/dead/1", "/dead/0"] });
    const path = "/new:/dead/2:/usr/bin:/dead/1:/dead/0:/bin";
    const upTo = (length: number) => (one: string) => one.length <= length;
    expect(await shortened(machine, path, upTo(path.length - 10))).toEqual({
      path: "/new:/dead/2:/usr/bin:/bin",
      gone: ["/dead/0", "/dead/1"],
    });
    expect(await shortened(machine, path, upTo(5))).toBeUndefined();
  });

  it("adds no folder that leads where one that is there leads, a link for each shell say, whatever it is called", async () => {
    // Made for every shell in the account's home, which is no folder for temporary files.
    const version = "/Users/mira/.local/share/fnm/node-versions/v24.11.0/installation/bin";
    const link = (id: string) => `/Users/mira/.local/state/fnm_multishells/${id}/bin`;
    const links = Object.fromEntries(["1_1", "2_2", "3_3"].map((id) => [link(id), version]));
    const shell = (id: string, more: Parameters<typeof machineOf>[2] = {}) =>
      machineOf("darwin", `${link(id)}:/opt/tools:/usr/bin`, { links, ...more });
    const first = await servicePath(shell("1_1"), undefined);
    expect(first).toMatchObject({ path: `${link("1_1")}:/opt/tools:/usr/bin`, left: [] });
    for (const id of ["2_2", "3_3"]) {
      expect(await servicePath(shell(id), first.path)).toMatchObject({
        path: first.path,
        left: [],
      });
    }
    // What is new still comes in where it stands, behind the folder that is there by another name.
    const more = machineOf("darwin", `${link("2_2")}:/opt/new:/usr/bin`, { links });
    expect((await servicePath(more, first.path)).path).toBe(
      `${link("1_1")}:/opt/new:/opt/tools:/usr/bin`,
    );
    // A link that leads nowhere any more is its name alone: it stays, as an unmounted disk does,
    // and the next shell's comes in, once.
    const after = await servicePath(shell("2_2", { gone: [link("1_1")] }), first.path);
    expect(after.path).toBe(`${link("2_2")}:${first.path}`);
    expect((await servicePath(shell("3_3", { gone: [link("1_1")] }), after.path)).path).toBe(
      after.path,
    );
    // Two names of one folder both stay in a PATH that is written whole: a link may lead
    // elsewhere tomorrow.
    const both = machineOf("linux", "/usr/bin:/bin", { links: { "/bin": "/usr/bin" } });
    expect((await servicePath(both, undefined)).path).toBe("/usr/bin:/bin");
    expect((await servicePath(both, "/usr/bin:/bin")).path).toBe("/usr/bin:/bin");
  });

  it("adds a folder to a PATH that is kept only where it is there now, and keeps one that is not", async () => {
    // What npm puts ahead of the PATH of what it runs, of the folder and of each one above it.
    const project = String.raw`C:\Users\mira\desk`;
    const bins = [
      String.raw`${project}\node_modules\.bin`,
      String.raw`C:\Users\mira\node_modules\.bin`,
      String.raw`C:\Users\node_modules\.bin`,
      String.raw`C:\node_modules\.bin`,
    ];
    const kept = String.raw`C:\Program Files\nodejs;E:\tools`;
    const now = [...bins, String.raw`D:\gone`, String.raw`C:\Program Files\nodejs`].join(";");
    const gone = [String.raw`D:\gone`, String.raw`E:\tools`];
    expect(await servicePath(machineOf("win32", now, { gone }), kept)).toEqual({
      path: kept,
      added: [],
      left: bins,
      relative: [],
      absent: [String.raw`D:\gone`],
      doubled: [],
    });
    // The first setup writes the PATH it is run with.
    expect(await servicePath(machineOf("win32", now, { gone }), undefined)).toMatchObject({
      path: String.raw`D:\gone;C:\Program Files\nodejs`,
      absent: [],
    });
  });

  it("says which folders came in", async () => {
    const machine = machineOf("darwin", "/opt/a:/usr/bin:/opt/b");
    expect((await servicePath(machine, "/usr/bin")).added).toEqual(["/opt/a", "/opt/b"]);
    expect((await servicePath(machine, undefined)).added).toEqual([]);
  });

  it("names the runtime by the link the PATH that is written has, and by the one of the moment where it has none", () => {
    const file = "/Users/mira/v24/bin/node";
    const link = (id: string) => `/Users/mira/shells/${id}/bin`;
    const links = { [`${link("one")}/node`]: file, [`${link("two")}/node`]: file };
    const machine = machineOf("darwin", undefined, { links });
    const now = `${link("two")}/node`;
    expect(serviceRuntime(machine, now, `/opt/tools:${link("one")}:/usr/bin`)).toBe(
      `${link("one")}/node`,
    );
    // The folder of a version in the PATH does not take a link's place: that folder goes.
    expect(serviceRuntime(machine, now, "/Users/mira/v24/bin:/usr/bin")).toBe(now);
    expect(serviceRuntime(machine, now, "/usr/bin")).toBe(now);
    expect(serviceRuntime(machine, now, undefined)).toBe(now);
  });

  it("names the command's own file where it stood beside the runtime, by the package's file on Windows as npm starts it there", () => {
    const { join } = win32;
    const shell = (id: string) => join(String.raw`C:\Users\mira\AppData\Local\shells`, id);
    const version = String.raw`C:\Users\mira\AppData\Roaming\versions\v24.1.0`;
    const main = String.raw`node_modules\@skillcdn\console\dist\cli\main.js`;
    const links = Object.fromEntries(
      ["one", "two"].flatMap((id) =>
        ["node.exe", main].map((file) => [join(shell(id), file), join(version, file)]),
      ),
    );
    const machine = machineOf("win32", undefined, { links });
    const started = (id: string) => [join(shell(id), "node.exe"), join(shell(id), main), "runner"];
    const path = `${shell("one")};C:\\Windows\\system32`;
    expect(serviceProgram(machine, started("two"), path)).toEqual(started("one"));
    expect(serviceProgram(machine, started("one"), path)).toEqual(started("one"));
    // One that stands elsewhere keeps its name, and so does one the other folder has none of.
    for (const apart of [String.raw`C:\console\main.js`, join(shell("two"), "local.js")]) {
      expect(serviceProgram(machine, [join(shell("two"), "node.exe"), apart], path)).toEqual([
        join(shell("one"), "node.exe"),
        apart,
      ]);
    }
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
    expect(await servicePath(machineOf("win32", now.join(";")), kept)).toMatchObject({
      path: String.raw`C:\Program Files\nodejs\;D:\tools;C:\Windows\system32`,
      left: now.slice(0, 2),
    });
  });
});
