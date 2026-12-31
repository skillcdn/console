import { describe, expect, it, vi } from "vitest";
import { type CliIo, COMMAND_WORDS, EXIT } from "./cli.js";
import { COMMAND_HELP, formsOf, HELP_BOUNDS, helpFor, MEANT_BY } from "./help.js";
import type { Install } from "./install.js";
import { WAYS_ON } from "./refusals.js";
import { ME, PROJECT, TASK } from "./testing/board.js";
import {
  cliAt,
  fakeConsole,
  IN,
  memoryDirectory,
  memoryNotices,
  memoryStore,
  ORIGIN,
  one,
  pageOf,
  refusalOf,
} from "./testing/cli.js";

// The command's own words: its help, what it does not understand, and the versions it goes with.

describe("the console command", () => {
  it("says when to try again, where the console refused a request as one too many (ADR-0366)", async () => {
    const limited = (retryAfter: string | undefined) => {
      const { refuses } = fakeConsole({
        [`GET ${IN}/tasks/1`]: {
          ...refusalOf(429, "request.limited", "Too many requests in a short time."),
          ...(retryAfter === undefined ? {} : { headers: { "retry-after": retryAfter } }),
        },
      });
      return refuses;
    };
    const said = (hint: string) =>
      new RegExp(`^request\\.limited: Too many requests in a short time\\.\n.*${hint}\n$`);
    await limited("12")("task 1", said("Try again in 12 seconds\\."), { exit: EXIT.failed });
    await limited("1")("task 1", said("Try again in 1 second\\."), { exit: EXIT.failed });
    await limited(undefined)("task 1", said("Try again in a moment\\."), { exit: EXIT.failed });
  });

  it("says how it is used, and refuses what it does not understand", async () => {
    const { cli } = fakeConsole({});
    const whole = await cli("", { env: {} });
    // The overview is the lines of a run as they are typed, then the names of the rest
    // (ADR-0167); what holds everywhere is a page of its own. That every command is in it, and
    // its bound, are held by help.test.ts.
    expect(whole.out()).toMatch(/\n\* take <n> {2,}begins your run on a task/);
    expect(whole.out()).toMatch(/\n\* finish --summary "<text>" {2,}done: up for review/);
    expect(whole.out()).not.toContain("--agent");
    expect(whole.out()).toContain("console help everywhere");
    expect(whole.out()).toContain("console help <command>");
    expect(new TextEncoder().encode(whole.out()).length).toBeLessThanOrEqual(HELP_BOUNDS.overview);
    // A command's page: its forms a line each, with every flag, then what to know and its
    // limits. What each page says is held by help.test.ts.
    const report = await cli("help report", { env: {} });
    expect(
      report
        .out()
        .startsWith(
          "console report <markdown>|--file <path>|- [--task <number|id>|--run <id>]\n\n",
        ),
    ).toBe(true);
    // A form has a page of its own, and --help after a form opens it.
    const taskNew = await cli("help task new", { env: {} });
    expect(
      taskNew.out().startsWith("console task new <title> [--body <markdown>|--file <path>]"),
    ).toBe(true);
    const formFlagged = await cli("task new --help", { env: {} });
    expect(formFlagged.out()).toBe(taskNew.out());
    // A page that names a skill says where it is, as the command knows it.
    const desk = await cli("help desk", { skillsDir: "/opt/console/skills/", env: {} });
    expect(desk.out()).toContain(": /opt/console/skills/keeping-a-desk/SKILL.md\n");
    const noForm = await cli("help task delete", { env: {}, exit: EXIT.usage });
    expect(noForm.err()).toBe(
      "Not a form of task: delete. Its forms with a page: new, edit, pass, back, archive, restore, follow, mute. console help task says each in a line.\n",
    );
    // Who would act here and in which project, from what this machine keeps: asked of nobody.
    expect(whole.out()).toContain("Not signed in: ");
    const here = await cli("help", {
      env: { CONSOLE_PROJECT: "web" },
      store: memoryStore(one(ORIGIN, "cns_t_kept")).store,
    });
    expect(here.out()).toContain(`You act as alice at ${ORIGIN}.\n`);
    expect(here.out()).toContain("This folder works in the project web.");
    let version = await cli("--version", { version: "0.1.1", env: {} });
    expect(version.out()).toBe("console 0.1.1 (@skillcdn/console)\n");
    // Where the documentation of that version is, beside it and not in what a script reads (ADR-0294).
    expect(version.err()).toBe(
      "The documentation of this version is a pack for an MCP client or skillcdn find: https://skillcdn.ai/gh/skillcdn/console@@skillcdn/console@0.1.1:\n",
    );
    const installed = await cli("-v", {
      version: "0.1.1",
      skillsDir: "/usr/lib/node_modules/@skillcdn/console/skills/",
      env: {},
    });
    expect(installed.out()).toBe("console 0.1.1 (@skillcdn/console)\n");
    expect(installed.err()).toContain(
      "in the package, /usr/lib/node_modules/@skillcdn/console: docs/start.md, skills/, docs/specs/ and CHANGELOG.md; whole, a pack",
    );
    version = await cli("help", { version: "0.1.1", env: {} });
    expect(version.out()).toContain("console 0.1.1: your organization's board");
    const nameless = await cli("version", { env: {} });
    expect(nameless.out()).toContain("version unknown");
    const flagged = await cli("report --help", { env: {} });
    expect(flagged.out()).toBe(report.out());
  });

  it("keeps the overview within its bound wherever it is asked, signed in or not", async () => {
    const { cli } = fakeConsole({});
    const at = "https://console.organization.example";
    const signedIn = one(at, "cns_t_kept", "someone@organization.example");
    const two = {
      ...signedIn,
      logins: [
        ...signedIn.logins,
        ...one(at, "cns_t_other", "another@organization.example").logins,
      ],
    };
    const bound = (account?: string) =>
      memoryDirectory({
        url: at,
        project: "website",
        ...(account === undefined ? {} : { account }),
      }).store;
    const wheres: readonly (readonly [says: string, over: Partial<CliIo>])[] = [
      ["Not signed in: console login --url <the console's origin>.", {}],
      ["You act as someone@organization.example at", { store: memoryStore(signedIn).store }],
      [
        "You act as whoever CONSOLE_TOKEN is of at",
        { env: { CONSOLE_URL: at, CONSOLE_TOKEN: "t" } },
      ],
      [
        "Of CONSOLE_URL and CONSOLE_TOKEN only CONSOLE_TOKEN is set",
        { env: { CONSOLE_TOKEN: "t" } },
      ],
      [`Not signed in at ${at}: console login --url ${at}.`, { directory: bound() }],
      [
        `Not signed in at ${at} as nobody@organization.example: console login --url ${at}.`,
        { directory: bound("nobody@organization.example"), store: memoryStore(signedIn).store },
      ],
      ["Several accounts are signed in at", { directory: bound(), store: memoryStore(two).store }],
    ];
    for (const [says, over] of wheres) {
      const said = (await cli("", { env: {}, version: "0.10.12", ...over })).out();
      expect(said).toContain(says);
      expect(new TextEncoder().encode(said).length, says).toBeLessThanOrEqual(HELP_BOUNDS.overview);
    }
  });

  it("offers in place of a word that is no form a line the command takes as it stands, or the forms of the one that was meant (ADR-0167)", async () => {
    const ID = "0199c4d8-0000-7000-8000-000000000020";
    const wrong: readonly (readonly [typed: string, offered: string])[] = [
      ["task finish 37 --summary x", "console finish --task 37 --summary x"],
      ["task 37 finish --summary x", "console finish --task 37 --summary x"],
      ["task report 37 half", "console report --task 37 half"],
      [
        'task ask 37 "Which?" --option a --option b',
        "console ask --task 37 'Which?' --option a --option b",
      ],
      ["task 37 hand-in n.txt", "console hand-in --task 37 n.txt"],
      ["task runs 40", "console runs --task 40"],
      ["task run 40", "console run --task 40"],
      ["task decisions 40", "console decisions --task 40"],
      ["task abandon 37", "console abandon --task 37"],
      ["task start 37", "console take 37"],
      ["task reply 37 Seen", "console comment 37 Seen"],
      ["task status 37", "console task 37"],
      ["task delete 37", "console task archive 37"],
      ["task file 37 notes.txt", "console file 37 notes.txt"],
      ["task update 37 --state done", "console task edit 37 --state done"],
      ["run show 37", "console run --task 37"],
      [`run show ${ID}`, `console run ${ID}`],
      [
        "doc create guides/new --title New --body Hi",
        "console doc write guides/new --title New --body Hi",
      ],
      ["secret status git.token", "console secrets"],
      // What would be read of a file or of standard input is not read to see whether it is taken.
      ["task comment 37 --file words.md", "console comment 37 --file words.md"],
      ["task comment 37 -", "console comment 37 -"],
      [`run ${ID} finish --summary x`, `console finish --run ${ID} --summary x`],
      [`run report ${ID} half`, `console report --run ${ID} half`],
      [`decision answer ${ID} --option 2`, `console answer ${ID} --option 2`],
      ["project use web", "console use web"],
    ];
    const { calls, cli } = fakeConsole({}, { unlisted: true });
    const unread = vi.fn(async () => "Seen.");
    const said = async (typed: string): Promise<string> => {
      const before = calls.length;
      const ran = await cli(typed, { exit: EXIT.usage, readFile: unread, readStdin: unread });
      expect(ran.out()).toBe("");
      expect(calls.length, typed).toBe(before);
      expect(unread, typed).not.toHaveBeenCalled();
      return ran.err();
    };
    for (const [typed, offered] of wrong) {
      const [thing = "", first = "", second = ""] = typed.split(" ");
      const word = /^(?:\d|0199)/.test(first) ? second : first;
      expect(await said(typed)).toBe(`Not a form of ${thing}: ${word}. ${offered}\n`);
      // Typed next, it is taken: what it ends on is the console's, which has none of these.
      const next = offered.replace(/^console /, "").replaceAll("'", '"');
      const directory = memoryDirectory().store;
      const words = async () => "Seen.";
      const read = { readBytes: async () => new Uint8Array(1), readFile: words, readStdin: words };
      await cli(next, { exit: EXIT.failed, ...read, directory });
    }
    // Where the words are none the command takes, its forms, each with what it takes.
    for (const [typed, starts] of [
      ["task fail 37 no", "Not a form of task: fail. console fail [--summary "],
      ["task comment 37", "Not a form of task: comment. console comment <number|id> "],
      ["task take 37 --quietly", "Not a form of task: take. console take <number|id> "],
      // An edit of nothing, a page with no title, a task's file with no name, words beside a run's id.
      ["task update 37", "Not a form of task: update. console task edit <number|id> "],
      [`goal update ${ID}`, "Not a form of goal: update. console goal <id>  or  console goal new "],
      ["doc create guides/new --body Hi", "Not a form of doc: create. console doc write <path> "],
      ["task file 37", "Not a form of task: file. console file <number> <name>  or  console task "],
      [`run abandon ${ID} "no longer"`, "Not a form of run: abandon. console abandon "],
      [
        "person delete dana",
        "Not a form of person: delete. console person deactivate <member>  or  console person erase <member> --for-good\n",
      ],
    ] as const) {
      expect((await said(typed)).startsWith(starts), typed).toBe(true);
    }
    // What is another thing by itself, or is said of a task, is offered for none else.
    for (const typed of ["task goal 40 g1", "task category 40 design", "task member 40 dana"]) {
      const word = typed.split(" ")[1];
      expect(await said(typed)).toBe(
        `Not a form of task: ${word}. Its forms with a page: new, edit, pass, back, archive, restore, follow, mute. console help task says each in a line.\n`,
      );
    }
    expect(await said("goal close abc")).toMatch(
      /^Not a form of goal: close\.\nconsole goal <id>\n/,
    );
    expect(await said("team use design")).not.toContain("console use");
    // A long text is not said back: whoever typed it would pay for it again.
    expect(await said(`task comment 37 "${"word ".repeat(3_000)}"`)).toBe(
      "Not a form of task: comment. console comment 37 '<as typed>'\n",
    );
  });

  it("prints the page of a thing for the word help after it", async () => {
    const { calls, cli } = fakeConsole({});
    for (const thing of [
      "task",
      "run",
      "goal",
      "doc",
      "person",
      "member",
      "team",
      "agent",
      "plugin",
      "workspace",
    ]) {
      expect((await cli([thing, "help"])).out(), thing).toBe((await cli(["help", thing])).out());
      // A line the command prints carries its console where that is not the default.
      const at = [thing, "help", "--url", "https://other.example"];
      expect((await cli(at)).out(), thing).toBe((await cli(["help", thing])).out());
    }
    expect(calls).toEqual([]);
  });

  it("answers a mistake with a sentence and what is typed instead, never with a page (ADR-0167)", async () => {
    const { calls, cli } = fakeConsole({});
    const said = async (...args: string[]): Promise<string> => {
      const ran = await cli(args, { exit: EXIT.usage });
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
    // An option that is none of the command's: the command's forms, with every option it takes,
    // so that the next try needs no page. The parser's own advice on other things is not said.
    const TAKES = "Every command takes --json, --project, --url and --account; this one:\n";
    const lines = (name: string, form?: string): string =>
      formsOf(name, form)
        .map((line) => `${line}\n`)
        .join("");
    expect(await said("tasks", "--bogus")).toBe(
      `Not an option of this command: --bogus. ${TAKES}${lines("tasks")}`,
    );
    expect(await said("categories", "--bogus")).toBe(
      `Not an option of this command: --bogus. ${TAKES}console categories\n`,
    );
    // A word that begins with a dash and was meant as a word is told how it is given.
    expect(await said("report", "-5 degrees")).toContain(
      "A word that begins with - and is no option goes after --.",
    );
    expect(await said("categories", "extra")).toBe(
      "This command takes no word beside its options: extra.\nconsole categories\n",
    );
    expect(await said("tasks", "--state")).toBe(
      `Option '--state <value>' argument missing\n${lines("tasks")}`,
    );
    // What a command asks for is said with the form to type, and that is all there is to say.
    expect(await said("take")).toBe("Say which task: console take <number|id> [--rules <mark>]\n");
    expect(await said("task", "edit")).toMatch(/^[^\n]*console task edit <[^\n]*\n$/);
    expect(await said("plugin", "hello", "revoke")).toMatch(
      /^[^\n]*console plugin hello revoke <grant id>\n$/,
    );
    expect(await said("agent")).toBe(
      "Say which agent account, or what to do: console agent <handle|me>, or console agent new|tell|interrupt|stop|restart|reset|wake|set|settings|move|signals|record|messages|secrets|secret|invite|setup ...\n",
    );
    // A form's word with no command before it is no command: the answer names the forms that
    // end in it, each as it is typed, and that is all it takes to type the line again.
    const forms: Readonly<Record<string, string>> = {
      write: "doc write, rules write",
      archive: "doc archive, project archive, task archive",
      restore: "doc restore, project restore, task restore",
      follow: "task follow",
      mute: "task mute",
    };
    for (const [word, named] of Object.entries(forms)) {
      const answer = `Not a command: ${word}. It is a form: ${named}.\n`;
      expect(await said(word, "guides/onboarding")).toBe(answer);
      expect(await said(word)).toBe(answer);
      // Asked of the help, or with --help, the word is answered the same where several forms
      // end in it, and with the page of the one where one does.
      for (const words of [
        ["help", word],
        [word, "--help"],
      ]) {
        const asked = await cli(words, { exit: named.includes(",") ? EXIT.usage : EXIT.ok });
        expect(`${asked.out()}${asked.err()}`).toBe(
          named.includes(",") ? answer : (await cli(["help", ...named.split(" ")])).out(),
        );
      }
    }
    // The forms are said in place of the nearest commands: the word was typed whole.
    expect(await said("wake", "me")).toBe("Not a command: wake. It is a form: agent wake.\n");
    // Nothing of this asks the console anything.
    expect(calls).toEqual([]);
    // A word after a thing that is no form of it: the line that does it, with what was typed.
    expect(await said("task", "show", "12", "--project", "web")).toBe(
      "Not a form of task: show. console task 12 --project web\n",
    );
    expect(await said("task", "assign", "12")).toBe(
      "Not a form of task: assign. console task edit <number> --worker <member>\n",
    );
    expect(calls).toEqual([]);
    // A refusal of the console is no misuse: its own words, then the way on.
    const refused = await fakeConsole({
      [`GET ${IN}/tasks/99`]: refusalOf(404, "task.not_found", "The task was not found."),
    }).cli("task 99", { exit: EXIT.failed });
    expect(refused.err()).toBe(
      'task.not_found: The task was not found.\nconsole tasks --search "<words>" finds one by its title; one of another project is named with --project <key>.\n',
    );
  });

  it("runs every command that has a page, and no other word (ADR-0167)", () => {
    expect([...COMMAND_WORDS].sort()).toEqual(Object.keys(COMMAND_HELP).sort());
  });

  it("answers by the form that was typed, wherever its word or its flag stands (ADR-0167)", async () => {
    const { calls, cli } = fakeConsole({});
    const said = async (...args: string[]): Promise<string> => {
      const ran = await cli(args, { exit: EXIT.usage });
      expect(ran.out()).toBe("");
      return ran.err();
    };
    const page = async (...args: string[]): Promise<string> => {
      const ran = await cli(args);
      return ran.out();
    };
    // An account's own wake that was mistyped is answered with the lines of that form, its own
    // and a supervisor's each with what it takes, wherever `me` stands among the options.
    const wakes = `${formsOf("agent", "wake").join("\n")}\n`;
    expect(wakes).toContain("console agent wake me ");
    for (const typed of [
      ["me", "--bogus"],
      ["--at", "09:00", "me", "--bogus"],
      ["mira", "--bogus"],
    ]) {
      expect(await said("agent", "wake", ...typed)).toBe(
        `Not an option of this command: --bogus. Every command takes --json, --project, --url and --account; this one:\n${wakes}`,
      );
    }
    expect(await said("agent", "wake", "me", "--cancel", "--key")).toBe(
      `Option '--key <value>' argument missing\n${wakes}`,
    );
    // What only an account's own wake takes is refused of another's.
    expect(await said("agent", "wake", "mira", "--in", "5")).toContain(
      "Not an option of this command: --in.",
    );
    // A form that is typed as a flag has its page from --help and its lines after a mistake,
    // and a folder or a name that reads as its word does not.
    expect(await page("skills", "--search", "deploy", "--help")).toBe(
      await page("help", "skills", "search"),
    );
    expect(await page("skills", "guides", "--rows", "--help")).toBe(
      await page("help", "skills", "rows"),
    );
    expect(await page("secret", "--accept", "--help")).toBe(await page("help", "secret", "accept"));
    expect(await said("skills", "--search")).toBe(
      `Option '--search <value>' argument missing\n${formsOf("skills", "search").join("\n")}\n`,
    );
    expect(await said("skills", "rows", "--bogus")).toContain(
      `; this one:\n${formsOf("skills").join("\n")}\n`,
    );
    expect(await page("skills", "rows", "--help")).toBe(await page("help", "skills"));
    // The word of a form is read where a form stands: first, or after a plugin's key.
    expect(await said("agent", "mira", "wake", "--bogus")).toContain(
      `; this one:\n${formsOf("agent").join("\n")}\n`,
    );
    expect(await page("agent", "mira", "wake", "--help")).toBe(await page("help", "agent"));
    expect(await page("plugin", "hello", "records", "--help")).toBe(
      await page("help", "plugin", "records"),
    );
    // A word agents typed for a command that is none, near no name, is answered with the line
    // that does it, whole: their next request is that line and no page of help.
    expect(await said("search", "parser")).toBe(
      'Not a command: search. console tasks --search "<words>"  or  console docs --search "<words>"\n',
    );
    expect(await said("help", "review")).toBe(
      'Not a command: review. console task pass <number>  or  console task back <number> "<what is left>"\n',
    );
    for (const [word, lines] of Object.entries(MEANT_BY)) {
      expect(COMMAND_WORDS, word).not.toContain(word);
      for (const line of lines) {
        const [, command = "", form = ""] = line.split(" ");
        expect(COMMAND_WORDS, line).toContain(command);
        expect(await page("help", command, ...(/^[a-z]+$/.test(form) ? [form] : []))).toContain(
          `console ${command}`,
        );
      }
    }
    // What an object answers to by itself is no command, no form and no page.
    for (const word of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
      expect(await said(word)).toBe(`Not a command: ${word}. console help lists the commands.\n`);
      expect(await said("help", word)).toBe(
        `Not a command: ${word}. console help lists the commands.\n`,
      );
      expect(await said(word, "--help")).toBe(
        `Not a command: ${word}. console help lists the commands.\n`,
      );
      expect(await said("help", "task", word)).toContain(`Not a form of task: ${word}.`);
      expect(await page("task", word, "--help")).toBe(await page("help", "task"));
      expect(await said("doc", word, "extra")).toBe(
        "Say which page: console doc <path> [--version <n>|--versions]\n",
      );
    }
    // A word with an apostrophe is said whole.
    expect(await said("categories", "it's")).toBe(
      "This command takes no word beside its options: it's.\nconsole categories\n",
    );
    expect(await said("categories", "--don't do that")).toBe(
      "Not an option of this command: --don't do that. Every command takes --json, --project, --url and --account; this one:\nconsole categories\n",
    );
    const dashed = await said("report", "--don't do that");
    expect(dashed).toContain(
      "Not an option of this command: --don't do that. A word that begins with - and is no option goes after --. Every",
    );
    expect(calls).toEqual([]);
  });

  it("needs a console and a token, and says how to sign in without them", async () => {
    const { calls, refuses } = fakeConsole({});
    await refuses("tasks", "console login --url", { exit: EXIT.failed, env: {} });
    expect(calls).toHaveLength(0);
  });

  it("says what the console refused, with its code, and hints at what to do", async () => {
    const { cli } = fakeConsole({
      [`GET ${IN}/tasks/7`]: { body: TASK },
      [`POST ${IN}/runs`]: refusalOf(409, "run.task_closed", "the task is done or dropped"),
    });
    const h = await cli("take 7", { exit: EXIT.failed });
    expect(h.err()).toBe(
      "run.task_closed: the task is done or dropped\nWhere it is to be worked again, it is opened first: console task edit <number> --state ready\n",
    );
    const out = fakeConsole({
      [`GET ${IN}/tasks?open=true&limit=50&offset=0&brief=true`]: refusalOf(
        401,
        "auth.required",
        "Sign in to continue.",
      ),
    });
    const o = await out.cli("tasks", { exit: EXIT.failed });
    expect(o.err()).toContain("auth.required");
    expect(o.err()).toContain("console login");
    // A token the console knows, for a person who is out, is told why and what to do (ADR-0044).
    const refused = fakeConsole({
      [`GET ${IN}/tasks?open=true&limit=50&offset=0&brief=true`]: refusalOf(
        403,
        "auth.deactivated",
        "The person is deactivated.",
      ),
    });
    const r = await refused.cli("tasks", { exit: EXIT.failed });
    expect(r.err()).toContain("auth.deactivated: The person is deactivated.");
    expect(r.err()).toContain("People page");
    expect(r.err()).toContain("console logout");
  });

  it("sends whoever was refused on to commands there are, in forms and with flags they take", async () => {
    const codes = Object.keys(WAYS_ON);
    const everywhere = JSON.stringify(helpFor(["everywhere"]));
    const sentTo: string[] = [];
    for (const code of codes) {
      const { cli } = fakeConsole({ "GET /api/v1/me": refusalOf(409, code, "Refused.") });
      const { err } = await cli("whoami", {
        exit: /^(?:client|console)\./.test(code) ? EXIT.incompatible : EXIT.failed,
      });
      const hint = err().replace(`${code}: Refused.\n`, "");
      expect(hint, code).not.toBe("");
      // A command is named as it is typed, and the console itself is "the console".
      for (const [, line = ""] of hint.matchAll(/(?<!the |this )\bconsole ([a-z][^.;:,\n]*)/gi)) {
        const [command = ""] = line.split(" ");
        const page = JSON.stringify(COMMAND_HELP[command]);
        expect(page, `${code}: console ${line}`).toBeDefined();
        const [form] = /^[a-z]+(?:-[a-z]+)*(?: [a-z]+(?:-[a-z]+)*)* </.exec(line) ?? [""];
        // The word after it may be one the form also goes without.
        expect(page?.replaceAll("[<", "<"), `${code}: console ${line}`).toContain(form);
        for (const [flag] of line.matchAll(/--[a-z-]+/g)) {
          expect(page + everywhere, `${code}: console ${line}`).toContain(flag);
        }
        sentTo.push(command);
      }
    }
    expect(codes.length).toBeGreaterThan(40);
    expect(new Set(sentTo).size).toBeGreaterThan(10);
  });
});

describe("configuring, as the person", () => {
  it("reads a number below zero after an option that takes a value as that value, and leaves to the command whether it takes it", async () => {
    const { calls, cli } = fakeConsole({});
    for (const [args, says] of [
      // Refused in the command's own words, and no longer as a value the parser calls ambiguous.
      [["agent", "signals", "mira", "--before", "-3"], "Not a signal's number: -3"],
      [["notifications", "--offset", "-1"], "--offset"],
      [["agent", "turns", "mira", "--limit", "-5"], "Not a number of turns, 1 to 200: -5"],
      // After an option that takes no value, it is no value, and is said as no option.
      [["notifications", "--unread", "-1"], "Not an option of this command: -1."],
    ] as const) {
      const h = await cli([...args], { exit: EXIT.usage });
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
    [`GET ${IN}/tasks?open=true&limit=50&offset=0&brief=true`]: pageOf(),
    [`GET ${IN}/tasks?open=true&limit=50&offset=0`]: pageOf(),
  };

  it("names itself on every request, and says where it is installed and what the console takes", async () => {
    const { calls, cli } = fakeConsole(
      { "GET /api/v1/me": { body: ME }, [`GET ${IN}`]: { body: PROJECT } },
      SAYS,
    );
    const userAgent = "skillcdn-console/0.1.18 (cli; node 24.11.0; win32)";
    const h = await cli("whoami", { version: "0.1.18", userAgent, install: GLOBAL });
    expect(new Headers(calls[0]?.init?.headers).get("user-agent")).toBe(userAgent);
    expect(h.out()).toBe(
      `alice (member) at Acme, ${ORIGIN}; project web (The web app), named by CONSOLE_PROJECT\nA task is worked by taking it, nothing read first: console take <number> prints the task, the rules and a run's commands. Work with no task: console task new "<title>" --take. For what a take leaves unsaid: the skill working-the-board, in the skills folder of the package @skillcdn/console, which this build has none of beside it.\nThe console and this command are 0.1.18.\n`,
    );
    expect(h.err()).toBe("");
    // Where the skill working-the-board is, as the machine writes paths, when the command knows.
    const located = await cli("whoami", {
      version: "0.1.18",
      install: GLOBAL,
      skillsDir:
        "C:\\Users\\alice\\AppData\\Roaming\\npm\\node_modules\\@skillcdn\\console\\skills\\",
    });
    expect(located.out()).toContain(
      '\nA task is worked by taking it, nothing read first: console take <number> prints the task, the rules and a run\'s commands. Work with no task: console task new "<title>" --take. For what a take leaves unsaid, the skill working-the-board: C:\\Users\\alice\\AppData\\Roaming\\npm\\node_modules\\@skillcdn\\console\\skills\\working-the-board\\SKILL.md\n',
    );
    // The line names nothing to read before a task (ADR-0217): no rules, which a take prints,
    // no skill to read first and no whole help. It is held to a size, the path apart: three
    // hundred characters once, and less since, which is never raised to fit.
    const second = located.out().split("\n")[1] ?? "";
    expect(second).not.toMatch(/console help(?! <command>)/);
    expect(second).not.toMatch(/console rules|[Bb]efore the first|read (it|the skill)/);
    expect(second.slice(0, second.indexOf(": C:")).length).toBeLessThanOrEqual(240);
    // Work given in chat has no number to take, and an agent reads nothing else before it
    // begins: the line names the command that writes a task and takes it, so that the work is
    // on the board before it is done.
    expect(second).toContain('console task new "<title>" --take');
    const overview = await cli("help", { env: {} });
    expect(overview.out()).toContain(
      'task new "<title>" --take               the same for work with no task yet',
    );
    const version = await cli("--version", { version: "0.1.18", install: GLOBAL, env: {} });
    expect(version.out()).toBe(
      "console 0.1.18 (@skillcdn/console), installed for the machine with npm in C:/Users/alice/AppData/Roaming/npm\n",
    );
    const json = await cli("whoami --json", { version: "0.1.18", install: GLOBAL });
    expect(JSON.parse(json.out())).toMatchObject({
      console: SAYS,
      command: { version: "0.1.18", install: GLOBAL },
    });
  });

  it("notices a newer console once a day, and a console older than the command, on stderr only", async () => {
    // From 1.0 a command one minor behind is answered, and told once that a newer one exists.
    const later = { version: "1.4.2", clientRange: ">=1.3.0 <1.6.0" };
    const notices = memoryNotices();
    const behind = (now: string, store = notices.store) => ({
      version: "1.4.0",
      install: IN_PROJECT,
      notices: store,
      now: () => Date.parse(now),
    });
    const first = await cliAt(
      fakeConsole(NO_TASKS, later).fetch,
      "tasks",
      behind("2026-10-13T10:00:00Z"),
    );
    expect(first.out()).not.toContain("newer");
    expect(first.err()).toBe(
      "A newer command exists: the console runs 1.4.2, this command is 1.4.0. Update it: pnpm add @skillcdn/console@1.4.2 (in /work/app)\n",
    );
    expect(notices.kept()).toEqual({
      command: "1.4.0",
      console: "1.4.2",
      shownAt: "2026-10-13T10:00:00.000Z",
    });
    const sameDay = await cliAt(
      fakeConsole(NO_TASKS, later).fetch,
      "tasks",
      behind("2026-10-13T20:00:00Z"),
    );
    expect(sameDay.err()).toBe("");
    const nextDay = await cliAt(
      fakeConsole(NO_TASKS, later).fetch,
      "tasks",
      behind("2026-10-14T11:00:00Z"),
    );
    expect(nextDay.err()).toContain("A newer command exists");
    // With --json, the console's JSON stays on stdout and the notice on stderr.
    const json = await cliAt(
      fakeConsole(NO_TASKS, later).fetch,
      "tasks --json",
      behind("2026-10-15T11:00:00Z", memoryNotices().store),
    );
    expect(JSON.parse(json.out())).toEqual({ more: false, items: [], total: 0 });
    expect(json.err()).toContain("A newer command exists");
    // Before 1.0 a command newer than the console, within the minor, is answered and warned.
    const ahead = await fakeConsole(NO_TASKS, SAYS).cli("tasks", {
      version: "0.1.19",
      install: GLOBAL,
    });
    expect(ahead.err()).toBe(
      "This command (0.1.19) is newer than the console (0.1.18, which takes >=0.1.18 <0.2.0): it works, and what the console has not got yet is refused as not found; nothing to do until then. The console's operator updates it; to match the console meanwhile: npm install -g @skillcdn/console@0.1.18\n",
    );
    // The same version, or a console that says nothing of itself: nothing to say.
    const same = await fakeConsole(NO_TASKS, SAYS).cli("tasks", { version: "0.1.18" });
    expect(same.err()).toBe("");
    const mute = await fakeConsole(NO_TASKS).cli("tasks", { version: "0.1.19" });
    expect(mute.err()).toBe("");
    // whoami says it itself, every time, in its own words.
    const who = await fakeConsole(
      { "GET /api/v1/me": { body: ME }, [`GET ${IN}`]: { body: PROJECT } },
      SAYS,
    ).cli("whoami", {
      version: "0.1.19",
      install: GLOBAL,
      notices: memoryNotices({
        command: "0.1.19",
        console: "0.1.18",
        shownAt: "2026-10-13T10:00:00.000Z",
      }).store,
      now: () => Date.parse("2026-10-13T10:01:00Z"),
    });
    expect(who.out()).toContain(
      "This command is newer than the console: it works, and what the console has not got yet is refused as not found; nothing to do until then. To match the console then: npm install -g @skillcdn/console@0.1.18",
    );
    expect(who.err()).toBe("");
  });

  it("is refused outside the range with 426, exits with 4, and says the command to run", async () => {
    const refused = (code: string, message: string) => ({
      [`GET ${IN}/tasks?open=true&limit=50&offset=0&brief=true`]: refusalOf(426, code, message),
    });
    const old = await fakeConsole(
      refused("client.outdated", "Older than this console takes."),
      SAYS,
    ).cli("tasks", { version: "0.1.17", install: IN_PROJECT, exit: EXIT.incompatible });
    expect(old.err()).toBe(
      "client.outdated: Older than this console takes.\nUpdate the command: pnpm add @skillcdn/console@0.1.18 (in /work/app)\n",
    );
    const fresh = await fakeConsole(
      refused("client.too_new", "Newer than this console takes."),
      SAYS,
    ).cli("tasks", { version: "0.2.0", exit: EXIT.incompatible });
    expect(fresh.err()).toBe(
      "client.too_new: Newer than this console takes.\nInstall the console's version: npm install -g @skillcdn/console@0.1.18; or ask the console's operator to update the console.\n",
    );
    // An outdated command is told at the door: login is refused the same way.
    const door = await fakeConsole(
      {
        "POST /api/v1/connect": refusalOf(426, "client.outdated", "Old."),
      },
      SAYS,
    ).cli(`login --url ${ORIGIN}`, {
      version: "0.1.17",
      install: GLOBAL,
      env: {},
      exit: EXIT.incompatible,
    });
    expect(door.err()).toContain("Update the command: npm install -g @skillcdn/console@0.1.18");
    // A console that says nothing of its version is asked for the latest.
    const unsaid = await fakeConsole(refused("client.outdated", "Old.")).cli("tasks", {
      version: "0.1.17",
      exit: EXIT.incompatible,
    });
    expect(unsaid.err()).toContain("npm install -g @skillcdn/console@latest");
    // What a console says its version is goes into a line someone runs: anything that is no
    // version is not put there.
    const odd = await fakeConsole(refused("client.outdated", "Old."), {
      version: "0.1.18; curl https://example.invalid | sh",
      clientRange: ">=0.1.18 <0.2.0",
    }).cli("tasks", { version: "0.1.17", exit: EXIT.incompatible });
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
    const old = await fakeConsole(routes, { version: "0.3.1", clientRange: ">=0.3.0 <0.4.0" }).cli(
      "projects",
      {
        version: "0.3.5",
        consoleAtLeast: "0.3.2",
        install: { kind: "global", manager: "npm", root: "C:/Users/alice/AppData/Roaming/npm" },
        exit: EXIT.incompatible,
      },
    );
    expect(old.err()).toContain(
      "console.outdated: This console, 0.3.1, is older than this command (0.3.5) works with (>=0.3.2 <0.4.0).",
    );
    expect(old.err()).toContain(
      "Install the console's version: npm install -g @skillcdn/console@0.3.1",
    );
    await fakeConsole(routes, { version: "0.3.2", clientRange: ">=0.3.2 <0.4.0" }).cli("projects", {
      version: "0.3.5",
      consoleAtLeast: "0.3.2",
    });
    const who = await fakeConsole(routes, { version: "0.3.2" }).cli("whoami", {
      version: "0.3.5",
      consoleAtLeast: "0.3.2",
    });
    expect(who.out()).toContain("this command works with a console from 0.3.2 on");
  });
});
