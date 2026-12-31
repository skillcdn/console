import { describe, expect, it } from "vitest";
import { aProjectRef, idOf } from "../testing/fixtures.js";
import { type CliIo, EXIT } from "./cli.js";
import {
  ANSWERED,
  BOB,
  CATEGORY,
  COMMENT,
  DECISION,
  GOAL,
  ME,
  PERSON,
  PROJECT,
  RUN,
  TASK,
  WHEN,
  WHEN_SAID,
} from "./testing/board.js";
import {
  fakeConsole,
  IN,
  MISSING,
  memoryStore,
  OPEN_RUNS,
  ORIGIN,
  one,
  pageOf,
  peopleOf,
  refusalOf,
  SIGNED_IN,
  TWO_CONSOLES,
  UNBOUND,
} from "./testing/cli.js";

// Tasks, goals and the week, on the command line.

describe("the plan on the command line", () => {
  /** Noon on 2026-10-11 by this machine's clock: the day the tests count from. */
  const NOON = Date.parse("2026-10-11T12:00:00");

  it("narrows the tasks by what is due, one's own, a category and a goal", async () => {
    const { calls, cli, refuses } = fakeConsole({
      "GET /api/v1/me": { body: ME },
      [`GET ${IN}/tasks?open=true&worker=${PERSON.id}&dueBy=2026-10-10&limit=50&offset=0&brief=true`]:
        pageOf({ ...TASK, dueOn: "2026-10-01" }),
      [`GET ${IN}/tasks?open=true&category=engineering&goal=${GOAL.id}&limit=50&offset=0&brief=true`]:
        pageOf(),
      [`GET ${IN}/tasks?category=engineering&limit=50&offset=0&brief=true`]: pageOf(),
      [`GET ${IN}/tasks?state=done&limit=50&offset=0&brief=true`]: pageOf(),
      [`GET ${IN}/tasks?open=true&dueBy=2026-10-17&limit=50&offset=0&brief=true`]: pageOf(TASK),
      [`GET ${IN}/tasks?open=true&unassigned=true&limit=50&offset=0&brief=true`]: pageOf(TASK),
      [`GET ${IN}/tasks?q=fix+parser&limit=50&offset=0&brief=true`]: pageOf(TASK),
      [`GET ${IN}/tasks?open=true&q=fix+parser&limit=50&offset=0&brief=true`]: pageOf(TASK),
      [`GET ${IN}/tasks?q=docs+README+typo&limit=50&offset=0&brief=true`]: pageOf(),
      [`GET ${IN}/tasks?q=README&limit=50&offset=0&brief=true`]: pageOf(),
    });
    // A search that finds nothing says what it looked for and how: every word must be in a
    // title, so three words found nothing where one of them would have found the task, and an
    // agent that read "No tasks." wrote the same work a second time.
    const missed = await cli('tasks --search "docs README typo"', { now: () => NOON });
    expect(missed.out()).toBe(
      `No tasks: no title holds every word of "docs README typo". Fewer words find more: one word of the thing's name, in the language the board is written in.\n`,
    );
    const one = await cli("tasks --search README", { now: () => NOON });
    expect(one.out()).toBe('No tasks: no title holds "README".\n');
    const overdue = await cli("tasks --mine --due overdue", { now: () => NOON });
    expect(overdue.out()).toBe("#7  ready  high  Fix the parser  (owner alice; due 2026-10-01)\n");
    const narrow = await cli(`tasks --category engineering --goal ${GOAL.id}`, {
      now: () => NOON,
    });
    // The open ones, and that they are (ADR-0218): what is done is asked for, by --all, by its
    // state, or by a search, which looks through all.
    expect(narrow.out()).toBe("No open tasks. --all lists those done or dropped too.\n");
    const all = await cli("tasks --category engineering --all", { now: () => NOON });
    expect(all.out()).toBe("No tasks.\n");
    const done = await cli("tasks --state done", { now: () => NOON });
    expect(done.out()).toBe("No tasks.\n");
    await refuses("tasks --open --all", "Say one: the open ones are listed as it is", {
      now: () => NOON,
    });
    await cli("tasks --due week", { now: () => NOON });
    expect(calls.at(-1)?.key).toBe(
      `GET ${IN}/tasks?open=true&dueBy=2026-10-17&limit=50&offset=0&brief=true`,
    );
    await refuses("tasks --due soon", "Not a day: soon", { now: () => NOON });
    const nobodys = await cli("tasks --unassigned", { now: () => NOON });
    expect(calls.at(-1)?.key).toBe(
      `GET ${IN}/tasks?open=true&unassigned=true&limit=50&offset=0&brief=true`,
    );
    expect(nobodys.out()).toBe(
      "#7  ready  high  Fix the parser  (owner alice)\nOnly the open ones: --all lists those done or dropped too.\n",
    );
    await refuses("tasks --mine --unassigned", "--unassigned", { now: () => NOON });
    // The words of a title find a task, as a parent is found (ADR-0037); blank words are no search.
    const searched = await cli('tasks --search "fix parser"', { now: () => NOON });
    expect(calls.at(-1)?.key).toBe(`GET ${IN}/tasks?q=fix+parser&limit=50&offset=0&brief=true`);
    expect(searched.out()).toContain("#7");
    await refuses(
      'tasks --search "  "',
      'Say what to search for: console tasks --search "<words>"',
      { now: () => NOON },
    );
    // Every bare word is of the search, in the order typed, a flag between them or not
    // (ADR-0179): the second word of a search typed without quotes was refused, and elsewhere
    // read as something else.
    for (const typed of [
      ["tasks", "--search", "fix", "parser"],
      ["tasks", "--search", "fix", "--open", "parser"],
      ["tasks", "fix", "--search", "parser"],
    ]) {
      await cli(typed, { now: () => NOON });
      expect(calls.at(-1)?.key, typed.join(" ")).toContain("q=fix+parser&");
    }
    // Without --search a bare word is not understood, and the answer says where it goes.
    await refuses(
      "tasks parser",
      'This command takes no word beside its options: parser. The words of a search go after --search: console tasks --search "<words>"',
      { now: () => NOON },
    );
  });

  it("lists the teams with their keys and members, makes one, and puts a person in it, a team called by its key (ADR-0073, ADR-0074)", async () => {
    const TEAM = {
      id: "0199c4d8-0000-7000-8000-000000000071",
      key: "platform",
      name: "Platform",
      memberIds: [BOB.id],
      createdAt: "2026-11-02T01:00:00.000Z",
    };
    const { calls, cli, refuses } = fakeConsole({
      "GET /api/v1/me": { body: ME },
      "GET /api/v1/people": peopleOf(PERSON, BOB),
      "GET /api/v1/people?login=bob": peopleOf(BOB),
      "GET /api/v1/teams": { body: { items: [TEAM] } },
      "POST /api/v1/teams": {
        status: 201,
        body: { ...TEAM, key: "ops", name: "Ops", memberIds: [] },
      },
      "POST /api/v1/teams/platform/members": { body: TEAM },
      "PATCH /api/v1/teams/platform": { body: { ...TEAM, name: "Platform team" } },
      "DELETE /api/v1/teams/nobody": refusalOf(404, "team.not_found", "The team was not found."),
    });
    const listed = await cli("teams");
    expect(listed.out()).toContain("platform  Platform  1 member: bob");
    const made = await cli("team new ops Ops");
    expect(calls.at(-1)?.body).toEqual({ key: "ops", name: "Ops" });
    expect(made.out()).toContain("ops  Ops  0 members");
    await cli('team rename platform "Platform team"');
    expect(calls.at(-1)?.body).toEqual({ name: "Platform team" });
    const added = await cli("team add platform bob");
    expect(calls.at(-2)?.body).toEqual({ personId: BOB.id });
    expect(added.out()).toContain("platform  Platform  1 member: bob");
    await refuses("team remove nobody", "team.not_found", { exit: EXIT.failed });
    await refuses("team", "Say which team, or what to do: console team <key>  |  team new");
    // One team by the singular: who is in it, each with what they do.
    const one = await cli("team platform");
    expect(one.out()).toMatch(
      /^platform {2}Platform {2}1 member\n {2}bob {2}Bob Example {2}\(member\)\n$/,
    );
    expect(JSON.parse((await cli("team platform --json")).out())).toEqual(TEAM);
    await refuses(
      "team design",
      "team.not_found: no team has the key design. console teams lists them.",
      { exit: EXIT.failed },
    );
    await refuses("team new ops", "Say the key and the name: console team new");
  });

  it("writes a task with its plan, and changes one in what the flags say, none clearing a field", async () => {
    const parentId = "0199c4d8-0000-7000-8000-000000000011";
    const { calls, cli, refuses } = fakeConsole({
      "GET /api/v1/me": { body: ME },
      "GET /api/v1/people": peopleOf(PERSON, BOB),
      "GET /api/v1/people?login=bob": peopleOf(BOB),
      "GET /api/v1/people?login=Bob": peopleOf(BOB),
      "GET /api/v1/people?login=carol": peopleOf(),
      "GET /api/v1/people?login=%40carol": peopleOf(),
      [`POST ${IN}/tasks`]: { status: 201, body: { ...TASK, dueOn: "2026-10-24" } },
      [`GET ${IN}/tasks/7`]: { body: TASK },
      [`GET ${IN}/tasks/3`]: { body: { ...TASK, id: parentId, number: 3 } },
      [`PATCH ${IN}/tasks/${TASK.id}`]: { body: { ...TASK, workers: [PERSON, BOB] } },
    });
    const h = await cli(
      `task new "Plan the launch" --category engineering --goal ${GOAL.id} --starts today --due +13 --worker bob,me --worker Bob --parent 3 --priority high`,
      { now: () => NOON },
    );
    expect(calls.find((call) => call.key === `POST ${IN}/tasks`)?.body).toEqual({
      title: "Plan the launch",
      priority: "high",
      category: "engineering",
      goalId: GOAL.id,
      startsOn: "2026-10-11",
      dueOn: "2026-10-24",
      workerIds: [BOB.id, PERSON.id],
      parentId,
    });
    // After the number, the task's plan as the console wrote it.
    expect(h.out()).toBe(
      `Task #7 written: Fix the parser\nready, high, due 2026-10-24 · owner alice · no workers\npage: https://console.test/projects/web/tasks/7\n`,
    );
    const edit = await cli("task edit 7 --due none --worker me --category none", {
      now: () => NOON,
    });
    expect(calls.find((call) => call.key === `PATCH ${IN}/tasks/${TASK.id}`)?.body).toEqual({
      category: null,
      dueOn: null,
      workerIds: [PERSON.id],
    });
    // What a change answers (ADR-0218): the fields sent, by the words of their flags, then
    // the task's head as it stands now, and nothing of its body.
    expect(edit.out()).toBe(
      `Changed on #7: category, due, workers.\n#7 Fix the parser\nready, high · owner alice · workers alice, bob\npage: https://console.test/projects/web/tasks/7\n`,
    );
    const rewritten = await cli('task edit 7 --title "Fix it" --body - --parent 3 --goal none', {
      now: () => NOON,
      readStdin: async () => "A body nobody prints back.\n",
    });
    expect(calls.at(-1)?.body).toEqual({
      title: "Fix it",
      body: "A body nobody prints back.\n",
      goalId: null,
      parentId,
    });
    // What it is part of and works towards is said by name, as the task read says it.
    const placed = fakeConsole({
      [`POST ${IN}/tasks`]: { status: 201, body: { ...TASK, parentId, goalId: GOAL.id } },
      [`GET ${IN}/tasks/7`]: { body: TASK },
      [`PATCH ${IN}/tasks/${TASK.id}`]: { body: { ...TASK, parentId, goalId: GOAL.id } },
      [`GET ${IN}/tasks/${parentId}`]: { body: { ...TASK, id: parentId, number: 3 } },
      [`GET ${IN}/goals/${GOAL.id}`]: { body: GOAL },
    });
    for (const line of ['task new "Fix it"', "task edit 7 --priority high"]) {
      const { out } = await placed.cli(line);
      expect(out(), line).toContain(`\npart of: #3 Fix the parser\ngoal: ${GOAL.title}\n`);
    }
    expect(rewritten.out().split("\n")[0]).toBe("Changed on #7: title, body, goal, parent.");
    expect(rewritten.out()).not.toContain("It fails on empty input.");
    // --json is the task as the console answered it, whole, as before.
    const asJson = await cli("task edit 7 --priority low --json", {
      now: () => NOON,
    });
    expect(JSON.parse(asJson.out())).toEqual({ ...TASK, workers: [PERSON, BOB] });
    await cli("task edit 7 --worker none", { now: () => NOON });
    expect(calls.at(-1)?.body).toEqual({ workerIds: [] });
    await refuses("task edit 7 --worker none,bob", "--worker none alone", { now: () => NOON });
    await refuses("task edit 7", "Say what to change", { now: () => NOON });
    await refuses("task edit 7 --worker carol", "Nobody of the workspace is called carol", {
      now: () => NOON,
    });
  });

  it("lists the roadmap, reads a goal with its tasks, sets one and changes one", async () => {
    const { calls, cli, refuses } = fakeConsole({
      [`GET ${IN}/goals?limit=50&offset=0`]: pageOf(GOAL),
      [`GET ${IN}/goals?q=ship&limit=1&offset=0`]: { body: { more: true, items: [GOAL] } },
      [`GET ${IN}/goals?q=ship+first&limit=50&offset=0`]: pageOf(),
      [`GET ${IN}/goals/${GOAL.id}`]: { body: GOAL },
      [`GET ${IN}/tasks?goal=${GOAL.id}&brief=true`]: pageOf(TASK),
      [`POST ${IN}/goals`]: { status: 201, body: GOAL },
      [`PATCH ${IN}/goals/${GOAL.id}`]: { body: { ...GOAL, state: "done" } },
    });
    const list = await cli("goals");
    expect(list.out()).toBe(
      `${GOAL.id}  active  Ship v1  (due 2026-11-15; 2/4 done, 1 in progress)\n`,
    );
    // The roadmap searched by the words of a title, a page at a time.
    const found = await cli("goals --search ship --limit 1");
    expect(found.out()).toContain("Ship v1");
    expect(found.out()).toContain("... more: --offset 1");
    // Every bare word is of the search (ADR-0179), and without --search none is understood.
    await cli("goals --search ship first");
    expect(calls.at(-1)?.key).toBe(`GET ${IN}/goals?q=ship+first&limit=50&offset=0`);
    await refuses("goals ship", 'console goals --search "<words>"');
    const one = await cli(`goal ${GOAL.id}`);
    expect(one.out()).toContain("What it means.");
    expect(one.out()).toContain("progress: 2/4 done, 1 in progress");
    expect(one.out()).toContain("#7  ready  high  Fix the parser");
    const set = await cli('goal new "Ship v1" --due 2026-11-15 --state active');
    expect(calls.find((call) => call.key === `POST ${IN}/goals`)?.body).toEqual({
      title: "Ship v1",
      state: "active",
      dueOn: "2026-11-15",
    });
    expect(set.out()).toContain(`id: ${GOAL.id}`);
    const change = await cli(`goal edit ${GOAL.id} --state done`);
    expect(calls.find((call) => call.key === `PATCH ${IN}/goals/${GOAL.id}`)?.body).toEqual({
      state: "done",
    });
    // The fields sent and the goal's head as it stands now, never its body (ADR-0218).
    expect(change.out()).toMatch(new RegExp(`^Changed on goal ${GOAL.id}: state\\.\\ngoal `));
    expect(change.out()).toContain("state: done");
    expect(change.out()).not.toContain("What it means.");
    await refuses(`goal edit ${GOAL.id}`, "Say what to change: --title, --body");
    await refuses("goal new x --state open", "Not a state of a goal");
  });

  it("lists the categories, and what is on one's plate across the projects", async () => {
    const { cli, refuses } = fakeConsole({
      "GET /api/v1/categories": pageOf(CATEGORY),
      "GET /api/v1/me": { body: ME },
      "GET /api/v1/projects": pageOf(PROJECT, { ...PROJECT, key: "ops" }),
      "GET /api/v1/work": {
        body: {
          tasks: [
            {
              project: {
                key: "web",
                name: "The web app",
                color: null,
                symbol: null,
                glyph: null,
                icon: null,
              },
              task: TASK,
            },
          ],
          closed: [
            {
              project: {
                key: "web",
                name: "The web app",
                color: null,
                symbol: null,
                glyph: null,
                icon: null,
              },
              task: {
                ...TASK,
                id: "0199c4d8-0000-7000-8000-000000000031",
                number: 6,
                state: "done",
              },
            },
          ],
          reviews: [
            {
              project: {
                key: "ops",
                name: "Operations",
                color: null,
                symbol: null,
                glyph: null,
                icon: null,
              },
              task: {
                ...TASK,
                id: "0199c4d8-0000-7000-8000-000000000032",
                number: 9,
                state: "in_review",
                title: "Ship the release",
              },
            },
          ],
          decisions: [],
        },
      },
    });
    const list = await cli("categories");
    expect(list.out()).toBe("engineering  Engineering  (blue)\n");
    // No project is needed: the plate spans them all.
    const plate = await cli("work", { env: UNBOUND });
    // What waits for the reader first: the decisions, what is up for their verdict (ADR-0215)
    // with the commands that give one, then the tasks.
    expect(plate.out()).toBe(
      [
        "No decision waits for you.",
        "",
        "up for your verdict, given with console task pass or console task back:",
        "  ops #9  high  Ship the release",
        "",
        "tasks you work on:",
        "  web #7  ready, high  Fix the parser",
        "",
      ].join("\n"),
    );
    // Asked for as one's own tasks with no project named, which is the same question; narrowed,
    // or for a script, it is a project's listing, and the command asks which.
    expect((await cli("tasks --mine", { env: UNBOUND })).out()).toBe(plate.out());
    expect((await cli("tasks --mine --open", { env: UNBOUND })).out()).toBe(plate.out());
    await refuses("tasks --mine --due week", "Say which project", {
      env: UNBOUND,
      exit: EXIT.failed,
    });
    await refuses("tasks --mine --json", "Say which project", { env: UNBOUND, exit: EXIT.failed });
    // What was closed is for the week on the plate's page: the words keep to the open tasks, the JSON carries it.
    expect(plate.out()).not.toContain("#6");
    const asJson = await cli("work --json", { env: UNBOUND });
    expect(JSON.parse(asJson.out()).closed).toHaveLength(1);
  });

  it("counts today by the workspace's clock, in what is late as in a day that is typed", async () => {
    // At one moment it is the 12th where the first is and the 10th where the second is: one of
    // them is another day than this machine's, wherever the test runs.
    for (const [timeZone, today, late] of [
      ["Pacific/Kiritimati", 12, true],
      ["Pacific/Pago_Pago", 10, false],
    ] as const) {
      const due = { ...TASK, dueOn: "2026-10-11" };
      const { calls, cli } = fakeConsole({
        "GET /api/v1/work": {
          body: {
            tasks: [{ project: aProjectRef(), task: due }],
            closed: [],
            reviews: [],
            decisions: [],
            runs: [],
          },
        },
        [`POST ${IN}/tasks`]: { status: 201, body: due },
        [`POST ${IN}/goals`]: { status: 201, body: GOAL },
        [`GET ${IN}/tasks?open=true&dueBy=2026-10-${String(today - 1).padStart(2, "0")}&limit=50&offset=0&brief=true`]:
          pageOf(),
      });
      const kept = one(ORIGIN, "cns_t_secret");
      const at = {
        now: () => Date.UTC(2026, 9, 11, 10, 30),
        env: { CONSOLE_PROJECT: "web" },
        store: memoryStore({
          ...kept,
          logins: kept.logins.map((login) => ({ ...login, timeZone })),
        }).store,
      };
      const plate = (await cli("work", at)).out();
      expect(plate.includes("due 2026-10-11 and late"), timeZone).toBe(late);
      await cli("task new x --due today", at);
      expect(calls.at(-1)?.body, timeZone).toMatchObject({ dueOn: `2026-10-${today}` });
      await cli("goal new x --due tomorrow", at);
      expect(calls.at(-1)?.body, timeZone).toMatchObject({ dueOn: `2026-10-${today + 1}` });
      expect((await cli("tasks --due overdue", at)).out()).toBe("No tasks.\n");
    }
  });

  it("shows another person's plate by their login, for whoever oversees them", async () => {
    const bob = { ...PERSON, id: "0199c4d8-0000-7000-8000-000000000002", login: "bob" };
    const { cli, refuses } = fakeConsole({
      "GET /api/v1/people": peopleOf(PERSON, bob),
      "GET /api/v1/people?login=Bob": peopleOf(bob),
      "GET /api/v1/people?login=dave": peopleOf(),
      "GET /api/v1/people?login=%40dave": peopleOf(),
      [`GET /api/v1/people/${bob.id}/work`]: {
        body: {
          tasks: [
            {
              project: {
                key: "web",
                name: "The web app",
                color: null,
                symbol: null,
                glyph: null,
                icon: null,
              },
              task: { ...TASK, workers: [bob] },
            },
          ],
          closed: [],
          reviews: [
            {
              project: {
                key: "ops",
                name: "Operations",
                color: null,
                symbol: null,
                glyph: null,
                icon: null,
              },
              task: {
                ...TASK,
                id: "0199c4d8-0000-7000-8000-000000000032",
                number: 9,
                state: "in_review",
                title: "Ship the release",
              },
            },
          ],
        },
      },
    });
    const seen = await cli("work --person Bob", { env: UNBOUND });
    expect(seen.out()).toContain("tasks bob works on:");
    expect(seen.out()).toContain("  web #7  ready, high  Fix the parser");
    expect(seen.out()).not.toContain("decisions waiting");
    // What waits for their verdict, for whoever oversees them (ADR-0253), after their tasks.
    expect(seen.out()).toContain("\n\nup for bob's verdict:\n  ops #9  high  Ship the release");
    await refuses("work --person dave", "Nobody of the workspace is called dave", { env: UNBOUND });
  });
});

describe("a page at a time", () => {
  it("asks for a page of the tasks, the decisions and the runs, and says when there is more", async () => {
    const { calls, cli, refuses } = fakeConsole({
      [`GET ${IN}/tasks?open=true&limit=1&offset=1&brief=true`]: {
        body: { more: true, items: [TASK] },
      },
      [`GET ${IN}/decisions?open=true&limit=50&offset=0`]: pageOf(DECISION),
      [`GET ${IN}/runs?open=true&limit=2&offset=0&brief=true`]: {
        body: { more: true, items: [RUN] },
      },
    });
    const page = await cli("tasks --limit 1 --offset 1");
    expect(page.out()).toContain("#7  ready  high  Fix the parser");
    expect(page.out()).toContain("... more: --offset 2");
    const waiting = await cli("decisions --open");
    expect(waiting.out()).not.toContain("more:");
    const runs = await cli("runs --open --limit 2");
    expect(runs.out()).toContain(`last heard ${WHEN_SAID}`);
    expect(runs.out()).toContain("... more: --offset 2");
    expect(calls.map((call) => call.key)).toEqual([
      `GET ${IN}/tasks?open=true&limit=1&offset=1&brief=true`,
      `GET ${IN}/decisions?open=true&limit=50&offset=0`,
      `GET ${IN}/runs?open=true&limit=2&offset=0&brief=true`,
    ]);
    await refuses("tasks --limit 0", "Not a number of items");
  });
});

describe("the plan of a goal (ADR-0026)", () => {
  const PLANNED = {
    ...GOAL,
    category: { key: "engineering", name: "Engineering", color: "blue" },
    startsOn: "2026-10-01",
  };

  it("sets and changes the days and the category, and narrows the roadmap by them", async () => {
    const { calls, cli, refuses } = fakeConsole({
      [`GET ${IN}/goals?state=active&category=engineering&limit=50&offset=0`]: pageOf(PLANNED),
      [`GET ${IN}/goals?category=design&limit=50&offset=0`]: pageOf(),
      [`POST ${IN}/goals`]: { status: 201, body: PLANNED },
      [`PATCH ${IN}/goals/${GOAL.id}`]: { body: { ...PLANNED, category: null, startsOn: null } },
    });
    const narrowed = await cli("goals --state active --category engineering");
    expect(narrowed.out()).toBe(
      `${GOAL.id}  active  Ship v1  (engineering; starts 2026-10-01; due 2026-11-15; 2/4 done, 1 in progress)\n`,
    );
    const none = await cli("goals --category design");
    expect(none.out()).toBe("No goal matches.\n");
    await cli('goal new "Ship v1" --category engineering --starts 2026-10-01 --due 2026-11-15');
    expect(calls.find((call) => call.key === `POST ${IN}/goals`)?.body).toEqual({
      title: "Ship v1",
      category: "engineering",
      startsOn: "2026-10-01",
      dueOn: "2026-11-15",
    });
    const cleared = await cli(`goal edit ${GOAL.id} --category none --starts none`);
    expect(calls.find((call) => call.key === `PATCH ${IN}/goals/${GOAL.id}`)?.body).toEqual({
      category: null,
      startsOn: null,
    });
    expect(cleared.out()).toContain("category: none  starts: none  due: 2026-11-15");
    await refuses("goals --state open", "Not a state of a goal: open");
  });
});

describe("the archive on the command line (ADR-0029)", () => {
  const DONE = { ...TASK, state: "done", doneAt: WHEN };
  const ARCHIVED = { ...DONE, archivedAt: "2026-10-12T10:00:00.000Z" };

  it("lists the tasks put away alone, puts one away, every one of a goal, and brings one back", async () => {
    const { calls, cli } = fakeConsole({
      [`GET ${IN}/tasks?archived=true&limit=50&offset=0&brief=true`]: pageOf(ARCHIVED),
      [`GET ${IN}/tasks/7`]: { body: DONE },
      [`POST ${IN}/tasks/${TASK.id}/archive`]: { body: ARCHIVED },
      [`POST ${IN}/tasks/${TASK.id}/restore`]: { body: DONE },
      [`POST ${IN}/tasks/archive`]: { body: { archived: 3 } },
    });
    const listed = await cli("tasks --archived");
    expect(listed.out()).toBe("#7  done  high  Fix the parser  (owner alice; archived)\n");
    const one = await cli("task archive 7");
    expect(calls.slice(-2).map((call) => call.key)).toEqual([
      `GET ${IN}/tasks/7`,
      `POST ${IN}/tasks/${TASK.id}/archive`,
    ]);
    expect(one.out()).toBe("#7  done  high  Fix the parser  (owner alice; archived)\n");
    const ofGoal = await cli(`task archive --goal ${GOAL.id}`);
    expect(calls.at(-1)?.key).toBe(`POST ${IN}/tasks/archive`);
    expect(calls.at(-1)?.body).toEqual({ goalId: GOAL.id });
    expect(ofGoal.out()).toBe("3 tasks of the goal put away.\n");
    const asJson = await cli(`task archive --goal ${GOAL.id} --json`);
    expect(JSON.parse(asJson.out())).toEqual({ archived: 3 });
    const back = await cli("task restore 7");
    expect(calls.at(-1)?.key).toBe(`POST ${IN}/tasks/${TASK.id}/restore`);
    expect(back.out()).toBe("#7  done  high  Fix the parser  (owner alice)\n");
  });

  it("asks which task, or which goal, and not both", async () => {
    const { calls, refuses } = fakeConsole({});
    for (const args of [
      ["task", "archive"],
      ["task", "archive", "7", "--goal", GOAL.id],
      ["task", "archive", "7", "8"],
      ["task", "restore"],
      ["task", "restore", "7", "8"],
    ]) {
      await refuses(args, "console task");
    }
    expect(calls).toHaveLength(0);
  });
});

// What a reader who has only its number is told of a task (ADR-0218): where it stands, what is
// asked and what waits on it whole, the latest of the rest, and the line that reads each rest.
describe("a task read on the command line", () => {
  const said = (nth: number, body = `Word ${nth}.`) => ({
    ...COMMENT,
    id: idOf(700 + nth),
    agent: null,
    files: [],
    body,
  });
  const PARENT = { ...TASK, id: idOf(11), number: 3, title: "The importer" };
  const FINISHED = { ...RUN, id: idOf(901), status: "finished", endedAt: WHEN, reportCount: 1 };
  // Over while it waited for an answer: it waits for nothing now, and no line says that it does.
  const FAILED = { ...FINISHED, id: idOf(902), status: "failed", waitingFor: DECISION.id };
  const { reports: _reports, ...AT_WORK } = { ...RUN, reportCount: 2 };
  const decided = (nth: number) => ({ ...ANSWERED, id: idOf(800 + nth) });
  const reading = (over: Record<string, unknown> = {}, comments: readonly unknown[] = []) => ({
    [`GET ${IN}/tasks/7`]: { body: { ...TASK, ...over } },
    [`GET ${IN}/decisions?task=${TASK.id}`]: pageOf(),
    [`GET ${IN}/runs?task=${TASK.id}&brief=true`]: pageOf(),
    [`GET ${IN}/tasks/${TASK.id}/comments`]: { body: { items: comments } },
    [`GET ${IN}/tasks/${TASK.id}/follow`]: { body: { on: true, usual: true, all: false } },
  });

  it("says where it stands, what waits on it whole and the latest decided, the runs at work, and what it is part of by name", async () => {
    const { cli } = fakeConsole({
      ...reading({ parentId: PARENT.id, goalId: GOAL.id, dueOn: "2026-10-24" }),
      [`GET ${IN}/tasks/${PARENT.id}`]: { body: PARENT },
      [`GET ${IN}/goals/${GOAL.id}`]: { body: GOAL },
      [`GET ${IN}/decisions?task=${TASK.id}`]: {
        body: {
          items: [DECISION, decided(1), decided(2), decided(3), decided(4)],
          more: true,
          total: 9,
        },
      },
      [`GET ${IN}/runs?task=${TASK.id}&brief=true`]: pageOf(AT_WORK, FAILED, FINISHED),
    });
    const read = await cli("task 7");
    const line = (nth: number) =>
      `decided by bob: Keep the old behaviour? -> Change it, and says: Carefully. (console decision ${idOf(800 + nth)})`;
    expect(read.out()).toBe(
      [
        "#7 Fix the parser",
        "ready, high, due 2026-10-24 · owner alice · no workers",
        "page: https://console.test/projects/web/tasks/7",
        "part of: #3 The importer",
        `goal: ${GOAL.title}`,
        "",
        "It fails on empty input.",
        "",
        `waits for alice since ${WHEN_SAID}, asked by Claude Code for alice: Keep the old behaviour? (console decision ${DECISION.id})`,
        line(1),
        line(2),
        line(3),
        "5 more decided: console decisions --task 7",
        `run open: Claude Code for alice, 2 reports, 0 artifacts, last heard ${WHEN_SAID} (console run ${RUN.id})`,
        `last run failed: Claude Code for alice, 1 report, 0 artifacts (console run ${FAILED.id})`,
        "1 run before it: console runs --task 7",
        "",
        "no comments",
        "",
      ].join("\n"),
    );
    // What the console refuses to name is said by its id, and the task is read all the same.
    const unnamed = await fakeConsole({
      ...reading({ goalId: GOAL.id }),
      [`GET ${IN}/goals/${GOAL.id}`]: refusalOf(404, "goal.not_found", "No goal has that id."),
    }).cli("task 7");
    expect(unnamed.out()).toContain(`\ngoal: ${GOAL.id}\n`);
  });

  it("prints the latest comments and says which they are and how all are read, and every one where they are few", async () => {
    const few = await fakeConsole(reading({}, [said(1), said(2)])).cli("task 7");
    expect(few.out()).toContain(
      `\ncomments:\n1 · bob, ${WHEN_SAID}\n    Word 1.\n2 · bob, ${WHEN_SAID}\n    Word 2.\n`,
    );
    const many = Array.from({ length: 12 }, (_, at) => said(at + 1, "word ".repeat(100)));
    const latest = await fakeConsole(reading({}, many)).cli("task 7");
    expect(latest.out()).toContain(
      `\ncomments 11 to 12 of 12 (all: console task 7 --comments all):\n11 · bob, `,
    );
    expect(latest.out()).not.toContain("\n10 · bob");
    // The latest is printed whatever it holds, and whole.
    const long = await fakeConsole(reading({}, [said(1), said(2, "word ".repeat(1_000))])).cli(
      "task 7",
    );
    expect(long.out()).toContain("\ncomment 2 of 2 (all: console task 7 --comments all):\n2 · ");
    expect(long.out().length).toBeGreaterThan(5_000);
  });

  it("prints as many comments as are asked for, under a line of where the task stands, and reads nothing else of it", async () => {
    const comments = { body: { items: [said(1), said(2), said(3)] } };
    const { calls, cli, refuses } = fakeConsole({
      [`GET ${IN}/tasks/7`]: {
        body: { ...TASK, dueOn: "2026-10-24", openDecisions: 1, openRuns: 2 },
      },
      [`GET ${IN}/tasks/${TASK.id}/comments`]: comments,
    });
    const two = await cli("task 7 --comments 2");
    expect(two.out()).toBe(
      [
        "#7 Fix the parser · ready, due 2026-10-24, 1 decision waiting, 2 runs open",
        "comments 2 to 3 of 3 (all: console task 7 --comments all):",
        `2 · bob, ${WHEN_SAID}`,
        "    Word 2.",
        `3 · bob, ${WHEN_SAID}`,
        "    Word 3.",
        "",
      ].join("\n"),
    );
    const every = await cli("task 7 --comments all");
    expect(every.out()).toContain("\ncomments:\n1 · bob");
    // For a program it is the console's answer, whole with the flag as without it.
    const asJson = await fakeConsole({
      ...reading({}, [said(1), said(2), said(3)]),
      [`GET ${IN}/runs?task=${TASK.id}`]: pageOf(),
    }).cli("task 7 --comments 1 --json");
    expect(JSON.parse(asJson.out())).toMatchObject({
      task: { body: TASK.body },
      comments: [{ body: "Word 1." }, { body: "Word 2." }, { body: "Word 3." }],
    });
    expect((await cli("task 7 --comments 40")).out()).toContain("\ncomments:\n1 · bob");
    const asked = calls.length;
    for (const wrong of ["0", "-1", "some", "1.5"]) {
      await refuses(
        ["task", "7", `--comments=${wrong}`],
        `Not a number of comments, or all: ${wrong}`,
      );
    }
    await refuses("task 7 --comments 2 --brief", "say one of them");
    expect(calls).toHaveLength(asked);
  });
});

describe("what the board told a member, on the command line (ADR-0157)", () => {
  it("reads a task in brief: its head, what waits on it, its latest run and how much was said, within a bound (ADR-0218)", async () => {
    const ENDED = {
      ...RUN,
      status: "finished",
      endedAt: WHEN,
      summary: "The parser refuses an empty file now.\n\nLeft: the import of a folder.",
      reportCount: 3,
    };
    const routes = {
      [`GET ${IN}/tasks/7`]: { body: { ...TASK, state: "in_review", openDecisions: 1 } },
      [`GET ${IN}/decisions?open=true&task=${TASK.id}`]: pageOf(DECISION),
      [`GET ${IN}/runs?task=${TASK.id}&limit=1&brief=true`]: {
        body: { more: true, items: [ENDED] },
      },
      [`GET ${IN}/tasks/${TASK.id}/comments`]: { body: { items: [COMMENT, COMMENT] } },
    };
    const { calls, cli, refuses } = fakeConsole(routes);
    const h = await cli("task 7 --brief");
    expect(h.out()).toBe(
      [
        "#7 Fix the parser",
        "in_review, high · owner alice · no workers",
        "page: https://console.test/projects/web/tasks/7",
        "decisions waiting: 1",
        `  ${DECISION.id}  Keep the old behaviour?  (asked by Claude Code for alice, at ${WHEN_SAID})`,
        `latest run: ${RUN.id}  finished  Claude Code for alice  task #7  (3 reports, 0 artifacts)`,
        `  ended: ${WHEN_SAID}  summary: The parser refuses an empty file now. Left: the import of a folder.`,
        `comments: 2, the last by bob at ${WHEN_SAID}`,
        "Its body and its latest comments: console task 7",
        "",
      ].join("\n"),
    );
    const placed = await fakeConsole({
      ...routes,
      [`GET ${IN}/tasks/7`]: { body: { ...TASK, goalId: GOAL.id } },
      [`GET ${IN}/goals/${GOAL.id}`]: { body: GOAL },
    }).cli("task 7 --brief");
    expect(placed.out()).toContain(`\ngoal: ${GOAL.title}\n`);
    // Never the body, nor a comment's words; and nothing is asked of its notifications.
    expect(h.out()).not.toContain("It fails on empty input.");
    expect(h.out()).not.toContain("Which screen");
    expect(calls.map((call) => call.key)).not.toContain(`GET ${IN}/tasks/${TASK.id}/follow`);
    // A task nothing happened on says so, a line each; the line to read it whole carries where
    // this command was told to read.
    const quiet = await fakeConsole({
      ...routes,
      [`GET ${IN}/tasks/7`]: { body: TASK },
      [`GET ${IN}/decisions?open=true&task=${TASK.id}`]: pageOf(),
      [`GET ${IN}/runs?task=${TASK.id}&limit=1&brief=true`]: pageOf(),
      [`GET ${IN}/tasks/${TASK.id}/comments`]: { body: { items: [] } },
    }).cli(`task 7 --brief --project web --url ${ORIGIN} --account alice`, {
      store: memoryStore(TWO_CONSOLES).store,
    });
    expect(quiet.out()).toContain(
      `\ndecisions waiting: none\nruns: none\ncomments: none\nIts body and its latest comments: console task 7 --project web --url ${ORIGIN} --account alice\n`,
    );
    // What it cuts, and its bound, are held by format.test.ts.
    // --json is the console's answer, whole with the flag as without it.
    const whole = {
      [`GET ${IN}/tasks/7`]: { body: TASK },
      [`GET ${IN}/decisions?task=${TASK.id}`]: pageOf(DECISION),
      [`GET ${IN}/runs?task=${TASK.id}`]: pageOf(RUN),
      [`GET ${IN}/tasks/${TASK.id}/comments`]: { body: { items: [COMMENT] } },
      [`GET ${IN}/tasks/${TASK.id}/follow`]: { body: { on: true, usual: true, all: false } },
    };
    const outs: string[] = [];
    for (const args of [
      ["task", "7", "--json"],
      ["task", "7", "--brief", "--json"],
    ]) {
      const asJson = await fakeConsole(whole).cli(args);
      outs.push(asJson.out());
    }
    expect(outs[1]).toBe(outs[0]);
    expect(JSON.parse(outs[1] ?? "")).toMatchObject({ task: { body: TASK.body } });
    // A form of the task takes no --brief: it is of the read alone.
    await refuses("task edit 7 --state done --brief", "Not an option of this command: --brief.");
  });

  it("reads the latest run on a task in place of an id, with --task (ADR-0218)", async () => {
    const LATEST = { ...RUN, reports: [{ id: RUN.id, body: "Found the cause.", createdAt: WHEN }] };
    const { calls, cli, refuses } = fakeConsole({
      [`GET ${IN}/tasks/7`]: { body: TASK },
      [`GET ${IN}/runs?task=${TASK.id}&limit=1`]: { body: { more: true, items: [LATEST] } },
      [`GET ${IN}/runs/${RUN.id}`]: { body: LATEST },
      [`GET ${IN}/tasks/8`]: { body: { ...TASK, id: GOAL.id, number: 8, title: "Untouched" } },
      [`GET ${IN}/runs?task=${GOAL.id}&limit=1`]: pageOf(),
      [`GET ${IN}/tasks/99`]: MISSING,
    });
    const byTask = await cli("run --task 7");
    // What run <id> prints of that run, to the letter, and one read of the runs for it.
    const byId = await cli(`run ${RUN.id}`);
    expect(byTask.out()).toBe(byId.out());
    expect(byTask.out()).toContain("Found the cause.");
    expect(calls.map((call) => call.key).slice(0, 2)).toEqual([
      `GET ${IN}/tasks/7`,
      `GET ${IN}/runs?task=${TASK.id}&limit=1`,
    ]);
    const asJson = await cli("run --task 7 --json");
    expect(JSON.parse(asJson.out())).toEqual(LATEST);
    // A task no run ever began on has none to read: said, and the command ends with 1.
    const none = await cli("run --task 8", { exit: EXIT.failed });
    expect(none.out()).toBe("");
    expect(none.err()).toBe("No run ever began on #8 Untouched: there is none to read.\n");
    // An id and a task together, and neither, are not understood; a task the console has not
    // is its own refusal.
    for (const args of [["run"], ["run", RUN.id, "--task", "7"]]) {
      await refuses(
        args,
        "Say which run: console run <id>, or console run --task <number|id> for the latest run on a task",
      );
    }
    await refuses(
      ["run", RUN.id, "other"],
      "Not a form of run: other.\nconsole run <id>\nconsole run --task <number|id>\n",
    );
    const missing = await cli("run --task 99", { exit: EXIT.failed });
    expect(missing.err()).toBe("not_found: Nothing here.\n");
  });

  it("answers a form typed after the task with the line to type (ADR-0218)", async () => {
    const { calls, cli } = fakeConsole({});
    const said = async (...args: string[]): Promise<string> => {
      const ran = await cli(args, { exit: EXIT.usage });
      expect(ran.out()).toBe("");
      return ran.err();
    };
    // The whole line, with the rest as it was typed.
    expect(await said("task", "12", "edit", "--state", "done")).toBe(
      "The form goes before the task: console task edit 12 --state done\n",
    );
    expect(
      await said("task", "12", "edit", "--body", "Two words", "--project", "web", "--json"),
    ).toBe(
      "The form goes before the task: console task edit 12 --body 'Two words' --project web --json\n",
    );
    // Every form the help has a page for under `task`, one added there too.
    const listed = await said("help", "task", "nonsense");
    const forms = /Its forms with a page: ([^.]+)\./.exec(listed)?.[1]?.split(", ") ?? [];
    expect(forms).toEqual(
      expect.arrayContaining(["new", "edit", "archive", "restore", "follow", "mute"]),
    );
    for (const form of forms.filter((word) => !["new", "back", "edit"].includes(word))) {
      expect(await said("task", "12", form), form).toBe(
        `The form goes before the task: console task ${form} 12\n`,
      );
    }
    // One the form would refuse as it stands is not offered: its forms are. An edit wants what to
    // change.
    expect(await said("task", "12", "edit")).toMatch(
      /^The form goes before the task: console task edit <number\|id> \[--title <title>\] /,
    );
    // Turning a task back wants the words of what is left.
    const back =
      'The form goes before the task: console task pass <number|id> ["<markdown>"|--file <path>]  or  console task back <number|id> "<markdown>"|--file <path>\n';
    expect(await said("task", "12", "back")).toBe(back);
    expect(await said("task", "12", "back", "--state", "ready", "Tests.")).toBe(back);
    expect(await said("task", "12", "back", "Tests.")).toBe(
      "The form goes before the task: console task back 12 Tests.\n",
    );
    // A task is written by its title: no number goes with the line.
    expect(await said("task", "12", "new", "Fix the build", "--priority", "high")).toBe(
      "A task is written by its title, and the console gives it its number: console task new 'Fix the build' --priority high\n",
    );
    expect(await said("task", "12", "new")).toMatch(
      /^A task is written by its title, and the console gives it its number: console task new <title> \[/,
    );
    // A word with no spelling every shell takes: the form, and no line that one of them would
    // read as something else.
    expect(await said("task", "12", "edit", "--title", 'Say "hi"')).toMatch(
      /^The form goes before the task: console task edit <number\|id> \[--title <title>\]/,
    );
    // A long text is not said back, which whoever typed it would pay for again.
    const long = await said("task", "12", "back", "word ".repeat(3_000));
    expect(long).toBe("The form goes before the task: console task back 12 '<as typed>'\n");
    // A flag that changes a task, on the form that reads one.
    expect(await said("task", "12", "--state", "done")).toBe(
      "console task <number|id> reads a task and changes nothing. To change one, say edit before it: console task edit 12 --state done\n",
    );
    expect(await said("task", "12", "--title=Renamed")).toContain(
      "say edit before it: console task edit 12 --title=Renamed\n",
    );
    // The body from a file changes the task as --body does.
    expect(await said("task", "12", "--file", "body.md")).toContain(
      "say edit before it: console task edit 12 --file body.md\n",
    );
    // Nothing was asked of the console, and what is neither is answered as before.
    expect(calls).toEqual([]);
    expect(await said("task", "12", "--bogus")).toContain(
      "; this one:\nconsole task <number|id> [--comments <n|all>|--brief]\n",
    );
    expect(await said("task", "12", "13")).toContain(
      "Say which task: console task <number|id> [--comments <n|all>|--brief]",
    );
  });
});

describe("this week on the command line (ADR-0039)", () => {
  it("ends the week as the workspace begins it, else as the machine has it, else as the person's language", async () => {
    // Noon on Sunday 2026-10-11 by this machine's clock.
    const NOON = Date.parse("2026-10-11T12:00:00");
    const nothing = pageOf();
    const monday = fakeConsole({
      "GET /api/v1/me": { body: { ...ME, workspace: { ...ME.workspace, weekStart: "monday" } } },
      [`GET ${IN}/tasks?open=true&dueBy=2026-10-11&limit=50&offset=0&brief=true`]: nothing,
    });
    await monday.cli("tasks --due week", { now: () => NOON });
    expect(monday.calls.at(-1)?.key).toBe(
      `GET ${IN}/tasks?open=true&dueBy=2026-10-11&limit=50&offset=0&brief=true`,
    );
    // Left to the device, a British machine's week begins on Monday, whatever language its
    // person reads in; with no machine to ask, a Korean week begins on Sunday and ends on the 17th.
    for (const [locale, dueBy] of [
      ["en-GB", "2026-10-11"],
      [undefined, "2026-10-17"],
    ] as const) {
      const korean = fakeConsole({
        "GET /api/v1/me": { body: { ...ME, language: "ko" } },
        [`GET ${IN}/tasks?open=true&dueBy=${dueBy}&limit=50&offset=0&brief=true`]: nothing,
      });
      await korean.cli("tasks --due week", { now: () => NOON, locale });
      expect(korean.calls.at(-1)?.key).toBe(
        `GET ${IN}/tasks?open=true&dueBy=${dueBy}&limit=50&offset=0&brief=true`,
      );
    }
  });
});

describe("who judges a task, and a verdict in one act, on the command line (ADR-0215)", () => {
  const NOOR = {
    ...PERSON,
    id: "0199c4d8-0000-7000-8000-000000000003",
    login: "acme-noor",
    kind: "agent",
    handle: "noor",
  };
  const VERDICT = `POST ${IN}/tasks/${TASK.id}/verdict`;
  const UP = { ...TASK, state: "in_review", reviewer: null };
  const PEOPLE = {
    "GET /api/v1/me": { body: ME },
    "GET /api/v1/people?login=bob": peopleOf(BOB),
  };

  it("names who judges a task as it is written and changed, me and none among the words", async () => {
    const { calls, cli } = fakeConsole({
      ...PEOPLE,
      [`POST ${IN}/tasks`]: { status: 201, body: { ...TASK, reviewer: BOB } },
      [`GET ${IN}/tasks/7`]: { body: { ...TASK, reviewer: BOB } },
      [`PATCH ${IN}/tasks/${TASK.id}`]: [
        { body: { ...TASK, reviewer: PERSON } },
        { body: { ...TASK, reviewer: null } },
      ],
    });
    const written = await cli('task new "Fix the parser" --reviewer bob');
    expect(calls.find((call) => call.key === `POST ${IN}/tasks`)?.body).toEqual({
      title: "Fix the parser",
      reviewerId: BOB.id,
    });
    // The head names the reviewer where there is one, after the workers.
    expect(written.out()).toContain("ready, high · owner alice · no workers · reviewer bob\n");
    expect(written.err()).toBe("");
    const mine = await cli("task edit 7 --reviewer me");
    expect(calls.at(-1)?.body).toEqual({ reviewerId: PERSON.id });
    expect(mine.out().split("\n").slice(0, 3)).toEqual([
      "Changed on #7: reviewer.",
      "#7 Fix the parser",
      "ready, high · owner alice · no workers · reviewer alice",
    ]);
    // none: its owner judges it again, and the head says nothing of a reviewer.
    const cleared = await cli("task edit 7 --reviewer none");
    expect(calls.at(-1)?.body).toEqual({ reviewerId: null });
    expect(cleared.out()).toContain("owner alice · no workers\n");
    expect(cleared.out()).not.toContain("reviewer ");
    expect(cleared.err()).toBe("");
  });

  it("passes a task in one request, with words or without, and answers in a line", async () => {
    const comment = { ...COMMENT, author: PERSON, agent: null, files: [], body: "Good work." };
    const { calls, cli } = fakeConsole({
      [`GET ${IN}/tasks/7`]: { body: UP },
      [VERDICT]: [
        { body: { task: { ...UP, state: "done" }, comment: null } },
        { body: { task: { ...UP, state: "done" }, comment } },
      ],
    });
    const bare = await cli("task pass 7");
    expect(calls.map((call) => call.key)).toEqual([`GET ${IN}/tasks/7`, VERDICT]);
    expect(calls[1]?.body).toEqual({ verdict: "pass" });
    expect(bare.out()).toBe("Passed #7 Fix the parser: it is done now.\n");
    // The words are the caller's own, and are not printed back.
    const worded = await cli('task pass 7 "Good work."');
    expect(calls.at(-1)?.body).toEqual({ verdict: "pass", words: "Good work." });
    expect(worded.out()).toBe(
      "Passed #7 Fix the parser: it is done now, and your words are a comment on it.\n",
    );
    // --json is the console's own answer.
    const asJson = await cli('task pass 7 "Good work." --json');
    expect(JSON.parse(asJson.out())).toEqual({ task: { ...UP, state: "done" }, comment });
  });

  it("gives a verdict while a decision about the task waits, and says that it does (ADR-0255)", async () => {
    const waiting = { ...UP, openDecisions: 1 };
    const { calls, cli } = fakeConsole({
      [`GET ${IN}/tasks/7`]: { body: waiting },
      [VERDICT]: { body: { task: { ...waiting, state: "done" }, comment: null } },
    });
    const h = await cli("task pass 7 --project web", { env: UNBOUND });
    // The verdict is given: nothing holds it to the answer.
    expect(calls.map((call) => call.key)).toEqual([`GET ${IN}/tasks/7`, VERDICT]);
    expect(h.out()).toBe(
      "Passed #7 Fix the parser: it is done now.\n1 decision about it still waits for an answer: console task 7 --brief --project web\n",
    );
  });

  it("says whom the words of a verdict name (ADR-0338)", async () => {
    const { id, login, name } = BOB;
    const mentions = [{ id, login, handle: null, name, as: login, at: [0] }];
    const said = { ...COMMENT, author: PERSON, agent: null, files: [], mentions };
    const { calls, cli } = fakeConsole({
      [`GET ${IN}/tasks/7`]: { body: UP },
      [VERDICT]: {
        body: { task: { ...UP, state: "ready" }, comment: { ...said, body: `@${login} see it.` } },
      },
    });
    const sent = await cli(["task", "back", "7", `@${login} see it.`]);
    expect(sent.out()).toBe(
      `Sent back #7 Fix the parser: it is ready now, and your words are a comment on it.\nIt names ${login}, who is told, unless they turned that off.\n`,
    );
    expect(calls).toHaveLength(2);
  });

  it("sends a task back with what is wanted, and never without it", async () => {
    const comment = { ...COMMENT, author: PERSON, agent: null, files: [], body: "The edge case." };
    const { calls, cli, refuses } = fakeConsole({
      [`GET ${IN}/tasks/7`]: { body: UP },
      [VERDICT]: { body: { task: { ...UP, state: "ready" }, comment } },
    });
    const sent = await cli("task back 7 --file wanted.md", {
      readFile: async () => "The edge case.\n",
    });
    expect(calls.at(-1)?.body).toEqual({ verdict: "back", words: "The edge case.\n" });
    expect(sent.out()).toBe(
      "Sent back #7 Fix the parser: it is ready now, and your words are a comment on it.\n",
    );
    const before = calls.length;
    for (const args of [
      ["task", "back", "7"],
      ["task", "back", "7", "  "],
      ["task", "back"],
      ["task", "pass"],
      ["task", "pass", "7", "one", "two"],
    ]) {
      const h = await cli(args, { exit: EXIT.usage });
      expect(h.err(), args.join(" ")).toContain(`console task ${args[1]} <number|id>`);
      expect(h.out()).toBe("");
    }
    // Nothing was asked of the console.
    expect(calls).toHaveLength(before);
    await refuses("task back 7", "A task sent back says what is wanted of it.");
  });

  it("says what to do where the task is not up for review", async () => {
    const refused = fakeConsole({
      [`GET ${IN}/tasks/7`]: { body: TASK },
      [VERDICT]: refusalOf(409, "task.not_in_review", "The task is not up for review."),
    });
    const h = await refused.cli("task pass 7", { exit: EXIT.failed });
    expect(h.err()).toContain("task.not_in_review");
    expect(h.err()).toContain("console task edit <number|id> --state <state> moves it.");
    expect(h.out()).toBe("");
  });

  it("says at a run's end whose verdict its task waits for, or that it is the ender's own", async () => {
    const END = `POST ${IN}/runs/${RUN.id}/end`;
    const READ = `GET ${IN}/tasks/${TASK.id}`;
    const ended = async (
      args: string[],
      task: unknown,
      status = "finished",
      env: CliIo["env"] = SIGNED_IN,
    ) => {
      const { cli } = fakeConsole({
        [OPEN_RUNS]: pageOf(RUN),
        [END]: { body: { ...RUN, status } },
        [READ]: { body: task },
      });
      const h = await cli(args, { env });
      return h.out();
    };
    // A reviewer is named: theirs, an agent account by its handle.
    expect(await ended(["finish"], { ...UP, reviewer: NOOR })).toBe(
      `Run on #7 finished; the task is in_review now, and waits for @noor's verdict.\n`,
    );
    // Nobody is named: the owner's, where the run was another member's.
    expect(await ended(["fail"], { ...UP, owner: BOB }, "failed")).toBe(
      `Run on #7 failed; the task is in_review now, and waits for bob's verdict.\n`,
    );
    // The run was the judge's own: nobody is asked. Whether a member passes work they did is
    // the project's rules' to say (ADR-0227), and where they say nothing a reviewer
    // is named, one they name or else the manager, by the line that is whole.
    const own = await ended(["finish"], UP);
    expect(own).toBe(
      `Run on #7 finished; the task is in_review now. Nobody is asked for its verdict, since you judge it and did the work. Whether you pass it is your project's rules' to say; where they say nothing, name a reviewer, one they name or else your manager: console task edit 7 --reviewer <member>\n`,
    );
    expect(own.length).toBeLessThanOrEqual(700);
    const named = ["finish", "--project", "web"];
    expect(await ended(named, { ...UP, reviewer: PERSON }, "finished", UNBOUND)).toContain(
      "or else your manager: console task edit 7 --reviewer <member> --project web\n",
    );
    // Not up for review: the line as it was.
    expect(await ended(["finish"], { ...UP, state: "in_progress", reviewer: NOOR })).toBe(
      `Run on #7 finished; the task is in_progress now.\n`,
    );
  });
});
