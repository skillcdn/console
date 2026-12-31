import {
  aComment,
  aDecision,
  aDocument,
  aGoal,
  aProject,
  aRun,
  aTask,
  idOf,
  person,
  WHEN,
} from "../../testing/fixtures.js";

// What a console answers the command, invented and whole: one member's board, whose task,
// decision and run the tests of the command are about.

export { ENGINEERING as CATEGORY, WHEN, WHEN_SAID } from "../../testing/fixtures.js";

export const PERSON = person();
export const BOB = person({ id: idOf(2), login: "bob", name: "Bob Example" });

export const TASK = aTask({
  title: "Fix the parser",
  body: "It fails on empty input.",
  owner: PERSON,
  workers: [],
  updatedAt: WHEN,
});
export const GOAL = aGoal({
  id: idOf(60),
  title: "Ship v1",
  body: "What it means.",
  createdBy: PERSON,
  taskCounts: { idea: 1, ready: 0, in_progress: 1, in_review: 0, done: 2, dropped: 0 },
});
export const RUN = aRun({ id: idOf(20), person: PERSON });
export const DECISION = aDecision({
  id: idOf(30),
  question: "Keep the old behaviour?",
  options: [
    { id: "1", label: "Keep it" },
    { id: "2", label: "Change it" },
  ],
  raisedBy: PERSON,
  decider: PERSON,
  run: { id: RUN.id, agent: "Claude Code" },
});
export const ANSWERED = {
  ...DECISION,
  answer: {
    option: "2",
    note: "Carefully.",
    by: { ...PERSON, login: "bob" },
    at: WHEN,
    agent: null,
  },
};
export const COMMENT = aComment({
  author: BOB,
  agent: "Codex on the laptop",
  body: "Which screen did you mean? See the picture.",
  files: [
    {
      id: idOf(71),
      file: { name: "screen.png", size: 2048, contentType: "image/png", sha256: "cd".repeat(32) },
    },
  ],
});
export const PROJECT = aProject({ role: "member", openDecisions: 1 });

/** The session of a command that signed in as the account itself (ADR-0084). */
export const COMMAND_SESSION = {
  id: idOf("a1"),
  current: false,
  createdAt: WHEN,
  lastSeenAt: WHEN,
  expiresAt: WHEN,
  browser: null,
  browserVersion: null,
  platform: null,
  platformVersion: null,
  device: null,
  model: null,
  address: null,
  seenFrom: { address: null, country: null, region: null, city: null },
  signedInFrom: { address: null, country: null, region: null, city: null },
  signedInWith: null,
  kind: "command",
  name: "console on mac-mini",
};
export const ME = {
  workspace: {
    name: "Acme",
    tokenDaysAtMost: null,
    skills: { source: "https://skillcdn.test", address: "/gh/acme/skills" },
    language: null,
  },
  person: PERSON,
  agent: "Claude Code on laptop",
  session: null,
  language: null,
  home: null,
  decisions: { waiting: 0 },
  notifications: { unread: 0 },
  signIn: [],
  console: { version: "0.1.18", clientRange: ">=0.1.18 <0.2.0" },
};
export const TOKEN = {
  id: idOf(30),
  name: "Claude Code on laptop",
  createdAt: WHEN,
  expiresAt: null,
  lastUsedAt: null,
  client: null,
};
export const CONNECTION = {
  code: "ABCD-EFGH",
  url: "https://console.test/connect/ABCD-EFGH",
  secret: "cns_c_secret",
  expiresAt: WHEN,
  interval: 1,
};

export const RULES_DOC = aDocument({
  id: idOf(80),
  path: "rules",
  title: "Rules",
  version: 2,
  updatedBy: PERSON,
  createdBy: PERSON,
  body: "# Rules of this project\n\nAsk before pushing.",
});
export const RULES_PAGE = {
  id: RULES_DOC.id,
  path: RULES_DOC.path,
  title: RULES_DOC.title,
  version: RULES_DOC.version,
  updatedBy: PERSON,
  plugin: null,
  agent: null,
  archivedAt: null,
  createdAt: WHEN,
  updatedAt: WHEN,
};
/** The rules as a project answers them: the console's alone at the workspace, and what the project adds. */
export const RULES = {
  workspace: {
    source: "reference",
    body: "# Rules for agents on this board\n\nRead these.",
    page: null,
    own: "# Rules for agents on this board\n\nRead these.",
    added: null,
  },
  project: { source: "written", body: RULES_DOC.body, page: RULES_PAGE },
  plugins: [],
};

// The pack of the project, as the console answers it: what the address serves, as the
// deployment answered (ADR-0031), and the listing the pages show.
export const COMMIT = "0123456789abcdef0123456789abcdef01234567";
export const MOUNT = {
  address: "/gh/acme/skills",
  repository: {
    host: "gh",
    owner: "acme",
    name: "skills",
    defaultBranch: "main",
    description: null,
    avatar: "https://avatars.example/acme.png",
  },
  ref: null,
  pinned: false,
  commit: COMMIT,
  path: "",
  verified: false,
  image: null,
  index: {
    status: "ready",
    truncated: false,
    manifest: {
      path: "SKILLCDN.md",
      name: "Acme",
      description: "What Acme does, as skills.",
      language: "en",
      translations: {},
    },
    skillCount: 1,
    documentCount: 12,
    skills: [
      {
        path: "review/SKILL.md",
        name: "review",
        directory: "review",
        description: "Reviews a change.",
        warnings: [],
        translations: {},
      },
    ],
    documents: [{ path: "docs/guide.md", title: "Guide", summary: null }],
    diagnostics: [],
  },
};
export const LISTING = {
  address: "/gh/acme/skills",
  source: "https://skillcdn.test",
  page: "https://skillcdn.test/gh/acme/skills",
  status: "ready",
  refusal: null,
  pack: { name: "Acme", description: "What Acme does, as skills.", language: "en" },
  counts: { skills: 1, documents: 12 },
  items: [
    {
      name: "review",
      description: "Reviews a change.",
      directory: "review",
      path: "review/SKILL.md",
      page: "https://skillcdn.test/gh/acme/skills?skill=review%2FSKILL.md",
      uri: "skill://gh/acme/skills/review/SKILL.md",
      translations: {},
    },
  ],
  mount: MOUNT,
};
