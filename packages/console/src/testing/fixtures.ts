import type {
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
  RestTask,
} from "../schemas.js";

// What a test needs of a board, invented and whole: each is what the console answers, held to its
// schema by `fixtures.test.ts`, and a test writes what it is about in the place of what stands
// here. This file is data alone and loads no component, so that a test of the command takes it too.

/** An id of the shape the console gives, told from the next by its end: `idOf(7)`, `idOf("a1")`. */
export const idOf = (end: number | string): string =>
  `0199c4d8-0000-7000-8000-${String(end).padStart(12, "0")}`;

/** When everything here was made, unless a test says otherwise. */
export const WHEN = "2026-10-09T10:00:00.000Z";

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
