import { describe, expect, it } from "vitest";
import { type CliIo, EXIT, runCli, savedName } from "./cli.js";
import {
  ANSWERED,
  BOB,
  COMMENT,
  DECISION,
  ME,
  PERSON,
  RULES,
  RUN,
  TASK,
  WHEN,
} from "./testing/board.js";
import {
  fakeConsole,
  harness,
  IN,
  MISSING,
  memoryStore,
  OPEN_RUNS,
  ORIGIN,
  one,
  SIGNED_IN,
} from "./testing/cli.js";

// A run on the board: taken, reported on, handed in, finished.

describe("the console command", () => {
  it("takes the token from the environment over what was kept, and answers JSON on demand", async () => {
    const { fetch, calls } = fakeConsole({
      [`GET ${IN}/tasks?limit=50&offset=0`]: { body: { more: false, items: [TASK] } },
      [`GET ${IN}/tasks?limit=50&offset=0&brief=true`]: { body: { more: false, items: [TASK] } },
    });
    const h = harness({
      fetch,
      env: SIGNED_IN,
      store: memoryStore(one("https://other.test", "cns_t_kept")).store,
    });
    expect(await runCli(["tasks", "--json"], h.io)).toBe(EXIT.ok);
    expect(JSON.parse(h.out())).toEqual({ more: false, items: [TASK], total: 1 });
    // --json is the console's own answer, whole; the words ask for the listing in the brief form.
    expect(calls[0]?.key).toBe(`GET ${IN}/tasks?limit=50&offset=0`);
    expect(new Headers(calls[0]?.init?.headers).get("authorization")).toBe("Bearer cns_t_secret");
    const words = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["tasks"], words.io)).toBe(EXIT.ok);
    expect(words.out()).toBe("#7  ready  high  Fix the parser  (owner alice)\n");
  });

  it("says the address of a task's page and of a decision's, made from the console's origin and asked of no console", async () => {
    const TASK_PAGE = "page: https://console.test/projects/web/tasks/7";
    const IN_PROJECT = `page: https://console.test/projects/web/decisions/${DECISION.id}`;
    const ITS_OWN = `page: https://console.test/decisions/${DECISION.id}`;
    const { fetch, calls } = fakeConsole({
      [`GET ${IN}/tasks/7`]: { body: TASK },
      [`PATCH ${IN}/tasks/${TASK.id}`]: { body: TASK },
      [`GET ${IN}/decisions?task=${TASK.id}`]: { body: { more: false, items: [] } },
      [`GET ${IN}/runs?task=${TASK.id}&brief=true`]: { body: { more: false, items: [] } },
      [`GET ${IN}/tasks/${TASK.id}/comments`]: { body: { items: [] } },
      [`GET ${IN}/tasks/${TASK.id}/follow`]: { body: { on: true, usual: true, all: false } },
      [`POST ${IN}/runs`]: { status: 201, body: RUN },
      [`GET ${IN}/rules`]: { body: RULES },
      "GET /api/v1/me": { body: ME },
      [OPEN_RUNS]: { body: { more: false, items: [RUN] } },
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
    // A task read, and a task changed: the address after its id, on a line of its own.
    const read = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["task", "7"], read.io)).toBe(EXIT.ok);
    expect(read.out()).toContain(`\nid: ${TASK.id}\n${TASK_PAGE}\n`);
    const edited = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["task", "edit", "7", "--priority", "high"], edited.io)).toBe(EXIT.ok);
    expect(edited.out()).toContain(`\n${TASK_PAGE}\n`);
    // A task taken says it once, in the task's own lines.
    const taken = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["take", "7"], taken.io)).toBe(EXIT.ok);
    expect(taken.out().split(TASK_PAGE)).toHaveLength(2);
    // A decision raised, read and answered in the project the command works in: the project's page.
    const asked = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["ask", "Which?", "--option", "a", "--option", "b", "--wait", "0"], asked.io),
    ).toBe(EXIT.waiting);
    expect(asked.out()).toContain(`\ndecision id: ${DECISION.id}\n${IN_PROJECT}\n`);
    const one = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["decision", DECISION.id], one.io)).toBe(EXIT.ok);
    expect(one.out()).toContain(`\n${IN_PROJECT}\n`);
    const answered = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["answer", DECISION.id, "--option", "2"], answered.io)).toBe(EXIT.ok);
    expect(answered.out()).toContain(`\n${IN_PROJECT}\n`);
    // A decision reached wherever it is (ADR-0068), with no project named: its own address,
    // which whoever it reaches may open, in that project or not.
    const anywhere = harness({
      fetch,
      env: { CONSOLE_URL: ORIGIN, CONSOLE_TOKEN: "cns_t_secret" },
    });
    expect(await runCli(["decision", DECISION.id], anywhere.io)).toBe(EXIT.ok);
    expect(anywhere.out()).toContain(`\n${ITS_OWN}\n`);
    expect(anywhere.out()).not.toContain("/projects/");
    // --json is the console's own answer, as it was: no address is added to it.
    const json = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["decision", DECISION.id, "--json"], json.io)).toBe(EXIT.ok);
    expect(JSON.parse(json.out())).toEqual(DECISION);
    // Nothing was asked of the console for an address: no request names a page.
    expect(calls.some((call) => call.key.includes("/connect") || call.key.endsWith("/pages"))).toBe(
      false,
    );
  });

  it("reads the runs of a listing in the brief form: counted, and without their reports", async () => {
    const { reports: _reports, ...withoutReports } = RUN;
    const brief = { ...withoutReports, reportCount: 5 };
    const { fetch } = fakeConsole({
      [`GET ${IN}/runs?limit=50&offset=0&brief=true`]: { body: { more: false, items: [brief] } },
    });
    const counted = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["runs"], counted.io)).toBe(EXIT.ok);
    expect(counted.out()).toContain("(5 reports, 0 artifacts, last heard ");
  });

  it("takes a task by its number, says which run began, and prints the rules that hold", async () => {
    const { fetch, calls } = fakeConsole({
      [`GET ${IN}/tasks/7`]: { body: TASK },
      [`POST ${IN}/runs`]: { status: 201, body: RUN },
      [`GET ${IN}/rules`]: { body: RULES },
      "GET /api/v1/me": { body: ME },
      [`GET ${IN}/tasks/${TASK.id}/comments`]: { body: { items: [COMMENT] } },
      [OPEN_RUNS]: { body: { more: false, items: [RUN] } },
    });
    const h = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["take", "7"], h.io)).toBe(EXIT.ok);
    expect(h.out()).toContain(
      `Run ${RUN.id} began on #7 Fix the parser, as "Claude Code" for alice`,
    );
    expect(h.out()).toContain("It fails on empty input.");
    // Nothing was open on the task, so nothing is said of a take-over; no other run of the
    // token is open in the project, so nothing of saying which run.
    expect(h.out()).not.toContain("taking it was deciding");
    expect(h.out()).not.toContain("Other runs of yours");
    // The rules come with the run, under a line that says what follows: what the project adds
    // first, then the console's, before what to do next (ADR-0119, ADR-0120).
    expect(h.out()).toMatch(
      /\nRules [0-9a-f]{8}: this project's additions first \(\d+ characters\), then the console's \(\d+ characters\), the earlier holding where they differ; the organization adds nothing\. Now that they are read, a take in this session leaves them out: console take <number> --rules [0-9a-f]{8}\n/,
    );
    expect(h.out()).toMatch(/Ask before pushing\.[\s\S]*Read these\.[\s\S]*Say how it goes/);
    // What to do next begins with the job's skill (ADR-0176): the one the task names, else
    // the one read that says whether the pack has skills for a job of this kind, and on at
    // once where it has none. The take reads nothing of the pack itself, and runs no search:
    // a search would name the nearest skill for a task that has none.
    expect(h.out()).toContain(
      "\nFirst, the job's skill: console skill <path> for the one the task names; else console skills --kinds says whether the pack has skills for a job of this kind, and how one is found. Of another kind, or where none fits, go on.\nSay how it goes: ",
    );
    expect(calls.map((call) => call.key).filter((key) => key.includes("/skills"))).toEqual([]);
    // A run is worked from these closing lines (ADR-0217): the job's skill, the report, the
    // hand-in, the question, the comment and the finish, each with its command. Every take
    // prints them, a subagent's too, so they are held to a size, seven hundred characters
    // where the take names no place, which is never raised to fit: what serves one case is
    // the skill's to say.
    const closing = h.out().slice(h.out().indexOf("\nFirst, the job's skill: ") + 1);
    for (const command of [
      "console skill <path>",
      "console skills --kinds",
      'console report "<what you found or did>"',
      "console hand-in <https url | file path>",
      'console ask "<question>"',
      'console comment <number> "<markdown>"',
      'console finish --summary "<what was done, what is left>"',
    ]) {
      expect(closing, command).toContain(command);
    }
    expect(closing.trimEnd().split("\n")).toHaveLength(3);
    expect(closing.trimEnd().length).toBeLessThanOrEqual(700);
    // The finish is said as what it is for, the end the task describes, and never as how a
    // session closes (ADR-0246): told to "End with" it, a session that had done one round of
    // what a person asked finished its run, and the task went up for review while the person
    // went on shaping the work.
    expect(closing.trimEnd()).toMatch(
      / At the end the task describes: console finish --summary "<what was done, what is left>"\. Work a person shapes as it goes ends on their word, not when a request is done\.$/,
    );
    expect(closing).not.toContain("End with");
    // The discussion comes with the task, whole, each file with the command that reads it.
    expect(h.out()).toContain(
      `comments:\n  bob as Codex on the laptop, ${WHEN}, comment ${COMMENT.id}:`,
    );
    expect(h.out()).toContain("    Which screen did you mean? See the picture.");
    expect(h.out()).toContain(
      `    file: screen.png (2048 bytes, image/png): console file ${COMMENT.files[0]?.id}`,
    );
    expect(calls[1]?.body).toEqual({ taskId: TASK.id });
    const named = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["take", "7", "--agent", "Codex on the laptop"], named.io)).toBe(EXIT.ok);
    expect(calls[8]?.body).toEqual({ taskId: TASK.id, agent: "Codex on the laptop" });
    const asJson = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["take", "7", "--json"], asJson.io)).toBe(EXIT.ok);
    // --json carries the rules whole, and their mark.
    const taken = JSON.parse(asJson.out()) as { rules: { mark: string } };
    expect(taken).toEqual({
      run: RUN,
      task: TASK,
      comments: [COMMENT],
      rules: { ...RULES, mark: expect.stringMatching(/^[0-9a-f]{8}$/) },
    });
    const mark = taken.rules.mark;
    expect(h.out()).toContain(`\nRules ${mark}: `);
    // A later take of the session says the mark it holds: the rules are left out, and a line
    // stands in their place. Everything else of the take is as it was.
    const again = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["take", "7", "--rules", mark], again.io)).toBe(EXIT.ok);
    expect(again.out()).toContain(`Run ${RUN.id} began on #7 Fix the parser`);
    expect(again.out()).toContain("It fails on empty input.");
    // The line that answers the mark stands directly after the run's ids, before the task: a
    // take cut at its head still shows it.
    expect(again.out()).toContain(
      `\nrun id: ${RUN.id}  task id: ${TASK.id}  (task #7)\nRules ${mark}: left out, since they stand as this session read them. console rules prints them.\n\n#7 Fix the parser\n`,
    );
    expect(again.out().split("\n").slice(0, 3).join("\n")).toContain("left out");
    expect(again.out()).not.toContain("Ask before pushing.");
    expect(again.out()).not.toContain("Read these.");
    expect(again.out()).toContain("Say how it goes");
    // The job's skill is said at every take, the one that leaves the rules out among them:
    // the rule was read once in the session, and this task is another job.
    expect(again.out()).toContain("\nFirst, the job's skill: console skill <path> for the one");
    // A mark that is not the rules' own, since they changed or it is of another project's:
    // the rules whole, under the mark they have now, and a line that says so first.
    const stale = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["take", "7", "--rules", "0a1b2c3d"], stale.io)).toBe(EXIT.ok);
    // Said before the task, where a cut at the head leaves it; the rules themselves follow the
    // task, whole, as they do without a mark.
    expect(stale.out()).toContain(
      `\nrun id: ${RUN.id}  task id: ${TASK.id}  (task #7)\nThe rules are not the ones marked 0a1b2c3d: they changed since, or that mark is of another project's. They follow whole after the task, under the mark they have now.\n\n#7 Fix the parser\n`,
    );
    expect(stale.out().indexOf("It fails on empty input.")).toBeLessThan(
      stale.out().indexOf(`\nRules ${mark}: `),
    );
    // Without a mark nothing moves: the rules' own first line stands after the task.
    expect(h.out().indexOf("It fails on empty input.")).toBeLessThan(
      h.out().indexOf(`\nRules ${mark}: `),
    );
    expect(h.out().split("\n").slice(0, 3).join("\n")).not.toContain("Rules ");
    expect(stale.out()).toContain("Ask before pushing.");
    expect(stale.out()).toContain("Read these.");
    // --json carries the rules either way: a program reads what it is given.
    const heldJson = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["take", "7", "--rules", mark, "--json"], heldJson.io)).toBe(EXIT.ok);
    expect(JSON.parse(heldJson.out())).toMatchObject({ rules: { ...RULES, mark } });
    // A take that named its project, as one in a desk does, names it in the two reads too:
    // without it a desk reads the organization's pack, which may be another than the project's.
    const elsewhere = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["take", "7", "--project", "web"], elsewhere.io)).toBe(EXIT.ok);
    expect(elsewhere.out()).toContain(
      "\nFirst, the job's skill: console skill <path> --project web for the one the task names; else console skills --kinds --project web says whether the pack has skills for a job of this kind, and how one is found. Of another kind, or where none fits, go on.\n",
    );
    // A run open on the task is ended by no take unasked: the board cannot know whether its
    // agent still runs, and a fresh context told a number has read nothing of it. Begun through
    // this sign-in, in an earlier session say, the take goes on with it, and begins nothing: the
    // task, the rules and the commands of a run as any take prints them, the run's own id, and
    // the decision it waits for.
    const ON_TASK = `GET ${IN}/runs?task=${TASK.id}&open=true&brief=true`;
    const MINE_ON_TASK = `GET ${IN}/runs?task=${TASK.id}&open=true&mine=true&brief=true`;
    const waiting = { ...RUN, startedAt: "2026-10-08T09:00:00.000Z", waitingFor: DECISION.id };
    const busy = (open: unknown[], mine: unknown[]) =>
      fakeConsole({
        [`GET ${IN}/tasks/7`]: { body: { ...TASK, state: "in_progress", openRuns: open.length } },
        [ON_TASK]: { body: { more: false, items: open } },
        [MINE_ON_TASK]: { body: { more: false, items: mine } },
        [`GET ${IN}/runs/${RUN.id}`]: { body: waiting },
        [`POST ${IN}/runs`]: { status: 201, body: RUN },
        [`GET ${IN}/rules`]: { body: RULES },
        "GET /api/v1/me": { body: ME },
        [`GET ${IN}/tasks/${TASK.id}/comments`]: { body: { items: [] } },
        [OPEN_RUNS]: { body: { more: false, items: [RUN] } },
      });
    const own = busy([waiting], [waiting]);
    const goesOn = harness({ fetch: own.fetch, env: SIGNED_IN });
    expect(await runCli(["take", "7"], goesOn.io), goesOn.err()).toBe(EXIT.ok);
    expect(own.calls.map((call) => call.key)).not.toContain(`POST ${IN}/runs`);
    expect(goesOn.out()).toMatch(
      new RegExp(
        `^Run ${RUN.id} on #7 Fix the parser goes on: it was open, begun through this sign-in at 2026-10-08T09:00:00\\.000Z as "Claude Code" for alice, and no run began\\. It waits for decision ${DECISION.id}: console decision ${DECISION.id} reads it\\.\\n`,
      ),
    );
    expect(goesOn.out()).toContain(`\nrun id: ${RUN.id}  task id: ${TASK.id}  (task #7)\n`);
    expect(goesOn.out()).toContain("Ask before pushing.");
    expect(goesOn.out()).toContain("\nSay how it goes: ");
    expect(goesOn.out()).not.toContain("is over now");
    // Begun by another member, or through another of the person's agents: refused, with whose
    // it is, since when, and the whole line that takes the task all the same.
    const theirs = { ...RUN, person: BOB, agent: "Codex on the laptop" };
    const others = busy([theirs], []);
    const refused = harness({ fetch: others.fetch, env: SIGNED_IN });
    expect(await runCli(["take", "7", "--project", "web"], refused.io)).toBe(EXIT.failed);
    expect(refused.out()).toBe("");
    expect(refused.err()).toContain(
      `run.open: a run this sign-in did not begin is open on #7, and a take would end it:\n  ${RUN.id}  running  Codex on the laptop for bob  task #7  (0 reports, 0 artifacts, last heard ${WHEN}), begun ${WHEN}\nAnother member's agent may still be at it, which the board cannot tell.\nTo end it and begin yours all the same: console take 7 --project web --over\n`,
    );
    expect(others.calls.map((call) => call.key)).not.toContain(`POST ${IN}/runs`);
    const ownAway = busy([{ ...RUN, agent: "Codex on the desk" }], []);
    const mineElsewhere = harness({ fetch: ownAway.fetch, env: SIGNED_IN });
    expect(await runCli(["take", "7"], mineElsewhere.io)).toBe(EXIT.failed);
    expect(mineElsewhere.err()).toContain(
      `\nIt is yours, begun through another of your agents or before a new sign-in: go on with it by its id, --run ${RUN.id} on each command on it; console run ${RUN.id} reads it.\nTo end it and begin yours all the same: console take 7 --over\n`,
    );
    // --over takes the task as a take did before: the run open on it ends, and that is said.
    const overTaken = busy([theirs], []);
    const over = harness({ fetch: overTaken.fetch, env: SIGNED_IN });
    expect(await runCli(["take", "7", "--over"], over.io)).toBe(EXIT.ok);
    expect(over.out()).toContain("A run that was open on it is over now");
    expect(overTaken.calls.map((call) => call.key)).toContain(`POST ${IN}/runs`);
    expect(overTaken.calls.map((call) => call.key)).not.toContain(ON_TASK);
    // Another run of the token open in the project: said, with the id to say from here on,
    // before the first report meets the refusal.
    const beside = fakeConsole({
      [`GET ${IN}/tasks/7`]: { body: TASK },
      [`POST ${IN}/runs`]: { status: 201, body: RUN },
      [`GET ${IN}/rules`]: { body: RULES },
      "GET /api/v1/me": { body: ME },
      [`GET ${IN}/tasks/${TASK.id}/comments`]: { body: { items: [] } },
      [OPEN_RUNS]: {
        body: {
          more: false,
          items: [RUN, { ...RUN, id: "0199c4d8-0000-7000-8000-000000000021", taskNumber: 9 }],
        },
      },
    });
    const two = harness({ fetch: beside.fetch, env: SIGNED_IN });
    expect(await runCli(["take", "7"], two.io)).toBe(EXIT.ok);
    expect(two.out()).toContain(
      `Other runs of yours are open in this project (#9): say which run on report, hand-in, ask, finish and fail, --run ${RUN.id} for this one.`,
    );
  });

  it("writes a task and takes it in one command, the number first, with --take", async () => {
    // Work given in chat is written and taken at once: a session that sends its commands
    // together cannot read a number between them, and another agent writes on the same board.
    const READY = { ...TASK, state: "ready" };
    const table = {
      [`POST ${IN}/tasks`]: { status: 201, body: READY },
      [`POST ${IN}/runs`]: { status: 201, body: RUN },
      [`GET ${IN}/rules`]: { body: RULES },
      "GET /api/v1/me": { body: ME },
      [`GET ${IN}/tasks/${TASK.id}`]: { body: TASK },
      [`GET ${IN}/tasks/${TASK.id}/comments`]: { body: { items: [] } },
      [OPEN_RUNS]: { body: { more: false, items: [RUN] } },
    };
    const { fetch, calls } = fakeConsole(table);
    const h = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        [
          "task",
          "new",
          "Fix the parser",
          "--body",
          "It fails.",
          "--category",
          "engineering",
          "--take",
        ],
        h.io,
      ),
    ).toBe(EXIT.ok);
    // The task first, as task new prints it, then the take, as take prints it.
    expect(
      h
        .out()
        .startsWith(
          `Task #7 written: Fix the parser\ntask id: ${TASK.id}\nRun ${RUN.id} began on #7 Fix the parser, as "Claude Code" for alice. The task is in progress and theirs.\nrun id: ${RUN.id}  task id: ${TASK.id}  (task #7)\n`,
        ),
    ).toBe(true);
    expect(h.out()).toContain("Ask before pushing.");
    expect(h.out()).toContain("Say how it goes");
    // The task's lines as a take has them, without the body this command has just written: a
    // line says so in its place, with the command that prints it (ADR-0218).
    expect(h.out()).not.toContain("It fails");
    expect(h.out()).toContain(
      `\n#7 Fix the parser\nstate: ready  priority: high  owner: alice  workers: nobody\nid: ${TASK.id}\npage: https://console.test/projects/web/tasks/7\nbody: as this command wrote it, left out here; console task 7 prints it\n\ncomments: none\n`,
    );
    // Work given in chat is written and taken in one command, and begins with its skill as
    // any take does (ADR-0176).
    expect(h.out()).toContain("\nFirst, the job's skill: console skill <path> for the one");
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
    // The mark and the agent's name go to the take, as console take has them.
    const ruled = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["rules", "--json"], ruled.io)).toBe(EXIT.ok);
    const mark = (JSON.parse(ruled.out()) as { mark: string }).mark;
    const held = fakeConsole(table);
    const again = harness({ fetch: held.fetch, env: SIGNED_IN });
    expect(
      await runCli(
        ["task", "new", "Fix the parser", "--take", "--rules", mark, "--agent", "Codex"],
        again.io,
      ),
    ).toBe(EXIT.ok);
    expect(again.out()).toContain(
      `\nrun id: ${RUN.id}  task id: ${TASK.id}  (task #7)\nRules ${mark}: left out, since they stand as this session read them. console rules prints them.\n`,
    );
    expect(again.out()).not.toContain("Ask before pushing.");
    expect(held.calls[1]?.body).toEqual({ taskId: TASK.id, agent: "Codex" });
    // A state said is the state written, where a run may begin on it.
    const idea = fakeConsole(table);
    expect(
      await runCli(
        ["task", "new", "Fix the parser", "--state", "idea", "--take"],
        harness({ fetch: idea.fetch, env: SIGNED_IN }).io,
      ),
    ).toBe(EXIT.ok);
    expect(idea.calls[0]?.body).toEqual({ title: "Fix the parser", state: "idea" });
    // --json carries both: the task as it was written, and what a take answers.
    const asJson = harness({ fetch: fakeConsole(table).fetch, env: SIGNED_IN });
    expect(await runCli(["task", "new", "Fix the parser", "--take", "--json"], asJson.io)).toBe(
      EXIT.ok,
    );
    expect(JSON.parse(asJson.out())).toEqual({
      written: READY,
      run: RUN,
      task: TASK,
      comments: [],
      rules: { ...RULES, mark },
    });
    // A task that cannot be taken is not written to be: refused before anything is sent.
    for (const state of ["done", "dropped"]) {
      const closed = fakeConsole(table);
      const refused = harness({ fetch: closed.fetch, env: SIGNED_IN });
      expect(
        await runCli(["task", "new", "Fix the parser", "--state", state, "--take"], refused.io),
        state,
      ).toBe(EXIT.usage);
      expect(refused.err()).toContain(`A task written as ${state} is not taken`);
      expect(closed.calls).toHaveLength(0);
    }
    // The mark and the agent's name are a take's: without --take they are not understood.
    for (const args of [
      ["--rules", mark],
      ["--agent", "Codex"],
    ]) {
      const alone = fakeConsole(table);
      const lone = harness({ fetch: alone.fetch, env: SIGNED_IN });
      expect(await runCli(["task", "new", "Fix the parser", ...args], lone.io)).toBe(EXIT.usage);
      expect(lone.err()).toContain("--rules and --agent go with --take");
      expect(alone.calls).toHaveLength(0);
    }
    // The take refused after the task was written: said with the number, so that the task is
    // taken by it and not written a second time.
    const failing = fakeConsole({
      ...table,
      [`POST ${IN}/runs`]: {
        status: 500,
        body: { error: { code: "internal", message: "Something failed." } },
      },
    });
    const half = harness({ fetch: failing.fetch, env: SIGNED_IN });
    expect(await runCli(["task", "new", "Fix the parser", "--take"], half.io)).toBe(EXIT.failed);
    expect(half.out()).toBe(`Task #7 written: Fix the parser\ntask id: ${TASK.id}\n`);
    expect(half.err()).toBe(
      "Task #7 is written and was not taken: it stands on the board as written. Take it with console take 7, and do not write it again. What the take ended on:\ninternal: Something failed.\n",
    );
    expect(failing.calls.filter((call) => call.key === `POST ${IN}/tasks`)).toHaveLength(1);
    const halfJson = harness({ fetch: failing.fetch, env: SIGNED_IN });
    expect(await runCli(["task", "new", "Fix the parser", "--take", "--json"], halfJson.io)).toBe(
      EXIT.failed,
    );
    expect(JSON.parse(halfJson.out())).toEqual({ written: READY });
    expect(halfJson.err()).toContain("Task #7 is written and was not taken");
    // The run begun and the reading of what a take prints refused: the task is taken, and is
    // not to be taken again, which would end the run that has just begun.
    const unread = fakeConsole({
      ...table,
      [`GET ${IN}/rules`]: {
        status: 500,
        body: { error: { code: "internal", message: "Something failed." } },
      },
    });
    const begun = harness({ fetch: unread.fetch, env: SIGNED_IN });
    expect(await runCli(["task", "new", "Fix the parser", "--take"], begun.io)).toBe(EXIT.failed);
    expect(begun.out()).toBe(`Task #7 written: Fix the parser\ntask id: ${TASK.id}\n`);
    expect(begun.err()).toBe(
      `Task #7 is written and taken, run ${RUN.id}, and what a take prints of it was not read. Do not write it or take it again: console task 7 shows the task, console rules the rules. What the reading ended on:\ninternal: Something failed.\n`,
    );
    const begunJson = harness({ fetch: unread.fetch, env: SIGNED_IN });
    expect(await runCli(["task", "new", "Fix the parser", "--take", "--json"], begunJson.io)).toBe(
      EXIT.failed,
    );
    expect(JSON.parse(begunJson.out())).toEqual({ written: READY, run: RUN });
    // Without --take, a task is written as before, and nothing is taken.
    const plain = fakeConsole(table);
    const written = harness({ fetch: plain.fetch, env: SIGNED_IN });
    expect(await runCli(["task", "new", "Fix the parser"], written.io)).toBe(EXIT.ok);
    // The number first, then where the task stands as the console wrote it, with the address
    // of its page, for the person told of it; never the body, which the caller has just typed
    // (ADR-0218).
    expect(written.out()).toBe(
      `Task #7 written: Fix the parser\ntask id: ${TASK.id}\nstate: ready  priority: high  owner: alice  workers: nobody\npage: https://console.test/projects/web/tasks/7\n`,
    );
    expect(plain.calls.map((call) => call.key)).toEqual([`POST ${IN}/tasks`]);
    expect(plain.calls[0]?.body).toEqual({ title: "Fix the parser" });
  });

  it("reports on the one open run, and asks which when there are several or none", async () => {
    const { fetch, calls } = fakeConsole({
      [OPEN_RUNS]: { body: { more: false, items: [RUN] } },
      [`POST ${IN}/runs/${RUN.id}/reports`]: {
        status: 201,
        body: { ...RUN, reports: [{ id: RUN.id, body: "# Found it", createdAt: WHEN }] },
      },
    });
    const h = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["report", "# Found it"], h.io)).toBe(EXIT.ok);
    expect(h.out()).toBe(`Reported on run ${RUN.id}: 1 report so far.\n`);
    expect(calls[1]?.body).toEqual({ body: "# Found it" });

    const several = fakeConsole({
      [OPEN_RUNS]: {
        body: { more: false, items: [RUN, { ...RUN, id: "0199c4d8-0000-7000-8000-000000000021" }] },
      },
    });
    const s = harness({ fetch: several.fetch, env: SIGNED_IN });
    expect(await runCli(["report", "which?"], s.io)).toBe(EXIT.failed);
    expect(s.err()).toContain("--run <id>");
    const none = fakeConsole({
      [OPEN_RUNS]: { body: { more: false, items: [] } },
      "GET /api/v1/me": { body: ME },
      [`GET ${IN}/runs?open=true&person=${PERSON.id}&brief=true`]: {
        body: { more: false, items: [] },
      },
    });
    const n = harness({ fetch: none.fetch, env: SIGNED_IN });
    expect(await runCli(["report", "to nobody"], n.io)).toBe(EXIT.failed);
    expect(n.err()).toContain("console take <number>");
    const named = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["report", "named", "--run", RUN.id], named.io)).toBe(EXIT.ok);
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
      [OPEN_RUNS]: { body: { more: false, items: [] } },
      "GET /api/v1/me": { body: ME },
      [OTHERS]: { body: { more: false, items: [waiting] } },
    });
    // Every command on a run says the same: the run is there, and --run goes on with it.
    for (const args of [
      ["report", "x"],
      ["hand-in", "https://example.test/x"],
      ["ask", "Which?", "--option", "a", "--option", "b"],
      ["finish"],
      ["fail"],
    ]) {
      const h = harness({ fetch: one.fetch, env: SIGNED_IN });
      expect(await runCli(args, h.io), args.join(" ")).toBe(EXIT.failed);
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
      [OPEN_RUNS]: { body: { more: false, items: [] } },
      "GET /api/v1/me": { body: ME },
      [OTHERS]: { body: { more: false, items: [waiting, second] } },
    });
    const several = harness({ fetch: two.fetch, env: SIGNED_IN });
    expect(await runCli(["report", "x"], several.io)).toBe(EXIT.failed);
    expect(several.err()).toContain(
      "2 of yours begun through another agent, or before a new sign-in, are open:",
    );
    expect(several.err()).toContain(`  ${waiting.id}  waiting`);
    expect(several.err()).toContain(`  ${second.id}  waiting`);
    expect(several.err()).toContain("Go on with one of them: add --run <id> to the command.");
    // None of the person's is open: the words of before, which do say to take a task.
    const nobodys = fakeConsole({
      [OPEN_RUNS]: { body: { more: false, items: [] } },
      "GET /api/v1/me": { body: ME },
      [OTHERS]: { body: { more: false, items: [] } },
    });
    const none = harness({ fetch: nobodys.fetch, env: SIGNED_IN });
    expect(await runCli(["report", "x"], none.io)).toBe(EXIT.failed);
    expect(none.err()).toBe(
      "run.none: no run of yours is open in this project. Take a task first: console take <number>; or name a run: --run <id>\n",
    );
    // A console that does not answer the looking is no other refusal: the words of before.
    const mute = fakeConsole({
      [OPEN_RUNS]: { body: { more: false, items: [] } },
      "GET /api/v1/me": MISSING,
    });
    const m = harness({ fetch: mute.fetch, env: SIGNED_IN });
    expect(await runCli(["report", "x"], m.io)).toBe(EXIT.failed);
    expect(m.err()).toContain("run.none: no run of yours is open in this project.");
  });

  it("lists with --mine the person's runs, whichever of their agents began them", async () => {
    const MINE = `GET ${IN}/runs?person=${PERSON.id}&limit=50&offset=0`;
    const { fetch } = fakeConsole({
      [`${MINE}&brief=true`]: { body: { more: false, items: [RUN] } },
      [MINE]: { body: { more: false, items: [] } },
      "GET /api/v1/me": { body: ME },
      [`GET ${IN}/runs?limit=50&offset=0&brief=true`]: { body: { more: false, items: [] } },
    });
    const listed = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["runs", "--mine"], listed.io)).toBe(EXIT.ok);
    expect(listed.out()).toMatch(new RegExp(`^${RUN.id}  running  Claude Code for alice.*\\n$`));
    const json = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["runs", "--mine", "--json"], json.io)).toBe(EXIT.ok);
    expect(JSON.parse(json.out())).toEqual({ more: false, items: [] });
    const all = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["runs"], all.io)).toBe(EXIT.ok);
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
    const { fetch, calls } = fakeConsole({
      [OPEN_RUNS]: { body: { more: false, items: [RUN] } },
      [`POST ${IN}/runs/${RUN.id}/artifacts`]: { status: 201, body: RUN },
      [`POST ${IN}/runs/${RUN.id}/files`]: { status: 201, body: handedIn },
      [`GET ${IN}/runs/${RUN.id}`]: { body: handedIn },
    });
    const bytes = new TextEncoder().encode("# Notes\n\n");
    const io = () =>
      harness({
        fetch,
        env: SIGNED_IN,
        readBytes: async (path) => {
          if (path !== "out/notes.md") {
            throw new Error("no such file");
          }
          return bytes;
        },
      });
    const link = io();
    expect(await runCli(["hand-in", "https://github.com/acme/app/pull/3"], link.io)).toBe(EXIT.ok);
    expect(calls[1]?.body).toEqual({ url: "https://github.com/acme/app/pull/3" });
    const file = io();
    expect(await runCli(["hand-in", "out/notes.md", "--label", "the report"], file.io)).toBe(
      EXIT.ok,
    );
    expect(file.out()).toBe(
      `Handed in the file notes.md (${bytes.byteLength} bytes) on run ${RUN.id}: 1 artifact so far.\n`,
    );
    const form = calls[3]?.init?.body;
    expect(form).toBeInstanceOf(FormData);
    const part = (form as FormData).get("file");
    expect(part).toBeInstanceOf(File);
    expect((part as File).name).toBe("notes.md");
    expect((part as File).type).toBe("text/markdown");
    expect((form as FormData).get("label")).toBe("the report");
    const missing = io();
    expect(await runCli(["hand-in", "out/missing.bin"], missing.io)).toBe(EXIT.failed);
    expect(missing.err()).toContain("No file could be read at out/missing.bin");
    const shown = io();
    expect(await runCli(["run", RUN.id], shown.io)).toBe(EXIT.ok);
    expect(shown.out()).toContain(
      `the report: notes.md (10 bytes, text/markdown; read at ${ORIGIN}${IN}/files/0199c4d8-0000-7000-8000-000000000022; console file 0199c4d8-0000-7000-8000-000000000022)`,
    );
  });

  it("says something in the discussion on a task, with files put in as the parts of one form", async () => {
    const written = { ...COMMENT, author: PERSON, agent: null, body: "Done; see the two shots." };
    const { fetch, calls } = fakeConsole({
      [`GET ${IN}/tasks/7`]: { body: TASK },
      [`POST ${IN}/tasks/${TASK.id}/comments`]: { status: 201, body: written },
    });
    const bytes = new Uint8Array([137, 80, 78, 71]);
    const io = () =>
      harness({
        fetch,
        env: SIGNED_IN,
        readBytes: async (path) => {
          if (!path.startsWith("shots/")) {
            throw new Error("no such file");
          }
          return bytes;
        },
        readFile: async () => "From the file.\n",
      });
    const plain = io();
    expect(await runCli(["comment", "7", "The parser is fine."], plain.io)).toBe(EXIT.ok);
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
    const wordsOnly = harness({ fetch: bare.fetch, env: SIGNED_IN });
    expect(await runCli(["comment", "7", "The parser is fine."], wordsOnly.io)).toBe(EXIT.ok);
    expect(wordsOnly.out()).toBe("Commented on #7 Fix the parser.\n");
    // --json is the console's own answer, as before.
    const asJson = harness({ fetch: bare.fetch, env: SIGNED_IN });
    expect(await runCli(["comment", "7", "The parser is fine.", "--json"], asJson.io)).toBe(
      EXIT.ok,
    );
    expect(JSON.parse(asJson.out())).toEqual({ ...written, files: [] });
    const pictured = io();
    expect(
      await runCli(
        [
          "comment",
          "7",
          "Done; see the two shots.",
          "--attach",
          "shots/a.png",
          "--attach",
          "shots/b.webp",
        ],
        pictured.io,
      ),
    ).toBe(EXIT.ok);
    const form = calls[3]?.init?.body;
    expect(form).toBeInstanceOf(FormData);
    expect((form as FormData).get("body")).toBe("Done; see the two shots.");
    const parts = (form as FormData).getAll("file");
    expect(parts.map((part) => (part as File).name)).toEqual(["a.png", "b.webp"]);
    expect(parts.map((part) => (part as File).type)).toEqual(["image/png", "image/webp"]);
    const fromFile = io();
    expect(await runCli(["comment", "7", "--file", "notes.md"], fromFile.io)).toBe(EXIT.ok);
    expect(calls[5]?.body).toEqual({ body: "From the file.\n" });
    const nothing = io();
    expect(await runCli(["comment", "7"], nothing.io)).toBe(EXIT.usage);
    expect(nothing.err()).toContain("Say something, or attach a file.");
    const missing = io();
    expect(await runCli(["comment", "7", "--attach", "elsewhere/x.png"], missing.io)).toBe(
      EXIT.failed,
    );
    expect(missing.err()).toContain("No file could be read at elsewhere/x.png");
  });

  it("reads a file of the project by its id and writes it on this machine, where it says", async () => {
    const bytes = new Uint8Array([137, 80, 78, 71, 13, 10]);
    const fileId = COMMENT.files[0]?.id ?? "";
    const fetch: CliIo["fetch"] = async (url) => {
      if (url !== `${ORIGIN}${IN}/files/${fileId}`) {
        return new Response(JSON.stringify({ error: { code: "file.not_found", message: "no" } }), {
          status: 404,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(bytes, {
        status: 200,
        headers: {
          "content-type": "image/png",
          "content-disposition": `inline; filename="screen.png"; filename*=UTF-8''screen.png`,
        },
      });
    };
    const written: { path: string; name: string; size: number }[] = [];
    const io = () =>
      harness({
        fetch,
        env: SIGNED_IN,
        writeBytes: async (path, data, name) => {
          written.push({ path, name, size: data.byteLength });
          return `/work/app/${path === "." ? name : path}`;
        },
      });
    const here = io();
    expect(await runCli(["file", fileId], here.io)).toBe(EXIT.ok);
    expect(written).toEqual([{ path: "screen.png", name: "screen.png", size: 6 }]);
    expect(here.out()).toBe("Saved screen.png (6 bytes, image/png) at /work/app/screen.png\n");
    const there = io();
    expect(await runCli(["file", fileId, "--out", "shots/seen.png"], there.io)).toBe(EXIT.ok);
    expect(written[1]).toEqual({ path: "shots/seen.png", name: "screen.png", size: 6 });
    const nowhere = io();
    expect(await runCli(["file", "0199c4d8-0000-7000-8000-000000000099"], nowhere.io)).toBe(
      EXIT.failed,
    );
    expect(nowhere.err()).toContain("file.not_found");
  });

  it("reads a picture's preview in place of its file, and says where the file itself came instead (ADR-0287)", async () => {
    const fileId = COMMENT.files[0]?.id ?? "";
    const asked: string[] = [];
    const fetch: CliIo["fetch"] = async (url) => {
      asked.push(url);
      const drawn = url.endsWith("?preview=1024");
      return new Response(new Uint8Array(drawn ? [255, 216, 255] : [71, 73, 70, 56]), {
        status: 200,
        headers: drawn
          ? {
              "content-type": "image/jpeg",
              "content-disposition": `inline; filename="screen.jpg"`,
              "x-preview": "1024",
            }
          : {
              "content-type": "image/gif",
              "content-disposition": `inline; filename="screen.gif"`,
              "x-preview": "none",
              "x-preview-reason": "unsupported",
            },
      });
    };
    const written: string[] = [];
    const io = () =>
      harness({
        fetch,
        env: SIGNED_IN,
        writeBytes: async (path, _data, name) => {
          written.push(name);
          return `/work/app/${path}`;
        },
      });
    const drawn = io();
    expect(await runCli(["file", fileId, "--preview", "1024"], drawn.io)).toBe(EXIT.ok);
    expect(asked.at(-1)).toBe(`${ORIGIN}${IN}/files/${fileId}?preview=1024`);
    expect(written.at(-1)).toBe("screen.jpg");
    expect(drawn.out()).toBe(
      "Saved screen.jpg (3 bytes, image/jpeg) at /work/app/screen.jpg: its preview, 1024 pixels on the longer side\n",
    );
    const itself = io();
    expect(
      await runCli(
        ["file", fileId, "--decision", DECISION.id, "--preview", "512", "--json"],
        itself.io,
      ),
    ).toBe(EXIT.ok);
    expect(asked.at(-1)).toContain(`/decisions/${DECISION.id}/files/${fileId}?preview=512`);
    expect(JSON.parse(itself.out())).toMatchObject({
      name: "screen.gif",
      preview: "none",
      reason: "unsupported",
    });
    const wrong = io();
    expect(await runCli(["file", fileId, "--preview", "700"], wrong.io)).toBe(EXIT.usage);
    expect(wrong.err()).toContain("--preview: one of 512, 1024, 1600, 2048");
  });

  it("saves a file under the last segment of the name it was given, never where the name points", async () => {
    const fileId = COMMENT.files[0]?.id ?? "";
    const named =
      (name: string): CliIo["fetch"] =>
      async () =>
        new Response(new Uint8Array([1, 2, 3]), {
          status: 200,
          headers: {
            "content-type": "application/octet-stream",
            "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
          },
        });
    const written: { path: string; name: string; keep: boolean | undefined }[] = [];
    for (const [name, saved] of [
      ["../../.bashrc", ".bashrc"],
      [String.raw`..\..\AppData\evil.cmd`, "evil.cmd"],
      ["C:evil.txt", "C_evil.txt"],
      ["notes.txt:hidden", "notes.txt_hidden"],
      ["..", "file"],
      ["NUL.txt", "_NUL.txt"],
    ] as const) {
      const here = harness({
        fetch: named(name),
        env: SIGNED_IN,
        writeBytes: async (path, _data, given, options) => {
          written.push({ path, name: given, keep: options?.keep });
          return `/work/app/${path}`;
        },
      });
      expect(await runCli(["file", fileId], here.io), name).toBe(EXIT.ok);
      expect(written.at(-1), name).toEqual({ path: saved, name: saved, keep: true });
    }
    expect(savedName("report, final.pdf")).toBe("report, final.pdf");
    expect(savedName("tab\there.txt")).toBe("tab_here.txt");
    expect(savedName("dir/", "answer")).toBe("answer");
  });

  it("reads a body from a file or from standard input", async () => {
    const { fetch, calls } = fakeConsole({
      [OPEN_RUNS]: { body: { more: false, items: [RUN] } },
      [`POST ${IN}/runs/${RUN.id}/reports`]: { status: 201, body: RUN },
    });
    const file = harness({ fetch, env: SIGNED_IN, readFile: async (path) => `from ${path}` });
    expect(await runCli(["report", "--file", "notes.md"], file.io)).toBe(EXIT.ok);
    expect(calls[1]?.body).toEqual({ body: "from notes.md" });
    const piped = harness({ fetch, env: SIGNED_IN, readStdin: async () => "from stdin\n" });
    expect(await runCli(["report", "-"], piped.io)).toBe(EXIT.ok);
    expect(calls[3]?.body).toEqual({ body: "from stdin\n" });
    const nothing = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["report"], nothing.io)).toBe(EXIT.usage);
  });

  it("ends a run as finished, failed or abandoned", async () => {
    const END = `POST ${IN}/runs/${RUN.id}/end`;
    const READ = `GET ${IN}/tasks/${TASK.id}`;
    const { fetch, calls } = fakeConsole({
      [OPEN_RUNS]: { body: { more: false, items: [RUN] } },
      [END]: { body: { ...RUN, status: "finished", summary: "Done." } },
      [READ]: { body: { ...TASK, state: "in_review", reviewer: COMMENT.author } },
    });
    const h = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["finish", "--summary", "Done."], h.io)).toBe(EXIT.ok);
    // The task as read once the run is over, not what the command supposed of it.
    expect(h.out()).toBe(
      `Run ${RUN.id} finished; task #${TASK.number} is in_review now, and waits for bob's verdict.\n`,
    );
    expect(calls[1]?.body).toEqual({ status: "finished", summary: "Done." });
    expect(await runCli(["fail"], harness({ fetch, env: SIGNED_IN }).io)).toBe(EXIT.ok);
    expect(calls[4]?.body).toEqual({ status: "failed" });
    expect(await runCli(["abandon", RUN.id], harness({ fetch, env: SIGNED_IN }).io)).toBe(EXIT.ok);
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
        [OPEN_RUNS]: { body: { more: false, items: [RUN] } },
        [END]: { body: { ...RUN, status, endedAt: WHEN } },
        [READ]: { body: { ...TASK, state, reviewer: COMMENT.author } },
      });
    const said = async (args: string[], console_: ReturnType<typeof fakeConsole>) => {
      const h = harness({ fetch: console_.fetch, env: SIGNED_IN });
      expect(await runCli(args, h.io), h.err()).toBe(EXIT.ok);
      return h.out();
    };
    // A console leaves the task at work where a person moved it meanwhile or another run is
    // open on it: said as it is.
    expect(await said(["fail", "--summary", "No."], leaving("failed", "in_progress"))).toBe(
      `Run ${RUN.id} failed; task #7 is in_progress now.\n`,
    );
    expect(await said(["abandon"], leaving("abandoned", "in_progress"))).toBe(
      `Run ${RUN.id} abandoned; task #7 is in_progress now.\n`,
    );
    // A console of now sends the task of a failed run to review.
    const reviewed = leaving("failed", "in_review");
    expect(await said(["fail"], reviewed)).toBe(
      `Run ${RUN.id} failed; task #7 is in_review now, and waits for bob's verdict.\n`,
    );
    // Read after the run is ended, not before: what the end made of the task is what is said.
    expect(reviewed.calls.map((call) => call.key)).toEqual([OPEN_RUNS, END, READ]);
    // And puts the task of a run given up back as the take found it: ready, or an idea.
    expect(await said(["abandon"], leaving("abandoned", "ready"))).toBe(
      `Run ${RUN.id} abandoned; task #7 is ready now.\n`,
    );
    expect(await said(["abandon", RUN.id], leaving("abandoned", "idea"))).toBe(
      `Run ${RUN.id} abandoned; task #7 is idea now.\n`,
    );
    // A person moved it meanwhile: where they put it.
    expect(await said(["fail"], leaving("failed", "done"))).toBe(
      `Run ${RUN.id} failed; task #7 is done now.\n`,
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
        [OPEN_RUNS]: { body: { more: false, items: [RUN] } },
        [END]: { body: { ...RUN, status, endedAt: WHEN } },
        [READ]: {
          status: 500,
          body: { error: { code: "internal", message: "Something failed." } },
        },
      });
      const h = harness({ fetch: unread.fetch, env: SIGNED_IN });
      expect(await runCli([...args], h.io)).toBe(EXIT.failed);
      expect(h.out()).toBe("");
      expect(h.err()).toBe(
        `Run ${RUN.id} ${status}, and where that left task #7 was not read. The run is over: do not end it again. console task 7 shows the task. What the reading ended on:\ninternal: Something failed.\n`,
      );
    }
  });
});
