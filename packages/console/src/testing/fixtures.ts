import type { RestCostMember } from "../agent-settings.js";
import type {
  RestAgentRunner,
  RestAgentSession,
  RestAgentState,
  RestCategory,
  RestComment,
  RestDecision,
  RestDocument,
  RestEvent,
  RestGoal,
  RestPerson,
  RestProject,
  RestRun,
  RestRunBrief,
  RestSignal,
  RestTask,
  RestTranscriptEvent,
} from "../schemas.js";

// What a test needs of a board, invented and whole: each is what the console answers, held to its
// schema by `fixtures.test.ts`, and a test writes what it is about in the place of what stands
// here. This file is data alone and loads no component, so that a test of the command takes it too.

/** An id of the shape the console gives, told from the next by its end: `idOf(7)`, `idOf("a1")`. */
export const idOf = (end: number | string): string =>
  `0199c4d8-0000-7000-8000-${String(end).padStart(12, "0")}`;

/** When everything here was made, unless a test says otherwise. */
export const WHEN = "2026-10-09T10:00:00.000Z";
/** The same as the command prints it, where it knows no time zone. */
export const WHEN_SAID = "2026-10-09 10:00Z";

/** The day the pages' tests count from: a Sunday. */
export const TODAY = "2026-10-11";

/** A member as the directory lists one: a person nothing more is known of than their login. */
export const person = (over: Partial<RestPerson> = {}): RestPerson => ({
  id: idOf(1),
  login: "alice",
  name: null,
  avatar: null,
  role: "member",
  status: "active",
  source: "listed",
  deactivatedAt: null,
  managerId: null,
  language: null,
  kind: "person",
  handle: null,
  title: null,
  avatarParts: null,
  ...over,
});

/** An administrator, with a name and a picture. */
export const ALICE = person({
  name: "Alice Example",
  avatar: "https://avatars.example/alice.png",
  role: "admin",
});

/** Two members with a login alone. */
export const BOB = person({ id: idOf(2), login: "bob" });
export const CAROL = person({ id: idOf(3), login: "carol" });

/** A member an account's `costs` names, as its settings answer them: whether their answer counts now. */
export const costMember = (
  { id, login, name, avatar, kind, handle, avatarParts }: RestPerson,
  answers = true,
): RestCostMember => ({ id, login, name, avatar, kind, handle, avatarParts, answers });

/** Whom a task names to judge it: a member who works on none of them. */
export const RHEA = person({ id: idOf(4), login: "rhea", name: "Rhea" });

/** An agent account, which Alice manages. */
export const agentAccount = (over: Partial<RestPerson> = {}): RestPerson =>
  person({
    id: idOf(9),
    login: "acme-mira",
    name: "Mira",
    kind: "agent",
    handle: "mira",
    managerId: ALICE.id,
    ...over,
  });

export const ENGINEERING: RestCategory = {
  key: "engineering",
  name: "Engineering",
  color: "blue",
  createdAt: WHEN,
  updatedAt: WHEN,
};

/** A task of Alice's that Bob works on. Its title holds markup, so that whatever draws one escapes it. */
export const aTask = (over: Partial<RestTask> = {}): RestTask => ({
  id: idOf(10),
  number: 7,
  title: "Ship the release <b>now</b>",
  body: "",
  state: "ready",
  priority: "high",
  owner: ALICE,
  workers: [BOB],
  parentId: null,
  category: null,
  goalId: null,
  startsOn: null,
  dueOn: null,
  startedAt: null,
  doneAt: null,
  plugin: null,
  agent: null,
  reviewer: null,
  lastRunEndedAt: null,
  archivedAt: null,
  links: [],
  openDecisions: 0,
  openRuns: 0,
  createdAt: WHEN,
  updatedAt: "2026-10-09T11:00:00.000Z",
  ...over,
});

/**
 * The three tasks of who judges one (ADR-0253). Alice owns all three and Bob works on each: one
 * names nobody, one names Rhea, and one names nobody and is up for review, which its owner judges.
 */
export const JUDGED = {
  worked: aTask({ id: idOf(41), number: 41, title: "Worked" }),
  named: aTask({ id: idOf(42), number: 42, title: "Named", reviewer: RHEA, dueOn: TODAY }),
  waiting: aTask({
    id: idOf(43),
    number: 43,
    title: "Waiting",
    state: "in_review",
    dueOn: TODAY,
  }),
};

/** A moment of a day by this machine's clock, as the board keeps one. */
export const momentOf = (day: string, hour = 10): string =>
  new Date(`${day}T${String(hour).padStart(2, "0")}:00:00`).toISOString();

/** The four tasks with no day of their plan (ADR-0159): three that were worked, and one not begun. */
export const UNPLANNED = {
  taken: aTask({
    id: idOf(51),
    number: 21,
    title: "Taken at once",
    state: "in_progress",
    startedAt: momentOf(TODAY),
  }),
  waiting: aTask({
    id: idOf(52),
    number: 22,
    title: "Worked for days",
    state: "in_review",
    startedAt: momentOf("2026-10-07"),
    lastRunEndedAt: momentOf("2026-10-09"),
    category: { key: ENGINEERING.key, name: ENGINEERING.name, color: ENGINEERING.color },
  }),
  finished: aTask({
    id: idOf(53),
    number: 23,
    title: "Finished last week",
    state: "done",
    startedAt: momentOf("2026-10-01"),
    doneAt: momentOf("2026-10-02"),
  }),
  untouched: aTask({ id: idOf(54), number: 24, title: "Not begun" }),
};

export const aGoal = (over: Partial<RestGoal> = {}): RestGoal => ({
  id: idOf(30),
  title: "Ship v1 <b>now</b>",
  body: "",
  state: "active",
  category: null,
  startsOn: null,
  dueOn: "2026-11-15",
  createdBy: ALICE,
  taskCounts: { idea: 1, ready: 0, in_progress: 1, in_review: 0, done: 2, dropped: 1 },
  agent: null,
  createdAt: WHEN,
  updatedAt: WHEN,
  ...over,
});

/** A decision Alice asked on that task and has to make herself. Another `decider` alone is the only one it is for. */
export const aDecision = (over: Partial<RestDecision> = {}): RestDecision => ({
  id: idOf(20),
  question: "Which one?",
  body: "",
  options: [
    { id: "1", label: "The first" },
    { id: "2", label: "The second" },
  ],
  taskId: idOf(10),
  taskNumber: 7,
  raisedBy: ALICE,
  decider: ALICE,
  run: null,
  answer: null,
  outcome: null,
  deciders: [over.decider ?? ALICE],
  plugin: null,
  outcomeBy: null,
  outcomeAgent: null,
  outcomeAt: null,
  files: [],
  createdAt: WHEN,
  updatedAt: WHEN,
  ...over,
});

/** What Bob chose of a decision, himself and without a word. */
export const anAnswer = (
  over: Partial<NonNullable<RestDecision["answer"]>> = {},
): NonNullable<RestDecision["answer"]> => ({
  option: "1",
  note: null,
  by: BOB,
  at: "2026-10-09T12:00:00.000Z",
  agent: null,
  ...over,
});

/** A file put on a decision or in a comment, under the id with that end. */
export const aFile = (
  end: number,
  name: string,
  contentType = "image/png",
): RestDecision["files"][number] => ({
  id: idOf(end),
  file: { name, size: 12, contentType, sha256: "ab".repeat(32) },
});

/** A run of Alice's agent on that task, at work. */
export const aRun = (over: Partial<RestRun> = {}): RestRun => ({
  id: idOf(40),
  taskId: idOf(10),
  taskNumber: 7,
  person: ALICE,
  agent: "Claude Code",
  status: "running",
  startedAt: WHEN,
  endedAt: null,
  lastHeardAt: WHEN,
  summary: null,
  reports: [],
  artifacts: [],
  waitingFor: null,
  sessionId: null,
  ...over,
});

/** The same run as a list tells it: how many reports it has, not what they say. */
export const aRunBrief = (over: Partial<RestRunBrief> = {}): RestRunBrief => {
  const { reports, ...run } = aRun();
  return { ...run, reportCount: reports.length, ...over };
};

/** An event of the feed, about nothing until a test says of what. */
export const anEvent = (over: Partial<RestEvent> = {}): RestEvent => ({
  id: 1,
  kind: "task.created",
  actor: ALICE,
  agent: null,
  projectId: null,
  taskId: null,
  decisionId: null,
  runId: null,
  documentId: null,
  goalId: null,
  via: null,
  plugin: null,
  data: {},
  createdAt: WHEN,
  ...over,
});

export const aProject = (over: Partial<RestProject> = {}): RestProject => ({
  id: idOf(50),
  key: "web",
  name: "The web app",
  description: "",
  visibility: "private",
  skillsAddress: null,
  color: null,
  symbol: null,
  glyph: null,
  icon: null,
  packToken: null,
  role: "owner",
  openDecisions: 0,
  openRuns: 0,
  archivedAt: null,
  createdAt: WHEN,
  updatedAt: WHEN,
  ...over,
});

/** What a task, a decision or a notification of another page says of the project it is in. */
type ProjectRef = Pick<RestProject, "key" | "name" | "color" | "symbol" | "glyph" | "icon">;
export const aProjectRef = (over: Partial<ProjectRef> = {}): ProjectRef => {
  const { key, name, color, symbol, glyph, icon } = aProject();
  return { key, name, color, symbol, glyph, icon, ...over };
};

export const aComment = (over: Partial<RestComment> = {}): RestComment => ({
  id: idOf(70),
  taskId: idOf(10),
  author: BOB,
  agent: null,
  body: "Which screen?",
  files: [],
  createdAt: WHEN,
  ...over,
});

export const aDocument = (over: Partial<RestDocument> = {}): RestDocument => ({
  id: idOf(60),
  path: "guides/onboarding",
  title: "Onboarding",
  version: 1,
  updatedBy: ALICE,
  plugin: null,
  agent: null,
  archivedAt: null,
  createdAt: WHEN,
  updatedAt: WHEN,
  body: "",
  createdBy: ALICE,
  links: [],
  backlinks: [],
  files: [],
  ...over,
});

/** When a runner was last heard from, and when what is recorded of its sessions was. */
export const HEARD = "2026-11-10T14:02:11.000Z";

/** How an agent account stands: as what, and why. */
export const aStanding = (
  state: RestAgentState["state"],
  reason: string,
  over: Partial<RestAgentState> = {},
): RestAgentState => ({
  state,
  reason,
  since: HEARD,
  reasonAt: null,
  heardAt: HEARD,
  until: null,
  ...over,
});

/** What the runner of an account said of itself. */
export const aRunner = (over: Partial<RestAgentRunner> = {}): RestAgentRunner => ({
  delivered: 8,
  latest: 10,
  session: null,
  machine: { name: "mac-mini", os: "Darwin 24.1.0", user: "mira" },
  runner: "0.5.0",
  product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: false },
  offers: {
    models: ["opus", "sonnet"],
    efforts: ["low", "high"],
    steer: true,
    images: true,
    resume: true,
  },
  running: { model: "opus", effort: null },
  settings: { model: "sonnet", effort: null },
  ...over,
});

/** A session of an account's, still going on. */
export const aSession = (over: Partial<RestAgentSession> = {}): RestAgentSession => ({
  id: idOf("a1"),
  month: "2026-11",
  startedAt: HEARD,
  endedAt: null,
  ended: null,
  product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: false },
  model: "opus",
  effort: null,
  resumed: false,
  machine: { name: "mac-mini", os: "Darwin 24.1.0", user: "mira" },
  events: 12,
  lastEventAt: HEARD,
  away: false,
  older: null,
  ...over,
});

/** What was said to an account under that number: a word of Alice's, unless a test says what else. */
export const aSignal = (number: number, over: Partial<RestSignal> = {}): RestSignal => ({
  number,
  kind: "tell",
  by: ALICE,
  agent: null,
  plugin: null,
  source: "person",
  key: null,
  text: `Word ${number}.`,
  set: null,
  attachments: [],
  at: HEARD,
  ...over,
});

/** The event of a session with that number: something the agent said, unless a test says what else. */
export const aTranscriptEvent = (
  n: number,
  over: Partial<RestTranscriptEvent> = {},
): RestTranscriptEvent => ({
  n,
  kind: "assistant",
  at: HEARD,
  text: `Event ${n}.`,
  whole: null,
  data: {},
  files: [],
  sealed: null,
  ...over,
});
