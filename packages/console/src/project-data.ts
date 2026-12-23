import {
  ApiError,
  type ConsoleClient,
  LIST_LIMIT,
  type ProjectClient,
  projectPath,
  type RestDecision,
  type RestEvent,
  type RestGoal,
  type RestMember,
  type RestProject,
  type RestRulesPlugin,
  type RestTask,
} from "./api.js";
import { whileFeedSettles } from "./feed-settles.js";
import {
  KEPT_AGAIN_MS,
  KEPT_SELDOM_BEATS,
  type Keeper,
  type Kept,
  type KeptOptions,
} from "./kept.js";

// What the console keeps of the project a page is on (ADR-0304, ADR-0317), in four pieces under
// the keeper's one rule: the board, which is its current tasks and the newest of its feed; the
// decisions that wait; its goals; and what it is, with its members and its plugins. The board is
// read whole once, and from then on by the number of the last event it holds: what happened
// after it, and the tasks it is about. The decisions and the goals are small and read whole,
// but only where an event they do not hold yet may have changed them. What grows with every day
// the project lives, its runs, its record of decisions, what happened to a task, is read by the
// page that shows it, a page at a time. No React here: the hook hands in where an answer goes,
// and a test keeps a project with a client and a clock of its own.

/** How many events the feed keeps on the page. */
export const FEED_KEEP = 200;
/**
 * How many beats pass between two whole reads of a board whose window hears the names: half an
 * hour, a quarter of it more or less by each window's own chance. A category's or a member's name
 * stands on the tasks and in no event of the project, so a name lost on its way would leave the
 * old one there for good. Read whole as often as the rest of what is told (`KEPT_SELDOM_BEATS`),
 * the boards would be most of what a quiet console serves.
 */
export const KEPT_WHOLE_BEATS = 60;
/** How many pages of the current tasks, of the decisions that wait and of the goals are read before they are shown as they stand. */
export const PAGES_AT_MOST = 20;

/** Something of a project a page holds, with the moment it last changed. */
interface Dated {
  readonly id: string;
  readonly updatedAt: string;
}

/**
 * The records of a project a page holds, each as new as the page has seen it. Two answers may
 * tell of one record, a read's and that of the page's own write, and arrive in either order: the
 * one that is newer by what it says stays, never the one that came last. A read that began after
 * the page had its record tells it anew, whatever the record's own moment says, which its counts
 * do not move; one that began before it does where the record changed since.
 */
export interface Records<T extends Dated> {
  /** Says that a read begins, and answers what its answer is handed in with. */
  begin(): number;
  /** Takes what a read of some of them answered. */
  some(begun: number, records: readonly T[]): void;
  /** Takes what a read of all of them answered: what it does not name is gone, but for what came since it began. */
  all(begun: number, records: readonly T[]): void;
  /** Takes what the page's own write answered. */
  wrote(record: T): void;
  /** What is held, in the order of the last read of all of them, what came since at its end. */
  held(): readonly T[];
  clear(): void;
}

export function createRecords<T extends Dated>(): Records<T> {
  let turn = 0;
  let kept = new Map<string, { readonly record: T; readonly turn: number }>();
  const some = (begun: number, records: readonly T[]): void => {
    for (const record of records) {
      const held = kept.get(record.id);
      if (
        held === undefined ||
        begun > held.turn ||
        Date.parse(record.updatedAt) > Date.parse(held.record.updatedAt)
      ) {
        kept.set(record.id, { record, turn: Math.max(begun, held?.turn ?? 0) });
      }
    }
  };
  return {
    begin: () => {
      turn += 1;
      return turn;
    },
    some,
    all(begun, records) {
      some(begun, records);
      const named = new Map<string, { readonly record: T; readonly turn: number }>();
      for (const { id } of records) {
        const held = kept.get(id);
        if (held !== undefined) {
          named.set(id, held);
        }
      }
      for (const [id, held] of kept) {
        if (held.turn > begun && !named.has(id)) {
          named.set(id, held);
        }
      }
      kept = named;
    },
    wrote(record) {
      turn += 1;
      const held = kept.get(record.id);
      if (held === undefined || Date.parse(record.updatedAt) >= Date.parse(held.record.updatedAt)) {
        kept.set(record.id, { record, turn });
      }
    },
    held: () => [...kept.values()].map(({ record }) => record),
    clear() {
      kept = new Map();
    },
  };
}

/** Where the answers of what is kept of a project go. */
export interface ProjectTaken {
  /** What the project is: its settings, who is listed in it and the plugins bound to it. */
  project(project: RestProject): void;
  members(items: readonly RestMember[]): void;
  plugins(items: readonly RestRulesPlugin[]): void;
  /** The current tasks, the newest first. */
  tasks(items: readonly RestTask[]): void;
  /** The newest of the feed, the oldest first; `anew` where what lies between them and those before may be missing. */
  events(items: readonly RestEvent[], anew: boolean): void;
  /** The decisions that wait for their answer. */
  decisions(items: readonly RestDecision[]): void;
  goals(items: readonly RestGoal[]): void;
  /** Every piece answered: the project stands, whichever read was the last and however many tries of the keeper's it took. */
  loaded(): void;
  /** The project is not there, or no more the reader's to see: nothing of it stays on the page. */
  gone(failure: unknown): void;
}

const PIECES = ["board", "decisions", "goals", "about"] as const;
/**
 * What is kept of a project apart: `board`, its current tasks and its feed; the decisions that
 * wait; its goals; and `about`, what it is, its members and its plugins.
 */
type Piece = (typeof PIECES)[number];

export interface ProjectKept extends Readonly<Record<Piece, Kept>> {
  /** Reads every piece, now: how a page opens. */
  again(): Promise<void>;
  /** Shows what a write of the page's own answered, at once: what is read after it says the rest. */
  wrote: {
    project(project: RestProject): void;
    task(task: RestTask): void;
    decision(decision: RestDecision): void;
    goal(goal: RestGoal): void;
  };
  /** Whether the window hears of everything that changes what the board says and that no event of the project tells of: while it does not, the board is read whole now and then. */
  live(hears: boolean): void;
  /** Lets it be for good. */
  stop(): void;
}

export interface KeepProjectOptions {
  /** The moment it is, in milliseconds; the clock's, where left out. */
  readonly now?: (() => number) | undefined;
  /** A number from 0 to 1, for two windows not to read their boards whole at one moment; `Math.random`, where left out. */
  readonly random?: (() => number) | undefined;
}

/** What a page writes of a board and its pages: nothing of what the project is, or of the workspace's lists. */
export const BOARDS_OWN =
  /^\/api\/v1\/projects\/[^/]+\/(?:tasks|decisions|runs|goals|docs|files)(?:\/|$)/;

/** Whether what happened may have changed the decisions that wait. */
const movesDecisions = (event: RestEvent): boolean => event.kind.startsWith("decision.");

/** What happens to a task that a goal does not count by. */
const COUNTED_BY_NO_GOAL: readonly string[] = ["task.commented", "task.updated"];

/** Whether what happened may have changed the goals, which count their tasks by state. */
const movesGoals = (event: RestEvent): boolean =>
  event.kind.startsWith("goal.") ||
  (event.kind.startsWith("task.") &&
    (!COUNTED_BY_NO_GOAL.includes(event.kind) || event.data.fields?.includes("goalId") === true));

/** Whether what happened may have changed tasks it does not name: who judges one is read by who may work in the project, its members or, in one open to the workspace, everyone. */
const movesAnyTask = (event: RestEvent): boolean =>
  event.kind.startsWith("project.member_") ||
  (event.kind === "project.updated" && event.data.fields?.includes("visibility") === true);

/** Whether the console said that the project is not there, or not the asker's to see, which it says alike. */
const saysNone = (failure: unknown): boolean =>
  failure instanceof ApiError && (failure.status === 403 || failure.status === 404);

/** A page of a list, with the number of the last event it is no older than where that was asked for. */
interface Listed<T> {
  readonly items: readonly T[];
  readonly more: boolean;
  readonly through?: number | undefined;
}

/** A list of the project whole, page after page while the console says there is more; and the number it is current to, which its first page says. */
async function readWhole<T>(
  read: (offset: number) => Promise<Listed<T>>,
): Promise<{ readonly items: readonly T[]; readonly through: number }> {
  const items: T[] = [];
  let through = 0;
  for (let page = 0; page < PAGES_AT_MOST; page += 1) {
    const answer = await read(page * LIST_LIMIT);
    items.push(...answer.items);
    through = page === 0 ? (answer.through ?? 0) : through;
    if (!answer.more) {
      break;
    }
  }
  return { items, through };
}

/**
 * The current tasks of a project, whole: page after page, each after the number the last one
 * ended with, so that a task put away between two pages moves no other past the reader; the
 * tasks put away are not among them (ADR-0029).
 */
async function readBoard(scope: ProjectClient, signal: AbortSignal) {
  let before: number | undefined;
  return await readWhole(async () => {
    const page = await whileFeedSettles(
      () =>
        scope.tasks(
          {
            archived: false,
            limit: LIST_LIMIT,
            ...(before === undefined ? { through: true } : { before }),
          },
          signal,
        ),
      { signal },
    );
    before = page.items.at(-1)?.number;
    return page;
  });
}

/** Keeps a project: nothing is read until it is asked for (`again`), and it is kept current from then on, until it is let be (`stop`). */
export function keepProject(
  keeper: Keeper,
  client: ConsoleClient,
  key: string,
  taken: ProjectTaken,
  options: KeepProjectOptions = {},
): ProjectKept {
  const now = options.now ?? Date.now;
  const random = options.random ?? Math.random;
  const scope = client.project(key);
  const under = projectPath(key);
  const own = `project:${key}`;
  const projects = createRecords<RestProject>();
  const tasks = createRecords<RestTask>();
  const decisions = createRecords<RestDecision>();
  const goals = createRecords<RestGoal>();
  let events: readonly RestEvent[] = [];
  /** The number of the last event the board holds; none before it was read whole. */
  let through: number | undefined;
  /** When it was last read whole, and how long after that it is while the window hears the names. */
  let wholeAt = 0;
  let wholeAgainMs = 0;
  let hears = false;

  const answered = new Set<Piece>();
  let stood = false;
  let gone = false;
  const stand = (piece: Piece): void => {
    if (gone) {
      // It is back: what was refused with it is read again too.
      gone = false;
      for (const one of PIECES) {
        if (one !== piece) {
          kept[one].changed();
        }
      }
    }
    answered.add(piece);
    if (!stood && answered.size === PIECES.length) {
      stood = true;
      taken.loaded();
    }
  };
  /** Keeps a piece, and says so where the console answers a read of it that there is no such project any more. */
  const keep = <T>(piece: Piece, options: KeptOptions<T>): Kept =>
    keeper.keep<T>({
      ...options,
      read: async (signal, said) => {
        try {
          return await options.read(signal, said);
        } catch (failure) {
          if (saysNone(failure) && !signal.aborted) {
            for (const records of [projects, tasks, decisions, goals]) {
              records.clear();
            }
            events = [];
            through = undefined;
            answered.clear();
            stood = false;
            gone = true;
            taken.gone(failure);
          }
          throw failure;
        }
      },
      take: (answer) => {
        options.take(answer);
        stand(piece);
      },
    });

  const showTasks = (): void =>
    taken.tasks(
      tasks
        .held()
        .filter((task) => task.archivedAt === null)
        .sort((a, b) => b.number - a.number),
    );
  const showDecisions = (): void =>
    taken.decisions(decisions.held().filter((decision) => decision.answer === null));
  const showGoals = (): void => taken.goals(goals.held());

  /** The board after the number it holds, and nothing where it is to be read whole: further behind than a page, or after something that is about no task by name. */
  const readAfter = async (after: number, signal: AbortSignal) => {
    const page = await scope.events(after, { tasks: true }, signal);
    return page.tasks === undefined || page.items.some(movesAnyTask)
      ? undefined
      : {
          tasks: page.tasks,
          events: page.items,
          through: page.items.at(-1)?.id ?? after,
          behind: page.behind === true,
        };
  };

  /**
   * A list of the project small enough to be read whole, and that only where an event the board
   * holds and the list does not may have changed it.
   */
  const keepList = <T extends Dated>(options: {
    readonly records: Records<T>;
    /** Which it is, as the project's address calls it too. */
    readonly at: "decisions" | "goals";
    readonly moves: (event: RestEvent) => boolean;
    readonly page: (
      page: { readonly limit: number; readonly offset: number; readonly through: boolean },
      signal: AbortSignal,
    ) => Promise<Listed<T>>;
    readonly show: () => void;
  }) => {
    let current = 0;
    let reading = 0;
    const follow = (): void => {
      // Where it is being read, what that answers says whether it is read once more.
      if (reading === 0 && events.some((event) => event.id > current && options.moves(event))) {
        list.changed();
      }
    };
    const list = keep(options.at, {
      // Told by the board's own events alone, which are read whether the window hears or not.
      again: "asked",
      after: (write) => write.path.startsWith(`${under}/${options.at}`),
      read: async (signal) => {
        const begun = options.records.begin();
        reading += 1;
        try {
          const whole = await readWhole((offset) =>
            whileFeedSettles(
              () => options.page({ limit: LIST_LIMIT, offset, through: offset === 0 }, signal),
              { signal },
            ),
          );
          // Known before it is taken: the board's answer may be taken in between.
          current = whole.through;
          return { begun, items: whole.items };
        } finally {
          reading -= 1;
        }
      },
      take: (answer) => {
        options.records.all(answer.begun, answer.items);
        options.show();
        follow();
      },
    });
    return { list, follow };
  };
  const waiting = keepList({
    records: decisions,
    at: "decisions",
    moves: movesDecisions,
    page: (page, signal) => scope.decisions({ open: true, ...page }, signal),
    show: showDecisions,
  });
  const roadmap = keepList({
    records: goals,
    at: "goals",
    moves: movesGoals,
    page: (page, signal) => scope.goals(page, signal),
    show: showGoals,
  });

  const board = keep("board", {
    again: "told",
    // The names of the categories and of the people stand on the tasks, and no event of the
    // project tells of them.
    on: [own, "categories", "people"],
    after: (write) => write.path === under || write.path.startsWith(`${under}/`),
    read: async (signal, said) => {
      const begun = tasks.begin();
      const named = [...said].some((name) => name !== own);
      // While the window hears nothing, no name says so: read whole as often as what is told is.
      const long = now() - wholeAt >= (hears ? wholeAgainMs : KEPT_AGAIN_MS * KEPT_SELDOM_BEATS);
      if (through !== undefined && !named && !long) {
        const changed = await readAfter(through, signal);
        if (changed !== undefined) {
          return { ...changed, begun, whole: false };
        }
      }
      const at = now();
      const [current, feed] = await Promise.all([
        readBoard(scope, signal),
        // Asked again where the console cannot say yet where the feed stands: never begun from nothing.
        whileFeedSettles(() => scope.events(0, { latest: true }, signal), { signal }),
      ]);
      return {
        tasks: current.items,
        events: feed.items,
        // What either was read before is read again after it.
        through: Math.min(current.through, feed.items.at(-1)?.id ?? current.through),
        behind: feed.behind === true,
        begun,
        whole: true,
        at,
      };
    },
    take: (answer) => {
      const before = through;
      through = answer.through;
      if (answer.whole) {
        tasks.all(answer.begun, answer.tasks);
        wholeAt = answer.at ?? now();
        wholeAgainMs = KEPT_AGAIN_MS * KEPT_WHOLE_BEATS * (0.75 + random() / 2);
      } else {
        tasks.some(answer.begun, answer.tasks);
      }
      const last = events.at(-1)?.id ?? 0;
      const first = answer.events[0]?.id ?? 0;
      const newest = answer.events.at(-1)?.id ?? 0;
      // The newest page of the feed that does not reach back to what is held leaves a gap; and
      // one that ends before it is of a database put back from a copy, whose numbers are given
      // again: what is held of them never happened.
      const anew = answer.whole && before !== undefined && (last < first || last > newest);
      if (answer.whole) {
        const earlier = anew ? [] : events.filter((event) => event.id < first);
        events = [...earlier, ...answer.events].slice(-FEED_KEEP);
      } else if (newest > last) {
        events = [...events, ...answer.events.filter((event) => event.id > last)].slice(-FEED_KEEP);
      }
      if (answer.whole || answer.tasks.length > 0) {
        showTasks();
      }
      taken.events(events, anew);
      if (answer.whole && before !== undefined) {
        // Far behind, or named anew: what was missed is not known, so it is read too.
        waiting.list.changed();
        roadmap.list.changed();
      } else {
        waiting.follow();
        roadmap.follow();
      }
      if (answer.behind) {
        // Asked of another process than the one that told of it, which cannot say it yet: no
        // name says it again, so it is asked for as if one had.
        board.changed();
      }
    },
  });

  const kept: Readonly<Record<Piece, Kept>> = {
    board,
    decisions: waiting.list,
    goals: roadmap.list,
    about: keep("about", {
      again: "told",
      on: ["projects", "people", "plugins"],
      after: (write) =>
        write.path === under ||
        (write.path.startsWith(`${under}/`) && !BOARDS_OWN.test(write.path)),
      read: async (signal) => {
        const begun = projects.begin();
        const [project, members, rules] = await Promise.all([
          scope.get(signal),
          scope.members(signal),
          // The plugins bound to the project come with its rules; the page stands without them
          // where the rules could not be read.
          scope.rules(signal).catch(() => undefined),
        ]);
        return { begun, project, members: members.items, plugins: rules?.plugins ?? [] };
      },
      take: (answer) => {
        projects.some(answer.begun, [answer.project]);
        taken.project(projects.held()[0] ?? answer.project);
        taken.members(answer.members);
        taken.plugins(answer.plugins);
      },
    }),
  };

  return {
    ...kept,
    async again() {
      await Promise.all(PIECES.map((one) => kept[one].again()));
    },
    wrote: {
      project(project) {
        projects.wrote(project);
        taken.project(projects.held()[0] ?? project);
      },
      task(task) {
        tasks.wrote(task);
        showTasks();
      },
      decision(decision) {
        decisions.wrote(decision);
        showDecisions();
      },
      goal(goal) {
        goals.wrote(goal);
        showGoals();
      },
    },
    live(now) {
      hears = now;
    },
    stop() {
      for (const one of PIECES) {
        kept[one].stop();
      }
    },
  };
}
