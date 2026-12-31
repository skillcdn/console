import { readdir, readFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { fileURLToPath } from "node:url";
import util from "node:util";
import { afterAll, describe, expect, it, vi } from "vitest";
import { KEEPER_VARIABLE } from "../runner/types.js";
import { expectRecorded } from "../testing/surface.js";
import { COMPOSED_ANSWERS } from "./answers.js";
import { COMMAND_WORDS, EXIT, GLOBAL_OPTIONS, runCli } from "./cli.js";
import { DEFAULT_ACCOUNT_VARIABLE, DEFAULT_URL_VARIABLE } from "./credentials.js";
import { COMMAND_HELP } from "./help.js";
import { PLUGIN_EXIT, PLUGIN_USAGE } from "./plugin-cli.js";
import { harness } from "./testing/cli.js";

// The command as it declares itself, compared with its records in `surface/`: part of what a
// release keeps (docs/specs/stability.md, ADR-0340). The commands are the words of the dispatch;
// the forms and the options are those of the usage lines, the ones a misuse is answered with,
// and the first two tests hold those lines to the options the sources hand the parser, each
// form's to what that form takes.

/** Every source of a folder of the package that is no test, by its name. */
async function sourcesOf(folder: string): Promise<[string, string][]> {
  const directory = fileURLToPath(new URL(`../${folder}/`, import.meta.url));
  const names = (await readdir(directory)).filter(
    (name) => name.endsWith(".ts") && !name.endsWith(".test.ts"),
  );
  return Promise.all(
    names.sort().map(async (name) => {
      const text = await readFile(`${directory}${name}`, "utf8");
      return [name, text] as [string, string];
    }),
  );
}

/** The pages of the help, a command's own and those of its forms. */
const pages = Object.entries(COMMAND_HELP).flatMap(([, page]) => [
  page,
  ...Object.values(page.forms ?? {}),
]);
/** A page's forms as its usage sets them apart. */
const formsOf = (usage: string): string[] => usage.split("  |  ").map((form) => form.trim());
const flagsIn = (text: string): string[] =>
  [...text.matchAll(/--([a-z][a-z0-9-]*)/g)].map((match) => match[1] ?? "");
/**
 * What a form is called by: its words up to the first option, and to the first word that may be
 * left out. A word that an option may stand for (`"<why>"|--file`) is the word.
 */
const nameOf = (form: string): string => {
  const words = form.split(" ");
  const end = words.findIndex((word) => word.includes("--") || word.startsWith("["));
  if (end < 0) {
    return form;
  }
  const last = (words[end] ?? "").split("|--")[0] ?? "";
  const named = last.startsWith("--") || last.startsWith("[") ? [] : [last];
  return [...words.slice(0, end), ...named].join(" ");
};
/** The forms of console-plugin as its usage says them: each a block that begins with the form, its options in the block. */
const pluginForms = PLUGIN_USAGE.split("\n\n")
  .map((block) => block.split("\n"))
  .filter(([first = ""]) => /^ {2}console-plugin [a-z]/.test(first) && !first.includes(" | "))
  .map((lines) => ({ name: nameOf((lines[0] ?? "").trim()), flags: flagsIn(lines.join(" ")) }));

const forms = [...new Set(pages.flatMap((page) => formsOf(page.usage)))];
/**
 * The words a form is typed with, up to its first option and its first word that may be left
 * out, a word of the caller's own standing for each it asks.
 */
const typedOf = (form: string): string[] => {
  const words = form.split(" ");
  const end = words.findIndex((word) => word.includes("--") || word.startsWith("["));
  return (end < 0 ? words : words.slice(0, end))
    .join(" ")
    .replace(/"[^"]*"/g, "word")
    .replace(/<[^>]*>/g, "x")
    .split(" ")
    .map((word) => word.split("|")[0] ?? "")
    .filter((word) => word !== "");
};
/** The words of a form that are the command's own: what the forms of one command share. */
const commandOf = (form: string): string => {
  const words = form.replace(/^plugin <key> /, "plugin ").split(" ");
  const end = words.findIndex((word) => !/^[a-z][a-z-]*$/.test(word));
  return (end < 0 ? words : words.slice(0, end)).join(" ");
};
/**
 * The forms that ask the console for the plugin before they read what follows its key: the
 * options are those the plugin's own manifest declares, and the plugin tests hold them.
 */
const OF_THE_PLUGIN = [
  "plugin <key>",
  "plugin <key> help [<command>]",
  "plugin <key> <command> [<args>] [--<name> <value>]... [--file <path> | -] [--task <number|id>|--run <id>]",
];
/** The parser of the options, watched: it is asked what a form takes, which no answer says whole. */
const parser = vi.spyOn(util, "parseArgs");
syncBuiltinESMExports();
afterAll(() => {
  parser.mockRestore();
  syncBuiltinESMExports();
});
/** What a form takes beside the options of every command, where it reads them before it asks the console. */
async function takenBy(form: string): Promise<string[] | undefined> {
  const at = harness({
    env: { CONSOLE_URL: "https://console.example.com", CONSOLE_TOKEN: "cst_invented" },
    fetch: async () => {
      throw new Error("no form asks the console before it reads its options");
    },
  });
  await runCli([...typedOf(form), "--no-such-option"], at.io);
  return at.err().includes("Not an option of this command: --no-such-option.")
    ? Object.keys(parser.mock.lastCall?.[0]?.options ?? {}).filter(
        (option) => !Object.hasOwn(GLOBAL_OPTIONS, option),
      )
    : undefined;
}
/** What each form takes, once for the tests that read it. */
let asked: Promise<Map<string, readonly string[] | undefined>> | undefined;
const takenByForm = () => {
  asked ??= (async () => {
    const taken = new Map<string, readonly string[] | undefined>();
    for (const form of forms) {
      taken.set(form, await takenBy(form));
    }
    return taken;
  })();
  return asked;
};
/** The options a command takes that no usage line of its own names, by the command. */
async function saidElsewhere(): Promise<Map<string, string[]>> {
  const listed = new Map<string, Set<string>>();
  for (const form of forms) {
    const command = commandOf(form);
    listed.set(command, new Set([...(listed.get(command) ?? []), ...flagsIn(form)]));
  }
  const elsewhere = new Map<string, string[]>();
  for (const [form, taken] of await takenByForm()) {
    const command = commandOf(form);
    const rest = (taken ?? []).filter((option) => !listed.get(command)?.has(option));
    if (rest.length > 0) {
      elsewhere.set(command, [...new Set([...(elsewhere.get(command) ?? []), ...rest])].sort());
    }
  }
  return elsewhere;
}

describe("the surface of the command", () => {
  it("takes in each form the options its own usage line names", async () => {
    const taken = await takenByForm();
    expect([...taken].filter(([, own]) => own === undefined).map(([form]) => form)).toEqual(
      OF_THE_PLUGIN,
    );
    const refused = [...taken].flatMap(([form, own]) =>
      own === undefined
        ? []
        : flagsIn(form)
            .filter((flag) => !own.includes(flag) && !Object.hasOwn(GLOBAL_OPTIONS, flag))
            .map((flag) => `${form}: --${flag}`),
    );
    expect(refused).toEqual([]);
    // What a form takes stands in a usage line of its command. A plugin's skills are read by
    // the options of the project's, which the pages of those two name.
    const elsewhere = await saidElsewhere();
    expect([...elsewhere.keys()].sort()).toEqual(["plugin skill", "plugin skills"]);
    for (const [command, options] of elsewhere) {
      const named = flagsIn(COMMAND_HELP[command.replace("plugin ", "")]?.usage ?? "");
      const formed = Object.values(COMMAND_HELP[command.replace("plugin ", "")]?.forms ?? {});
      const all = [...named, ...formed.flatMap((page) => flagsIn(page.usage))];
      expect(options.filter((option) => !all.includes(option))).toEqual([]);
    }
  });

  it("names in a usage line every option its sources hand the parser, and no other", async () => {
    const declared = new Set<string>();
    for (const [, text] of await sourcesOf("cli")) {
      for (const match of text.matchAll(
        /(?:^|[{,\s])"?([a-z][a-z0-9-]*)"?: \{\s*type: "(?:string|boolean)"/g,
      )) {
        declared.add(match[1] ?? "");
      }
    }
    const named = new Set([
      ...pages.flatMap((page) => flagsIn(page.usage)),
      ...pluginForms.flatMap((form) => form.flags),
      ...Object.keys(GLOBAL_OPTIONS),
    ]);
    // Fewer, and the sources are not read as they are written.
    expect(declared.size).toBeGreaterThan(100);
    expect([...declared].filter((option) => !named.has(option)).sort()).toEqual([]);
    expect([...named].filter((option) => !declared.has(option)).sort()).toEqual([]);
  });

  it("takes the commands, the forms and the options that are recorded, and exits as recorded", async () => {
    // Every word of the dispatch has its page, whose usage says its forms.
    expect(COMMAND_WORDS.filter((word) => COMMAND_HELP[word] === undefined)).toEqual([]);
    const lines = new Set<string>();
    for (const page of pages) {
      for (const form of formsOf(page.usage)) {
        const name = nameOf(form);
        lines.add(`console ${name}`);
        for (const flag of flagsIn(form)) {
          lines.add(`console ${name} --${flag}`);
        }
      }
    }
    for (const [command, options] of await saidElsewhere()) {
      for (const option of options) {
        lines.add(`console ${command.replace("plugin ", "plugin <key> ")} --${option}`);
      }
    }
    const pluginLines = pluginForms.flatMap((form) => [
      form.name,
      ...form.flags.map((flag) => `${form.name} --${flag}`),
    ]);
    await expectRecorded(
      "command",
      [
        "The console command as it declares itself (src/cli/cli.ts, src/cli/help.ts): every",
        "command of the dispatch, every form of a command by its words up to the first option,",
        "and each option under the form that takes it; the options every command takes; what a",
        "run exits with; and the same of console-plugin. An option not listed is refused.",
      ],
      [
        ...COMMAND_WORDS.map((word) => `command ${word}`).sort(),
        "",
        ...[...lines].sort(),
        "",
        ...Object.keys(GLOBAL_OPTIONS)
          .map((option) => `console <command> --${option}`)
          .sort(),
        "console <command> --help",
        "console --version",
        "console help",
        "",
        ...Object.entries(EXIT).map(([name, code]) => `console exits ${code} (${name})`),
        "",
        ...[...new Set(pluginLines)].sort(),
        "console-plugin --version",
        "console-plugin help",
        ...Object.entries(PLUGIN_EXIT).map(
          ([name, code]) => `console-plugin exits ${code} (${name})`,
        ),
      ],
    );
  });

  it("composes the answers of --json that are recorded, and none beside them", async () => {
    // What is printed is a name, for what the console answered, or goes through the table of
    // `answers.ts`, whose keys the compiler holds each answer to.
    const loose: string[] = [];
    let read = 0;
    // The sources that print an answer; what the others write of JSON is a file or a request.
    const printing = (await sourcesOf("cli")).filter(([, text]) => text.includes("answer(io"));
    for (const [name, text] of printing) {
      for (const match of text.matchAll(
        /(?:\banswer\(\s*io,\s*session,|\banswerPack\(\s*reads,\s*io,\s*session,\s*\w+,|\bJSON\.stringify\(|(?<!function )\bsay\()\s*/g,
      )) {
        read += 1;
        const rest = text.slice(match.index + match[0].length);
        const spread = /^[\w.?]+(?: [=!]== \w+)? \? (?:[\w.]+|\{\}) : \{/.test(rest);
        if (rest.startsWith("{") || spread) {
          loose.push(`${name}: ${rest.slice(0, 60).replace(/\s+/g, " ")}`);
        }
      }
      // A name whose value was put together a line before says no more than the value would.
      for (const match of text.matchAll(/\banswer\(\s*io,\s*session,\s*(\w+),/g)) {
        const declared = text.lastIndexOf(`const ${match[1]} = `, match.index);
        if (declared >= 0 && text.startsWith("{", declared + `const ${match[1]} = `.length)) {
          loose.push(`${name}: ${match[1]}`);
        }
      }
    }
    // Fewer, and the sources are not read as they are written.
    expect(read).toBeGreaterThan(120);
    expect(loose).toEqual([]);
    await expectRecorded(
      "answers",
      [
        "What --json prints where the command puts the answer together itself, as its table",
        "declares it (src/cli/answers.ts): the keys of each, by the form that prints it. A line",
        "with ... is the console's own answer, held as the REST answer it is, with the keys",
        "beside it. A form's line names one of its keys after a comma where what that key holds",
        "is put together here as well; what the others hold is the console's own answer, that of",
        "the skillcdn command, a word or a list of words.",
      ],
      Object.entries(COMPOSED_ANSWERS).flatMap(([form, keys]) =>
        keys.map((key) =>
          key.endsWith("?")
            ? `${form} --json: ${key.slice(0, -1)} (may be left out)`
            : `${form} --json: ${key}`,
        ),
      ),
    );
  });

  it("reads of the environment the variables that are recorded", async () => {
    const read = new Set<string>([KEEPER_VARIABLE, DEFAULT_URL_VARIABLE, DEFAULT_ACCOUNT_VARIABLE]);
    for (const [, text] of [...(await sourcesOf("cli")), ...(await sourcesOf("runner"))]) {
      for (const match of text.matchAll(/\benv\.([A-Z][A-Za-z0-9_]*)/g)) {
        read.add(match[1] ?? "");
      }
    }
    const own = [...read].filter((name) => name.startsWith("CONSOLE_")).sort();
    // Fewer, and the sources are not read as they are written.
    expect(own.length).toBeGreaterThanOrEqual(4);
    await expectRecorded(
      "environment",
      [
        "The variables the command and the runner read of the environment by name, as their",
        "sources read them (src/cli, src/runner). The console's own begin CONSOLE_ and are kept",
        "by name and meaning; the others are the system's, read to find a place or a program.",
      ],
      [...own, "", ...[...read].filter((name) => !own.includes(name)).sort()],
    );
  });
});
