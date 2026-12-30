import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Left, lookBehind } from "./move.js";
import { createSetupMachine, type SetupMachine } from "./setup-machine.js";

// What stays behind as an account moves (ADR-0392), asked of a git that is there: what one says
// of a checkout is not what somebody writes down that it says, of a worktree least of all.

// Some thirty calls of git a test, each of which is a second on a machine that is busy.
describe("the look at a desk, by git itself", { timeout: 120_000 }, () => {
  let dir: string;
  let desk: string;
  let machine: SetupMachine;
  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "console-move-"));
    desk = join(dir, "desk");
    machine = createSetupMachine(
      {
        // Nothing of a git that started this one, and no configuration of the machine's.
        ...Object.fromEntries(
          // biome-ignore lint/style/noProcessEnv: where git is on this machine, its PATH alone says
          Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")),
        ),
        HOME: dir,
        USERPROFILE: dir,
        XDG_CONFIG_HOME: dir,
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_AUTHOR_NAME: "Mira",
        GIT_AUTHOR_EMAIL: "mira@example.com",
        GIT_COMMITTER_NAME: "Mira",
        GIT_COMMITTER_EMAIL: "mira@example.com",
      },
      undefined,
    );
    await pushed(desk, { "runner.json": "{}", ".gitignore": "/work/\n/.claude/worktrees/\n" });
    await pushed(join(desk, "work", "app"), {
      "app.ts": "",
      ".gitignore": ".env\nnode_modules/\n/.claude/worktrees/\n",
    });
  }, 120_000);
  afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

  const git = async (folder: string, ...args: readonly string[]): Promise<string> => {
    const ran = await machine.run("git", ["-C", folder, "-c", "core.autocrlf=false", ...args]);
    if (ran.code !== 0) {
      throw new Error(`git ${args.join(" ")}: ${ran.err}`);
    }
    return ran.out.trim();
  };
  const write = (folder: string, files: Readonly<Record<string, string>>): void => {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(folder, name)), { recursive: true });
      writeFileSync(join(folder, name), text);
    }
  };
  const commit = async (folder: string, files: Readonly<Record<string, string>>): Promise<void> => {
    write(folder, files);
    await git(folder, "add", "--all");
    await git(folder, "commit", "--quiet", "--message", "A step");
  };
  /** A checkout that holds these files, every one of them at its host. */
  const pushed = async (folder: string, files: Readonly<Record<string, string>>): Promise<void> => {
    mkdirSync(folder, { recursive: true });
    const host = mkdtempSync(join(dir, "host-"));
    await git(host, "init", "--quiet", "--bare");
    await git(folder, "init", "--quiet", "--initial-branch", "main");
    await git(folder, "remote", "add", "origin", host);
    await commit(folder, files);
    await git(folder, "push", "--quiet", "origin", "main");
  };
  const looks = async (root = desk): Promise<Readonly<Record<string, Omit<Left, "what">>>> =>
    Object.fromEntries(
      (
        await lookBehind({
          to: "cloud",
          leaves: ["work", "ignored"],
          settings: {},
          agent: { state: undefined, work: undefined } as never,
          environments: undefined,
          desk: { machine, root },
        })
      ).map(({ what, ...left }) => [what, left]),
    );

  it("finds nothing where all is pushed, what a package manager puts back aside", async () => {
    write(join(desk, "work/app"), { "node_modules/thing/index.js": "" });
    expect(await looks()).toEqual({ work: { looked: "none" }, ignored: { looked: "none" } });
  });

  it("finds what stands in a worktree alone, in a folder its checkout leaves out, the desk's own among them", async () => {
    const app = join(desk, "work", "app");
    const fix = join(app, ".claude", "worktrees", "fix");
    await git(app, "worktree", "add", "--quiet", "--detach", fix);
    await commit(fix, { "fix.ts": "" });
    write(fix, { "note.md": "", ".env": "" });
    const own = join(desk, ".claude", "worktrees", "records");
    await git(desk, "worktree", "add", "--quiet", "-b", "records", own);
    await commit(own, { "records.md": "" });
    write(own, { "more.md": "" });
    expect(await looks()).toEqual({
      work: {
        looked: "found",
        // A commit on a branch is the repository's, and one on none is its worktree's; each once.
        found: [
          "1 commit not pushed",
          ".claude/worktrees/records/: 1 file not committed",
          "work/app/.claude/worktrees/fix/: 1 file not committed, 1 commit not pushed",
        ].join("; "),
      },
      ignored: {
        looked: "found",
        found: [
          "work/app/.claude/worktrees/fix/.env",
          ".claude/worktrees/",
          "work/app/.claude/worktrees/",
        ].join(", "),
      },
    });
  });

  it("finds a file left out by its name in a folder that holds nothing else, on every git", async () => {
    write(join(desk, "work/app"), {
      "data/one/.env": "",
      "packages/web/node_modules/thing/index.js": "",
    });
    write(desk, { "work/a note.md": "" });
    await commit(desk, { ".gitignore": "/work/\n/.claude/worktrees/\n*.local\n" });
    await git(desk, "push", "--quiet", "origin", "main");
    write(desk, { "keys/a b.local": "", "keys/열쇠.local": "" });
    expect(await looks()).toEqual({
      work: { looked: "none" },
      ignored: {
        looked: "found",
        found: "keys/a b.local, keys/열쇠.local, work/a note.md, work/app/data/one/.env",
      },
    });
  });

  it("finds a new file where git is configured to say nothing of one", async () => {
    const app = join(desk, "work", "app");
    const fix = join(desk, "work", "fix");
    await git(app, "worktree", "add", "--quiet", "--detach", fix);
    await git(app, "config", "status.showUntrackedFiles", "no");
    write(app, { "new.ts": "", ".env": "" });
    write(fix, { "note.md": "" });
    const { work, ignored } = await looks();
    expect(work?.found).toBe("work/app/: 1 file not committed; work/fix/: 1 file not committed");
    expect(ignored).toEqual({ looked: "found", found: "work/app/.env" });
  });

  it("names them from the desk where the desk is a folder of a larger checkout", async () => {
    const all = join(dir, "all");
    await pushed(all, { "desk/runner.json": "{}", ".gitignore": "/desk/work/\n*.local\n" });
    write(all, { "desk/work/plan.md": "", "desk/keys/a.local": "", "other/b.local": "" });
    expect(await looks(join(all, "desk"))).toEqual({
      work: { looked: "none" },
      ignored: { looked: "found", found: "keys/a.local, work/plan.md" },
    });
  });

  it("asks one repository once, however many of its worktrees stand at the desk, and the one they are of wherever it is", async () => {
    const elsewhere = join(dir, "elsewhere");
    await pushed(elsewhere, { "site.ts": "" });
    await commit(elsewhere, { "later.ts": "" });
    for (const name of ["one", "two"]) {
      await git(elsewhere, "worktree", "add", "--quiet", "-b", name, join(desk, "work", name));
    }
    write(elsewhere, { "draft.md": "" });
    const { work } = await looks();
    // The commit no remote has is on each of three branches, and is counted once.
    expect(work?.found?.match(/not pushed/g)).toHaveLength(1);
    expect(work?.found).toMatch(/^work\/one\/: 1 commit not pushed; \S*elsewhere\/: 1 file not/);
  });

  it("never says none of a checkout git does not read as one, nor of a worktree git was told to wait for", async () => {
    const app = join(desk, "work", "app");
    const away = join(dir, "away");
    await git(app, "worktree", "add", "--quiet", "--detach", away);
    renameSync(away, join(dir, "unplugged"));
    // Gone for good, where git says so: no file of it is left, and it stands at no commit of its
    // own. A git before 2.31 does not tell it from one that is away.
    const says = (await git(app, "worktree", "list", "--porcelain")).includes("\nprunable ");
    expect((await looks()).work).toEqual({ looked: says ? "none" : "not_looked_at" });
    await git(app, "worktree", "lock", away);
    expect((await looks()).work).toEqual({ looked: "not_looked_at" });
    await git(app, "worktree", "unlock", away);
    // A folder that has a .git with nothing in it: git answers there of the desk around it.
    write(desk, { "work/broken/.git/kept": "", "work/broken/draft.md": "" });
    expect(await looks()).toEqual({
      work: { looked: "not_looked_at" },
      ignored: { looked: "not_looked_at" },
    });
  });

  it("counts a commit a worktree stood at whose folder is gone", async () => {
    const app = join(desk, "work", "app");
    const gone = join(dir, "gone");
    await git(app, "worktree", "add", "--quiet", "--detach", gone);
    await commit(gone, { "fix.ts": "" });
    rmSync(gone, { recursive: true, force: true, maxRetries: 5 });
    expect((await looks()).work?.found).toMatch(/gone\/: 1 commit not pushed/);
  });

  it("says the commit of a worktree git was told to wait for, and that its files were not looked at", async () => {
    const app = join(desk, "work", "app");
    const away = join(dir, "away");
    await git(app, "worktree", "add", "--quiet", "--detach", away);
    await commit(away, { "fix.ts": "" });
    await git(app, "worktree", "lock", away);
    renameSync(away, join(dir, "unplugged"));
    expect((await looks()).work?.found).toMatch(
      /away\/: 1 commit not pushed; and not all of it was looked at$/,
    );
  });
});
