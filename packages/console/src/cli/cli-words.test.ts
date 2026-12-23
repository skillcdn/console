import { describe, expect, it } from "vitest";
import { MAX_SUMMARY_LENGTH } from "../limits.js";
import { COMMAND_WORDS, EXIT, runCli } from "./cli.js";
import { COMMAND_HELP, HELP_BOUNDS } from "./help.js";
import type { Install } from "./install.js";
import { ME, PROJECT, TASK } from "./testing/board.js";
import { fakeConsole, harness, IN, memoryNotices, ORIGIN, SIGNED_IN } from "./testing/cli.js";

// The command's own words: its help, what it does not understand, and the versions it goes with.

describe("the console command", () => {
  it("says how it is used, and refuses what it does not understand", async () => {
    const { fetch } = fakeConsole({});
    const whole = harness({ fetch });
    expect(await runCli([], whole.io)).toBe(EXIT.ok);
    // The overview is the table of the commands (ADR-0167): a row for the commands that go
    // together, a few words on them, no flag; what holds everywhere is a page of its own. The
    // table itself and its bound are held by help.test.ts.
    expect(whole.out()).toContain(
      "\nWorking a task\n  whoami                      who you act as, at which console, in which project\n",
    );
    expect(whole.out()).toContain("\n  take                        takes a task: a run begins");
    expect(whole.out()).toContain("\n  tasks  task                 the tasks; one, or new, edit");
    expect(whole.out()).not.toContain("--agent");
    expect(whole.out()).not.toContain("Exit codes");
    expect(whole.out()).toContain("console help <command> [<form>]");
    expect(new TextEncoder().encode(whole.out()).length).toBeLessThanOrEqual(HELP_BOUNDS.overview);
    const everywhere = harness({ fetch });
    expect(await runCli(["help", "everywhere"], everywhere.io)).toBe(EXIT.ok);
    // What holds everywhere: every exit code, the fourth included, and what any command may meet.
    expect(everywhere.out()).toContain("4 the\ncommand and the console do not go together");
    expect(everywhere.out()).toContain("auth.required: the token is not one the console knows");
    // Where the skill is, when the command knows; else where to ask.
    expect(whole.out()).toContain(
      "What a take does not make plain is in the skill working-the-board (in the skills folder of the package @skillcdn/console, which this build has none of beside it).",
    );
    const located = harness({
      fetch,
      skillsDir: "/usr/lib/node_modules/@skillcdn/console/skills/",
    });
    expect(await runCli([], located.io)).toBe(EXIT.ok);
    expect(located.out()).toContain(
      "What a take does not make plain is in the skill working-the-board:\n/usr/lib/node_modules/@skillcdn/console/skills/working-the-board/SKILL.md",
    );
    // A command's page: its forms a line each, with every flag, then what to know, its limits
    // and its refusals. A command on a run says how the run is named, and what it refuses when
    // it cannot tell.
    const report = harness({ fetch });
    expect(await runCli(["help", "report"], report.io)).toBe(EXIT.ok);
    expect(
      report
        .out()
        .startsWith(
          "console report <markdown> [--run <id>]\nconsole report --file <path> [--run <id>]\nconsole report - [--run <id>]\n\n",
        ),
    ).toBe(true);
    expect(report.out()).toContain("run.ambiguous: several runs of yours are open");
    const login = harness({ fetch });
    expect(await runCli(["help", "login"], login.io)).toBe(EXIT.ok);
    expect(login.out()).toContain("--token-stdin: a token made by hand on the Agents page");
    // A command of several forms says the first on its page and names the others, each with a
    // page of its own: the flags of a form are on that page, and --help after a form opens it.
    const task = harness({ fetch });
    expect(await runCli(["help", "task"], task.io)).toBe(EXIT.ok);
    expect(task.out()).not.toContain("--parent <number|id>");
    expect(task.out()).toContain("each in full with console help task <form>:");
    const taskNew = harness({ fetch });
    expect(await runCli(["help", "task", "new"], taskNew.io)).toBe(EXIT.ok);
    expect(
      taskNew.out().startsWith("console task new <title> [--body <markdown>|--file <path>]"),
    ).toBe(true);
    expect(taskNew.out()).toContain("--parent <number|id>");
    const formFlagged = harness({ fetch });
    expect(await runCli(["task", "new", "--help"], formFlagged.io)).toBe(EXIT.ok);
    expect(formFlagged.out()).toBe(taskNew.out());
    const ofPlugin = harness({ fetch });
    expect(await runCli(["plugin", "hello", "records", "--help"], ofPlugin.io)).toBe(EXIT.ok);
    expect(ofPlugin.out().startsWith("console plugin <key> records <collection>")).toBe(true);
    const noForm = harness({ fetch });
    expect(await runCli(["help", "task", "delete"], noForm.io)).toBe(EXIT.usage);
    expect(noForm.err()).toBe(
      "Not a form of console task: delete. Its forms with a page: new, edit, pass, back, archive, restore, follow, mute. console help task says each in a line.\n",
    );
    const one = harness({ fetch });
    expect(await runCli(["help", "ask"], one.io)).toBe(EXIT.ok);
    expect(one.out()).toContain("--option");
    expect(one.out()).toContain("Limits:");
    expect(one.out()).toContain("decision.invalid_run");
    const limits = harness({ fetch });
    expect(await runCli(["help", "finish"], limits.io)).toBe(EXIT.ok);
    expect(limits.out()).toContain(String(MAX_SUMMARY_LENGTH));
    const version = harness({ fetch, version: "0.1.1" });
    expect(await runCli(["--version"], version.io)).toBe(EXIT.ok);
    expect(version.out()).toBe("console 0.1.1 (@skillcdn/console)\n");
    // Where the documentation of that version is, beside it and not in what a script reads (ADR-0294).
    expect(version.err()).toBe(
      "The documentation of this version is a pack for an MCP client or skillcdn find: https://skillcdn.ai/gh/skillcdn/console@@skillcdn/console@0.1.1:\n",
    );
    const installed = harness({
      fetch,
      version: "0.1.1",
      skillsDir: "/usr/lib/node_modules/@skillcdn/console/skills/",
    });
    expect(await runCli(["-v"], installed.io)).toBe(EXIT.ok);
    expect(installed.out()).toBe("console 0.1.1 (@skillcdn/console)\n");
    expect(installed.err()).toContain(
      "in the package, /usr/lib/node_modules/@skillcdn/console: docs/start.md, skills/, docs/specs/ and CHANGELOG.md; whole, a pack",
    );
    expect(await runCli(["help"], version.io)).toBe(EXIT.ok);
    expect(version.out()).toContain("console 0.1.1: your organization's board");
    const nameless = harness({ fetch });
    expect(await runCli(["version"], nameless.io)).toBe(EXIT.ok);
    expect(nameless.out()).toContain("version unknown");
    const flagged = harness({ fetch });
    expect(await runCli(["report", "--help"], flagged.io)).toBe(EXIT.ok);
    expect(flagged.out()).toBe(report.out());
  });

  it("answers a mistake with a sentence and where the rest is, never with a page (ADR-0167)", async () => {
    const { fetch, calls } = fakeConsole({});
    const said = async (...args: string[]): Promise<string> => {
      const ran = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(args, ran.io), args.join(" ")).toBe(EXIT.usage);
      expect(ran.out()).toBe("");
      return ran.err();
    };
    // A word that is no command: the nearest there are, and where all are listed.
    expect(await said("taks")).toBe(
      "Not a command: taks. Nearest: take, tasks, task. console help lists the commands.\n",
    );
    expect(await said("nonsense")).toBe(
      "Not a command: nonsense. console help lists the commands.\n",
    );
    expect(await said("help", "nonsense")).toBe(
      "Not a command: nonsense. console help lists the commands.\n",
    );
    // An option that is none of the command's: those it takes, so that the next try needs no
    // page, and the page for the rest. The parser's own advice on other things is not said.
    expect(await said("tasks", "--bogus")).toBe(
      "Not an option of this command: --bogus. Its own are --state, --open, --mine, --unassigned, --category, --goal, --due, --search, --archived, --limit, --offset; --json, --project, --url and --account go with every command.\nIts forms and flags: console help tasks\n",
    );
    expect(await said("categories", "--bogus")).toBe(
      "Not an option of this command: --bogus. It takes none of its own; --json, --project, --url and --account go with every command.\nIts forms and flags: console help categories\n",
    );
    // A word that begins with a dash and was meant as a word is told how it is given.
    expect(await said("report", "-5 degrees")).toContain(
      "A word that begins with - and is no option goes after --.",
    );
    expect(await said("categories", "extra")).toBe(
      "This command takes no word beside its options: extra.\nIts forms and flags: console help categories\n",
    );
    expect(await said("tasks", "--state")).toBe(
      "Option '--state <value>' argument missing\nIts forms and flags: console help tasks\n",
    );
    // What a command asks for is said with the form to type, and the page of the form tried.
    expect(await said("take")).toBe(
      "Say which task: console take <number|id> [--rules <mark>]\nIts forms and flags: console help take\n",
    );
    expect(await said("task", "edit")).toContain("\nIts forms and flags: console help task edit\n");
    expect(await said("plugin", "hello", "revoke")).toContain(
      "\nIts forms and flags: console help plugin revoke\n",
    );
    expect(await said("agent")).toBe(
      "Say which agent account, or what to do: console agent <handle|me>, or console agent new|tell|interrupt|stop|restart|reset|wake|set|signals|messages|secrets|secret|invite|setup ...\nIts forms and flags: console help agent\n",
    );
    // A form's word with no command before it is no command: the answer names the forms that
    // end in it, each as it is typed, and that is all it takes to type the line again.
    const forms: Readonly<Record<string, string>> = {
      write: "doc write, rules write",
      attach: "doc attach",
      archive: "doc archive, project archive, task archive",
      restore: "doc restore, project restore, task restore",
      follow: "task follow",
      mute: "task mute",
    };
    for (const [word, named] of Object.entries(forms)) {
      const answer = `Not a command: ${word}. It is a form: ${named}. console help lists the commands.\n`;
      expect(await said(word, "guides/onboarding")).toBe(answer);
      expect(await said(word)).toBe(answer);
      // Asked of the help, or with --help, the word is answered the same.
      expect(await said("help", word)).toBe(answer);
      expect(await said(word, "--help")).toBe(answer);
    }
    // The forms are said in place of the nearest commands: the word was typed whole.
    expect(await said("wake", "me")).toBe(
      "Not a command: wake. It is a form: agent wake. console help lists the commands.\n",
    );
    // Nothing of this asks the console anything.
    expect(calls).toEqual([]);
    // A refusal of the console is no misuse, and names no page.
    const refused = harness({
      fetch: fakeConsole({
        [`GET ${IN}/tasks/99`]: {
          status: 404,
          body: { error: { code: "task.not_found", message: "The task was not found." } },
        },
      }).fetch,
      env: SIGNED_IN,
    });
    expect(await runCli(["task", "99"], refused.io)).toBe(EXIT.failed);
    expect(refused.err()).toBe("task.not_found: The task was not found.\n");
  });

  it("runs every command that has a page, and no other word (ADR-0167)", () => {
    expect([...COMMAND_WORDS].sort()).toEqual(Object.keys(COMMAND_HELP).sort());
  });

  it("answers by the form that was typed, wherever its word or its flag stands (ADR-0167)", async () => {
    const { fetch, calls } = fakeConsole({});
    const said = async (...args: string[]): Promise<string> => {
      const ran = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(args, ran.io), args.join(" ")).toBe(EXIT.usage);
      expect(ran.out()).toBe("");
      return ran.err();
    };
    const page = async (...args: string[]): Promise<string> => {
      const ran = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(args, ran.io), args.join(" ")).toBe(EXIT.ok);
      return ran.out();
    };
    // An account's own wake that was mistyped is answered with the options of its own form,
    // wherever `me` stands among them, and never with a supervisor's.
    const ownWake =
      "Its own are --file, --in, --at, --on, --key, --cancel; --json, --project, --url and --account go with every command.\nIts forms and flags: console help agent wake\n";
    expect(await said("agent", "wake", "me", "--bogus")).toBe(
      `Not an option of this command: --bogus. ${ownWake}`,
    );
    expect(await said("agent", "wake", "--at", "09:00", "me", "--bogus")).toBe(
      `Not an option of this command: --bogus. ${ownWake}`,
    );
    expect(await said("agent", "wake", "me", "--cancel", "--key")).toBe(
      "Option '--key <value>' argument missing\nIts forms and flags: console help agent wake\n",
    );
    // A supervisor's is answered with its own.
    expect(await said("agent", "wake", "mira", "--in", "5")).toBe(
      "Not an option of this command: --in. Its own are --file; --json, --project, --url and --account go with every command.\nIts forms and flags: console help agent wake\n",
    );
    // A form that is typed as a flag has its page from --help and from the line after a
    // mistake, and a folder or a name that reads as its word does not.
    expect(await page("skills", "--search", "deploy", "--help")).toBe(
      await page("help", "skills", "search"),
    );
    expect(await page("skills", "guides", "--rows", "--help")).toBe(
      await page("help", "skills", "rows"),
    );
    expect(await page("secret", "--accept", "--help")).toBe(await page("help", "secret", "accept"));
    expect(await said("skills", "--search")).toBe(
      "Option '--search <value>' argument missing\nIts forms and flags: console help skills search\n",
    );
    expect(await said("skills", "rows", "--bogus")).toContain(
      "\nIts forms and flags: console help skills\n",
    );
    expect(await page("skills", "rows", "--help")).toBe(await page("help", "skills"));
    // The word of a form is read where a form stands: first, or after a plugin's key.
    expect(await said("agent", "mira", "wake", "--bogus")).toContain(
      "\nIts forms and flags: console help agent\n",
    );
    expect(await page("agent", "mira", "wake", "--help")).toBe(await page("help", "agent"));
    expect(await page("plugin", "hello", "records", "--help")).toBe(
      await page("help", "plugin", "records"),
    );
    // What an object answers to by itself is no command, no form and no page.
    for (const word of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
      expect(await said(word)).toBe(`Not a command: ${word}. console help lists the commands.\n`);
      expect(await said("help", word)).toBe(
        `Not a command: ${word}. console help lists the commands.\n`,
      );
      expect(await said(word, "--help")).toBe(
        `Not a command: ${word}. console help lists the commands.\n`,
      );
      expect(await said("help", "task", word)).toContain(`Not a form of console task: ${word}.`);
      expect(await page("task", word, "--help")).toBe(await page("help", "task"));
      expect(await said("doc", word, "extra")).toBe(
        "Say which page: console doc <path> [--version <n>|--versions]\nIts forms and flags: console help doc\n",
      );
    }
    // A word with an apostrophe is said whole.
    expect(await said("categories", "it's")).toBe(
      "This command takes no word beside its options: it's.\nIts forms and flags: console help categories\n",
    );
    expect(await said("categories", "--don't do that")).toBe(
      "Not an option of this command: --don't do that. It takes none of its own; --json, --project, --url and --account go with every command.\nIts forms and flags: console help categories\n",
    );
    const dashed = await said("report", "--don't do that");
    expect(dashed).toContain("Not an option of this command: --don't do that. Its own are ");
    expect(dashed).toContain(" A word that begins with - and is no option goes after --.\n");
    expect(calls).toEqual([]);
  });

  it("needs a console and a token, and says how to sign in without them", async () => {
    const { fetch, calls } = fakeConsole({});
    const h = harness({ fetch });
    expect(await runCli(["tasks"], h.io)).toBe(EXIT.failed);
    expect(h.err()).toContain("console login --url");
    expect(calls).toHaveLength(0);
  });

  it("says what the console refused, with its code, and hints at what to do", async () => {
    const { fetch } = fakeConsole({
      [`GET ${IN}/tasks/7`]: { body: TASK },
      [`POST ${IN}/runs`]: {
        status: 409,
        body: { error: { code: "run.task_closed", message: "the task is done or dropped" } },
      },
    });
    const h = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["take", "7"], h.io)).toBe(EXIT.failed);
    expect(h.err()).toBe("run.task_closed: the task is done or dropped\n");
    const out = fakeConsole({
      [`GET ${IN}/tasks?limit=50&offset=0&brief=true`]: {
        status: 401,
        body: { error: { code: "auth.required", message: "Sign in to continue." } },
      },
    });
    const o = harness({ fetch: out.fetch, env: SIGNED_IN });
    expect(await runCli(["tasks"], o.io)).toBe(EXIT.failed);
    expect(o.err()).toContain("auth.required");
    expect(o.err()).toContain("console login");
    // A token the console knows, for a person who is out, is told why and what to do (ADR-0044).
    const refused = fakeConsole({
      [`GET ${IN}/tasks?limit=50&offset=0&brief=true`]: {
        status: 403,
        body: { error: { code: "auth.deactivated", message: "The person is deactivated." } },
      },
    });
    const r = harness({ fetch: refused.fetch, env: SIGNED_IN });
    expect(await runCli(["tasks"], r.io)).toBe(EXIT.failed);
    expect(r.err()).toContain("auth.deactivated: The person is deactivated.");
    expect(r.err()).toContain("People page");
    expect(r.err()).toContain("console logout");
  });
});

describe("configuring, as the person", () => {
  it("reads a number below zero after an option that takes a value as that value, and leaves to the command whether it takes it", async () => {
    const { fetch, calls } = fakeConsole({});
    for (const [args, says] of [
      // Refused in the command's own words, and no longer as a value the parser calls ambiguous.
      [["agent", "signals", "mira", "--before", "-3"], "Not a signal's number: -3"],
      [["notifications", "--offset", "-1"], "--offset"],
      [["agent", "turns", "mira", "--limit", "-5"], "Not a number of turns, 1 to 200: -5"],
      // After an option that takes no value, it is no value, and is said as no option.
      [["notifications", "--unread", "-1"], "Not an option of this command: -1."],
    ] as const) {
      const h = harness({ fetch, env: SIGNED_IN });
      expect(await runCli([...args], h.io), args.join(" ")).toBe(EXIT.usage);
      expect(h.err(), args.join(" ")).toContain(says);
      expect(h.err(), args.join(" ")).not.toContain("ambiguous");
    }
    expect(calls).toHaveLength(0);
  });
});

describe("the versions of the command and the console (ADR-0025)", () => {
  const SAYS = { version: "0.1.18", clientRange: ">=0.1.18 <0.2.0" };
  const GLOBAL: Install = {
    kind: "global",
    manager: "npm",
    root: "C:/Users/alice/AppData/Roaming/npm",
  };
  const IN_PROJECT: Install = { kind: "project", manager: "pnpm", root: "/work/app" };
  const NO_TASKS = {
    [`GET ${IN}/tasks?limit=50&offset=0&brief=true`]: { body: { more: false, items: [] } },
    [`GET ${IN}/tasks?limit=50&offset=0`]: { body: { more: false, items: [] } },
  };

  it("names itself on every request, and says where it is installed and what the console takes", async () => {
    const { fetch, calls } = fakeConsole(
      { "GET /api/v1/me": { body: ME }, [`GET ${IN}`]: { body: PROJECT } },
      SAYS,
    );
    const userAgent = "skillcdn-console/0.1.18 (cli; node 24.11.0; win32)";
    const h = harness({ fetch, env: SIGNED_IN, version: "0.1.18", userAgent, install: GLOBAL });
    expect(await runCli(["whoami"], h.io)).toBe(EXIT.ok);
    expect(new Headers(calls[0]?.init?.headers).get("user-agent")).toBe(userAgent);
    expect(h.out()).toBe(
      `alice (member) at Acme, ${ORIGIN}; project web (The web app), named by CONSOLE_PROJECT\nA task is worked by taking it, nothing read first: console take <number> begins your run and prints the task, the board's rules and a run's commands. Work with no task: console task new "<title>" --take. The skill working-the-board (in the skills folder of the package @skillcdn/console, which this build has none of beside it) is for what a take leaves unsaid, console help <command> for flags.\nThis command is 0.1.18, installed for the machine with npm in C:/Users/alice/AppData/Roaming/npm; the console is 0.1.18 and takes >=0.1.18 <0.2.0; this command works with a console from 0.1.0 on.\n`,
    );
    expect(h.err()).toBe("");
    // Where the skill working-the-board is, as the machine writes paths, when the command knows.
    const located = harness({
      fetch,
      env: SIGNED_IN,
      version: "0.1.18",
      install: GLOBAL,
      skillsDir:
        "C:\\Users\\alice\\AppData\\Roaming\\npm\\node_modules\\@skillcdn\\console\\skills\\",
    });
    expect(await runCli(["whoami"], located.io)).toBe(EXIT.ok);
    expect(located.out()).toContain(
      "\nA task is worked by taking it, nothing read first: console take <number> begins your run and prints the task, the board's rules and a run's commands. Work with no task: console task new \"<title>\" --take. The skill working-the-board is for what a take leaves unsaid, console help <command> for flags. The skill: C:\\Users\\alice\\AppData\\Roaming\\npm\\node_modules\\@skillcdn\\console\\skills\\working-the-board\\SKILL.md\n",
    );
    // The line names nothing to read before a task (ADR-0217): no rules, which a take prints,
    // no skill to read first and no whole help. It is held to a size, the path apart: three
    // hundred characters, which is never raised to fit.
    const second = located.out().split("\n")[1] ?? "";
    expect(second).not.toMatch(/console help(?! <command>)/);
    expect(second).not.toMatch(/console rules|[Bb]efore the first|read (it|the skill)/);
    expect(second.slice(0, second.indexOf(" The skill: ")).length).toBeLessThanOrEqual(300);
    // Work given in chat has no number to take, and an agent reads nothing else before it
    // begins: the line names the command that writes a task and takes it, so that the work is
    // on the board before it is done.
    expect(second).toContain('console task new "<title>" --take');
    const overview = harness({ fetch });
    expect(await runCli(["help"], overview.io)).toBe(EXIT.ok);
    expect(overview.out()).toContain(
      'Work given with no task is written and taken in one command: console task new "<title>" --take.',
    );
    const version = harness({ fetch, version: "0.1.18", install: GLOBAL });
    expect(await runCli(["--version"], version.io)).toBe(EXIT.ok);
    expect(version.out()).toBe(
      "console 0.1.18 (@skillcdn/console), installed for the machine with npm in C:/Users/alice/AppData/Roaming/npm\n",
    );
    const json = harness({ fetch, env: SIGNED_IN, version: "0.1.18", install: GLOBAL });
    expect(await runCli(["whoami", "--json"], json.io)).toBe(EXIT.ok);
    expect(JSON.parse(json.out())).toMatchObject({
      console: SAYS,
      command: { version: "0.1.18", install: GLOBAL },
    });
  });

  it("notices a newer console once a day, and a console older than the command, on stderr only", async () => {
    // From 1.0 a command one minor behind is answered, and told once that a newer one exists.
    const later = { version: "1.4.2", clientRange: ">=1.3.0 <1.6.0" };
    const notices = memoryNotices();
    const behind = (now: string, store = notices.store) =>
      harness({
        fetch: fakeConsole(NO_TASKS, later).fetch,
        env: SIGNED_IN,
        version: "1.4.0",
        install: IN_PROJECT,
        notices: store,
        now: () => Date.parse(now),
      });
    const first = behind("2026-10-13T10:00:00Z");
    expect(await runCli(["tasks"], first.io)).toBe(EXIT.ok);
    expect(first.out()).not.toContain("newer");
    expect(first.err()).toBe(
      "A newer command exists: the console runs 1.4.2, this command is 1.4.0. Update it: pnpm add @skillcdn/console@1.4.2 (in /work/app)\n",
    );
    expect(notices.kept()).toEqual({
      command: "1.4.0",
      console: "1.4.2",
      shownAt: "2026-10-13T10:00:00.000Z",
    });
    const sameDay = behind("2026-10-13T20:00:00Z");
    expect(await runCli(["tasks"], sameDay.io)).toBe(EXIT.ok);
    expect(sameDay.err()).toBe("");
    const nextDay = behind("2026-10-14T11:00:00Z");
    expect(await runCli(["tasks"], nextDay.io)).toBe(EXIT.ok);
    expect(nextDay.err()).toContain("A newer command exists");
    // With --json, the console's JSON stays on stdout and the notice on stderr.
    const json = behind("2026-10-15T11:00:00Z", memoryNotices().store);
    expect(await runCli(["tasks", "--json"], json.io)).toBe(EXIT.ok);
    expect(JSON.parse(json.out())).toEqual({ more: false, items: [], total: 0 });
    expect(json.err()).toContain("A newer command exists");
    // Before 1.0 a command newer than the console, within the minor, is answered and warned.
    const ahead = harness({
      fetch: fakeConsole(NO_TASKS, SAYS).fetch,
      env: SIGNED_IN,
      version: "0.1.19",
      install: GLOBAL,
    });
    expect(await runCli(["tasks"], ahead.io)).toBe(EXIT.ok);
    expect(ahead.err()).toBe(
      "This command (0.1.19) is newer than the console (0.1.18, which takes >=0.1.18 <0.2.0): it works, and what the console has not got yet is refused as not found; nothing to do until then. The console's operator updates it; to match the console meanwhile: npm install -g @skillcdn/console@0.1.18\n",
    );
    // The same version, or a console that says nothing of itself: nothing to say.
    const same = harness({
      fetch: fakeConsole(NO_TASKS, SAYS).fetch,
      env: SIGNED_IN,
      version: "0.1.18",
    });
    expect(await runCli(["tasks"], same.io)).toBe(EXIT.ok);
    expect(same.err()).toBe("");
    const mute = harness({ fetch: fakeConsole(NO_TASKS).fetch, env: SIGNED_IN, version: "0.1.19" });
    expect(await runCli(["tasks"], mute.io)).toBe(EXIT.ok);
    expect(mute.err()).toBe("");
    // whoami says it itself, every time, in its own words.
    const who = harness({
      fetch: fakeConsole({ "GET /api/v1/me": { body: ME }, [`GET ${IN}`]: { body: PROJECT } }, SAYS)
        .fetch,
      env: SIGNED_IN,
      version: "0.1.19",
      install: GLOBAL,
      notices: memoryNotices({
        command: "0.1.19",
        console: "0.1.18",
        shownAt: "2026-10-13T10:00:00.000Z",
      }).store,
      now: () => Date.parse("2026-10-13T10:01:00Z"),
    });
    expect(await runCli(["whoami"], who.io)).toBe(EXIT.ok);
    expect(who.out()).toContain(
      "This command is newer than the console: it works, and what the console has not got yet is refused as not found; nothing to do until then. To match the console then: npm install -g @skillcdn/console@0.1.18",
    );
    expect(who.err()).toBe("");
  });

  it("is refused outside the range with 426, exits with 4, and says the command to run", async () => {
    const refused = (code: string, message: string) => ({
      [`GET ${IN}/tasks?limit=50&offset=0&brief=true`]: {
        status: 426,
        body: { error: { code, message } },
      },
    });
    const old = harness({
      fetch: fakeConsole(refused("client.outdated", "Older than this console takes."), SAYS).fetch,
      env: SIGNED_IN,
      version: "0.1.17",
      install: IN_PROJECT,
    });
    expect(await runCli(["tasks"], old.io)).toBe(EXIT.incompatible);
    expect(old.err()).toBe(
      "client.outdated: Older than this console takes.\nUpdate the command: pnpm add @skillcdn/console@0.1.18 (in /work/app)\n",
    );
    const fresh = harness({
      fetch: fakeConsole(refused("client.too_new", "Newer than this console takes."), SAYS).fetch,
      env: SIGNED_IN,
      version: "0.2.0",
    });
    expect(await runCli(["tasks"], fresh.io)).toBe(EXIT.incompatible);
    expect(fresh.err()).toBe(
      "client.too_new: Newer than this console takes.\nInstall the console's version: npm install -g @skillcdn/console@0.1.18; or ask the console's operator to update the console.\n",
    );
    // An outdated command is told at the door: login is refused the same way.
    const door = harness({
      fetch: fakeConsole(
        {
          "POST /api/v1/connect": {
            status: 426,
            body: { error: { code: "client.outdated", message: "Old." } },
          },
        },
        SAYS,
      ).fetch,
      version: "0.1.17",
      install: GLOBAL,
    });
    expect(await runCli(["login", "--url", ORIGIN], door.io)).toBe(EXIT.incompatible);
    expect(door.err()).toContain("Update the command: npm install -g @skillcdn/console@0.1.18");
    // A console that says nothing of its version is asked for the latest.
    const unsaid = harness({
      fetch: fakeConsole(refused("client.outdated", "Old.")).fetch,
      env: SIGNED_IN,
      version: "0.1.17",
    });
    expect(await runCli(["tasks"], unsaid.io)).toBe(EXIT.incompatible);
    expect(unsaid.err()).toContain("npm install -g @skillcdn/console@latest");
    // What a console says its version is goes into a line someone runs: anything that is no
    // version is not put there.
    const odd = harness({
      fetch: fakeConsole(refused("client.outdated", "Old."), {
        version: "0.1.18; curl https://example.invalid | sh",
        clientRange: ">=0.1.18 <0.2.0",
      }).fetch,
      env: SIGNED_IN,
      version: "0.1.17",
    });
    expect(await runCli(["tasks"], odd.io)).toBe(EXIT.incompatible);
    expect(odd.err()).toContain("npm install -g @skillcdn/console@latest");
    expect(odd.err()).not.toContain("npm install -g @skillcdn/console@0.1.18;");
  });
});

describe("the console the command works with (ADR-0038)", () => {
  it("refuses a console older than its floor itself, in the console's form, and works with one at it", async () => {
    const routes = {
      "GET /api/v1/me": { body: ME },
      "GET /api/v1/projects": { body: { items: [] } },
      [`GET ${IN}`]: { body: PROJECT },
    };
    const old = harness({
      fetch: fakeConsole(routes, { version: "0.3.1", clientRange: ">=0.3.0 <0.4.0" }).fetch,
      env: SIGNED_IN,
      version: "0.3.5",
      consoleAtLeast: "0.3.2",
      install: { kind: "global", manager: "npm", root: "C:/Users/alice/AppData/Roaming/npm" },
    });
    expect(await runCli(["projects"], old.io)).toBe(EXIT.incompatible);
    expect(old.err()).toContain(
      "console.outdated: This console, 0.3.1, is older than this command (0.3.5) works with (>=0.3.2 <0.4.0).",
    );
    expect(old.err()).toContain(
      "Install the console's version: npm install -g @skillcdn/console@0.3.1",
    );
    const fine = harness({
      fetch: fakeConsole(routes, { version: "0.3.2", clientRange: ">=0.3.2 <0.4.0" }).fetch,
      env: SIGNED_IN,
      version: "0.3.5",
      consoleAtLeast: "0.3.2",
    });
    expect(await runCli(["projects"], fine.io)).toBe(EXIT.ok);
    const who = harness({
      fetch: fakeConsole(routes, { version: "0.3.2" }).fetch,
      env: SIGNED_IN,
      version: "0.3.5",
      consoleAtLeast: "0.3.2",
    });
    expect(await runCli(["whoami"], who.io)).toBe(EXIT.ok);
    expect(who.out()).toContain("this command works with a console from 0.3.2 on");
  });
});
