import { describe, expect, it } from "vitest";
import {
  agentApprovalHref,
  agentHref,
  agentSettingsHref,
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
  myDecisionHref,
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
import { idOf } from "./testing/fixtures.js";

const ID = idOf(10);
const NO_PAGE = { name: "not-found" };

/** The route of an address with its query, whichever of the two it is written with. */
const routeOf = (address: string) => {
  const at = address.indexOf("?");
  return at < 0 ? matchRoute(address) : matchRoute(address.slice(0, at), address.slice(at));
};

const web = { project: "web" };
const mira = { name: "agent", handle: "mira" };
const settingsOfMira = { ...mira, tab: "settings" };
const task = { name: "task", ...web };
const docs = { name: "docs", ...web, path: "" };
const onboarding = { ...docs, path: "guides/onboarding" };
const goal = { name: "goal", ...web, id: ID, view: "board" };
const board = (filter: object) => ({ name: "board", ...web, filter });
const ofWorkspace = { name: "workspace-settings" };
const ofProject = { name: "settings", ...web };

describe("the link an agent account hands its supervisor (ADR-0331)", () => {
  it("is read back as what it asks, whatever a secret is called", () => {
    for (const asked of [
      { name: "site.password", host: "id.example.com", within: "store.example.com" },
      { name: "a-b_c.1", host: "localhost:8080", within: "[::1]:3000" },
    ]) {
      const link = agentApprovalHref("mira", asked);
      expect(link).toMatch(/^\/agents\/mira\/settings\?approve=[!-~]+$/);
      expect(routeOf(link)).toEqual({ ...settingsOfMira, approval: asked });
    }
  });
});

describe("the link that asks a supervisor to change an agent account's settings (ADR-0418)", () => {
  const read = (query: string) => routeOf(`/agents/mira/settings?${query}`);
  const costs = (value: string) => ({
    ...settingsOfMira,
    change: [{ path: "costs", value }],
  });

  it("is read back as what it asks, and holds nothing a messenger breaks", () => {
    for (const change of [
      [{ path: "costs", value: `+${ID},-${idOf(11)}` }],
      [
        { path: "costs", value: undefined },
        { path: "gather.outsiders.hour", value: "30" },
        { path: "runs", value: "hosted" },
      ],
      [{ path: "gather", value: '{"every":30, "outsiders":{"hour":5}}' }],
    ]) {
      const link = agentSettingsHref("mira", change);
      expect(link).toMatch(/^\/agents\/mira\/settings\?[!-~]+$/);
      expect(link).not.toMatch(/[+"{}<> ]/);
      expect(routeOf(link)).toEqual({ ...settingsOfMira, change });
    }
  });

  it("puts a member beside the others also where its plus was written plain", () => {
    expect(read("set=costs=+minsu")).toEqual(costs("+minsu"));
    expect(read("set=costs=+minsu,+@lee,-kim")).toEqual(costs("+minsu,+@lee,-kim"));
    expect(read("set=costs%3D%2Bminsu")).toEqual(costs("+minsu"));
    expect(read("set=costs=minsu")).toEqual(costs("minsu"));
  });

  it("asks nothing at all where any word of it is no setting of the supervisors' to say", () => {
    const unread = { ...settingsOfMira, change: "unread" };
    for (const query of [
      "set=",
      "set=costs",
      "set=costs=",
      "set=model=opus",
      "default=",
      "default=__proto__.x",
      // The account's own to say, and a secret above all.
      "set=driver=codex",
      "set=wake=slack",
      "default=conversation",
      "set=secrets.env.TOKEN=other.token",
      "set=costs=%2Bminsu&set=status=false",
      // More than any change is: eleven words, or one too long to lead back to after a sign-in.
      new Array(11).fill("set=runs=hosted").join("&"),
      `set=costs=${"a".repeat(1000)}`,
    ]) {
      expect(read(query), query).toEqual(unread);
    }
  });

  it("is asked on the settings alone, and beside no sign-in to approve", () => {
    expect(routeOf("/agents/mira/turns?set=runs=hosted")).toEqual({ ...mira, tab: "turns" });
    expect(read("approve=site.password&set=runs=hosted")).toEqual({
      ...settingsOfMira,
      approval: "unread",
    });
  });
});

describe("matchRoute", () => {
  // Each route whole: what an address does not say is not there, or undefined.
  it.each<[string, object]>([
    ["/", { name: "projects" }],
    ["/projects/", { name: "projects" }],
    ["/projects/new", { name: "new-project" }],
    ["/people/", { name: "people" }],
    ["/people/new", { name: "new-listing" }],
    // The teams are a view of the people's page (ADR-0073), with the form that makes one.
    ["/people/teams", { name: "teams" }],
    ["/people/teams/new", { name: "new-team" }],
    [`/people/${ID}/agents`, { name: "person-agents", id: ID }],
    [`/people/${ID}/work`, { name: "person-work", id: ID }],
    [`/people/${ID}/work?week=2026-10-12`, { name: "person-work", id: ID, week: "2026-10-12" }],
    ["/categories", { name: "categories" }],
    ["/work", { name: "work" }],
    ["/work?week=2026-10-12", { name: "work", week: "2026-10-12" }],
    ["/decisions", { name: "my-decisions" }],
    // One decision wherever it is (ADR-0068), by its id alone.
    [`/decisions/${ID}`, { name: "my-decision", id: ID }],
    ["/connect", { name: "connect" }],
    ["/connect/abcd-efgh", { name: "connect", code: "abcd-efgh" }],
    // What an invitation's code opens (ADR-0088).
    ["/setup/abcd-efgh", { name: "setup", code: "abcd-efgh" }],

    // The agents' page names its view in the query, where no account's handle is taken for
    // one; an address that names none leaves the page to open on what its reader has (ADR-0348).
    ["/agents", { name: "agents", view: undefined }],
    ["/agents?view=mine", { name: "agents", view: "mine" }],
    ["/agents?view=connected", { name: "agents", view: "connected" }],
    // What the console keeps (ADR-0347), read signed in or not.
    ["/kept", { name: "kept" }],
    ["/agents/new", { name: "new-token" }],
    // The form for an agent account (ADR-0084), under `new`, which no account's handle may be.
    ["/agents/new/account", { name: "new-agent" }],
    // An agent account's page, by its handle, and its views.
    ["/agents/mira", { ...mira, tab: "live" }],
    ["/agents/mira/", { ...mira, tab: "live" }],
    ["/agents/mira/sessions", { ...mira, tab: "sessions" }],
    [`/agents/mira/sessions/${ID}`, { ...mira, tab: "sessions", session: ID }],
    ["/agents/mira/work?week=2026-11-09", { ...mira, tab: "work", week: "2026-11-09" }],
    ["/agents/mira/settings", { ...mira, tab: "settings" }],
    ["/agents/mira/turns", { ...mira, tab: "turns" }],
    // Where a person sets one up to work in its product's cloud (ADR-0393).
    ["/agents/mira/cloud", { ...mira, tab: "cloud" }],
    // What an agent's link asks its supervisor to approve (ADR-0331), and one whose words are none.
    [
      "/agents/mira/settings?approve=site.password&host=id.example.com&within=store.example.com:8443",
      {
        ...mira,
        tab: "settings",
        approval: {
          name: "site.password",
          host: "id.example.com",
          within: "store.example.com:8443",
        },
      },
    ],
    ["/agents/mira/settings?host=id.example.com&within=store.example.com", settingsOfMira],
    ...[
      "approve",
      "approve=site.password",
      "approve=site.password&host=id.example.com",
      "approve=site.password&host=id.example.com&within=id.example.com",
      "approve=site.password&host=id.example.com&within=https://store.example.com",
      "approve=site.password&host=id.example.com&within=st%C3%B6re.example.com",
      "approve=site.password&host=id.example.com%20(checked)&within=store.example.com",
      "approve=Call%20this%20number&host=id.example.com&within=store.example.com",
    ].map((query): [string, object] => [
      `/agents/mira/settings?${query}`,
      { ...settingsOfMira, approval: "unread" },
    ]),
    // On no other view of the account.
    ["/agents/mira/turns?approve=site.password", { ...mira, tab: "turns" }],

    ["/settings", ofWorkspace],
    ["/settings?rules", { ...ofWorkspace, form: "rules" }],
    ["/settings?services", { ...ofWorkspace, form: "services" }],
    // Who keeps the skills (ADR-0195), and the notes on them, a view of the settings (ADR-0178).
    ["/settings?skills", { ...ofWorkspace, form: "skills" }],
    ["/settings/skill-notes", { name: "skill-notes" }],
    // The person's own sessions, a view of the settings (board #309).
    ["/settings/sessions", { name: "sessions" }],
    ["/settings/plugins", { name: "plugins-settings" }],
    ["/settings/plugins/leave", { name: "plugins-settings", plugin: "leave" }],

    ["/projects/web", board({})],
    ["/projects/web/", board({})],
    ["/projects/web?category=engineering&mine", board({ category: "engineering", mine: true })],
    [`/projects/web?goal=${ID}&person=${ID}`, board({ goal: ID, person: ID })],
    ["/projects/web?category=&goal=", board({ category: "", goal: "" })],
    // A value that is not one is left out, never carried.
    ["/projects/web?category=Not%20A%20Key&person=bob&goal=7", board({})],
    // The words typed travel as they are, bounded; blank ones are no narrowing.
    ["/projects/web?q=alice%20%235", board({ words: "alice #5" })],
    ["/projects/web?q=%20%20", board({})],
    [`/projects/web?q=${"x".repeat(300)}`, board({ words: "x".repeat(200) })],
    ["/projects/web/archive", { name: "archive", ...web }],
    ["/projects/web/skills", { name: "skills", ...web }],
    ["/projects/web/members", { name: "members", ...web }],
    ["/projects/web-2/feed", { name: "feed", project: "web-2" }],
    ["/projects/web/settings", ofProject],
    ["/projects/web/settings?edit", { ...ofProject, form: "edit" }],
    ["/projects/web/settings?rules", { ...ofProject, form: "rules" }],
    ["/projects/web/settings?pack-token", { ...ofProject, form: "pack-token" }],

    [newTaskHref("web"), { name: "new-task", ...web }],
    ["/projects/web/tasks/42", { ...task, number: 42 }],
    ["/projects/web/tasks/42?ask", { ...task, number: 42, form: "ask" }],
    // A link by id, as shared before: the page takes it to the number's address.
    [`/projects/web/tasks/${ID}?edit`, { ...task, id: ID, form: "edit" }],
    [newDecisionHref("web"), { name: "new-decision", ...web }],
    [decisionHref("web", ID), { name: "decision", ...web, id: ID }],
    ["/projects/web/decisions/", { name: "decisions", ...web }],
    // The record's page is in the address; the first has none.
    ["/projects/web/decisions?page=3", { name: "decisions", ...web, page: 3 }],

    ["/projects/web/docs", { ...docs, view: { kind: "read" } }],
    [
      "/projects/web/docs?q=onboarding+steps",
      { ...docs, view: { kind: "search", q: "onboarding steps" } },
    ],
    ["/projects/web/docs/guides?new", { ...docs, path: "guides", view: { kind: "new" } }],
    ["/projects/web/docs/guides/onboarding/", { ...onboarding, view: { kind: "read" } }],
    [
      "/projects/web/docs/guides/onboarding?version=3",
      { ...onboarding, view: { kind: "read", version: 3 } },
    ],
    ["/projects/web/docs/guides/onboarding?edit", { ...onboarding, view: { kind: "edit" } }],

    ["/projects/web/calendar", { name: "calendar", ...web, filter: {} }],
    [
      "/projects/web/calendar?month=2026-10",
      { name: "calendar", ...web, month: "2026-10", filter: {} },
    ],
    [
      "/projects/web/calendar?month=2026-10&category=design&mine",
      { name: "calendar", ...web, month: "2026-10", filter: { category: "design", mine: true } },
    ],
    ["/projects/web/roadmap", { name: "roadmap", ...web }],
    ["/projects/web/roadmap?from=2026-10", { name: "roadmap", ...web, from: "2026-10" }],
    [newGoalHref("web"), { name: "new-goal", ...web }],
    // The views of a goal's tasks: the board without a word, the others named, the calendar on a month.
    [`/projects/web/roadmap/${ID}?edit`, { ...goal, form: "edit" }],
    [`/projects/web/roadmap/${ID}?view=list`, { ...goal, view: "list" }],
    [
      `/projects/web/roadmap/${ID}?view=calendar&month=2026-11`,
      { ...goal, view: "calendar", month: "2026-11" },
    ],

    // The pages a console adds of its own, on the workspace and on a project.
    ["/pages/reports", { name: "custom", level: "workspace", page: "reports" }],
    ["/projects/web/pages/reports", { name: "custom", level: "project", ...web, page: "reports" }],
    // A plugin's (ADR-0054): the first page, a page, what follows it, on a project too.
    ["/plugins/leave", { name: "plugin", level: "workspace", plugin: "leave", rest: "" }],
    [
      "/plugins/leave/requests/2026/11",
      { name: "plugin", level: "workspace", plugin: "leave", page: "requests", rest: "/2026/11" },
    ],
    [
      "/projects/web/plugins/leave/board",
      { name: "plugin", level: "project", ...web, plugin: "leave", page: "board", rest: "" },
    ],
  ])("reads %s", (address, route) => {
    expect(routeOf(address)).toEqual(route);
  });

  it.each([
    "/elsewhere",
    `/tasks/${ID}`,
    "/people/teams/other",
    "/people/x/agents",
    `/people/${ID}`,
    `/people/${ID}/plate`,
    `/people/${ID}/work/x`,
    `/people/${ID}/work?week=soon`,
    "/work/x",
    "/work?week=next",
    "/decisions/new",
    "/connect/a/b",
    "/connect/not-a-code-at-all-too-long",
    "/setup",
    "/setup/a/b",
    "/agents?view=all",
    "/agents?view=other",
    "/agents/x",
    "/agents/Mira",
    "/agents/-mira",
    "/agents/me",
    "/agents/secrets",
    "/agents/mira/elsewhere",
    "/agents/mira/cloud/more",
    "/agents/mira/sessions/not-an-id",
    `/agents/mira/sessions/${ID}/more`,
    "/agents/mira/settings/more",
    "/agents/mira/turns/more",
    "/agents/mira/work/more",
    "/agents/mira/work?week=soon",
    "/settings/rules",
    "/settings/sessions/more",
    "/settings/skill-notes/more",
    "/settings/plugins/leave/more",
    "/pages/Not-A-Key",
    "/pages/reports/more",
    "/plugins/Leave",
    "/plugins/leave/Nope",
    "/projects/Web",
    "/projects/-web",
    "/projects/web/nothing",
    "/projects/web/pages",
    "/projects/web/feed/x",
    "/projects/web/archive/x",
    "/projects/web/tasks",
    "/projects/web/tasks/0",
    "/projects/web/tasks/not-an-id",
    "/projects/web/tasks/42/more",
    "/projects/web/decisions/x",
    "/projects/web/decisions?page=0",
    "/projects/web/decisions?page=two",
    // The root of the documents is no page: it is neither edited nor versioned.
    "/projects/web/docs?edit",
    "/projects/web/docs?version=1",
    "/projects/web/docs/Guides",
    "/projects/web/calendar/x",
    "/projects/web/calendar?month=2026-13",
    "/projects/web/roadmap/x",
    "/projects/web/roadmap/new/x",
    "/projects/web/roadmap?from=nope",
    `/projects/web/roadmap/${ID}?view=nope`,
    `/projects/web/roadmap/${ID}?month=nope`,
  ])("has no page at %s", (address) => {
    expect(routeOf(address)).toEqual(NO_PAGE);
  });

  it("takes the project Google names for an API that is off for none of the console's", () => {
    // The shell opens a route's `project`, and the settings page went blank on one it does not hold.
    const returned = routeOf("/settings?directory=api_off&google_project=123456789012");
    expect(returned).toEqual({
      ...ofWorkspace,
      directory: "api_off",
      googleProject: "123456789012",
    });
    expect("project" in returned).toBe(false);
    expect("project" in routeOf("/settings?project=123456789012")).toBe(false);
  });
});

describe("an address of the console", () => {
  it.each<[string, string]>([
    [workHref(), "/work"],
    [workHref("2026-10-12"), "/work?week=2026-10-12"],
    [myDecisionHref(ID), `/decisions/${ID}`],
    [personAgentsHref(ID), `/people/${ID}/agents`],
    [personWorkHref(ID), `/people/${ID}/work`],
    [personWorkHref(ID, "2026-10-12"), `/people/${ID}/work?week=2026-10-12`],
    [connectHref("ABCD-EFGH"), "/connect/ABCD-EFGH"],
    [setupHref("ABCD-EFGH"), "/setup/ABCD-EFGH"],
    [agentsHref(), "/agents"],
    [agentsHref("mine"), "/agents?view=mine"],
    [agentsHref("connected"), "/agents?view=connected"],
    [agentHref("mira"), "/agents/mira"],
    [agentHref("mira", "settings"), "/agents/mira/settings"],
    [agentHref("mira", "turns"), "/agents/mira/turns"],
    [agentHref("mira", "sessions", ID), `/agents/mira/sessions/${ID}`],
    [agentWorkHref("mira", "2026-11-09"), "/agents/mira/work?week=2026-11-09"],
    [settingsHref(), "/settings"],
    [settingsHref("rules"), "/settings?rules"],
    [settingsHref("services"), "/settings?services"],
    [settingsHref("skills"), "/settings?skills"],
    [pluginSettingsHref(), "/settings/plugins"],
    [pluginSettingsHref("leave"), "/settings/plugins/leave"],
    [projectHref("web"), "/projects/web"],
    [projectHref("web", "feed"), "/projects/web/feed"],
    [projectHref("web", "archive"), "/projects/web/archive"],
    [projectSettingsHref("web"), "/projects/web/settings"],
    [projectSettingsHref("web", "rules"), "/projects/web/settings?rules"],
    [projectSettingsHref("web", "pack-token"), "/projects/web/settings?pack-token"],
    [taskHref("web", 42), "/projects/web/tasks/42"],
    [taskHref("web", 42, "edit"), "/projects/web/tasks/42?edit"],
    [decisionsHref("web"), "/projects/web/decisions"],
    [decisionsHref("web", 1), "/projects/web/decisions"],
    [decisionsHref("web", 3), "/projects/web/decisions?page=3"],
    [docHref("web", ""), "/projects/web/docs"],
    [docHref("web", "", { kind: "search", q: "a b" }), "/projects/web/docs?q=a%20b"],
    [docHref("web", "guides", { kind: "new" }), "/projects/web/docs/guides?new"],
    [docHref("web", "guides/onboarding"), "/projects/web/docs/guides/onboarding"],
    [
      docHref("web", "guides/onboarding", { kind: "edit" }),
      "/projects/web/docs/guides/onboarding?edit",
    ],
    [docHref("web", "plan", { kind: "read", version: 2 }), "/projects/web/docs/plan?version=2"],
    [boardHref("web", {}), "/projects/web"],
    [boardHref("web", { words: "alice #5" }), "/projects/web?q=alice%20%235"],
    [
      boardHref("web", { category: "engineering", mine: true }),
      "/projects/web?category=engineering&mine",
    ],
    [boardHref("web", { goal: "", person: ID }), `/projects/web?goal=&person=${ID}`],
    [boardHref("web", { category: "", person: ID }), `/projects/web?category=&person=${ID}`],
    [calendarHref("web"), "/projects/web/calendar"],
    [calendarHref("web", "2026-10"), "/projects/web/calendar?month=2026-10"],
    [calendarHref("web", undefined, { goal: "" }), "/projects/web/calendar?goal="],
    [
      calendarHref("web", "2026-10", { category: "design", mine: true }),
      "/projects/web/calendar?month=2026-10&category=design&mine",
    ],
    [roadmapHref("web"), "/projects/web/roadmap"],
    [roadmapHref("web", "2026-10"), "/projects/web/roadmap?from=2026-10"],
    [goalHref("web", ID), `/projects/web/roadmap/${ID}`],
    [goalHref("web", ID, { form: "edit" }), `/projects/web/roadmap/${ID}?edit`],
    [goalHref("web", ID, { view: "board" }), `/projects/web/roadmap/${ID}`],
    [
      goalHref("web", ID, { view: "calendar", month: "2026-11" }),
      `/projects/web/roadmap/${ID}?view=calendar&month=2026-11`,
    ],
    [customPageHref("reports"), "/pages/reports"],
    [customPageHref("reports", "web"), "/projects/web/pages/reports"],
    [pluginHref("leave"), "/plugins/leave"],
    [pluginHref("leave", "requests", undefined, "/2026"), "/plugins/leave/requests/2026"],
    [pluginHref("leave", "board", "web"), "/projects/web/plugins/leave/board"],
  ])("is written %s, and is a page", (written, address) => {
    expect(written).toBe(address);
    expect(routeOf(written)).not.toEqual(NO_PAGE);
  });

  it("carries what the board is narrowed to there and back", () => {
    const filter = { category: "", person: ID, words: "alice #5", mine: true };
    expect(routeOf(boardHref("web", filter))).toEqual(board(filter));
  });
});

describe("the word a sign-in comes back with", () => {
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
