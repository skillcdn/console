import { describe, expect, it } from "vitest";
import {
  ApiError,
  type RestHome,
  type RestMe,
  type RestMyDecisions,
  type RestPackNotes,
  type RestPerson,
  type RestPlugin,
  type RestProject,
  type RestTask,
  type RestToken,
} from "./api.js";
import {
  ArchivedProjects,
  ArchivedTaskRows,
  agentsViewOpened,
  type CustomPage,
  connectsNoAgent,
  createConsole,
  customPageLabel,
  DECISION_PART_PACE,
  DEFAULT_COMPONENTS,
  decisionsReadAgain,
  languageToKeep,
  notesLeftAfter,
  onlyOnOwnPages,
  ProjectMissing,
  ProjectPages,
  ProjectsPage,
  ReadPart,
  reviewersOf,
  saysNoProjectOverTiles,
  TaskMissing,
  TaskPartsUnread,
} from "./console.js";
import type { ConsoleActions, ConsoleData } from "./data.js";
import { DocumentsUnread, NoPages } from "./docs-page.js";
import { ENGLISH, KOREAN } from "./i18n/index.js";
import {
  customPageHref,
  decisionsHref,
  docHref,
  goalHref,
  matchRoute,
  type Navigation,
  newDecisionHref,
  newGoalHref,
  newTaskHref,
  projectHref,
  taskHref,
} from "./router.js";
import { drawer, drawn, drawnIn, nothing } from "./testing/drawing.js";
import { neverClient, neverPlugin } from "./testing/fakes.js";
import { ALICE, aGoal, aProject, aTask, BOB, CAROL, idOf, person } from "./testing/fixtures.js";
import { saysGone } from "./use-action.js";

const ID = idOf(10);

describe("a page a console adds of its own", () => {
  it("is named in the language of whoever looks, or in one it has words for", () => {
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
});

const inUse = aProject();
const archived = aProject({ archivedAt: "2026-12-01T09:00:00.000Z" });
const goal = aGoal();
const task = aTask({
  title: "Ship the release",
  state: "done",
  archivedAt: "2026-11-01T09:00:00.000Z",
});
/** A task on the board, whose page and forms have addresses. */
const open = aTask({ id: idOf(11), number: 8, title: "Write the notes" });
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
  reload: nothing,
};
const navigation: Navigation = {
  go: nothing,
  replace: nothing,
  back: nothing,
};
/** The route of an address, its query among it. */
const routeAt = (href: string) => {
  const [pathname = "", query] = href.split("?");
  return matchRoute(pathname, query === undefined ? "" : `?${query}`);
};
const drawPages = drawer(ProjectPages, {
  data,
  components: DEFAULT_COMPONENTS,
  navigation,
  client: neverClient(),
  language: "en",
  custom: (key) => <p>the page {key}</p>,
});
/** The page at an address, as the console shows it for a project. */
const pageAt = (href: string, of: RestProject): string =>
  drawPages({ route: routeAt(href), project: of });

/** A board a team puts in place of the default one; a component of its own, not one made in the test. */
const OwnBoard = () => <p>a board of the team</p>;

describe("createConsole", () => {
  it("assembles an app from the default components, and the ones a team replaces", () => {
    const { App } = createConsole({ client: neverClient(), title: "Acme" });
    const html = drawn(<App initialPath="/projects/web" />);
    // Before the server has answered who is signed in, the page waits.
    expect(html).toContain("sc-loading");
    // A page is drawn of the components it is given, a team's own in the place of the default.
    const page = { route: routeAt(projectHref("web")), project: inUse };
    expect(drawPages(page)).toContain('class="sc-board');
    const own = drawPages({ ...page, components: { ...DEFAULT_COMPONENTS, Board: OwnBoard } });
    expect(own).toContain("<p>a board of the team</p>");
    expect(own).not.toContain('class="sc-board');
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

describe("what someone new meets on the front page and a board (ADR-0348)", () => {
  const words = ENGLISH.messages;
  /** Whoever is signed in on the pages themselves, with the front page as they arranged it. */
  const meOf = (who: RestPerson, home: RestHome | null = null): RestMe =>
    ({
      workspace: {
        name: "Acme",
        tokenDaysAtMost: null,
        skills: { source: "", address: null },
        language: null,
      },
      person: who,
      agent: null,
      session: null,
      language: null,
      home,
    }) as unknown as RestMe;
  /** A plugin that is on, with one widget for the front page. */
  const hello = {
    key: "hello",
    name: { en: "Hello" },
    state: "enabled",
    console: null,
    pages: [],
    notices: [],
    widgets: [
      {
        key: "latest",
        name: { en: "Latest" },
        place: "home:top",
        sizes: ["small", "medium"],
        defaultSize: "small",
      },
    ],
  } as unknown as RestPlugin;
  const WIDGET = "widget:hello:latest";
  const web = aProject();
  const drawHome = drawer(ProjectsPage, {
    components: DEFAULT_COMPONENTS,
    navigation,
    // A widget's frame takes its plugin's client as it is drawn, and asks it nothing here.
    client: neverClient({ plugin: () => neverPlugin({ frameUrl: () => "/plugins/hello/frame" }) }),
    language: "en",
    making: false,
    notices: { value: undefined, failed: undefined, again: () => {}, now: async () => {} },
  });
  const homeOf = (over: Partial<ConsoleData>): string => drawHome({ data: { ...data, ...over } });
  /** Where each tile stands, by its id. */
  const cells = (html: string): Record<string, string> =>
    Object.fromEntries(
      [...html.matchAll(/data-tile="([^"]+)" style="([^"]*)"/g)].map(([, tile, style]) => [
        tile,
        style,
      ]),
    );
  const newProject = 'href="/projects/new"';

  it("is drawn once what stands for the reader is known, so that nothing moves under the pointer (ADR-0404)", () => {
    const held = drawHome({
      data: { ...data, me: meOf(CAROL), plugins: [hello] },
      notices: undefined,
    });
    expect(held).toContain("sc-spinner");
    expect(held).not.toContain("sc-page-title");
    expect(held).not.toContain("data-tile=");
    expect(homeOf({ me: meOf(CAROL), plugins: [hello] })).toContain("sc-page-title");
  });

  it("tells a member who is in no project so, over the plugins' tiles, and how one comes to stand there", () => {
    const html = homeOf({ me: meOf(CAROL), plugins: [hello] });
    expect(html).toContain(
      `<p class="sc-callout-title">${words.projects.empty.titleMember}</p><div class="sc-callout-body">${words.projects.empty.bodyMember}</div>`,
    );
    // Above the tiles, which are a plugin's alone; and no way to make a project, which is not theirs.
    expect(html.indexOf(words.projects.empty.titleMember)).toBeLessThan(html.indexOf("data-tile="));
    expect(Object.keys(cells(html))).toEqual([WIDGET]);
    expect(html).not.toContain(newProject);
    // In Korean as well.
    expect(drawHome({ data: { ...data, me: meOf(CAROL), plugins: [hello] } }, KOREAN)).toContain(
      KOREAN.messages.projects.empty.titleMember,
    );
  });

  it("tells an administrator that there is no project yet, with the way to make the first", () => {
    const html = homeOf({ me: meOf(ALICE), plugins: [hello] });
    expect(html).toContain(
      `<p class="sc-callout-title">${words.projects.empty.title}</p><div class="sc-callout-body">${words.projects.empty.body}</div>`,
    );
    expect(html).not.toContain(words.projects.empty.titleMember);
    // In the page's head and on the notice.
    expect(html.split(newProject)).toHaveLength(3);
  });

  it("says the same in the tiles' place where the page has no tile at all, once", () => {
    const html = homeOf({ me: meOf(CAROL), plugins: [] });
    expect(html.split(words.projects.empty.titleMember)).toHaveLength(2);
    expect(html).not.toContain("sc-callout");
    expect(html).toContain(words.projects.empty.bodyMember);
    // A widget the person took off the page is no tile either.
    const hidden = homeOf({
      me: meOf(CAROL, { hidden: [WIDGET], layouts: {} }),
      plugins: [hello],
    });
    expect(hidden).not.toContain("sc-callout");
    expect(hidden.split(words.projects.empty.titleMember)).toHaveLength(2);
  });

  it("says nothing of it to a member with a project, which stands before the plugins' tiles", () => {
    const html = homeOf({ me: meOf(CAROL), projects: [web], plugins: [hello] });
    expect(html).not.toContain(words.projects.empty.titleMember);
    expect(html).not.toContain("sc-callout");
    expect(cells(html)).toEqual({
      [`project:${web.id}`]: "--sc-tile-x:0;--sc-tile-y:0;--sc-tile-w:1;--sc-tile-h:1",
      [WIDGET]: "--sc-tile-x:0;--sc-tile-y:1;--sc-tile-w:2;--sc-tile-h:2",
    });
  });

  it("leaves the front page of someone who arranged it as they left it", () => {
    const kept = [
      { tile: WIDGET, x: 0, y: 0, size: "small" as const },
      { tile: `project:${web.id}`, x: 2, y: 1, size: "icon" as const },
    ];
    const html = homeOf({
      me: meOf(CAROL, { hidden: [], layouts: { 12: kept, 8: kept, 6: kept, 4: kept } }),
      projects: [web],
      plugins: [hello],
    });
    expect(cells(html)).toEqual({
      [WIDGET]: "--sc-tile-x:0;--sc-tile-y:0;--sc-tile-w:2;--sc-tile-h:2",
      [`project:${web.id}`]: "--sc-tile-x:2;--sc-tile-y:1;--sc-tile-w:1;--sc-tile-h:1",
    });
    expect(html).not.toContain("sc-callout");
  });

  it("shows a person with no agent the way to connect one over a board, and nobody who has one", () => {
    const line = `<p class="sc-lead">${words.board.connect.body} <a href="/agents?view=connected">${words.board.connect.link}</a></p>`;
    const close = `aria-label="${words.board.connect.close}"`;
    const board = (over: Partial<ConsoleData>, of: RestProject = inUse): string =>
      drawPages({ route: routeAt(projectHref("web")), project: of, data: { ...data, ...over } });
    // The first board of someone new, empty or not.
    expect(board({ me: meOf(CAROL) })).toContain(line);
    expect(board({ me: meOf(CAROL), tasks: [] })).toContain(line);
    // Closed by whoever wants none, and closed it stays; a console that keeps no such word is asked to keep none.
    const open = board({ me: { ...meOf(CAROL), agentLineClosed: false } });
    expect(open).toContain(line);
    expect(open).toContain(close);
    expect(board({ me: meOf(CAROL) })).not.toContain(close);
    expect(board({ me: { ...meOf(CAROL), agentLineClosed: true } })).not.toContain(
      words.board.connect.body,
    );
    // Whoever connected an agent knows the way; nobody is told where nothing is worked on.
    expect(board({ me: meOf(CAROL), tokens: [{ id: ID } as RestToken] })).not.toContain(
      words.board.connect.body,
    );
    expect(board({ me: meOf(CAROL) }, archived)).not.toContain(words.board.connect.body);
    expect(board({ me: undefined })).not.toContain(words.board.connect.body);
    // Nor an agent account, a console held through a token, or whoever looks after an account.
    const asked = { me: CAROL, viaToken: false, tokens: 0, managed: 0, closed: false };
    expect(connectsNoAgent(asked)).toBe(true);
    expect(connectsNoAgent({ ...asked, me: { ...CAROL, kind: "agent" } })).toBe(false);
    expect(connectsNoAgent({ ...asked, viaToken: true })).toBe(false);
    expect(connectsNoAgent({ ...asked, tokens: 1 })).toBe(false);
    expect(connectsNoAgent({ ...asked, managed: 1 })).toBe(false);
    expect(connectsNoAgent({ ...asked, closed: true })).toBe(false);
    expect(connectsNoAgent({ ...asked, me: undefined })).toBe(false);
  });

  it("says that no project is there over the tiles only while the page is looked at, never while it is arranged", () => {
    const page = { projects: 0, tiles: true, arranging: false, making: false };
    expect(saysNoProjectOverTiles(page)).toBe(true);
    // Being arranged, the grid is its person's to move, with nothing over it.
    expect(saysNoProjectOverTiles({ ...page, arranging: true })).toBe(false);
    // The form of the first project says it already; with a project there is nothing to say;
    // and with no tile the grid says it in the tiles' place.
    expect(saysNoProjectOverTiles({ ...page, making: true })).toBe(false);
    expect(saysNoProjectOverTiles({ ...page, projects: 1 })).toBe(false);
    expect(saysNoProjectOverTiles({ ...page, tiles: false })).toBe(false);
  });

  it("opens the agents' page on the connected agents for whoever has no account to look at", () => {
    const nobody = { managed: 0, others: 0, viaToken: false };
    expect(agentsViewOpened(nobody)).toBe("connected");
    expect(agentsViewOpened({ ...nobody, managed: 2 })).toBe("mine");
    // An administrator who manages none looks at the accounts somebody else manages, listed
    // under their own: the page opens on the accounts, where those are.
    expect(agentsViewOpened({ ...nobody, others: 1 })).toBe("mine");
    // A console held through a token lists no tokens.
    expect(agentsViewOpened({ ...nobody, viaToken: true })).toBe("mine");
    // The address that names a view is the view (ADR-0348): the page asks only where it names none.
    expect(routeAt("/agents")).toEqual({ name: "agents", view: undefined });
    expect(routeAt("/agents?view=mine")).toEqual({ name: "agents", view: "mine" });
  });
});

describe("the pages of an archived project (ADR-0193)", () => {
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
    const used = drawn(<NoPages root writeHref={write} />);
    expect(used).toContain("No pages yet");
    expect(used).toContain("Write the first one");
    expect(used).toContain(`href="${write}"`);
    // Archived, the documents with no page say that: nothing is yet to come, and nothing leads on.
    const read = drawn(<NoPages root />);
    expect(read).toContain("No pages");
    expect(read).toContain("No page was written in this project before it was archived.");
    expect(read).not.toContain("yet");
    expect(read).not.toContain("Write the first one");
    expect(read).not.toContain("<a");
    // A path that holds nothing says so in both, with the way to write it where a page is written.
    const at = docHref("web", "guides/setup", { kind: "new" });
    expect(drawn(<NoPages root={false} writeHref={at} />)).toContain(`href="${at}"`);
    const empty = drawn(<NoPages root={false} />);
    expect(empty).toContain("No page at this path");
    expect(empty).not.toContain("<a");
    const korean = drawnIn(KOREAN, <NoPages root />);
    expect(korean).toContain("보관되기 전에 작성된 페이지가 없습니다");
    expect(korean).not.toContain("아직");
    expect(korean).not.toContain("첫 페이지를 쓰세요");
  });

  it("say a read of the folder or the page that failed with the way to read it again, never as no page", () => {
    const unread = drawn(
      <DocumentsUnread said="The documents could not be loaded." onAgain={nothing} />,
    );
    expect(unread).toContain('class="sc-callout sc-callout-danger" role="alert"');
    expect(unread).toContain("The documents could not be loaded.");
    expect(unread).toContain(">Try again</button>");
    expect(unread).not.toContain("No pages");
    expect(unread).not.toContain("sc-spinner");
    const korean = drawnIn(
      KOREAN,
      <DocumentsUnread said="문서를 불러올 수 없습니다." onAgain={nothing} />,
    );
    expect(korean).toContain(">다시 시도</button>");
  });

  it("offer nothing on a task's page that changes it: no word in its discussion, no state, no verdict", () => {
    // A task up for review.
    const judged: RestTask = { ...open, state: "in_review", reviewer: ALICE };
    const at = (of: RestProject): string =>
      drawPages({
        route: routeAt(taskHref("web", judged.number)),
        project: of,
        data: { ...data, tasks: [judged] },
      });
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
  });

  it("bring no task back from the board's archive, which is read still", () => {
    const rows = (of: RestProject): string =>
      drawn(<ArchivedTaskRows project={of} items={[task]} busy={false} onRestore={nothing} />);
    expect(rows(inUse)).toContain(">Bring back</button>");
    const read = rows(archived);
    expect(read).toContain(`href="${taskHref("web", task.number)}"`);
    expect(read).toContain("Ship the release");
    expect(read).not.toContain("<button");
  });
});

describe("what a page reads by itself", () => {
  const part = (value: string | undefined, problem: string | undefined): string =>
    drawn(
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
      drawn(<TaskPartsUnread unread={parts} />);
    // Every part read: nothing over the task.
    expect(unread({})).toBe("");
    expect(unread({ comments: false, history: false })).toBe("");
    const some = unread({ history: true, comments: true, parent: false });
    expect(some).toContain('role="alert"');
    expect(some).toContain("Some of this task could not be read: the discussion, what happened.");
    expect(unread({ follow: true, parent: true, comments: true, history: true })).toContain(
      "Some of this task could not be read: its notifications, the task it is part of, the discussion, what happened.",
    );
    const korean = drawnIn(KOREAN, <TaskPartsUnread unread={{ comments: true, history: true }} />);
    expect(korean).toContain("이 작업의 일부를 불러오지 못했습니다: 논의, 일어난 일.");
  });
});

describe("a task opened by its address that is not shown", () => {
  const missing = (gone: boolean): string =>
    drawn(<TaskMissing gone={gone} boardHref={projectHref("web")} onAgain={nothing} />);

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
    const korean = drawnIn(
      KOREAN,
      <TaskMissing gone={false} boardHref={projectHref("web")} onAgain={nothing} />,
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
    drawn(<ProjectMissing gone={gone} onAgain={nothing} />);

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
    const korean = drawnIn(KOREAN, <ProjectMissing gone={false} onAgain={nothing} />);
    expect(korean).toContain("프로젝트를 불러오지 못했습니다.");
    expect(korean).not.toContain("그런 프로젝트가 없습니다");
  });
});

describe("the archived projects on the workspace's settings (ADR-0193)", () => {
  it("are listed, and a read that failed is said and never shown as none", () => {
    const failed = "The archived projects could not be read.";
    // None, read as none: nothing of them on the page.
    expect(drawn(<ArchivedProjects projects={[]} problem={undefined} />)).toBe("");
    const unread = drawn(<ArchivedProjects projects={[]} problem={failed} />);
    expect(unread).toContain("Archived projects");
    expect(unread).toContain('role="alert"');
    expect(unread).toContain(failed);
  });
});

describe("who may be named to judge a task, as the page offers it (ADR-0215, ADR-0219)", () => {
  const member = (one: RestPerson) => ({
    person: one,
    role: "member" as const,
    addedAt: "2026-10-09T10:00:00.000Z",
    listed: true,
  });

  it("is whoever may work in the project: its members who are in, and the administrators", () => {
    const dana = person({ id: idOf(4), login: "dana", status: "deactivated" });
    const erin = person({ id: idOf(5), login: "erin", role: "admin", status: "deactivated" });
    const frank = person({ id: idOf(6), login: "frank" });
    const everyone = [ALICE, BOB, CAROL, dana, erin, frank];
    // A private project lists bob and dana: bob, and the administrator who is listed in none.
    expect(reviewersOf([member(BOB), member(dana)], everyone).map((one) => one.login)).toEqual([
      "bob",
      "alice",
    ]);
    // An administrator who is a member too is named once, where the members stand.
    expect(reviewersOf([member(ALICE), member(CAROL)], everyone).map((one) => one.login)).toEqual([
      "alice",
      "carol",
    ]);
    // A project nobody is listed in still has its administrators; a workspace read as nobody, none.
    expect(reviewersOf([], everyone).map((one) => one.login)).toEqual(["alice"]);
    expect(reviewersOf([], [])).toEqual([]);
  });
});

describe("what is left of the notes on the skills past a page (ADR-0275)", () => {
  it("is what the console counts past the page, and none where the page holds the last of them", () => {
    const page = (length: number, total: number) => ({
      items: Array.from({ length }, () => ({}) as RestPackNotes["items"][number]),
      total,
    });
    expect(notesLeftAfter(page(20, 45), 0)).toBe(25);
    expect(notesLeftAfter(page(5, 45), 40)).toBe(0);
    // A list exactly a page long, or pages long, offers no press past its last page.
    expect(notesLeftAfter(page(20, 20), 0)).toBe(0);
    expect(notesLeftAfter(page(20, 40), 20)).toBe(0);
  });
});

describe("a part of a person's decisions read again behind its page (ADR-0304)", () => {
  const items = (...ids: number[]) =>
    ids.map((id) => ({ decision: { id: `d${id}` } }) as RestMyDecisions["items"][number]);
  const ids = (read: { readonly items: RestMyDecisions["items"] }) =>
    read.items.map((item) => item.decision.id);

  it("is read when it is told of where it waits for someone, and every few minutes where it is the record", () => {
    // What waits is what the number beside the tab counts: read at the moment the number is.
    expect(DECISION_PART_PACE.addressed).toBe("told");
    expect(DECISION_PART_PACE.raised).toBe("told");
    // The record only grows, and is read as far as the page holds it: it is what a window in
    // view would ask for most, to show what an answer given in it shows at once.
    expect(DECISION_PART_PACE.answered).toBe("seldom");
    expect(DECISION_PART_PACE.answeredRaised).toBe("seldom");
  });

  it("is the answer where the answer is the whole part: what was handed on is gone from it", () => {
    const read = decisionsReadAgain(
      items(1, 2, 3),
      { items: items(1, 3), more: false, total: 2 },
      20,
    );
    expect(ids(read)).toEqual(["d1", "d3"]);
    expect(read.rest).toBe(0);
    // A part read for the first time holds nothing yet.
    expect(
      ids(decisionsReadAgain(undefined, { items: items(4), more: false, total: 1 }, 20)),
    ).toEqual(["d4"]);
  });

  it("says what is left past a part read as far as the page held it", () => {
    const read = decisionsReadAgain(items(1, 2), { items: items(1, 2), more: true, total: 7 }, 2);
    expect(ids(read)).toEqual(["d1", "d2"]);
    expect(read.rest).toBe(5);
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
