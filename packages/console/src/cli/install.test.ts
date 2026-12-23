import { describe, expect, it } from "vitest";
import {
  describeInstall,
  detectInstall,
  type Install,
  installStepFor,
  updateCommandFor,
} from "./install.js";

describe("where the command is installed", () => {
  const AT = "node_modules/@skillcdn/console";
  const STORE = `node_modules/.pnpm/@skillcdn+console@0.1.17/${AT}`;
  const ALICE = "C:/Users/alice/AppData/Roaming/npm";
  const CHECKOUT = "C:/Projects/console/packages/console";

  // From the package's own path: the machine's, the project's the working directory is in with
  // the manager its lockfile names, a cache's for one run, or a checkout with no node_modules
  // above it. `runs` is the manager that started the command.
  it.each<
    [
      name: string,
      packageDir: string,
      given: { readonly cwd?: string; readonly lockfile?: string; readonly runs?: string },
      install: Install,
      update: string,
    ]
  >([
    [
      "for the machine with npm, on Windows",
      `${ALICE}/${AT}/`.replaceAll("/", "\\"),
      { cwd: "C:\\Projects\\app" },
      { kind: "global", manager: "npm", root: ALICE },
      "npm install -g @skillcdn/console@0.1.18",
    ],
    [
      "for the machine with pnpm",
      `/home/alice/.local/share/pnpm/global/5/${STORE}`,
      {},
      { kind: "global", manager: "pnpm", root: "/home/alice/.local/share/pnpm/global/5" },
      "pnpm add -g @skillcdn/console@0.1.18",
    ],
    [
      "for the machine with yarn",
      `/home/alice/.config/yarn/global/${AT}`,
      {},
      { kind: "global", manager: "yarn", root: "/home/alice/.config/yarn/global" },
      "yarn global add @skillcdn/console@0.1.18",
    ],
    [
      "for the machine with bun",
      `/home/alice/.bun/install/global/${AT}`,
      {},
      { kind: "global", manager: "bun", root: "/home/alice/.bun/install/global" },
      "bun add -g @skillcdn/console@0.1.18",
    ],
    [
      "in a project, from a directory within it, with pnpm",
      `/work/app/${STORE}`,
      { cwd: "/work/app/src/pages", lockfile: "/work/app/pnpm-lock.yaml" },
      { kind: "project", manager: "pnpm", root: "/work/app" },
      "pnpm add @skillcdn/console@0.1.18",
    ],
    [
      "in a project with no lockfile",
      `/work/app/${AT}`,
      {},
      { kind: "project", manager: "npm", root: "/work/app" },
      "npm install @skillcdn/console@0.1.18",
    ],
    [
      "in a project with yarn",
      `/work/app/${AT}`,
      { lockfile: "/work/app/yarn.lock" },
      { kind: "project", manager: "yarn", root: "/work/app" },
      "yarn add @skillcdn/console@0.1.18",
    ],
    ...["bun.lock", "bun.lockb"].map(
      (file): [string, string, { lockfile: string }, Install, string] => [
        `in a project with bun, by its ${file}`,
        `/work/app/${AT}`,
        { lockfile: `/work/app/${file}` },
        { kind: "project", manager: "bun", root: "/work/app" },
        "bun add @skillcdn/console@0.1.18",
      ],
    ),
    [
      "in a project with no lockfile, through the manager that ran it",
      `/work/app/${AT}`,
      { runs: "pnpm/12.4.2 npm/? node/v24.11.0 win32 x64" },
      { kind: "project", manager: "pnpm", root: "/work/app" },
      "pnpm add @skillcdn/console@0.1.18",
    ],
    [
      "in a project the working directory is outside of, which reads as the machine's",
      `/work/app/${AT}`,
      { cwd: "/work/application" },
      { kind: "global", manager: "npm", root: "/work/app" },
      "npm install -g @skillcdn/console@0.1.18",
    ],
    [
      "for this run by npx",
      `/home/alice/.npm/_npx/0123abcd/${AT}`,
      { runs: "npm/10.9.0 node/v24.11.0 linux x64" },
      { kind: "temporary", manager: "npm", root: "/home/alice/.npm/_npx/0123abcd" },
      "npx @skillcdn/console@0.1.18",
    ],
    [
      "for this run by pnpm dlx",
      `/home/alice/.cache/pnpm/dlx/abcdef/${STORE}`,
      {},
      { kind: "temporary", manager: "pnpm", root: "/home/alice/.cache/pnpm/dlx/abcdef" },
      "pnpm dlx @skillcdn/console@0.1.18",
    ],
    [
      "for this run by bunx",
      `/home/alice/.bun/install/cache/x/${AT}`,
      {},
      { kind: "temporary", manager: "bun", root: "/home/alice/.bun/install/cache/x" },
      "bunx @skillcdn/console@0.1.18",
    ],
    [
      "as a checkout",
      `${CHECKOUT}/`.replaceAll("/", "\\"),
      { cwd: "C:\\Projects\\console" },
      { kind: "checkout", manager: "pnpm", root: CHECKOUT },
      "git pull && pnpm install && pnpm build",
    ],
  ])(
    "is told %s, with the command that updates it",
    (_name, packageDir, given, install, update) => {
      const found = detectInstall({
        packageDir,
        cwd: given.cwd ?? "/work/app",
        env: given.runs === undefined ? {} : { npm_config_user_agent: given.runs },
        exists: (path) => path === given.lockfile,
      });
      expect(found).toEqual(install);
      expect(updateCommandFor(found, "0.1.18")).toBe(update);
    },
  );

  it.each<[Install["kind"], string]>([
    ["global", "installed for the machine with npm in /at"],
    ["project", "installed in the project at /at with npm"],
    ["temporary", "fetched for this run by npm"],
    ["checkout", "built from the checkout at /at"],
  ])("is said in words: %s", (kind, says) => {
    expect(describeInstall({ kind, manager: "npm", root: "/at" })).toBe(says);
  });
});

describe("what a runner installs a newer command with itself (ADR-0220)", () => {
  it("names the package manager and its words, in the directory installed in, for a global and a project install", () => {
    const global = { kind: "global", manager: "npm", root: "/usr/lib" } as const;
    expect(installStepFor(global, "0.6.7", "linux")).toEqual({
      command: "npm",
      args: ["install", "-g", "@skillcdn/console@0.6.7"],
      cwd: "/usr/lib",
    });
    const words = (manager: Install["manager"], kind: Install["kind"] = "global") =>
      installStepFor({ ...global, kind, manager }, "0.6.7", "linux")?.args.join(" ");
    expect(words("pnpm")).toBe("add -g @skillcdn/console@0.6.7");
    expect(words("yarn")).toBe("global add @skillcdn/console@0.6.7");
    expect(words("bun")).toBe("add -g @skillcdn/console@0.6.7");
    expect(words("npm", "project")).toBe("install @skillcdn/console@0.6.7");
    const project = { kind: "project", manager: "pnpm", root: "/work/app" } as const;
    expect(installStepFor(project, "0.6.7", "linux")).toEqual({
      command: "pnpm",
      args: ["add", "@skillcdn/console@0.6.7"],
      cwd: "/work/app",
    });
  });

  it("starts a script of a package manager on Windows through the system's interpreter, which looks for it nowhere but where programs are", () => {
    const global = {
      kind: "global",
      manager: "npm",
      root: "C:/Users/mira/AppData/Roaming/npm",
    } as const;
    expect(installStepFor(global, "0.6.7", "win32")).toEqual({
      command: "cmd",
      args: ["/c", "npm", "install", "-g", "@skillcdn/console@0.6.7"],
      cwd: "C:/Users/mira/AppData/Roaming/npm",
      env: { NoDefaultCurrentDirectoryInExePath: "1" },
    });
  });

  it("names none for a run fetched for the moment, a checkout, or a version that is not three numbers", () => {
    expect(
      installStepFor(
        { kind: "temporary", manager: "npm", root: "/home/mira/.npm" },
        "0.6.7",
        "linux",
      ),
    ).toBeUndefined();
    expect(
      installStepFor({ kind: "checkout", manager: "pnpm", root: "/src/console" }, "0.6.7", "linux"),
    ).toBeUndefined();
    const global = { kind: "global", manager: "npm", root: "/usr/lib" } as const;
    for (const version of ["latest", "0.6.7-rc.1", "0.6.7 && rm -rf /", "^0.6.7", ""]) {
      expect(installStepFor(global, version, "linux"), version).toBeUndefined();
    }
  });
});
