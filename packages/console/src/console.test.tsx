import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  ApiError,
  type ConsoleClient,
  type ProjectClient,
  type RestGoal,
  type RestMe,
  type RestMyDecisions,
  type RestPackNotes,
  type RestPerson,
  type RestProject,
  type RestTask,
} from "./api.js";
import {
  ArchivedProjects,
  ArchivedTaskRows,
  type CustomPage,
  createConsole,
  customPageLabel,
  DECISION_PART_PACE,
  DEFAULT_COMPONENTS,
  decisionsReadAgain,
  languageToKeep,
  namesReviewers,
  notesLeftAfter,
  onlyOnOwnPages,
  ProjectMissing,
  ProjectPages,
  ReadPart,
  reviewersOf,
  TaskMissing,
  TaskPartsUnread,
} from "./console.js";
import type { ConsoleActions, ConsoleData } from "./data.js";
import { DocumentsUnread, NoPages } from "./docs-page.js";
import { ENGLISH, KOREAN, LanguageContext } from "./i18n/index.js";
import {
  agentHref,
  agentsHref,
  agentWorkHref,
  boardHref,
  calendarHref,
  connectHref,
  customPageHref,
  decisionHref,
  decisionsHref,
  docHref,
  goalHref,
  matchRoute,
  movedFrom,
  myDecisionHref,
  type Navigation,
  newDecisionHref,
  newGoalHref,
  newTaskHref,
  personAgentsHref,
  personWorkHref,
  pluginHref,
  pluginSettingsHref,
  projectHref,
  projectSettingsHref,
  roadmapHref,
  settingsHref,
  setupHref,
  signInFailureOf,
  taskHref,
  withoutSignInParam,
  workHref,
} from "./router.js";

import { saysGone } from "./use-action.js";

const ID = "0199c4d8-0000-7000-8000-000000000010";

describe("matchRoute", () => {
  it("knows the workspace's pages, a project's under its key, and nothing else", () => {
    expect(matchRoute("/")).toEqual({ name: "projects" });
    expect(matchRoute("/projects/new")).toEqual({ name: "new-project" });
    expect(matchRoute("/people/")).toEqual({ name: "people" });
    expect(matchRoute("/people/new")).toEqual({ name: "new-listing" });
    // The teams are a view of the people's page (ADR-0073), with the form that makes one.
    expect(matchRoute("/people/teams")).toEqual({ name: "teams" });
    expect(matchRoute("/people/teams/new")).toEqual({ name: "new-team" });
    expect(matchRoute("/people/teams/other")).toEqual({ name: "not-found" });
    // The agents' page opens on the accounts that report to whoever looks; its other views are
    // named in the query, where no account's handle is taken for one.
    expect(matchRoute("/agents")).toEqual({ name: "agents", view: "mine" });
    expect(matchRoute("/agents", "?view=all")).toEqual({ name: "not-found" });
    expect(matchRoute("/agents", "?view=connected")).toEqual({ name: "agents", view: "connected" });
    expect(matchRoute("/agents", "?view=other")).toEqual({ name: "not-found" });
    expect(agentsHref()).toBe("/agents");
    expect(agentsHref("connected")).toBe("/agents?view=connected");
    expect(matchRoute("/agents/new")).toEqual({ name: "new-token" });
    // The form for an agent account (ADR-0084), under `new`, which no account's handle may be.
    expect(matchRoute("/agents/new/account")).toEqual({ name: "new-agent" });
    expect(matchRoute("/settings", "?services")).toEqual({
      name: "workspace-settings",
      form: "services",
    });
    expect(settingsHref("services")).toBe("/settings?services");
    // An agent account's page, by its handle, and its views.
    const agent = { name: "agent", handle: "mira", session: undefined, week: undefined };
    expect(matchRoute("/agents/mira")).toEqual({ ...agent, tab: "live" });
    expect(matchRoute("/agents/mira/")).toEqual({ ...agent, tab: "live" });
    expect(matchRoute("/agents/mira/sessions")).toEqual({ ...agent, tab: "sessions" });
    expect(matchRoute(`/agents/mira/sessions/${ID}`)).toEqual({
      ...agent,
      tab: "sessions",
      session: ID,
    });
    expect(matchRoute("/agents/mira/work", "?week=2026-11-09")).toEqual({
      ...agent,
      tab: "work",
      week: "2026-11-09",
    });
    expect(matchRoute("/agents/mira/settings")).toEqual({ ...agent, tab: "settings" });
    expect(matchRoute("/agents/mira/turns")).toEqual({ ...agent, tab: "turns" });
    for (const path of [
      "/agents/Mira",
      "/agents/-mira",
      "/agents/me",
      "/agents/secrets",
      "/agents/mira/sessions/not-an-id",
      "/agents/mira/settings/more",
      "/agents/mira/turns/more",
      "/agents/mira/work/more",
      "/agents/mira/elsewhere",
      `/agents/mira/sessions/${ID}/more`,
    ]) {
      expect(matchRoute(path), path).toEqual({ name: "not-found" });
    }
    expect(matchRoute("/agents/mira/work", "?week=soon")).toEqual({ name: "not-found" });
    expect(agentHref("mira")).toBe("/agents/mira");
    expect(agentHref("mira", "settings")).toBe("/agents/mira/settings");
    expect(agentHref("mira", "turns")).toBe("/agents/mira/turns");
    expect(agentHref("mira", "sessions", ID)).toBe(`/agents/mira/sessions/${ID}`);
    expect(agentWorkHref("mira", "2026-11-09")).toBe("/agents/mira/work?week=2026-11-09");
    expect(matchRoute("/projects/web")).toEqual({ name: "board", project: "web", filter: {} });
    expect(matchRoute("/projects/web/")).toEqual({ name: "board", project: "web", filter: {} });
    expect(matchRoute("/work")).toEqual({ name: "work", week: undefined });
    expect(matchRoute("/work", "?week=2026-10-12")).toEqual({ name: "work", week: "2026-10-12" });
    expect(matchRoute("/work", "?week=next")).toEqual({ name: "not-found" });
    expect(workHref()).toBe("/work");
    expect(matchRoute("/decisions")).toEqual({ name: "my-decisions" });
    // One decision wherever it is (ADR-0068), by its id alone.
    expect(matchRoute("/decisions/0199c4d8-0000-7000-8000-000000000030")).toEqual({
      name: "my-decision",
      id: "0199c4d8-0000-7000-8000-000000000030",
    });
    expect(matchRoute("/decisions/new")).toEqual({ name: "not-found" });
    expect(myDecisionHref("0199c4d8-0000-7000-8000-000000000030")).toBe(
      "/decisions/0199c4d8-0000-7000-8000-000000000030",
    );
    expect(workHref("2026-10-12")).toBe("/work?week=2026-10-12");
    expect(matchRoute("/categories")).toEqual({ name: "categories" });
    expect(matchRoute("/projects/web/roadmap")).toEqual({ name: "roadmap", project: "web" });
    expect(matchRoute("/projects/web/roadmap", "?from=2026-10")).toEqual({
      name: "roadmap",
      project: "web",
      from: "2026-10",
    });
    expect(matchRoute("/projects/web/roadmap", "?from=nope")).toEqual({ name: "not-found" });
    expect(roadmapHref("web", "2026-10")).toBe("/projects/web/roadmap?from=2026-10");
    expect(roadmapHref("web")).toBe("/projects/web/roadmap");
    expect(matchRoute("/projects/web/calendar")).toEqual({
      name: "calendar",
      project: "web",
      month: undefined,
      filter: {},
    });
    expect(matchRoute("/projects/web/decisions/")).toEqual({
      name: "decisions",
      project: "web",
      page: undefined,
    });
    // The record's page is in the address; the first has none, and a page that is not one is nothing.
    expect(matchRoute("/projects/web/decisions", "?page=3")).toEqual({
      name: "decisions",
      project: "web",
      page: 3,
    });
    expect(matchRoute("/projects/web/decisions", "?page=0")).toEqual({ name: "not-found" });
    expect(matchRoute("/projects/web/decisions", "?page=two")).toEqual({ name: "not-found" });
    expect(decisionsHref("web", 3)).toBe("/projects/web/decisions?page=3");
    expect(decisionsHref("web", 1)).toBe("/projects/web/decisions");
    expect(decisionsHref("web")).toBe("/projects/web/decisions");
    expect(matchRoute("/projects/web-2/feed")).toEqual({ name: "feed", project: "web-2" });
    expect(matchRoute("/projects/web/archive")).toEqual({ name: "archive", project: "web" });
    expect(projectHref("web", "archive")).toBe("/projects/web/archive");
    expect(matchRoute("/projects/web/skills")).toEqual({ name: "skills", project: "web" });
    expect(matchRoute("/projects/web/members")).toEqual({ name: "members", project: "web" });
    expect(matchRoute("/projects/web/settings")).toEqual({
      name: "settings",
      project: "web",
      form: undefined,
    });
    expect(matchRoute("/projects/web/settings", "?edit")).toEqual({
      name: "settings",
      project: "web",
      form: "edit",
    });
    expect(matchRoute("/projects/web/settings", "?rules")).toEqual({
      name: "settings",
      project: "web",
      form: "rules",
    });
    expect(projectSettingsHref("web")).toBe("/projects/web/settings");
    expect(projectSettingsHref("web", "pack-token")).toBe("/projects/web/settings?pack-token");
    expect(matchRoute("/projects/web/settings", "?pack-token")).toEqual({
      name: "settings",
      project: "web",
      form: "pack-token",
    });
    expect(projectSettingsHref("web", "rules")).toBe("/projects/web/settings?rules");
    expect(matchRoute("/settings")).toEqual({ name: "workspace-settings", form: undefined });
    expect(matchRoute("/settings", "?rules")).toEqual({
      name: "workspace-settings",
      form: "rules",
    });
    expect(matchRoute("/settings/rules")).toEqual({ name: "not-found" });
    // The project Google named for an API that is off is no project of the console's: the shell
    // opens a route's `project`, and the settings page went blank on one it does not hold.
    const returned = matchRoute("/settings", "?directory=api_off&google_project=123456789012");
    expect(returned).toEqual({
      name: "workspace-settings",
      form: undefined,
      directory: "api_off",
      googleProject: "123456789012",
    });
    expect("project" in returned).toBe(false);
    expect("project" in matchRoute("/settings", "?project=123456789012")).toBe(false);
    expect(settingsHref()).toBe("/settings");
    expect(settingsHref("rules")).toBe("/settings?rules");
    expect(projectHref("web")).toBe("/projects/web");
    expect(projectHref("web", "feed")).toBe("/projects/web/feed");
    expect(matchRoute("/connect")).toEqual({ name: "connect", code: undefined });
    expect(matchRoute("/connect/abcd-efgh")).toEqual({ name: "connect", code: "abcd-efgh" });
    expect(connectHref("ABCD-EFGH")).toBe("/connect/ABCD-EFGH");
    // What an invitation's code opens (ADR-0088).
    expect(matchRoute("/setup/abcd-efgh")).toEqual({ name: "setup", code: "abcd-efgh" });
    expect(setupHref("ABCD-EFGH")).toBe("/setup/ABCD-EFGH");
    expect(matchRoute("/setup")).toEqual({ name: "not-found" });
    expect(matchRoute("/setup/a/b")).toEqual({ name: "not-found" });
    expect(matchRoute(`/people/${ID}/agents`)).toEqual({ name: "person-agents", id: ID });
    expect(personAgentsHref(ID)).toBe(`/people/${ID}/agents`);
    expect(matchRoute(`/people/${ID}/work`)).toEqual({
      name: "person-work",
      id: ID,
      week: undefined,
    });
    expect(matchRoute(`/people/${ID}/work`, "?week=2026-10-12")).toEqual({
      name: "person-work",
      id: ID,
      week: "2026-10-12",
    });
    expect(matchRoute(`/people/${ID}/work`, "?week=soon")).toEqual({ name: "not-found" });
    expect(personWorkHref(ID)).toBe(`/people/${ID}/work`);
    expect(personWorkHref(ID, "2026-10-12")).toBe(`/people/${ID}/work?week=2026-10-12`);
    for (const path of [
      "/connect/a/b",
      "/connect/not-a-code-at-all-too-long",
      "/people/x/agents",
      `/people/${ID}`,
      `/people/${ID}/work/x`,
      `/people/${ID}/plate`,
      "/projects/Web",
      "/projects/-web",
      "/projects/web/tasks",
      "/projects/web/tasks/not-an-id",
      "/projects/web/tasks/0",
      "/projects/web/tasks/42/more",
      "/projects/web/decisions/x",
      "/projects/web/nothing",
      "/projects/web/feed/x",
      "/projects/web/archive/x",
      "/projects/web/roadmap/x",
      "/projects/web/roadmap/new/x",
      "/projects/web/calendar/x",
      "/work/x",
      `/tasks/${ID}`,
      "/agents/x",
      "/elsewhere",
    ]) {
      expect(matchRoute(path), path).toEqual({ name: "not-found" });
    }
  });

  it("gives every form an address, and reads how a page is shown off the query", () => {
    expect(matchRoute(newTaskHref("web"))).toEqual({ name: "new-task", project: "web" });
    expect(taskHref("web", 42)).toBe("/projects/web/tasks/42");
    expect(taskHref("web", 42, "edit")).toBe("/projects/web/tasks/42?edit");
    expect(matchRoute("/projects/web/tasks/42")).toEqual({
      name: "task",
      project: "web",
      number: 42,
      id: undefined,
      form: undefined,
    });
    expect(matchRoute("/projects/web/tasks/42", "?ask")).toMatchObject({ number: 42, form: "ask" });
    // A link by id, as shared before: the page takes it to the number's address.
    expect(matchRoute(`/projects/web/tasks/${ID}`, "?edit")).toEqual({
      name: "task",
      project: "web",
      number: undefined,
      id: ID,
      form: "edit",
    });
    expect(matchRoute(newDecisionHref("web"))).toEqual({ name: "new-decision", project: "web" });
    expect(matchRoute(decisionHref("web", ID))).toEqual({
      name: "decision",
      project: "web",
      id: ID,
    });
    expect(matchRoute("/projects/web/docs")).toEqual({
      name: "docs",
      project: "web",
      path: "",
      view: { kind: "read" },
    });
    expect(matchRoute("/projects/web/docs/guides/onboarding/")).toMatchObject({
      path: "guides/onboarding",
      view: { kind: "read" },
    });
    expect(matchRoute("/projects/web/docs/guides/onboarding", "?version=3")).toMatchObject({
      view: { kind: "read", version: 3 },
    });
    expect(matchRoute("/projects/web/docs/guides/onboarding", "?edit")).toMatchObject({
      view: { kind: "edit" },
    });
    expect(matchRoute("/projects/web/docs/guides", "?new")).toMatchObject({
      path: "guides",
      view: { kind: "new" },
    });
    expect(matchRoute("/projects/web/docs", "?q=onboarding+steps")).toMatchObject({
      path: "",
      view: { kind: "search", q: "onboarding steps" },
    });
    // The root is no page: it is neither edited nor versioned.
    expect(matchRoute("/projects/web/docs", "?edit")).toEqual({ name: "not-found" });
    expect(matchRoute("/projects/web/docs", "?version=1")).toEqual({ name: "not-found" });
    expect(matchRoute("/projects/web/docs/Guides")).toEqual({ name: "not-found" });
    expect(docHref("web", "")).toBe("/projects/web/docs");
    expect(docHref("web", "guides/onboarding")).toBe("/projects/web/docs/guides/onboarding");
    expect(docHref("web", "guides/onboarding", { kind: "edit" })).toBe(
      "/projects/web/docs/guides/onboarding?edit",
    );
    expect(docHref("web", "guides", { kind: "new" })).toBe("/projects/web/docs/guides?new");
    expect(docHref("web", "", { kind: "search", q: "a b" })).toBe("/projects/web/docs?q=a%20b");
    expect(docHref("web", "plan", { kind: "read", version: 2 })).toBe(
      "/projects/web/docs/plan?version=2",
    );
  });

  it("reads the board's filters, the calendar's month and a goal's form off the query", () => {
    expect(matchRoute("/projects/web", "?category=engineering&mine")).toEqual({
      name: "board",
      project: "web",
      filter: { category: "engineering", mine: true },
    });
    expect(matchRoute("/projects/web", `?goal=${ID}&person=${ID}`)).toMatchObject({
      filter: { goal: ID, person: ID },
    });
    // A value that is not one is left out, never carried.
    expect(matchRoute("/projects/web", "?category=Not%20A%20Key&person=bob&goal=7")).toMatchObject({
      filter: {},
    });
    expect(matchRoute("/projects/web", "?category=&goal=")).toMatchObject({
      filter: { category: "", goal: "" },
    });
    // The words typed travel as they are, bounded; blank ones are no narrowing.
    expect(matchRoute("/projects/web", "?q=alice%20%235")).toMatchObject({
      filter: { words: "alice #5" },
    });
    expect(matchRoute("/projects/web", "?q=%20%20")).toMatchObject({ filter: {} });
    expect(
      matchRoute("/projects/web", `?q=${"x".repeat(300)}`) as { filter: { words: string } },
    ).toMatchObject({ filter: { words: "x".repeat(200) } });
    expect(boardHref("web", { words: "alice #5" })).toBe("/projects/web?q=alice%20%235");
    expect(boardHref("web", {})).toBe("/projects/web");
    expect(boardHref("web", { category: "engineering", mine: true })).toBe(
      "/projects/web?category=engineering&mine",
    );
    expect(boardHref("web", { goal: "", person: ID })).toBe(`/projects/web?goal=&person=${ID}`);
    const [narrowedPath = "", narrowedQuery = ""] = boardHref("web", {
      category: "",
      person: ID,
    }).split("?");
    expect(matchRoute(narrowedPath, `?${narrowedQuery}`)).toMatchObject({
      filter: { category: "", person: ID },
    });
    expect(matchRoute("/projects/web/calendar", "?month=2026-10")).toEqual({
      name: "calendar",
      project: "web",
      month: "2026-10",
      filter: {},
    });
    expect(matchRoute("/projects/web/calendar", "?month=2026-13")).toEqual({ name: "not-found" });
    expect(calendarHref("web")).toBe("/projects/web/calendar");
    expect(calendarHref("web", "2026-10")).toBe("/projects/web/calendar?month=2026-10");
    expect(calendarHref("web", "2026-10", { category: "design", mine: true })).toBe(
      "/projects/web/calendar?month=2026-10&category=design&mine",
    );
    expect(calendarHref("web", undefined, { goal: "" })).toBe("/projects/web/calendar?goal=");
    expect(matchRoute("/projects/web/calendar", "?month=2026-10&category=design&mine")).toEqual({
      name: "calendar",
      project: "web",
      month: "2026-10",
      filter: { category: "design", mine: true },
    });
    expect(matchRoute(newGoalHref("web"))).toEqual({ name: "new-goal", project: "web" });
    expect(goalHref("web", ID)).toBe(`/projects/web/roadmap/${ID}`);
    expect(goalHref("web", ID, { form: "edit" })).toBe(`/projects/web/roadmap/${ID}?edit`);
    expect(matchRoute(`/projects/web/roadmap/${ID}`, "?edit")).toEqual({
      name: "goal",
      project: "web",
      id: ID,
      form: "edit",
      view: "board",
      month: undefined,
    });
    // The views of a goal's tasks: the board without a word, the others named, the calendar on a month.
    expect(goalHref("web", ID, { view: "board" })).toBe(`/projects/web/roadmap/${ID}`);
    expect(goalHref("web", ID, { view: "calendar", month: "2026-11" })).toBe(
      `/projects/web/roadmap/${ID}?view=calendar&month=2026-11`,
    );
    expect(matchRoute(`/projects/web/roadmap/${ID}`, "?view=list")).toMatchObject({
      name: "goal",
      view: "list",
      month: undefined,
    });
    expect(matchRoute(`/projects/web/roadmap/${ID}`, "?view=calendar&month=2026-11")).toMatchObject(
      { view: "calendar", month: "2026-11" },
    );
    expect(matchRoute(`/projects/web/roadmap/${ID}`, "?view=nope")).toEqual({ name: "not-found" });
    expect(matchRoute(`/projects/web/roadmap/${ID}`, "?month=nope")).toEqual({ name: "not-found" });
  });

  it("knows the pages a console adds of its own, on the workspace and on a project, and the words of their tabs", () => {
    expect(matchRoute("/pages/reports")).toEqual({
      name: "custom",
      level: "workspace",
      page: "reports",
    });
    expect(matchRoute("/projects/web/pages/reports")).toEqual({
      name: "custom",
      level: "project",
      project: "web",
      page: "reports",
    });
    expect(matchRoute("/pages/Not-A-Key")).toEqual({ name: "not-found" });
    expect(matchRoute("/pages/reports/more")).toEqual({ name: "not-found" });
    expect(matchRoute("/projects/web/pages")).toEqual({ name: "not-found" });
    expect(customPageHref("reports")).toBe("/pages/reports");
    expect(customPageHref("reports", "web")).toBe("/projects/web/pages/reports");
    const page: CustomPage = {
      key: "reports",
      label: { en: "Reports", fr: "Rapports" },
      level: "workspace",
      render: () => null,
    };
    expect(customPageLabel(page, "fr-CA")).toBe("Rapports");
    expect(customPageLabel(page, "ko")).toBe("Reports");
    expect(customPageLabel({ ...page, label: "Reports" }, "fr")).toBe("Reports");
    expect(customPageLabel({ ...page, label: { de: "Berichte" } }, "fr")).toBe("Berichte");
    expect(customPageLabel({ ...page, label: {} }, "fr")).toBe("reports");
  });

  it("knows the plugins' pages and settings (ADR-0054): the first page, a page, what follows it, on a project too", () => {
    expect(matchRoute("/plugins/leave")).toEqual({
      name: "plugin",
      level: "workspace",
      plugin: "leave",
      page: undefined,
      rest: "",
    });
    expect(matchRoute("/plugins/leave/requests/2026/11")).toEqual({
      name: "plugin",
      level: "workspace",
      plugin: "leave",
      page: "requests",
      rest: "/2026/11",
    });
    expect(matchRoute("/projects/web/plugins/leave/board")).toEqual({
      name: "plugin",
      level: "project",
      project: "web",
      plugin: "leave",
      page: "board",
      rest: "",
    });
    expect(matchRoute("/plugins/Leave")).toEqual({ name: "not-found" });
    expect(matchRoute("/plugins/leave/Nope")).toEqual({ name: "not-found" });
    expect(pluginHref("leave")).toBe("/plugins/leave");
    expect(pluginHref("leave", "requests", undefined, "/2026")).toBe(
      "/plugins/leave/requests/2026",
    );
    expect(pluginHref("leave", "board", "web")).toBe("/projects/web/plugins/leave/board");
    expect(matchRoute("/settings/plugins")).toEqual({
      name: "plugins-settings",
      plugin: undefined,
    });
    expect(matchRoute("/settings/plugins/leave")).toEqual({
      name: "plugins-settings",
      plugin: "leave",
    });
    expect(matchRoute("/settings/plugins/leave/more")).toEqual({ name: "not-found" });
    expect(pluginSettingsHref()).toBe("/settings/plugins");
    expect(pluginSettingsHref("leave")).toBe("/settings/plugins/leave");
    // The person's own sessions, a view of the settings (board #309).
    expect(matchRoute("/settings/sessions")).toEqual({ name: "sessions" });
    expect(matchRoute("/settings/sessions/more")).toEqual({ name: "not-found" });
    // The notes on the skills, a view of the settings too, and the form that names who keeps
    // the skills (ADR-0178, ADR-0195).
    expect(matchRoute("/settings/skill-notes")).toEqual({ name: "skill-notes" });
    expect(matchRoute("/settings/skill-notes/more")).toEqual({ name: "not-found" });
    expect(matchRoute("/settings", "?skills")).toEqual({
      name: "workspace-settings",
      form: "skills",
    });
    expect(settingsHref("skills")).toBe("/settings?skills");
  });

  it("takes the addresses of the line before to the new ones", () => {
    expect(movedFrom("/p/web/decisions")).toBe("/projects/web/decisions");
    expect(movedFrom("/tokens")).toBe("/agents");
    expect(movedFrom("/projects")).toBe("/");
    expect(movedFrom("/people")).toBeUndefined();
    expect(matchRoute(`/p/web/tasks/${ID}`, "?edit")).toEqual({
      name: "moved",
      to: `/projects/web/tasks/${ID}?edit`,
    });
    expect(matchRoute("/p/web/")).toEqual({ name: "moved", to: "/projects/web" });
    expect(matchRoute("/tokens")).toEqual({ name: "moved", to: "/agents" });
    expect(matchRoute("/projects/")).toEqual({ name: "moved", to: "/" });
  });

  it("reads why a sign-in did not complete off the page, and drops it afterwards", () => {
    expect(signInFailureOf("?sign_in=denied")).toBe("denied");
    expect(signInFailureOf("?sign_in=nonsense")).toBeUndefined();
    expect(signInFailureOf("")).toBeUndefined();
    expect(withoutSignInParam("/projects/web/decisions", "?open=true&sign_in=denied")).toBe(
      "/projects/web/decisions?open=true",
    );
    expect(withoutSignInParam("/", "?sign_in=denied")).toBe("/");
  });
});

/** A sign-in page a team puts in place of the default one; a component of its own, not one made in the test. */
const CustomSignIn = () => <p>custom sign-in</p>;

describe("createConsole", () => {
  const never = (): Promise<never> => new Promise(() => undefined);
  const project = (key: string): ProjectClient => ({
    key,
    get: never,
    glance: never,
    update: never,
    archive: never,
    restore: never,
    setIcon: never,
    removeIcon: never,
    setPackToken: never,
    removePackToken: never,
    connectPackToken: never,
    packTokenConnection: never,
    claimPackTokenConnection: never,
    cancelPackTokenConnection: never,
    skill: never,
    skillFile: never,
    skillBrowse: never,
    skillFind: never,
    skillRows: never,
    skillCode: never,
    members: never,
    addMember: never,
    updateMember: never,
    removeMember: never,
    tasks: never,
    taskBriefs: never,
    task: never,
    taskFollow: never,
    followTask: never,
    createTask: never,
    updateTask: never,
    archiveTask: never,
    restoreTask: never,
    archiveTasksOfGoal: never,
    decisions: never,
    decision: never,
    awaitDecision: never,
    raiseDecision: never,
    answerDecision: never,
    runs: never,
    runBriefs: never,
    run: never,
    startRun: never,
    report: never,
    handIn: never,
    handInFile: never,
    fileUrl: (id: string) => `/api/v1/projects/${key}/files/${id}`,
    readFile: never,
    readFilePreview: never,
    comments: never,
    comment: never,
    giveVerdict: never,
    endRun: never,
    events: never,
    eventStreamUrl: () => `/api/v1/projects/${key}/events/stream`,
    skills: never,
    rules: never,
    updateDecision: never,
    addressDecision: never,
    documents: never,
    document: never,
    writeDocument: never,
    archiveDocument: never,
    restoreDocument: never,
    documentVersions: never,
    documentVersion: never,
    attachFile: never,
    documentFileUrl: (path: string, id: string) =>
      `/api/v1/projects/${key}/docs/${encodeURIComponent(path)}/files/${id}`,
    goals: never,
    goal: never,
    createGoal: never,
    updateGoal: never,
  });
  const client: ConsoleClient = {
    me: never,
    updateMe: never,
    updateWorkspace: never,
    setWorkspacePackToken: never,
    removeWorkspacePackToken: never,
    connectWorkspacePackToken: never,
    workspacePackTokenConnection: never,
    claimWorkspacePackTokenConnection: never,
    pictureUrl: (url: string) => `/api/v1/pictures?src=${encodeURIComponent(url)}`,
    cancelWorkspacePackTokenConnection: never,
    memberDirectories: never,
    readMemberDirectories: never,
    disconnectWorkspaceDirectory: never,
    people: never,
    findPerson: never,
    updatePerson: never,
    createListing: never,
    removeListing: never,
    agents: never,
    agent: never,
    createAgent: never,
    updateAgent: never,
    agentProposals: never,
    manager: never,
    sendSignal: never,
    agentInvitation: never,
    inviteAgent: never,
    revokeAgentInvitation: never,
    agentSetup: never,
    signalFileUrl: () => "",
    readSignalFile: never,
    signals: never,
    runnerHeartbeat: never,
    raiseWake: never,
    raiseOwnWake: never,
    writers: never,
    sendOwnReset: never,
    ownWakes: never,
    cancelOwnWake: never,
    listens: never,
    listen: never,
    signalStream: () => ({
      [Symbol.asyncIterator]: () => ({ next: async () => ({ done: true, value: undefined }) }),
    }),
    beginAgentSession: never,
    sendTranscript: never,
    uploadTranscriptFile: never,
    endAgentSession: never,
    agentSessions: never,
    agentSession: never,
    agentTurns: never,
    transcript: never,
    transcriptStreamUrl: () => "",
    transcriptText: never,
    transcriptFileUrl: () => "",
    sealTranscriptEvent: never,
    agentSignIns: never,
    endAgentSignIn: never,
    secrets: never,
    secret: never,
    setSecret: never,
    bindSecret: never,
    removeSecret: never,
    agentSecrets: never,
    seedAgentSecret: never,
    removeAgentSecret: never,
    offerAgentSecret: never,
    agentSecretOffers: never,
    secretOffers: never,
    takeSecretOffer: never,
    leaveSecretOffer: never,
    leavePackNote: never,
    packNotes: never,
    closePackNote: never,
    agentSecretAccesses: never,
    teams: never,
    createTeam: never,
    renameTeam: never,
    removeTeam: never,
    addTeamMember: never,
    removeTeamMember: never,
    projects: never,
    archivedProjects: never,
    createProject: never,
    project,
    events: never,
    tokens: never,
    sessions: never,
    endSession: never,
    endOtherSessions: never,
    createToken: never,
    revokeToken: never,
    personTokens: never,
    revokePersonToken: never,
    connect: never,
    connectRequest: never,
    approveConnection: never,
    denyConnection: never,
    claimConnection: never,
    signOut: never,
    categories: never,
    createCategory: never,
    updateCategory: never,
    removeCategory: never,
    rules: never,
    writeRules: never,
    archiveRules: never,
    rulesVersions: never,
    giveUpToken: never,
    work: never,
    plate: never,
    personWork: never,
    personPlate: never,
    myDecisions: never,
    notifications: never,
    readNotifications: never,
    notificationSettings: never,
    updateNotificationSettings: never,
    decision: never,
    awaitDecision: never,
    answerDecision: never,
    decisionFileUrl: (decisionId: string, fileId: string) =>
      `/api/v1/decisions/${decisionId}/files/${fileId}`,
    readDecisionFile: never,
    readDecisionFilePreview: never,
    plugins: never,
    organizationPack: () => {
      throw new Error("no pack read without a project in this test");
    },
    plugin: () => {
      throw new Error("no plugins in this test");
    },
  };

  it("assembles an app from the default components, and the ones a team replaces", () => {
    const { App } = createConsole({ client, title: "Acme" });
    const html = renderToStaticMarkup(<App initialPath="/projects/web" />);
    // Before the server has answered who is signed in, the page waits.
    expect(html).toContain("sc-loading");

    const custom = createConsole({
      client,
      components: { ...DEFAULT_COMPONENTS, SignIn: CustomSignIn },
    });
    expect(typeof custom.App).toBe("function");
    expect(typeof custom.mount).toBe("function");
  });

  it("keeps the language a person is first seen in, and never one over theirs (ADR-0065)", () => {
    const me = (fields: Partial<RestMe>) =>
      ({ person: { id: ID }, language: null, ...fields }) as RestMe;
    const both = [ENGLISH, KOREAN];
    expect(languageToKeep(me({}), ["ko-KR", "en"], both)).toBe("ko");
    expect(languageToKeep(me({ language: "en" }), ["ko"], both)).toBeUndefined();
    expect(languageToKeep(me({ person: null }), ["ko"], both)).toBeUndefined();
    expect(languageToKeep(undefined, ["ko"], both)).toBeUndefined();
    // What the console falls back on is not what the person's browser asked for.
    expect(languageToKeep(me({}), ["fr"], both)).toBeUndefined();
    expect(languageToKeep(me({}), ["ko"], [ENGLISH])).toBeUndefined();
  });

  it("knows which pages a console that holds a token does not offer", () => {
    // The tokens themselves, and an agent's approval, are a person's own doing on the console's
    // own pages; configuring is the token's too, as its person's (ADR-0021).
    for (const path of ["/agents/new", "/settings/sessions"]) {
      expect(onlyOnOwnPages(matchRoute(path)), path).toBe(true);
    }
    // The agent accounts are members anyone reads, with a token too (ADR-0084); the page then
    // shows them alone, and making one is an administrator's on a token as on a session.
    for (const path of ["/agents", "/agents/new/account"]) {
      expect(onlyOnOwnPages(matchRoute(path)), path).toBe(false);
    }
    expect(onlyOnOwnPages(matchRoute(`/people/${ID}/agents`))).toBe(true);
    expect(onlyOnOwnPages(matchRoute("/connect/abcd-efgh"))).toBe(true);
    // The board and everything on it is the token's to work, as its person.
    for (const path of [
      "/",
      "/people",
      "/people/new",
      "/work",
      "/categories",
      "/projects/web",
      "/projects/web/tasks/new",
      "/projects/web/members",
      "/projects/web/roadmap",
      "/projects/web/calendar",
      "/projects/new",
      "/projects/web/settings",
      "/settings",
    ]) {
      expect(onlyOnOwnPages(matchRoute(path)), path).toBe(false);
    }
  });
});

describe("the pages of an archived project (ADR-0193)", () => {
  const alice: RestPerson = {
    id: "0199c4d8-0000-7000-8000-000000000001",
    login: "alice",
    name: "Alice Example",
    avatar: null,
    role: "member",
    status: "active",
    source: "listed",
    deactivatedAt: null,
  };
  const project = (overrides: Partial<RestProject> = {}): RestProject => ({
    id: "0199c4d8-0000-7000-8000-000000000050",
    packToken: null,
    key: "web",
    name: "The web app",
    description: "",
    visibility: "private",
    skillsAddress: null,
    color: null,
    symbol: null,
    icon: null,
    role: "owner",
    openDecisions: 0,
    openRuns: 0,
    archivedAt: null,
    createdAt: "2026-10-09T10:00:00.000Z",
    updatedAt: "2026-10-09T10:00:00.000Z",
    ...overrides,
  });
  const inUse = project();
  const archived = project({ archivedAt: "2026-12-01T09:00:00.000Z" });
  const goal: RestGoal = {
    id: "0199c4d8-0000-7000-8000-000000000030",
    title: "Ship v1",
    body: "",
    state: "active",
    category: null,
    startsOn: null,
    dueOn: null,
    createdBy: alice,
    taskCounts: { idea: 0, ready: 0, in_progress: 0, in_review: 0, done: 0, dropped: 0 },
    createdAt: "2026-10-09T10:00:00.000Z",
    updatedAt: "2026-10-09T10:00:00.000Z",
  };
  const task: RestTask = {
    id: "0199c4d8-0000-7000-8000-000000000010",
    number: 7,
    title: "Ship the release",
    body: "",
    state: "done",
    priority: "normal",
    owner: alice,
    workers: [],
    parentId: null,
    category: null,
    goalId: null,
    startsOn: null,
    dueOn: null,
    startedAt: null,
    doneAt: null,
    archivedAt: "2026-11-01T09:00:00.000Z",
    links: [],
    openDecisions: 0,
    openRuns: 0,
    createdAt: "2026-10-09T10:00:00.000Z",
    updatedAt: "2026-10-09T11:00:00.000Z",
  };
  /** A task on the board, whose page and forms have addresses. */
  const open: RestTask = {
    ...task,
    id: "0199c4d8-0000-7000-8000-000000000011",
    number: 8,
    title: "Write the notes",
    state: "ready",
    archivedAt: null,
  };
  /** What the pages hold of a project that is loaded: one task on its board, and one goal. */
  const data: ConsoleData = {
    me: undefined,
    error: undefined,
    loaded: true,
    projects: [],
    people: [],
    listed: [],
    teams: [],
    agents: [],
    organization: null,
    categories: [],
    plugins: [],
    tokens: [],
    project: undefined,
    projectLoaded: true,
    projectError: undefined,
    live: false,
    tasks: [open],
    decisions: [],
    goals: [goal],
    events: [],
    members: [],
    skills: undefined,
    projectPlugins: [],
    // No page of these tests acts: a form is drawn, or not, and nothing is sent.
    actions: {} as ConsoleActions,
    reload: () => undefined,
  };
  const navigation: Navigation = {
    go: () => undefined,
    replace: () => undefined,
    back: () => undefined,
  };
  /** The route of an address, its query among it. */
  const routeAt = (href: string) => {
    const [pathname = "", query] = href.split("?");
    return matchRoute(pathname, query === undefined ? "" : `?${query}`);
  };
  /** The page at an address, as the console shows it for a project. */
  const pageAt = (href: string, of: RestProject): string =>
    renderToStaticMarkup(
      <ProjectPages
        route={routeAt(href)}
        project={of}
        data={data}
        components={DEFAULT_COMPONENTS}
        navigation={navigation}
        client={{} as ConsoleClient}
        language="en"
        custom={(key) => <p>the page {key}</p>}
      />,
    );
  const notice = ENGLISH.messages.projects.settings.archivedNotice;
  const onlyOwner = ENGLISH.messages.roadmap.onlyOwner.title;
  /** The forms of whoever works in the project: a task, a decision, a page. */
  const anyones = [
    newTaskHref("web"),
    newDecisionHref("web"),
    taskHref("web", open.number, "edit"),
    taskHref("web", open.number, "ask"),
    docHref("web", "guides", { kind: "new" }),
  ];
  /** The forms of the roadmap, which are an owner's. */
  const owners = [newGoalHref("web"), goalHref("web", goal.id, { form: "edit" })];
  const forms = [...anyones, ...owners];
  /** A page's form, drawn once the page was read: a first drawing holds none of it anywhere. */
  const editPage = docHref("web", "guides/onboarding", { kind: "edit" });
  /** What names each form, where a page has other forms too: the search over the pages. */
  const formOf = (path: string): string =>
    path === anyones[4] ? `aria-label="${ENGLISH.messages.docs.newPageAria}"` : "<form";

  it("say that the project is archived over a page a console adds, as over the console's own", () => {
    const own = pageAt(customPageHref("mine", "web"), archived);
    expect(own).toContain(notice);
    expect(own).toContain("<p>the page mine</p>");
    expect(pageAt(projectHref("web", "feed"), archived)).toContain(notice);
    // Nothing stands over a page of a project in use.
    expect(pageAt(customPageHref("mine", "web"), inUse)).toBe("<p>the page mine</p>");
  });

  it("show no form at a form's address, and give an owner no reason that is untrue", () => {
    expect([...forms, editPage].map((href) => routeAt(href))).toMatchObject([
      { name: "new-task" },
      { name: "new-decision" },
      { name: "task", form: "edit" },
      { name: "task", form: "ask" },
      { name: "docs", view: { kind: "new" } },
      { name: "new-goal" },
      { name: "goal", form: "edit" },
      { name: "docs", view: { kind: "edit" } },
    ]);
    for (const path of [...forms, editPage]) {
      // The notice is the page: no form to write in, and no word that only an owner may.
      for (const role of ["owner", "member"] as const) {
        const seen = pageAt(path, { ...archived, role });
        expect(seen, path).toContain(notice);
        expect(seen, path).not.toContain("<form");
        expect(seen, path).not.toContain(onlyOwner);
      }
      expect(pageAt(path, inUse), path).not.toContain(notice);
    }
    for (const path of forms) {
      // A project in use shows what it showed: the form to its owner.
      expect(pageAt(path, inUse), path).toContain(formOf(path));
    }
    // And to a member who is no owner, the forms of whoever works there, and that an owner
    // sets the roadmap.
    for (const path of anyones) {
      expect(pageAt(path, { ...inUse, role: "member" }), path).toContain(formOf(path));
    }
    for (const path of owners) {
      const seen = pageAt(path, { ...inUse, role: "member" });
      expect(seen, path).toContain(onlyOwner);
      expect(seen, path).not.toContain("<form");
    }
  });

  it("lead to no form that is not shown: a task's, a decision's, a page's", () => {
    // Each page, and the ways it has to a form in a project in use.
    const ways: readonly (readonly [string, readonly string[]])[] = [
      [decisionsHref("web"), [newDecisionHref("web")]],
      [
        taskHref("web", open.number),
        [taskHref("web", open.number, "edit"), taskHref("web", open.number, "ask")],
      ],
      [docHref("web", "guides"), [docHref("web", "guides", { kind: "new" })]],
    ];
    for (const [path, to] of ways) {
      const used = pageAt(path, inUse);
      const read = pageAt(path, archived);
      for (const form of to) {
        expect(used, form).toContain(`href="${form}"`);
        expect(read, form).not.toContain(`href="${form}"`);
      }
      expect(read, path).toContain(notice);
    }
    // The task is read still, under the notice.
    expect(pageAt(taskHref("web", open.number), archived)).toContain("Write the notes");
  });

  it("invite nobody to write the first page where the project has none", () => {
    const write = docHref("web", "", { kind: "new" });
    const used = renderToStaticMarkup(<NoPages root writeHref={write} />);
    expect(used).toContain("No pages yet");
    expect(used).toContain("Write the first one");
    expect(used).toContain(`href="${write}"`);
    // Archived, the documents with no page say that: nothing is yet to come, and nothing leads on.
    const read = renderToStaticMarkup(<NoPages root />);
    expect(read).toContain("No pages");
    expect(read).toContain("No page was written in this project before it was archived.");
    expect(read).not.toContain("yet");
    expect(read).not.toContain("Write the first one");
    expect(read).not.toContain("<a");
    // A path that holds nothing says so in both, with the way to write it where a page is written.
    const at = docHref("web", "guides/setup", { kind: "new" });
    expect(renderToStaticMarkup(<NoPages root={false} writeHref={at} />)).toContain(`href="${at}"`);
    const nothing = renderToStaticMarkup(<NoPages root={false} />);
    expect(nothing).toContain("No page at this path");
    expect(nothing).not.toContain("<a");
    const korean = renderToStaticMarkup(
      <LanguageContext.Provider value={KOREAN}>
        <NoPages root />
      </LanguageContext.Provider>,
    );
    expect(korean).toContain("보관되기 전에 작성된 페이지가 없습니다");
    expect(korean).not.toContain("아직");
    expect(korean).not.toContain("첫 페이지를 쓰세요");
  });

  it("say a read of the folder or the page that failed with the way to read it again, never as no page", () => {
    const unread = renderToStaticMarkup(
      <DocumentsUnread said="The documents could not be loaded." onAgain={() => undefined} />,
    );
    expect(unread).toContain('class="sc-callout sc-callout-danger" role="alert"');
    expect(unread).toContain("The documents could not be loaded.");
    expect(unread).toContain(">Try again</button>");
    expect(unread).not.toContain("No pages");
    expect(unread).not.toContain("sc-spinner");
    const korean = renderToStaticMarkup(
      <LanguageContext.Provider value={KOREAN}>
        <DocumentsUnread said="문서를 불러올 수 없습니다." onAgain={() => undefined} />
      </LanguageContext.Provider>,
    );
    expect(korean).toContain(">다시 시도</button>");
  });

  it("offer nothing on a task's page that changes it: no word in its discussion, no state, no verdict", () => {
    // A task up for review, at a console that names who judges a task.
    const judged: RestTask = { ...open, state: "in_review", reviewer: alice };
    const at = (of: RestProject, tasks: readonly RestTask[] = [judged]): string =>
      renderToStaticMarkup(
        <ProjectPages
          route={routeAt(taskHref("web", judged.number))}
          project={of}
          data={{ ...data, tasks }}
          components={DEFAULT_COMPONENTS}
          navigation={navigation}
          client={{} as ConsoleClient}
          language="en"
          custom={() => null}
        />,
      );
    const used = at(inUse);
    expect(used).toContain('aria-label="Write a comment"');
    expect(used).toContain('<select class="sc-input" aria-label="State"');
    expect(used).toContain('aria-label="Review"');
    expect(used).toContain(">Put away</button>");
    const read = at(archived);
    expect(read).toContain("Write the notes");
    expect(read).not.toContain('aria-label="Write a comment"');
    expect(read).not.toContain("<select");
    expect(read).toContain("<dd>In review</dd>");
    expect(read).not.toContain('aria-label="Review"');
    expect(read).not.toContain(">Put away</button>");
    // At a console of before, which names nobody to judge a task, there is no verdict to give,
    // while the rest of the page is as it was.
    const older = at(inUse, [{ ...open, state: "in_review" }]);
    expect(older).not.toContain('aria-label="Review"');
    expect(older).toContain('aria-label="Write a comment"');
  });

  it("bring no task back from the board's archive, which is read still", () => {
    const rows = (of: RestProject): string =>
      renderToStaticMarkup(
        <ArchivedTaskRows project={of} items={[task]} busy={false} onRestore={() => undefined} />,
      );
    expect(rows(inUse)).toContain(">Bring back</button>");
    const read = rows(archived);
    expect(read).toContain(`href="${taskHref("web", task.number)}"`);
    expect(read).toContain("Ship the release");
    expect(read).not.toContain("<button");
  });
});

describe("what a page reads by itself", () => {
  const part = (value: string | undefined, problem: string | undefined): string =>
    renderToStaticMarkup(
      <ReadPart value={value} problem={problem} loading="Loading the rules">
        {(read) => <p>{read}</p>}
      </ReadPart>,
    );
  const failed = "The rules could not be read.";

  it("is said to be read while it is, and shown once it was", () => {
    const waiting = part(undefined, undefined);
    expect(waiting).toContain('class="sc-spinner"');
    expect(waiting).toContain("Loading the rules");
    expect(part("the rules", undefined)).toBe("<p>the rules</p>");
  });

  it("is said not to be read where the read failed, never left as a wait without end", () => {
    const unread = part(undefined, failed);
    expect(unread).toContain('role="alert"');
    expect(unread).toContain(failed);
    expect(unread).not.toContain("sc-spinner");
    // A later read that failed is said over what was read before, which stays.
    const stale = part("the rules", failed);
    expect(stale).toContain(failed);
    expect(stale).toContain("<p>the rules</p>");
  });

  it("names the parts of a task's page that could not be read, in the order of the page", () => {
    const unread = (parts: Parameters<typeof TaskPartsUnread>[0]["unread"]): string =>
      renderToStaticMarkup(<TaskPartsUnread unread={parts} />);
    // Every part read: nothing over the task.
    expect(unread({})).toBe("");
    expect(unread({ comments: false, history: false })).toBe("");
    const some = unread({ history: true, comments: true, parent: false });
    expect(some).toContain('role="alert"');
    expect(some).toContain("Some of this task could not be read: the discussion, what happened.");
    expect(unread({ follow: true, parent: true, comments: true, history: true })).toContain(
      "Some of this task could not be read: its notifications, the task it is part of, the discussion, what happened.",
    );
    const korean = renderToStaticMarkup(
      <LanguageContext.Provider value={KOREAN}>
        <TaskPartsUnread unread={{ comments: true, history: true }} />
      </LanguageContext.Provider>,
    );
    expect(korean).toContain("이 작업의 일부를 불러오지 못했습니다: 논의, 일어난 일.");
  });
});

describe("a task opened by its address that is not shown", () => {
  const missing = (gone: boolean): string =>
    renderToStaticMarkup(
      <TaskMissing gone={gone} boardHref={projectHref("web")} onAgain={() => undefined} />,
    );

  it("is said to be none only where the console said so, and not to have been read where the read failed", () => {
    const none = missing(true);
    expect(none).toContain("No such task");
    expect(none).toContain(`href="${projectHref("web")}"`);
    expect(none).not.toContain("could not be read");
    // A read that failed says nothing of whether there is such a task: said as that, with the
    // way to read it again, and never as a task that is not there.
    const unread = missing(false);
    expect(unread).toContain('class="sc-callout sc-callout-danger" role="alert"');
    expect(unread).toContain("The task could not be read.");
    expect(unread).toContain(">Try again</button>");
    expect(unread).not.toContain("No such task");
    expect(unread).not.toContain("sc-spinner");
    const korean = renderToStaticMarkup(
      <LanguageContext.Provider value={KOREAN}>
        <TaskMissing gone={false} boardHref={projectHref("web")} onAgain={() => undefined} />
      </LanguageContext.Provider>,
    );
    expect(korean).toContain("작업을 불러오지 못했습니다.");
    expect(korean).not.toContain("그런 작업이 없습니다");
  });

  it("is told apart by what the console answered: that there is none, or anything else", () => {
    expect(saysGone(new ApiError(404, "task.not_found", "The task was not found."))).toBe(true);
    // A console that could not answer, one that refused, a connection that failed: none of
    // them says that what was asked for is not there.
    expect(saysGone(new ApiError(500, "internal", "The console failed."))).toBe(false);
    expect(saysGone(new ApiError(403, "forbidden", "Not allowed."))).toBe(false);
    expect(saysGone(new ApiError(0, "network", "No answer."))).toBe(false);
    expect(saysGone(new TypeError("Failed to fetch"))).toBe(false);
    expect(saysGone(undefined)).toBe(false);
  });
});

describe("a project that was not loaded", () => {
  const missing = (gone: boolean): string =>
    renderToStaticMarkup(<ProjectMissing gone={gone} onAgain={() => undefined} />);

  it("is said to be none only where the console said so, and not to have been read where a read failed", () => {
    const none = missing(true);
    expect(none).toContain("No such project");
    expect(none).toContain('href="/"');
    expect(none).not.toContain("could not be read");
    // A read of the project's that failed, the console out of reach or one of its lists
    // unanswered, says nothing of whether there is one: said as that, with the way to read again.
    const unread = missing(false);
    expect(unread).toContain('class="sc-callout sc-callout-danger" role="alert"');
    expect(unread).toContain("The project could not be read.");
    expect(unread).toContain(">Try again</button>");
    expect(unread).not.toContain("No such project");
    const korean = renderToStaticMarkup(
      <LanguageContext.Provider value={KOREAN}>
        <ProjectMissing gone={false} onAgain={() => undefined} />
      </LanguageContext.Provider>,
    );
    expect(korean).toContain("프로젝트를 불러오지 못했습니다.");
    expect(korean).not.toContain("그런 프로젝트가 없습니다");
  });
});

describe("the archived projects on the workspace's settings (ADR-0193)", () => {
  it("are listed, and a read that failed is said and never shown as none", () => {
    const failed = "The archived projects could not be read.";
    // None, read as none: nothing of them on the page.
    expect(renderToStaticMarkup(<ArchivedProjects projects={[]} problem={undefined} />)).toBe("");
    const unread = renderToStaticMarkup(<ArchivedProjects projects={[]} problem={failed} />);
    expect(unread).toContain("Archived projects");
    expect(unread).toContain('role="alert"');
    expect(unread).toContain(failed);
  });
});

describe("who may be named to judge a task, as the page offers it (ADR-0215, ADR-0219)", () => {
  const person = (login: string, overrides: Partial<RestPerson> = {}): RestPerson => ({
    id: `0199c4d8-0000-7000-8000-0000000000${String(login.length).padStart(2, "0")}${login.charCodeAt(0)}`,
    login,
    name: null,
    avatar: null,
    role: "member",
    status: "active",
    source: "listed",
    deactivatedAt: null,
    ...overrides,
  });
  const member = (one: RestPerson) => ({
    person: one,
    role: "member" as const,
    addedAt: "2026-10-09T10:00:00.000Z",
  });

  it("is whoever may work in the project: its members who are in, and the administrators", () => {
    const alice = person("alice", { role: "admin" });
    const bob = person("bob");
    const carol = person("carol");
    const dana = person("dana", { status: "deactivated" });
    const erin = person("erin", { role: "admin", status: "deactivated" });
    const frank = person("frank");
    const everyone = [alice, bob, carol, dana, erin, frank];
    // A private project lists bob and dana: bob, and the administrator who is listed in none.
    expect(reviewersOf([member(bob), member(dana)], everyone).map((one) => one.login)).toEqual([
      "bob",
      "alice",
    ]);
    // An administrator who is a member too is named once, where the members stand.
    expect(reviewersOf([member(alice), member(carol)], everyone).map((one) => one.login)).toEqual([
      "alice",
      "carol",
    ]);
    // A project nobody is listed in still has its administrators; a workspace read as nobody, none.
    expect(reviewersOf([], everyone).map((one) => one.login)).toEqual(["alice"]);
    expect(reviewersOf([], [])).toEqual([]);
  });

  it("is offered where the console names who judges a task, and not at a console of before", () => {
    // `null` is a task that names nobody; a field left out is a console that names none at all.
    expect(namesReviewers([{ reviewer: null }])).toBe(true);
    expect(namesReviewers([{ reviewer: person("bob") }, { reviewer: null }])).toBe(true);
    expect(namesReviewers([{}])).toBe(false);
    expect(namesReviewers([{ reviewer: undefined }, { reviewer: undefined }])).toBe(false);
    // A board with no task yet says nothing either way: taken to be this page's own console.
    expect(namesReviewers([])).toBe(true);
  });
});

describe("what is left of the notes on the skills past a page (ADR-0275)", () => {
  it("is what the console counts past the page, and none where the page holds the last of them", () => {
    const page = (length: number, total?: number) => ({
      items: Array.from({ length }, () => ({}) as RestPackNotes["items"][number]),
      total,
    });
    expect(notesLeftAfter(page(20, 45), 0)).toBe(25);
    expect(notesLeftAfter(page(5, 45), 40)).toBe(0);
    // A list exactly a page long, or pages long, offers no press past its last page.
    expect(notesLeftAfter(page(20, 20), 0)).toBe(0);
    expect(notesLeftAfter(page(20, 40), 20)).toBe(0);
    // A console from before counts nothing: a full page may have more behind it, a short one not.
    expect(notesLeftAfter(page(20), 0)).toBeUndefined();
    expect(notesLeftAfter(page(7), 20)).toBe(0);
  });
});

describe("a part of a person's decisions read again behind its page (ADR-0304)", () => {
  const items = (...ids: number[]) =>
    ids.map((id) => ({ decision: { id: `d${id}` } }) as RestMyDecisions["items"][number]);
  const ids = (read: { readonly items: RestMyDecisions["items"] }) =>
    read.items.map((item) => item.decision.id);

  it("is read with every beat where it waits for someone, and every few minutes where it is the record", () => {
    // What waits is what the number beside the tab counts: read at the moment the number is.
    expect(DECISION_PART_PACE.addressed).toBe("often");
    expect(DECISION_PART_PACE.raised).toBe("often");
    // The record only grows, and is read as far as the page holds it: it is what a window in
    // view would ask for most, to show what an answer given in it shows at once.
    expect(DECISION_PART_PACE.answered).toBe("seldom");
    expect(DECISION_PART_PACE.answeredRaised).toBe("seldom");
  });

  it("is the answer where the answer is the whole part: what was handed on is gone from it", () => {
    const read = decisionsReadAgain(items(1, 2, 3), { items: items(1, 3), more: false }, 20);
    expect(ids(read)).toEqual(["d1", "d3"]);
    expect(read.rest).toBe(0);
    // A part read for the first time holds nothing yet.
    expect(ids(decisionsReadAgain(undefined, { items: items(4), more: false }, 20))).toEqual([
      "d4",
    ]);
  });

  it("says what is left past a part read as far as the page held it", () => {
    const read = decisionsReadAgain(items(1, 2), { items: items(1, 2), more: true, total: 7 }, 2);
    expect(ids(read)).toEqual(["d1", "d2"]);
    expect(read.rest).toBe(5);
    // A console from before counts nothing: there is more, and how many is not said.
    expect(
      decisionsReadAgain(items(1, 2), { items: items(1, 2), more: true }, 2).rest,
    ).toBeUndefined();
  });

  it("keeps what the page held past the longest read, each decision once", () => {
    // A page grown past what one read answers: the read is its beginning, and the rest stays,
    // without the decision the beginning now holds where one before it left the part.
    const read = decisionsReadAgain(
      items(1, 2, 3, 4, 5),
      { items: items(2, 3, 4), more: true, total: 4 },
      3,
    );
    expect(ids(read)).toEqual(["d2", "d3", "d4", "d5"]);
    expect(read.rest).toBe(0);
  });
});
