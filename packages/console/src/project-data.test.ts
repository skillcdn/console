import { describe, expect, it } from "vitest";
import {
  ApiError,
  type ConsoleClient,
  type ProjectClient,
  type RestDecision,
  type RestEvent,
  type RestGoal,
  type RestProject,
  type RestTask,
} from "./api.js";
import { createKeeper, KEPT_AGAIN_MS, KEPT_PACE_MS, KEPT_SETTLE_MS } from "./kept.js";
import { createRecords, FEED_KEEP, keepProject } from "./project-data.js";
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

const ANA = { id: "ana", login: "ana", name: null, avatar: null };
const id = (n: number): string => `0199c4d8-0000-7000-8000-${String(n).padStart(12, "0")}`;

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
    name: "The web app",
  };
  let second = 0;
  const asked: string[] = [];
  const held = new Map<string, Promise<void>>();
  const last = (): number => so.events.at(-1)?.id ?? 0;
  const happen = (kind: RestEvent["kind"], about: Partial<RestEvent> = {}): void => {
    so.events.push({
      id: last() + 1,
      kind,
      actor: null,
      agent: null,
      projectId: id(1),
      taskId: null,
      decisionId: null,
      runId: null,
      documentId: null,
      goalId: null,
      plugin: null,
      data: {},
      createdAt: at(second),
      ...about,
    } as RestEvent);
  };
  const write = (number: number, patch: Partial<RestTask>, kind: RestEvent["kind"]): RestTask => {
    second += 1;
    const before = so.tasks.get(number);
    const task = {
      id: id(1000 + number),
      number,
      title: `Task ${number}`,
      state: "ready",
      goalId: null,
      archivedAt: null,
      openRuns: 0,
      ...before,
      ...patch,
      updatedAt: at(second),
    } as RestTask;
    so.tasks.set(number, task);
    happen(kind, { taskId: task.id });
    return task;
  };
  const answer = async <T>(name: string, read: () => T): Promise<T> => {
    asked.push(name);
    if (!so.visible) {
      throw new ApiError(404, "not_found", "There is no such project.");
    }
    // Answered as things stand now, then on its way for as long as the test holds it.
    const answered = read();
    const slow = held.get(name);
    held.delete(name);
    await slow;
    return answered;
  };
  const listed = <T>(items: readonly T[]) => ({
    items: [...items],
    more: false,
    total: items.length,
    through: last(),
  });
  const project = {
    get: () => answer("about", () => ({ id: id(1), key: "web", name: so.name, updatedAt: at(0) })),
    members: () => answer("members", () => ({ items: [] })),
    rules: () => answer("rules", () => ({ plugins: [] })),
    tasks: ({ before }: { before?: number }) =>
      answer(before === undefined ? "tasks" : `tasks before ${before}`, () => {
        const current = [...so.tasks.values()]
          .filter((task) => task.archivedAt === null && task.number < (before ?? 1e9))
          .sort((a, b) => b.number - a.number);
        return { ...listed(current.slice(0, so.page)), more: current.length > so.page };
      }),
    events: (after: number, filter: { latest?: boolean; tasks?: boolean }) =>
      answer(filter.latest === true ? "feed" : `after ${after}`, () => {
        if (filter.latest === true) {
          return { items: so.events.slice(-so.page), more: so.events.length > so.page };
        }
        const later = so.events.filter((event) => event.id > after);
        const items = later.slice(0, so.page);
        const more = later.length > so.page;
        const ids = new Set(items.map((event) => event.taskId));
        const tasks = [...so.tasks.values()].filter((task) => ids.has(task.id));
        return { items, more, ...(more ? {} : { tasks }) };
      }),
    decisions: () =>
      answer("decisions", () => listed(so.decisions.filter((one) => one.answer === null))),
    goals: () => answer("goals", () => listed(so.goals)),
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
      const decision = {
        id: id(2000 + so.decisions.length),
        question,
        answer: null,
        raisedBy: ANA,
        updatedAt: at(second),
      } as unknown as RestDecision;
      so.decisions.push(decision);
      happen("decision.raised", { decisionId: decision.id });
      return decision;
    },
    /** The next answer of it is held on its way back until what is answered is called. */
    hold(name: string): () => void {
      let release: () => void = () => undefined;
      held.set(name, new Promise<void>((resolve) => (release = resolve)));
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
    tasks: [] as string[],
    decisions: [] as string[],
    goals: 0,
    events: [] as number[],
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
      plugins: () => undefined,
      tasks: (items) => {
        shown.tasks = items.map((task) => task.title);
      },
      events: (items, anew) => {
        shown.events = items.map((event) => event.id);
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
    { now: stage.now },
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
    // Nothing of its feed was missed: what a page reads by itself on it is not read again.
    expect([page.shown.events, page.shown.begun]).toEqual([[1, 2, 3], 0]);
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

  it("reads the goals where a task they count moved, and not for a comment", async () => {
    const page = await opened(withTasks(1));
    page.since();
    page.happen("task.commented", { taskId: id(1001) });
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
        page.happen("task.commented", { taskId: id(1001) });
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

  it("goes from the page once it is no more the reader's to see, and comes back whole when it is again", async () => {
    const page = await opened(withTasks(2));
    page.so.visible = false;
    await page.told("projects");
    expect(page.shown).toMatchObject({ project: undefined, tasks: [] });
    expect(page.shown.gone).toBeGreaterThan(0);
    page.so.visible = true;
    await page.told("projects");
    await page.stage.pass(KEPT_PACE_MS);
    expect(page.shown).toMatchObject({ loaded: 2, tasks: ["Task 2", "Task 1"] });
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
});
