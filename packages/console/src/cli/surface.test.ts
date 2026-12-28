import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { KEEPER_VARIABLE } from "../runner/types.js";
import { expectRecorded } from "../testing/surface.js";
import { COMMAND_WORDS, EXIT, GLOBAL_OPTIONS } from "./cli.js";
import { COMMAND_HELP } from "./help.js";
import { PLUGIN_EXIT, PLUGIN_USAGE } from "./plugin-cli.js";

// The command as it declares itself, compared with its records in `surface/`: part of what a
// release keeps (docs/specs/stability.md, ADR-0340). The commands are the words of the dispatch;
// the forms and the options are those of the usage lines, the ones a misuse is answered with,
// and the first test holds those lines to the options the sources hand the parser.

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

describe("the surface of the command", () => {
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

  it("reads of the environment the variables that are recorded", async () => {
    const read = new Set<string>([KEEPER_VARIABLE]);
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
