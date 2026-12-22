import { describe, expect, it } from "vitest";
import {
  type ConsoleClient,
  createClient,
  type FetchLike,
  type RestCategory,
  type RestMe,
  type RestMyDecisions,
} from "./api.js";
import type { PageView } from "./components/plugin-events.js";
import { changesWorkspaceLists, keepWorkspace, type WorkspaceKept, withCategory } from "./data.js";
import {
  createKeeper,
  KEPT_AGAIN_MS,
  KEPT_RETRY_MS,
  KEPT_SELDOM_BEATS,
  KEPT_SETTLE_MS,
  type Keeper,
} from "./kept.js";

const category = (key: string, name: string): RestCategory => ({
  key,
  name,
  color: "blue",
  createdAt: "2026-10-09T10:00:00.000Z",
  updatedAt: "2026-10-09T10:00:00.000Z",
});

describe("the categories once one was made or changed, where they could not be read again", () => {
  it("hold the one the console answered, in its place by name, as the console orders them", () => {
    const design = category("design", "Design");
    const ops = category("ops", "operations");
    const read = [design, ops];
    // A new one stands among them by its name, whatever its case.
    expect(withCategory(read, category("eng", "Engineering")).map((one) => one.key)).toEqual([
      "design",
      "eng",
      "ops",
    ]);
    // One changed stands once, in the place its new name gives it.
    expect(withCategory(read, category("design", "Writing")).map((one) => one.name)).toEqual([
      "operations",
      "Writing",
    ]);
    // Two of one name are ordered by their keys.
    expect(withCategory(read, category("a-design", "design")).map((one) => one.key)).toEqual([
      "a-design",
      "design",
      "ops",
    ]);
    expect(withCategory([], design)).toEqual([design]);
  });
});

const AT = "2026-10-09T10:00:00.000Z";
const ANA = {
  id: "0199c4d8-0000-7000-8000-000000000001",
  login: "ana",
  name: null,
  avatar: null,
  role: "admin",
  status: "active",
  source: "listed",
  deactivatedAt: null,
  managerId: null,
  language: null,
  kind: "person",
  handle: null,
  title: null,
  avatarParts: null,
};
const BEN = { ...ANA, id: "0199c4d8-0000-7000-8000-000000000002", login: "ben", role: "member" };
const WEB = {
  id: "0199c4d8-0000-7000-8000-000000000050",
  key: "web",
  name: "The web app",
  description: "",
  visibility: "private",
  skillsAddress: null,
  color: null,
  symbol: null,
  icon: null,
  packToken: null,
  glyph: null,
  archivedAt: null,
  role: "owner",
  openDecisions: 0,
  openRuns: 0,
  createdAt: AT,
  updatedAt: AT,
};
const DECISION = {
  id: "0199c4d8-0000-7000-8000-000000000020",
  question: "Which week do the notes go out?",
  body: "",
  options: [
    { id: "1", label: "This week" },
    { id: "2", label: "Next week" },
  ],
  taskId: null,
  taskNumber: null,
  raisedBy: ANA,
  decider: ANA,
  run: null,
  answer: null,
  outcome: null,
  deciders: [ANA],
  plugin: null,
  outcomeBy: null,
  outcomeAgent: null,
  outcomeAt: null,
  files: [],
  createdAt: AT,
  updatedAt: AT,
};

/** Lets what was answered be taken: the promises of this turn, and those they began. */
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * A console of the test's own, as the client meets it: it answers what is so at the moment it
 * is asked, a test changes what is so behind the window's back, as another window, the command
 * or a messenger would, fails a read, or holds an answer on its way back.
 */
function fakeConsole() {
  const so = {
    /** The decisions that wait for the person, by id: what the tab counts and the page lists. */
    waiting: [DECISION.id],
    unread: 0,
    people: [ANA],
    /** The agent accounts the person sees, by login. */
    agents: [] as string[],
    archived: false,
    signedIn: true,
    /** Who the browser's session is: one cookie for every window of it. */
    who: ANA,
    /** Whether the person approved the pack token's connection at the deployment. */
    approved: false,
    /** What the token asking is called, where a token asks and no session. */
    agent: null as string | null,
  };
  const asked: string[] = [];
  const failing = new Map<string, number>();
  const refusing = new Map<string, { readonly status: number; readonly code: string }>();
  const held = new Map<string, Promise<void>>();
  const answerOf = (key: string): unknown => {
    // A decision of an archived project waits for nobody (ADR-0193).
    const waiting = so.archived ? [] : so.waiting;
    switch (key) {
      case "GET /api/v1/me":
        return {
          workspace: {
            name: "Acme",
            tokenDaysAtMost: null,
            skills: { source: "https://skillcdn.example", address: null },
            language: null,
          },
          language: null,
          session: null,
          home: null,
          person: so.signedIn ? so.who : null,
          agent: so.signedIn ? so.agent : null,
          decisions: so.signedIn ? { waiting: waiting.length } : null,
          notifications: so.signedIn ? { unread: so.unread } : null,
          signIn: [],
          console: { version: "0.8.0", clientRange: ">=0.8.0 <0.9.0" },
        };
      case "GET /api/v1/projects":
        return { items: so.archived ? [] : [WEB] };
      case "GET /api/v1/people":
        return { items: so.people, listed: [], organization: null };
      case "GET /api/v1/plugins":
        return { items: [], sql: false };
      case "GET /api/v1/agents":
        return {
          items: so.agents.map((handle, index) => ({
            person: {
              ...BEN,
              id: `0199c4d8-0000-7000-8000-0000000001${String(index).padStart(2, "0")}`,
              login: handle,
            },
            manager: null,
            supervised: true,
          })),
        };
      case "GET /api/v1/teams":
      case "GET /api/v1/categories":
      case "GET /api/v1/tokens":
        return { items: [] };
      case "GET /api/v1/decisions":
        return {
          items: waiting.map((id) => ({
            project: {
              key: "web",
              name: WEB.name,
              color: null,
              symbol: null,
              glyph: null,
              icon: null,
            },
            decision: { ...DECISION, id },
          })),
          more: false,
          total: waiting.length,
        };
      case `PUT /api/v1/projects/web/decisions/${DECISION.id}/deciders`:
        so.waiting = so.waiting.filter((id) => id !== DECISION.id);
        return { ...DECISION, decider: BEN };
      case "POST /api/v1/projects/web/archive":
        so.archived = true;
        return WEB;
      case "POST /api/v1/projects/web/restore":
        so.archived = false;
        return WEB;
      case "POST /api/v1/projects/web/pack-token/connect/claim":
        return so.approved
          ? { status: "connected", project: WEB }
          : {
              status: "pending",
              code: "ABCD-EFGH",
              url: "https://skillcdn.example/connect",
              expiresAt: AT,
              intervalSeconds: 2,
            };
      case "POST /api/v1/notifications/read":
        so.unread = 0;
        return { read: 1, unread: 0, at: AT };
      case "PATCH /api/v1/projects/web/tasks/7":
        return undefined;
      default:
        throw new Error(`the test's console does not answer ${key}`);
    }
  };
  const send: FetchLike = async (url, init) => {
    const key = `${init?.method ?? "GET"} ${url.split("?")[0]}`;
    asked.push(key);
    const times = failing.get(key) ?? 0;
    if (times > 0) {
      failing.set(key, times - 1);
      throw new TypeError("offline");
    }
    const refusal = refusing.get(key);
    if (refusal !== undefined) {
      return new Response(
        JSON.stringify({ error: { code: refusal.code, message: "Refused by the test." } }),
        { status: refusal.status, headers: { "content-type": "application/json" } },
      );
    }
    // Answered as things stand now, then on its way for as long as the test holds it.
    const body = answerOf(key);
    const slow = held.get(key);
    held.delete(key);
    await slow;
    return new Response(JSON.stringify(body ?? null), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  return {
    so,
    asked,
    client: createClient({ fetch: send }),
    /** How many times something was asked since the window opened. */
    count: (key: string) => asked.filter((one) => one === key).length,
    /** The next reads of it fail, so many times. */
    fail(key: string, times = 1) {
      failing.set(key, times);
    },
    /** It is refused from now on, with a status and a code, until it is allowed again. */
    refuse(key: string, status: number, code: string) {
      refusing.set(key, { status, code });
    },
    allow(key: string) {
      refusing.delete(key);
    },
    /** Its next answer is held on its way back until what is answered is called. */
    hold(key: string): () => void {
      let release: () => void = () => undefined;
      held.set(
        key,
        new Promise<void>((resolve) => {
          release = resolve;
        }),
      );
      return () => release();
    },
  };
}

/** A window on that console: a keeper on a clock and a view the test moves, told of the client's writes. */
function windowOn(client: ConsoleClient) {
  let now = 0;
  let hidden = false;
  const waiting: { readonly at: number; readonly run: () => void }[] = [];
  const back = new Set<() => void>();
  const view: PageView = {
    hidden: () => hidden,
    onVisible: (listener) => {
      back.add(listener);
      return () => back.delete(listener);
    },
  };
  const keeper: Keeper = createKeeper({
    view,
    now: () => now,
    later: (run, ms) => {
      const one = { at: now + ms, run };
      waiting.push(one);
      return () => {
        const at = waiting.indexOf(one);
        if (at >= 0) {
          waiting.splice(at, 1);
        }
      };
    },
  });
  client.onWrite?.((write) => keeper.wrote(write));
  /** What the pages show: each answer where the hook would put it. */
  const shown: {
    me: RestMe | undefined;
    projects: readonly string[];
    people: readonly string[];
    /** The agent accounts by login; nothing until the list answered, or was taken as none. */
    agents: readonly string[] | undefined;
    decisions: readonly string[];
    /** Whether the workspace stands: who is signed in and every list of theirs answered. */
    loaded: boolean;
    /** How many times another person answered than the one before, and everything began anew. */
    anew: number;
    /** The answer that the session ended elsewhere, where the pages stay as they were. */
    ended: RestMe | undefined;
  } = {
    me: undefined,
    projects: [],
    people: [],
    agents: undefined,
    decisions: [],
    loaded: false,
    anew: 0,
    ended: undefined,
  };
  /** The reads the console opens with: who is signed in, the lists, the tokens, the page's list. */
  const opening = (): readonly [Promise<void>, Promise<void>, Promise<void>, Promise<void>] => {
    const reads = [
      workspace.me.again(),
      workspace.again(),
      workspace.lists.tokens.again(),
      list.again(),
    ] as const;
    for (const read of reads) {
      read.catch(() => undefined);
    }
    return reads;
  };
  const workspace: WorkspaceKept = keepWorkspace(keeper, client, {
    me: (answer) => {
      shown.me = answer;
    },
    ended: (answer) => {
      shown.ended = answer;
    },
    another: (answer) => {
      // As the hook does: the pages of the person before go, and the console opens anew.
      shown.anew += 1;
      shown.me = answer;
      shown.loaded = false;
      shown.projects = [];
      shown.people = [];
      shown.decisions = [];
      opening();
    },
    projects: (items) => {
      shown.projects = items.map((project) => project.key);
    },
    people: (answer) => {
      shown.people = answer.items.map((person) => person.login);
    },
    teams: () => undefined,
    categories: () => undefined,
    plugins: () => undefined,
    agents: (items) => {
      shown.agents = items.map((agent) => agent.person.login);
    },
    tokens: () => undefined,
    loaded: () => {
      shown.loaded = true;
    },
  });
  /** The list of My decisions, kept as its page keeps it: a page's own read, under the same keeper. */
  const list = keeper.keep<RestMyDecisions>({
    read: (signal) => client.myDecisions({ open: true, limit: 20, offset: 0 }, signal),
    take: (page) => {
      shown.decisions = page.items.map((item) => item.decision.id);
    },
  });
  return {
    keeper,
    workspace,
    list,
    shown,
    /** The number beside My decisions, and the unread mark on the bell. */
    tab: () => shown.me?.decisions?.waiting,
    unread: () => shown.me?.notifications?.unread,
    /** The console opens: who is signed in and the lists are read, and the page its list. */
    async open() {
      await Promise.all(opening());
    },
    /** Those reads, each for a test to look at. */
    opening,
    async pass(ms: number) {
      const until = now + ms;
      for (;;) {
        const next = waiting
          .filter((one) => one.at <= until)
          .sort((a, b) => a.at - b.at)
          .at(0);
        if (next === undefined) {
          break;
        }
        waiting.splice(waiting.indexOf(next), 1);
        now = next.at;
        next.run();
        await settled();
      }
      now = until;
      await settled();
    },
    hide() {
      hidden = true;
    },
    async show() {
      hidden = false;
      for (const listener of [...back]) {
        listener();
      }
      await settled();
    },
  };
}

describe("what waits for the person, beside My decisions and on its page (board #1117)", () => {
  it("follows a decision handed on in this window, whichever page sent it, with no action naming a read", async () => {
    const console_ = fakeConsole();
    const page = windowOn(console_.client);
    await page.open();
    expect(page.tab()).toBe(1);
    expect(page.shown.decisions).toHaveLength(1);

    // Sent through the client as any page or action sends it: nothing here says what to read again.
    await console_.client.project("web").addressDecision(DECISION.id, [BEN.id]);
    await page.pass(KEPT_SETTLE_MS);
    expect(page.tab()).toBe(0);
    expect(page.shown.decisions).toHaveLength(0);
    // Who is signed in and the page's list, once each; no list of the workspace for a board's own thing.
    expect(console_.count("GET /api/v1/me")).toBe(2);
    expect(console_.count("GET /api/v1/decisions")).toBe(2);
    expect(console_.count("GET /api/v1/people")).toBe(1);
    expect(console_.count("GET /api/v1/projects")).toBe(1);
  });

  it("follows what was done elsewhere, in another window, by the command or in a messenger, at the next beat", async () => {
    const console_ = fakeConsole();
    const page = windowOn(console_.client);
    await page.open();
    // Answered elsewhere: this window sent nothing.
    console_.so.waiting = [];
    await page.pass(KEPT_AGAIN_MS - 1);
    expect(page.tab()).toBe(1);
    await page.pass(1);
    // The count and the list are asked for at one moment, and agree.
    expect(page.tab()).toBe(0);
    expect(page.shown.decisions).toHaveLength(0);
  });

  it("follows it at once when the person comes back to the window, and asks nothing while it is out of view", async () => {
    const console_ = fakeConsole();
    const page = windowOn(console_.client);
    await page.open();
    page.hide();
    console_.so.waiting = [];
    console_.so.unread = 2;
    await page.pass(KEPT_AGAIN_MS * 4);
    expect(console_.count("GET /api/v1/me")).toBe(1);
    expect(page.tab()).toBe(1);
    await page.show();
    expect(page.tab()).toBe(0);
    expect(page.shown.decisions).toHaveLength(0);
    // The mark on the bell too, on whatever page the person is.
    expect(page.unread()).toBe(2);
  });

  it("follows a project archived and restored: its decisions wait for nobody meanwhile", async () => {
    const console_ = fakeConsole();
    const page = windowOn(console_.client);
    await page.open();
    expect(page.shown.projects).toEqual(["web"]);

    await console_.client.project("web").archive();
    await page.pass(KEPT_SETTLE_MS);
    expect(page.tab()).toBe(0);
    expect(page.shown.decisions).toHaveLength(0);
    expect(page.shown.projects).toEqual([]);

    await console_.client.project("web").restore();
    await page.pass(KEPT_SETTLE_MS);
    expect(page.tab()).toBe(1);
    expect(page.shown.decisions).toHaveLength(1);
    expect(page.shown.projects).toEqual(["web"]);
  });

  it("is not left at the old number where the read after handing on fails: it is asked again", async () => {
    const console_ = fakeConsole();
    const page = windowOn(console_.client);
    await page.open();
    console_.fail("GET /api/v1/me");
    await console_.client.project("web").addressDecision(DECISION.id, [BEN.id]);
    await page.pass(KEPT_SETTLE_MS);
    // The list was read and the count was not: for a moment they differ, as on the person's page.
    expect(page.shown.decisions).toHaveLength(0);
    expect(page.tab()).toBe(1);
    await page.pass(KEPT_RETRY_MS);
    expect(page.tab()).toBe(0);
    expect(console_.count("GET /api/v1/me")).toBe(3);
  });

  it("is listed on My decisions though the page's first read failed, as the console restarted under it", async () => {
    const console_ = fakeConsole();
    const page = windowOn(console_.client);
    console_.fail("GET /api/v1/decisions");
    const [, , , list] = page.opening();
    // The page is told that its read failed, and says so over what it has.
    await expect(list).rejects.toMatchObject({ code: "network" });
    await settled();
    expect(page.tab()).toBe(1);
    expect(page.shown.decisions).toHaveLength(0);
    // It is not left so until the page is opened again: the keeper tries, and the decision is
    // listed under its count.
    await page.pass(KEPT_RETRY_MS);
    expect(page.shown.decisions).toHaveLength(1);
    // From then on it follows what is done elsewhere, at the moment the count does.
    console_.so.waiting = [];
    await page.pass(KEPT_AGAIN_MS);
    expect([page.tab(), page.shown.decisions.length]).toEqual([0, 0]);
  });

  it("never shows an older answer that arrives after a newer one", async () => {
    const console_ = fakeConsole();
    const page = windowOn(console_.client);
    await page.open();
    console_.so.unread = 1;
    // The bell is opened: the read of who is signed in that follows is answered at once, one
    // decision waiting, and is slow on its way back.
    const release = console_.hold("GET /api/v1/me");
    await console_.client.readNotifications({ all: true });
    await page.pass(KEPT_SETTLE_MS);
    expect(console_.count("GET /api/v1/me")).toBe(2);
    // Meanwhile the person hands the decision on.
    await console_.client.project("web").addressDecision(DECISION.id, [BEN.id]);
    await page.pass(KEPT_SETTLE_MS);
    // The slow one is given up for a read asked after the hand-over, which does not wait for
    // it: the count follows while the slow one is still on its way.
    expect(console_.count("GET /api/v1/me")).toBe(3);
    expect(page.tab()).toBe(0);
    release();
    await settled();
    await settled();
    // What the slow one says is of before the hand-over: it arrives last and is not shown.
    expect(console_.count("GET /api/v1/me")).toBe(3);
    expect(page.tab()).toBe(0);
    await page.pass(KEPT_AGAIN_MS);
    expect(page.tab()).toBe(0);
  });
});

describe("the workspace's lists as the pages keep them (ADR-0304)", () => {
  it("show what someone else changed when the person comes back, every few minutes, and sooner on a page that shows the list", async () => {
    const console_ = fakeConsole();
    const page = windowOn(console_.client);
    await page.open();
    expect(page.shown.people).toEqual(["ana"]);
    // An administrator elsewhere lets someone in.
    console_.so.people = [ANA, BEN];
    await page.pass(KEPT_AGAIN_MS * (KEPT_SELDOM_BEATS - 1));
    expect(page.shown.people).toEqual(["ana"]);
    await page.pass(KEPT_AGAIN_MS);
    expect(page.shown.people).toEqual(["ana", "ben"]);

    console_.so.people = [ANA];
    // Away for a moment and back, as from one window to the next: read just now, they are
    // not asked for again.
    page.hide();
    await page.show();
    expect(page.shown.people).toEqual(["ana", "ben"]);
    // Away for as long as a beat: read on the way back.
    page.hide();
    await page.pass(KEPT_AGAIN_MS);
    await page.show();
    expect(page.shown.people).toEqual(["ana"]);

    // The People page says it shows them: read as it opens, then with every beat.
    console_.so.people = [ANA, BEN];
    const leave = page.workspace.lists.people.shown();
    await settled();
    expect(page.shown.people).toEqual(["ana", "ben"]);
    console_.so.people = [ANA];
    await page.pass(KEPT_AGAIN_MS);
    expect(page.shown.people).toEqual(["ana"]);
    leave();
  });

  it("are read again after a write that may have changed one, and not after a board's own", async () => {
    const console_ = fakeConsole();
    const page = windowOn(console_.client);
    await page.open();
    await console_.client
      .project("web")
      .updateTask("7", { title: "Ship" })
      .catch(() => undefined);
    await page.pass(KEPT_SETTLE_MS);
    expect(console_.count("GET /api/v1/people")).toBe(1);
    expect(console_.count("GET /api/v1/me")).toBe(2);
    await console_.client.project("web").archive();
    await page.pass(KEPT_SETTLE_MS);
    expect(console_.count("GET /api/v1/people")).toBe(2);
    expect(console_.count("GET /api/v1/projects")).toBe(2);

    expect(changesWorkspaceLists({ path: "/api/v1/projects/web/tasks/7" })).toBe(false);
    expect(changesWorkspaceLists({ path: "/api/v1/projects/web/decisions/d1/deciders" })).toBe(
      false,
    );
    expect(changesWorkspaceLists({ path: "/api/v1/me" })).toBe(false);
    expect(changesWorkspaceLists({ path: "/api/v1/notifications/read" })).toBe(false);
    expect(changesWorkspaceLists({ path: "/api/v1/agents/io/signals" })).toBe(false);
    // A plugin's command, which its page may send as often as a person presses: it writes to
    // a board and to the plugin's own records.
    expect(changesWorkspaceLists({ path: "/api/v1/plugins/leave/commands/ask" })).toBe(false);
    // The project itself, its members, a person, a team, a plugin turned on, and a path nobody
    // named here: each may have.
    for (const path of [
      "/api/v1/projects",
      "/api/v1/projects/web",
      "/api/v1/projects/web/members",
      "/api/v1/projects/tasks",
      "/api/v1/people/p1",
      "/api/v1/teams/design/members",
      "/api/v1/agents/io",
      "/api/v1/plugins/leave/enable",
      "/api/v1/something-new",
    ]) {
      expect(changesWorkspaceLists({ path }), path).toBe(true);
    }
  });

  it("begin anew where another person answers than the one before, with nothing of theirs kept", async () => {
    const console_ = fakeConsole();
    const page = windowOn(console_.client);
    await page.open();
    // A piece of a page of the person's own, kept beside the workspace: their week, say.
    let weeks = 0;
    const week = page.keeper.keep({
      read: async () => {
        weeks += 1;
        return weeks;
      },
      take: () => undefined,
    });
    await week.again();
    expect(page.shown.me?.person?.login).toBe("ana");
    expect(page.shown.projects).toEqual(["web"]);
    expect(page.tab()).toBe(1);

    // In another window ana signs out and ben signs in: one browser, one cookie, and this
    // window is told of neither. Ben is in no project and nothing waits for him.
    console_.so.who = BEN;
    console_.so.archived = true;
    const before = {
      me: console_.count("GET /api/v1/me"),
      projects: console_.count("GET /api/v1/projects"),
      people: console_.count("GET /api/v1/people"),
      tokens: console_.count("GET /api/v1/tokens"),
    };
    await page.pass(KEPT_AGAIN_MS);
    // The read of who is signed in answers ben: the header is his, and so is everything else,
    // asked for anew, where ana's project and her tokens stayed until something else read them.
    expect(page.shown.anew).toBe(1);
    expect(page.shown.me?.person?.login).toBe("ben");
    expect(page.shown.projects).toEqual([]);
    expect(page.shown.decisions).toEqual([]);
    expect(page.shown.loaded).toBe(true);
    expect(console_.count("GET /api/v1/projects")).toBe(before.projects + 1);
    expect(console_.count("GET /api/v1/people")).toBe(before.people + 1);
    expect(console_.count("GET /api/v1/tokens")).toBe(before.tokens + 1);
    // What ana's page kept by itself was let be with the rest: her page is gone, and nothing
    // reads behind it.
    const read = weeks;
    await page.pass(KEPT_AGAIN_MS * 3);
    expect(weeks).toBe(read);
    // Ben stays ben: the next answers are his own and begin nothing anew.
    expect(page.shown.anew).toBe(1);
    expect(page.shown.me?.person?.login).toBe("ben");
  });

  it("are left alone while a pack token's connection waits to be approved, and read once it is kept", async () => {
    const console_ = fakeConsole();
    const page = windowOn(console_.client);
    await page.open();
    const reads = () => console_.asked.filter((key) => key.startsWith("GET ")).length;
    const before = reads();
    // The settings ask the console to claim the token every few seconds, for as long as the
    // person takes to approve at the deployment: nothing a page shows has changed by it.
    for (let asked = 0; asked < 5; asked += 1) {
      await console_.client.project("web").claimPackTokenConnection();
      await page.pass(2_000);
    }
    expect(reads()).toBe(before);
    // Approved: the claim keeps the token, and what the pages show follows as after any write.
    console_.so.approved = true;
    await console_.client.project("web").claimPackTokenConnection();
    await page.pass(KEPT_SETTLE_MS);
    expect(console_.count("GET /api/v1/me")).toBe(2);
    expect(console_.count("GET /api/v1/projects")).toBe(2);
  });

  it("are let be once the session ended elsewhere, with the page left as it was and nothing asked after", async () => {
    const console_ = fakeConsole();
    const page = windowOn(console_.client);
    await page.open();
    // Signed out in another window, ended from the list of sessions, or run out.
    console_.so.signedIn = false;
    await page.pass(KEPT_AGAIN_MS);
    // The pages are told that it ended, apart from an answer to show: who was signed in and
    // what the page listed stay on it, with whatever the person was typing.
    expect(page.shown.ended?.person).toBeNull();
    expect(page.shown.me?.person?.login).toBe("ana");
    expect(page.shown.decisions).toHaveLength(1);
    // Nothing is asked from then on, the page's own list no more than the workspace's: every
    // answer would be a refusal.
    await settled();
    const asked = console_.asked.length;
    await page.pass(KEPT_AGAIN_MS * KEPT_SELDOM_BEATS * 2);
    page.hide();
    await page.show();
    expect(console_.asked.slice(asked)).toEqual([]);
  });

  it("show the sign-in where nobody is signed in as the console opens: no session ended in this window", async () => {
    const console_ = fakeConsole();
    console_.so.signedIn = false;
    const page = windowOn(console_.client);
    await Promise.allSettled(page.opening());
    expect(page.shown.me?.person).toBeNull();
    expect(page.shown.ended).toBeUndefined();
    const asked = console_.asked.length;
    await page.pass(KEPT_AGAIN_MS * 2);
    expect(console_.asked.slice(asked)).toEqual([]);
  });

  it("stand once every list answered, though one could not be read as the console opened", async () => {
    const console_ = fakeConsole();
    console_.fail("GET /api/v1/people");
    const page = windowOn(console_.client);
    const [me, lists] = page.opening();
    await me;
    // The page is told, and says that the workspace could not be loaded: it does not stand on
    // half of it.
    await expect(lists).rejects.toMatchObject({ code: "network" });
    await settled();
    expect(page.shown.loaded).toBe(false);
    // Nor does it wait for good: the keeper tries the list again, and the workspace stands.
    await page.pass(KEPT_RETRY_MS);
    expect(page.shown.people).toEqual(["ana"]);
    expect(page.shown.loaded).toBe(true);
  });

  it("stand once who is signed in answered, though the console could not be reached as it opened", async () => {
    const console_ = fakeConsole();
    console_.fail("GET /api/v1/me");
    const page = windowOn(console_.client);
    const [me, lists] = page.opening();
    await expect(me).rejects.toMatchObject({ code: "network" });
    await lists;
    await settled();
    // The lists answered, and nobody is known to be signed in yet.
    expect(page.shown.loaded).toBe(false);
    await page.pass(KEPT_RETRY_MS);
    expect(page.shown.me?.person?.login).toBe("ana");
    expect(page.shown.loaded).toBe(true);
  });

  it("stand without the tokens where a token asks, which lists none, and ask for them no more", async () => {
    const console_ = fakeConsole();
    console_.so.agent = "laptop";
    console_.refuse("GET /api/v1/tokens", 403, "auth.session_required");
    const page = windowOn(console_.client);
    await Promise.allSettled(page.opening());
    await settled();
    expect(page.shown.loaded).toBe(true);
    const asked = console_.count("GET /api/v1/tokens");
    await page.pass(KEPT_AGAIN_MS * KEPT_SELDOM_BEATS * 2);
    expect(console_.count("GET /api/v1/tokens")).toBe(asked);
  });

  it("take a list for none where the console has no such route, and not where its read only failed", async () => {
    const console_ = fakeConsole();
    console_.so.agents = ["io"];
    // The console is restarting as the window opens: no answer, which is no word on agent accounts.
    console_.fail("GET /api/v1/agents");
    const page = windowOn(console_.client);
    const [me, lists] = page.opening();
    await me;
    await expect(lists).rejects.toMatchObject({ code: "network" });
    await settled();
    expect(page.shown.agents).toBeUndefined();
    expect(page.shown.loaded).toBe(false);
    // Tried again a moment later, as every read that failed: the account is there, not
    // missing until the minutes of what changes seldom have passed.
    await page.pass(KEPT_RETRY_MS);
    expect(page.shown.agents).toEqual(["io"]);
    expect(page.shown.loaded).toBe(true);
  });

  it("stand with none of a list an older console does not answer, and keep what they showed where a later read fails", async () => {
    const console_ = fakeConsole();
    // A console older than teams and agent accounts has no such routes, and says so.
    console_.refuse("GET /api/v1/teams", 404, "not_found");
    console_.refuse("GET /api/v1/agents", 404, "not_found");
    const page = windowOn(console_.client);
    // The console opens all the same.
    await page.open();
    expect(page.shown.loaded).toBe(true);
    expect(page.shown.agents).toEqual([]);
    expect(page.shown.people).toEqual(["ana"]);
    console_.so.people = [ANA, BEN];
    console_.fail("GET /api/v1/people");
    page.hide();
    await page.pass(KEPT_AGAIN_MS);
    await page.show();
    expect(page.shown.people).toEqual(["ana"]);
    await page.pass(KEPT_RETRY_MS);
    expect(page.shown.people).toEqual(["ana", "ben"]);
  });
});
