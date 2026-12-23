import { describe, expect, it } from "vitest";
import {
  ApiError,
  type ConsoleClient,
  LIST_LIMIT,
  type ProjectClient,
  type RestDecision,
  type RestEvent,
  type RestGoal,
  type RestProject,
  type RestTask,
} from "./api.js";
import { createKeeper, KEPT_AGAIN_MS, KEPT_PACE_MS, KEPT_SETTLE_MS } from "./kept.js";
import {
  createRecords,
  FEED_KEEP,
  KEPT_WHOLE_BEATS,
  keepProject,
  PAGES_AT_MOST,
} from "./project-data.js";
import { aDecision, aGoal, anEvent, aProject, aTask, idOf } from "./testing/fixtures.js";
import { createStage, settled } from "./testing/stage.js";

/** The moment so many seconds into the test's day. */
const at = (second: number): string => new Date(Date.UTC(2026, 9, 9, 10, 0, second)).toISOString();

describe("the records of a project a page holds", () => {
  const record = (id: string, title: string, second: number) => ({
    id,
    title,
    updatedAt: at(second),
  });
  const titles = (records: ReturnType<typeof createRecords<ReturnType<typeof record>>>) =>
    records.held().map((one) => one.title);

  it("take what a read that began later says, of the same moment too: its counts moved", () => {
    const records = createRecords<ReturnType<typeof record>>();
    for (const [title, second] of [
      ["first", 1],
      ["counted anew", 1],
      ["changed", 2],
    ] as const) {
      records.some(records.begin(), [record("a", title, second)]);
      expect(titles(records)).toEqual([title]);
    }
  });

  it("keep what the page's own write answered over a read that began before it, however late that comes in", () => {
    const records = createRecords<ReturnType<typeof record>>();
    records.all(records.begin(), [record("a", "before", 1)]);
    const slow = records.begin();
    records.wrote(record("a", "written", 2));
    // The slow read was answered before the write and arrives after it.
    records.some(slow, [record("a", "before", 1)]);
    expect(titles(records)).toEqual(["written"]);
    records.all(slow, [record("a", "before", 1)]);
    expect(titles(records)).toEqual(["written"]);
    // One that began before the write and was answered after another's change is newer all the same.
    records.some(slow, [record("a", "another's", 3)]);
    expect(titles(records)).toEqual(["another's"]);
    // And the read after it says what is so, counts and all.
    records.some(records.begin(), [record("a", "another's, read", 3)]);
    expect(titles(records)).toEqual(["another's, read"]);
  });

  it("keep the later of two writes of the page's own, whichever is answered last", () => {
    const records = createRecords<ReturnType<typeof record>>();
    records.wrote(record("a", "the second", 2));
    records.wrote(record("a", "the first", 1));
    expect(titles(records)).toEqual(["the second"]);
  });

  it("let go of what a read of all does not name, but for what came since it began", () => {
    const records = createRecords<ReturnType<typeof record>>();
    records.all(records.begin(), [record("a", "gone", 1), record("b", "stays", 1)]);
    const reading = records.begin();
    records.wrote(record("c", "made meanwhile", 2));
    records.all(reading, [record("b", "stays", 1)]);
    expect(titles(records)).toEqual(["stays", "made meanwhile"]);
    records.all(records.begin(), [record("b", "stays", 1)]);
    expect(titles(records)).toEqual(["stays"]);
  });
});

/** What a page of a list is asked for with. */
interface Page {
  readonly limit?: number;
  readonly offset?: number;
  readonly through?: boolean;
}

/**
 * A project of the test's own behind a client: it answers what is so at the moment it is asked,
 * a test has things happen on it behind the page's back, refuses a read, or holds an answer on
 * its way.
 */
function fakeProject() {
  const so = {
    tasks: new Map<number, RestTask>(),
    decisions: [] as RestDecision[],
    goals: [] as RestGoal[],
    events: [] as RestEvent[],
    /** How many a page holds, of the feed or of the tasks. */
    page: 100,
    visible: true,
    /** Whether the console answers at all. */
    answers: true,
    /** Whether the rules can be read: they come from the pack, wherever that is kept. */
    rules: true,
    name: "The web app",
    /** The number of the last event the process that answers can tell of, where another told of more. */
    end: undefined as number | undefined,
  };
  let second = 0;
  const asked: string[] = [];
  const held = new Map<string, { readonly until: Promise<void>; readonly unread: boolean }>();
  const last = (): number => so.events.at(-1)?.id ?? 0;
  const happen = (kind: RestEvent["kind"], about: Partial<RestEvent> = {}): void => {
    so.events.push(
      anEvent({ id: last() + 1, kind, projectId: idOf(1), createdAt: at(second), ...about }),
    );
  };
  const write = (number: number, patch: Partial<RestTask>, kind: RestEvent["kind"]): RestTask => {
    second += 1;
    const task = {
      ...(so.tasks.get(number) ??
        aTask({ id: idOf(1000 + number), number, title: `Task ${number}` })),
      ...patch,
      updatedAt: at(second),
    };
    so.tasks.set(number, task);
    happen(kind, { taskId: task.id });
    return task;
  };
  const answer = async <T>(name: string, read: () => T): Promise<T> => {
    asked.push(name);
    if (!so.visible) {
      throw new ApiError(404, "not_found", "There is no such project.");
    }
    if (!so.answers) {
      throw new ApiError(503, "unavailable", "The console is restarting.");
    }
    const slow = held.get(name);
    held.delete(name);
    if (slow?.unread === true) {
      await slow.until;
      return read();
    }
    // Answered as things stand now, then on its way for as long as the test holds it.
    const answered = read();
    await slow?.until;
    return answered;
  };
  /** A page of a list as the console answers one: with the number it is current to where that is asked for. */
  const listed = <T>(all: readonly T[], { limit = 500, offset = 0, through = false }: Page) => ({
    items: all.slice(offset, offset + limit),
    more: all.length > offset + limit,
    total: all.length,
    ...(through ? { through: last() } : {}),
  });
  const from = (name: string, { offset = 0 }: Page) =>
    offset === 0 ? name : `${name} from ${offset}`;
  const project = {
    get: () => answer("about", () => aProject({ name: so.name, updatedAt: at(0) })),
    members: () => answer("members", () => ({ items: [] })),
    rules: () =>
      answer("rules", () => {
        if (so.rules) {
          return { plugins: [{ key: "leave", role: "employee" }] };
        }
        throw new ApiError(502, "pack.unreachable", "The rules cannot be read.");
      }),
    tasks: ({ before, ...page }: Page & { before?: number }) =>
      answer(before === undefined ? "tasks" : `tasks before ${before}`, () => {
        const current = [...so.tasks.values()]
          .filter((task) => task.archivedAt === null && task.number < (before ?? 1e9))
          .sort((a, b) => b.number - a.number);
        return listed(current, { ...page, limit: so.page });
      }),
    events: (after: number, filter: { latest?: boolean; tasks?: boolean }) =>
      answer(filter.latest === true ? "feed" : `after ${after}`, () => {
        const told = so.events.filter((event) => event.id <= (so.end ?? last()));
        const behind = told.length < so.events.length ? { behind: true } : {};
        if (filter.latest === true) {
          return { items: told.slice(-so.page), more: told.length > so.page, ...behind };
        }
        const later = told.filter((event) => event.id > after);
        const items = later.slice(0, so.page);
        const more = later.length > so.page;
        const ids = new Set(items.map((event) => event.taskId));
        const tasks = [...so.tasks.values()].filter((task) => ids.has(task.id));
        // None after a number the console never gave.
        return { items, more, ...(more || after > last() ? {} : { tasks }), ...behind };
      }),
    decisions: (page: Page) =>
      answer(from("decisions", page), () =>
        listed(
          so.decisions.filter((one) => one.answer === null),
          page,
        ),
      ),
    goals: (page: Page) => answer(from("goals", page), () => listed(so.goals, page)),
  };
  return {
    so,
    asked,
    client: {
      project: () => project as unknown as ProjectClient,
    } as unknown as ConsoleClient,
    happen,
    write,
    raise(question: string): RestDecision {
      const decision = aDecision({
        id: idOf(2000 + so.decisions.length),
        question,
        updatedAt: at(second),
      });
      so.decisions.push(decision);
      happen("decision.raised", { decisionId: decision.id });
      return decision;
    },
    /** The next answer of it is held on its way back until what is answered is called; `unread`, on its way there. */
    hold(name: string, unread = false): () => void {
      let release: () => void = () => undefined;
      held.set(name, { until: new Promise<void>((resolve) => (release = resolve)), unread });
      return () => release();
    },
    /** What was asked since this was last called. */
    since: (): string[] => asked.splice(0).sort(),
  };
}

/** A page on the project, with a clock and a view a test moves, which hears the names of what changes. */
async function opened(fake = fakeProject()) {
  const stage = createStage();
  const keeper = createKeeper({ view: stage.view, later: stage.later, now: stage.now });
  const shown = {
    project: undefined as RestProject | undefined,
    plugins: 0,
    tasks: [] as string[],
    decisions: [] as string[],
    goals: 0,
    events: [] as number[],
    kinds: [] as string[],
    /** How many times the feed was begun anew, what lies between unknown. */
    begun: 0,
    loaded: 0,
    gone: 0,
  };
  const kept = keepProject(
    keeper,
    fake.client,
    "web",
    {
      project: (project) => {
        shown.project = project;
      },
      members: () => undefined,
      plugins: (items) => {
        shown.plugins = items.length;
      },
      tasks: (items) => {
        shown.tasks = items.map((task) => task.title);
      },
      events: (items, anew) => {
        shown.events = items.map((event) => event.id);
        shown.kinds = items.map((event) => event.kind);
        shown.begun += anew ? 1 : 0;
      },
      decisions: (items) => {
        shown.decisions = items.map((decision) => decision.question);
      },
      goals: (items) => {
        shown.goals = items.length;
      },
      loaded: () => {
        shown.loaded += 1;
      },
      gone: () => {
        shown.gone += 1;
        shown.project = undefined;
        shown.tasks = [];
      },
    },
    { now: stage.now, random: () => 0.5 },
  );
  const hears = (live: boolean): void => {
    keeper.live(live);
    kept.live(live);
  };
  hears(true);
  const opening = kept.again();
  opening.catch(() => undefined);
  await settled();
  return {
    ...fake,
    stage,
    keeper,
    kept,
    shown,
    opening,
    hears,
    /** The window is told that something happened on the project, and what it reads after is taken. */
    async told(...names: string[]) {
      keeper.told(names.length === 0 ? ["project:web"] : names);
      await stage.pass(KEPT_PACE_MS + KEPT_SETTLE_MS * 2);
    },
  };
}

/** A project with some tasks on it. */
const withTasks = (count: number) => {
  const fake = fakeProject();
  for (let number = 1; number <= count; number += 1) {
    fake.write(number, {}, "task.created");
  }
  return fake;
};

describe("a project the page is on", () => {
  it("is read whole once, each list once, and stands when every piece answered", async () => {
    const page = await opened(withTasks(3));
    await page.stage.pass(KEPT_PACE_MS * 2);
    expect(page.since()).toEqual([
      "about",
      "decisions",
      "feed",
      "goals",
      "members",
      "rules",
      "tasks",
    ]);
    expect(page.shown).toMatchObject({ loaded: 1, tasks: ["Task 3", "Task 2", "Task 1"] });
    expect(page.shown.events).toEqual([1, 2, 3]);
  });

  it("reads after its number what happened, and takes the tasks it is about into their places", async () => {
    const page = await opened(withTasks(3));
    page.since();
    page.write(2, { title: "Titled anew" }, "task.updated");
    page.write(4, {}, "task.created");
    await page.told();
    // One read, however much happened: no list, and none of what the project is.
    expect(page.since().filter((name) => name !== "goals")).toEqual(["after 3"]);
    expect(page.shown.tasks).toEqual(["Task 4", "Task 3", "Titled anew", "Task 1"]);
    expect(page.shown.events).toEqual([1, 2, 3, 4, 5]);
    await page.told();
    expect(page.since()).toEqual(["after 5"]);
  });

  it("lets a task go that was put away, and shows it again once it is back", async () => {
    const page = await opened(withTasks(2));
    page.write(2, { archivedAt: at(9) }, "task.archived");
    await page.told();
    expect(page.shown.tasks).toEqual(["Task 1"]);
    page.write(2, { archivedAt: null }, "task.restored");
    await page.told();
    expect(page.shown.tasks).toEqual(["Task 2", "Task 1"]);
  });

  it("shows its own write at once, and over an older read that comes in after it", async () => {
    const page = await opened(withTasks(2));
    page.write(1, { title: "Another's word" }, "task.updated");
    const release = page.hold("after 2");
    page.keeper.told(["project:web"]);
    await page.stage.pass(KEPT_PACE_MS);
    // The read is under way, answered before the write; two writes before it gave two up, so
    // that the keeper lets this one end (`KEPT_OVERTAKEN_AT_MOST`): the worst case there is.
    const written = page.write(1, { title: "The page's own" }, "task.updated");
    page.kept.wrote.task(written);
    expect(page.shown.tasks).toEqual(["Task 2", "The page's own"]);
    release();
    await settled();
    expect(page.shown.tasks).toEqual(["Task 2", "The page's own"]);
    page.keeper.wrote({ path: "/api/v1/projects/web/tasks/1" });
    await page.stage.pass(KEPT_SETTLE_MS);
    expect(page.shown.tasks).toEqual(["Task 2", "The page's own"]);
    expect(page.shown.events.at(-1)).toBe(4);
  });

  it("is read whole again, once, where it is further behind than a page of its feed", async () => {
    const page = await opened(withTasks(2));
    page.since();
    page.so.page = 7;
    for (let number = 3; number <= 10; number += 1) {
      page.write(number, {}, "task.created");
    }
    await page.told();
    // What was missed is not known: the decisions and the goals are read with it.
    expect(page.since()).toEqual([
      "after 2",
      "decisions",
      "feed",
      "goals",
      "tasks",
      "tasks before 4",
    ]);
    expect(page.shown.tasks).toHaveLength(10);
    expect([page.shown.events, page.shown.begun]).toEqual([[4, 5, 6, 7, 8, 9, 10], 1]);
    await page.told();
    expect(page.since()).toEqual(["after 10"]);
  });

  it("is read whole where a name says that what stands on its tasks is another, and where a member's place is", async () => {
    const page = await opened(withTasks(2));
    page.since();
    await page.told("categories");
    expect(page.since()).toEqual(["decisions", "feed", "goals", "tasks"]);
    page.happen("project.member_removed");
    await page.told();
    expect(page.since()).toEqual(["after 2", "decisions", "feed", "goals", "tasks"]);
    // Who judges a task is one who may work in the project, in an open one everyone.
    page.happen("project.updated", { data: { fields: ["visibility"] } });
    await page.told();
    expect(page.since()).toEqual(["after 3", "decisions", "feed", "goals", "tasks"]);
    page.happen("project.updated", { data: { fields: ["name"] } });
    await page.told();
    expect(page.since()).toEqual(["after 4"]);
    // Nothing of its feed was missed: what a page reads by itself on it is not read again.
    expect([page.shown.events, page.shown.begun]).toEqual([[1, 2, 3, 4, 5], 0]);
  });

  it("reads the decisions that wait where one was raised after they were read, and no more", async () => {
    const page = await opened(withTasks(1));
    page.since();
    page.raise("Which week?");
    await page.told();
    expect(page.since()).toEqual(["after 1", "decisions"]);
    expect(page.shown.decisions).toEqual(["Which week?"]);
    // The page's own: its answer shows at once, and what is read after it holds it already.
    const own = page.raise("And which day?");
    page.kept.wrote.decision(own);
    expect(page.shown.decisions).toEqual(["Which week?", "And which day?"]);
    page.keeper.wrote({ path: "/api/v1/projects/web/decisions" });
    await page.told();
    await page.stage.pass(KEPT_PACE_MS);
    expect(page.since().filter((name) => name === "decisions")).toHaveLength(1);
    const answered = { ...own, answer: {}, updatedAt: at(50) } as RestDecision;
    page.kept.wrote.decision(answered);
    expect(page.shown.decisions).toEqual(["Which week?"]);
  });

  it("misses no decision raised between the read of the decisions and that of the feed", async () => {
    const fake = withTasks(1);
    const release = fake.hold("tasks");
    // The decisions are answered, then one is raised, then the feed is read again with it.
    const page = await opened(fake);
    expect(page.shown.loaded).toBe(0);
    page.raise("Raised meanwhile");
    release();
    await settled();
    await page.told();
    await page.stage.pass(KEPT_PACE_MS);
    expect(page.shown.decisions).toEqual(["Raised meanwhile"]);
  });

  it("misses nothing that happened to a task between the read of the tasks and that of the feed", async () => {
    const fake = withTasks(2);
    const release = fake.hold("feed", true);
    const page = await opened(fake);
    page.write(1, { title: "Titled meanwhile" }, "task.updated");
    release();
    await settled();
    // The feed holds what the tasks do not say yet: it is read after what both hold.
    expect(page.shown.events).toEqual([1, 2, 3]);
    await page.told();
    expect(page.shown.tasks).toEqual(["Task 2", "Titled meanwhile"]);
  });

  it("reads the goals where a task they count moved, and not for a comment", async () => {
    const page = await opened(withTasks(1));
    page.since();
    page.happen("task.commented", { taskId: idOf(1001) });
    await page.told();
    expect(page.since()).toEqual(["after 1"]);
    page.write(1, { state: "done" }, "task.moved");
    await page.told();
    expect(page.since()).toEqual(["after 2", "goals"]);
  });

  it("keeps the newest of the feed alone", async () => {
    const page = await opened(withTasks(1));
    for (let round = 0; round < 3; round += 1) {
      for (let count = 0; count < 90; count += 1) {
        page.happen("task.commented", { taskId: idOf(1001) });
      }
      await page.told();
    }
    expect(page.shown.events).toHaveLength(FEED_KEEP);
    expect(page.shown.events.at(-1)).toBe(271);
  });

  it("is read with every beat, by its number, while the window hears nothing, and whole now and then", async () => {
    const page = await opened(withTasks(2));
    page.hears(false);
    page.since();
    page.write(1, { title: "Titled anew" }, "task.updated");
    await page.stage.pass(KEPT_AGAIN_MS);
    expect(page.shown.tasks).toEqual(["Task 2", "Titled anew"]);
    expect(page.since()).toEqual(["about", "after 2", "members", "rules"]);
    await page.stage.pass(KEPT_AGAIN_MS * 9);
    expect(page.since().filter((name) => name === "tasks")).toHaveLength(1);
  });

  it("is read whole now and then while the window hears the names too, so that one lost on its way is lost for no longer", async () => {
    const page = await opened(withTasks(1));
    page.since();
    // Nothing says so: neither an event of the project nor, this time, a name.
    const task = page.so.tasks.get(1);
    if (task === undefined) {
      throw new Error("the project has no task");
    }
    page.so.tasks.set(1, { ...task, title: "Under its category's new name" });
    await page.stage.pass(KEPT_AGAIN_MS * (KEPT_WHOLE_BEATS - 1));
    expect(page.shown.tasks).toEqual(["Task 1"]);
    expect(page.since()).not.toContain("tasks");
    await page.stage.pass(KEPT_AGAIN_MS);
    expect(page.shown.tasks).toEqual(["Under its category's new name"]);
    // Once, and nothing of its feed was missed.
    expect(page.since().filter((name) => name === "tasks")).toEqual(["tasks"]);
    expect([page.shown.events, page.shown.begun]).toEqual([[1], 0]);
  });

  it("goes on from where the console is after its database was put back from a copy", async () => {
    const fake = withTasks(3);
    for (let decided = 0; decided < 4; decided += 1) {
      fake.raise(`Question ${decided}`);
    }
    const page = await opened(fake);
    expect(page.shown.events).toEqual([1, 2, 3, 4, 5, 6, 7]);
    // As the copy has it: the last three never happened, and their numbers are given again.
    page.so.events.splice(4);
    page.so.decisions.splice(1);
    await page.told();
    expect([page.shown.events, page.shown.begun]).toEqual([[1, 2, 3, 4], 1]);
    expect(page.shown.decisions).toEqual(["Question 0"]);
    page.since();
    // Nothing happens: nothing is asked for what it held of before.
    await page.stage.pass(KEPT_AGAIN_MS * 2);
    expect(page.since()).toEqual([]);
    page.write(2, { title: "Titled anew" }, "task.updated");
    await page.told();
    expect(page.shown.events).toEqual([1, 2, 3, 4, 5]);
    expect(page.shown.tasks).toEqual(["Task 3", "Titled anew", "Task 1"]);
    expect(page.since()).toEqual(["after 4"]);
  });

  it("holds what happened under a number, where the numbers of before were given again meanwhile", async () => {
    const page = await opened(withTasks(3));
    page.so.events.splice(1);
    page.happen("task.commented", { taskId: idOf(1001) });
    page.happen("run.started");
    page.happen("run.ended");
    // Read whole by a name, before anything after its number says so.
    await page.told("categories");
    expect(page.shown.events).toEqual([1, 2, 3, 4]);
    const kinds = page.shown.kinds;
    expect(kinds).toEqual(["task.created", "task.commented", "run.started", "run.ended"]);
  });

  it("asks again, at its pace, where the console that answers cannot tell yet what another told of", async () => {
    const page = await opened(withTasks(2));
    page.since();
    page.so.end = 2;
    page.write(1, { title: "Titled anew" }, "task.updated");
    await page.told();
    expect(page.shown.tasks).toEqual(["Task 2", "Task 1"]);
    // No name says it again. The console tells it once the change before it has ended.
    await page.stage.pass(KEPT_PACE_MS * 3);
    const asked = page.since();
    expect(new Set(asked)).toEqual(new Set(["after 2"]));
    expect(asked.length).toBeLessThanOrEqual(5);
    page.so.end = undefined;
    await page.stage.pass(KEPT_PACE_MS);
    expect(page.shown.tasks).toEqual(["Task 2", "Titled anew"]);
    page.since();
    await page.stage.pass(KEPT_AGAIN_MS);
    expect(page.since()).toEqual([]);
  });

  it("misses nothing where it was read whole of a console that could not tell all of it yet", async () => {
    const fake = withTasks(2);
    fake.so.end = 1;
    const page = await opened(fake);
    expect(page.shown.events).toEqual([1]);
    page.so.end = undefined;
    await page.stage.pass(KEPT_PACE_MS + KEPT_SETTLE_MS);
    expect(page.shown.events).toEqual([1, 2]);
  });

  it("goes from the page once it is no more the reader's to see, and comes back whole when it is again", async () => {
    const page = await opened(withTasks(2));
    page.so.visible = false;
    await page.told("projects");
    expect(page.shown).toMatchObject({ project: undefined, tasks: [] });
    expect(page.shown.gone).toBeGreaterThan(0);
    // Nor is it held behind the page: a write answered late brings none of the rest back.
    page.kept.wrote.task(aTask({ number: 9, title: "Answered late" }));
    expect(page.shown.tasks).toEqual(["Answered late"]);
    page.so.visible = true;
    await page.told("projects");
    await page.stage.pass(KEPT_PACE_MS);
    expect(page.shown).toMatchObject({ loaded: 2, tasks: ["Task 2", "Task 1"] });
    expect(page.shown.project?.name).toBe("The web app");
  });

  it("stays on the page as it was read where the console does not answer", async () => {
    const page = await opened(withTasks(2));
    page.so.answers = false;
    await page.told("projects", "project:web");
    expect(page.shown).toMatchObject({ gone: 0, tasks: ["Task 2", "Task 1"] });
    expect(page.shown.project?.name).toBe("The web app");
  });

  it("says that it could not be read as it opened, and stands once the keeper's next try is answered", async () => {
    const fake = withTasks(2);
    fake.so.visible = false;
    const page = await opened(fake);
    await expect(page.opening).rejects.toMatchObject({ status: 404 });
    expect(page.shown.loaded).toBe(0);
    page.so.visible = true;
    await page.told("projects");
    await page.stage.pass(KEPT_PACE_MS);
    expect(page.shown).toMatchObject({ loaded: 1, tasks: ["Task 2", "Task 1"] });
  });

  it("reads nothing more once it is let be", async () => {
    const page = await opened(withTasks(1));
    page.since();
    page.kept.stop();
    await page.told("project:web", "projects", "people");
    await page.stage.pass(KEPT_AGAIN_MS * 2);
    expect(page.since()).toEqual([]);
  });

  it("is read past one page of its tasks, each page after the number the last one ended with", async () => {
    const page = await opened(withTasks(230));
    expect(page.since().filter((name) => name.startsWith("tasks"))).toEqual([
      "tasks",
      "tasks before 131",
      "tasks before 31",
    ]);
    expect(page.shown.tasks).toHaveLength(230);
  });

  it("is read past one page of its decisions and its goals too, each as current as its first page says", async () => {
    const fake = withTasks(1);
    for (let count = 0; count < LIST_LIMIT + 1; count += 1) {
      fake.raise(`Question ${count}`);
      fake.so.goals.push(aGoal({ id: idOf(4000 + count) }));
    }
    const page = await opened(fake);
    await page.stage.pass(KEPT_PACE_MS * 2);
    expect(page.since().filter((name) => /^(?:decisions|goals)/.test(name))).toEqual([
      "decisions",
      `decisions from ${LIST_LIMIT}`,
      "goals",
      `goals from ${LIST_LIMIT}`,
    ]);
    expect(page.shown.decisions).toHaveLength(LIST_LIMIT + 1);
    expect(page.shown.goals).toBe(LIST_LIMIT + 1);
  });

  it("is shown as it stands after so many pages, however many more its console says there are", async () => {
    const fake = withTasks(PAGES_AT_MOST + 5);
    fake.so.page = 1;
    const page = await opened(fake);
    expect(page.since().filter((name) => name.startsWith("tasks"))).toHaveLength(PAGES_AT_MOST);
    expect(page.shown).toMatchObject({ loaded: 1 });
    expect(page.shown.tasks).toHaveLength(PAGES_AT_MOST);
  });

  it("stands without its plugins where its rules cannot be read, and has them once they can", async () => {
    const fake = withTasks(1);
    fake.so.rules = false;
    const page = await opened(fake);
    expect(page.shown).toMatchObject({ loaded: 1, plugins: 0, project: { name: "The web app" } });
    page.so.rules = true;
    await page.told("plugins");
    expect(page.shown.plugins).toBe(1);
  });
});
