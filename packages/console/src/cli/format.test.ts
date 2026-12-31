import { beforeEach, describe, expect, it } from "vitest";
import {
  MAX_AGENT_LENGTH,
  MAX_BODY_LENGTH,
  MAX_DECIDERS,
  MAX_LOGIN_LENGTH,
  MAX_QUESTION_LENGTH,
  MAX_SUMMARY_LENGTH,
  MAX_TITLE_LENGTH,
  MAX_WORKERS,
} from "../limits.js";
import type { RestPluginDetail, RestPluginOperation } from "../plugin/rest-schemas.js";
import {
  type RestAgent,
  type RestDecision,
  type RestGoal,
  type RestTask,
  restCommentSchema,
  restRulesPluginSchema,
  restRulesSchema,
} from "../schemas.js";
import {
  aComment,
  aDecision,
  aGoal,
  agentAccount,
  aProject,
  aProjectRef,
  aRunBrief,
  aTask,
  BOB,
  ENGINEERING,
  idOf,
  person,
  WHEN,
} from "../testing/fixtures.js";
import {
  calledOf,
  formatAgentLine,
  formatAgentState,
  formatCalls,
  formatCommented,
  formatConversation,
  formatDecision,
  formatDecisionLine,
  formatDecisionStands,
  formatErased,
  formatGoal,
  formatGoalChanged,
  formatGoalHead,
  formatKept,
  formatListenLine,
  formatLoad,
  formatOperationUsage,
  formatOutside,
  formatPersonLine,
  formatPluginGrantLine,
  formatPluginHelp,
  formatProject,
  formatProjectChanged,
  formatProjectHead,
  formatRules,
  formatRulesChanged,
  formatRulesLeftOut,
  formatRunnerJob,
  formatTask,
  formatTaskBrief,
  formatTaskChanged,
  formatTaskHead,
  formatTaskLine,
  formatTaskNumbered,
  formatTaskWritten,
  formatVerdict,
  formatWakeSource,
  formatWork,
  formatWriterLine,
  moment,
  rulesMark,
  setMomentHere,
  setMomentZone,
  TASK_BRIEF_AT_MOST,
  type TaskBrief,
} from "./format.js";

// A run of the command leaves the time zone of its workspace, and this file may follow one.
beforeEach(() => {
  setMomentZone(undefined);
  setMomentHere(undefined);
});

describe("the usage of a plugin's command", () => {
  const argument = (extra: Record<string, unknown>) => ({
    type: "text",
    optional: false,
    positional: false,
    ...extra,
  });
  const announce: RestPluginOperation = {
    name: "announcement",
    kind: "command",
    about: "Writes an announcement.",
    args: {
      title: argument({ positional: true }),
      body: argument({ type: "markdown" }),
      pin: argument({ type: "boolean", optional: true }),
      picture: argument({ type: "file", optional: true }),
      tags: argument({ type: "list", optional: true, of: argument({}) }),
    } as RestPluginOperation["args"],
    roles: null,
  };

  it("is whole in help, a file as --file <path>, which the command takes, not a flag of the argument's name", () => {
    expect(formatOperationUsage("hr", announce)).toBe(
      "console plugin hr announcement <title> --body <markdown> [--pin] [--file <path>] [--tags <text,...>]",
    );
  });

  it("is brief in the listing: the positionals, the required flags, and [options] for the rest", () => {
    expect(formatOperationUsage("hr", announce, { brief: true })).toBe(
      "console plugin hr announcement <title> --body <markdown> [options]",
    );
    // Nothing to fold: no [options].
    expect(
      formatOperationUsage(
        "hr",
        { ...announce, args: { title: argument({ positional: true }) } } as RestPluginOperation,
        { brief: true },
      ),
    ).toBe("console plugin hr announcement <title>");
  });

  it("is whole in the listing where the commands are short together, and brief where they are many", () => {
    const listing = (count: number) =>
      formatPluginHelp(
        {
          key: "hr",
          operations: Array.from({ length: count }, (_, at) => ({
            ...announce,
            name: `announcement-${at + 1}`,
          })),
        } as unknown as RestPluginDetail,
        undefined,
      );
    expect(listing(2)).toBe(
      [
        "console plugin hr announcement-1 <title> --body <markdown> [--pin] [--file <path>] [--tags <text,...>]",
        "    Writes an announcement.",
        "console plugin hr announcement-2 <title> --body <markdown> [--pin] [--file <path>] [--tags <text,...>]",
        "    Writes an announcement.",
        "",
        "What an argument takes, where its name does not say it: console plugin hr help <command>.",
      ].join("\n"),
    );
    const many = listing(20);
    expect(many).toContain(
      "console plugin hr announcement-20 <title> --body <markdown> [options]\n",
    );
    expect(many).not.toContain("[--pin]");
    expect(many).toContain("\n\nOne in full, with every option: console plugin hr help <command>.");
  });
});

const alice = person({ name: "Alice Example" });
const AGENT = "Claude Code on the laptop";
const MADE = { createdAt: "2026-11-06T08:00:00.000Z", updatedAt: "2026-11-06T08:00:00.000Z" };

const decision = (over: Partial<RestDecision> = {}) =>
  aDecision({
    question: "Which?",
    options: [
      { id: "1", label: "This" },
      { id: "2", label: "That" },
    ],
    taskId: null,
    taskNumber: null,
    raisedBy: alice,
    decider: alice,
    run: { id: idOf(40), agent: AGENT },
    ...MADE,
    ...over,
  });

const task = (over: Partial<RestTask> = {}) =>
  aTask({
    title: "Fix the parser",
    priority: "normal",
    owner: alice,
    workers: [],
    ...MADE,
    ...over,
  });

const goal = (over: Partial<RestGoal> = {}) =>
  aGoal({ title: "Ship v1", state: "planned", dueOn: null, createdBy: alice, ...MADE, ...over });

// Whose word it is to the agent account that reads it (ADR-0260): said by the console, which
// asks its policy, and by the command in the words every wake has.
describe("whose word a task and an answer are", () => {
  const by = (login: string) => ({ ...alice, id: idOf(60), login });

  it("says who gave a task and who changed it since, and of nobody who supervises the account that they do not", () => {
    const line = (saidBy: RestTask["saidBy"]) =>
      formatTask(task({ saidBy }))
        .split("\n")
        .find((one) => /^(given|written|changed)/.test(one));
    expect(line([{ did: "gave", by: by("kim"), plugin: null, supervisor: true }])).toBe(
      "given to you by kim",
    );
    expect(
      line([
        { did: "gave", by: by("kim"), plugin: null, supervisor: true },
        { did: "changed", by: by("bob"), plugin: null, supervisor: false },
      ]),
    ).toBe("given to you by kim; changed since by bob, no supervisor of yours");
    expect(line([{ did: "wrote", by: null, plugin: "deploys", supervisor: false }])).toBe(
      "written by the plugin deploys, no supervisor of yours",
    );
    // To a person, and of a task the account wrote for itself, the console says nothing of it.
    expect(line(undefined)).toBeUndefined();
    expect(line([])).toBeUndefined();
  });

  it("says of an answer whether whoever gave it supervises the account, and of a person's nothing", () => {
    const line = (supervisor: boolean | undefined) =>
      formatDecision(
        decision({
          answer: {
            option: "1",
            note: null,
            by: by("bob"),
            at: "2026-11-06T09:00:00.000Z",
            agent: AGENT,
            ...(supervisor === undefined ? {} : { supervisor }),
          },
        }),
      )
        .split("\n")
        .find((one) => one.startsWith("Answered"));
    expect(line(false)).toBe(
      `Answered: 1) This, by bob through ${AGENT}, no supervisor of yours at 2026-11-06 09:00Z`,
    );
    for (const said of [true, undefined]) {
      expect(line(said)).toBe(`Answered: 1) This, by bob through ${AGENT} at 2026-11-06 09:00Z`);
    }
  });

  it("says of whoever answered for a cost and supervises it not that this was theirs to answer (ADR-0374)", () => {
    const line = (supervisor: boolean) =>
      formatDecision(
        decision({
          cost: { for: "40 dollars a month" },
          answer: {
            option: "1",
            note: null,
            by: by("bob"),
            at: "2026-11-06T09:00:00.000Z",
            agent: null,
            supervisor,
          },
        }),
      );
    expect(line(false)).toContain(
      "by bob, no supervisor of yours, but this was theirs to answer at 2026-11-06 09:00Z",
    );
    expect(line(true)).toContain("by bob at 2026-11-06 09:00Z");
  });

  it("says it of whoever wrote what followed too, in the whole decision and where it stands", () => {
    const followed = (supervisor: boolean | undefined) =>
      decision({
        outcome: "Done.",
        outcomeBy: by("bob"),
        outcomeAgent: null,
        outcomeAt: "2026-11-06T10:00:00.000Z",
        ...(supervisor === undefined ? {} : { outcomeSupervisor: supervisor }),
      });
    for (const format of [formatDecision, formatDecisionStands]) {
      expect(format(followed(false))).toContain(
        "written by bob, no supervisor of yours at 2026-11-06 10:00Z",
      );
      for (const said of [true, undefined]) {
        expect(format(followed(said))).toContain("written by bob at 2026-11-06 10:00Z");
      }
    }
  });
});

// A record that names the person who did a thing names the agent they did it through
// (ADR-0056): the command prints it beside the login, and nothing when they did it themselves.
describe("the agent beside the person", () => {
  it("is printed on an answer and on what followed, when they came through one", () => {
    const text = formatDecision(
      decision({
        answer: {
          option: "2",
          note: null,
          by: alice,
          at: "2026-11-06T09:00:00.000Z",
          agent: AGENT,
        },
        outcome: "Done.",
        outcomeBy: alice,
        outcomeAgent: "Codex on the desk",
        outcomeAt: "2026-11-06T10:00:00.000Z",
      }),
    );
    expect(text).toContain(`Answered: 2) That, by alice through ${AGENT} at 2026-11-06 09:00Z`);
    expect(text).toContain("written by alice through Codex on the desk at 2026-11-06 10:00Z");
  });

  it("is left out when the person answered and wrote themselves, and where the board kept nobody", () => {
    const themselves = formatDecision(
      decision({
        answer: {
          option: "1",
          note: "Sure.",
          by: alice,
          at: "2026-11-06T09:00:00.000Z",
          agent: null,
        },
        outcome: "Done.",
        outcomeBy: alice,
        outcomeAgent: null,
        outcomeAt: "2026-11-06T10:00:00.000Z",
      }),
    );
    expect(themselves).toContain("Answered: 1) This, by alice at 2026-11-06 09:00Z");
    expect(themselves).toContain("written by alice at 2026-11-06 10:00Z");
    expect(themselves).not.toContain("through");
    // What followed a decision of before the board kept who wrote it.
    const unsigned = formatDecision(decision({ outcome: "Done." }));
    expect(unsigned).toContain("what followed:");
    expect(unsigned).not.toContain("written by");
  });

  it("is printed on a task written through an agent and on a goal set through one", () => {
    expect(formatTask(task({ agent: AGENT }))).toContain(`written through: ${AGENT}`);
    expect(formatTask(task())).not.toContain("written through");
    expect(formatGoal(goal({ agent: "Codex on the desk" }))).toContain(
      "set by: alice through Codex on the desk",
    );
    expect(formatGoal(goal())).toContain("set by: alice\n");
  });
});

describe("a moment, as the command prints it", () => {
  const AT = "2026-11-06T08:00:41.500Z";
  const NOW = Date.parse("2026-12-31T23:30:00.000Z");

  it("is the day and the minute, with the year only where that is not this one's", () => {
    setMomentHere(NOW, "UTC");
    expect(moment(AT)).toBe("11-06 08:00");
    expect(moment("2025-11-06T08:00:41.500Z")).toBe("2025-11-06 08:00");
    // The year is the one of the clock it is printed by, which has it already.
    setMomentZone("Asia/Seoul");
    setMomentHere(NOW, "Asia/Seoul");
    expect(moment(AT)).toBe("2026-11-06 17:00");
    expect(moment("2027-01-01T00:00:00.000Z")).toBe("01-01 09:00");
  });

  it("says its offset where the machine's own clock says another hour, and to a reader elsewhere", () => {
    setMomentZone("Asia/Seoul");
    setMomentHere(NOW, "UTC");
    expect(moment(AT)).toBe("2026-11-06 17:00+09:00");
    // Two zones of one hour are one clock to whoever reads it.
    setMomentHere(NOW, "Asia/Tokyo");
    expect(moment(AT)).toBe("2026-11-06 17:00");
    expect(moment(AT, "elsewhere")).toBe("2026-11-06 17:00+09:00");
    // Where the machine says no zone of its own, or the workspace has none.
    setMomentHere(NOW);
    expect(moment(AT)).toBe("2026-11-06 17:00+09:00");
    setMomentZone(undefined);
    setMomentHere(NOW, "Asia/Tokyo");
    expect(moment(AT)).toBe("11-06 08:00Z");
  });

  it("is left as it came where it is none, and in UTC for a zone nobody knows", () => {
    expect(moment("soon")).toBe("soon");
    setMomentZone("Nowhere/Here");
    expect(moment(AT)).toBe("2026-11-06 08:00Z");
  });
});

describe("the moments of a decision", () => {
  it("says when a decision was asked: on its line, on a person's plate and in the decision whole", () => {
    // A briefing says of each waiting decision since when it waits: the moment is on the line.
    const waiting = decision({ taskId: "0199c4d8-0000-7000-8000-000000000010", taskNumber: 7 });
    expect(formatDecisionLine(waiting)).toBe(
      `${waiting.id}  waiting  ${waiting.question}  (asked by ${AGENT} for alice, at 2026-11-06 08:00Z)`,
    );
    expect(formatDecision(waiting)).toContain(
      `asked by ${AGENT} for alice, about task #7, at 2026-11-06 08:00Z\n`,
    );
    // In the workspace's zone, as every moment the command prints, once the zone is known.
    setMomentZone("Asia/Seoul");
    expect(formatDecisionLine(waiting)).toContain("at 2026-11-06 17:00+09:00)");
    expect(formatDecision(waiting)).toContain("about task #7, at 2026-11-06 17:00+09:00\n");
    const plate = formatWork(
      {
        tasks: [],
        closed: [],
        reviews: [],
        decisions: [
          {
            project: aProjectRef(),
            decision: waiting,
          },
        ],
      },
      { today: "2026-11-07" },
    );
    expect(plate).toContain(
      `decisions that wait for you:\n  web  ${waiting.question} (asked by ${AGENT} for alice, since 2026-11-06 17:00+09:00; console decision ${waiting.id})`,
    );
    // Nothing is said of a verdict where none is asked.
    expect(plate).not.toContain("verdict");
  });

  it("prints the moment of an answer, and of what followed, in the workspace's zone as the others are", () => {
    const answered = decision({
      answer: { option: "2", note: null, by: alice, at: "2026-11-06T09:00:00.000Z", agent: AGENT },
      outcome: "Done.",
      outcomeBy: alice,
      outcomeAgent: null,
      outcomeAt: "2026-11-06T10:00:00.000Z",
    });
    setMomentZone("Asia/Seoul");
    const text = formatDecision(answered);
    expect(text).toContain(
      `Answered: 2) That, by alice through ${AGENT} at 2026-11-06 18:00+09:00`,
    );
    expect(text).toContain("written by alice at 2026-11-06 19:00+09:00");
    expect(text).not.toContain("T09:00:00.000Z");
    expect(text).not.toContain("T10:00:00.000Z");
  });
});

describe("the rules as they are printed (ADR-0119, ADR-0120)", () => {
  const CONSOLE = "# Rules for agents on this board\n\nRead these.";
  const ADDED = "Ask alice before a release.";
  const OWN = "# Rules of this project\n\nAsk before pushing.";
  const page = (updatedAt = "2026-11-06T08:00:00.000Z") => ({
    id: "0199c4d8-0000-7000-8000-000000000080",
    path: "rules",
    title: "Rules",
    version: 2,
    updatedBy: alice,
    plugin: null,
    agent: null,
    archivedAt: null,
    createdAt: "2026-11-06T08:00:00.000Z",
    updatedAt,
  });
  /** The workspace's half where the organization adds nothing: the console's rules alone. */
  const alone = restRulesSchema.parse({
    source: "reference",
    body: CONSOLE,
    page: null,
    own: CONSOLE,
    added: null,
  });
  /** The workspace's half where it adds something: the whole in `body`, the parts apart. */
  const adding = (added = ADDED) =>
    restRulesSchema.parse({
      source: "written",
      body: `${CONSOLE}\n\n# What this organization adds\n\n${added}`,
      page: page(),
      own: CONSOLE,
      added: { body: added, page: page() },
    });
  const none = restRulesSchema.parse({ source: "none", body: null, page: null });
  const written = (body: string, updatedAt?: string) =>
    restRulesSchema.parse({ source: "written", body, page: page(updatedAt) });
  const own = written(OWN);
  const plugin = restRulesPluginSchema.parse({
    key: "hr",
    name: { en: "HR", ko: "인사" },
    description: { en: "Leave and notices.", ko: "휴가와 공지." },
    agentNote: { en: "Ask leave here.", ko: "휴가는 여기서." },
    roles: ["member"],
  });
  const laterTake = (mark: string) =>
    ` Once read, a take in this session leaves them out: console take <number> --rules ${mark}`;

  it("begins with a line that says which parts follow: what differs first, what always holds last", () => {
    const rules = { workspace: adding(), project: own, plugins: [plugin] };
    const mark = rulesMark(rules, "en");
    expect(mark).toMatch(/^[0-9a-f]{8}$/);
    const text = formatRules(rules, "en");
    expect(text.split("\n")[0]).toBe(
      `Rules ${mark}: what this project adds, then 1 plugin bound to it, then what the organization adds, then the console's. Where they differ, the earlier holds.${laterTake(mark)}`,
    );
    // The project's additions and the plugins' lines stand first, then what the organization
    // adds, then the console's rules: an agent that cuts the print at its head still reads
    // what differs, and what always holds is what it has read before.
    const at = (words: string) => text.indexOf(words);
    expect(at("What this project adds (v2, by alice; ")).toBeGreaterThan(0);
    expect(at("Ask before pushing.")).toBeLessThan(at("## Plugins"));
    expect(at("- hr (HR): Ask leave here. Start with console plugin hr.")).toBeLessThan(
      at("What this organization adds (v2, by alice; "),
    );
    expect(at("What this organization adds (v2, by alice; ")).toBeLessThan(at(ADDED));
    expect(at(ADDED)).toBeLessThan(at("The console's rules, which always hold:"));
    expect(at("The console's rules, which always hold:")).toBeLessThan(at("Read these."));
    // Each part once: the whole the console answers beside them is not printed again.
    expect(text.split(ADDED)).toHaveLength(2);
    expect(text.split("Read these.")).toHaveLength(2);
    expect(text).not.toContain("# What this organization adds");
  });

  it("names there who adds something and nobody else, and says that no project is named", () => {
    // A project that adds, in an organization that adds nothing.
    const projects = { workspace: alone, project: own, plugins: [] };
    expect(formatRules(projects, "en").split("\n")[0]).toBe(
      `Rules ${rulesMark(projects, "en")}: what this project adds, then the console's. Where they differ, the earlier holds.${laterTake(rulesMark(projects, "en"))}`,
    );
    // A project that adds nothing, in an organization that adds.
    const organizations = { workspace: adding(), project: none, plugins: [] };
    const theirs = formatRules(organizations, "en");
    expect(theirs.split("\n")[0]).toBe(
      `Rules ${rulesMark(organizations, "en")}: what the organization adds, then the console's. Where they differ, the earlier holds.${laterTake(rulesMark(organizations, "en"))}`,
    );
    expect(theirs).not.toContain("What this project adds");
    // Neither adds: the console's rules alone, said once, on the first line.
    const bare = { workspace: alone, project: none, plugins: [] };
    const mark = rulesMark(bare, "en");
    const text = formatRules(bare, "en");
    expect(text.split("\n")[0]).toBe(
      `Rules ${mark}: the console's, and nothing is added to them.${laterTake(mark)}`,
    );
    expect(text).not.toContain("What this project adds");
    expect(text).not.toContain("What this organization adds");
    const withPlugins = formatRules({ workspace: alone, project: none, plugins: [plugin] }, "en");
    expect(withPlugins.split("\n")[0]).toContain(
      ": 1 plugin bound to this project, then the console's. Where they differ, the earlier holds. Once read, a take",
    );
    expect(withPlugins.indexOf("## Plugins")).toBeLessThan(withPlugins.indexOf("Read these."));
    // No project named: the organization's additions and the console's; the same mark as a
    // project that adds nothing has.
    expect(formatRules(alone, "en").split("\n")[0]).toBe(
      `Rules ${mark}: the console's, and nothing is added to them. No project is named here: what one adds stands before them.`,
    );
    expect(rulesMark(alone, "en")).toBe(mark);
    expect(formatRules(adding(), "en").split("\n")[0]).toBe(
      `Rules ${rulesMark(adding(), "en")}: what the organization adds, then the console's. Where they differ, the earlier holds. No project is named here: what one adds stands before them.`,
    );
  });

  it("marks the rules as they read for whoever reads them: the same for the same, another for another", () => {
    const rules = { workspace: adding(), project: own, plugins: [plugin] };
    const mark = rulesMark(rules, "en");
    // The same rules, read again: the same mark, whatever else of the answer moved.
    expect(rulesMark({ ...rules, project: written(OWN, "2026-11-07T08:00:00.000Z") }, "en")).toBe(
      mark,
    );
    // A rule changed: in what the project adds, in what the organization adds, in the console's.
    expect(rulesMark({ ...rules, project: written(`${OWN} Twice.`) }, "en")).not.toBe(mark);
    expect(rulesMark({ ...rules, workspace: adding(`${ADDED} Always.`) }, "en")).not.toBe(mark);
    expect(rulesMark({ ...rules, workspace: alone }, "en")).not.toBe(mark);
    expect(
      rulesMark(
        {
          ...rules,
          workspace: {
            ...adding(),
            body: adding().body?.replace("Read these.", "Read all.") ?? "",
          },
        },
        "en",
      ),
    ).not.toBe(mark);
    // Another project's rules: none of its own, or other plugins.
    expect(rulesMark({ ...rules, project: none }, "en")).not.toBe(mark);
    expect(rulesMark({ workspace: adding(), project: own, plugins: [] }, "en")).not.toBe(mark);
    // Another language: the plugins' lines are read in it, and so are the rules.
    expect(rulesMark(rules, "ko")).not.toBe(mark);
  });

  it("says in a line that the rules were left out, or that they changed since the mark given", () => {
    expect(formatRulesLeftOut("3f9a1c2e")).toBe(
      "Rules 3f9a1c2e: as this session read them, and left out. console rules prints them.",
    );
    expect(formatRulesChanged("0a1b2c3d")).toBe(
      "The rules are not the ones marked 0a1b2c3d: they changed since, or that mark is of another project's. They follow whole after the task, under the mark they have now.",
    );
  });
});

describe("a grant in a line", () => {
  it("names whom a role went to: a team by its key, never as everyone (ADR-0074)", () => {
    const grant = {
      id: "0199c4d8-0000-7000-8000-000000000090",
      role: "approver",
      person: null,
      project: null,
      everyone: false,
      plugin: null,
      team: { key: "platform", name: "Platform" },
      createdAt: "2026-11-02T01:00:00.000Z",
    };
    expect(formatPluginGrantLine(grant)).toContain("approver to the team platform");
    expect(formatPluginGrantLine({ ...grant, team: null, everyone: true })).toContain(
      "approver to everyone",
    );
    // An agent account by its handle, as the command takes it, and a person by their login.
    const to = (person: { readonly login: string; readonly handle: string | null }) =>
      formatPluginGrantLine({
        ...grant,
        team: null,
        person: { id: "0199c4d8-0000-7000-8000-000000000091", name: null, ...person },
      });
    expect(to({ login: "dana", handle: "mira" })).toContain("approver to person @mira ");
    expect(to({ login: "bob", handle: null })).toContain("approver to person bob ");
  });
});

describe("a member's line", () => {
  const carol = person({ login: "carol", name: "Carol" });

  it("says a person as it always did, and what they do where a title says", () => {
    expect(formatPersonLine(carol)).toBe("carol  Carol  (member)");
    expect(formatPersonLine({ ...carol, name: null })).toBe("carol  (member)");
    expect(formatPersonLine({ ...carol, title: "Designer" }, "alice")).toBe(
      "carol  Carol, Designer  (member, reports to alice)",
    );
    expect(formatPersonLine({ ...carol, status: "deactivated" })).toBe(
      "carol  Carol  (member, deactivated)",
    );
  });

  it("says the day a member is erased on as it is where the workspace is, as every other day (ADR-0406)", () => {
    // Just before a day turns in UTC, which it did long ago in Seoul; and just after, which it is far from in Los Angeles.
    for (const [zone, eraseAt, day] of [
      ["Asia/Seoul", "2031-07-07T23:00:00.000Z", "2031-07-08"],
      ["America/Los_Angeles", "2031-07-08T01:00:00.000Z", "2031-07-07"],
      [undefined, "2031-07-07T23:00:00.000Z", "2031-07-07"],
    ] as const) {
      setMomentZone(zone);
      const waits = { ...carol, status: "deactivated" as const, eraseAt };
      expect(formatPersonLine(waits)).toBe(
        `carol  Carol  (member, deactivated, to be erased on ${day})`,
      );
      const asked = {
        person: waits,
        erasedAt: null,
        stands: "waiting" as const,
        sessionsLeft: 0,
        monthsAway: [],
        namesLeft: false,
        linesLeft: [],
      };
      expect(formatErased(asked)).toContain(`carol is to be erased on ${day}. Until then`);
      // The year too in that year, which a moment leaves out: a day to act by is said whole.
      setMomentHere(Date.parse("2031-07-01T09:00:00.000Z"));
      expect(formatPersonLine(waits)).toContain(`to be erased on ${day})`);
      expect(formatErased(asked)).toContain(`carol is to be erased on ${day}. Until then`);
      setMomentHere(undefined);
    }
  });

  it("says an agent account by its handle too, that it is one, and that nobody signed in with it yet (ADR-0084)", () => {
    const mira = agentAccount({ login: "carol", managerId: null });
    expect(formatPersonLine({ ...mira, title: "Release engineer", invited: true }, "alice")).toBe(
      "carol @mira  Mira, Release engineer  (agent account, member, not signed in yet, reports to alice)",
    );
    expect(formatPersonLine(mira)).toBe("carol @mira  Mira  (agent account, member)");
  });

  it("calls an agent account by its handle where a line names who has a task, and a person by their login (ADR-0084)", () => {
    // A task with a person and an agent account at work on it reads as both: `@mira` is what
    // the command takes for the account wherever it takes a login.
    const mira = agentAccount({ login: "carol", managerId: null });
    expect(calledOf(carol)).toBe("carol");
    expect(calledOf(mira)).toBe("@mira");
    expect(calledOf({ login: "dave", handle: null })).toBe("dave");
    const shared = task({ owner: mira, workers: [alice, mira] });
    expect(formatTaskLine(shared)).toBe(
      "#7  ready  normal  Fix the parser  (owner @mira; workers alice, @mira)",
    );
    expect(formatTask(shared)).toContain(" · owner @mira · workers alice, @mira");
  });
});

describe("how an agent account stands, in a line", () => {
  const mira = {
    person: agentAccount({ managerId: null }),
    manager: null,
    supervised: true,
    state: null,
    runner: null,
  } as const;
  const SINCE = "2026-11-23T08:41:00.000Z";
  const HEARD = "2026-11-25T14:20:00.000Z";
  /** The two as the command prints them, where it knows no time zone. */
  const SINCE_SAID = "2026-11-23 08:41Z";
  const HEARD_SAID = "2026-11-25 14:20Z";
  const NOW = Date.parse("2026-11-25T14:20:30.000Z");
  const standing = (agent: RestAgent) => formatAgentState(agent, NOW);

  it("says of one its runner runs what it is at, in the words of its card (ADR-0332)", () => {
    const state = {
      state: "running",
      reason: "started",
      since: SINCE,
      reasonAt: SINCE,
      heardAt: HEARD,
      until: null,
    } as const;
    const none = { turn: null, subagents: null, lastAt: HEARD, turnEndedAt: null, endedAt: null };
    const at = (work: Partial<typeof none | NonNullable<RestAgent["work"]>>): RestAgent => ({
      ...mira,
      state,
      work: { ...none, ...work },
    });
    const runs = `; its runner runs since ${SINCE_SAID}, last heard from ${HEARD_SAID}`;
    const clock = (time: string) => `2026-11-25T${time}:00.000Z`;
    const said = (time: string) => `2026-11-25 ${time}Z`;
    const turn = { since: clock("13:57"), by: "board" };
    expect(standing(at({ turn }))).toBe(`at work since ${said("13:57")} (board)${runs}`);
    // Whose word began it, where that was no person's: another agent account's, or its own.
    for (const [by, words] of [
      ["person", "person"],
      ["agent", "another agent"],
      ["own", "its own wake"],
    ] as const) {
      expect(standing(at({ turn: { ...turn, by } }))).toBe(
        `at work since ${said("13:57")} (${words})${runs}`,
      );
    }
    const both = at({
      turn,
      subagents: { count: 2, since: clock("14:02") },
      lastAt: clock("14:05"),
    });
    expect(standing(both)).toBe(
      `at work since ${said("13:57")} (board), 2 sub-agents, last active ${said("14:05")}${runs}`,
    );
    const after = at({
      subagents: { count: 1, since: clock("14:02") },
      turnEndedAt: clock("14:03"),
    });
    expect(standing(after)).toBe(
      `at work: 1 sub-agent since ${said("14:02")}, its turn ended ${said("14:03")}${runs}`,
    );
    const free = at({ endedAt: clock("14:10"), turnEndedAt: clock("14:03") });
    expect(standing(free)).toBe(`free since ${said("14:10")}${runs}`);
    expect(standing(at({}))).toBe(`free${runs}`);
    // The last of its work ended a moment ago: free at once, as its badge on the pages says.
    expect(standing(at({ endedAt: HEARD }))).toBe(`free, just finished${runs}`);
    // Among others an account says the word alone, before the rest of its line.
    const line = (agent: RestAgent) => formatAgentLine(agent, true);
    expect(line(both)).toContain("  at work  (signs in as ");
    expect(line(after)).toContain("  at work  (");
    expect(line(free)).toContain("  free  (");
    expect(line(at({ endedAt: HEARD }))).toContain("  free  (");
    expect(line({ ...mira, state: { ...state, state: "stopped" } })).toContain("  stopped  (");
    expect(line(mira)).toContain("  no runner yet  (");
    // One this console is to run has no runner for anybody to connect.
    const place = { works: "cloud", runner: "console", session: null } as const;
    expect(line({ ...mira, place })).toContain("  being set up  (");
    expect(standing({ ...mira, place })).toMatch(/^being set up in its product's cloud: /);
    const out = { ...both, person: { ...both.person, status: "deactivated" as const } };
    expect(line(out)).not.toContain("at work");
    // By itself, its line says who it is, and its state has a line of its own.
    expect(formatAgentLine(both)).not.toContain("at work");
  });

  it("says since when the state stands, and the reason apart from it with its own moment", () => {
    // A reason said later, under a state that stayed: its moment is its own, and the moment
    // after `since` stays the state's.
    expect(
      standing({
        ...mira,
        state: {
          state: "running",
          reason: "reset",
          since: SINCE,
          reasonAt: "2026-11-25T14:12:00.000Z",
          heardAt: HEARD,
          until: null,
        },
      }),
    ).toBe(
      `running since ${SINCE_SAID}; why: reset, said 2026-11-25 14:12Z; its runner was last heard from ${HEARD_SAID}`,
    );
  });

  it("says that an agent's work was cut and its runner goes on with it later (ADR-0321)", () => {
    expect(
      standing({
        ...mira,
        state: {
          state: "running",
          reason: "was_cut",
          since: SINCE,
          reasonAt: "2026-11-25T14:12:00.000Z",
          heardAt: HEARD,
          until: "2026-11-25T14:27:00.000Z",
        },
      }),
    ).toBe(
      `interrupted since 2026-11-25 14:12Z, until 2026-11-25 14:27Z; why: its work was cut, and its runner goes on with it by itself; its runner was last heard from ${HEARD_SAID}`,
    );
  });

  it("says a reason that came with its state, or that the console keeps no moment for, with none", () => {
    // With the state, a few seconds apart by two machines' clocks: one moment, the state's.
    expect(
      standing({
        ...mira,
        state: {
          state: "failed",
          reason: "usage_limit",
          since: SINCE,
          reasonAt: "2026-11-23T08:41:03.000Z",
          heardAt: null,
          until: "2026-11-23T13:00:00.000Z",
        },
      }),
    ).toBe(`failed since ${SINCE_SAID}, until 2026-11-23 13:00Z; why: usage limit`);
    // One it keeps no moment for: never the state's moment as the reason's.
    const running = { state: "running", since: SINCE, reasonAt: null, until: null } as const;
    expect(standing({ ...mira, state: { ...running, reason: "reset", heardAt: HEARD } })).toBe(
      `running since ${SINCE_SAID}; why: reset; its runner was last heard from ${HEARD_SAID}`,
    );
    expect(standing({ ...mira, state: { ...running, reason: null, heardAt: null } })).toBe(
      `running since ${SINCE_SAID}`,
    );
    expect(standing(mira)).toBe("no runner has been heard from yet");
  });

  it("says which window a usage limit stands in, where its product said which (ADR-0232)", () => {
    const until = "2026-11-23T13:00:00.000Z";
    const limited = {
      state: "failed",
      reason: "usage_limit",
      since: SINCE,
      reasonAt: null,
      heardAt: null,
      until,
    } as const;
    const at = "2026-11-23T08:40:58.000Z";
    const usage = [
      { name: "5-hour", used: 1, resetsAt: until, at },
      { name: "weekly", used: 0.64, resetsAt: "2026-11-27T05:00:00.000Z", at },
    ];
    expect(standing({ ...mira, state: limited, usage })).toBe(
      `failed since ${SINCE_SAID}, until 2026-11-23 13:00Z; why: usage limit, in its 5-hour window`,
    );
    // The week's: the account is back in days, not hours.
    expect(
      standing({
        ...mira,
        state: { ...limited, until: "2026-11-27T05:00:00.000Z" },
        usage: [
          { name: "5-hour", used: 0.2, resetsAt: "2026-11-23T18:00:00.000Z", at },
          { name: "weekly", used: 1, resetsAt: "2026-11-27T05:00:00.000Z", at },
        ],
      }),
    ).toBe(
      `failed since ${SINCE_SAID}, until 2026-11-27 05:00Z; why: usage limit, in its weekly window`,
    );
    // A product that said nothing of its windows: nothing is guessed.
    expect(standing({ ...mira, state: limited })).toBe(
      `failed since ${SINCE_SAID}, until 2026-11-23 13:00Z; why: usage limit`,
    );
    // Another reason names no window, whatever the usage says.
    expect(standing({ ...mira, state: { ...limited, reason: "crashed" }, usage })).toBe(
      `failed since ${SINCE_SAID}, until 2026-11-23 13:00Z; why: crashed`,
    );
  });
});

// A command that writes answers with what its caller did not have (ADR-0218): the head of the
// task, and never what the caller typed.
describe("what a command that wrote on a task answers", () => {
  const PAGE = "https://console.test/projects/web/tasks/7";
  const PARENT = "0199c4d8-0000-7000-8000-000000000011";
  const planned = task({
    body: "A long body that the caller typed.",
    parentId: PARENT,
    category: { key: "engineering", name: "Engineering", color: "blue" },
    dueOn: "2026-11-20",
    agent: AGENT,
  });

  it("is the head of the task, as console task <n> begins, without its body", () => {
    expect(formatTaskHead(planned, PAGE)).toBe(
      [
        "#7 Fix the parser",
        "ready, category engineering, due 2026-11-20 · owner alice · no workers",
        `page: ${PAGE}`,
        `part of: ${PARENT}`,
      ].join("\n"),
    );
    // The same lines the whole task begins with.
    const whole = formatTask(planned, { page: PAGE }).split("\n");
    expect(formatTaskHead(planned, PAGE).split("\n")).toEqual(whole.slice(0, 4));
    expect(formatTaskHead(task())).toBe("#7 Fix the parser\nready · owner alice · no workers");
  });

  it("begins with the number for a task written, and names the fields sent for one changed", () => {
    expect(formatTaskWritten(planned, PAGE)).toBe(
      [
        "Task #7 written: Fix the parser",
        "ready, category engineering, due 2026-11-20 · owner alice · no workers",
        `page: ${PAGE}`,
        `part of: ${PARENT}`,
      ].join("\n"),
    );
    expect(formatTaskNumbered(planned)).toBe("Task #7 written: Fix the parser");
    expect(formatTaskChanged(planned, ["state", "due"], PAGE)).toBe(
      `Changed on #7: state, due.\n${formatTaskHead(planned, PAGE)}`,
    );
    for (const said of [
      formatTaskWritten(planned, PAGE),
      formatTaskChanged(planned, ["body"], PAGE),
    ]) {
      expect(said).not.toContain("A long body");
    }
  });

  it("leaves a body out of the whole task where asked, with a line that says how it is read", () => {
    const text = formatTask(planned, { comments: [], page: PAGE, body: "left out" });
    expect(text).not.toContain("A long body");
    expect(text).toContain(
      "\nbody: as this command wrote it, left out here; console task 7 prints it\n\nno comments",
    );
    // A task without a body has nothing left out, and says nothing of it.
    expect(formatTask(task(), { comments: [], page: PAGE, body: "left out" })).not.toContain(
      "body:",
    );
  });

  it("says a comment in one line, with the names of the files put in it and none of its words", () => {
    const said = restCommentSchema.parse({
      id: "0199c4d8-0000-7000-8000-000000000070",
      taskId: planned.id,
      author: alice,
      agent: null,
      body: "Done; see the two shots.",
      files: ["a.png", "b.webp"].map((name, at) => ({
        id: `0199c4d8-0000-7000-8000-00000000008${at}`,
        file: { name, size: 4, contentType: "image/png", sha256: "cd".repeat(32) },
      })),
      createdAt: "2026-11-06T08:00:00.000Z",
    });
    expect(formatCommented(planned, said)).toBe(
      "Commented on #7 Fix the parser, with a.png, b.webp.",
    );
    expect(formatCommented(planned, { ...said, files: [] })).toBe(
      "Commented on #7 Fix the parser.",
    );
  });

  it("says once whom a comment names, by what each goes by, and a few of the words that name nobody (ADR-0338)", () => {
    const { id, login, name } = alice;
    const mention = { id, login, name, handle: null, at: [0] };
    expect(formatCalls([], [])).toBe("");
    expect(
      formatCalls(
        [
          { ...mention, as: "alice" },
          { ...mention, as: "Alice Example" },
          { ...mention, login: "acme-mira", handle: "mira", as: "mira" },
        ],
        [],
      ),
    ).toBe("\nIt names alice, @mira, who are told, unless they turned that off.");
    const lines = formatCalls(
      [],
      Array.from({ length: 7 }, (_, at) => ({
        word: `w${at}`,
        near: [],
        why: ["nobody"] as const,
      })),
    ).split("\n");
    // A line each for five, and the rest counted: hostile words fill no screen.
    expect(lines).toHaveLength(7);
    expect(lines[6]).toBe("2 more words after an @ tell nobody either.");
    // One reason as it is, and of several there may be each.
    for (const [why, said] of [
      [["nobody"], "nobody who may work in the project is called so"],
      [["nobody", "several"], "nobody who may work in the project is called so, or several are"],
      [
        ["nobody", "several", "past", "otherwise"],
        "nobody who may work in the project is called so, several are, it is past the 50 a comment keeps, or this console, of another version than the command, reads no call there: put a space on each side of it",
      ],
      [
        ["several", "past"],
        "several who may work in the project are called so, or it is past the 50 a comment keeps",
      ],
    ] as const) {
      expect(formatCalls([], [{ word: "bob", why, near: ["bob"] }])).toBe(
        `\n@bob tells nobody: ${said}. Near it: bob`,
      );
    }
    // Whom a comment names past what it keeps is said as well, on one line, and none of it more.
    const left = (length: number) =>
      formatCalls(
        [],
        [],
        Array.from({ length }, (_, at) => ({ ...mention, login: `m${at}` })),
      );
    expect(left(1)).toBe(
      "\nIt names 1 more after the 50 a comment keeps, who is told nothing: m0.",
    );
    expect(left(7)).toBe(
      "\nIt names 7 more after the 50 a comment keeps, who are told nothing: m0, m1, m2, m3, m4 and 2 more.",
    );
  });
});

// The same of a goal, a project and a decision (ADR-0218): the fields sent or where the thing
// stands now, and its head; never a body, a description, a note or what followed, which the
// caller has just typed or did not ask to read.
describe("a task in brief (ADR-0218)", () => {
  const PAGE = "https://console.test/projects/web/tasks/7";
  const long = (length: number) => "word ".repeat(length / 5);
  /** As much as a task may carry of itself, beside the people on it. */
  const laden = {
    title: long(MAX_TITLE_LENGTH).trim(),
    parentId: idOf(11),
    category: ENGINEERING,
    goalId: idOf(30),
    dueOn: "2026-10-24",
    startedAt: WHEN,
  };
  const ended = aRunBrief({
    status: "finished",
    endedAt: WHEN,
    summary: long(MAX_SUMMARY_LENGTH),
    waitingFor: idOf(20),
  });
  const brief = (over: Partial<TaskBrief> = {}): TaskBrief => ({
    waiting: [],
    run: undefined,
    comments: [],
    page: PAGE,
    whole: "console task 7",
    ...over,
  });

  it("stays within its bound with a title, questions, a summary and a discussion as long as each may be", () => {
    const text = formatTaskBrief(
      task({
        ...laden,
        body: long(MAX_BODY_LENGTH),
        workers: [alice, BOB],
        startsOn: "2026-10-01",
        doneAt: WHEN,
        openDecisions: 12,
      }),
      brief({
        waiting: Array.from({ length: 12 }, (_, at) =>
          decision({ id: idOf(300 + at), question: long(MAX_QUESTION_LENGTH), decider: BOB }),
        ),
        run: ended,
        comments: Array.from({ length: 200 }, () => aComment({ body: long(MAX_BODY_LENGTH) })),
      }),
    );
    expect(text.length).toBeLessThanOrEqual(TASK_BRIEF_AT_MOST);
    expect(text).toContain("\ndecisions waiting: 12\n");
    expect(text).toContain("\n  ... 9 more\n");
    expect(text).toContain("\ncomments: 200, the last by bob at ");
    expect(text.split("\n").length).toBeLessThanOrEqual(15);
  });

  /**
   * As many on it as may be: every worker a task takes, every decider each of the decisions
   * named is for, the owner, the reviewer, whoever ran it and whoever wrote last.
   */
  const crowded = (login: (at: number) => string, agent: string, whole = "console task 7") => {
    const called = (at: number) => person({ id: idOf(500 + at), login: login(at) });
    return formatTaskBrief(
      task({
        ...laden,
        owner: called(90),
        reviewer: called(91),
        workers: Array.from({ length: MAX_WORKERS }, (_, at) => called(at)),
        openDecisions: 3,
      }),
      brief({
        waiting: Array.from({ length: 3 }, (_, at) =>
          decision({
            id: idOf(400 + at),
            question: long(MAX_QUESTION_LENGTH),
            raisedBy: called(80 + at),
            decider: called(30),
            deciders: Array.from({ length: MAX_DECIDERS }, (_, one) => called(30 + one)),
            run: { id: idOf(40), agent },
          }),
        ),
        run: { ...ended, person: called(92), agent },
        comments: [aComment({ author: called(93) })],
        whole,
      }),
    );
  };

  it("names the first few of a line's people and counts the rest, cuts what is still past its bound, and keeps the line that reads it whole", () => {
    // Each called by a login as long as one may be, and that line carries an account as long.
    const whole = `console task 7 --account ${"a".repeat(MAX_LOGIN_LENGTH)}`;
    const text = crowded(
      (at) => `${String(at).padStart(2, "0")}${"x".repeat(MAX_LOGIN_LENGTH - 2)}`,
      "a".repeat(MAX_AGENT_LENGTH),
      whole,
    );
    expect(text.length).toBeLessThanOrEqual(TASK_BRIEF_AT_MOST);
    expect(text).toContain(" and 17 more");
    expect(text).toMatch(/\n\.\.\. cut here: \d+ characters more\n/);
    expect(text.endsWith(`\nIts body and its latest comments: ${whole}`)).toBe(true);
  });

  it("cuts nothing of as many people with logins of an ordinary length", () => {
    const text = crowded((at) => `member-${at}@a-company.example`, "Claude Code");
    expect(text.length).toBeLessThanOrEqual(TASK_BRIEF_AT_MOST);
    expect(text).toContain(
      "workers member-0@a-company.example, member-1@a-company.example, member-2@a-company.example and 17 more · reviewer member-91@a-company.example\n",
    );
    expect(text).toContain(
      ", for member-30@a-company.example, member-31@a-company.example, member-32@a-company.example and 7 more, at ",
    );
    expect(text).not.toContain("cut here");
  });

  it("cuts a question between two characters, never within one that takes two", () => {
    const question = `${"a".repeat(118)}${String.fromCodePoint(0x1f600)}${"b".repeat(40)}`;
    const text = formatTaskBrief(task(), brief({ waiting: [decision({ question })] }));
    expect(text.isWellFormed()).toBe(true);
    expect(text).toContain(`  ${"a".repeat(118)}…  (asked by`);
  });
});

describe("what a command that wrote on a goal, a project or a decision answers", () => {
  it("names the fields sent on a goal, then its head as console goal <id> begins, without its body", () => {
    const set = goal({
      body: "A long body that the caller typed.",
      state: "active",
      dueOn: "2026-11-20",
      taskCounts: { idea: 1, ready: 0, in_progress: 1, in_review: 0, done: 2, dropped: 0 },
      agent: null,
    });
    expect(formatGoalHead(set)).toBe(
      [
        `goal ${set.id}: Ship v1`,
        "state: active  category: none  starts: none  due: 2026-11-20  set by: alice",
        "progress: 2/4 done, 1 in progress",
      ].join("\n"),
    );
    expect(formatGoal(set).startsWith(`${formatGoalHead(set)}\n\nA long body`)).toBe(true);
    expect(formatGoalChanged(set, ["state", "due"])).toBe(
      `Changed on goal ${set.id}: state, due.\n${formatGoalHead(set)}`,
    );
    expect(formatGoalChanged(set, ["body"])).not.toContain("A long body");
  });

  it("names the fields sent on a project, then its head as console project <key> begins, without its description", () => {
    const ops = aProject({
      key: "ops",
      name: "Operations",
      description: "A long description that the caller typed.",
      color: "teal",
      symbol: "OP",
    });
    expect(formatProjectHead(ops)).toBe(
      [
        "project ops: Operations",
        "visibility: private  role: owner  skills: the organization's",
        "color: teal  symbol: OP  glyph: none  image: none",
        "pack token: none",
      ].join("\n"),
    );
    expect(formatProject(ops)).toBe(
      `${formatProjectHead(ops)}\n\nA long description that the caller typed.`,
    );
    expect(formatProjectChanged(ops, ["name", "description"])).toBe(
      `Changed on project ops: name, description.\n${formatProjectHead(ops)}`,
    );
    expect(formatProjectChanged(ops, ["description"])).not.toContain("A long description");
  });

  it("says where a decision stands after a write: its head, its answer without the note, and who wrote what followed", () => {
    const PAGE = "https://console.test/projects/web/decisions/0199c4d8-0000-7000-8000-000000000020";
    const waiting = decision({ body: "A long body that the asker typed." });
    expect(formatDecisionStands(waiting, { page: PAGE })).toBe(
      [
        `decision ${waiting.id}: Which?`,
        `asked by ${AGENT} for alice, at 2026-11-06 08:00Z`,
        `page: ${PAGE}`,
        "waits for alice.",
      ].join("\n"),
    );
    const answered = decision({
      body: "A long body that the asker typed.",
      answer: {
        option: "2",
        note: "Said in chat on the 26th, typed by the caller.",
        by: alice,
        at: "2026-11-06T09:00:00.000Z",
        agent: AGENT,
      },
      outcome: "What followed, typed by the caller.",
      outcomeBy: alice,
      outcomeAgent: null,
      outcomeAt: "2026-11-06T10:00:00.000Z",
    });
    const stands = formatDecisionStands(answered);
    expect(stands).toBe(
      [
        `decision ${answered.id}: Which?`,
        `asked by ${AGENT} for alice, at 2026-11-06 08:00Z`,
        `Answered: 2) That, by alice through ${AGENT} at 2026-11-06 09:00Z`,
        "what followed: written by alice at 2026-11-06 10:00Z",
      ].join("\n"),
    );
    // The same first lines as the decision whole, and none of what was typed.
    expect(formatDecision(answered).startsWith(stands.split("\n").slice(0, 2).join("\n"))).toBe(
      true,
    );
    for (const typed of ["A long body", "Said in chat", "What followed, typed", "options:"]) {
      expect(stands).not.toContain(typed);
    }
  });
});

describe("a review that waits on a decision (ADR-0255)", () => {
  const project = aProjectRef();

  it("says on the plate that a task with a decision waiting is judged after its answer, only where there is one", () => {
    const waiting = task({ number: 9, state: "in_review", openDecisions: 1 });
    const plain = task({ state: "in_review" });
    const plateOf = (...tasks: RestTask[]) =>
      formatWork(
        {
          tasks: [],
          closed: [],
          reviews: tasks.map((one) => ({ project, task: one })),
          decisions: [],
        },
        { today: "2026-11-07" },
      );
    const plate = plateOf(plain, waiting);
    expect(plate).toContain(
      "up for your verdict, given with console task pass or console task back; one with a decision waiting, after its answer:\n",
    );
    expect(plate).toContain("  web #9  1 decision waiting  Fix the parser");
    // Where no review waits on one, the line is as before.
    expect(plateOf(plain)).toContain(
      "up for your verdict, given with console task pass or console task back:\n",
    );
  });

  it("says of each task of a plate who is at it, every decision that waits on it, who judges it and whether it is late", () => {
    const project = aProjectRef();
    const bob = person({ id: "0199c4d8-0000-7000-8000-000000000002", login: "bob" });
    const at = (person: typeof alice, waitingFor: string | null) => ({
      id: "0199c4d8-0000-7000-8000-000000000090",
      taskId: task().id,
      agent: AGENT,
      person,
      startedAt: MADE.createdAt,
      lastHeardAt: MADE.createdAt,
      waitingFor,
    });
    const lineOf = (
      over: Parameters<typeof task>[0],
      runs?: Parameters<typeof formatWork>[0]["runs"],
      today = "2026-11-07",
    ) =>
      formatWork(
        {
          tasks: [{ project, task: task({ priority: "normal", ...over }) }],
          closed: [],
          reviews: [],
          decisions: [],
          ...(runs === undefined ? {} : { runs }),
        },
        { today, login: "alice" },
      ).split("\n")[3];
    // The one the reader's run waits for is said with it, and every other is counted.
    const held = [at(alice, "0199c4d8-0000-7000-8000-000000000050")];
    expect(lineOf({ state: "in_progress", openDecisions: 1 }, held)).toBe(
      "  web #7  in_progress, your run waits for a decision  Fix the parser",
    );
    expect(lineOf({ state: "in_progress", openDecisions: 3 }, held)).toBe(
      "  web #7  in_progress, your run waits for a decision, 2 other decisions waiting  Fix the parser",
    );
    expect(lineOf({ state: "in_progress", openDecisions: 1 }, [at(bob, null)])).toBe(
      "  web #7  in_progress, bob's run is open, 1 decision waiting  Fix the parser",
    );
    expect(lineOf({ state: "in_progress" }, [])).toBe(
      "  web #7  in_progress, no run  Fix the parser",
    );
    // An older console says how many runs are open, and not whose.
    expect(lineOf({ state: "in_progress", openRuns: 2 })).toBe(
      "  web #7  in_progress, 2 runs open  Fix the parser",
    );
    // Another member judges it: whose word it waits for.
    expect(lineOf({ state: "in_review", owner: alice, reviewer: bob }, [])).toBe(
      "  web #7  in_review, bob judges  Fix the parser",
    );
    // Due today is not late; the day after it is.
    expect(lineOf({ dueOn: "2026-11-07" }, [])).toContain(", due 2026-11-07  Fix");
    expect(lineOf({ dueOn: "2026-11-07" }, [], "2026-11-08")).toContain(
      ", due 2026-11-07 and late  Fix",
    );
  });

  it("lists a task that is up for the reader's verdict once, among those alone", () => {
    const one = { project: aProjectRef(), task: task({ state: "in_review" }) };
    const plate = formatWork(
      { tasks: [one], closed: [], reviews: [one], decisions: [], runs: [] },
      { today: "2026-11-07", login: "alice" },
    );
    expect(plate.split("#7")).toHaveLength(2);
    expect(plate).toContain("No open task is yours to work on.");
  });

  it("says after a verdict that a decision about the task still waits, with the line that names it", () => {
    const read = "console task 7 --brief --project web";
    const done = task({ state: "done", openDecisions: 1 });
    expect(formatVerdict({ task: done, comment: null }, "pass", read)).toBe(
      `Passed #7 Fix the parser: it is done now.\n1 decision about it still waits for an answer: ${read}`,
    );
    const back = task({ state: "ready", openDecisions: 2 });
    expect(formatVerdict({ task: back, comment: null }, "back", read)).toBe(
      `Sent back #7 Fix the parser: it is ready now.\n2 decisions about it still wait for an answer: ${read}`,
    );
    // Nothing more is said where none waits.
    expect(formatVerdict({ task: task({ state: "done" }), comment: null }, "pass", read)).toBe(
      "Passed #7 Fix the parser: it is done now.",
    );
  });
});

describe("what outsiders wrote to an account in a day, in the line of its source (ADR-0354)", () => {
  const source = { name: "slack", state: "connected", since: "2026-11-20T08:32:00.000Z" };
  const day = "2026-11-20T00:00:00.000Z";
  it("says how many messages in how many wakes, what was left and waits, and who wrote most", () => {
    const outside = {
      day,
      messages: 212,
      wakes: 9,
      left: 30,
      waiting: 4,
      most: [
        { writer: "U0GUEST", messages: 150 },
        { writer: "U0EXT", messages: 40 },
      ],
    };
    const said = formatWakeSource({ ...source, outside });
    expect(said.startsWith(`${formatWakeSource(source)}; outside the console since `)).toBe(true);
    expect(said).toContain(
      ": 212 messages in 9 wakes, 30 left by its word, 4 waiting to be handed over, most from U0GUEST 150, U0EXT 40",
    );
    expect(formatOutside(outside)).toBe(said.slice(formatWakeSource(source).length + 2));
    // A quiet day is said in a few words, and one message as one.
    expect(formatOutside({ day, messages: 1, wakes: 1, left: 0, waiting: 0, most: [] })).toMatch(
      /: 1 message in 1 wake$/,
    );
    expect(formatOutside({ day, messages: 0, wakes: 0, left: 0, waiting: 0, most: [] })).toMatch(
      /: 0 messages in 0 wakes$/,
    );
  });

  it("says an account's word of a writer in a line, and a way of taking one it does not know as it came", () => {
    const at = "2026-11-20T09:00:00.000Z";
    expect(formatWriterLine({ source: "slack", writer: "U0GUEST", how: "now", at })).toMatch(
      /^slack:U0GUEST {2}wakes you at once, since /,
    );
    expect(formatWriterLine({ source: "discord", writer: "6000", how: "later", at })).toMatch(
      /^discord:6000 {2}later, since /,
    );
  });
});

describe("a wake source's gathering, in the line of its source (ADR-0216)", () => {
  const source = { name: "slack", state: "connected", since: "2026-11-20T08:32:00.000Z" };
  it("says whether it runs, how many conversations wait and could not be read, whoever kept them from it, and when it last gathered", () => {
    const said = formatWakeSource({
      ...source,
      gathering: { token: true, waiting: 2, refused: 1, at: "2026-11-20T09:00:00.000Z" },
    });
    expect(said.startsWith(formatWakeSource(source))).toBe(true);
    expect(said).toContain(
      ", gathers what is said in its conversations: 2 conversations waiting to be read, 1 conversation that could not be read, last gathered ",
    );
    expect(
      formatWakeSource({
        ...source,
        gathering: { token: true, waiting: 1, refused: 0, at: null },
      }),
    ).toBe(
      `${formatWakeSource(source)}, gathers what is said in its conversations: 1 conversation waiting to be read, nothing gathered yet`,
    );
  });

  it("says that nothing is gathered where the account keeps no token of its member, and nothing where the runner said nothing", () => {
    expect(
      formatWakeSource({
        ...source,
        gathering: { token: false, waiting: 0, refused: 0, at: null },
      }),
    ).toBe(
      `${formatWakeSource(source)}, gathers nothing: its store keeps no token of its member to read a conversation with (the account keeps one itself: console secret slack.user_token --set, as the skill running-an-agent says)`,
    );
    // A source the package does not ship keeps its token under a name of its own, which the
    // command does not know: the line says what is missing, and names no secret.
    const other = { ...source, name: "constructor" };
    expect(
      formatWakeSource({
        ...other,
        gathering: { token: false, waiting: 0, refused: 0, at: null },
      }),
    ).toBe(
      `${formatWakeSource(other)}, gathers nothing: its store keeps no token of its member to read a conversation with`,
    );
    expect(formatWakeSource(source)).not.toContain("gather");
  });

  it("asks no token of an account whose source reads with the one it listens with", () => {
    const bot = { ...source, name: "discord" };
    expect(
      formatWakeSource({
        ...bot,
        gathering: { token: false, waiting: 0, refused: 0, at: null },
      }),
    ).toBe(
      `${formatWakeSource(bot)}, gathers nothing yet: its runner says how it gathers within two minutes of connecting`,
    );
  });
});

describe("where an agent account listens, a line each (ADR-0323)", () => {
  const row = (source: string, place: string, off = false) => ({ source, place, off, at: WHEN });
  const said = (line: string) => line.replace(/, since .*$/, "");

  it("names a thread followed or let go, and a conversation followed or left out", () => {
    expect(said(formatListenLine(row("slack", "C0OPS:1762800000.000100")))).toBe(
      "slack:C0OPS:1762800000.000100  the thread followed",
    );
    expect(said(formatListenLine(row("slack", "C0OPS:1762800000.000100", true)))).toBe(
      "slack:C0OPS:1762800000.000100  the thread let go",
    );
    expect(said(formatListenLine(row("slack", "C0OPS")))).toBe(
      "slack:C0OPS  the conversation followed",
    );
    expect(said(formatListenLine(row("slack", "C0OPS", true)))).toBe(
      "slack:C0OPS  left out of what is gathered",
    );
  });

  it("names a row of Discord with no colon as what it may be, a channel or a thread named by its own id", () => {
    // The command takes a thread by its own id as it takes a channel, and the console keeps
    // the name alone: the line says both, as the command's own answer does.
    expect(said(formatListenLine(row("discord", "1122334455667788990")))).toBe(
      "discord:1122334455667788990  the conversation or thread followed",
    );
    expect(said(formatListenLine(row("discord", "1122334455667788990", true)))).toBe(
      "discord:1122334455667788990  left out of what is gathered, or the thread let go",
    );
    expect(
      said(formatListenLine(row("discord", "1122334455667788990:1234567890123456789", true))),
    ).toBe("discord:1122334455667788990:1234567890123456789  the thread let go");
  });
});

describe("an agent account's conversation, in a line (ADR-0270)", () => {
  const conversation = {
    since: "2031-03-03T09:00:00.000Z",
    from: "begun",
    sessions: 1,
  } as const;

  it("says the context the console answers of its last counted turn, whatever the runner's clock says beside the console's", () => {
    // The turn's moment is its runner's, ten minutes behind here: it ended a turn of this
    // conversation "before" the console says the conversation began.
    expect(
      formatConversation({
        ...conversation,
        last: { at: "2031-03-03T08:55:00.000Z", read: 512_331, context: 43_093 },
      }),
    ).toBe(
      "context 43,093 tokens at its last counted turn, done 2031-03-03 08:55Z; began 2031-03-03 09:00Z",
    );
  });

  it("says that no turn of it has a count where the console answers no context: none counted, or the last of a conversation before", () => {
    const none = "began 2031-03-03 09:00Z; no turn of it has a token count yet";
    // A runner ten minutes ahead ended the last turn of the conversation before "after" this
    // one began: the console answers no context of it.
    expect(
      formatConversation({
        ...conversation,
        last: { at: "2031-03-03T09:05:00.000Z", read: 512_331, context: null },
      }),
    ).toBe(none);
    expect(formatConversation({ ...conversation, last: null })).toBe(none);
  });
});

describe("what is said of a runner a login session keeps (ADR-0292)", () => {
  it("says nothing of a runner that outlives a login, that no service keeps, or that said nothing", () => {
    expect(formatKept(undefined, "mira")).toBeUndefined();
    expect(formatKept({ by: "launchd-daemon", login: false }, "mira")).toBeUndefined();
    expect(formatKept({ by: "systemd-user", login: false }, "mira")).toBeUndefined();
    expect(formatKept({ by: "systemd-user", login: null }, "mira")).toBeUndefined();
    expect(formatKept({ by: null, login: null }, "mira")).toBeUndefined();
  });

  it("says what ends a launch agent's runner, and the whole line that has it outlive a login", () => {
    expect(formatKept({ by: "launchd", login: true }, "mira")).toBe(
      "kept by: launchd, in a login of mira: a logout, or a restart of what draws the screen, ends the runner until mira logs in again. To outlive a login, in its desk: console agent setup --refresh --service launchd-daemon, then the line it prints, run once by an administrator of the machine.",
    );
  });

  it("says lingering for a unit of the account's own systemd, and what Windows leaves to the machine", () => {
    expect(formatKept({ by: "systemd-user", login: true }, "mira")).toBe(
      "kept by: systemd-user, in a login of mira: the end of the account's last session ends the runner, and it does not start with the machine. To outlive a login, an administrator of the machine runs once: sudo loginctl enable-linger mira",
    );
    expect(formatKept({ by: "task-scheduler", login: true }, "mira")).toBe(
      "kept by: task-scheduler, in a login of mira: logging off ends the runner until mira logs on again. No service of the command's outlives a logon on Windows: have the machine log the account on when it starts.",
    );
  });

  it("says a service of a console's own by its name, with no line of the command's", () => {
    expect(formatKept({ by: "own-keeper", login: true }, "mira")).toBe(
      "kept by: own-keeper, in a login of mira: the end of that login ends the runner.",
    );
  });
});

describe("a job of a runner, in a line (ADR-0295)", () => {
  const probe = {
    name: "probe",
    every: 5,
    command: "curl -fsS https://service.example/health",
    wake: "failure",
    ranAt: "2026-11-20T08:32:00.000Z",
    ended: "failed",
    code: 7,
    since: "2026-11-20T08:12:00.000Z",
    skipped: 0,
  };

  it("says how often it runs and what, how its last run ended, what it wakes for and since when that holds", () => {
    expect(formatRunnerJob(probe)).toBe(
      "probe: every 5 min, curl -fsS https://service.example/health; last ran 2026-11-20 08:32Z, failed (exit code 7); wakes for a failure, which holds since 2026-11-20 08:12Z",
    );
    expect(formatRunnerJob({ ...probe, ended: "ok", code: 0, since: null, skipped: 1 })).toBe(
      "probe: every 5 min, curl -fsS https://service.example/health; last ran 2026-11-20 08:32Z, ended well; wakes for a failure; 1 run skipped",
    );
    expect(
      formatRunnerJob({
        ...probe,
        wake: "output",
        ranAt: null,
        ended: null,
        code: null,
        since: null,
        skipped: 12,
      }),
    ).toBe(
      "probe: every 5 min, curl -fsS https://service.example/health; has not run yet; wakes for what it writes; 12 runs skipped",
    );
  });

  it("says each way a run ends, and a word of a newer runner as it came", () => {
    const ending = (over: Partial<Parameters<typeof formatRunnerJob>[0]>): string =>
      formatRunnerJob({ ...probe, since: null, ...over }).split("; ")[1] ?? "";
    expect(ending({ ended: "timeout", code: null })).toBe(
      "last ran 2026-11-20 08:32Z, ended at its timeout",
    );
    expect(ending({ ended: "unstarted", code: null })).toBe(
      "last ran 2026-11-20 08:32Z, its command could not be started",
    );
    // Ended by a signal: failed, with no exit code to say.
    expect(ending({ ended: "failed", code: null })).toBe("last ran 2026-11-20 08:32Z, failed");
    expect(ending({ ended: "paused" })).toBe("last ran 2026-11-20 08:32Z, paused");
    expect(formatRunnerJob({ ...probe, wake: "either", since: null })).toContain(
      "; wakes for a failure or what it writes",
    );
    expect(formatRunnerJob({ ...probe, wake: "always", since: null })).toContain(
      "; wakes for always",
    );
  });
});

describe("what is said of what a runner measured of its machine (ADR-0293, ADR-0298)", () => {
  const GB = 1024 ** 3;
  const MB = 1024 ** 2;
  const account = { processes: 41, memory: 3 * GB, cpu: 134, lasting: null };
  const machine = {
    cores: 8,
    cpu: 232,
    load: 2.31,
    memory: 16 * GB,
    free: 5.5 * GB,
    swap: 700 * MB,
  };
  const at = "2031-03-03T09:00:00.000Z";

  it("says nothing where the runner said nothing, or its system gives nothing of the account", () => {
    expect(formatLoad(undefined)).toEqual([]);
    expect(
      formatLoad({ at, account: { processes: null, memory: null, cpu: null, lasting: null } }),
    ).toEqual([]);
  });

  it("says the account's share on a line, its work in cores, with when it was measured, and nothing of the machine as a whole to whom it is not answered", () => {
    expect(formatLoad({ at, account })).toEqual([
      "on its machine: its OS account holds 41 processes, 3.0 GB of memory, CPU 1.3 cores (measured 2031-03-03 09:00Z)",
    ]);
    // Below one core, with two decimals: seven hundredths are not nothing.
    expect(formatLoad({ at, account: { ...account, cpu: 7 } })[0]).toContain("CPU 0.07 cores");
    expect(formatLoad({ at, account: { ...account, cpu: 0 } })[0]).toContain("CPU 0.00 cores");
    expect(formatLoad({ at, account: { ...account, processes: 1, cpu: null } })).toEqual([
      "on its machine: its OS account holds 1 process, 3.0 GB of memory (measured 2031-03-03 09:00Z)",
    ]);
  });

  it("names the processes that have run for more than a day outside its session, the largest, with how many more", () => {
    const lasting = {
      count: 3,
      memory: 1300 * MB,
      named: [
        { name: "node", memory: 800 * MB, days: 17 },
        { name: "chrome_crashpad", memory: 400 * MB, days: 1 },
      ],
    };
    expect(formatLoad({ at, account: { ...account, lasting } })[1]).toBe(
      "running for more than a day outside its session: 3 processes, 1.3 GB: node (800 MB, 17 days), chrome_crashpad (400 MB, 1 day), and 1 more",
    );
    // A page lists more of them than a line names: a line names five, and counts the rest.
    const many = {
      count: 9,
      memory: 2800 * MB,
      named: Array.from({ length: 8 }, (_, index) => ({
        name: `server-${index}`,
        memory: (500 - index * 50) * MB,
        days: 2,
      })),
    };
    expect(formatLoad({ at, account: { ...account, lasting: many } })[1]).toBe(
      "running for more than a day outside its session: 9 processes, 2.7 GB: server-0 (500 MB, 2 days), server-1 (450 MB, 2 days), server-2 (400 MB, 2 days), server-3 (350 MB, 2 days), server-4 (300 MB, 2 days), and 4 more",
    );
    // None that lasts is no line: the look found none.
    expect(
      formatLoad({ at, account: { ...account, lasting: { count: 0, memory: 0, named: [] } } }),
    ).toHaveLength(1);
  });

  it("says the machine as a whole on a line of its own where it is answered, what is in use of it, each figure its system gives", () => {
    expect(formatLoad({ at, account, machine })[1]).toBe(
      "its machine as a whole: CPU 2.3 of 8 cores, load 2.31, memory 10.5 GB of 16.0 GB in use, swap 700 MB in use",
    );
    // A system that says nothing of the account still says what the machine has.
    expect(
      formatLoad({
        at,
        account: { processes: null, memory: null, cpu: null, lasting: null },
        machine: { cores: 1, cpu: null, load: null, memory: 16 * GB, free: 5.5 * GB, swap: null },
      }),
    ).toEqual(["its machine as a whole: 1 core, memory 10.5 GB of 16.0 GB in use"]);
    expect(formatLoad({ at, account, machine: { ...machine, swap: 0 } })[1]).toBe(
      "its machine as a whole: CPU 2.3 of 8 cores, load 2.31, memory 10.5 GB of 16.0 GB in use, no swap in use",
    );
    // What is free to use nobody said: the memory there is, alone.
    expect(formatLoad({ at, account, machine: { ...machine, free: null, swap: null } })[1]).toBe(
      "its machine as a whole: CPU 2.3 of 8 cores, load 2.31, 16.0 GB of memory",
    );
  });
});
