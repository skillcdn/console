import { describe, expect, it } from "vitest";
import {
  type ArgDefinition,
  type ArgsOf,
  arg,
  argProblem,
  argsFault,
  argsProblem,
  argUsage,
  argValueFromWord,
  parseArgv,
} from "./args.js";
import { PluginDefinitionError } from "./definition-error.js";

describe("arg", () => {
  it("yields plain descriptions the console can serialize", () => {
    expect(arg.text({ about: "who", positional: true, max: 80 })).toEqual({
      type: "text",
      about: "who",
      optional: false,
      positional: true,
      max: 80,
    });
    expect(arg.text({ optional: true, secret: true })).toEqual({
      type: "text",
      optional: true,
      positional: false,
      secret: true,
    });
    expect(arg.number({ min: 1, max: 50, integer: true })).toEqual({
      type: "number",
      optional: false,
      positional: false,
      min: 1,
      max: 50,
      integer: true,
    });
    expect(arg.enum(["a", "b"])).toEqual({
      type: "enum",
      optional: false,
      positional: false,
      options: ["a", "b"],
    });
    expect(arg.record("requests")).toEqual({
      type: "record",
      optional: false,
      positional: false,
      collection: "requests",
    });
    expect(arg.list(arg.person(), { max: 5 })).toEqual({
      type: "list",
      optional: false,
      positional: false,
      max: 5,
      of: { type: "person", optional: false, positional: false },
    });
    // A person who may be anyone says so, and one who may not says nothing (ADR-0185).
    expect(arg.person({ anyone: true, positional: true })).toEqual({
      type: "person",
      optional: false,
      positional: true,
      anyone: true,
    });
    expect(arg.person({ anyone: false })).toEqual({
      type: "person",
      optional: false,
      positional: false,
    });
    expect(JSON.parse(JSON.stringify(arg.file({ optional: true })))).toEqual({
      type: "file",
      optional: true,
      positional: false,
    });
  });

  it("carries the value's type and whether it may be left out", () => {
    const definitions = {
      from: arg.day({ positional: true }),
      reason: arg.text({ optional: true }),
      days: arg.number(),
      kind: arg.enum(["paid", "unpaid"]),
      people: arg.list(arg.person()),
    };
    const required: ArgDefinition<string, false> = definitions.from;
    const optional: ArgDefinition<string, true> = definitions.reason;
    const args: ArgsOf<typeof definitions> = {
      from: "2026-11-01",
      days: 2,
      kind: "paid",
      people: [{ id: "p", login: "alice", name: null }],
    };
    expect(required.optional).toBe(false);
    expect(optional.optional).toBe(true);
    expect(args.reason).toBeUndefined();
  });

  it("refuses what is not an argument", () => {
    expect(() => arg.enum([] as unknown as ["a"])).toThrow(PluginDefinitionError);
    expect(() => arg.enum(["a", "a"])).toThrow(PluginDefinitionError);
    expect(() => arg.record("Requests")).toThrow(PluginDefinitionError);
    expect(() => arg.list(arg.list(arg.text()))).toThrow(PluginDefinitionError);
    expect(() => arg.list(arg.text({ optional: true }))).toThrow(PluginDefinitionError);
    expect(() => arg.number({ min: 2, max: 1 })).toThrow(PluginDefinitionError);
    expect(() => arg.text({ about: "two\nlines" })).toThrow(PluginDefinitionError);
  });
});

describe("argProblem", () => {
  it("names the first thing wrong with a value, or nothing", () => {
    expect(argProblem("to", arg.text({ max: 3 }), "abcd")).toBe("to is over 3 characters");
    expect(argProblem("to", arg.text(), "a\nb")).toBe("to is one line");
    // Words are held to what every text of the console is (ADR-0358); a secret is what it is.
    expect(argProblem("to", arg.text(), "ab\u{E0061}")).toBe(
      "to holds a character that does not show, U+E0061, at character 2",
    );
    expect(argProblem("why", arg.markdown(), "one\ntwo\u0000")).toBe(
      "why holds a character that does not show, U+0000, at character 4 of line 2",
    );
    expect(argProblem("why", arg.markdown(), "\u{1F469}\u200D\u{1F4BB}\n")).toBeUndefined();
    expect(argProblem("names", arg.list(arg.text()), ["a", "b\u200B"])).toBe(
      "names[1] holds a character that does not show, U+200B, at character 2",
    );
    expect(argProblem("key", arg.text({ secret: true }), "a\u200Bb")).toBeUndefined();
    // The field of a character is the argument's name, and the item's place in a list.
    const definitions = { names: arg.list(arg.text()), why: arg.text() };
    expect(argsFault(definitions, { names: ["a", "b\u2060"], why: "c" })?.character).toEqual({
      codePoint: "U+2060",
      line: 1,
      at: 2,
      field: "names.1",
    });
    expect(argsFault(definitions, { names: ["a"], why: "c\u2060" })?.character?.field).toBe("why");
    // On one line too: what a phone writes in a reason for leave, and a tab.
    expect(
      argProblem("why", arg.text(), "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}\taway"),
    ).toBeUndefined();
    expect(argProblem("to", arg.text(), undefined)).toBe("to is required");
    expect(argProblem("to", arg.text({ optional: true }), undefined)).toBeUndefined();
    expect(argProblem("day", arg.day(), "2026-02-27")).toBeUndefined();
    expect(argProblem("day", arg.day(), "2026-13-01")).toBe("day is not a day as YYYY-MM-DD");
    expect(argProblem("n", arg.number({ integer: true }), 1.5)).toBe("n is not a whole number");
    expect(argProblem("n", arg.number({ min: 1 }), 0)).toBe("n is below 1");
    expect(argProblem("n", arg.number(), "1")).toBe("n is not a number");
    expect(argProblem("ok", arg.boolean(), "yes")).toBe("ok is true or false");
    expect(argProblem("kind", arg.enum(["a", "b"]), "c")).toBe("kind is one of a, b");
    expect(argProblem("who", arg.person(), "")).toBe("who is not valid");
    expect(argProblem("who", arg.person(), "me")).toBeUndefined();
    expect(argProblem("ids", arg.list(arg.number()), [1, "2"])).toBe("ids[1] is not a number");
    expect(argProblem("ids", arg.list(arg.number(), { max: 1 }), [1, 2])).toBe(
      "ids has more than 1 items",
    );
    expect(argProblem("ids", arg.list(arg.number()), "1,2")).toBe("ids is a list");
  });

  it("checks a whole set, unknown names first", () => {
    const definitions = { from: arg.day(), reason: arg.text({ optional: true }) };
    expect(argsProblem(definitions, { from: "2026-11-01" })).toBeUndefined();
    expect(argsProblem(definitions, { from: "2026-11-01", until: "x" })).toBe(
      "until is not an argument of this command",
    );
    expect(argsProblem(definitions, {})).toBe("from is required");
  });
});

describe("argValueFromWord", () => {
  it("reads numbers, booleans and lists from the command line's words", () => {
    expect(argValueFromWord(arg.number(), "12")).toBe(12);
    expect(argValueFromWord(arg.number(), "-1.5")).toBe(-1.5);
    expect(argValueFromWord(arg.number(), "twelve")).toBe("twelve");
    expect(argValueFromWord(arg.boolean(), "")).toBe(true);
    expect(argValueFromWord(arg.boolean(), "false")).toBe(false);
    expect(argValueFromWord(arg.list(arg.number()), "1, 2,3,")).toEqual([1, 2, 3]);
    expect(argValueFromWord(arg.list(arg.text()), "a,b")).toEqual(["a", "b"]);
    expect(argValueFromWord(arg.text(), " kept as is ")).toBe(" kept as is ");
  });
});

describe("argUsage", () => {
  it("writes the form help prints", () => {
    expect(argUsage("from", arg.day({ positional: true }))).toBe("<from>");
    expect(argUsage("to", arg.day())).toBe("--to <day>");
    expect(argUsage("reason", arg.text({ optional: true }))).toBe("[--reason <text>]");
    expect(argUsage("all", arg.boolean({ optional: true }))).toBe("[--all]");
    expect(argUsage("people", arg.list(arg.person()))).toBe("--people <person,...>");
  });

  it("writes a file argument as the flag the command takes, --file <path>, never as a flag of its name", () => {
    expect(argUsage("picture", arg.file())).toBe("--file <path>");
    expect(argUsage("picture", arg.file({ optional: true }))).toBe("[--file <path>]");
  });
});

describe("a day", () => {
  it("is one the calendar has: the shape alone lets February 30 through", () => {
    expect(argProblem("from", arg.day(), "2026-02-28")).toBeUndefined();
    expect(argProblem("from", arg.day(), "2028-02-29")).toBeUndefined();
    expect(argProblem("from", arg.day(), "2027-02-30")).toBe("from is not a day as YYYY-MM-DD");
    expect(argProblem("from", arg.day(), "2027-02-29")).toBe("from is not a day as YYYY-MM-DD");
    expect(argProblem("from", arg.day(), "2026-04-31")).toBe("from is not a day as YYYY-MM-DD");
    expect(argProblem("from", arg.day(), "2026-13-01")).toBe("from is not a day as YYYY-MM-DD");
    expect(argProblem("from", arg.day(), "26-04-01")).toBe("from is not a day as YYYY-MM-DD");
  });
});

describe("parseArgv", () => {
  const definitions = {
    title: arg.text({ positional: true, max: 80 }),
    when: arg.day({ optional: true }),
    count: arg.number({ optional: true, integer: true }),
    tags: arg.list(arg.text(), { optional: true }),
    urgent: arg.boolean({ optional: true }),
    kind: arg.enum(["a", "b"], { optional: true }),
    attachment: arg.file({ optional: true }),
  };

  it("reads the positionals in order and the flags by name: a boolean alone, a list repeated or with commas", () => {
    expect(
      parseArgv(definitions, [
        "Fix it",
        "--when",
        "2026-11-02",
        "--count=3",
        "--tags",
        "a,b",
        "--tags",
        "c",
        "--urgent",
        "--kind",
        "a",
      ]),
    ).toEqual({
      values: {
        title: "Fix it",
        when: "2026-11-02",
        count: 3,
        tags: ["a", "b", "c"],
        urgent: true,
        kind: "a",
      },
    });
    // -- ends the flags: what follows is a positional, whatever it begins with.
    expect(parseArgv(definitions, ["--urgent=false", "--", "--not-a-flag"])).toEqual({
      values: { urgent: false, title: "--not-a-flag" },
    });
    expect(parseArgv(definitions, [])).toEqual({ values: {} });
  });

  it("hands the files uploaded to the file arguments in declaration order", () => {
    expect(parseArgv(definitions, ["x"], ["h1"])).toEqual({
      values: { title: "x", attachment: "h1" },
    });
    expect(parseArgv(definitions, ["x"], ["h1", "h2"]).problem).toBe(
      "the command takes 1 file, not 2",
    );
    expect(parseArgv({ a: arg.text() }, [], ["h1"]).problem).toBe("the command takes no file");
    // A handle named on the line stands; the uploads fill what is left.
    expect(parseArgv({ one: arg.file(), two: arg.file() }, ["--one", "named"], ["h1"])).toEqual({
      values: { one: "named", two: "h1" },
    });
  });

  it("names the first word that does not fit, and leaves the values to argsProblem", () => {
    expect(parseArgv(definitions, ["x", "y"]).problem).toBe(
      '"y" is one word too many: the command takes 1 positional argument',
    );
    expect(parseArgv({}, ["x"]).problem).toBe(
      '"x" is one word too many: the command takes no positional argument, only flags',
    );
    expect(parseArgv(definitions, ["--nope", "1"]).problem).toBe(
      "--nope is not an argument of this command",
    );
    expect(parseArgv(definitions, ["--constructor", "1"]).problem).toBe(
      "--constructor is not an argument of this command",
    );
    expect(parseArgv(definitions, ["x", "--when"]).problem).toBe("--when needs a value");
    expect(parseArgv(definitions, ["x", "--when", "a", "--when", "b"]).problem).toBe(
      "when is given more than once",
    );
    const parsed = parseArgv(definitions, ["x", "--count", "three"]);
    expect(parsed.problem).toBeUndefined();
    expect(argsProblem(definitions, parsed.values ?? {})).toBe("count is not a number");
    expect(argsProblem(definitions, parseArgv(definitions, []).values ?? {})).toBe(
      "title is required",
    );
  });
});
