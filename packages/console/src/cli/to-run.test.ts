import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseAst } from "vitest/node";
import { fetchCommand } from "../runner/message.js";
import { noDayWords } from "../runner/sign-in.js";
import { restProjectRulesSchema } from "../schemas.js";
import { COMMAND_WORDS } from "./cli.js";
import type { Credentials } from "./credentials.js";
import type { DirectorySettings } from "./directory.js";
import { formatRules } from "./format.js";
import { RULES } from "./testing/board.js";
import { ORIGIN, OTHER, one, TWO_CONSOLES, twoAccounts } from "./testing/cli.js";
import {
  type AtHand,
  formsToRun,
  goingTo,
  lineForAnother,
  lineToRun,
  OF_NO_CONSOLE,
  signInAgain,
  withAtHand,
} from "./to-run.js";

describe("a line the command prints to be run next", () => {
  /** What a command knows that was typed on a machine with these logins, bound so. */
  const typed = (
    flags: AtHand["typed"],
    credentials?: Credentials,
    more: { readonly env?: AtHand["env"]; readonly directory?: DirectorySettings } = {},
  ): AtHand => ({ typed: flags, env: {}, credentials, ...more });
  const line = (at: AtHand | undefined, command = "console tasks"): string =>
    withAtHand(at, () => lineToRun(command));

  it("says the console where a command typed here without it goes to another", () => {
    const kept: Credentials = {
      default: ORIGIN,
      logins: [...one(ORIGIN, "cns_t_a").logins, ...one(OTHER, "cns_t_b").logins],
    };
    expect(line(typed({ url: OTHER }, kept))).toBe(`console tasks --url ${OTHER}`);
    // The default is reached without a word, also where it was typed.
    expect(line(typed({ url: ORIGIN }, kept))).toBe("console tasks");
    expect(line(typed({}, kept))).toBe("console tasks");
    // One signed in to nowhere yet, or at another console alone.
    expect(line(typed({ url: OTHER }))).toBe(`console tasks --url ${OTHER}`);
    expect(line(typed({ url: OTHER }, one(ORIGIN, "cns_t_a")))).toBe(
      `console tasks --url ${OTHER}`,
    );
    // The directory's console and the environment's are where a command here goes by itself.
    const directory = { project: "web", url: OTHER, directory: "/work/app" };
    expect(line(typed({ url: OTHER }, kept, { directory }))).toBe("console tasks");
    expect(line(typed({ url: ORIGIN }, kept, { directory }))).toBe(`console tasks --url ${ORIGIN}`);
    const env = { url: OTHER, token: "cns_t_b" };
    expect(line(typed({ url: OTHER }, kept, { env }))).toBe("console tasks");
    expect(line(typed({ url: ORIGIN }, kept, { env }))).toBe(`console tasks --url ${ORIGIN}`);
  });

  it("says the account where the console alone does not say which", () => {
    expect(line(typed({ account: "alice" }, twoAccounts("alice")))).toBe(
      "console tasks --account alice",
    );
    expect(line(typed({ url: ORIGIN, account: "bob" }, TWO_CONSOLES))).toBe(
      `console tasks --url ${ORIGIN} --account bob`,
    );
    // The one account there is reached without being named.
    expect(line(typed({ account: "alice" }, one(ORIGIN, "cns_t_a")))).toBe("console tasks");
    // Nothing typed, and the directory says which.
    const directory = { project: "web", url: ORIGIN, account: "bob", directory: "/work/app" };
    expect(line(typed({}, TWO_CONSOLES, { directory }))).toBe("console tasks");
    expect(line(typed({ account: "alice" }, TWO_CONSOLES, { directory }))).toBe(
      "console tasks --account alice",
    );
  });

  it("goes by where the command turned out to go, and not by what was typed", () => {
    const said = withAtHand(typed({}, TWO_CONSOLES), () => {
      goingTo(ORIGIN, "bob");
      return lineToRun("console tasks");
    });
    expect(said).toBe(`console tasks --url ${ORIGIN} --account bob`);
  });

  it("says the project of a command that works in one, and of no other", () => {
    const at = typed({ project: "web" }, one(ORIGIN, "cns_t_a"));
    expect(line(at)).toBe("console tasks --project web");
    expect(line(at, "console task 7 --project ops")).toBe("console task 7 --project ops");
    expect(line(at, "console use <key>")).toBe("console use <key>");
    const directory = { project: "web", directory: "/work/app" };
    expect(line(typed({ project: "web" }, undefined, { directory }))).toBe("console tasks");
    expect(line(typed({ project: "ops" }, undefined, { directory }))).toBe(
      "console tasks --project ops",
    );
    expect(line(typed({ project: "web" }, undefined, { env: { project: "web" } }))).toBe(
      "console tasks",
    );
  });

  it("signs in at the console that asks for it, and says both ways where the session was an account's own", () => {
    // A sign-in goes by the flag, the environment and the default alone, whatever the directory
    // is bound to: there it would make the default console's session anew.
    const directory = { project: "web", url: OTHER, directory: "/work/app" };
    const kept: Credentials = { default: ORIGIN, logins: TWO_CONSOLES.logins };
    const login = (flags: AtHand["typed"], logins: Credentials, account?: string) =>
      withAtHand(typed(flags, logins, { directory }), () => {
        goingTo(OTHER, account);
        return signInAgain();
      });
    expect(login({}, kept, "carol")).toBe(`console login --url ${OTHER}`);
    expect(login({}, TWO_CONSOLES, "carol")).toBe("console login");
    const own = {
      ...kept,
      logins: kept.logins.map((each) => (each.url === OTHER ? { ...each, self: true } : each)),
    };
    // Who the member is cannot be asked any more, and `--self` is refused to a person (ADR-0084).
    expect(login({}, own, "carol")).toBe(
      `console login --url ${OTHER}, or for an agent account itself console login --self --url ${OTHER}`,
    );
    // Another account's login at that console says nothing of this one's.
    expect(login({}, own, "bob")).toBe(`console login --url ${OTHER}`);
    expect(withAtHand(undefined, signInAgain)).toBe("console login");
    // Signing out is of a login kept here, whatever the environment holds.
    const env = { url: OTHER, token: "cns_t_env" };
    expect(line(typed({ url: OTHER }, kept, { env }), "console logout")).toBe(
      `console logout --url ${OTHER}`,
    );
  });

  it("repeats no flag the line says, and adds none to a command that asks no console", () => {
    const at = typed({ url: ORIGIN, account: "bob", project: "web" }, TWO_CONSOLES);
    expect(line(at, `console login --url ${ORIGIN}`)).toBe(`console login --url ${ORIGIN}`);
    expect(line(at, `console agent setup --console ${ORIGIN} --code <code>`)).toBe(
      `console agent setup --console ${ORIGIN} --code <code>`,
    );
    expect(line(at, "console agents --account bob")).toBe(
      `console agents --account bob --url ${ORIGIN}`,
    );
    for (const command of OF_NO_CONSOLE) {
      expect(line(at, `console ${command}`)).toBe(`console ${command}`);
    }
    // Outside a command nothing is known to add.
    expect(line(undefined)).toBe("console tasks");
  });

  it("names the flags where a word of them has no spelling every shell takes", () => {
    expect(line(typed({ account: "it's $me" }, twoAccounts("it's $me")))).toBe(
      "console tasks (with --account as this command was given, quoted for your shell)",
    );
  });

  it("names the console for somebody else's machine, whose default is not known here, and no account", () => {
    const at = typed({ account: "alice" }, twoAccounts("alice"));
    const said = withAtHand(at, () => {
      goingTo(ORIGIN, "alice");
      return lineForAnother("console project restore ops");
    });
    expect(said).toBe(`console project restore ops --url ${ORIGIN}`);
  });

  it("says where a runner works on the commands its messages name, and nothing where they go there by themselves", () => {
    // Started at a console that is not the default of its machine, as one of two accounts there.
    const elsewhere = typed({ url: ORIGIN, account: "bob" }, TWO_CONSOLES);
    const flags = `--url ${ORIGIN} --account bob`;
    const said = (at: AtHand | undefined): readonly string[] =>
      withAtHand(at, () => [fetchCommand(7), noDayWords("claude.token")]);
    const [files, day] = said(elsewhere);
    expect(files).toBe(`console agent signals me --files 7 ${flags}`);
    expect(day).toContain(
      `console secret claude.token ${flags} | console secret claude.token --set --expires <day> ${flags}, which`,
    );
    // At the account's own desk, whose default it is, and in a runner no command started.
    for (const at of [typed({}, one(ORIGIN, "cns_t_b")), undefined]) {
      expect(said(at).join(" ")).not.toContain("--url");
      expect(said(at)[0]).toBe("console agent signals me --files 7");
    }
  });

  it("says the forms of a command in a row, each whole where it needs a flag", () => {
    const forms = ["console team new <key>", "console team remove <key>"] as const;
    expect(withAtHand(typed({}), () => formsToRun(...forms))).toBe(
      "console team new <key>  |  team remove <key>",
    );
    expect(withAtHand(typed({ url: OTHER }), () => formsToRun(...forms))).toBe(
      `console team new <key> --url ${OTHER}  |  console team remove <key> --url ${OTHER}`,
    );
  });

  it("leaves the mark of the rules as it is, whatever was typed", () => {
    // A take in the same session leaves the rules out by their mark: a flag typed once and left
    // out the next time must not make other rules of them.
    const mark = (at: AtHand) =>
      /^Rules (\w+)/m.exec(
        withAtHand(at, () => formatRules(restProjectRulesSchema.parse(RULES))),
      )?.[1];
    expect(mark(typed({}))).toBeDefined();
    expect(mark(typed({ url: OTHER, project: "ops" }))).toBe(mark(typed({})));
  });
});

describe("the sources of the command and of the runner", () => {
  /** What makes a line to run, or takes the command to make one of it. */
  const MAKERS: ReadonlySet<string> = new Set([
    "lineToRun",
    "lineForAnother",
    "formsToRun",
    "typedAgain",
    "flagsToRun",
    // The line of a sending, and the reads of a pack, which name the reads that go on from them.
    "sayLine",
    "readSkills",
    "readSkill",
    // What the command hands a source of the runner's to make one with (`Line`).
    "line",
    // A line for another console of the account's, which always names that one (`runner/consoles.ts`).
    "lineFor",
  ]);
  /** What takes the name of an answer the command composes, by its form, as its first word. */
  const NAMED: ReadonlySet<string> = new Set(["own", "joined"]);
  /** The sources whose commands are no lines to run, and why. */
  const OTHER_WORDS: Readonly<Record<string, string>> = {
    "answers.ts": "the names of the answers the command composes, by the form that prints each",
    "help.ts": "the pages of the help: the forms a command has, wherever it is run",
    "runner/desk.ts":
      "the pages a desk is set up with: files of a repository, read on every machine that has it",
    "runner/claude-auto-mode.ts":
      "what a product's own judge of commands is told of those an account types",
  };
  /** What stands in a source without a maker, by how it begins, and why it is right so. */
  const AS_IT_IS: readonly (readonly [file: string, begins: string, why: string])[] = [
    [
      "cli.ts",
      "console task <number|id> reads a task and changes nothing.",
      "the form that was typed; the one to run follows",
    ],
    ["cli.ts", "console task edit <number|id>, and the rest", "the flags are of the rest"],
    ["cli.ts", "console task … <number|id>, and the rest", "the flags are of the rest"],
    ["cli.ts", "console agent say …", "what `sayLine` puts the flags after"],
    ["cli.ts", "console skill <its path>…", "the flags stand after it, in the slot"],
    [
      "cli.ts",
      "console agent secret",
      "what `approvalLine` is made of, for its callers to say where",
    ],
    [
      "cli.ts",
      "auth.forbidden: console agent secrets is a supervisor's",
      "the form that was typed",
    ],
    [
      "runner/turn-read.ts",
      "[console …",
      "the header of a signal, which is read and never printed",
    ],
    ["cli.ts", "console runner takes nothing", "its own form, which nobody is told to run here"],
    ["cli.ts", "console runner browser takes no word", "a product starts it, and nobody types it"],
    ["cli.ts", "console agent record takes no word", "a hook runs it, and nobody types it"],
    ["cli.ts", "Standard input names no record of a conversation", "a hook runs it"],
    ["cli.ts", "console agent record: …", "a hook runs it"],
    ["cli.ts", "Not a form of console …", "the command that was typed; its page of help follows"],
    ["cli.ts", "A newer command exists: the console runs …", "a version, and no command"],
    ["cli.ts", "console … (@skillcdn/console)", "a version, and no command"],
    ["plugin-check.ts", "console-plugin.json: console … leaves out", "a range of versions"],
    ["plugin-check.ts", "package.json: devDependencies names @skillcdn/console", "a range"],
    ["plugin-check.ts", "console-plugin.json's console … admits", "a range of versions"],
    [
      "directory.ts",
      "**Bound to a console?**",
      "a line of a repository's agreement, read on every machine that has a checkout",
    ],
    ["pack.ts", "console skills", "the names of the reads, for a page of an agreement"],
    ["pack.ts", "console skill", "the names of the reads, for a page of an agreement"],
    ["runner/awake.ts", "--who=console runner", "a name the system shows, and no command"],
    [
      "runner/browser-relay.ts",
      "Types a secret of your console store",
      "a tool's description, which a product keeps and shows in every session alike",
    ],
    ["runner/message.ts", "[console …", "the header of a message, with its mark"],
    ["runner/message.ts", "A message from the console begins with", "the header, explained"],
    ["runner/runner.ts", "[console …", "the header of a message, with its mark"],
    ["runner/runner.ts", "a newer command exists: the console runs", "a version, and no command"],
    ["runner/runner.ts", "The runner woke the agent to say", "a version, and no command"],
    ["runner/runner.ts", "A newer command exists: the console runs", "a version, and no command"],
    ["runner/runner.ts", "the console runs …, and this runner", "a version, and no command"],
    ["runner/usage.ts", "[console …", "the header of a message, with its mark"],
  ];

  interface Node {
    readonly type: string;
    readonly start: number;
    readonly end: number;
    readonly name?: string;
    readonly value?: unknown;
    readonly callee?: Node;
    readonly arguments?: readonly Node[];
    readonly quasis?: readonly { readonly value: { readonly cooked: string } }[];
    readonly expressions?: readonly Node[];
  }
  const isNode = (value: unknown): value is Node =>
    typeof value === "object" && value !== null && typeof (value as Node).type === "string";
  /**
   * Shows every node of a program with those it stands in, the outermost first: one list, which
   * holds them for as long as the node is looked at. There are three hundred thousand of them.
   */
  const visit = (
    value: unknown,
    see: (node: Node, within: readonly Node[]) => void,
    within: Node[] = [],
  ): void => {
    if (typeof value !== "object" || value === null) {
      return;
    }
    const node = isNode(value) ? value : undefined;
    if (node !== undefined) {
      see(node, within);
      within.push(node);
    }
    for (const each of Object.values(value)) {
      visit(each, see, within);
    }
    if (node !== undefined) {
      within.pop();
    }
  };
  const calls = (node: Node, names: ReadonlySet<string>): boolean =>
    node.type === "CallExpression" && names.has(node.callee?.name ?? "");
  const words = COMMAND_WORDS.filter((word) => !OF_NO_CONSOLE.has(word));
  // A command in a text: its word after `console `, or a slot, which may hold any.
  const COMMAND = new RegExp(`(?<![\\w./@-])console (?:${words.join("|")}|…)(?![\\w-])`);
  /** The words of a text, each slot of it as an ellipsis; one that holds a command, as the command it is. */
  const textOf = (node: Node, source: string): string | undefined => {
    if (node.type === "Literal" || node.type === "JSXText") {
      return typeof node.value === "string" ? node.value : undefined;
    }
    if (node.type !== "TemplateLiteral") {
      return undefined;
    }
    const quasis = (node.quasis ?? []).map((quasi) => quasi.value.cooked);
    return quasis
      .map((quasi, index) => {
        const slot = node.expressions?.[index];
        if (slot === undefined) {
          return quasi;
        }
        // A form of whichever command reads a pack, `${command} <path>`, is a command too.
        const named = /^(?:\w+\.)?(?:c|\w+C)ommand$/.test(source.slice(slot.start, slot.end));
        const form = /^ (?:--[a-z]+ )?[<[]/.test(quasis[index + 1] ?? "");
        return `${quasi}${named && form ? "console skill" : "…"}`;
      })
      .join("");
  };

  it("print no command to run but by what says where it goes", async () => {
    const folder = fileURLToPath(new URL("..", import.meta.url));
    const files = (
      await Promise.all(
        // Named from the command's own folder.
        [
          ["cli/", ""],
          ["runner/", "runner/"],
        ].map(async ([of, named]) =>
          (await readdir(`${folder}${of}`)).map((name) => [`${of}${name}`, `${named}${name}`]),
        ),
      )
    )
      .flat()
      .filter(
        ([, name = ""]) =>
          name.endsWith(".ts") && !name.endsWith(".test.ts") && !(name in OTHER_WORDS),
      );
    const byHand: string[] = [];
    const early: string[] = [];
    const met = new Set<string>();
    for (const [path, file] of files) {
      const source = await readFile(`${folder}${path}`, "utf8");
      visit(parseAst(source, { lang: "ts" }).body, (node, within) => {
        const at = (): string => `${file}:${source.slice(0, node.start).split("\n").length}`;
        // Made as the module loads, a line knows nothing of the command that prints it.
        if (calls(node, MAKERS) && !within.some((each) => /Function/.test(each.type))) {
          early.push(at());
        }
        const said = textOf(node, source);
        const by = within.at(-1);
        if (
          said === undefined ||
          !COMMAND.test(said) ||
          within.some((each) => calls(each, MAKERS)) ||
          // The name of an answer, and a text that is compared.
          (by !== undefined && calls(by, NAMED) && by.arguments?.[0] === node) ||
          by?.type === "BinaryExpression"
        ) {
          return;
        }
        const right = AS_IT_IS.find(([of, begins]) => of === file && said.startsWith(begins));
        if (right === undefined) {
          byHand.push(`${at()} ${said.slice(0, 160)}`);
        } else {
          met.add(right.join(" "));
        }
      });
    }
    expect(byHand, "a command printed by hand: make it with lineToRun (to-run.ts)").toEqual([]);
    expect(early, "a line made as its module loads: make it in a function").toEqual([]);
    // One that is no more is taken off the list.
    expect(AS_IT_IS.filter((one) => !met.has(one.join(" ")))).toEqual([]);
  });

  /** What a page says of a command that is nothing to copy, by how it begins, in both languages. */
  const NAMED_ON_A_PAGE: readonly (readonly [begins: string, why: string])[] = [
    ["console desk check, run in the desk", "it reads the desk's files, and asks no console"],
    ["데스크에서 console desk check", "it reads the desk's files, and asks no console"],
    ["An agent reads these with the console command", "the form an agent reads a pack by"],
    ["에이전트는 콘솔 명령(console skill", "the form an agent reads a pack by"],
    ["Go by the skill running-an-agent", "its slots name the console, for whoever is not of it"],
    ["running-an-agent 스킬대로 해.", "its slots name the console, for whoever is not of it"],
    ["launchd, in the account's login", "the form the agent moves its runner by, in its desk"],
    ["launchd, 계정의 로그인 세션 안에서", "the form the agent moves its runner by, in its desk"],
    ["The status and the secrets are changed with", "the form the account changes them by"],
    ["상태 표시와 시크릿은", "the form the account changes them by"],
    ["The status is changed with", "the form the account changes it by"],
    ["상태 표시는", "the form the account changes it by"],
  ];

  // As the command's own, but for "the console runs", which a page says of the console, and a
  // slot after the word, which is a version there.
  const ON_A_PAGE = new RegExp(
    `(?<![\\w./@-])console (?:${words.filter((word) => word !== "runs").join("|")}|runs(?= -|$))(?![\\w-])`,
  );

  it("show no command on a page but one that names the console the page is of", async () => {
    const folder = fileURLToPath(new URL("..", import.meta.url));
    const files = (
      await Promise.all(
        ["", "components/", "i18n/"].map(async (of) =>
          (await readdir(`${folder}${of}`)).map((name) => `${of}${name}`),
        ),
      )
    )
      .flat()
      .filter(
        (name) =>
          !/\.test\.tsx?$/.test(name) && (name.endsWith(".tsx") || /^i18n\/.*\.ts$/.test(name)),
      );
    const elsewhere: string[] = [];
    const met = new Set<string>();
    for (const file of files) {
      const source = await readFile(`${folder}${file}`, "utf8");
      visit(parseAst(source, { lang: file.endsWith("x") ? "tsx" : "ts" }).body, (node) => {
        const said = textOf(node, source);
        // Whoever copies a line runs it on a machine whose default console may be another's, and
        // a login there leaves that one the default: each line says where it goes. One written
        // among a page's marks is cut at each slot, and is written as one text instead.
        const lines = (said ?? "").split("\n").filter((line) => ON_A_PAGE.test(line));
        if (
          lines.length === 0 ||
          (node.type !== "JSXText" && lines.every((line) => / --(?:url|console) …/.test(line)))
        ) {
          return;
        }
        const right = NAMED_ON_A_PAGE.find(([begins]) => said?.startsWith(begins));
        if (right === undefined) {
          elsewhere.push(
            `${file}:${source.slice(0, node.start).split("\n").length} ${lines.join(" | ").slice(0, 160)}`,
          );
        } else {
          met.add(right[0]);
        }
      });
    }
    expect(elsewhere, "a command to copy that does not say --url <the page's console>").toEqual([]);
    expect(NAMED_ON_A_PAGE.filter(([begins]) => !met.has(begins))).toEqual([]);
  });
});
