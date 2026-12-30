import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { en } from "../i18n/en.js";
import { type CliIo, COMMAND_WORDS, runCli } from "./cli.js";
import { COMMAND_HELP } from "./help.js";
import { COMMENT, DECISION, ME, PERSON, PROJECT, RULES, RUN, TASK, WHEN } from "./testing/board.js";
import {
  type Answer,
  accounts,
  fakeConsole,
  harness,
  IN,
  memoryStore,
  OPEN_RUNS,
  ORIGIN,
  pageOf,
  peopleOf,
  refusalOf,
  TWO_CONSOLES,
} from "./testing/cli.js";
import { OF_NO_CONSOLE } from "./to-run.js";

// A machine signed in at two consoles, where another than the one at hand is the default: every
// command printed to be run next is run as it is printed, so it names the console and, where two
// are signed in there, the account. Without them it went to the default console: it signed in
// there in place of the one that refused, bound a folder to the other's project of the same key,
// and made an account there. `to-run.test.ts` holds the sources to it; here the commands run.

const HERE = `--url ${ORIGIN} --account alice`;

/** The commands a person or an agent types: no `runner`, which a desk's setup starts by a line of its own. */
const TYPED = COMMAND_WORDS.filter((word) => !OF_NO_CONSOLE.has(word) && word !== "runner");

/** Each command a text prints to be run, up to the next one or the end of its line. */
function commandsIn(text: string): string[] {
  const begins = [
    ...text.matchAll(new RegExp(`(?<![\\w./@-])console (?:${TYPED.join("|")})(?![\\w-])`, "g")),
  ].map((match) => match.index);
  return begins.map((begin, at) =>
    (text.slice(begin, begins[at + 1] ?? text.length).split("\n")[0] ?? "").trim(),
  );
}

/** What is for somebody else to run, as an account of theirs: it names the console alone. */
const FOR_ANOTHER =
  /^console (?:project restore|projects --archived|member add|workspace pack-token|agent invite <handle>) /;

/**
 * The commands of a text that would go elsewhere: one names its console, and the account where
 * it goes as one. A sign-in names none, since the person who approves it says whose it is.
 */
const elsewhere = (text: string): string[] =>
  commandsIn(text).filter(
    (command) =>
      // `<origin>` where the address itself is what is in question.
      !/--(?:url|console) <origin>/.test(command) &&
      !(
        command.includes(`--url ${ORIGIN}`) &&
        (command.includes("--account alice") ||
          command.startsWith("console login") ||
          FOR_ANOTHER.test(command))
      ),
  );

describe("a command at a console that is not the default, where two accounts are signed in", () => {
  /** Runs words at `ORIGIN` as alice, and what they printed, whichever way they ended. */
  const ran = async (
    words: readonly string[],
    fetch: CliIo["fetch"],
    more: Partial<CliIo> = {},
  ): Promise<{ readonly exit: number; readonly said: string }> => {
    const { io, out, err } = harness({ store: memoryStore(TWO_CONSOLES).store, ...more, fetch });
    const exit = await runCli([...words, ...HERE.split(" ")], io);
    return { exit, said: `${out()}\n${err()}` };
  };

  it("prints every line with where it was told to go", async () => {
    const id = randomUUID();
    const offered = {
      id,
      name: "mail.password",
      note: null,
      by: PERSON,
      agent: null,
      expiresOn: null,
      state: "waiting",
      at: WHEN,
      endsAt: WHEN,
      decidedAt: null,
      takenAs: null,
    };
    const turn = {
      session: id,
      n: 1,
      begun: "2031-03-02T08:00:00.000Z",
      last: "2031-03-02T08:01:00.000Z",
      received: "2031-03-02T08:00:00.500Z",
      how: "completed",
      woke: [],
      tools: 1,
      subagentTools: 0,
      read: null,
      cached: null,
      written: null,
      context: null,
    };
    const archived = { ...PROJECT, archivedAt: WHEN };
    const follow = { on: true, usual: true, all: false };
    const read = {
      [`GET ${IN}/tasks/7`]: { body: TASK },
      [`GET ${IN}/decisions?task=${TASK.id}`]: pageOf(),
      [`GET ${IN}/runs?task=${TASK.id}&brief=true`]: pageOf(),
      [`GET ${IN}/tasks/${TASK.id}/comments`]: { body: { items: [COMMENT] } },
    };
    const waiting = { ...RUN, waitingFor: DECISION.id };
    const busy = {
      ...read,
      [`GET ${IN}/tasks/7`]: { body: { ...TASK, state: "in_progress", openRuns: 1 } },
      [`GET ${IN}/runs?task=${TASK.id}&open=true&brief=true`]: pageOf(waiting),
      "GET /api/v1/me": { body: ME },
    };
    const rows: readonly (readonly [
      line: string,
      typed: string,
      table: Record<string, Answer>,
      more?: Partial<CliIo>,
    ])[] = [
      // Which project, where none is named.
      ["console projects", "tasks", {}],
      ["console use <key>", "tasks", {}],
      // An account to be made, whose login the workspace does not say.
      [
        `console agent new nova --title Marketing ${HERE} --login <login>`,
        "agent new nova --title Marketing",
        { "GET /api/v1/me": { body: ME } },
      ],
      // Listings that are empty, and what is made first.
      [
        "console goal new <title>",
        "goals --project web",
        { [`GET ${IN}/goals?limit=50&offset=0`]: pageOf() },
      ],
      [
        "console team new <key> <name>",
        "teams",
        {
          "GET /api/v1/me": { body: ME },
          "GET /api/v1/people": peopleOf(PERSON),
          "GET /api/v1/teams": { body: { items: [] } },
        },
      ],
      // An archived project, and a task followed or not.
      ["console project restore web", "project web", { [`GET ${IN}`]: { body: archived } }],
      [
        "console task mute 7",
        "task follow 7 --project web",
        { ...read, [`PUT ${IN}/tasks/${TASK.id}/follow`]: { body: follow } },
      ],
      [
        "console task follow 7",
        "task mute 7 --project web",
        { ...read, [`PUT ${IN}/tasks/${TASK.id}/follow`]: { body: { ...follow, on: false } } },
      ],
      // A take that goes on with a run, which waits for a decision, and one another began.
      [
        `console decision ${DECISION.id}`,
        "take 7 --project web",
        {
          ...busy,
          [`GET ${IN}/runs?task=${TASK.id}&open=true&mine=true&brief=true`]: pageOf(waiting),
          [`GET ${IN}/runs/${RUN.id}`]: { body: waiting },
          [`GET ${IN}/tasks/${TASK.id}`]: { body: TASK },
          [OPEN_RUNS]: pageOf(waiting),
          [`GET ${IN}/rules`]: { body: RULES },
        },
      ],
      [
        `console run ${RUN.id}`,
        "take 7 --project web",
        { ...busy, [`GET ${IN}/runs?task=${TASK.id}&open=true&mine=true&brief=true`]: pageOf() },
      ],
      // A plugin's command that raised a decision.
      [
        `console decision ${DECISION.id} --wait 100`,
        "plugin hello request",
        {
          "POST /api/v1/plugins/hello/invoke": {
            body: { kind: "command", text: "", data: null, waiting: DECISION.id, project: null },
          },
        },
      ],
      // What a page of an account's days, an offer and an approval that is not there end with.
      [
        "console agent turns mira --since 2031-03-02",
        "agent turns mira --limit 1",
        {
          ...accounts("mira"),
          "GET /api/v1/agents/mira/turns?since=2031-03-02T00%3A00%3A00.000Z&limit=1": {
            body: { items: [turn], more: true, since: turn.begun, conversation: null },
          },
        },
        { now: () => Date.parse("2031-03-03T01:00:00.000Z") },
      ],
      [
        "console agent secrets mira --offered",
        "agent secret mira mail.password --offer",
        {
          ...accounts("mira"),
          "POST /api/v1/agents/mira/secret-offers": { status: 201, body: offered },
        },
        { readStdin: async () => randomUUID() },
      ],
      [
        "console agent secrets mira --approved",
        "agent secret mira x --revoke --host id.example.com --within store.example.com",
        {
          ...accounts("mira"),
          "GET /api/v1/agents/mira/secret-approvals": { body: { items: [] } },
        },
      ],
    ];
    for (const [line, typed, table, more] of rows) {
      const { said } = await ran(typed.split(" "), fakeConsole(table).fetch, more);
      expect.soft(said, `console ${typed}`).toContain(line);
      expect.soft(elsewhere(said), `console ${typed}`).toEqual([]);
    }
  });

  it("follows every refusal with commands at the console that refused", async () => {
    // Every code the pages have words for, whether or not the command follows it with a line.
    const codes = Object.keys(en.errors);
    expect(codes).toContain("auth.required");
    const led: string[] = [];
    for (const code of codes) {
      const refusal = refusalOf(409, code, "It was refused.");
      const { fetch } = fakeConsole(
        { [`GET ${IN}/tasks?limit=50&offset=0&brief=true`]: refusal },
        { unlisted: true },
      );
      const { said } = await ran(["tasks", "--project", "web"], fetch);
      expect(said).toContain(`${code}: `);
      expect(elsewhere(said), code).toEqual([]);
      if (commandsIn(said).length > 0) {
        led.push(code);
      }
    }
    expect(led.length).toBeGreaterThan(20);
  });

  it("says the forms of a command that was not understood with where it was told to go", async () => {
    // What it does not take in place of an answer: a word too many, or none where one is asked
    // for. Whatever a console would answer is refused as not there.
    const { fetch } = fakeConsole({}, { unlisted: true });
    let said = 0;
    for (const word of TYPED) {
      const forms = Object.keys(COMMAND_HELP[word]?.forms ?? {})
        .map((form) => form.split(" "))
        // What a hook of the product runs, and nobody types.
        .filter(([first]) => first !== "record");
      for (const form of [[], ...forms]) {
        for (const rest of [[], ["one"], ["one", "two", "three", "four", "five"], ["--mine"]]) {
          const words = [word, ...form, ...rest];
          const answered = await ran(words, fetch);
          expect(elsewhere(answered.said), words.join(" ")).toEqual([]);
          said += commandsIn(answered.said).length;
        }
      }
    }
    expect(said).toBeGreaterThan(200);
  });
});
