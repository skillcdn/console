import { describe, expect, it } from "vitest";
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

/** Every page there is: a command's, and each of its forms'. */
const pages = (): { readonly words: readonly string[]; readonly text: string }[] =>
  Object.entries(COMMAND_HELP).flatMap(([name, help]) =>
    [[name], ...Object.keys(help.forms ?? {}).map((form) => [name, form])].map((words) => {
      const found = helpFor(words, SKILLS);
      if (!("page" in found)) {
        throw new Error(`no page for ${words.join(" ")}`);
      }
      return { words, text: found.page };
    }),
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
    // It says where a command is said in full, where what holds everywhere is, and the skill.
    expect(overview).toContain("console help <command> [<form>]");
    expect(overview).toContain("console help everywhere");
    expect(overview).toContain(`${SKILLS}working-the-board\\SKILL.md`);
  });

  it("keeps every page within its bound, a command's and a form's", () => {
    const over = pages()
      .map(({ words, text }) => ({ page: words.join(" "), size: bytes(text) }))
      .filter(({ size }) => size > HELP_BOUNDS.page);
    expect(over).toEqual([]);
    const everywhere = helpFor(["everywhere"]);
    expect("page" in everywhere && bytes(everywhere.page)).toBeLessThanOrEqual(HELP_BOUNDS.page);
  });

  it("prints a page's forms a line each, and names the forms that have a page of their own", () => {
    const task = helpFor(["task"]);
    if (!("page" in task)) {
      throw new Error("task has a page");
    }
    expect(task.page.startsWith("console task <number|id> [--brief]\n\n")).toBe(true);
    // What the brief read is for is said in a sentence (ADR-0218).
    expect(task.page).toContain("--brief is for when the question is where the task stands");
    expect(task.page).toContain("Its other forms, each in full with console help task <form>:");
    // Words that open one page stand on one line, with what the page is of.
    expect(task.page).toContain("\n  new: Writes a task down");
    expect(task.page).toContain("\n  archive, restore: Puts a task away");
    expect(task.page).toContain("\n  follow, mute: Turns a task's notifications on");
    const put = helpFor(["task", "restore"]);
    if (!("page" in put)) {
      throw new Error("task restore has a page");
    }
    expect(
      put.page.startsWith(
        "console task archive <number|id>\nconsole task archive --goal <id>\nconsole task restore <number|id>\n\n",
      ),
    ).toBe(true);
    expect(put.page).toContain("The command's other forms: console help task");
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
    const pass = helpFor(["task", "pass"]);
    expect(pass).toEqual(helpFor(["task", "back"]));
    const page = "page" in pass ? pass.page : "";
    expect(page).toContain('console task pass <number|id> ["<markdown>"|--file <path>]\n');
    expect(page).toContain('console task back <number|id> "<markdown>"|--file <path>\n');
    expect(page).toContain("task.not_in_review");
    const task = helpFor(["task"]);
    expect("page" in task ? task.page : "").toContain("\n  pass, back: Gives the verdict");
    for (const form of ["new", "edit"]) {
      const found = helpFor(["task", form]);
      expect("page" in found ? found.page : "", form).toContain("[--reviewer <member|me|none>]");
      expect("page" in found ? found.page : "", form).toContain("task.invalid_reviewer");
    }
    // The kinds a member who chose nothing is told of are the vocabulary's own.
    const notify = helpFor(["notify"]);
    expect("page" in notify ? notify.page : "").toContain(
      "an agent account of ready, review, commented, decision, answered and agent",
    );
    expect("page" in notify ? notify.page : "").toContain(
      "A person who chose nothing is told of review, decision and agent",
    );
  });

  it("says a picture's refusal on every page whose command puts a file among the board's files (ADR-0263)", () => {
    // Each of these uploads a file of this machine to the board's files, where a picture is
    // kept without what is beside its image and one that cannot be read to its end is refused.
    for (const words of [
      ["hand-in"],
      ["comment"],
      ["ask"],
      ["doc", "attach"],
      ["project", "icon"],
      ["plugin"],
    ]) {
      const found = helpFor(words, SKILLS);
      expect("page" in found ? found.page : "", words.join(" ")).toContain(
        "file.unreadable_picture",
      );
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
    for (const words of [["take"], ["rules"]]) {
      const found = helpFor(words, SKILLS);
      const page = "page" in found ? found.page : "";
      expect(page, words.join(" ")).toContain("a take in this session");
      expect(page, words.join(" ")).not.toContain("a later take");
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
    const made = helpFor(["agent", "new"]);
    if (!("page" in made)) {
      throw new Error("agent new has a page");
    }
    const line = made.page.split("\n").find((one) => one.trimStart().startsWith("handle: "));
    expect(line).toBeDefined();
    const named = (line ?? "").split("; none of ")[1]?.split(", ");
    expect(named).toEqual([...RESERVED_HANDLES]);
  });
});
