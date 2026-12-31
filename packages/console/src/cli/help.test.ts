import { describe, expect, it } from "vitest";
import { MAX_SUMMARY_LENGTH, MAX_TITLE_LENGTH } from "../limits.js";
import { RESERVED_HANDLES } from "../schemas.js";
import {
  COMMAND_HELP,
  formsEndingIn,
  formsOf,
  HELP_BOUNDS,
  helpFor,
  meantAfter,
  nearestCommands,
  usage,
} from "./help.js";

const bytes = (text: string): number => new TextEncoder().encode(text).length;

/** A path of ordinary length for the package's skills, as a machine-wide install on Windows has it. */
const SKILLS =
  "C:\\Users\\someone\\AppData\\Roaming\\npm\\node_modules\\@skillcdn\\console\\skills\\";

/** The page of the words typed after `console help`. */
const pageOf = (words: string, skillsDir?: string): string => {
  const found = helpFor(words.split(" "), skillsDir);
  if (!("page" in found)) {
    throw new Error(`no page for ${words}`);
  }
  return found.page;
};

/** Every page there is: a command's, and each of its forms'. */
const pages = (): { readonly words: string; readonly text: string }[] =>
  Object.entries(COMMAND_HELP).flatMap(([name, help]) =>
    [name, ...Object.keys(help.forms ?? {}).map((form) => `${name} ${form}`)].map((words) => ({
      words,
      text: pageOf(words, SKILLS),
    })),
  );

describe("the help of the command (ADR-0167)", () => {
  it("keeps the overview within its bound, with every command named in it", () => {
    const overview = usage("0.6.3");
    expect(bytes(overview)).toBeLessThanOrEqual(HELP_BOUNDS.overview);
    const unnamed = Object.keys(COMMAND_HELP).filter(
      (name) => !new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(overview),
    );
    expect(unnamed).toEqual([]);
    // A line of it begins with a command, so that it is one to type after `console`.
    const begun = [...overview.matchAll(/^[ *] ([a-z-]+)/gm)].map(([, word = ""]) => word);
    expect(begun.length).toBeGreaterThan(15);
    expect(begun.filter((word) => COMMAND_HELP[word] === undefined)).toEqual([]);
    // It says how one is typed, where it is said in full and where what holds everywhere is.
    expect(overview).toContain("Type each line after console, as console take 12;");
    expect(overview).toContain("console help <command>");
    expect(overview).toContain("console help everywhere");
  });

  it("says in the overview who acts and in which project, and marks what needs one where none is named", () => {
    // A login, an address and a key of ordinary length, within the same bound.
    const who = "You act as someone@organization.example at https://console.organization.example.";
    const unbound = usage("0.6.3", { who });
    expect(bytes(unbound)).toBeLessThanOrEqual(HELP_BOUNDS.overview);
    expect(unbound.startsWith(`console 0.6.3: your organization's board. ${who}\n`)).toBe(true);
    expect(unbound).toContain(
      "a line marked * takes --project <key> where you work in several (console projects)",
    );
    expect(unbound).toMatch(/^\* take <n>/m);
    expect(unbound).toMatch(/^ {2}work /m);
    // Where the folder names a project every line works as it stands, and none is marked.
    const bound = usage("0.6.3", { who, project: "website" });
    expect(bytes(bound)).toBeLessThanOrEqual(HELP_BOUNDS.overview);
    expect(bound).toContain("This folder works in the project website.");
    expect(bound).toMatch(/^ {2}take <n>/m);
    expect(bound).not.toMatch(/^\*/m);
  });

  it("keeps every page within its bound, a command's and a form's", () => {
    const longer: Readonly<Record<string, number>> = HELP_BOUNDS.longer;
    const over = pages()
      .map(({ words, text }) => ({ page: words, size: bytes(text) }))
      .filter(({ page, size }) => size > (longer[page] ?? HELP_BOUNDS.page));
    expect(over).toEqual([]);
    expect(bytes(pageOf("everywhere"))).toBeLessThanOrEqual(HELP_BOUNDS.page);
    // A page with a bound of its own is one there is, and one that takes it.
    for (const [words, bound] of Object.entries(longer)) {
      expect(bytes(pageOf(words, SKILLS)), words).toBeGreaterThan(HELP_BOUNDS.page);
      expect(bound, words).toBeGreaterThan(HELP_BOUNDS.page);
    }
  });

  it("says on no page what a refusal says when it comes, nor why a thing came to be so", () => {
    for (const { words, text } of pages()) {
      // A code of the console's: the refusal carries it, with the way on (`refusals.ts`).
      expect(text, words).not.toMatch(/^\s*[a-z_]+\.[a-z_]+: /m);
      expect(text, words).not.toMatch(/ADR-\d/);
    }
  });

  it.each<[words: string, starts: string, holds: readonly string[]]>([
    [
      "everywhere",
      "",
      [
        "  4  the command and the console do not go together",
        "<member> is a person or an agent account, by login or by @handle; me is yourself.",
        "--project <key>: the project to work in",
      ],
    ],
    [
      // A command on a run says how the run is named.
      "report",
      "console report <markdown>|--file <path>|- [--task <number|id>|--run <id>]\n\n",
      ["--task: which of your open runs, by its task, where you have several"],
    ],
    ["login", "console login", ["--token-stdin: a token made on the Agents page"]],
    [
      "ask",
      'console ask "<question>" --option "<label>"',
      ["It ends with 3 while the answer is to come", "An agent account does not wait"],
    ],
    ["finish", "console finish", [MAX_SUMMARY_LENGTH.toLocaleString("en-US")]],
    [
      "task new",
      "console task new <title> [--body <markdown>|--file <path>]",
      ["--parent <number|id>", `one line of ${MAX_TITLE_LENGTH} characters`],
    ],
    // One page for the two, opened by either word.
    ["task follow", "console task follow <number|id>\n", ["console task mute <number|id>\n"]],
    ["task mute", "console task follow <number|id>\n", ["console task mute <number|id>\n"]],
    ["goal", "console goal", ["--starts <day|none>"]],
    ["project new", 'console project new <key> "<name>"', []],
    ["category", "console category", ["takes away one that nothing is sorted into"]],
    ["agent new", "console agent new", ["[--seed <seed>] [--convert]", "for good"]],
    [
      "agent messages",
      "console agent messages <source>:<conversation>[:<thread>] [--limit <n>] [--after <moment>] [--full]",
      ["discord:<channel>[:<message>]", "50 at most at Discord"],
    ],
    [
      "agent say",
      "console agent say <source>:<conversation>[:<thread>] [--seen <moment>] [--thread <name> [--private]] [--again]",
      [
        "--thread, at Discord: opens a thread of that name",
        "Where others wrote since, nothing is sent",
        "references/slack-sending.md and references/discord-sending.md",
      ],
    ],
    [
      "agent listen",
      "console agent listen [<source>:<conversation>[:<thread>]] [--off]",
      [
        "--off: it is left out.",
        "at Slack where you are a member and your store keeps slack.user_token, at Discord in a channel you follow",
        "discord:<channel>:<id>: a reply there wakes you",
      ],
    ],
    [
      "secret",
      "console secret",
      ["\nconsole secret --decline <offer id>\n  Takes or leaves a secret a member offered you.\n"],
    ],
    [
      "secret decline",
      "console secret --accept <offer id> [--as <name>] [--replace]\nconsole secret --decline <offer id>\n\n",
      [],
    ],
    [
      "notifications",
      "console notifications",
      ["notifications --read <id> [<id>...]", "a page has 200 at most"],
    ],
    [
      "notify",
      "console notify",
      [
        "--on, --off: assigned, ready, review, moved, changed, mentioned, commented, archived, decision, answered, agent",
        "--own-agents on|off",
        // What a plugin sends on is set at the plugin: the command has no flag for it.
        "is chosen at the plugin",
      ],
    ],
    ["plugin records", "console plugin <key> records <collection>", []],
    [
      "desk",
      "console desk [<directory>] [--web]",
      [
        "A desk is bound to no project",
        "In an agent account's desk it writes that alone.",
        "\nconsole desk check [<directory>]\n  Says whether the records a desk keeps read right.\n",
        // What it writes is the least, and what a desk keeps is its member's to say (ADR-0122).
        "README.md, AGENTS.md with its instructions, CLAUDE.md and .gitignore.",
        // The skill that shapes a desk is named with its place, as whoami names the board's.
        "How a desk is shaped to what its member asks to keep and to see is the skill keeping-a-desk, shipped with this command (in the skills folder of the package @skillcdn/console, which this build has none of beside it).\n",
      ],
    ],
  ])(
    "says in the page of %s its forms, and what is known by no other page",
    (words, starts, holds) => {
      const page = pageOf(words);
      expect(page.slice(0, starts.length)).toBe(starts);
      for (const text of holds) {
        expect(page).toContain(text);
      }
    },
  );

  it("leaves out of a page what is said on another, or is no flag of its command", () => {
    // What an option of a form means is on the form's page.
    expect(pageOf("task")).not.toContain("--parent:");
    expect(pageOf("task follow")).not.toContain("--off");
    expect(pageOf("notify")).not.toContain("--via");
    expect(pageOf("desk")).not.toContain("records/README.md");
  });

  it("explains on a page no option that its forms do not take", () => {
    // `--state: idea, ready ...` begins a line: what a page says of an option is of one it takes.
    for (const [name, help] of Object.entries(COMMAND_HELP)) {
      for (const [form, page] of [["", help] as const, ...Object.entries(help.forms ?? {})]) {
        const told = (page.options ?? []).flatMap((line) =>
          line.startsWith("--") ? [...(line.split(": ")[0] ?? "").matchAll(/--[a-z-]+/g)] : [],
        );
        for (const [option] of told) {
          expect(page.usage, `${name} ${form}: ${option}`).toContain(option);
        }
      }
    }
  });

  it("names a skill of the package with its place on the pages that send to one, and there alone", () => {
    const sent = pages().flatMap(({ words, text }) =>
      [...text.matchAll(/shipped with this command: (.*)\\([a-z-]+)\\SKILL\.md/g)].map(
        ([, at, skill]) => ({ words, at: `${at}\\`, skill }),
      ),
    );
    expect(sent.filter(({ at }) => at !== SKILLS)).toEqual([]);
    expect(sent.map(({ words, skill }) => `${words}: ${skill}`)).toEqual([
      "skills notes: keeping-the-pack",
      "skill note: keeping-the-pack",
      "workspace pack-keeper: keeping-the-pack",
      "desk: keeping-a-desk",
    ]);
  });

  it("names a member in a word on every page", () => {
    // No page asks for a login where it takes a member: a login is what is let in, what an
    // account signs in with, and what a sign-in is kept under on this machine.
    for (const [name, help] of Object.entries(COMMAND_HELP)) {
      for (const page of [help, ...Object.values(help.forms ?? {})]) {
        const kept = page.usage
          .replaceAll("--account <login>", "")
          .replaceAll("--login <login>", "")
          .replaceAll("person add <login>", "")
          .replaceAll("person remove <login>", "");
        expect(kept, name).not.toContain("<login");
      }
    }
  });

  it("prints a page's forms a line each, and names the forms that have a page of their own", () => {
    const task = pageOf("task");
    expect(task.startsWith("console task <number|id> [--comments <n|all>|--brief]\n\n")).toBe(true);
    // What the brief read is for is said in a line (ADR-0218).
    expect(task).toContain("--brief: where it stands and what waits on it");
    // The lines of each form, under one another where one page is of several, with what the
    // page is of: whoever opened a command's page went on to a form's for its flags.
    expect(task).toContain(
      "Its other forms; what an option of one means: console help task <form>\nconsole task new <title> [",
    );
    expect(task).toContain(
      "\nconsole task follow <number|id>\nconsole task mute <number|id>\n  Turns a task's notifications on",
    );
    // Too many for that: their words, those of one page on one line.
    const agent = pageOf("agent");
    expect(agent).toContain(
      "Its other forms, each in full with console help agent <form>:\n  new: ",
    );
    expect(agent).toContain("\n  listen, hear: ");
    const put = pageOf("task restore");
    expect(
      put.startsWith(
        "console task archive <number|id>\nconsole task archive --goal <id>\nconsole task restore <number|id>\n\n",
      ),
    ).toBe(true);
    expect(put).toContain("The command's other forms: console help task");
    // What lists things ends with the lines about one of them.
    expect(pageOf("teams")).toContain(
      `\n\nOne of them, in full with console help team:\n${formsOf("team").join("\n")}\n`,
    );
    // Every form's usage names its command, so that a line of it is one to type.
    for (const [name, help] of Object.entries(COMMAND_HELP)) {
      for (const [form, page] of Object.entries(help.forms ?? {})) {
        for (const line of page.usage.split("  |  ")) {
          expect(line.startsWith(`${name} `), `${name} ${form}: ${line}`).toBe(true);
        }
      }
      for (const line of help.usage.split("  |  ")) {
        expect(line === name || line.startsWith(`${name} `), `${name}: ${line}`).toBe(true);
      }
    }
  });

  it("gives the lines a command or a form is typed as, for whoever typed it wrong", () => {
    expect(formsOf("categories")).toEqual(["console categories"]);
    expect(formsOf("task", "mute")).toEqual([
      "console task follow <number|id>",
      "console task mute <number|id>",
    ]);
    // A word that is no form is the command's, and what is no command has none.
    expect(formsOf("task", "delete")).toEqual(formsOf("task"));
    expect(formsOf("taks")).toEqual([]);
  });

  it("names the verdict's forms on one page, and the reviewer's flag where a task is written or changed (ADR-0215)", () => {
    const page = pageOf("task pass");
    expect(pageOf("task back")).toBe(page);
    expect(page).toContain('console task pass <number|id> ["<markdown>"|--file <path>]\n');
    expect(page).toContain('console task back <number|id> "<markdown>"|--file <path>\n');
    expect(pageOf("task")).toContain("\n  Your verdict on a task that is up for review.\n");
    for (const form of ["new", "edit"]) {
      const written = pageOf(`task ${form}`);
      expect(written, form).toContain("[--reviewer <member|me|none>]");
      expect(written, form).toContain("--reviewer: who gives the verdict");
    }
  });

  it("answers a form's word that stands where a command does with the forms it is the last word of", () => {
    // A form is typed after its command: its word alone is no command and has no page, and
    // the answer names every form that ends in it, by their command's name.
    const forms: Readonly<Record<string, readonly string[]>> = {
      write: ["doc write", "rules write"],
      archive: ["doc archive", "project archive", "task archive"],
      restore: ["doc restore", "project restore", "task restore"],
      // A form with no page of its own is one too.
      role: ["member role", "person role"],
    };
    for (const [word, named] of Object.entries(forms)) {
      expect(COMMAND_HELP[word], word).toBeUndefined();
      expect(helpFor([word]), word).toMatchObject({ notCommand: word, forms: named });
    }
    // A word that ends one form alone is asked of that form: its page is the answer.
    expect(helpFor(["follow"])).toEqual(helpFor(["task", "follow"]));
    // Words that share a line of a usage are each a form.
    expect(formsEndingIn("stop")).toEqual(["agent stop"]);
    expect(helpFor(["stop"])).toEqual(helpFor(["agent", "stop"]));
    // The rule is of every form, and of no list of words: each form with a page is named by
    // its word where a line of its usage has the word directly after the command's name.
    for (const [name, help] of Object.entries(COMMAND_HELP)) {
      for (const [form, page] of Object.entries(help.forms ?? {})) {
        const typedAfter = page.usage
          .split("  |  ")
          .some((line) => new RegExp(`^${name} (?:[a-z-]+\\|)*${form}(?:[| ]|$)`).test(line));
        expect(formsEndingIn(form).includes(`${name} ${form}`), `${name} ${form}`).toBe(typedAfter);
      }
    }
    // A form typed as a flag, or after a plugin's key, ends in no word typed at the top.
    expect(formsEndingIn("search")).toEqual([]);
    expect(formsEndingIn("records")).toEqual([]);
    // What is no word of a form is of none: a flag, a placeholder, what an object answers to.
    for (const word of ["--file", "<path>", "", "constructor", "zzzzzz"]) {
      expect(formsEndingIn(word), word).toEqual([]);
    }
  });

  it.each<[typed: string, line: string]>([
    ["task show 12", "task 12"],
    ["task 12 show --brief", "task 12 --brief"],
    ["task get #12", "task #12"],
    ["task list --mine", "tasks --mine"],
    ["task search parser", "tasks --search parser"],
    ["task create Fix", "task new Fix"],
    ["task update 12 --state done", "task edit 12 --state done"],
    ["task delete 12", "task archive 12"],
    ["task take 12", "take 12"],
    ["task 12 comment Seen", "comment 12 Seen"],
    ["run show 0199c4d8-0000-7000-8000-000000000020", "run 0199c4d8-0000-7000-8000-000000000020"],
    ["decision new Which?", "ask Which?"],
    ["doc read guides/onboarding", "doc guides/onboarding"],
    ["doc create guides/onboarding --title x", "doc write guides/onboarding --title x"],
    ["doc list guides", "docs guides"],
    ["skill search deploy", "skills --search deploy"],
    ["project use web", "use web"],
    ["team delete platform", "team remove platform"],
  ])("answers a word that is no form of a thing with the line that does it: %s", (typed, line) => {
    const [name = "", ...rest] = typed.split(" ");
    expect(meantAfter(name, rest)).toMatchObject({ typed: line.split(" ") });
  });

  it("leaves to the command a form, a name that reads as a word, and what nobody can say the meaning of", () => {
    for (const typed of [
      "task new Fix",
      "task 12",
      "task 12 edit --state done",
      "task one",
      "task --project web show",
      "doc list",
      "secret show",
      "agent wake mira",
      "agent mira wake",
      "doc comment guides/onboarding",
      "tasks show",
    ]) {
      const [name = "", ...rest] = typed.split(" ");
      expect(meantAfter(name, rest), typed).toBeUndefined();
    }
    // Several lines may be what was meant: they are said, each as it is typed.
    expect(meantAfter("task", ["assign", "12"])).toMatchObject({
      lines: ["console task edit <number> --worker <member>"],
    });
  });

  it("answers a word that is no command, or no form, with what is near and what there is", () => {
    expect(helpFor(["taks"])).toEqual({
      notCommand: "taks",
      forms: [],
      near: ["take", "tasks", "task"],
    });
    expect(helpFor(["decisons"])).toMatchObject({ near: ["decisions", "decision"] });
    expect(helpFor(["zzzzzz"])).toEqual({ notCommand: "zzzzzz", forms: [], near: [] });
    expect(nearestCommands("")).toEqual([]);
    expect(nearestCommands("hand")).toEqual(["hand-in"]);
    expect(helpFor(["task", "delete"])).toEqual({
      notForm: "delete",
      command: "task",
      forms: ["new", "edit", "pass", "back", "archive", "restore", "follow", "mute"],
    });
    // A form that is said on its command's page alone is answered with that page.
    for (const [name, form] of [
      ["person", "title"],
      ["goal", "new"],
      ["member", "role"],
    ] as const) {
      expect(formsEndingIn(form), form).toContain(`${name} ${form}`);
      expect(COMMAND_HELP[name]?.forms?.[form], form).toBeUndefined();
      expect(helpFor([name, form]), form).toEqual(helpFor([name]));
    }
    // A command with one page leaves a second word unread: its page is what was asked for.
    expect(helpFor(["take", "7"])).toEqual(helpFor(["take"]));
  });

  it("says of --rules what the first line of the rules says: those read in this session", () => {
    // "A later take" was read as the take after the next, and the rules were printed twice.
    expect(pageOf("take")).toContain("the rules you have read in this session");
    expect(pageOf("take")).not.toContain("a later take");
  });

  it("reads no word after agent as a form that an account may be called", () => {
    // `console agent say` is the form, never the account called say: a handle that is a form's
    // word could be made and never be named in the command.
    for (const form of Object.keys(COMMAND_HELP.agent?.forms ?? {})) {
      expect(RESERVED_HANDLES, form).toContain(form);
    }
  });
});
