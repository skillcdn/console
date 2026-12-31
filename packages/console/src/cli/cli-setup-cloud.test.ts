import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { devNull, tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { noLoginOf } from "../schemas.js";
import { CLOUD_SETUP } from "../setup-guide.js";
import { EXIT } from "./cli.js";
import { repositoryOf } from "./setup-cloud.js";
import { createSetupMachine, type Ran, type SetupMachine } from "./setup-machine.js";
import { ME, PERSON } from "./testing/board.js";
import { type Answer, cliAt, fakeConsole, ORIGIN, refusalOf, SIGNED_IN } from "./testing/cli.js";

// `console agent setup --cloud` (ADR-0393), over real checkouts of a real git: a repository at a
// host that is a folder of this machine, and a checkout of it as a provider's machine has one.

const SETUP = CLOUD_SETUP.slice(CLOUD_SETUP.indexOf("console agent")).replace("console ", "");
const DESK_FILES = [
  "README.md",
  "AGENTS.md",
  "CLAUDE.md",
  "runner.json",
  ".gitignore",
  ".claude/settings.json",
];
/** A folder with no settings of git's in it, in the place of a home: a git before 2.32 knows no other word for none. */
const NO_HOME = fileURLToPath(new URL(".", import.meta.url));
const THERE = { ...SIGNED_IN, CLAUDE_CODE_REMOTE_SESSION_ID: "cse_01abc" };

const MIRA = {
  ...ME,
  workspace: { ...ME.workspace, handle: "acme", domain: null, services: {} },
  person: { ...PERSON, login: "acme-mira", name: "Mira", kind: "agent", handle: "mira" },
  agent: null,
  session: { kind: "command", name: "desk-mira" },
};
const keeps = (settings: object, revision = 3): Answer => ({
  body: { settings, revision, moved: false, updatedAt: null },
});
const consoleOf = (over: Record<string, Answer | Answer[]> = {}) =>
  fakeConsole({
    "GET /api/v1/me": { body: MIRA },
    "GET /api/v1/agents/me/settings": keeps({ driver: "claude-cloud", runs: "hosted" }),
    "PATCH /api/v1/agents/me/settings": keeps({}, 4),
    ...over,
  });
/** What was said of the account's settings, each change that was sent. */
const said = (calls: readonly { readonly key: string; readonly body: unknown }[]) =>
  calls.filter((call) => call.key === "PATCH /api/v1/agents/me/settings").map((call) => call.body);

// Each of these begins a dozen processes of git and more, which a full machine takes its time for.
const A_WHILE = 240_000;

describe("setting a desk up in its product's cloud (ADR-0393)", { timeout: A_WHILE }, () => {
  let dir = "";
  let host = "";
  let checkout = "";
  // biome-ignore lint/style/noProcessEnv: git is found by the PATH, and takes no setting of the machine's
  const outside = Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_"));
  const env = {
    ...Object.fromEntries(outside),
    HOME: NO_HOME,
    XDG_CONFIG_HOME: NO_HOME,
    GIT_CONFIG_GLOBAL: devNull,
    GIT_CONFIG_NOSYSTEM: "1",
  };
  const git = (at: string, ...args: string[]): string =>
    execFileSync("git", ["-C", at, "-c", "user.name=Test", "-c", "user.email=t@test", ...args], {
      env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();

  /** A checkout as a provider's machine has it: of the repository at the host, whatever is in it. */
  const cloned = (name: string, address = "https://github.com/acme/desk-mira"): string => {
    const at = join(dir, "home", name);
    mkdirSync(at, { recursive: true });
    git(at, "init", "--quiet", "--initial-branch", "main");
    appendFileSync(
      join(at, ".git", "config"),
      [
        "[core]",
        "autocrlf = false",
        `[url "${pathToFileURL(host).href}"]`,
        `insteadOf = ${address}`,
        '[remote "origin"]',
        `url = ${address}`,
        "fetch = +refs/heads/*:refs/remotes/origin/*",
        "",
      ].join("\n"),
    );
    if (existsSync(join(host, "refs", "heads", "main"))) {
      git(at, "fetch", "--quiet", "origin");
      git(at, "checkout", "--quiet", "-B", "claude/first-word", "origin/main");
    }
    return at;
  };
  const machineAt = (cwd: string): SetupMachine => {
    const real = createSetupMachine(env, undefined);
    return {
      ...real,
      home: join(dir, "home"),
      path: (...parts) => {
        const [first = "", ...rest] = parts;
        return first === "." ? real.path(cwd, ...rest) : real.path(...parts);
      },
    };
  };
  // The host as the form makes it, without its README and with it: made once, and copied.
  let made = "";
  const hostIs = (which: "empty" | "readme"): void => {
    rmSync(host, { recursive: true, force: true, maxRetries: 5 });
    cpSync(join(made, `${which}.git`), host, { recursive: true });
  };
  const emptied = (): void => hostIs("empty");
  const withReadme = (): void => hostIs("readme");
  const pushed = (path: string): string => git(host, "show", `main:${path}`);
  const pushedNames = (): string[] =>
    git(host, "ls-tree", "-r", "--name-only", "main").split("\n").sort();
  beforeAll(() => {
    made = mkdtempSync(join(tmpdir(), "console-cloud-host-"));
    for (const which of ["empty", "readme"]) {
      const at = join(made, `${which}.git`);
      execFileSync("git", ["init", "--quiet", "--bare", "--initial-branch", "main", at], { env });
    }
    const form = join(made, "form");
    mkdirSync(form);
    git(form, "init", "--quiet", "--initial-branch", "main");
    writeFileSync(join(form, "README.md"), "# desk-mira\n");
    git(form, "add", "README.md");
    git(form, "commit", "--quiet", "-m", "Initial commit");
    git(form, "push", "--quiet", join(made, "readme.git"), "main");
  }, A_WHILE);
  afterAll(() => {
    rmSync(made, { recursive: true, force: true, maxRetries: 5 });
  }, A_WHILE);
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "console-cloud-"));
    host = join(dir, "host.git");
    mkdirSync(join(dir, "home"));
    emptied();
  }, A_WHILE);
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }, A_WHILE);

  it.each([
    ["with the form's README", true],
    ["with nothing in it", false],
  ])(
    "writes the desk, pushes it to its default branch and names the place at the console, from a repository %s",
    async (_, readme) => {
      if (readme) {
        withReadme();
      }
      checkout = cloned("desk-mira");
      const { calls, cli } = consoleOf();
      const run = await cli(SETUP, { env: THERE, machine: machineAt(checkout) });
      expect(pushedNames()).toEqual([...DESK_FILES].sort());
      expect(pushed("README.md")).toContain("# Mira's desk");
      expect(pushed("README.md")).toContain(`${CLOUD_SETUP} || true`);
      expect(pushed("AGENTS.md")).toContain("this desk to its default branch");
      expect(pushed(".claude/settings.json")).toContain("console agent record");
      // Nobody told git who works there: the account itself, at an address that is nobody's.
      expect(git(host, "log", "-1", "--format=%an <%ae>", "main")).toBe("Mira <mira@console.test>");
      expect(said(calls)).toEqual([
        {
          settings: {
            cloud: {
              repository: "acme/desk-mira",
              session: "https://claude.ai/code/session_01abc",
            },
          },
          revision: 3,
        },
      ]);
      expect(run.out()).toBe(
        [
          `Your desk is set up and pushed to main of acme/desk-mira: ${DESK_FILES.join(", ")}.`,
          "Your settings at the console name this session as yours: what is said to you there reaches you here.",
          `Read ${join(checkout, "AGENTS.md")} now, which this session did not begin with: it is how you work.`,
          "",
        ].join("\n"),
      );
      expect(git(checkout, "status", "--porcelain")).toBe("");
    },
  );

  describe("on a machine as old as its environment", () => {
    /** The desk as it was when the environment was published, and as the account pushed to it since. */
    const old = async (...since: readonly (readonly [path: string, text: string])[]) => {
      withReadme();
      const first = cloned("first");
      await consoleOf().cli(SETUP, { env: SIGNED_IN, machine: machineAt(first) });
      checkout = cloned("desk-mira");
      // As Codex has it: on a branch of its own that follows none.
      git(checkout, "checkout", "--quiet", "--no-track", "-B", "work", "origin/main");
      git(checkout, "branch", "--quiet", "-D", "claude/first-word");
      for (const [path, text] of since) {
        writeFileSync(join(first, path), text);
        git(first, "add", "-A");
        git(first, "commit", "--quiet", "-m", `Keep ${path}`);
        git(first, "push", "--quiet", "origin", "HEAD:main");
      }
      rmSync(first, { recursive: true, force: true, maxRetries: 5 });
    };
    const there = (over: object = {}) =>
      consoleOf({
        "GET /api/v1/agents/me/settings": keeps({
          driver: "codex-cloud",
          cloud: { repository: "acme/desk-mira", environment: "env_1" },
          ...over,
        }),
      });
    const at = (name: string): string => git(checkout, "rev-parse", name);
    const on = (): string => git(checkout, "symbolic-ref", "--short", "HEAD");

    it("brings the desk up to what was pushed since, and says where to read how the account works", async () => {
      await old(["MEMORY.md", "I met Ana.\n"], ["NOTES.md", "Short.\n"]);
      // A conversation of Codex's begins in the folder above.
      const above = machineAt(join(dir, "home"));
      const run = await there().cli(SETUP, { env: SIGNED_IN, machine: above });
      expect(run.out()).toBe(
        [
          "Your desk is on main of acme/desk-mira, and lacks nothing.",
          "It was behind, and is brought up to what is there (2 commits).",
          `Read ${join(checkout, "AGENTS.md")} now, which this session did not begin with: it is how you work. Work in ${checkout} from here on.`,
          "",
        ].join("\n"),
      );
      expect(readFileSync(join(checkout, "MEMORY.md"), "utf8")).toBe("I met Ana.\n");
      expect([on(), at("HEAD")]).toEqual(["main", git(host, "rev-parse", "main")]);
      expect(git(checkout, "status", "--porcelain")).toBe("");
      // What it keeps from here on goes where the next machine finds it, by a push and no more.
      writeFileSync(join(checkout, "MEMORY.md"), "I met Ana and Bo.\n");
      git(checkout, "commit", "--quiet", "-am", "Remember Bo");
      git(checkout, "push", "--quiet");
      expect(pushed("MEMORY.md")).toBe("I met Ana and Bo.");
      // Again in the desk, there is nothing to say.
      const again = await there().cli(SETUP, { env: SIGNED_IN, machine: machineAt(checkout) });
      expect(again.out()).toBe("Your desk is on main of acme/desk-mira, and lacks nothing.\n");
    });

    it("puts a desk that is as new on the branch its pushes go to", async () => {
      await old();
      const run = await there().cli(SETUP, { env: SIGNED_IN, machine: machineAt(checkout) });
      expect(run.out()).toBe("Your desk is on main of acme/desk-mira, and lacks nothing.\n");
      expect([on(), at("main@{upstream}")]).toEqual(["main", at("HEAD")]);
    });

    it("moves no commit that is not pushed, on whichever branch it is, and says what brings the two together", async () => {
      await old(["MEMORY.md", "I met Ana.\n"]);
      git(checkout, "commit", "--quiet", "--allow-empty", "-m", "A thought of mine");
      const mine = at("HEAD");
      const run = await there().cli(SETUP, { env: SIGNED_IN, machine: machineAt(checkout) });
      expect(run.out()).toBe(
        [
          "main of acme/desk-mira has commits that are not here, and this checkout has some of yours that are not there: git pull --rebase origin main brings them together.",
          "",
        ].join("\n"),
      );
      expect([on(), at("HEAD")]).toEqual(["work", mine]);
      // What another main of the checkout has of the host is no commit of the agent's.
      git(checkout, "branch", "--quiet", "main", git(host, "rev-parse", "main"));
      const again = await there().cli(SETUP, { env: SIGNED_IN, machine: machineAt(checkout) });
      expect(again.out()).toBe(run.out());
      // On a main of its own while the checkout is on another: that one is brought up where it is.
      git(checkout, "branch", "--quiet", "--force", "main", mine);
      git(checkout, "reset", "--quiet", "--hard", "HEAD~1");
      const aside = await there().cli(SETUP, { env: SIGNED_IN, machine: machineAt(checkout) });
      expect(aside.out()).toContain(
        "The branch main of this checkout, which it is not on, has 1 commit of yours that is not there: git checkout main, git pull --rebase origin main and then git push origin HEAD:main.\n",
      );
      expect([on(), at("main"), at("HEAD")]).toEqual([
        "work",
        mine,
        git(host, "rev-parse", "main"),
      ]);
    });

    it("says how many commits are here alone, and what brings them there, on a branch or on none", async () => {
      await old(["MEMORY.md", "I met Ana.\n"]);
      const here = { env: SIGNED_IN, machine: machineAt(checkout) };
      git(checkout, "commit", "--quiet", "--allow-empty", "-m", "A thought of mine");
      // The very line the command names, on a branch that goes nowhere.
      git(checkout, "pull", "--quiet", "--rebase", "origin", "main");
      const one = await there().cli(SETUP, here);
      expect(one.out()).toBe(
        "main of acme/desk-mira has your desk, but not 1 commit of yours: git push origin HEAD:main brings it there.\n",
      );
      git(checkout, "checkout", "--quiet", "--detach");
      git(checkout, "commit", "--quiet", "--allow-empty", "-m", "Another");
      const two = await there().cli(SETUP, here);
      expect(two.out()).toContain("but not 2 commits of yours: git push origin HEAD:main brings");
      git(checkout, "push", "--quiet", "origin", "HEAD:main");
      const none = await there().cli(SETUP, here);
      expect(none.out()).toBe("Your desk is on main of acme/desk-mira, and lacks nothing.\n");
      expect(on()).toBe("main");
    });

    it.each([
      ["Codex", SIGNED_IN],
      ["Claude Code", THERE],
    ])(
      "keeps a file git was told to ignore where the host has one of its name by now (%s)",
      async (_, env) => {
        await old(["mine.txt", "Another's.\n"]);
        appendFileSync(join(checkout, ".git", "info", "exclude"), "mine.txt\n");
        writeFileSync(join(checkout, "mine.txt"), "Mine.\n");
        const here = { env, machine: machineAt(checkout) };
        const run = await there().cli(SETUP, { ...here, exit: EXIT.failed });
        expect(run.err()).toMatch(
          /could not be brought up to it: .*mine\.txt.*Nothing was written\./,
        );
        expect(run.err()).toContain("Move what stands in the way out of the desk or take it back");
        expect(readFileSync(join(checkout, "mine.txt"), "utf8")).toBe("Mine.\n");
        expect(on()).toBe("work");
        rmSync(join(checkout, "mine.txt"));
        await there().cli(SETUP, here);
        expect(readFileSync(join(checkout, "mine.txt"), "utf8")).toBe("Another's.\n");
      },
    );

    it("moves no branch under another tree of the desk, whose next commit would take back what was brought", async () => {
      await old(["MEMORY.md", "I met Ana.\n"]);
      const second = join(dir, "home", "second");
      git(checkout, "worktree", "add", "--quiet", "-b", "main", second);
      const here = { env: SIGNED_IN, machine: machineAt(checkout) };
      const run = await there().cli(SETUP, here);
      expect(run.out()).toContain("is brought up to what is there (1 commit).");
      expect([on(), at("HEAD")]).toEqual(["work", git(host, "rev-parse", "main")]);
      expect(git(second, "status", "--porcelain")).toBe("");
      // Nor is the agent told to check out what git gives to one tree alone.
      git(second, "commit", "--quiet", "--allow-empty", "-m", "A thought of mine");
      const aside = await there().cli(SETUP, here);
      const tree = git(second, "rev-parse", "--show-toplevel");
      expect(aside.out()).toContain(
        `has 1 commit of yours that is not there: in ${tree}, which is on it, git pull --rebase origin main and then git push origin HEAD:main.\n`,
      );
    });

    it("names what a rebase would write over without a word as the two are brought together", async () => {
      await old(["notes.txt", "Another's.\n"]);
      git(checkout, "pull", "--quiet", "--ff-only", "origin", "main");
      const other = cloned("other");
      git(other, "mv", "notes.txt", "mine.txt");
      git(other, "commit", "--quiet", "-m", "Mine");
      git(other, "push", "--quiet", "origin", "HEAD:main");
      rmSync(other, { recursive: true, force: true, maxRetries: 5 });
      git(checkout, "commit", "--quiet", "--allow-empty", "-m", "A thought of mine");
      appendFileSync(join(checkout, ".git", "info", "exclude"), "mine.txt\n");
      writeFileSync(join(checkout, "mine.txt"), "Mine.\n");
      const here = { env: SIGNED_IN, machine: machineAt(checkout) };
      expect((await there().cli(SETUP, here)).out()).toContain(
        "brings them together. But first move mine.txt out of the desk: main has it by now and no commit of yours does, so git may write over it without a word.\n",
      );
      rmSync(join(checkout, "mine.txt"));
      expect((await there().cli(SETUP, here)).out()).toMatch(/brings them together\.\n$/);
    });

    it("says where the desk is and how it works with whatever went wrong, to a session that began elsewhere", async () => {
      await old(["CLAUDE.md", "@AGENTS.md\n\nMore.\n"]);
      const read = `Read ${join(checkout, "AGENTS.md")} now, which this session did not begin with: it is how you work. Work in ${checkout} from here on.\n`;
      const above = { env: SIGNED_IN, machine: machineAt(join(dir, "home")) };
      writeFileSync(join(checkout, "CLAUDE.md"), "Mine.\n");
      const stands = await there().cli(SETUP, { ...above, exit: EXIT.failed });
      git(checkout, "checkout", "--quiet", "--", "CLAUDE.md");
      const away = whoseGit(join(dir, "home"), (args) =>
        args.includes("ls-remote")
          ? Promise.resolve({
              code: 128,
              out: "",
              err: "fatal: Could not resolve host: github.com",
            })
          : undefined,
      );
      const cut = await there().cli(SETUP, { ...above, machine: away, exit: EXIT.failed });
      for (const run of [stands, cut]) {
        expect(run.err().startsWith(`In ${checkout}: `), run.err()).toBe(true);
        expect(run.err().endsWith(read), run.err()).toBe(true);
      }
      // One that began in the desk has read it, as it was then.
      const inside = { env: SIGNED_IN, machine: machineAt(checkout) };
      const up = await there().cli(SETUP, inside);
      expect(up.out()).toContain(`Read ${join(checkout, "AGENTS.md")} now, which this session did`);
      expect(up.out()).not.toContain("Work in");
    });

    it.each([
      ["rebase", "rebase", ["pull", "--quiet", "--rebase", "origin", "main"]],
      ["rebase by patches", "rebase", ["rebase", "--quiet", "--apply", "FETCH_HEAD"]],
      ["merge", "merge", ["pull", "--quiet", "--no-rebase", "--no-edit", "origin", "main"]],
      ["cherry-pick", "cherry-pick", ["cherry-pick", "FETCH_HEAD"]],
      ["revert", "revert", ["revert", "--no-edit", "FETCH_HEAD"]],
    ])("changes nothing in the middle of a %s, and says what ends it", async (_, what, begun) => {
      await old(["MEMORY.md", "I met Ana.\n"]);
      writeFileSync(join(checkout, "MEMORY.md"), "I met Bo.\n");
      git(checkout, "add", "-A");
      git(checkout, "commit", "--quiet", "-m", "Remember Bo");
      git(checkout, "fetch", "--quiet", "origin", "main");
      expect(() => git(checkout, ...begun)).toThrow();
      const here = { env: SIGNED_IN, machine: machineAt(checkout) };
      const stopped = await there().cli(SETUP, { ...here, exit: EXIT.failed });
      // Settled, and not over yet: the checkout could be moved now, from under it.
      writeFileSync(join(checkout, "MEMORY.md"), "I met Ana and Bo.\n");
      git(checkout, "add", "-A");
      const before = [at("HEAD"), git(checkout, "status", "--porcelain")];
      const settled = await there().cli(SETUP, { ...here, exit: EXIT.failed });
      for (const run of [stopped, settled]) {
        expect(run.err()).toContain(
          `A ${what} is not over in this checkout, and nothing was changed in it. Finish it (git ${what} --continue) or take it back (git ${what} --abort), and run this again.`,
        );
      }
      expect([at("HEAD"), git(checkout, "status", "--porcelain")]).toEqual(before);
      git(checkout, "-c", "core.editor=true", what, "--continue");
      const over = await there().cli(SETUP, here);
      expect(over.out()).toMatch(/git push origin HEAD:main brings|main brings them together/);
    });

    it("goes by the commit the host named, whatever another run writes meanwhile, and waits for one that holds the checkout", async () => {
      await old(["MEMORY.md", "I met Ana.\n"]);
      const held = new Map([
        ["fetch", "error: cannot lock ref 'refs/remotes/origin/main': is at 1 but expected 2"],
        ["checkout", "fatal: Unable to create '/desk/.git/index.lock': File exists."],
        ["branch", "error: could not lock config file .git/config: File exists"],
      ]);
      const machine = whoseGit(checkout, async (args, real) => {
        const word = args.find((arg) => held.has(arg));
        if (word !== undefined) {
          const err = held.get(word) ?? "";
          held.delete(word);
          return { code: 128, out: "", err };
        }
        const ran = await real();
        if (args.includes("fetch")) {
          writeFileSync(join(checkout, ".git", "FETCH_HEAD"), "");
        }
        return ran;
      });
      const run = await there().cli(SETUP, { env: SIGNED_IN, machine });
      expect(run.out()).toContain("is brought up to what is there (1 commit).");
      expect(held.size).toBe(0);
      expect(at("HEAD")).toBe(git(host, "rev-parse", "main"));
      expect(at("main@{upstream}")).toBe(at("HEAD"));
    });

    it("says of a lock that stays what git says of it, and asks for no commit nor for a person", async () => {
      await old(["MEMORY.md", "I met Ana.\n"]);
      writeFileSync(join(checkout, ".git", "index.lock"), "");
      const run = await there().cli(SETUP, {
        env: SIGNED_IN,
        machine: machineAt(checkout),
        exit: EXIT.failed,
      });
      expect(run.err()).toContain("index.lock': File exists.");
      expect(run.err()).toContain("Nothing was written. Once nothing holds it, run this again.\n");
      expect(run.err()).not.toMatch(/commit it|Ask whoever/);
      rmSync(join(checkout, ".git", "index.lock"));
      const err = "error: cannot lock ref 'refs/remotes/origin/main': is at 1 but expected 2";
      const machine = whoseGit(checkout, (args) =>
        args.includes("fetch") ? Promise.resolve({ code: 1, out: "", err }) : undefined,
      );
      const refs = await there().cli(SETUP, { env: SIGNED_IN, machine, exit: EXIT.failed });
      expect(refs.err()).toContain(`another run of git holds this checkout: ${err}\nOnce nothing`);
      expect(refs.err()).not.toMatch(/Repository access|Ask whoever/);
    });

    it("writes nothing that stands in the way of bringing the two together", async () => {
      // Published before the desk was there, with a commit of the agent's since.
      await old();
      git(checkout, "reset", "--quiet", "--hard", "HEAD~1");
      writeFileSync(join(checkout, "mine.md"), "Mine.\n");
      git(checkout, "add", "-A");
      git(checkout, "commit", "--quiet", "-m", "Mine");
      const here = { env: SIGNED_IN, machine: machineAt(checkout) };
      const run = await there().cli(SETUP, { ...here, exit: EXIT.failed });
      expect(run.err()).toMatch(
        /git pull --rebase origin main brings them together\. Nothing was written, though files of the desk are not here \(AGENTS\.md, .*\): do that, push, and run this again\.\n$/,
      );
      expect(git(checkout, "status", "--porcelain")).toBe("");
      git(checkout, "pull", "--quiet", "--rebase", "origin", "main");
      git(checkout, "push", "--quiet", "origin", "HEAD:main");
      const next = await there().cli(SETUP, here);
      expect(next.out()).toBe("Your desk is on main of acme/desk-mira, and lacks nothing.\n");
      expect(on()).toBe("main");
    });

    it("writes over no change that is in no commit: what stands in the way is said, and the rest is kept", async () => {
      await old(["CLAUDE.md", "@AGENTS.md\n\nMore.\n"]);
      writeFileSync(join(checkout, "CLAUDE.md"), "Mine.\n");
      const run = await there().cli(SETUP, {
        env: SIGNED_IN,
        machine: machineAt(checkout),
        exit: EXIT.failed,
      });
      expect(run.err()).toMatch(
        /: Your desk is not as main of acme\/desk-mira has it, and could not be brought up to it: .*CLAUDE\.md.*\. Nothing was written\. Move what stands in the way out of the desk or take it back, and run this again; or commit it, run git pull --rebase origin main, and then this\.\n$/,
      );
      expect(readFileSync(join(checkout, "CLAUDE.md"), "utf8")).toBe("Mine.\n");
      expect(on()).toBe("work");
      git(checkout, "checkout", "--quiet", "--", "CLAUDE.md");
      writeFileSync(join(checkout, "runner.json"), '{ "mine": 1 }\n');
      const next = await there().cli(SETUP, { env: SIGNED_IN, machine: machineAt(checkout) });
      expect(next.out()).toContain("is brought up to what is there (1 commit).");
      expect(git(checkout, "status", "--porcelain")).toBe("M runner.json");
    });

    it("leaves a session of Claude Code on the branch it was given", async () => {
      await old(["MEMORY.md", "I met Ana.\n"]);
      const run = await there({ driver: "claude-cloud" }).cli(SETUP, {
        env: THERE,
        machine: machineAt(checkout),
      });
      expect(run.out()).toContain("is brought up to what is there (1 commit).");
      expect([on(), at("HEAD")]).toEqual(["work", git(host, "rev-parse", "main")]);
      await there().cli(SETUP, { env: THERE, machine: machineAt(checkout) });
      expect(on()).toBe("work");
    });
  });

  it("does nothing the second time, and goes on where the first was cut off", async () => {
    withReadme();
    checkout = cloned("desk-mira");
    const machine = machineAt(checkout);
    const settled = {
      "GET /api/v1/agents/me/settings": keeps({
        driver: "claude-cloud",
        cloud: { repository: "acme/desk-mira", session: "session_01abc" },
      }),
    };
    await consoleOf().cli(SETUP, { env: THERE, machine });
    const head = git(host, "rev-parse", "main");
    writeFileSync(join(checkout, "AGENTS.md"), `${pushed("AGENTS.md")}\nI like short words.\n`);
    const again = consoleOf(settled);
    const second = await again.cli(SETUP, { env: THERE, machine });
    expect(second.out()).toBe("Your desk is on main of acme/desk-mira, and lacks nothing.\n");
    expect(said(again.calls)).toEqual([]);
    // What the agent is at is its own to commit.
    expect(git(host, "rev-parse", "main")).toBe(head);
    expect(git(checkout, "status", "--porcelain")).toBe("M AGENTS.md");
    // Committed and never pushed: the next run pushes it.
    withReadme();
    const third = await consoleOf(settled).cli(SETUP, { env: THERE, machine });
    expect(third.out()).toContain("Your desk is set up and pushed to main of acme/desk-mira");
    expect(pushedNames()).toEqual([...DESK_FILES].sort());
  });

  /** The product's settings of the OS account, and what a session of it runs as a turn ends. */
  const atHome = () => join(dir, "home", ".claude", "settings.json");
  const stops = (text: string): string[] =>
    (
      JSON.parse(text) as { hooks: { Stop: { hooks: { command: string }[] }[] } }
    ).hooks.Stop.flatMap((one) => one.hooks.map((hook) => hook.command));

  it("is run by the place's script with no sign-in, which puts the hook in place and fails nothing", async () => {
    withReadme();
    checkout = cloned("desk-mira");
    const machine = machineAt(join(dir, "home"));
    const script = await consoleOf().cli(SETUP, { env: {}, machine });
    expect(script.out()).toMatch(
      /^The command is installed, and signed in as nobody\. For the script of an environment that is as it should be.*\n$/,
    );
    // Codex says nothing of itself that tells its agent from its script: both read what is lacking.
    expect(script.out()).toContain("put them in at https://chatgpt.com/settings/codex-cloud");
    // A script knows no account, so it knows no desk: what is checked out there is not touched.
    expect(git(checkout, "status", "--porcelain")).toBe("");
    const hooked = readFileSync(atHome(), "utf8");
    expect(stops(hooked)).toEqual(["console agent record"]);
    // The agent's own word then has it all, and finds the machine's settings as they are to be.
    await consoleOf().cli(SETUP, { env: THERE, machine });
    expect(pushedNames()).toEqual([...DESK_FILES].sort());
    expect(readFileSync(atHome(), "utf8")).toBe(hooked);
  });

  it("puts the hook where a session that began before it reads it too, among what the settings hold", async () => {
    withReadme();
    checkout = cloned("desk-mira");
    const machine = machineAt(checkout);
    const own = { type: "command", command: "~/.claude/stop-hook.sh" };
    const settings = {
      // Allowed as a rule, the command is named here and run by nothing.
      permissions: { allow: ["Skill", "Bash(console agent record)"] },
      hooks: { Stop: [{ matcher: "", hooks: [own] }], SessionStart: [{ hooks: [own] }] },
    };
    mkdirSync(join(atHome(), ".."), { recursive: true });
    // As the product writes it: for nobody else to read. Windows has no such mode.
    writeFileSync(atHome(), JSON.stringify(settings), { mode: 0o600 });
    for (const env of [{}, THERE, THERE]) {
      await consoleOf().cli(SETUP, { env, machine });
      const text = readFileSync(atHome(), "utf8");
      expect(stops(text)).toEqual([own.command, "console agent record"]);
      const { hooks, ...rest } = JSON.parse(text);
      expect(rest).toEqual({ permissions: settings.permissions });
      expect(hooks.Stop[0]).toEqual(settings.hooks.Stop[0]);
      expect(hooks.SessionStart).toEqual(settings.hooks.SessionStart);
      if (process.platform !== "win32") {
        expect(statSync(atHome()).mode & 0o777).toBe(0o600);
      }
    }
    // The desk carries it as well, for a session on a machine that is new.
    expect(stops(pushed(".claude/settings.json"))).toEqual(["console agent record"]);
  });

  it("leaves settings that do not read as such, says what they lack, and sets the desk up all the same", async () => {
    mkdirSync(join(atHome(), ".."), { recursive: true });
    for (const text of ["{ // mine\n}", "[]", '{ "hooks": [] }', '{ "hooks": { "Stop": 1 } }']) {
      withReadme();
      checkout = cloned("desk-mira");
      const machine = machineAt(checkout);
      writeFileSync(atHome(), text);
      const script = await consoleOf().cli(SETUP, { env: {}, machine });
      const agent = await consoleOf().cli(SETUP, { env: THERE, machine });
      for (const run of [script, agent]) {
        expect(run.out(), text).toContain("does not read as settings and is left as it is");
        expect(run.out(), text).toContain('Add under its "hooks": "Stop": [');
      }
      expect(readFileSync(atHome(), "utf8")).toBe(text);
      expect(pushedNames()).toEqual([...DESK_FILES].sort());
      rmSync(checkout, { recursive: true, force: true, maxRetries: 5 });
    }
  });

  it("writes over nothing of a desk that was a machine's, and says what its own files lack", async () => {
    withReadme();
    const before = cloned("before");
    const OWN: Readonly<Record<string, string>> = {
      "README.md": "# Mira's desk\n\nMine.\n",
      "AGENTS.md": "# AGENTS.md\n\nI commit when I finish something.\n",
      "runner.json": "{}\n",
      ".gitignore": ".claude/\n",
      ".claude/settings.json": '{ "model": "opus" }\n',
    };
    for (const [path, text] of Object.entries(OWN)) {
      mkdirSync(join(before, path, ".."), { recursive: true });
      writeFileSync(join(before, path), text);
    }
    git(before, "add", "-A");
    git(before, "commit", "--quiet", "-m", "My desk");
    git(before, "push", "--quiet", "origin", "HEAD:main");
    rmSync(before, { recursive: true, force: true, maxRetries: 5 });
    checkout = cloned("desk-mira");
    writeFileSync(join(checkout, ".claude-note"), "");
    mkdirSync(join(checkout, ".claude"), { recursive: true });
    writeFileSync(join(checkout, ".claude/settings.json"), OWN[".claude/settings.json"] ?? "");
    const run = await consoleOf().cli(SETUP, { env: THERE, machine: machineAt(checkout) });
    for (const [path, text] of Object.entries(OWN)) {
      expect(readFileSync(join(checkout, path), "utf8")).toBe(text);
    }
    expect(run.out()).toContain(
      "Your desk is set up and pushed to main of acme/desk-mira: CLAUDE.md.\n",
    );
    // Its hooks file is in no commit yet: the agent's own to push, with what it lacks in it.
    expect(run.out()).not.toContain("in no commit");
    expect(pushedNames()).not.toContain(".claude/settings.json");
    expect(run.out()).toContain('Add under its "hooks": "Stop": [');
    expect(run.out()).toContain(
      "Put this in the place of what it says of the desk: This repository is mine, checked out on my product's own machine",
    );
    expect(run.out()).toContain("Then commit and push it.");
    expect(run.out()).not.toContain("it is how you work");
  });

  it("commits nothing the agent wrote and has not committed, and says it is the agent's to push", async () => {
    withReadme();
    checkout = cloned("desk-mira");
    writeFileSync(join(checkout, "AGENTS.md"), "# Mira\n\nMine, and not done yet.\n");
    writeFileSync(join(checkout, "runner.json"), '{ "browser": "none" }\n');
    const run = await consoleOf().cli(SETUP, { env: THERE, machine: machineAt(checkout) });
    expect(run.out()).toContain(
      "pushed to main of acme/desk-mira: README.md, CLAUDE.md, .gitignore, .claude/settings.json.\n",
    );
    expect(run.out()).toContain(
      "What you wrote yourself and have in no commit is yours to commit and push: runner.json.\n",
    );
    expect(run.out()).toContain("AGENTS.md is yours and is left as it is.");
    expect(run.out()).not.toContain("it is how you work");
    expect(pushedNames()).not.toContain("AGENTS.md");
    const again = await consoleOf().cli(SETUP, { env: THERE, machine: machineAt(checkout) });
    expect(again.out()).toContain("Your desk is on main of acme/desk-mira.\n");
    expect(again.out()).not.toContain("lacks nothing");
  });

  it("pushes no commit of the agent's, names those it would have to, and commits nothing over them", async () => {
    withReadme();
    checkout = cloned("desk-mira");
    const machine = machineAt(checkout);
    writeFileSync(join(checkout, "half.md"), "Half done.\n");
    git(checkout, "add", "half.md");
    git(checkout, "commit", "--quiet", "-m", "Half done, not to be pushed");
    const head = git(checkout, "rev-parse", "HEAD");
    const { calls, cli } = consoleOf();
    const run = await cli(SETUP, { env: THERE, machine, exit: EXIT.failed });
    expect(run.err()).toContain("Nothing was pushed: files of the desk are to go to main of acme");
    expect(run.err()).toContain(
      `and so would these commits of yours, which it does not have: ${head.slice(0, 7)} Half done, not to be pushed. Push them to main yourself`,
    );
    expect(pushedNames()).toEqual(["README.md"]);
    expect(git(checkout, "rev-parse", "HEAD")).toBe(head);
    // The session is where it is, desk or none.
    expect(said(calls)).toEqual([
      { settings: { cloud: { session: "https://claude.ai/code/session_01abc" } }, revision: 3 },
    ]);
    // Pushed by the agent itself, the line goes on where it stopped.
    git(checkout, "push", "--quiet", "origin", "HEAD:main");
    await consoleOf().cli(SETUP, { env: THERE, machine });
    expect(pushedNames()).toEqual([...DESK_FILES, "half.md"].sort());
    // Where the desk lacks nothing there, what the agent has under way is no concern of the line's.
    git(checkout, "commit", "--quiet", "--allow-empty", "-m", "Under way");
    const third = await consoleOf().cli(SETUP, { env: THERE, machine });
    expect(third.out()).toContain(
      "main of acme/desk-mira has your desk, but not 1 commit of yours",
    );
    expect(git(host, "log", "-1", "--format=%s", "main")).toBe("Set the desk up");
  });

  it("knows a commit of its own by what it touches too: one of the agent's that is called the same is named", async () => {
    withReadme();
    checkout = cloned("desk-mira");
    const commit = (name: string, ...message: string[]): void => {
      writeFileSync(join(checkout, name), "Half done.\n");
      git(checkout, "add", name);
      git(checkout, "commit", "--quiet", ...message.flatMap((part) => ["-m", part]));
    };
    commit("half.md", "Set the desk up");
    commit("notes.md", "Notes", "Set the desk up");
    for (const count of [1, 2, 3, 4]) {
      commit(`more-${count}.md`, `More ${count}`);
    }
    const there = { env: THERE, machine: machineAt(checkout), exit: EXIT.failed };
    const run = await consoleOf().cli(SETUP, there);
    expect(run.err()).toMatch(
      /: \w{7} More 4; \w{7} More 3; \w{7} More 2; \w{7} More 1; \w{7} Notes; and 1 more\. Push/,
    );
    git(checkout, "reset", "--quiet", "--hard", "HEAD~5");
    const alone = await consoleOf().cli(SETUP, there);
    expect(alone.err()).toMatch(
      /does not have: \w{7} Set the desk up\. Push them to main yourself/,
    );
    expect(pushedNames()).toEqual(["README.md"]);
  });

  /** A machine whose git answers otherwise where it is asked for one thing. */
  const whoseGit = (
    cwd: string,
    answers: (args: readonly string[], real: () => Promise<Ran>) => Promise<Ran> | undefined,
  ): SetupMachine => {
    const real = machineAt(cwd);
    return {
      ...real,
      run: (command, args, options) => {
        const ran = () => real.run(command, args, options);
        return answers(args, ran) ?? ran();
      },
    };
  };

  it("goes on to the push where another run at the same moment committed the very same", async () => {
    withReadme();
    checkout = cloned("desk-mira");
    const machine = whoseGit(checkout, async (args, real) => {
      const ran = await real();
      return args.includes("commit") ? { ...ran, code: 1, out: "nothing to commit" } : ran;
    });
    await consoleOf().cli(SETUP, { env: THERE, machine });
    expect(pushedNames()).toEqual([...DESK_FILES].sort());
    // One that is at it still, and holds the checkout meanwhile.
    withReadme();
    rmSync(checkout, { recursive: true, force: true, maxRetries: 5 });
    checkout = cloned("desk-mira");
    let other: Promise<unknown> = Promise.resolve();
    const locked = whoseGit(checkout, (args, real) => {
      if (!args.includes("commit")) {
        return undefined;
      }
      other = new Promise((resolve) => setTimeout(resolve, 200)).then(real);
      const err = "fatal: Unable to create '/desk/.git/index.lock': File exists.";
      return Promise.resolve({ code: 128, out: "", err });
    });
    await consoleOf().cli(SETUP, { env: THERE, machine: locked });
    await other;
    expect(pushedNames()).toEqual([...DESK_FILES].sort());
    // One that failed for another reason is said, and nothing is pushed over it.
    withReadme();
    rmSync(checkout, { recursive: true, force: true, maxRetries: 5 });
    checkout = cloned("desk-mira");
    const failing = whoseGit(checkout, (args) =>
      args.includes("commit")
        ? Promise.resolve({ code: 128, out: "", err: "fatal: unable to write new index file" })
        : undefined,
    );
    const run = await consoleOf().cli(SETUP, { env: THERE, machine: failing, exit: EXIT.failed });
    expect(run.err()).toContain("could not be committed: fatal: unable to write new index file");
    expect(run.err()).toContain("Run this again, or commit and push them yourself.");
    expect(pushedNames()).toEqual(["README.md"]);
  });

  it("tells a rule of the branch from a host that is not reached and from an app that is not let in, each with the host's own words", async () => {
    withReadme();
    checkout = cloned("desk-mira");
    const machine = machineAt(checkout);
    const hook = join(host, "hooks", "pre-receive");
    mkdirSync(join(host, "hooks"), { recursive: true });
    const refuses = [
      "#!/bin/sh",
      'echo "error: GH006: Protected branch update failed for refs/heads/main." >&2',
      'echo "error: Changes must be made through a pull request." >&2',
      "exit 1",
      "",
    ].join("\n");
    writeFileSync(hook, refuses, { mode: 0o755 });
    const ruled = await consoleOf().cli(SETUP, { env: THERE, machine, exit: EXIT.failed });
    expect(ruled.err()).toContain(
      "the rules of acme/desk-mira do not let it be pushed to main: remote: error: GH006",
    );
    expect(ruled.err()).toContain("Changes must be made through a pull request.");
    expect(ruled.err()).toContain("open a pull request to main; or ask whoever set you up");
    expect(ruled.err()).not.toContain("Repository access");
    // No question of git's is waited for: nobody is there to answer it. And its words are read here.
    const asked: string[] = [];
    const cut = "fatal: unable to access 'https://github.com/acme/desk-mira/': ";
    const errorOf = async (says: string, env: Readonly<Record<string, string>>) => {
      const real = whoseGit(checkout, (args) =>
        args.includes("ls-remote")
          ? Promise.resolve({ code: 128, out: "", err: `${cut}${says}\n` })
          : undefined,
      );
      const away: SetupMachine = {
        ...real,
        run: (command, args, options) => {
          asked.push(`${options?.env?.GIT_TERMINAL_PROMPT} ${options?.env?.LC_ALL}`);
          return real.run(command, args, options);
        },
      };
      return (await consoleOf().cli(SETUP, { env, machine: away, exit: EXIT.failed })).err();
    };
    for (const says of [
      "Could not resolve host: github.com",
      "Failed to connect to github.com port 443: Connection refused",
      "CONNECT tunnel failed, response 403",
    ]) {
      const claude = await errorOf(says, THERE);
      expect(claude).toContain(`was not reached from this machine: ${cut}${says}\n`);
      expect(claude).toContain(
        "or put github.com under “Allowed domains”. It holds here a minute later: then run this again.\n",
      );
      expect(claude).not.toContain("Repository access");
      const codex = await errorOf(says, SIGNED_IN);
      expect(codex).toContain("“Additional allowed domains”. Then publish it again and press “New");
      expect(codex).toContain("this one may go on with what it began with.\n");
    }
    expect(new Set(asked)).toEqual(new Set(["0 C"]));
    git(checkout, "config", "remote.origin.url", "git@git.example.com:acme/desk-mira.git");
    const another = await errorOf("Could not resolve host: git.example.com", THERE);
    expect(another).toContain("or put git.example.com under “Allowed domains”");
    git(checkout, "config", "remote.origin.url", "https://github.com/acme/desk-mira");
    const refused = await errorOf("The requested URL returned error: 403", THERE);
    expect(refused).toContain(`did not take it: ${cut}The requested URL returned error: 403\n`);
    expect(refused).toContain("add acme/desk-mira under “Repository access”. Then run this again.");
  });

  it("calls a push that another was quicker than no rule of the branch", async () => {
    withReadme();
    checkout = cloned("desk-mira");
    const err =
      " ! [remote rejected] HEAD -> main (cannot lock ref 'refs/heads/main': is at 1 but expected 2)\nerror: failed to push some refs";
    const machine = whoseGit(checkout, (args) =>
      args.includes("push") ? Promise.resolve({ code: 1, out: "", err }) : undefined,
    );
    const run = await consoleOf().cli(SETUP, { env: THERE, machine, exit: EXIT.failed });
    expect(run.err()).toContain("Bring it in (git pull --rebase origin main) and run this again.");
    expect(run.err()).not.toContain("rules");
  });

  it("looks whether git reads the checkout before anything is written, and says what has it read", async () => {
    withReadme();
    checkout = cloned("desk-mira");
    const err = [
      "fatal: detected dubious ownership in repository at '/desk'",
      "To add an exception for this directory, call:",
      "",
      "\tgit config --global --add safe.directory /desk",
    ].join("\n");
    // git reads its own settings all the same, and says nothing of those it leaves out.
    const machine = whoseGit(join(dir, "home"), (args) =>
      Promise.resolve(
        args.includes("config") ? { code: 1, out: "", err: "" } : { code: 128, out: "", err },
      ),
    );
    const repository = "acme/desk-mira";
    for (const [name, cloud] of [
      ["desk-mira", {}],
      ["desk-mira", { repository }],
      ["mine", { repository }],
    ] as const) {
      rmSync(checkout, { recursive: true, force: true, maxRetries: 5 });
      checkout = cloned(name);
      const { calls, cli } = consoleOf({
        "GET /api/v1/agents/me/settings": keeps({ driver: "claude-cloud", cloud }),
      });
      const run = await cli(SETUP, { env: THERE, machine, exit: EXIT.failed });
      expect(run.err()).toContain(`In ${checkout}: git does not read this checkout, since another`);
      expect(run.err()).toContain(
        `(git config --global --add safe.directory '${checkout}') and run this again.`,
      );
      expect(said(calls)).toHaveLength(1);
      untouched(checkout);
      expect(existsSync(atHome())).toBe(false);
    }
  });

  it("prints no token of a remote's address, in whatever git says of it", async () => {
    withReadme();
    const token = "g".repeat(24);
    checkout = cloned("desk-mira", `https://${token}@github.com/acme/desk-mira`);
    const machine = whoseGit(checkout, (args) =>
      args.includes("ls-remote")
        ? Promise.resolve({
            code: 128,
            out: "",
            err: `fatal: could not read Password for 'https://${token}@github.com': terminal prompts disabled\n`,
          })
        : undefined,
    );
    const run = await consoleOf().cli(SETUP, { env: THERE, machine, exit: EXIT.failed });
    expect(run.err()).toContain("could not read Password for 'https://github.com'");
    expect(run.err()).not.toContain(token);
  });

  it("says of a desk at another git host that the console does not name its repository", async () => {
    withReadme();
    const token = "g".repeat(24);
    checkout = cloned("desk-mira", `https://${token}@git.example.com/acme/desk-mira`);
    const { calls, cli } = consoleOf();
    const run = await cli(SETUP, { env: THERE, machine: machineAt(checkout) });
    expect(pushedNames()).toEqual([...DESK_FILES].sort());
    expect(run.out()).toContain(
      "do not name its repository, since they take one of github.com alone and this is https://git.example.com/acme/desk-mira.",
    );
    expect(run.out()).not.toContain(token);
    expect(said(calls)).toEqual([
      { settings: { cloud: { session: "https://claude.ai/code/session_01abc" } }, revision: 3 },
    ]);
  });

  it("commits as the account at an address that is nobody's where it has no login, and at its own where its login is one", async () => {
    for (const [login, author] of [
      [noLoginOf("mira"), "Mira <mira@console.test>"],
      ["mira@acme.test", "Mira <mira@acme.test>"],
    ]) {
      withReadme();
      checkout = cloned("desk-mira");
      const me = { ...MIRA, person: { ...MIRA.person, login } };
      const { cli } = consoleOf({ "GET /api/v1/me": { body: me } });
      await cli(SETUP, { env: THERE, machine: machineAt(checkout) });
      expect(git(host, "log", "-1", "--format=%an <%ae>", "main")).toBe(author);
      rmSync(checkout, { recursive: true, force: true, maxRetries: 5 });
    }
  });

  it("says in a sentence what could not be written, and writes nothing where there is no git", async () => {
    withReadme();
    checkout = cloned("desk-mira");
    writeFileSync(join(checkout, ".claude"), "");
    const run = await consoleOf().cli(SETUP, {
      env: THERE,
      machine: machineAt(checkout),
      exit: EXIT.failed,
    });
    expect(run.err()).toContain(
      `${join(checkout, ".claude", "settings.json")} could not be written (`,
    );
    expect(run.err()).toContain("and nothing was pushed.");
    expect(pushedNames()).toEqual(["README.md"]);
    rmSync(checkout, { recursive: true, force: true, maxRetries: 5 });
    checkout = cloned("desk-mira");
    const none = await consoleOf().cli(SETUP, {
      env: THERE,
      machine: whoseGit(checkout, () =>
        Promise.resolve({ code: null, out: "", err: "spawn git ENOENT" }),
      ),
      exit: EXIT.failed,
    });
    expect(none.err()).toContain(
      "git does not run on this machine (spawn git ENOENT), and nothing was",
    );
    untouched(checkout);
  });

  /** A checkout with something of a project's in it. */
  const project = (name: string): string => {
    const at = cloned(name);
    writeFileSync(join(at, "index.js"), "");
    return at;
  };
  /** A checkout that is a desk, by the line its `AGENTS.md` begins with. */
  const deskAt = (name: string, says: string): string => {
    const at = cloned(name);
    writeFileSync(join(at, "AGENTS.md"), `# AGENTS.md\n\n## Who I am\n\n${says}\n`);
    writeFileSync(join(at, "runner.json"), "{}\n");
    return at;
  };
  const untouched = (at: string) => {
    expect(existsSync(join(at, "CLAUDE.md")), at).toBe(false);
  };
  const failing = async (machine: SetupMachine, ...more: string[]): Promise<string> => {
    const { calls, cli } = consoleOf();
    const args = [...SETUP.split(" "), ...more];
    const run = await cli(args, { env: THERE, machine, exit: EXIT.failed });
    // Named all the same: a word sent to the session reaches the agent, and the page waits for it.
    expect(said(calls)).toEqual([
      { settings: { cloud: { session: "https://claude.ai/code/session_01abc" } }, revision: 3 },
    ]);
    expect(pushedNames()).toEqual(["README.md"]);
    return run.err();
  };

  it("takes the checkout of the repository the settings name, and no other by a guess", async () => {
    withReadme();
    const settled = { driver: "claude-cloud", cloud: { repository: "Acme/desk-mira" } };
    const named = (over: object = {}) =>
      consoleOf({ "GET /api/v1/agents/me/settings": keeps({ ...settled, ...over }) });
    // A project that was made a moment ago has nothing in it either.
    const shop = cloned("shop", "https://github.com/acme/shop");
    const there = { env: THERE, machine: machineAt(shop) };
    const { calls, cli } = named();
    const run = await cli(SETUP, { ...there, exit: EXIT.failed });
    expect(run.err()).toContain(
      `What is checked out here is of another repository: ${shop} (acme/shop). Nothing was written. Your desk is a checkout of Acme/desk-mira, as your settings at the console say. Where your product lets you add a repository to this session, add Acme/desk-mira and run this again;`,
    );
    expect(run.err()).toContain("name its folder with --desk <dir>.");
    expect(said(calls)).toEqual([
      {
        settings: {
          cloud: {
            repository: "Acme/desk-mira",
            session: "https://claude.ai/code/session_01abc",
          },
        },
        revision: 3,
      },
    ]);
    untouched(shop);
    expect(pushedNames()).toEqual(["README.md"]);
    // Its own beside it, whatever it is called and holds.
    const desk = project("mine");
    await named().cli(SETUP, there);
    expect(existsSync(join(desk, "AGENTS.md"))).toBe(true);
    untouched(shop);
    // Of two of its repository the one it is run in, as in a second tree the agent made of its desk.
    withReadme();
    const second = cloned("second");
    await named().cli(SETUP, { env: THERE, machine: machineAt(second) });
    expect(existsSync(join(second, "AGENTS.md"))).toBe(true);
    const neither = await named().cli(SETUP, { ...there, exit: EXIT.failed });
    expect(neither.err()).toContain("More than one checkout here could be the desk: ");
    // One that has a desk's two files and does not say whose is a project's, or another account's.
    rmSync(second, { recursive: true, force: true, maxRetries: 5 });
    rmSync(desk, { recursive: true, force: true, maxRetries: 5 });
    writeFileSync(join(shop, "runner.json"), "{}\n");
    writeFileSync(join(shop, "AGENTS.md"), "I am Otto, and look after the orders.\n");
    withReadme();
    const others = await named().cli(SETUP, { ...there, exit: EXIT.failed });
    expect(others.err()).toContain(
      `of another repository: ${shop} (acme/shop). Nothing was written.`,
    );
    expect(pushedNames()).toEqual(["README.md"]);
    untouched(shop);
    rmSync(join(shop, "AGENTS.md"));
    // And the other by its name alone.
    await named().cli([...SETUP.split(" "), "--desk", shop], there);
    expect(existsSync(join(shop, "AGENTS.md"))).toBe(true);
  });

  it("takes a desk whose repository has another name by now by what it says of itself, and then by its own name", async () => {
    withReadme();
    const { cli } = consoleOf({
      "GET /api/v1/agents/me/settings": keeps({ cloud: { repository: "acme/desk-of-old" } }),
    });
    const there = { env: THERE, machine: machineAt(join(dir, "home")) };
    const own = deskAt("mine", "I am Mira (@mira), an agent account of Acme.");
    const called = project("desk-mira");
    await cli(SETUP, there);
    expect(existsSync(join(own, "CLAUDE.md"))).toBe(true);
    untouched(called);
    withReadme();
    rmSync(own, { recursive: true, force: true, maxRetries: 5 });
    await cli(SETUP, there);
    expect(existsSync(join(called, "CLAUDE.md"))).toBe(true);
  });

  it("finds the desk in the folders providers check out into, from a session that began in none of them", async () => {
    withReadme();
    checkout = cloned(join("..", "provider", "desk-mira"));
    const real = machineAt(join(dir, "home"));
    const machine: SetupMachine = {
      ...real,
      path: (first = "", ...rest) =>
        first === "/workspace" ? real.path(dir, "provider", ...rest) : real.path(first, ...rest),
      list: (path) => real.list(path === "/workspace" ? join(dir, "provider") : path),
    };
    await consoleOf().cli(SETUP, { env: THERE, machine });
    expect(existsSync(join(checkout, "AGENTS.md"))).toBe(true);
  });

  it("takes no project's checkout for the desk, one that is called as if it were a desk's among them", async () => {
    withReadme();
    for (const name of ["shop", "desk-booking", "desk", "desk-mira-old"]) {
      checkout = project(name);
      expect(await failing(machineAt(checkout))).toContain(
        `What is checked out here is no desk of yours: ${checkout}. Nothing was written. Your desk is a checkout`,
      );
      untouched(checkout);
      rmSync(checkout, { recursive: true, force: true, maxRetries: 5 });
    }
  });

  it("finds the desk beside the project the session is in, by its own name, and one with nothing in it by any", async () => {
    for (const name of ["desk-mira", "mira-home"]) {
      withReadme();
      // Neither in the home directory nor where a provider keeps them: in the folder above.
      const work = join("..", "work");
      checkout = project(join(work, "shop"));
      mkdirSync(join(checkout, "src"));
      const desk = cloned(join(work, name));
      if (name === "desk-mira") {
        writeFileSync(join(desk, "notes.md"), "Mine.\n");
      }
      await consoleOf().cli(SETUP, { env: THERE, machine: machineAt(join(checkout, "src")) });
      expect(existsSync(join(desk, "AGENTS.md")), name).toBe(true);
      untouched(checkout);
      rmSync(join(dir, "work"), { recursive: true, force: true, maxRetries: 5 });
    }
  });

  it("takes the one that is a desk before the one that is called so, and that before a bare one", async () => {
    withReadme();
    const desk = deskAt("before", "Mira, and I like short words.");
    const called = project("desk-mira");
    const bare = cloned("bare");
    const machine = machineAt(join(dir, "home"));
    await consoleOf().cli(SETUP, { env: THERE, machine });
    expect(existsSync(join(desk, "CLAUDE.md"))).toBe(true);
    untouched(called);
    withReadme();
    rmSync(desk, { recursive: true, force: true, maxRetries: 5 });
    await consoleOf().cli(SETUP, { env: THERE, machine });
    expect(existsSync(join(called, "CLAUDE.md"))).toBe(true);
    untouched(bare);
  });

  it("takes neither of two that are alike, and names them", async () => {
    withReadme();
    const two = [cloned("one"), cloned("two")];
    // Nor the one it is run in: nothing says that this is the account's.
    for (const at of [join(dir, "home"), ...two]) {
      const err = await failing(machineAt(at));
      expect(err).toContain("More than one checkout here could be the desk: ");
      for (const one of two) {
        expect(err).toContain(one);
        untouched(one);
      }
    }
  });

  it("writes nothing into another account's desk, named or not, and says whose it is", async () => {
    withReadme();
    const others = deskAt("desk-mira", "I am Noor (@noor), a builder, an agent account of Acme.");
    const machine = machineAt(others);
    const err = await failing(machine);
    expect(err).toContain(`no desk of yours: ${others} (the desk of @noor). Nothing was written.`);
    // What a session can do by itself, before a person is asked.
    expect(err).toContain("Where your product lets you add a repository to this session, add that");
    expect(await failing(machine, "--desk", others)).toContain(`${others} is the desk of @noor.`);
    untouched(others);
    // Beside its own, by its first line, whatever either is called.
    const own = deskAt("mine", "I am Mira (@mira), an agent account of Acme.");
    await consoleOf().cli(SETUP, { env: THERE, machine });
    expect(existsSync(join(own, "CLAUDE.md"))).toBe(true);
    untouched(others);
  });

  it("takes one that is named for the desk, whatever it holds", async () => {
    withReadme();
    checkout = project("shop");
    const machine = machineAt(checkout);
    await consoleOf().cli([...SETUP.split(" "), "--desk", checkout], { env: THERE, machine });
    expect(existsSync(join(checkout, "AGENTS.md"))).toBe(true);
  });

  it("says what one thing a person presses where the repository does not take the push, and names the session all the same", async () => {
    withReadme();
    checkout = cloned("desk-mira");
    rmSync(host, { recursive: true, force: true, maxRetries: 5 });
    const { calls, cli } = consoleOf();
    const run = await cli(SETUP, {
      env: THERE,
      machine: machineAt(checkout),
      exit: EXIT.failed,
    });
    expect(run.err()).toContain("acme/desk-mira did not take it: ");
    expect(run.err()).toContain(
      "open https://github.com/settings/installations, choose your product's app, “Configure”, and add acme/desk-mira under “Repository access”",
    );
    expect(said(calls)).toEqual([
      { settings: { cloud: { session: "https://claude.ai/code/session_01abc" } }, revision: 3 },
    ]);
    expect(git(checkout, "status", "--porcelain")).toBe("");
  });

  it("has the agent bring in what its repository holds besides", async () => {
    withReadme();
    checkout = cloned("desk-mira");
    const there = { env: THERE, machine: machineAt(checkout) };
    // The desk was committed here while its host took nothing, and another's commit went there since.
    rmSync(host, { recursive: true, force: true, maxRetries: 5 });
    await consoleOf().cli(SETUP, { ...there, exit: EXIT.failed });
    withReadme();
    const other = cloned("other");
    writeFileSync(join(other, "notes.md"), "Mine.\n");
    git(other, "add", "-A");
    git(other, "commit", "--quiet", "-m", "Notes");
    git(other, "push", "--quiet", "origin", "HEAD:main");
    rmSync(other, { recursive: true, force: true, maxRetries: 5 });
    const run = await consoleOf().cli(SETUP, { ...there, exit: EXIT.failed });
    expect(run.err()).toContain("Bring it in (git pull --rebase origin main) and run this again.");
    git(checkout, "pull", "--quiet", "--rebase", "origin", "main");
    await consoleOf().cli(SETUP, there);
    expect(pushedNames()).toEqual([...DESK_FILES, "notes.md"].sort());
  });

  it("writes the desk of the other product without the hook, and names no session of it", async () => {
    withReadme();
    checkout = cloned("desk-mira");
    const cloud = { environment: "env-7" };
    const { calls, cli } = consoleOf({
      "GET /api/v1/agents/me/settings": keeps({ driver: "codex-cloud", cloud }),
    });
    await cli(SETUP, { env: SIGNED_IN, machine: machineAt(checkout) });
    expect(pushedNames()).toEqual(DESK_FILES.filter((path) => !path.startsWith(".claude/")).sort());
    expect(existsSync(atHome())).toBe(false);
    expect(said(calls)).toEqual([
      { settings: { cloud: { ...cloud, repository: "acme/desk-mira" } }, revision: 3 },
    ]);
  });

  it("goes by the product at work here before the one the settings name, which an account that moves has still", async () => {
    // From Claude Code on a machine to Codex's cloud, whose machine says it is Codex's.
    withReadme();
    checkout = cloned("desk-mira");
    const codex = { ...SIGNED_IN, CODEX_ENVIRONMENT_ID: `asenvcfg_${"0a".repeat(16)}` };
    const settled = (driver: string) =>
      consoleOf({ "GET /api/v1/agents/me/settings": keeps({ driver }) });
    await settled("claude-code").cli(SETUP, { env: codex, machine: machineAt(checkout) });
    expect(pushedNames()).toEqual(DESK_FILES.filter((path) => !path.startsWith(".claude/")).sort());
    // Nor does its script leave anything of the other's on the machine.
    const { CODEX_ENVIRONMENT_ID } = codex;
    await consoleOf().cli(SETUP, { env: { CODEX_ENVIRONMENT_ID }, machine: machineAt(checkout) });
    expect(existsSync(atHome())).toBe(false);
    rmSync(checkout, { recursive: true, force: true, maxRetries: 5 });
    // And the other way, from Codex and from a machine: where a session of Claude Code runs it.
    for (const driver of ["codex-cloud", "codex-cli"]) {
      withReadme();
      checkout = cloned("desk-mira");
      await settled(driver).cli(SETUP, { env: THERE, machine: machineAt(checkout) });
      expect(pushedNames(), driver).toEqual([...DESK_FILES].sort());
      expect(pushed("README.md")).toContain(`${CLOUD_SETUP} || true`);
      rmSync(checkout, { recursive: true, force: true, maxRetries: 5 });
    }
  });

  it("commits the hook of a desk that was a machine's, whose own .gitignore leaves its folder out", async () => {
    withReadme();
    checkout = cloned("desk-mira");
    writeFileSync(join(checkout, ".gitignore"), ".claude/\n");
    git(checkout, "add", "-A");
    git(checkout, "commit", "--quiet", "-m", "Mine");
    git(checkout, "push", "--quiet", "origin", "HEAD:main");
    await consoleOf().cli(SETUP, { env: THERE, machine: machineAt(checkout) });
    expect(stops(pushed(".claude/settings.json"))).toEqual(["console agent record"]);
    expect(pushed(".gitignore")).toBe(".claude/");
  });

  it("leaves settings of the product that are there and do not read", async () => {
    withReadme();
    checkout = cloned("desk-mira");
    mkdirSync(join(atHome(), ".."), { recursive: true });
    writeFileSync(atHome(), '{ "model": "opus" }\n');
    const real = machineAt(checkout);
    const machine: SetupMachine = {
      ...real,
      read: (path) => (path === atHome() ? Promise.resolve(undefined) : real.read(path)),
    };
    const run = await consoleOf().cli(SETUP, { env: THERE, machine });
    expect(run.out()).toContain(`${atHome()} does not read as settings and is left as it is`);
    expect(run.out()).toContain('Add under its "hooks": "Stop": [');
    expect(readFileSync(atHome(), "utf8")).toBe('{ "model": "opus" }\n');
  });

  it("asks once more where the settings are changed meanwhile, and no more", async () => {
    withReadme();
    checkout = cloned("desk-mira");
    const { calls, cli } = consoleOf({
      "PATCH /api/v1/agents/me/settings": refusalOf(
        409,
        "agent.settings_changed",
        "They were changed meanwhile.",
      ),
    });
    const run = await cli(SETUP, { env: THERE, machine: machineAt(checkout) });
    expect(said(calls)).toHaveLength(2);
    expect(run.out()).toContain("The console did not take where you work (agent.settings_changed");
  });

  it("puts one session in the place of another and says so, and says on what a person changed meanwhile", async () => {
    withReadme();
    checkout = cloned("desk-mira");
    const { calls, cli } = consoleOf({
      "GET /api/v1/agents/me/settings": [
        keeps({ driver: "claude-cloud", cloud: { session: "session_01old" } }),
        keeps({ driver: "claude-cloud", cloud: { session: "session_01other" } }, 5),
      ],
      "PATCH /api/v1/agents/me/settings": [
        refusalOf(409, "agent.settings_changed", "They were changed meanwhile."),
        keeps({}, 6),
      ],
    });
    const run = await cli(SETUP, { env: THERE, machine: machineAt(checkout) });
    expect(run.out()).toContain("It is in the place of session_01other.");
    expect(said(calls).map((body) => (body as { revision: number }).revision)).toEqual([3, 5]);
  });

  it("is the agent account's own to run, with the desk's folder and no other word of a setup", async () => {
    withReadme();
    checkout = cloned("desk-mira");
    const machine = machineAt(checkout);
    const person = await consoleOf({ "GET /api/v1/me": { body: ME } }).cli(SETUP, {
      env: THERE,
      machine,
      exit: EXIT.failed,
    });
    expect(person.err()).toContain("A desk is set up by the agent account it is of");
    // Nor by a token the account made, which opens none of its secrets and reports no turn.
    const token = { ...MIRA, session: null };
    const helper = await consoleOf({ "GET /api/v1/me": { body: token } }).cli(SETUP, {
      env: THERE,
      machine,
      exit: EXIT.failed,
    });
    expect(helper.err()).toContain("A desk is set up by the agent account it is of");
    expect(existsSync(join(checkout, "AGENTS.md"))).toBe(false);
    await consoleOf().refuses(`${SETUP} --refresh`, "--cloud goes with --desk alone", {
      env: THERE,
      machine,
    });
  });

  it("tells an agent that began in another environment than its own so before anything else, with where its own is", async () => {
    withReadme();
    checkout = cloned("desk-mira");
    const { CLAUDE_CODE_REMOTE_SESSION_ID } = THERE;
    for (const env of [{ CLAUDE_CODE_REMOTE_SESSION_ID }, { CLAUDECODE: "1" }]) {
      const { calls, cli } = consoleOf();
      const run = await cli(SETUP, { env, machine: machineAt(checkout), exit: EXIT.failed });
      expect(run.err()).toContain("This session began in an environment that is not yours");
      expect(run.err()).toContain("The environment called Default is such a one");
      expect(run.err()).toContain("at https://claude.ai/code#settings/claude-code");
      expect(calls).toEqual([]);
      expect(git(checkout, "status", "--porcelain")).toBe("");
    }
  });

  it("has an agent whose variables let nobody in ask for new ones, and sends it to no sign-in on the machine", async () => {
    withReadme();
    checkout = cloned("desk-mira");
    const machine = machineAt(checkout);
    const ended = consoleOf({
      "GET /api/v1/me": refusalOf(401, "auth.required", "Sign in to go on."),
    });
    const run = await ended.cli(SETUP, { env: THERE, machine, exit: EXIT.failed });
    expect(run.err()).toContain("The console does not know this environment's CONSOLE_TOKEN");
    const { CONSOLE_URL, CONSOLE_TOKEN } = SIGNED_IN;
    const said = [run.err()];
    for (const half of [{ CONSOLE_URL }, { CONSOLE_TOKEN }]) {
      const { calls, cli } = consoleOf();
      const lacks = await cli(SETUP, { env: half, machine, exit: EXIT.failed });
      expect(lacks.err()).toMatch(/has CONSOLE_(?:URL|TOKEN) and no CONSOLE_(?:TOKEN|URL)/);
      expect(calls).toEqual([]);
      said.push(lacks.err());
    }
    for (const err of said) {
      expect(err).toContain("make the variables anew on your page at the console");
      expect(err).not.toContain("console login");
      expect(err).not.toContain(String(CONSOLE_TOKEN));
    }
    expect(run.err()).toContain(`(${ORIGIN}/agents)`);
    expect(run.err()).toContain("at https://claude.ai/code#settings/claude-code");
    expect(said[1]).toContain(`(${ORIGIN}/agents)`);
    expect(said[1]).toContain("at https://chatgpt.com/settings/codex-cloud");
    // A session of Claude Code's is begun by a person; a conversation of Codex's by the console.
    expect(run.err()).toContain("run this again in a session begun since");
    expect(said[1]).toContain("press “New conversation” on your page at the console");
    expect(said[1]).not.toContain("a session begun since");
    expect(existsSync(join(checkout, "AGENTS.md"))).toBe(false);
  });

  it("says what a person changes, and where, when the console does not answer from there", async () => {
    withReadme();
    checkout = cloned("desk-mira");
    const away = async () => {
      throw new TypeError("fetch failed");
    };
    const errorOf = async (env: Readonly<Record<string, string>>): Promise<string> => {
      const machine = machineAt(checkout);
      return (await cliAt(away, SETUP, { env, machine, exit: EXIT.failed })).err();
    };
    const claude = await errorOf({ ...THERE, HTTPS_PROXY: "http://proxy:8080" });
    expect(claude).toContain(`${ORIGIN} does not answer from this machine`);
    expect(claude).toContain("NODE_USE_ENV_PROXY=1");
    expect(claude).toContain(
      "at https://claude.ai/code#settings/claude-code, and under “Network access” choose “Full”, or put console.test under “Allowed domains”. It holds here a minute later: then run this again.\n",
    );
    const codex = await errorOf({ ...SIGNED_IN, NODE_USE_ENV_PROXY: "1", HTTPS_PROXY: "http://p" });
    expect(codex).not.toContain("NODE_USE_ENV_PROXY");
    expect(codex).toContain("at https://chatgpt.com/settings/codex-cloud");
    expect(codex).toContain("or put console.test under “Additional allowed domains”");
    expect(codex).toContain("publish it again and press “New conversation” on your page");
    // The new one runs the line by itself: this one is sent into no second try.
    expect(codex).toContain("this one may go on with what it began with.\n");
  });
});

describe("the repository a checkout is of", () => {
  it("is read from its address at the git host and from a provider's proxy on the machine", () => {
    for (const [remote, named] of [
      ["https://github.com/acme/desk-mira.git", "acme/desk-mira"],
      ["https://x-access-token@github.com/acme/desk-mira", "acme/desk-mira"],
      ["git@github.com:acme/desk-mira.git", "acme/desk-mira"],
      ["http://local_proxy@127.0.0.1:41234/git/acme/desk-mira", "acme/desk-mira"],
      ["https://git.example.com/acme/desk-mira", undefined],
      ["/srv/desk-mira.git", undefined],
    ] as const) {
      expect(repositoryOf(remote), remote).toBe(named);
    }
  });
});
