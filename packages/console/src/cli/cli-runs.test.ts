import { describe, expect, it } from "vitest";
import { MAX_COMMENT_MENTIONS } from "../limits.js";
import { idOf } from "../testing/fixtures.js";
import { type CliIo, EXIT, savedName } from "./cli.js";
import { formatRulesChanged, formatRulesLeftOut } from "./format.js";
import {
  ANSWERED,
  BOB,
  COMMENT,
  DECISION,
  GOAL,
  ME,
  PERSON,
  PROJECT,
  RULES,
  RUN,
  TASK,
  WHEN,
  WHEN_SAID,
} from "./testing/board.js";
import {
  cliAt,
  fakeConsole,
  fileOf,
  IN,
  MISSING,
  memoryFiles,
  memoryStore,
  OPEN_RUNS,
  ORIGIN,
  one,
  pageOf,
  peopleOf,
  refusalOf,
  SIGNED_IN,
  UNBOUND,
} from "./testing/cli.js";

// A run on the board: taken, reported on, handed in, finished.

describe("the console command", () => {
  it("takes the token from the environment over what was kept, and answers JSON on demand", async () => {
    const { calls, cli } = fakeConsole({
      [`GET ${IN}/tasks?open=true&limit=50&offset=0`]: pageOf(TASK),
      [`GET ${IN}/tasks?open=true&limit=50&offset=0&brief=true`]: pageOf(TASK),
    });
    const h = await cli("tasks --json", {
      env: SIGNED_IN,
      store: memoryStore(one("https://other.test", "cns_t_kept")).store,
    });
    expect(JSON.parse(h.out())).toEqual({ more: false, items: [TASK], total: 1 });
    // --json is the console's own answer, whole; the words ask for the listing in the brief form.
    expect(calls[0]?.key).toBe(`GET ${IN}/tasks?open=true&limit=50&offset=0`);
    expect(new Headers(calls[0]?.init?.headers).get("authorization")).toBe("Bearer cns_t_secret");
    const words = await cli("tasks");
    expect(words.out()).toBe(
      "#7  ready  high  Fix the parser  (owner alice)\nOnly the open ones: --all lists those done or dropped too.\n",
    );
  });

  it("says the address of a task's page and of a decision's, made from the console's origin and asked of no console", async () => {
    const TASK_PAGE = "page: https://console.test/projects/web/tasks/7";
    const IN_PROJECT = `page: https://console.test/projects/web/decisions/${DECISION.id}`;
    const ITS_OWN = `page: https://console.test/decisions/${DECISION.id}`;
    const { calls, cli } = fakeConsole({
      [`GET ${IN}/tasks/7`]: { body: TASK },
      [`PATCH ${IN}/tasks/${TASK.id}`]: { body: TASK },
      [`GET ${IN}/decisions?task=${TASK.id}`]: pageOf(),
      [`GET ${IN}/runs?task=${TASK.id}&brief=true`]: pageOf(),
      [`GET ${IN}/tasks/${TASK.id}/comments`]: { body: { items: [] } },
      [`GET ${IN}/tasks/${TASK.id}/follow`]: { body: { on: true, usual: true, all: false } },
      [`POST ${IN}/runs`]: { status: 201, body: RUN },
      [`GET ${IN}/rules`]: { body: RULES },
      "GET /api/v1/me": { body: ME },
      [OPEN_RUNS]: pageOf(RUN),
      [`POST ${IN}/decisions`]: { status: 201, body: DECISION },
      [`GET ${IN}/decisions/${DECISION.id}`]: { body: DECISION },
      [`POST ${IN}/decisions/${DECISION.id}/answer`]: { body: ANSWERED },
      [`GET /api/v1/decisions/${DECISION.id}`]: {
        body: {
          mayAnswer: true,
          decision: DECISION,
          project: {
            key: "leave",
            name: "Leave",
            color: null,
            symbol: null,
            glyph: null,
            icon: null,
          },
        },
      },
    });
    // A task read, and a task changed: the address under where it stands, on a line of its own.
    const read = await cli("task 7");
    expect(read.out()).toContain(`\nready, high · owner alice · no workers\n${TASK_PAGE}\n`);
    const edited = await cli("task edit 7 --priority high");
    expect(edited.out()).toContain(`\n${TASK_PAGE}\n`);
    // A task taken says it once, in the task's own lines.
    const taken = await cli("take 7");
    expect(taken.out().split(TASK_PAGE)).toHaveLength(2);
    // A decision raised, read and answered in the project the command works in: the project's page.
    const asked = await cli("ask Which? --option a --option b --wait 0", {
      exit: EXIT.waiting,
    });
    expect(asked.out()).toContain(`: decision ${DECISION.id}\n${IN_PROJECT}\n`);
    const one = await cli(`decision ${DECISION.id}`);
    expect(one.out()).toContain(`\n${IN_PROJECT}\n`);
    const answered = await cli(`answer ${DECISION.id} --option 2`);
    expect(answered.out()).toContain(`\n${IN_PROJECT}\n`);
    // A decision reached wherever it is (ADR-0068), with no project named: its own address,
    // which whoever it reaches may open, in that project or not.
    const anywhere = await cli(`decision ${DECISION.id}`, { env: UNBOUND });
    expect(anywhere.out()).toContain(`\n${ITS_OWN}\n`);
    expect(anywhere.out()).not.toContain("/projects/");
    // --json is the console's own answer, as it was: no address is added to it.
    const json = await cli(`decision ${DECISION.id} --json`);
    expect(JSON.parse(json.out())).toEqual(DECISION);
    // Nothing was asked of the console for an address: no request names a page.
    expect(calls.some((call) => call.key.includes("/connect") || call.key.endsWith("/pages"))).toBe(
      false,
    );
  });

  it("reads the runs of a listing in the brief form: counted, and without their reports", async () => {
    const { reports: _reports, ...withoutReports } = RUN;
    const brief = { ...withoutReports, reportCount: 5 };
    const { cli } = fakeConsole({
      [`GET ${IN}/runs?limit=50&offset=0&brief=true`]: pageOf(brief),
    });
    const counted = await cli("runs");
    expect(counted.out()).toContain("(5 reports, 0 artifacts, last heard ");
  });

  /** What a take asks of the console, and a task nobody runs. */
  const TAKE = {
    [`GET ${IN}/tasks/7`]: { body: TASK },
    [`POST ${IN}/runs`]: { status: 201, body: RUN },
    [`GET ${IN}/rules`]: { body: RULES },
    "GET /api/v1/me": { body: ME },
    [`GET ${IN}/tasks/${TASK.id}/comments`]: { body: { items: [COMMENT] } },
    [`GET ${IN}/decisions?task=${TASK.id}`]: pageOf(),
    [`GET ${IN}/runs?task=${TASK.id}&brief=true`]: pageOf(),
    [OPEN_RUNS]: pageOf(RUN),
  };
  /** The mark of the rules a take printed. */
  const markOf = (out: string): string => /\nRules ([0-9a-f]{8}): /.exec(out)?.[1] ?? "none";

  it("takes a task by its number, says which run began, and prints the rules that hold", async () => {
    const { calls, cli } = fakeConsole(TAKE);
    const h = await cli("take 7");
    expect(h.out()).toContain('Your run on #7 began, as "Claude Code" for alice.\n');
    expect(h.out()).toContain("It fails on empty input.");
    // Nothing was open on the task, so nothing is said of a take-over; no other run of the
    // token is open in the project, so nothing of others. Nothing was decided about it and no
    // run was before this one, so nothing of either.
    expect(h.out()).not.toContain("is over now");
    expect(h.out()).not.toContain("Yours are open");
    expect(h.out()).not.toMatch(/decided|waits for|last run|run open/);
    // The rules come with the run, after the task, under a line that says what follows: what the
    // project adds first, then the console's, before what to do next (ADR-0119, ADR-0120).
    expect(h.out()).toMatch(/\nRules [0-9a-f]{8}: what this project adds, then the console's\. /);
    expect(h.out()).toMatch(
      /It fails on empty input\.[\s\S]*\nRules [\s\S]*Ask before pushing\.[\s\S]*Read these\.[\s\S]*Then, as it goes:/,
    );
    expect(h.out().split("\n").slice(0, 3).join("\n")).not.toContain("Rules ");
    // The discussion comes with the task, whole, each file with the command that reads it.
    expect(h.out()).toContain(`comments:\n1 · bob as Codex on the laptop, ${WHEN_SAID}\n`);
    expect(h.out()).toContain("    Which screen did you mean? See the picture.");
    expect(h.out()).toContain(`  file screen.png (2048 bytes): console file 7 screen.png`);
    const begun = () => calls.filter((call) => call.key === `POST ${IN}/runs`).at(-1)?.body;
    expect(begun()).toEqual({ taskId: TASK.id });
    await cli('take 7 --agent "Codex on the laptop"');
    expect(begun()).toEqual({ taskId: TASK.id, agent: "Codex on the laptop" });
  });

  it("prints what waits on the task and what was decided about it with what was said with the answer, and how the run before this one ended", async () => {
    // Whoever goes on with a task somebody began has read nothing first: a condition said with
    // an answer is met here, or it is not met.
    const ended = { ...RUN, id: idOf(22), status: "failed", endedAt: WHEN, person: BOB };
    const older = { ...ended, id: idOf(23), status: "finished" };
    const { cli } = fakeConsole({
      ...TAKE,
      [`GET ${IN}/decisions?task=${TASK.id}`]: pageOf(DECISION, { ...ANSWERED, id: idOf(31) }),
      // The run that has just begun is the first line's to say.
      [`GET ${IN}/runs?task=${TASK.id}&brief=true`]: pageOf(RUN, ended, older),
    });
    expect((await cli("take 7")).out()).toContain(
      [
        "\nIt fails on empty input.",
        "",
        `waits for alice since ${WHEN_SAID}, asked by Claude Code for alice: Keep the old behaviour? (console decision ${DECISION.id})`,
        `decided by bob: Keep the old behaviour? -> Change it, and says: Carefully. (console decision ${idOf(31)})`,
        `last run failed: Claude Code for bob, 0 reports, 0 artifacts (console run ${idOf(22)})`,
        "1 run before it: console runs --task 7",
        "",
        "comments:\n",
      ].join("\n"),
    );
    const asJson = JSON.parse((await cli("take 7 --json")).out());
    expect(asJson.decisions).toMatchObject([
      { id: DECISION.id },
      { answer: { note: "Carefully." } },
    ]);
  });

  it("names the file of a comment by its id where a run handed in a newer one of that name", async () => {
    const [file] = COMMENT.files;
    const { cli } = fakeConsole({
      ...TAKE,
      [`GET ${IN}/runs?task=${TASK.id}&brief=true`]: pageOf({
        ...RUN,
        artifacts: [
          { id: idOf(72), kind: "file", url: null, label: null, file: file?.file, createdAt: WHEN },
        ],
      }),
    });
    expect((await cli("take 7")).out()).toContain(
      `  file screen.png (2048 bytes): console file ${file?.id}\n`,
    );
  });

  it("takes a task by the mark its number is printed under", async () => {
    const { calls, cli } = fakeConsole({
      ...TAKE,
      [`GET ${IN}/decisions?task=${TASK.id}`]: pageOf(),
      [`GET ${IN}/tasks/${TASK.id}/follow`]: { body: { on: true, usual: true, all: false } },
      [`POST ${IN}/tasks/${TASK.id}/comments`]: { status: 201, body: COMMENT },
    });
    for (const line of [
      ["take", "#7"],
      ["task", "#7"],
      ["comment", "#7", "Done."],
    ]) {
      calls.length = 0;
      await cli(line);
      expect(calls[0]?.key, line.join(" ")).toBe(`GET ${IN}/tasks/7`);
    }
  });

  it("says by name what the task it took is part of and works towards", async () => {
    const parentId = idOf(11);
    const { cli } = fakeConsole({
      ...TAKE,
      [`GET ${IN}/tasks/7`]: { body: { ...TASK, parentId, goalId: GOAL.id } },
      [`GET ${IN}/tasks/${parentId}`]: { body: { ...TASK, id: parentId, number: 3 } },
      [`GET ${IN}/goals/${GOAL.id}`]: { body: GOAL },
    });
    const { out } = await cli("take 7");
    expect(out()).toContain(`\npart of: #3 Fix the parser\ngoal: ${GOAL.title}\n`);
    expect(out()).not.toContain(parentId);
  });

  it("ends a take with the commands of a run, the job's skill first, within the size they are held to (ADR-0176, ADR-0217)", async () => {
    const { calls, cli } = fakeConsole(TAKE);
    const h = await cli("take 7");
    // What to do next begins with the job's skill (ADR-0176): the one the task names, else
    // the one read that says whether the pack has skills for a job of this kind, and on at
    // once where it has none. The take reads nothing of the pack itself, and runs no search:
    // a search would name the nearest skill for a task that has none.
    expect(h.out()).toContain(
      "\nBegin with the job's skill: console skill <path> where the task names one, else the one for this kind of job, where console skills --kinds says the pack has any. Where none fits, go on.\nThen, as it goes:\n",
    );
    expect(calls.map((call) => call.key).filter((key) => key.includes("/skills"))).toEqual([]);
    // A run is worked from these closing lines (ADR-0217): the job's skill, the report, the
    // hand-in, the question, the comment and the finish, each with its command. Every take
    // prints them, a subagent's too, so they are held to a size, seven hundred characters
    // where the take names no place, which is never raised to fit: what serves one case is
    // the skill's to say.
    const closing = h.out().slice(h.out().indexOf("\nBegin with the job's skill: ") + 1);
    for (const command of [
      "console skill <path>",
      "console skills --kinds",
      'console report "<what you found or did>"',
      "console hand-in <https url | file path>",
      'console ask "<question>"',
      'console comment 7 "<markdown>"',
      'console finish --summary "<what was done, what is left>"',
    ]) {
      expect(closing, command).toContain(command);
    }
    expect(closing.trimEnd().split("\n")).toHaveLength(8);
    expect(closing.trimEnd().length).toBeLessThanOrEqual(700);
    // The finish is said as what it is for, the end the task describes, and never as how a
    // session closes (ADR-0246): told to "End with" it, a session that had done one round of
    // what a person asked finished its run, and the task went up for review while the person
    // went on shaping the work.
    expect(closing.trimEnd()).toMatch(
      /\n {2}console finish --summary "<what was done, what is left>" --task 7 {2}at the end the task describes\nWork a person shapes as it goes ends on their word, not when a request is done\.$/,
    );
    expect(closing).not.toContain("End with");
    // A take that named its project, as one in a desk does, names it in the two reads too:
    // without it a desk reads the organization's pack, which may be another than the project's.
    const elsewhere = await cli("take 7 --project web", { env: UNBOUND });
    expect(elsewhere.out()).toContain(
      "\nBegin with the job's skill: console skill <path> --project web where the task names one, else the one for this kind of job, where console skills --kinds --project web says the pack has any. Where none fits, go on.\n",
    );
  });

  it("leaves the rules out of a take that says the mark they were read under, and prints them under another", async () => {
    const { cli } = fakeConsole(TAKE);
    const mark = markOf((await cli("take 7")).out());
    // A later take of the session says the mark it holds: the rules are left out, and a line
    // stands in their place, directly after the run's ids and before the task, so that a take cut
    // at its head still shows it. Everything else of the take is as it was.
    const again = await cli(`take 7 --rules ${mark}`);
    expect(again.out()).toMatch(/^Your run on #7 began, .*\n/);
    expect(again.out()).toContain(`\n${formatRulesLeftOut(mark)}\n\n#7 Fix the parser\n`);
    expect(again.out().split("\n").slice(0, 3).join("\n")).toContain("left out");
    expect(again.out()).toContain("It fails on empty input.");
    expect(again.out()).not.toContain("Ask before pushing.");
    expect(again.out()).not.toContain("Read these.");
    // The job's skill is said at every take, the one that leaves the rules out among them:
    // the rule was read once in the session, and this task is another job.
    expect(again.out()).toContain(
      "\nBegin with the job's skill: console skill <path> where the task",
    );
    expect(again.out()).toContain("\nThen, as it goes:\n");
    // A mark that is not the rules' own, since they changed or it is of another project's: a
    // line that says so before the task, and the rules whole after it, under the mark they have.
    const stale = await cli("take 7 --rules 0a1b2c3d");
    expect(stale.out()).toContain(`\n${formatRulesChanged("0a1b2c3d")}\n\n#7 Fix the parser\n`);
    expect(stale.out().indexOf("It fails on empty input.")).toBeLessThan(
      stale.out().indexOf(`\nRules ${mark}: `),
    );
    expect(stale.out()).toContain("Ask before pushing.");
    expect(stale.out()).toContain("Read these.");
  });

  it("answers a take as JSON with the rules whole and their mark, whatever mark it was given", async () => {
    const { cli } = fakeConsole(TAKE);
    const mark = markOf((await cli("take 7")).out());
    const answer = {
      run: RUN,
      task: TASK,
      decisions: [],
      comments: [COMMENT],
      rules: { ...RULES, mark },
    };
    for (const args of ["take 7 --json", `take 7 --rules ${mark} --json`]) {
      const asJson = await cli(args);
      expect(JSON.parse(asJson.out()), args).toMatchObject(answer);
    }
    const whole = await cli("take 7 --json");
    expect(JSON.parse(whole.out())).toEqual(answer);
  });

  // A run open on the task is ended by no take unasked: the board cannot know whether its
  // agent still runs, and a fresh context told a number has read nothing of it.
  const ON_TASK = `GET ${IN}/runs?task=${TASK.id}&open=true&brief=true`;
  const busy = (open: unknown[], mine: unknown[]) =>
    fakeConsole({
      ...TAKE,
      [`GET ${IN}/tasks/7`]: { body: { ...TASK, state: "in_progress", openRuns: open.length } },
      [ON_TASK]: { body: { more: false, items: open } },
      [`GET ${IN}/runs?task=${TASK.id}&open=true&mine=true&brief=true`]: {
        body: { more: false, items: mine },
      },
      [`GET ${IN}/runs/${RUN.id}`]: { body: mine[0] },
      [`GET ${IN}/tasks/${TASK.id}/comments`]: { body: { items: [] } },
    });

  it("goes on with the run this sign-in began on the task in an earlier session, and begins none", async () => {
    // The task, the rules and the commands of a run as any take prints them, the run's own id,
    // and the decision it waits for.
    const waiting = { ...RUN, startedAt: "2026-10-08T09:00:00.000Z", waitingFor: DECISION.id };
    const { calls, cli } = busy([waiting], [waiting]);
    const goesOn = await cli("take 7");
    expect(calls.map((call) => call.key)).not.toContain(`POST ${IN}/runs`);
    expect(goesOn.out()).toMatch(
      new RegExp(
        `^Your run on #7 goes on: it was begun through this sign-in at 2026-10-08 09:00Z, as "Claude Code" for alice, and no other began\\. It waits for decision ${DECISION.id}: console decision ${DECISION.id} reads it\\.\\n`,
      ),
    );
    expect(goesOn.out()).toContain("Ask before pushing.");
    expect(goesOn.out()).toContain("\nThen, as it goes:\n");
    expect(goesOn.out()).not.toContain("is over now");
  });

  it("refuses a task another run is open on, with whose it is, since when and the line that takes it all the same, and ends that run with --over", async () => {
    const theirs = { ...RUN, person: BOB, agent: "Codex on the laptop" };
    const others = busy([theirs], []);
    await others.refuses(
      "take 7 --project web",
      `run.open: a run this sign-in did not begin is open on #7, and a take would end it:\n  ${RUN.id}  running  Codex on the laptop for bob  task #7  (0 reports, 0 artifacts, last heard ${WHEN_SAID}), begun ${WHEN_SAID}\nAnother member's agent may still be at it, which the board cannot tell.\nWithout a run, words and files go on the task as a comment: console comment 7 "<words>" [--attach <path>]\nTo end it and begin yours all the same: console take 7 --project web --over\n`,
      { exit: EXIT.failed },
    );
    expect(others.calls.map((call) => call.key)).not.toContain(`POST ${IN}/runs`);
    // The person's own, through another of their agents.
    await busy([{ ...RUN, agent: "Codex on the desk" }], []).refuses(
      "take 7",
      `\nIt is yours, begun through another of your agents or before a new sign-in: go on with it by its id, --run ${RUN.id} on each command on it; console run ${RUN.id} reads it.\nTo end it and begin yours all the same: console take 7 --over\n`,
      { exit: EXIT.failed },
    );
    // --over takes the task as a take did before: the run open on it ends, and that is said.
    const overTaken = busy([theirs], []);
    const over = await overTaken.cli("take 7 --over");
    expect(over.out()).toContain("The run that was open on it is over now.");
    expect(overTaken.calls.map((call) => call.key)).toContain(`POST ${IN}/runs`);
    expect(overTaken.calls.map((call) => call.key)).not.toContain(ON_TASK);
  });

  it("says at a take that other runs of the token are open in the project, with the task to say from here on", async () => {
    // Said before the first report meets the refusal.
    const two = await fakeConsole({
      ...TAKE,
      [OPEN_RUNS]: pageOf(RUN, { ...RUN, id: idOf(21), taskNumber: 9 }),
    }).cli("take 7");
    expect(two.out()).toContain(
      'Your run on #7 began, as "Claude Code" for alice. Yours are open on #9 too: each command names its task.\n',
    );
    // The lines a run is worked with name the task whether or not another is open: a finish said
    // again, its answer lost, is then told that this run is over, and ends no other in its place.
    const alone = await fakeConsole(TAKE).cli("take 7");
    for (const { out } of [two, alone]) {
      for (const line of [
        'console report "<what you found or did>" --task 7\n',
        "console hand-in <https url | file path> --task 7\n",
        'console ask "<question>" --option "<a>" --option "<b>" --task 7  where',
        'console finish --summary "<what was done, what is left>" --task 7  at the end',
      ]) {
        expect(out()).toContain(`\n  ${line}`);
      }
    }
  });

  describe("a task written and taken in one command, with --take", () => {
    // Work given in chat is written and taken at once: a session that sends its commands
    // together cannot read a number between them, and another agent writes on the same board.
    const READY = { ...TASK, state: "ready" };
    /** The mark of the rules as they stand on a board. */
    const markIn = async ({ cli }: Pick<ReturnType<typeof fakeConsole>, "cli">) =>
      (JSON.parse((await cli("rules --json")).out()) as { mark: string }).mark;
    const WRITTEN = {
      [`POST ${IN}/tasks`]: { status: 201, body: READY },
      [`POST ${IN}/runs`]: { status: 201, body: RUN },
      [`GET ${IN}/rules`]: { body: RULES },
      "GET /api/v1/me": { body: ME },
      [`GET ${IN}/tasks/${TASK.id}`]: { body: TASK },
      [`GET ${IN}/tasks/${TASK.id}/comments`]: { body: { items: [] } },
      [OPEN_RUNS]: pageOf(RUN),
    };

    it("writes a task and takes it in one command, the number first, with --take", async () => {
      const { calls, cli } = fakeConsole(WRITTEN);
      const h = await cli(
        'task new "Fix the parser" --body "It fails." --category engineering --take',
      );
      // The task first, as task new prints it, then the take, as take prints it.
      expect(
        h
          .out()
          .startsWith(
            'Task #7 written: Fix the parser\nYour run on #7 began, as "Claude Code" for alice.\n\n#7 Fix the parser\n',
          ),
      ).toBe(true);
      expect(h.out()).toContain("Ask before pushing.");
      expect(h.out()).toContain("\nThen, as it goes:\n");
      // The task's lines as a take has them, without the body this command has just written: a
      // line says so in its place, with the command that prints it (ADR-0218).
      expect(h.out()).not.toContain("It fails");
      expect(h.out()).toContain(
        `\n#7 Fix the parser\nready, high · owner alice · no workers\npage: https://console.test/projects/web/tasks/7\nbody: as this command wrote it, left out here; console task 7 prints it\n\nno comments\n`,
      );
      // Work given in chat is written and taken in one command, and begins with its skill as
      // any take does (ADR-0176).
      expect(h.out()).toContain(
        "\nBegin with the job's skill: console skill <path> where the task",
      );
      // Written before it is taken, and ready where no state is said: an idea is not taken.
      const keys = calls.map((call) => call.key);
      expect(keys.indexOf(`POST ${IN}/tasks`)).toBe(0);
      expect(keys.indexOf(`POST ${IN}/runs`)).toBe(1);
      expect(calls[0]?.body).toEqual({
        title: "Fix the parser",
        body: "It fails.",
        state: "ready",
        category: "engineering",
      });
      expect(calls[1]?.body).toEqual({ taskId: TASK.id });
    });

    it("hands the mark of the rules and the agent's name to the take", async () => {
      // The mark and the agent's name go to the take, as console take has them.
      const held = fakeConsole(WRITTEN);
      const mark = await markIn(held);
      const again = await held.cli(
        `task new "Fix the parser" --take --rules "${mark}" --agent Codex`,
      );
      expect(again.out()).toContain(
        `\nRules ${mark}: as this session read them, and left out. console rules prints them.\n`,
      );
      expect(again.out()).not.toContain("Ask before pushing.");
      expect(held.calls.find((call) => call.key === `POST ${IN}/runs`)?.body).toEqual({
        taskId: TASK.id,
        agent: "Codex",
      });
    });

    it("writes the state that is said, where a run may begin on it, and refuses one that is not taken", async () => {
      // A state said is the state written, where a run may begin on it.
      const idea = fakeConsole(WRITTEN);
      await idea.cli('task new "Fix the parser" --state idea --take');
      expect(idea.calls[0]?.body).toEqual({ title: "Fix the parser", state: "idea" });
      // A task that cannot be taken is not written to be: refused before anything is sent.
      for (const state of ["done", "dropped"]) {
        const closed = fakeConsole(WRITTEN);
        await closed.refuses(
          `task new "Fix the parser" --state "${state}" --take`,
          `A task written as ${state} is not taken`,
        );
        expect(closed.calls).toHaveLength(0);
      }
    });

    it("carries the task as it was written and what a take answers with --json", async () => {
      // --json carries both: the task as it was written, and what a take answers.
      const board = fakeConsole(WRITTEN);
      const mark = await markIn(board);
      const asJson = await board.cli('task new "Fix the parser" --take --json');
      expect(JSON.parse(asJson.out())).toEqual({
        written: READY,
        run: RUN,
        task: TASK,
        decisions: [],
        comments: [],
        rules: { ...RULES, mark },
      });
    });

    it("takes the mark and the agent's name with --take alone", async () => {
      // The mark and the agent's name are a take's: without --take they are not understood.
      for (const args of [
        ["--rules", "0a1b2c3d"],
        ["--agent", "Codex"],
      ]) {
        const alone = fakeConsole(WRITTEN);
        await alone.refuses(
          ["task", "new", "Fix the parser", ...args],
          "--rules and --agent go with --take",
        );
        expect(alone.calls).toHaveLength(0);
      }
    });

    it("says that the task is written where the take is refused, so that it is not written a second time", async () => {
      // The take refused after the task was written: said with the number, so that the task is
      // taken by it and not written a second time.
      const failing = fakeConsole({
        ...WRITTEN,
        [`POST ${IN}/runs`]: refusalOf(500, "internal", "Something failed."),
      });
      const half = await failing.cli('task new "Fix the parser" --take', {
        exit: EXIT.failed,
      });
      expect(half.out()).toBe(`Task #7 written: Fix the parser\n`);
      expect(half.err()).toBe(
        "Task #7 is written and was not taken: it stands on the board as written. Take it with console take 7, and do not write it again. What the take ended on:\ninternal: Something failed.\n",
      );
      expect(failing.calls.filter((call) => call.key === `POST ${IN}/tasks`)).toHaveLength(1);
      const halfJson = await failing.cli('task new "Fix the parser" --take --json', {
        exit: EXIT.failed,
      });
      expect(JSON.parse(halfJson.out())).toEqual({ written: READY });
      expect(halfJson.err()).toContain("Task #7 is written and was not taken");
    });

    it("says that the task is taken where what a take prints was not read, so that no second run begins", async () => {
      // The run begun and the reading of what a take prints refused: the task is taken, and is
      // not to be taken again, which would end the run that has just begun.
      const unread = fakeConsole({
        ...WRITTEN,
        [`GET ${IN}/rules`]: refusalOf(500, "internal", "Something failed."),
      });
      const begun = await unread.cli('task new "Fix the parser" --take', {
        exit: EXIT.failed,
      });
      expect(begun.out()).toBe(`Task #7 written: Fix the parser\n`);
      expect(begun.err()).toBe(
        `Task #7 is written and taken, run ${RUN.id}, and what a take prints of it was not read. Do not write it or take it again: console task 7 shows the task, console rules the rules. What the reading ended on:\ninternal: Something failed.\n`,
      );
      const begunJson = await unread.cli('task new "Fix the parser" --take --json', {
        exit: EXIT.failed,
      });
      expect(JSON.parse(begunJson.out())).toEqual({ written: READY, run: RUN });
    });

    it("writes the task as before without --take, and takes nothing", async () => {
      // Without --take, a task is written as before, and nothing is taken.
      const plain = fakeConsole(WRITTEN);
      const written = await plain.cli('task new "Fix the parser"');
      // The number first, then where the task stands as the console wrote it, with the address
      // of its page, for the person told of it; never the body, which the caller has just typed
      // (ADR-0218).
      expect(written.out()).toBe(
        `Task #7 written: Fix the parser\nready, high · owner alice · no workers\npage: https://console.test/projects/web/tasks/7\n`,
      );
      expect(plain.calls.map((call) => call.key)).toEqual([`POST ${IN}/tasks`]);
      expect(plain.calls[0]?.body).toEqual({ title: "Fix the parser" });
    });
  });

  it("reports on the one open run, and asks which when there are several or none", async () => {
    const { calls, cli } = fakeConsole({
      [OPEN_RUNS]: pageOf(RUN),
      [`POST ${IN}/runs/${RUN.id}/reports`]: {
        status: 201,
        body: { ...RUN, reports: [{ id: RUN.id, body: "# Found it", createdAt: WHEN }] },
      },
    });
    const h = await cli('report "# Found it"');
    expect(h.out()).toBe("Reported on #7: 1 report so far.\n");
    expect(calls[1]?.body).toEqual({ body: "# Found it" });

    const several = fakeConsole({
      [OPEN_RUNS]: pageOf(RUN, { ...RUN, id: "0199c4d8-0000-7000-8000-000000000021" }),
    });
    await several.refuses("report which?", "Say which:", { exit: EXIT.failed });
    const none = fakeConsole({
      [OPEN_RUNS]: pageOf(),
      "GET /api/v1/me": { body: ME },
      [`GET ${IN}/runs?open=true&person=${PERSON.id}&brief=true`]: pageOf(),
    });
    await none.refuses('report "to nobody"', "console take <number>", { exit: EXIT.failed });
    await cli(`report named --run ${RUN.id}`);
    expect(calls.at(-1)?.key).toBe(`POST ${IN}/runs/${RUN.id}/reports`);
  });

  it("names the person's open runs begun through another of their agents, before any word of taking", async () => {
    // The console is asked for the person's own, so that none is past what one page reads.
    const OTHERS = `GET ${IN}/runs?open=true&person=${PERSON.id}&brief=true`;
    const waiting = {
      ...RUN,
      id: "0199c4d8-0000-7000-8000-000000000023",
      agent: "Codex on the desk",
      status: "waiting",
      waitingFor: DECISION.id,
    };
    const second = { ...waiting, id: "0199c4d8-0000-7000-8000-000000000025", waitingFor: null };
    const one = fakeConsole({
      [OPEN_RUNS]: pageOf(),
      "GET /api/v1/me": { body: ME },
      [OTHERS]: pageOf(waiting),
    });
    // Every command on a run says the same: the run is there, and --run goes on with it.
    for (const args of [
      ["report", "x"],
      ["hand-in", "https://example.test/x"],
      ["ask", "Which?", "--option", "a", "--option", "b"],
      ["finish"],
      ["fail"],
    ]) {
      const h = await one.cli(args, { exit: EXIT.failed });
      expect(h.out()).toBe("");
      const err = h.err();
      expect(
        err.startsWith(
          `run.none: no run begun through this agent is open in this project; 1 of yours begun through another agent, or before a new sign-in, is open:\n  ${waiting.id}  waiting  Codex on the desk for alice  task #${TASK.number}  (0 reports, 0 artifacts, waiting for decision ${DECISION.id}, last heard `,
        ),
        args.join(" "),
      ).toBe(true);
      // A question is asked about a task too, with no run (ADR-0255): ask alone says so.
      const or =
        args[0] === "ask"
          ? " Or ask about a task you hold no run on, one that is up for your verdict say: --task <number|id>"
          : "";
      expect(
        err.endsWith(
          `)\nGo on with it: add --run <id> to the command. A run is its person's, whichever of their agents began it; a take of its task ends it only with --over.${or}\n`,
        ),
        args.join(" "),
      ).toBe(true);
      // Taking is not what to do first.
      expect(err).not.toContain("console take");
    }
    // Several: each is named, and one of them is chosen.
    const two = fakeConsole({
      [OPEN_RUNS]: pageOf(),
      "GET /api/v1/me": { body: ME },
      [OTHERS]: pageOf(waiting, second),
    });
    const several = await two.cli("report x", { exit: EXIT.failed });
    expect(several.err()).toContain(
      "2 of yours begun through another agent, or before a new sign-in, are open:",
    );
    expect(several.err()).toContain(`  ${waiting.id}  waiting`);
    expect(several.err()).toContain(`  ${second.id}  waiting`);
    expect(several.err()).toContain("Go on with one of them: add --run <id> to the command.");
    // None of the person's is open: the words of before, which do say to take a task.
    const nobodys = fakeConsole({
      [OPEN_RUNS]: pageOf(),
      "GET /api/v1/me": { body: ME },
      [OTHERS]: pageOf(),
    });
    const none = await nobodys.cli("report x", { exit: EXIT.failed });
    expect(none.err()).toBe(
      "run.none: no run of yours is open in this project. Take a task first: console take <number>\n",
    );
    // A console that does not answer the looking is no other refusal: the words of before.
    const mute = fakeConsole({
      [OPEN_RUNS]: pageOf(),
      "GET /api/v1/me": MISSING,
    });
    await mute.refuses("report x", "run.none: no run of yours is open in this project.", {
      exit: EXIT.failed,
    });
  });

  // One word for the run a command is on, the number an agent has in hand: which of its open
  // runs in the project, by the task it is on.
  it("takes the run by its task, and says what names it where several are open", async () => {
    const other = { ...RUN, id: idOf(21), taskId: idOf(17), taskNumber: 16 };
    const twice = { ...RUN, id: idOf(22) };
    const said = (...open: readonly unknown[]) =>
      fakeConsole({
        [OPEN_RUNS]: pageOf(...open),
        "GET /api/v1/me": { body: ME },
        [`GET ${IN}/runs?open=true&person=${PERSON.id}&brief=true`]: pageOf(...open),
        [`GET ${IN}/tasks/7`]: { body: TASK },
        [`GET ${IN}/tasks/16`]: { body: { ...TASK, id: idOf(17), number: 16 } },
        [`POST ${IN}/runs/${RUN.id}/reports`]: { status: 201, body: RUN },
        [`POST ${IN}/runs/${other.id}/reports`]: { status: 201, body: other },
        [`POST ${IN}/decisions`]: {
          status: 201,
          body: { ...DECISION, taskNumber: 16, run: { id: other.id, agent: "Claude Code" } },
        },
        [`PATCH ${IN}/runs/${other.id}`]: { body: { ...other, status: "finished" } },
        [`GET ${IN}/runs?task=${TASK.id}&mine=true&limit=1&brief=true`]: pageOf(),
      });
    const two = said(RUN, other);
    expect((await two.cli("report x --task 7")).out()).toBe("Reported on #7: 0 reports so far.\n");
    // By the task's id as well, as every word that names a task.
    expect((await two.cli(`report x --task ${idOf(17)}`)).out()).toContain("Reported on #16: ");
    expect(
      two.calls.filter((call) => call.key.startsWith("POST ")).map((call) => call.key),
    ).toEqual([`POST ${IN}/runs/${RUN.id}/reports`, `POST ${IN}/runs/${other.id}/reports`]);
    // A question about a task the asker has a run on is asked by that run, which then waits.
    const ask = ["ask", "Which?", "--option", "a", "--option", "b", "--wait", "0"];
    const asked = await two.cli([...ask, "--task", "16"], { exit: EXIT.waiting });
    expect(asked.out()).toContain("Asked alice, on your run on #16: ");
    expect(two.calls.at(-1)?.body).toMatchObject({ runId: other.id });
    // Said by none: each task there is a run on, as the option that names it.
    for (const args of [["report", "x"], ["finish"], ["fail"], ["abandon"], ask]) {
      const which = await two.cli(args, { exit: EXIT.failed });
      expect(which.err(), args[0]).toBe(
        "run.ambiguous: runs of yours are open on #7, #16. Say which task: --task 7 or --task 16.\n",
      );
    }
    // Two on one task: the task tells them no more apart, and each is named by its id.
    const same = said(RUN, twice);
    for (const args of [
      ["report", "x"],
      ["report", "x", "--task", "7"],
      [...ask, "--task", "7"],
    ]) {
      const which = await same.cli(args, { exit: EXIT.failed });
      expect(which.err(), args.join(" ")).toBe(
        `run.ambiguous: 2 runs of yours are open on #7. Say which:\n  --run ${RUN.id}  begun ${WHEN_SAID}, 0 reports, last heard ${WHEN_SAID}\n  --run ${twice.id}  begun ${WHEN_SAID}, 0 reports, last heard ${WHEN_SAID}\n`,
      );
    }
    // None on the task named: how it is begun, and where the open ones are.
    const elsewhere = await said(other).cli("report x --task 7", { exit: EXIT.failed });
    expect(elsewhere.err()).toBe(
      "run.none: no run of yours is open on #7. Take it first: console take 7. Yours are open on #16\n",
    );
    // The number as an answer prints it is the number, and what is none is told so, with no
    // advice to take it; an empty variable names nothing.
    for (const same of ["#7", "007"]) {
      expect((await two.cli(["report", "x", "--task", same])).out(), same).toContain(
        "Reported on #7",
      );
    }
    for (const args of [["report", "x"], ["finish"], ask]) {
      await two.refuses(
        [...args, "--task", "the parser"],
        "Not a task: the parser. --task takes its",
      );
      await two.refuses([...args, "--task", "0"], "Not a task: 0.");
      await two.refuses([...args, "--task", ""], "--task was given nothing");
    }
    // A run by its id is another way to say it, and both are not said.
    const both = said(RUN);
    await both.refuses(`report x --task 7 --run ${RUN.id}`, "Say one of --task and --run");
    await both.refuses(`abandon ${RUN.id} --task 7`, "Say which run: console abandon --task");
    expect(both.calls).toEqual([]);
  });

  // A finish whose answer was lost is said again: what it meant is over, and a take would begin
  // a run and draw the task out of review.
  it("says that the run on the task named is over, and how, before any word of taking", async () => {
    const ended = { ...RUN, status: "finished", endedAt: WHEN };
    const { cli } = fakeConsole({
      [OPEN_RUNS]: pageOf(),
      "GET /api/v1/me": { body: ME },
      [`GET ${IN}/runs?open=true&person=${PERSON.id}&brief=true`]: pageOf(),
      [`GET ${IN}/tasks/7`]: { body: TASK },
      [`GET ${IN}/runs?task=${TASK.id}&mine=true&limit=1&brief=true`]: pageOf(ended),
    });
    for (const args of [["finish"], ["report", "x"], ["abandon"]]) {
      const again = await cli([...args, "--task", "7"], { exit: EXIT.failed });
      expect(again.err(), args[0]).toBe(
        `run.over: your run on #7 is over: finished at ${WHEN_SAID}. What is to be added to the task now is a comment: console comment 7 "<markdown>". To work on it again begins another run: console take 7\n`,
      );
    }
  });

  it("asks nothing about a task that a run of the person's from elsewhere is open on, and names the run", async () => {
    const elsewhere = { ...RUN, agent: "Codex on the laptop" };
    const { calls, cli } = fakeConsole({
      [OPEN_RUNS]: pageOf(),
      "GET /api/v1/me": { body: ME },
      [`GET ${IN}/runs?open=true&person=${PERSON.id}&brief=true`]: pageOf(elsewhere),
      [`GET ${IN}/tasks/7`]: { body: TASK },
    });
    for (const args of [
      ["report", "x"],
      ["ask", "Which?", "--option", "a", "--option", "b"],
    ]) {
      const refused = await cli([...args, "--task", "7"], { exit: EXIT.failed });
      expect(refused.err(), args[0]).toContain(
        "run.none: no run begun through this agent is open on #7;",
      );
      expect(refused.err(), args[0]).toContain(
        `\n  ${RUN.id}  running  Codex on the laptop for alice`,
      );
      expect(refused.err(), args[0]).toContain("\nGo on with it: add --run <id> to the command.");
    }
    expect(calls.some((call) => call.key.startsWith("POST "))).toBe(false);
  });

  it("names the projects there are where a command in one was told of none", async () => {
    const keys = (count: number) => ({
      body: {
        items: Array.from({ length: count }, (_, at) => ({ ...PROJECT, key: `p${at + 1}` })),
      },
    });
    const few = fakeConsole({ "GET /api/v1/projects": keys(3) });
    const refused = await few.cli("report x", { env: UNBOUND, exit: EXIT.failed });
    expect(refused.err()).toBe(
      "Say which project, --project <key>: p1, p2, p3. For every command in this folder: console use <key>.\n",
    );
    const many = await fakeConsole({ "GET /api/v1/projects": keys(14) }).cli("tasks", {
      env: UNBOUND,
      exit: EXIT.failed,
    });
    expect(many.err()).toContain("p11, p12 and 2 more (console projects). For every");
  });

  it("works in the only project there is where none is named, and asks which there are nowhere else (ADR-0112)", async () => {
    const { calls, cli } = fakeConsole({
      "GET /api/v1/projects": pageOf(PROJECT),
      [`GET ${IN}/tasks?open=true&limit=50&offset=0&brief=true`]: pageOf(TASK),
      [`GET /api/v1/decisions/${DECISION.id}`]: {
        body: {
          project: { key: "web", name: "Web", color: null, symbol: null, glyph: null, icon: null },
          decision: DECISION,
          mayAnswer: true,
        },
      },
      "GET /api/v1/me": { body: ME },
      "GET /api/v1/rules": { body: RULES.workspace },
    });
    const listed = await cli("tasks", { env: UNBOUND });
    expect(listed.out()).toContain("Fix the parser");
    expect(calls.map((call) => call.key)).toEqual([
      "GET /api/v1/projects",
      `GET ${IN}/tasks?open=true&limit=50&offset=0&brief=true`,
    ]);
    // What is found by its id, or is the workspace's own where no project is named, asks nothing of them.
    for (const args of [`decision ${DECISION.id}`, "rules"]) {
      calls.length = 0;
      await cli(args, { env: UNBOUND });
      expect(
        calls.map((call) => call.key),
        args,
      ).not.toContain("GET /api/v1/projects");
    }
  });

  it("names the only project there is wherever it changed something in it that nobody had named (ADR-0112)", async () => {
    const SAID = "In web, the only project you may work in.\n";
    const table = {
      "GET /api/v1/projects": pageOf(PROJECT),
      [`POST ${IN}/tasks/${TASK.id}/comments`]: { status: 201, body: COMMENT },
      [OPEN_RUNS]: pageOf(RUN),
      [`POST ${IN}/runs/${RUN.id}/end`]: { body: { ...RUN, status: "finished" } },
      [`PATCH ${IN}/runs/${RUN.id}`]: { body: { ...RUN, status: "finished" } },
      [`GET ${IN}/tasks/${TASK.id}`]: MISSING,
      [`GET ${IN}/tasks/7`]: { body: TASK },
      [`GET ${IN}/tasks?open=true&limit=50&offset=0&brief=true`]: pageOf(TASK),
    };
    const { cli } = fakeConsole(table);
    const words = await cli("comment 7 Seen", { env: UNBOUND });
    expect(words.out().endsWith(`\n${SAID}`)).toBe(true);
    // A program reads the console's answer alone.
    const json = await cli("comment 7 Seen --json", { env: UNBOUND });
    expect(JSON.parse(json.out())).toMatchObject({ id: COMMENT.id });
    expect(json.err()).toBe(SAID);
    // Said as well where what came after the change was refused, and once.
    const ended = await cli("finish", { env: UNBOUND, exit: EXIT.failed });
    expect(ended.err().split(SAID)).toHaveLength(2);
    // Nothing where the project was named, and nothing where nothing was changed.
    for (const args of ["comment 7 Seen --project web", "tasks"]) {
      const quiet = await cli(args, { env: UNBOUND });
      expect(`${quiet.out()}${quiet.err()}`, args).not.toContain(SAID);
    }
    const named = await cli("comment 7 Seen");
    expect(`${named.out()}${named.err()}`).not.toContain(SAID);
    // A take there names the project in the lines that read its pack, which without it read the
    // organization's, and in those of its plugins, whose commands are on no project without it.
    const hello = {
      key: "hello",
      name: { en: "Hello" },
      agentNote: null,
      description: { en: "Greetings." },
      roles: ["greeter"],
    };
    const taken = await fakeConsole({
      ...TAKE,
      [`GET ${IN}/rules`]: { body: { ...RULES, plugins: [hello] } },
      "GET /api/v1/projects": pageOf(PROJECT),
    }).cli("take 7", { env: UNBOUND });
    expect(taken.out()).toContain(
      "\nBegin with the job's skill: console skill <path> --project web where the task names one, else the one for this kind of job, where console skills --kinds --project web says",
    );
    expect(taken.out()).toContain("Start with console plugin hello --project web.");
    expect(taken.out()).toContain('\n  console report "<what you found or did>" --task 7\n');
    expect(taken.out().endsWith(`\n${SAID}`)).toBe(true);
  });

  it("asks for the project where what is changed is how others work in it, the only one too (ADR-0112)", async () => {
    const { refuses } = fakeConsole({
      "GET /api/v1/projects": pageOf(PROJECT),
      "GET /api/v1/me": { body: ME },
      "GET /api/v1/people?login=bob": peopleOf(BOB),
    });
    const SAY =
      "Say which project, --project <key>: web. For every command in this folder: console use <key>.";
    for (const args of [
      "goal new Beta",
      `goal edit ${GOAL.id} --title Beta`,
      "member add bob",
      "member role bob owner",
      "member remove bob",
      "doc write rules --title Rules --body Rest.",
      "doc archive /rules/",
      "doc restore rules.md",
      "doc attach rules note.txt",
    ]) {
      await refuses(args, new RegExp(`^${SAY.replaceAll(/[.]/g, "\\.")}\n$`), {
        exit: EXIT.failed,
        env: UNBOUND,
      });
    }
    for (const args of ["rules write --body Rest.", "rules write none"]) {
      await refuses(args, `${SAY} What the organization adds: --workspace.\n`, {
        exit: EXIT.failed,
        env: UNBOUND,
      });
    }
  });

  it("lists with --mine the person's runs, whichever of their agents began them", async () => {
    const MINE = `GET ${IN}/runs?person=${PERSON.id}&limit=50&offset=0`;
    const { cli } = fakeConsole({
      [`${MINE}&brief=true`]: pageOf(RUN),
      [MINE]: pageOf(),
      "GET /api/v1/me": { body: ME },
      [`GET ${IN}/runs?limit=50&offset=0&brief=true`]: pageOf(),
    });
    const listed = await cli("runs --mine");
    expect(listed.out()).toMatch(new RegExp(`^${RUN.id}  running  Claude Code for alice.*\\n$`));
    const json = await cli("runs --mine --json");
    expect(JSON.parse(json.out())).toEqual({ more: false, items: [] });
    const all = await cli("runs");
    expect(all.out()).toBe("No runs.\n");
  });

  it("hands in a link as it is, and a file as its bytes, and says where the file is read", async () => {
    const handedIn = {
      ...RUN,
      artifacts: [
        {
          id: "0199c4d8-0000-7000-8000-000000000022",
          kind: "file",
          url: null,
          label: "the report",
          file: {
            name: "notes.md",
            size: 10,
            contentType: "text/markdown",
            sha256: "ab".repeat(32),
          },
          createdAt: WHEN,
        },
      ],
    };
    const { calls, cli, refuses } = fakeConsole({
      [OPEN_RUNS]: pageOf(RUN),
      [`POST ${IN}/runs/${RUN.id}/artifacts`]: { status: 201, body: RUN },
      [`POST ${IN}/runs/${RUN.id}/files`]: { status: 201, body: handedIn },
      [`GET ${IN}/runs/${RUN.id}`]: { body: handedIn },
    });
    const bytes = new TextEncoder().encode("# Notes\n\n");
    const io: Partial<CliIo> = {
      readBytes: async (path) => {
        if (path !== "out/notes.md") {
          throw new Error("no such file");
        }
        return bytes;
      },
    };
    await cli("hand-in https://github.com/acme/app/pull/3", io);
    expect(calls[1]?.body).toEqual({ url: "https://github.com/acme/app/pull/3" });
    const file = await cli('hand-in out/notes.md --label "the report"', io);
    expect(file.out()).toBe(
      `Handed in the file notes.md (${bytes.byteLength} bytes) on #7: 1 artifact so far.\n`,
    );
    const form = calls[3]?.init?.body;
    expect(form).toBeInstanceOf(FormData);
    const part = (form as FormData).get("file");
    expect(part).toBeInstanceOf(File);
    expect((part as File).name).toBe("notes.md");
    expect((part as File).type).toBe("text/markdown");
    expect((form as FormData).get("label")).toBe("the report");
    await refuses("hand-in out/missing.bin", "No file could be read at out/missing.bin", {
      exit: EXIT.failed,
      ...io,
    });
    const shown = await cli(`run ${RUN.id}`, io);
    expect(shown.out()).toContain(
      `the report: notes.md (10 bytes, text/markdown; read at ${ORIGIN}${IN}/files/0199c4d8-0000-7000-8000-000000000022; console file 0199c4d8-0000-7000-8000-000000000022)`,
    );
  });

  it("says something in the discussion on a task, with files put in as the parts of one form", async () => {
    const written = { ...COMMENT, author: PERSON, agent: null, body: "Done; see the two shots." };
    const { calls, cli, refuses } = fakeConsole({
      [`GET ${IN}/tasks/7`]: { body: TASK },
      [`POST ${IN}/tasks/${TASK.id}/comments`]: { status: 201, body: written },
    });
    const bytes = new Uint8Array([137, 80, 78, 71]);
    const io: Partial<CliIo> = {
      readBytes: async (path) => {
        if (!path.startsWith("shots/")) {
          throw new Error("no such file");
        }
        return bytes;
      },
      readFile: async () => "From the file.\n",
    };
    const plain = await cli('comment 7 "The parser is fine."', io);
    // Without files, the comment goes as JSON.
    expect(calls[1]?.key).toBe(`POST ${IN}/tasks/${TASK.id}/comments`);
    expect(calls[1]?.body).toEqual({ body: "The parser is fine." });
    // One line: that it is written, on which task, and the file put in it by its name. The
    // words are the caller's own, and are not printed back (ADR-0218).
    expect(plain.out()).toBe("Commented on #7 Fix the parser, with screen.png.\n");
    const bare = fakeConsole({
      [`GET ${IN}/tasks/7`]: { body: TASK },
      [`POST ${IN}/tasks/${TASK.id}/comments`]: { status: 201, body: { ...written, files: [] } },
    });
    const wordsOnly = await bare.cli('comment 7 "The parser is fine."');
    expect(wordsOnly.out()).toBe("Commented on #7 Fix the parser.\n");
    // --json is the console's own answer, as before.
    const asJson = await bare.cli('comment 7 "The parser is fine." --json');
    expect(JSON.parse(asJson.out())).toEqual({ ...written, files: [] });
    await cli(
      'comment 7 "Done; see the two shots." --attach shots/a.png --attach shots/b.webp',
      io,
    );
    const form = calls[3]?.init?.body;
    expect(form).toBeInstanceOf(FormData);
    expect((form as FormData).get("body")).toBe("Done; see the two shots.");
    const parts = (form as FormData).getAll("file");
    expect(parts.map((part) => (part as File).name)).toEqual(["a.png", "b.webp"]);
    expect(parts.map((part) => (part as File).type)).toEqual(["image/png", "image/webp"]);
    await cli("comment 7 --file notes.md", io);
    expect(calls[5]?.body).toEqual({ body: "From the file.\n" });
    await refuses("comment 7", "Say something, or attach a file.", io);
    await refuses(
      "comment 7 --attach elsewhere/x.png",
      "No file could be read at elsewhere/x.png",
      { exit: EXIT.failed, ...io },
    );
  });

  it("says whom a comment names, and near what a word that names nobody is, reading the members only then (ADR-0338)", async () => {
    const mira = { ...BOB, id: idOf(81), login: "acme-mira", name: "Mira Fern", handle: "mira" };
    const members = [PERSON, BOB, mira].map((person) => ({
      person,
      role: "member",
      addedAt: WHEN,
      listed: true,
    }));
    const calledIn = (body: string, mentions: readonly unknown[]) =>
      fakeConsole({
        [`GET ${IN}/tasks/7`]: { body: TASK },
        [`POST ${IN}/tasks/${TASK.id}/comments`]: {
          status: 201,
          body: { ...COMMENT, author: PERSON, agent: null, files: [], body, mentions },
        },
        [`GET ${IN}/members`]: { body: { items: members } },
        "GET /api/v1/people": {
          body: { items: [PERSON, BOB, mira], listed: [], organization: null },
        },
      });
    const { id, login, handle, name } = mira;
    const named = { id, login, handle, name, as: "mira", at: [0] };
    const one = calledIn("@mira can you look?", [named]);
    const said = await one.cli('comment 7 "@mira can you look?"');
    expect(said.out()).toBe(
      "Commented on #7 Fix the parser.\nIt names @mira, who is told, unless they turned that off.\n",
    );
    expect(one.calls.map((call) => call.key)).not.toContain(`GET ${IN}/members`);
    // One of the two is nobody: the other is told, and the near names are the members' own.
    const two = calledIn("@mira and @mirra", [named]);
    const half = await two.cli('comment 7 "@mira and @mirra"');
    expect(half.out()).toBe(
      [
        "Commented on #7 Fix the parser.",
        "It names @mira, who is told, unless they turned that off.",
        "@mirra tells nobody: nobody who may work in the project is called so. Near it: @mira",
        "",
      ].join("\n"),
    );
    // One of the console who may not work in the project, and a name that two who may have, are
    // each said for what they are: the first is put right in the project, the second in the words.
    // An administrator may work there though its listing does not name them.
    const jane = { ...BOB, id: idOf(82), login: "acme-jane", name: "Jane Doe", handle: null };
    const twin = { ...BOB, id: idOf(83), login: "acme-twin", name: "Mira Fern", role: "admin" };
    const lost = fakeConsole({
      [`GET ${IN}/tasks/7`]: { body: TASK },
      [`POST ${IN}/tasks/${TASK.id}/comments`]: {
        status: 201,
        body: {
          ...COMMENT,
          author: PERSON,
          agent: null,
          files: [],
          body: "@Jane Doe and @Mira Fern and @oi",
          mentions: [],
        },
      },
      [`GET ${IN}/members`]: {
        body: {
          items: [{ person: mira, role: "member", addedAt: WHEN, listed: true }],
        },
      },
      "GET /api/v1/people": {
        body: { items: [PERSON, mira, twin, jane], listed: [], organization: null },
      },
    });
    expect(
      (await lost.cli('comment 7 "@Jane Doe and @Mira Fern and @oi"')).out().split("\n"),
    ).toEqual([
      "Commented on #7 Fix the parser.",
      "@Jane Doe tells nobody: that member may not work in this project.",
      "@Mira Fern tells nobody: several who may work in the project are called so. Near it: @mira, acme-twin",
      "@oi tells nobody: nobody who may work in the project is called so.",
      "",
    ]);
    // The writer's own name is no mistake; --json is the console's answer, and nothing else is read.
    const own = calledIn(`@${PERSON.login} here`, []);
    expect((await own.cli(`comment 7 "@${PERSON.login} here"`)).out()).toBe(
      "Commented on #7 Fix the parser.\n",
    );
    await two.cli('comment 7 "@mira and @mirra" --json');
    expect(two.calls.slice(4).map((call) => call.key)).toEqual([
      `GET ${IN}/tasks/7`,
      `POST ${IN}/tasks/${TASK.id}/comments`,
    ]);
  });

  it("says whom a comment names past as many as it keeps, who are told nothing (ADR-0338)", async () => {
    const people = Array.from({ length: MAX_COMMENT_MENTIONS + 2 }, (_, at) => ({
      ...BOB,
      id: idOf(200 + at),
      login: `member-${at}`,
    }));
    const body = people.map(({ login }) => `@${login}`).join(" ");
    const mentions = people.slice(0, MAX_COMMENT_MENTIONS).map(({ id, login, name }) => ({
      ...{ id, login, handle: null, name, as: login },
      at: [body.indexOf(`@${login}`)],
    }));
    const { cli } = fakeConsole({
      [`GET ${IN}/tasks/7`]: { body: TASK },
      [`POST ${IN}/tasks/${TASK.id}/comments`]: {
        status: 201,
        body: { ...COMMENT, author: PERSON, agent: null, files: [], body, mentions },
      },
      [`GET ${IN}/members`]: {
        body: {
          items: people.map((person) => ({ person, role: "member", addedAt: WHEN, listed: true })),
        },
      },
      "GET /api/v1/people": refusalOf(403, "auth.forbidden", "Not yours to read."),
    });
    const lines = (await cli(`comment 7 "${body}"`)).out().split("\n");
    expect(lines[2]).toBe(
      "It names 2 more after the 50 a comment keeps, who are told nothing: member-50, member-51.",
    );
    expect(lines).toHaveLength(4);
  });

  it("says of a word that names nobody that it does where the members cannot be read, and nothing for a console that reads no calls", async () => {
    const answered = { ...COMMENT, author: PERSON, agent: null, files: [], body: "@oi look" };
    const routes = (body: unknown) => ({
      [`GET ${IN}/tasks/7`]: { body: TASK },
      [`POST ${IN}/tasks/${TASK.id}/comments`]: { status: 201, body },
      [`GET ${IN}/members`]: refusalOf(403, "auth.forbidden", "Not yours to read."),
      "GET /api/v1/people": { body: { items: [PERSON], listed: [], organization: null } },
    });
    const closed = await fakeConsole(routes({ ...answered, mentions: [] })).cli(
      'comment 7 "@oi look"',
    );
    expect(closed.out()).toBe(
      "Commented on #7 Fix the parser.\n@oi tells nobody: nobody who may work in the project is called so, or several are.\n",
    );
    // The writer's own name is one the console does not know there, and reads no call after.
    const own = {
      ...answered,
      author: { ...PERSON, name: "Alice Moon" },
      body: "@Alice Moon/@bob",
      mentions: [],
    };
    expect((await fakeConsole(routes(own)).cli('comment 7 "@Alice Moon/@bob"')).out()).toBe(
      "Commented on #7 Fix the parser.\n@bob tells nobody: no call is read right after the name before it, put a space before the @.\n",
    );
    const older = await fakeConsole(routes(answered)).cli('comment 7 "@oi look"');
    expect(older.out()).toBe("Commented on #7 Fix the parser.\n");
  });

  it("reads a file of the project by its id and writes it on this machine, where it says", async () => {
    const bytes = new Uint8Array([137, 80, 78, 71, 13, 10]);
    const fileId = COMMENT.files[0]?.id ?? "";
    const { cli, refuses } = fakeConsole({
      [`GET ${IN}/files/${fileId}`]: fileOf(
        bytes,
        "image/png",
        `inline; filename="screen.png"; filename*=UTF-8''screen.png`,
      ),
      [`GET ${IN}/files/${TASK.id}`]: refusalOf(404, "file.not_found", "The file was not found."),
    });
    const { written, writeBytes } = memoryFiles();
    const here = await cli(`file ${fileId}`, { writeBytes });
    expect(written).toEqual([{ path: "screen.png", name: "screen.png", bytes, keep: true }]);
    expect(here.out()).toBe("Saved screen.png (6 bytes, image/png) at /work/app/screen.png\n");
    await cli(`file ${fileId} --out shots/seen.png`, { writeBytes });
    expect(written[1]).toMatchObject({ path: "shots/seen.png", name: "screen.png", bytes });
    await refuses(`file ${TASK.id}`, "file.not_found", { exit: EXIT.failed });
    expect(written).toHaveLength(2);
  });

  it("reads a picture's preview in place of its file, and says where the file itself came instead (ADR-0287)", async () => {
    const fileId = COMMENT.files[0]?.id ?? "";
    const { calls, cli, refuses } = fakeConsole({
      [`GET ${IN}/files/${fileId}?preview=1024`]: fileOf(
        new Uint8Array([255, 216, 255]),
        "image/jpeg",
        `inline; filename="screen.jpg"`,
        { "x-preview": "1024" },
      ),
      [`GET /api/v1/decisions/${DECISION.id}/files/${fileId}?preview=512`]: fileOf(
        new Uint8Array([71, 73, 70, 56]),
        "image/gif",
        `inline; filename="screen.gif"`,
        { "x-preview": "none", "x-preview-reason": "unsupported" },
      ),
    });
    const { written, writeBytes } = memoryFiles();
    const drawn = await cli(`file ${fileId} --preview 1024`, { writeBytes });
    expect(written.at(-1)?.name).toBe("screen.jpg");
    expect(drawn.out()).toBe(
      "Saved screen.jpg (3 bytes, image/jpeg) at /work/app/screen.jpg: its preview, 1024 pixels on the longer side\n",
    );
    const itself = await cli(`file ${fileId} --decision ${DECISION.id} --preview 512 --json`, {
      writeBytes,
    });
    expect(JSON.parse(itself.out())).toMatchObject({
      name: "screen.gif",
      preview: "none",
      reason: "unsupported",
    });
    await refuses(`file ${fileId} --preview 700`, "--preview: one of 512, 1024, 1600, 2048");
    expect(calls).toHaveLength(2);
  });

  it("saves a file under the last segment of the name it was given, never where the name points", async () => {
    const fileId = COMMENT.files[0]?.id ?? "";
    const { written, writeBytes } = memoryFiles();
    for (const [name, saved] of [
      ["../../.bashrc", ".bashrc"],
      [String.raw`..\..\AppData\evil.cmd`, "evil.cmd"],
      ["C:evil.txt", "C_evil.txt"],
      ["notes.txt:hidden", "notes.txt_hidden"],
      ["..", "file"],
      ["NUL.txt", "_NUL.txt"],
    ] as const) {
      const { cli } = fakeConsole({
        [`GET ${IN}/files/${fileId}`]: fileOf(
          new Uint8Array([1, 2, 3]),
          "application/octet-stream",
          `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
        ),
      });
      await cli(`file ${fileId}`, { writeBytes });
      expect(written.at(-1), name).toMatchObject({ path: saved, name: saved, keep: true });
    }
    expect(savedName("report, final.pdf")).toBe("report, final.pdf");
    expect(savedName("tab\there.txt")).toBe("tab_here.txt");
    expect(savedName("dir/", "answer")).toBe("answer");
  });

  it("reads a body from a file or from standard input", async () => {
    const { calls, cli, refuses } = fakeConsole({
      [OPEN_RUNS]: pageOf(RUN),
      [`POST ${IN}/runs/${RUN.id}/reports`]: { status: 201, body: RUN },
    });
    await cli("report --file notes.md", { readFile: async (path) => `from ${path}` });
    expect(calls[1]?.body).toEqual({ body: "from notes.md" });
    await cli("report -", { readStdin: async () => "from stdin\n" });
    expect(calls[3]?.body).toEqual({ body: "from stdin\n" });
    await refuses("report", "Say what to report: console report");
  });

  it("says in a sentence that a file it was named is not there, on every command that takes one", async () => {
    const { refuses } = fakeConsole({ [OPEN_RUNS]: pageOf(RUN) });
    for (const words of [
      "report --file notes.md",
      "comment 7 --file notes.md",
      "doc write guides/a --title A --file notes.md",
      "finish --file notes.md",
      "task edit 7 --file notes.md",
    ]) {
      await refuses(words, /^No file could be read at notes\.md\.\n$/, { exit: EXIT.failed });
    }
  });

  it("refuses an option that names a thing and was given nothing, as an empty variable leaves it", async () => {
    const { calls, refuses } = fakeConsole({});
    for (const option of ["run", "project", "url", "account"]) {
      await refuses(["report", "Done.", `--${option}`, ""], `--${option} was given nothing`);
    }
    expect(calls).toHaveLength(0);
  });

  it("ends a run as finished, failed or abandoned", async () => {
    const END = `POST ${IN}/runs/${RUN.id}/end`;
    const READ = `GET ${IN}/tasks/${TASK.id}`;
    const { calls, cli } = fakeConsole({
      [OPEN_RUNS]: pageOf(RUN),
      [END]: { body: { ...RUN, status: "finished", summary: "Done." } },
      [READ]: { body: { ...TASK, state: "in_review", reviewer: COMMENT.author } },
    });
    const h = await cli("finish --summary Done.");
    // The task as read once the run is over, not what the command supposed of it.
    expect(h.out()).toBe(
      "Run on #7 finished; the task is in_review now, and waits for bob's verdict.\n",
    );
    expect(calls[1]?.body).toEqual({ status: "finished", summary: "Done." });
    await cli("fail");
    expect(calls[4]?.body).toEqual({ status: "failed" });
    await cli(`abandon ${RUN.id}`);
    // The run named is not looked for; the task is read once the run is over, however it ended.
    expect(calls.map((call) => call.key)).toEqual([
      OPEN_RUNS,
      END,
      READ,
      OPEN_RUNS,
      END,
      READ,
      END,
      READ,
    ]);
    expect(calls[6]?.body).toEqual({ status: "abandoned" });
  });

  it("says where the end of a run left its task as the console answers it, once the run is over (ADR-0114)", async () => {
    const END = `POST ${IN}/runs/${RUN.id}/end`;
    const READ = `GET ${IN}/tasks/${TASK.id}`;
    /** A console that ends the run, and leaves its task in a state of its own choosing. */
    const leaving = (status: "failed" | "abandoned", state: string) =>
      fakeConsole({
        [OPEN_RUNS]: pageOf(RUN),
        [END]: { body: { ...RUN, status, endedAt: WHEN } },
        [READ]: { body: { ...TASK, state, reviewer: COMMENT.author } },
      });
    const said = async (args: string[], console_: ReturnType<typeof fakeConsole>) => {
      const h = await cliAt(console_.fetch, args);
      return h.out();
    };
    // A console leaves the task at work where a person moved it meanwhile or another run is
    // open on it: said as it is.
    expect(await said(["fail", "--summary", "No."], leaving("failed", "in_progress"))).toBe(
      "Run on #7 failed; the task is in_progress now.\n",
    );
    expect(await said(["abandon"], leaving("abandoned", "in_progress"))).toBe(
      "Run on #7 abandoned; the task is in_progress now.\n",
    );
    // A console of now sends the task of a failed run to review.
    const reviewed = leaving("failed", "in_review");
    expect(await said(["fail"], reviewed)).toBe(
      "Run on #7 failed; the task is in_review now, and waits for bob's verdict.\n",
    );
    // Read after the run is ended, not before: what the end made of the task is what is said.
    expect(reviewed.calls.map((call) => call.key)).toEqual([OPEN_RUNS, END, READ]);
    // And puts the task of a run given up back as the take found it: ready, or an idea.
    expect(await said(["abandon"], leaving("abandoned", "ready"))).toBe(
      "Run on #7 abandoned; the task is ready now.\n",
    );
    expect(await said(["abandon", RUN.id], leaving("abandoned", "idea"))).toBe(
      "Run on #7 abandoned; the task is idea now.\n",
    );
    // A person moved it meanwhile: where they put it.
    expect(await said(["fail"], leaving("failed", "done"))).toBe(
      "Run on #7 failed; the task is done now.\n",
    );
    // --json stays the run as the console answered it, and asks nothing more.
    for (const [args, status] of [
      [["fail", "--json"], "failed"],
      [["abandon", "--json"], "abandoned"],
    ] as const) {
      const program = leaving(status, "in_review");
      expect(JSON.parse(await said([...args], program))).toEqual({
        ...RUN,
        status,
        endedAt: WHEN,
      });
      expect(program.calls.map((call) => call.key)).toEqual([OPEN_RUNS, END]);
    }
    // The run ended and the task not read: said first, so that the run is not ended twice,
    // and then what the reading ended on, as on any command.
    for (const [args, status] of [
      [["fail"], "failed"],
      [["abandon"], "abandoned"],
    ] as const) {
      const unread = fakeConsole({
        [OPEN_RUNS]: pageOf(RUN),
        [END]: { body: { ...RUN, status, endedAt: WHEN } },
        [READ]: refusalOf(500, "internal", "Something failed."),
      });
      const h = await unread.cli([...args], { exit: EXIT.failed });
      expect(h.out()).toBe("");
      expect(h.err()).toBe(
        `Run on #7 ${status}, and where that left the task was not read. The run is over: do not end it again. console task 7 shows the task. What the reading ended on:\ninternal: Something failed.\n`,
      );
    }
  });
});
