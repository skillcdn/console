import { mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Left, repositoryOfDesk, toPrepare } from "./move.js";
import { createSetupMachine, type SetupMachine } from "./setup-machine.js";

// What an account that moves gets ready (ADR-0392), asked of a git that is there: what one says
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
    await git(host, "init", "--quiet", "--bare", "--initial-branch", "main");
    await git(folder, "init", "--quiet", "--initial-branch", "main");
    await git(folder, "remote", "add", "origin", host);
    await commit(folder, files);
    await git(folder, "push", "--quiet", "origin", "main");
  };
  const looks = async (
    root = desk,
    over: Partial<SetupMachine> = {},
  ): Promise<Readonly<Record<string, Omit<Left, "what">>>> =>
    Object.fromEntries(
      (await toPrepare("cloud", { machine: { ...machine, ...over }, root }))
        .filter(({ what }) => what === "work" || what === "ignored")
        .map(({ what, ...left }) => [what, left]),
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
    const missed = expect.stringMatching(/away\/$/);
    expect((await looks()).work).toEqual(
      says ? { looked: "none" } : { looked: "not_looked_at", missed },
    );
    await git(app, "worktree", "lock", away);
    expect((await looks()).work).toEqual({ looked: "not_looked_at", missed });
    await git(app, "worktree", "unlock", away);
    // A folder that has a .git with nothing in it: git answers there of the desk around it.
    write(desk, { "work/broken/.git/kept": "", "work/broken/draft.md": "" });
    const both = says ? "work/broken/" : expect.stringMatching(/away\/, work\/broken\/$/);
    const broken = { looked: "not_looked_at", missed: both };
    expect(await looks()).toEqual({ work: broken, ignored: broken });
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
    expect((await looks()).work).toEqual({
      looked: "found",
      found: expect.stringMatching(/away\/: 1 commit not pushed$/),
      missed: expect.stringMatching(/away\/$/),
    });
  });

  it("asks the checkouts of a desk that is no repository, and says that it was not looked at itself", async () => {
    const plain = join(dir, "plain");
    write(plain, { "runner.json": "{}" });
    await pushed(join(plain, "work", "app"), { "app.ts": "" });
    const missed = "the desk itself";
    expect(await looks(plain)).toEqual({
      work: { looked: "not_looked_at", missed },
      ignored: { looked: "not_looked_at", missed },
    });
    await commit(join(plain, "work", "app"), { "later.ts": "" });
    expect((await looks(plain)).work).toEqual({
      looked: "found",
      found: "work/app/: 1 commit not pushed",
      missed,
    });
  });

  it("looks into a submodule as into any checkout, and into one of its own", async () => {
    const app = join(desk, "work", "app");
    const add = async (to: string, from: string, name: string): Promise<void> => {
      const host = await git(from, "remote", "get-url", "origin");
      const local = ["-c", "protocol.file.allow=always"];
      await git(to, ...local, "submodule", "add", "--quiet", host, name);
      await git(to, ...local, "submodule", "update", "--init", "--recursive", "--quiet");
      await commit(to, {});
      await git(to, "push", "--quiet", "origin", "main");
    };
    const [inner, outer] = [join(dir, "inner"), join(dir, "outer")];
    await pushed(inner, { "inner.ts": "" });
    await pushed(outer, { "outer.ts": "" });
    await add(outer, inner, "deep");
    await add(app, outer, "a lib");
    expect((await looks()).work).toEqual({ looked: "none" });
    const lib = join(app, "a lib");
    await commit(lib, { "later.ts": "" });
    write(lib, { "outer.ts": "// half done" });
    await git(lib, "stash");
    await commit(join(lib, "deep"), { "later.ts": "" });
    await commit(lib, {});
    // Where the submodule stands is pushed with its checkout, and what stands there nowhere.
    await commit(app, {});
    await git(app, "push", "--quiet", "origin", "main");
    expect((await looks()).work?.found).toBe(
      "work/app/a lib/: 2 commits not pushed, 1 stash; work/app/a lib/deep/: 1 commit not pushed",
    );
  });

  it("finds a clone in a folder its checkout leaves out, however deep", async () => {
    const app = join(desk, "work", "app");
    await commit(app, { ".gitignore": "/tmp/\nnode_modules/\n" });
    await git(app, "push", "--quiet", "origin", "main");
    await pushed(join(app, "tmp", "tries", "lib"), { "lib.ts": "" });
    await commit(join(app, "tmp", "tries", "lib"), { "later.ts": "" });
    // What a package manager puts back is gone through by nobody.
    await pushed(join(app, "node_modules", "thing"), { "thing.ts": "" });
    await commit(join(app, "node_modules", "thing"), { "later.ts": "" });
    expect(await looks()).toEqual({
      work: { looked: "found", found: "work/app/tmp/tries/lib/: 1 commit not pushed" },
      ignored: { looked: "found", found: "work/app/tmp/" },
    });
  });

  it("goes through a folder a link leads to, once, wherever that is", async () => {
    const data = join(dir, "data");
    await pushed(join(data, "site"), { "site.ts": "" });
    await commit(join(data, "site"), { "later.ts": "" });
    mkdirSync(join(desk, "work", "clients"));
    const kind = process.platform === "win32" ? "junction" : "dir";
    symlinkSync(data, join(desk, "work", "clients", "acme"), kind);
    symlinkSync(join(desk, "work"), join(data, "back"), kind);
    writeFileSync(join(data, "a file"), "");
    const { work } = await looks();
    expect(work).toEqual({
      looked: "found",
      found: "work/clients/acme/site/: 1 commit not pushed",
    });
    // One that git leaves out of a checkout is named as a file is.
    await commit(join(desk, "work/app"), { ".gitignore": "/data\nnode_modules\n" });
    await git(join(desk, "work/app"), "push", "--quiet", "origin", "main");
    rmSync(join(desk, "work", "clients"), { recursive: true });
    symlinkSync(data, join(desk, "work", "app", "data"), kind);
    symlinkSync(data, join(desk, "work", "app", "node_modules"), kind);
    expect((await looks()).work?.found).toBe("work/app/data/site/: 1 commit not pushed");
  });

  // A file system of Windows takes no such name.
  it.skipIf(process.platform === "win32")(
    "finds a clone in a folder git writes the name of in quotes",
    async () => {
      const app = join(desk, "work", "app");
      await commit(app, { ".gitignore": "/tmp*/\n" });
      await git(app, "push", "--quiet", "origin", "main");
      const named = ['tmp "a"', "tmp\\b", "tmp\tc", "tmp \u0001 d"];
      for (const name of named) {
        await pushed(join(app, name, "lib"), { "lib.ts": "" });
        await commit(join(app, name, "lib"), { "later.ts": "" });
      }
      const { work, ignored } = await looks();
      expect(work?.missed).toBeUndefined();
      expect(work?.found?.split("; ").sort()).toEqual(
        ['tmp "a"', "tmp\\b", "tmpc", "tmp  d"]
          .map((name) => `work/app/${name}/lib/: 1 commit not pushed`)
          .sort(),
      );
      expect(ignored?.found).toContain('work/app/tmp "a"/');
    },
  );

  it("says that it did not look into a folder git names and nobody finds", async () => {
    const app = join(desk, "work", "app");
    write(app, { ".claude/worktrees/a/note.md": "" });
    const gone = await looks(desk, {
      list: async (path) => (path.endsWith("worktrees") ? undefined : await machine.list(path)),
    });
    expect(gone.work).toEqual({
      looked: "not_looked_at",
      missed: "work/app/.claude/worktrees/",
    });
  });

  it("asks a repository with no files beside it for what it holds, before and after its worktrees", async () => {
    const site = join(desk, "work", "site.git");
    const app = join(desk, "work", "app");
    await git(desk, "clone", "--quiet", "--bare", app, site);
    // One made so knows no branch at its remote: all of it is at none.
    expect((await looks()).work?.found).toBe("work/site.git/: 1 commit not pushed");
    await git(site, "config", "remote.origin.fetch", "+refs/heads/*:refs/remotes/origin/*");
    await git(site, "fetch", "--quiet", "origin");
    expect(await looks()).toEqual({ work: { looked: "none" }, ignored: { looked: "none" } });
    const fix = join(desk, "work", "fix");
    await git(site, "worktree", "add", "--quiet", "-b", "fix", fix);
    await commit(fix, { "fix.ts": "" });
    write(fix, { "note.md": "" });
    expect((await looks()).work?.found).toBe(
      "work/fix/: 1 file not committed, 1 commit not pushed",
    );
    await git(site, "worktree", "remove", "--force", fix);
    expect((await looks()).work?.found).toBe("work/site.git/: 1 commit not pushed");
  });

  it("counts a commit of its own that a tag alone holds, and none that somebody else made", async () => {
    const app = join(desk, "work", "app");
    const tag = async (name: string, email: string) => {
      const ran = await machine.run(
        "git",
        ["-C", app, "commit-tree", "-p", "HEAD", "-m", name, "HEAD^{tree}"],
        { env: { GIT_COMMITTER_EMAIL: email, GIT_COMMITTER_NAME: name } },
      );
      await git(app, "tag", name, ran.out.trim());
    };
    // A release that was tagged on a branch which is gone since: it came with a fetch.
    await tag("theirs", "ann@example.com");
    expect((await looks()).work).toEqual({ looked: "none" });
    await tag("tried", "mira@example.com");
    expect((await looks()).work?.found).toBe("work/app/: 1 commit under a tag alone");
    await git(app, "push", "--quiet", "origin", "tried^{commit}:refs/heads/tried");
    expect((await looks()).work).toEqual({ looked: "none" });
  });

  it("says of a clone of one branch how it comes to know what it pushed, in a line to run", async () => {
    const host = await git(join(desk, "work", "app"), "remote", "get-url", "origin");
    /** Clones it, and pushes a branch the clone does not follow. */
    const slim = async (name: string): Promise<string> => {
      const at = join(desk, name);
      await git(desk, "clone", "--quiet", "--single-branch", host, at);
      await git(at, "checkout", "--quiet", "-b", "fix");
      await commit(at, { "fix.ts": "" });
      await git(at, "push", "--quiet", "--force", "origin", "fix");
      return at;
    };
    const at = await slim("work/slim");
    const found = (await looks()).work?.found ?? "";
    const tells = `git -C work/slim/ fetch origin "+refs/heads/*:refs/remotes/origin/*"`;
    expect(found).toBe(
      `work/slim/: 1 commit not pushed (your clone follows one branch: ${tells} tells it of what you pushed)`,
    );
    // Run as it stands, in the desk.
    const words = (/git (.*) tells/.exec(found)?.[1] ?? "").split(" ");
    const ran = await machine.run("git", [
      "-C",
      desk,
      ...words.map((word) => word.replaceAll('"', "")),
    ]);
    expect(ran.code).toBe(0);
    expect((await looks()).work).toEqual({ looked: "none" });
    // One that follows them all by another line is told of nothing, whatever it has not pushed.
    await git(at, "config", "--add", "remote.origin.fetch", "+refs/heads/*:refs/remotes/origin/*");
    await commit(at, { "more.ts": "" });
    expect((await looks()).work?.found).toBe("work/slim/: 1 commit not pushed");
    rmSync(at, { recursive: true, maxRetries: 5 });
    // No line to run is made of what a folder is called.
    await slim("work/$(id) x");
    expect((await looks()).work?.found).toContain("follows one branch: in that folder, git fetch");
  });

  it("asks work/ itself where that is a checkout", async () => {
    const work = join(desk, "work");
    await pushed(work, { ".gitignore": "/app/\n" });
    await commit(work, { "notes.md": "" });
    expect((await looks()).work).toEqual({
      looked: "found",
      found: "work/: 1 commit not pushed",
    });
  });

  it("finds what a submodule holds that was taken out of its checkout", async () => {
    const app = join(desk, "work", "app");
    const lib = join(dir, "lib");
    await pushed(lib, { "lib.ts": "" });
    const host = await git(lib, "remote", "get-url", "origin");
    const local = ["-c", "protocol.file.allow=always"];
    await git(app, ...local, "submodule", "add", "--quiet", host, "libs/one");
    await commit(app, {});
    await git(app, "push", "--quiet", "origin", "main");
    await commit(join(app, "libs/one"), { "later.ts": "" });
    const inUse = { looked: "found", found: expect.stringMatching(/^work\/app\/: 1 file not/) };
    expect((await looks()).work).toEqual(inUse);
    const held = "work/app/.git/modules/libs/one/: 1 commit not pushed";
    await git(app, "submodule", "deinit", "--quiet", "--force", "libs/one");
    expect((await looks()).work?.found).toBe(held);
    await git(app, "rm", "--quiet", "libs/one");
    await commit(app, {});
    await git(app, "push", "--quiet", "origin", "main");
    expect((await looks()).work).toEqual({ looked: "found", found: held });
    // Whichever folder of the repository is read first; and each of its worktrees keeps its own.
    const fix = join(desk, "work", "a-fix");
    await git(app, "worktree", "add", "--quiet", "--detach", fix, "HEAD~1");
    expect((await looks()).work).toEqual({ looked: "found", found: held });
    await git(fix, ...local, "submodule", "update", "--init", "--quiet");
    await commit(join(fix, "libs/one"), { "there.ts": "" });
    await git(fix, "submodule", "deinit", "--quiet", "--force", "libs/one");
    expect((await looks()).work?.found?.split("; ").sort()).toEqual([
      held,
      "work/app/.git/worktrees/a-fix/modules/libs/one/: 1 commit not pushed",
    ]);
  });

  it("is held back by no folder a program makes again, and looks last into one that holds very many", async () => {
    const app = join(desk, "work", "app");
    await commit(app, { ".gitignore": "/.venv/\n/target/\n/out/\n/tries/\n" });
    await git(app, "push", "--quiet", "origin", "main");
    write(app, {
      ".venv/pyvenv.cfg": "",
      // As the programs that make one do: they mark it as a cache.
      ".venv/CACHEDIR.TAG": "",
      ".venv/lib/python3.12/site-packages/a/b": "",
      "target/CACHEDIR.TAG": "",
      "out/a": "",
    });
    await pushed(join(app, "tries", "one", "lib"), { "lib.ts": "" });
    await commit(join(app, "tries", "one", "lib"), { "later.ts": "" });
    const full = join(desk, "work", "app", "out");
    const seen: string[] = [];
    const many = (within: readonly string[]): Partial<SetupMachine> => ({
      list: async (path) => {
        seen.push(path);
        const holds = await machine.list(path);
        if (path.startsWith(join(full, "f"))) {
          return [];
        }
        return within.some((one) => path === join(app, one))
          ? [
              ...(holds ?? []),
              ...Array.from({ length: 5100 }, (_, at) => ({
                name: `f${at}`,
                is: "folder" as const,
              })),
            ]
          : holds;
      },
    });
    const found = "work/app/tries/one/lib/: 1 commit not pushed";
    // What a program marks is passed over, and so nothing of it is said not to be looked at.
    expect(
      (await looks(desk, many([".venv/lib/python3.12/site-packages", "target"]))).work,
    ).toEqual({
      looked: "found",
      found,
    });
    // But of an environment the packages it installed alone: one the account works on is a clone in it.
    await pushed(join(app, ".venv", "src", "dep"), { "dep.py": "" });
    await commit(join(app, ".venv", "src", "dep"), { "later.py": "" });
    expect(
      (await looks(desk, many([".venv/lib/python3.12/site-packages", "target"]))).work?.found
        ?.split("; ")
        .sort(),
    ).toEqual(["work/app/.venv/src/dep/: 1 commit not pushed", found]);
    rmSync(join(app, ".venv", "src"), { recursive: true });
    // What holds very many comes last: the clone beside it is found, however deep, and where the look ended is said.
    seen.length = 0;
    expect((await looks(desk, many(["out"]))).work).toEqual({
      looked: "found",
      found,
      missed: expect.stringMatching(
        /^work\/app\/out\/f49\d\d\/ and what comes after the first 5000 folders$/,
      ),
    });
    expect(seen.length).toBeLessThan(5010);
  });

  it("takes no answer of git that was cut for the whole of it, and reads one a hundred thousand characters long", async () => {
    const app = join(desk, "work", "app");
    const fix = join(app, ".claude", "worktrees", "fix");
    await git(app, "worktree", "add", "--quiet", "-b", "fix", fix);
    await commit(fix, { "fix.ts": "" });
    /** The machine whose git says so much more, of what it is asked by a word. */
    const says = (word: string, more: number): Partial<SetupMachine> => ({
      run: async (command, args, options) => {
        const ran = await machine.run(command, args, options);
        if (!args.includes(word)) {
          return ran;
        }
        const all = `${ran.out}${`${"z".repeat(99)}\n`.repeat(more / 100)}`;
        return { ...ran, out: all.slice(-(options?.most ?? 16 * 1024)) };
      },
    });
    const missed = (await looks()).work?.missed;
    expect(missed).toBeUndefined();
    for (const word of ["worktree", "--ignored=matching", "submodule"]) {
      const some = await looks(desk, says(word, 100_000));
      expect([word, some.work?.missed]).toEqual([word, undefined]);
      const cut = await looks(desk, says(word, 1_100_000));
      expect([word, cut.work?.missed]).toEqual([
        word,
        expect.stringMatching(/^the desk itself, work\/app\//),
      ]);
    }
  });

  it("names the desk's repository by its address at GitHub, and none elsewhere", async () => {
    const at = async (url: string) => {
      await git(desk, "remote", "set-url", "origin", url);
      const left = await toPrepare("cloud", { machine, root: desk });
      return [
        await repositoryOfDesk({ machine, root: desk }),
        left.find(({ what }) => what === "repository")?.looked,
      ];
    };
    expect(await at("git@github.com:acme/desk-mira.git")).toEqual(["acme/desk-mira", "none"]);
    expect(await at("https://x-access-token:word@github.com/acme/desk-mira")).toEqual([
      "acme/desk-mira",
      "none",
    ]);
    expect(await at("https://git.example.com/acme/desk-mira.git")).toEqual([undefined, "found"]);
  });
});
