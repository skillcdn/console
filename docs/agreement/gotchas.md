# Gotchas of the repository

Part of the working agreement ([`AGENTS.md`](../../AGENTS.md)): what was learned the hard way about the toolchain, the checks and the tests.
Read it when a tool fails here as nothing in the code explains, and add what you learn the same way; a gotcha of one workspace goes with that workspace's rules.

- A system Node.js older than 24 is fine for pnpm scripts, which run on the pinned runtime, but `npm` and `npx` inside this repo refuse to run (`EBADDEVENGINES`).
  Use pnpm.
- pnpm older than 12.4 is rejected (`ERR_PNPM_UNSUPPORTED_ENGINE`).
  Upgrade with `npm install -g pnpm@latest`; inside the repo pnpm then switches to the exact version in `packageManager`.
  A corepack shim from Node.js 22 cannot start pnpm 12; upgrade corepack (`npm install -g corepack`) or install pnpm globally.
- Turborepo adds a block of its own to `AGENTS.md` whenever it finds that an AI agent is running it.
  `"agentGuidance": false` in `turbo.json` turns that off; keep it off.
- If a tool writes source files for you, check what became of escape sequences: some tools decode them on the way, and an invisible character in a source file is exactly what `pnpm check:text` exists to catch.
  In tests, build such characters with `String.fromCodePoint`.
  A script handed to an interpreter on its standard input from a shell loses a level of backslashes on the way: a `\b` meant for a regular expression arrived as a backspace, and the code read as right and matched nothing.
  Write such an edit to a file first, or make it with the editor's own tool.
- An emoji typed or pasted often carries a variation selector (U+FE0F) behind it, which nobody sees and `pnpm check:text` refuses, in a text and in a file's name: a program that reads everything the pack serves may refuse a page with one in it.
  In a document, write the sign without it or say it in words; in a source file where the selector is data, write the escape (`"\ufe0f"`).
- git tells a hook, and a command a rebase runs (`git rebase -x`), where its repository is through the environment (`GIT_DIR`, `GIT_WORK_TREE`, `GIT_INDEX_FILE`), and a git started from there acts on that repository whatever folder it is started in: a test that ran `git init` and `git add --all` in a scratch folder rewrote the caller's own index and configuration.
  A script that starts git says which repository it means, with `scripts/git-env.mjs`: `ofAScratchFolder()` for a folder a test made, `ofItsFolder()` for the checkout it is run in.
  git also finds a person's ignore list by its place in their home (`~/.config/git/ignore`), with no configuration that names it, and `GIT_CONFIG_GLOBAL` does not shut that: `XDG_CONFIG_HOME` does, which the first of the two sets.
  A git from before 2.32 knows no `GIT_CONFIG_GLOBAL` at all and reads `~/.gitconfig` whatever that says, so the first of the two names a home with none in it.
  `/dev/null` is no such home on Windows: a program git starts there reads it as a device. A test that asks what a script does under such a caller takes one from `scripts/a-callers-git.mjs`.
  A home made for a test hides that list from the checkout under test as well, and a file it kept out, the swap file of an editor say, is one more file there: the caller's home keeps the list of whoever runs the tests, before its own, since git passes over a byte order mark at the head of a list alone.
- The secret scan in CI (gitleaks) reads the whole history, and a test fixture shaped like a private key (`-----BEGIN ... PRIVATE KEY-----` with a body) trips it in every commit it is in; so does an invented secret written as a literal beside a name that says what it is (`client_secret: "0123...ef"`, `const CLIENT_SECRET = "..."`).
  It reads an account id too, in a test or a document alike: eighteen mixed digits after `discord:` are a client id to it, so an invented one is written as the other fixtures write theirs (`discord:600000000000000001`).
  Build such a fixture from parts, or make the key and draw the secret when the test runs; a finding that slipped into the history is named by its fingerprint in `.gitleaksignore`, since `main` is never rewritten.
  `pnpm check` does not run the scan: before pushing a test that holds anything shaped like a credential, run it as CI does, with the version `ci.yml` names (`docker run --rm -v "<the checkout>:/repo:ro" ghcr.io/gitleaks/gitleaks:v<version> git /repo --redact --no-banner -v`), which prints each finding's fingerprint and never its text.
- The front-matter of a `SKILL.md` or of `SKILLCDN.md` is YAML: a plain value with `: ` in it, or one that starts with `[`, `{`, `&`, `*`, `!`, `%`, `@` or a backtick, reads as something else, and the skill is skipped or served with half its description.
  Quote such a value.
  `skillcdn check` says so before a push.
- `zod` must resolve to one copy across the workspace and `@skillcdn/core`, or the package's build fails with TS2883 on every schema composed from core's (`restSkillsSchema` and its kind): the declarations cannot name the other copy's types.
  After raising `zod`, or when a `@skillcdn` release moves it, run `pnpm dedupe` and commit the lockfile, then `pnpm clean` before the next build: the incremental build state in `dist/` still names the old copy, and the error outlives the fix.
- An integration test run that is killed (a crash, a Ctrl-C) leaves its `console_test_<hex>` database on the server, and a role a plugin test made keeps objects there, so that `sql.int.test.ts` then fails to drop the role; a few hundred such databases slow every run after.
  `docker compose -f deploy/compose.dev.yaml restart postgres-tests` empties the tests' own server.
  On another, drop every `console_test_%` database nothing is connected to (`with (force)`) and the role `plugin_tallytest`; nothing else uses them.
- The browser the tests drive blocks no window a page opens on its own, in the headless shell and in the full build alike, and whatever a test asks of a page (`evaluate`, the checks a click makes) hands a user activation to every frame of it, the sandboxed ones included.
  A test of what a press allows can hold only what a frame notes on its own, left alone past the five seconds a press lasts, as the `call` fixture's page does; what a browser does with a press elsewhere is not seen there.
- `apps/console` compiles without the DOM lib, so a browser test (`*.browser.test.ts`) that names `document` or `window` in a `page.evaluate` callback fails `pnpm typecheck` while passing under vitest, which does not typecheck.
  Hand `page.evaluate` the expression as a string, as the existing tests do, and keep `fetch` callbacks, which Node types.
  The console's own policy refuses a string evaluated in the page itself (`script-src 'self'`, no `unsafe-eval`), so `page.waitForFunction` given a string fails there: wait from the test, with `expect.poll(() => page.evaluate(...))`.
- `pnpm check` runs no browser test and CI's browser job does: a change to the shell, to a plugin's frame or to what the frame is told (`init`) has turned `main` red with `pnpm check` green.
  Run `pnpm test:browser` before pushing one.
- Between the change that raises the oldest command a console takes (`CLIENT_POLICY` in `packages/console/src/compat.ts`) and the release that carries it, the checkout refuses its own command: a console built from it takes the coming version and up, and the command built from it is still the last one (`client.outdated`, under `pnpm dev:plugins` too).
  To try the two together, set the package's version to the coming one in the working tree and put it back before committing.
  A deployment follows the release for the same reason: a console built before the version was raised refuses every command there is.
- The pull request that versions a new line is the first place where the console is that line's first version: what is written for the line before passes every check on `main` and fails there.
  A fixture plugin that named the consoles it runs on as `>=0.4.3 <0.6` did, when the package became 0.6.0.
  `apps/console/src/testing/fixture-plugins.test.ts` holds the fixtures to the next line too; whatever else reads the package's version is tried with the coming one set in the working tree, and a version pull request is merged only once its own check passed.
- A scheduled task of Windows is ended by ending the one process it started, and what that process started goes on: a service module there has the runner end with what keeps it, as `task-scheduler` does through `CONSOLE_RUNNER_KEEPER`.
  The scheduler reads a definition that names no encoding in the machine's own code page, and fills a variable in wherever its arguments hold a name between two percent signs: the definition is written in ASCII, a letter beyond it by its number, and no percent sign is written in it.
- The development servers are one origin, `http://127.0.0.1:<port>`, as a console is: signing in, a cookie and a plugin's frame (`frame-ancestors`) hold there and nowhere else, so opened as `localhost` the sign-in ends on a refusal and every frame stays empty.
  Both servers send a browser that came as `localhost` on to that address, and `.claude/launch.json` names it for Claude Code's preview, which opens `localhost` unless told.
- Several `pnpm check` runs at once, in worktrees side by side, share the tests' PostgreSQL, and `plugin-sql.int.test.ts` fails where two of them make and drop the plugin's role in the same moment.
  Run that file alone to tell it from a real failure, and run the check before a push when nothing else runs.
  On a server with a disk (`TEST_DATABASE_URL` at port 5433) whole files fail there in `afterAll` with `Hook timed out`, since the drop of a database waits for the disk: leave the variable unset, and the tests take the one held in memory.
- `skillcdn check` reads every file under the checkout, the worktrees under `.claude/worktrees` among them, which git and biome leave out.
  With four worktrees there, or one beside a build cache grown to twenty thousand files (`.turbo/cache`), the pack passes the indexer's limit of files, `docs/start.md` is served no more, and `pnpm check` of the main checkout fails with `start_missing` while each worktree's own check passes.
  Run the main checkout's check in a worktree as well, or once the others are removed.
- SkillCDN's indexer reads the links of a document no further than two thousand of a kind (to Markdown files, to pictures, to other files), and those of a file of a skill no further than two hundred files of a kind; past either, `pnpm check` fails with one index issue (`reference_limit`, named near the end of what `pnpm exec skillcdn check` prints, with the bound that was passed and the mend).
- Vitest takes the word behind `-u` as its value, so `vitest run -u src/surface.test.ts` loses the file and runs every test there is: `--update` goes last, behind the files, and `pnpm surface:write` writes the records of `surface/`.
- `error-words.test.ts` reads every quoted dotted word in `apps/console/src` as an error's code, which must have its words in the language packs: a file's name or a secret's written so (`"index.ts"`, `"git.token"`) fails it.
  Keep such a word out of a quoted literal, or in `src/testing/preview-*.ts`, which the test leaves out.
- A row the database dates (`defaultNow()`) carries the day the test runs on, and whatever the injected clock dates carries the day the test says.
  A test that compares the two, an account made before an event say, passes until the real day goes past the test's and fails from then on, on every machine at once.
  Date such a row in the test, by the test's own clock.
  The same two clocks meet in the product: a database on another machine, or in a container, runs a part of a second ahead of the console or behind it, so a row whose date the console compares with an event's or a project's is dated by the console's clock when it is written, as a member's is, and never left to the database's default.
- `git stash` is one list for every worktree of a repository: a fork working beside others popped another's entry.
  Where several worktrees are at work, keep what is not ready in a commit on the worktree's own branch or in a patch file, never in the stash.
- A test that leaves a transaction open after it wrote an event holds the feed's order in its database ([ADR-0125](../adr/live-pages.md)): the wake job, the dispatcher and every read of the feed by number go no further until it ends, and a test that fails before it commits leaves the rest of the file reading nothing new.
  Let it commit in a `finally`.
  `pg_locks` lists the advisory locks of every database on the server, other test files' among them: narrow it to `current_database()`.
- The pages' policy lets an image come from the console or from a `data:` address alone.
  A preview of a file a person chose is read into a `data:` address with a `FileReader`; an address made with `URL.createObjectURL` is refused without a word, and under `pnpm dev` nothing shows it, since the pages are served there with no policy: a browser test does.
- A heading of a spec that a decision's `Spec:` line names is renamed in that line too: `pnpm check:decisions` names the entry and the section it no longer finds.
  Say what is new under the heading.
- A database's container without an init process restarts itself under load: Docker ends a health check that passed its timeout, the `pg_isready` it leaves behind is reparented to PostgreSQL as process 1, and its "no response" reads there as a crashed child, so every backend is ended and the server recovers for minutes (`untracked child process ... exited with exit code 2` in its log).
  Both compose files give it `init: true`; a container made before that is recreated with `docker compose -f deploy/compose.dev.yaml up -d`.
- A desk's pages are served by no console of this repository: a look at `DeskRecords` is a scratch harness mounted on `/parts` of `pnpm dev`, removed before the commit.
- Git Bash rewrites the part after the colon of `git show <commit>:<path>`, and a path given to a container (`docker run --tmpfs /var/lib/...`): give the command `MSYS_NO_PATHCONV=1`, or run it from PowerShell.
- From 3.1.0 on, `changeset version` formats the changelog with the formatter it finds in the repository, and here it finds none it can run: the release workflow's version step ended with exit 1 before the version pull request was written.
  `"format": false` in `.changeset/config.json` keeps it off; keep it so.
- A whole `pnpm check` beside others on one machine fails on timeouts that are no fault of the change: an integration test past its thirty seconds, a hook that timed out, a runner test that waits a tenth of a second.
  Run the file that failed alone before calling it a failure, and after a rebase onto commits that leave the change's files alone run what the rebase could have changed, not the whole again.
