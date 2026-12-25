import { describe, expect, it } from "vitest";
import { MAX_SUMMARY_LENGTH } from "../limits.js";
import { RESERVED_HANDLES } from "../schemas.js";
import {
  COMMAND_GROUPS,
  COMMAND_HELP,
  formsEndingIn,
  HELP_BOUNDS,
  helpFor,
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
  it("keeps the overview within its bound, with every command in one row of the table", () => {
    const overview = usage("0.6.3", SKILLS);
    expect(bytes(overview)).toBeLessThanOrEqual(HELP_BOUNDS.overview);
    // The table and the pages are of the same commands: each stands in one row, once.
    const listed = COMMAND_GROUPS.flatMap((group) => group.rows.flatMap((row) => row.commands));
    expect([...listed].sort()).toEqual(Object.keys(COMMAND_HELP).sort());
    expect(new Set(listed).size).toBe(listed.length);
    for (const name of listed) {
      expect(overview, name).toMatch(new RegExp(`^  (?:\\S+  )*${name}(?:  \\S+)*  `, "m"));
    }
    // What a machine runs for itself stands in one row, last, and what is for an administrator in one.
    expect(overview).toContain("\nA machine's own\n  serve  desk  runner  ");
    expect(overview).toContain(
      "\n  workspace  person  team  project  member  category    for an administrator or an owner",
    );
    // It says where a command is said in full, where what holds everywhere is, and the skill.
    expect(overview).toContain("console help <command> [<form>]");
    expect(overview).toContain("console help everywhere");
    expect(overview).toContain(`${SKILLS}working-the-board\\SKILL.md`);
  });

  it("keeps every page within its bound, a command's and a form's", () => {
    const over = pages()
      .map(({ words, text }) => ({ page: words, size: bytes(text) }))
      .filter(({ size }) => size > HELP_BOUNDS.page);
    expect(over).toEqual([]);
    expect(bytes(pageOf("everywhere"))).toBeLessThanOrEqual(HELP_BOUNDS.page);
  });

  it.each<[words: string, starts: string, holds: readonly string[]]>([
    [
      "everywhere",
      "",
      [
        // Every exit code, the fourth included, and what any command may meet.
        "4 the\ncommand and the console do not go together",
        "auth.required: the token is not one the console knows",
        "A member, a person or an agent account, is named (<member>) by login, by @handle, an agent\naccount's, or by the handle alone where no login is spelled so",
        "An agent command takes its account by handle, with\nor without the @, else by login.",
      ],
    ],
    [
      // A command on a run says how the run is named, and what it refuses when it cannot tell.
      "report",
      "console report <markdown> [--run <id>]\nconsole report --file <path> [--run <id>]\nconsole report - [--run <id>]\n\n",
      ["run.ambiguous: several runs of yours are open"],
    ],
    ["login", "console login", ["--token-stdin: a token made by hand on the Agents page"]],
    ["ask", "console ask", ["--option", "Limits:", "decision.invalid_run"]],
    ["finish", "console finish", [String(MAX_SUMMARY_LENGTH)]],
    [
      "task new",
      "console task new <title> [--body <markdown>|--file <path>]",
      ["--parent <number|id>"],
    ],
    // One page for the two, opened by either word.
    ["task follow", "console task follow <number|id>\n", ["console task mute <number|id>\n"]],
    ["task mute", "console task follow <number|id>\n", ["console task mute <number|id>\n"]],
    ["goal", "console goal", ["--starts <day|none>", "goal.invalid_dates"]],
    ["project new", 'console project new <key> "<name>"', []],
    ["category", "console category", ["category.in_use"]],
    ["agent new", "console agent new", ["[--seed <seed>] [--convert]", "agent.login_is_member"]],
    [
      "agent messages",
      "console agent messages <source>:<conversation>[:<thread>] [--limit <n>] [--after <moment>]",
      ["discord:<channel>:<id>", "--limit: 50 at the most at Discord"],
    ],
    [
      "agent say",
      "console agent say <source>:<conversation>[:<thread>] [--seen <moment>] [--thread <name> [--private]] [--again]",
      [
        "--thread <name>, at Discord, 1 to 100 characters: opens a thread of that name",
        "With --private, under a channel: one only its members read",
        "go as several, in order",
        "What a reply left at Discord is for its channel, where other words of yours take it away too.",
        "nothing kept, --thread with what a reply left.",
        "references/slack-sending.md and references/discord-sending.md",
      ],
    ],
    [
      "agent listen",
      "console agent listen [<source>:<conversation>[:<thread>]] [--off]",
      [
        "listen slack:C0123ABCD --off: that conversation is left out",
        "at Slack where it is a member and its store keeps slack.user_token, at Discord in a channel it follows",
        "At Discord (discord:<channel>:<id>) to follow a thread is to be its member",
        "a message's id stands for a thread begun from it later",
      ],
    ],
    ["secret", "console secret", ["\n  accept, decline: A secret a member offered you"]],
    [
      "secret decline",
      "console secret --accept <offer id> [--as <name>] [--replace]\nconsole secret --decline <offer id>\n\n",
      [],
    ],
    [
      "notifications",
      "console notifications",
      ["notifications --read <id> [<id>...]", "limit: 1 to 200"],
    ],
    [
      "notify",
      "console notify",
      [
        "kind: one of assigned, ready, review, moved, changed, mentioned, commented, archived, decision, answered, agent",
        "--own-agents on|off",
        // What a plugin sends on is set at the plugin: the command has no flag for it.
        "is chosen at that plugin",
      ],
    ],
    ["plugin records", "console plugin <key> records <collection>", []],
    [
      "desk",
      "console desk [<directory>] [--web]",
      [
        "A desk is bound to no project",
        "In an agent account's desk, which console agent setup settles, desk . --web writes that shell and nothing else.",
        "\n  check: Says whether the records a desk keeps read right.\n",
        // What it writes is the least, and what a desk keeps is its member's to say (ADR-0122).
        "It writes the least: README.md; AGENTS.md, the instructions of an agent that works for you there; CLAUDE.md, which points a product to them; and .gitignore.",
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
    // The flags of a form are on the form's page.
    expect(pageOf("task")).not.toContain("--parent <number|id>");
    expect(pageOf("task follow")).not.toContain("--off");
    expect(pageOf("notify")).not.toContain("--via");
    expect(pageOf("desk")).not.toContain("records/README.md");
  });

  it("names a skill of the package with its place on the pages that send to one, and there alone", () => {
    const sent = pages().flatMap(({ words, text }) =>
      [...text.matchAll(/shipped with this command: (.*)\\([a-z-]+)\\SKILL\.md/g)].map(
        ([, at, skill]) => ({ words, at: `${at}\\`, skill }),
      ),
    );
    expect(sent.filter(({ at }) => at !== SKILLS)).toEqual([]);
    expect(sent.map(({ words, skill }) => `${words}: ${skill}`)).toEqual([
      "workspace pack-keeper: keeping-the-pack",
      "skills notes: keeping-the-pack",
      "skill note: keeping-the-pack",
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
    expect(task.startsWith("console task <number|id> [--brief]\n\n")).toBe(true);
    // What the brief read is for is said in a sentence (ADR-0218).
    expect(task).toContain("--brief is for when the question is where the task stands");
    expect(task).toContain("Its other forms, each in full with console help task <form>:");
    // Words that open one page stand on one line, with what the page is of.
    expect(task).toContain("\n  new: Writes a task down");
    expect(task).toContain("\n  archive, restore: Puts a task away");
    expect(task).toContain("\n  follow, mute: Turns a task's notifications on");
    const put = pageOf("task restore");
    expect(
      put.startsWith(
        "console task archive <number|id>\nconsole task archive --goal <id>\nconsole task restore <number|id>\n\n",
      ),
    ).toBe(true);
    expect(put).toContain("The command's other forms: console help task");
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

  it("names the verdict's forms on one page, and the reviewer's flag where a task is written or changed (ADR-0215)", () => {
    const page = pageOf("task pass");
    expect(pageOf("task back")).toBe(page);
    expect(page).toContain('console task pass <number|id> ["<markdown>"|--file <path>]\n');
    expect(page).toContain('console task back <number|id> "<markdown>"|--file <path>\n');
    expect(page).toContain("task.not_in_review");
    expect(pageOf("task")).toContain("\n  pass, back: Gives the verdict");
    for (const form of ["new", "edit"]) {
      const written = pageOf(`task ${form}`);
      expect(written, form).toContain("[--reviewer <member|me|none>]");
      expect(written, form).toContain("task.invalid_reviewer");
    }
    // The kinds a member who chose nothing is told of are the vocabulary's own.
    const notify = pageOf("notify");
    expect(notify).toContain(
      "an agent account of ready, review, mentioned, commented, decision, answered and agent",
    );
    expect(notify).toContain(
      "A person who chose nothing is told of review, mentioned, decision and agent",
    );
  });

  it("says a picture's refusal on every page whose command puts a file among the board's files (ADR-0263)", () => {
    // Each of these uploads a file of this machine to the board's files, where a picture is
    // kept without what is beside its image and one that cannot be read to its end is refused.
    for (const words of ["hand-in", "comment", "ask", "doc attach", "project icon", "plugin"]) {
      expect(pageOf(words), words).toContain("file.unreadable_picture");
    }
  });

  it("answers a form's word that stands where a command does with the forms it is the last word of", () => {
    // A form is typed after its command: its word alone is no command and has no page, and
    // the answer names every form that ends in it, by their command's name.
    const forms: Readonly<Record<string, readonly string[]>> = {
      write: ["doc write", "rules write"],
      attach: ["doc attach"],
      archive: ["doc archive", "project archive", "task archive"],
      restore: ["doc restore", "project restore", "task restore"],
      follow: ["task follow"],
      mute: ["task mute"],
      // Words that share a line of a usage are each a form, and so is a form with no page of its own.
      stop: ["agent stop"],
      role: ["member role", "person role"],
    };
    const listed = COMMAND_GROUPS.flatMap((group) => group.rows.flatMap((row) => row.commands));
    for (const [word, named] of Object.entries(forms)) {
      expect(listed, word).not.toContain(word);
      expect(COMMAND_HELP[word], word).toBeUndefined();
      expect(helpFor([word]), word).toMatchObject({ notCommand: word, forms: named });
    }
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
    // A command with one page leaves a second word unread: its page is what was asked for.
    expect(helpFor(["take", "7"])).toEqual(helpFor(["take"]));
  });

  it("says of --rules what the first line of the rules says: a take in this session", () => {
    // "A later take" was read as the take after the next, and the rules were printed twice.
    for (const words of ["take", "rules"]) {
      expect(pageOf(words), words).toContain("a take in this session");
      expect(pageOf(words), words).not.toContain("a later take");
    }
  });

  it("reads no word after agent as a form that an account may be called", () => {
    // `console agent say` is the form, never the account called say: a handle that is a form's
    // word could be made and never be named in the command.
    for (const form of Object.keys(COMMAND_HELP.agent?.forms ?? {})) {
      expect(RESERVED_HANDLES, form).toContain(form);
    }
  });

  it("says every word no agent account may be called, in the limits of agent new", () => {
    // The page named four of them once, and its reader took `wake` for a handle one may make:
    // the line is made of the list the console refuses by, so that it names them all.
    const line = pageOf("agent new")
      .split("\n")
      .find((one) => one.trimStart().startsWith("handle: "));
    expect(line).toBeDefined();
    const named = (line ?? "").split("; none of ")[1]?.split(", ");
    expect(named).toEqual([...RESERVED_HANDLES]);
  });
});
