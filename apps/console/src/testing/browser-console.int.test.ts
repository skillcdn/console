import process from "node:process";
import {
  AUTH_ROUTES,
  agentPath,
  pluginPath,
  projectPath,
  REST_ROUTES,
  restAgentsSchema,
  restAgentTurnsSchema,
  restMeSchema,
  restProjectGlanceSchema,
  restProjectSchema,
} from "@skillcdn/console/api";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BROWSER_ADMIN, type BrowserConsole, startBrowserConsole } from "./browser-console.js";
import { PREVIEW_BOARD_KEY, seedPreviewBoard } from "./preview-board.js";

// The console a person looks at the plugins on (`pnpm dev:plugins`) runs the plugins' hooks and
// jobs itself, as a deployment's worker does: a decision a plugin raised, answered on the board,
// reaches the plugin's hook here within seconds, and the record it keeps moves on. Needs
// PostgreSQL and the build, as the browser tests do, and no browser.

let started: BrowserConsole;

const json = (body: unknown, cookie: string, method = "POST"): RequestInit => ({
  method,
  headers: { cookie, origin: started.origin, "content-type": "application/json" },
  body: JSON.stringify(body),
});

/** Asks again until the answer satisfies `until`, or the time is up. */
async function eventually<T>(
  read: () => Promise<T>,
  until: (value: T) => boolean,
  ms: number,
): Promise<T> {
  const deadline = Date.now() + ms;
  let last = await read();
  while (!until(last) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    last = await read();
  }
  return last;
}

beforeAll(async () => {
  started = await startBrowserConsole({
    databaseUrl: process.env.TEST_DATABASE_URL,
    env: process.env,
  });
}, 120_000);

afterAll(async () => {
  await started?.close();
});

describe("the preview console", () => {
  // It starts a console of its own, as the one before all is started, and is given as long: a
  // start takes more than the default bound while the rest of the check runs beside it.
  it("is reached at the public address it is given, by sign-in addresses that carry a secret of the run", async () => {
    const outside = await startBrowserConsole({
      databaseUrl: process.env.TEST_DATABASE_URL,
      env: process.env,
      publicUrl: "https://preview.example.test",
    });
    try {
      expect(outside.origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
      expect(outside.publicUrl).toBe("https://preview.example.test");
      const signIn = outside.signInUrl(BROWSER_ADMIN);
      expect(signIn).toMatch(
        /^https:\/\/preview\.example\.test\/__fixture\/[0-9a-f]{24}\/sign-in\/alice$/,
      );
      // The page is at the secret address on the listener, and not at the plain one.
      const secret = new URL(signIn).pathname.replace(/\/alice$/, "");
      const found = await fetch(`${outside.origin}${secret}`);
      expect(found.status).toBe(200);
      expect(await found.text()).toContain("Sign in as");
      const plain = await fetch(`${outside.origin}/__fixture/sign-in`);
      expect(await plain.text()).not.toContain("Sign in as");
      // The console's own pages are the public address's: a request from the loopback's origin
      // is another site's.
      const admin = await outside.harness.signIn(BROWSER_ADMIN);
      const foreign = await outside.harness.request(REST_ROUTES.projects, {
        method: "POST",
        headers: { cookie: admin, origin: outside.origin, "content-type": "application/json" },
        body: JSON.stringify({ key: "x", name: "X" }),
      });
      expect(foreign.status).toBe(403);

      // Whom the host answers for is the browser's own. Anyone who reaches the tunnel may begin
      // the console's login, which sends them to the answer's address, the run's secret in it;
      // the answer gives a code only to the browser the page of a person gave its word to, once,
      // and only back to the console's callback.
      const atListener = (url: string): string => {
        const at = new URL(url);
        return `${outside.origin}${at.pathname}${at.search}`;
      };
      const pairOf = (response: Response, name: string): string =>
        response.headers
          .getSetCookie()
          .map((cookie) => cookie.split(";")[0] ?? "")
          .find((pair) => pair.split("=")[0]?.endsWith(name) === true) ?? "";
      const word = pairOf(
        await fetch(`${outside.origin}${secret}/alice`),
        "console_fixture_sign_in",
      );
      expect(word).toMatch(/^console_fixture_sign_in=[0-9a-f]{32}$/);
      const login = async () => {
        const begun = await fetch(`${outside.origin}${AUTH_ROUTES.login("gh")}`, {
          redirect: "manual",
        });
        expect(begun.status).toBe(302);
        return {
          authorize: begun.headers.get("location") ?? "",
          cookie: pairOf(begun, "console_login"),
        };
      };
      const stranger = await login();
      expect(new URL(stranger.authorize).pathname).toBe(secret.replace(/\/sign-in$/, "/authorize"));
      expect((await fetch(atListener(stranger.authorize), { redirect: "manual" })).status).toBe(
        403,
      );
      const mine = await login();
      const answered = await fetch(atListener(mine.authorize), {
        redirect: "manual",
        headers: { cookie: word },
      });
      expect(answered.status).toBe(302);
      const back = answered.headers.get("location") ?? "";
      expect(back.startsWith(`https://preview.example.test${AUTH_ROUTES.callback("gh")}?`)).toBe(
        true,
      );
      const signedIn = await fetch(atListener(back), {
        redirect: "manual",
        headers: { cookie: mine.cookie },
      });
      expect(pairOf(signedIn, "console_session")).not.toBe("");
      // The word is used once.
      const again = await login();
      const twice = await fetch(atListener(again.authorize), {
        redirect: "manual",
        headers: { cookie: word },
      });
      expect(twice.status).toBe(403);
      // And the answer goes back to the console's callback alone.
      const fresh = pairOf(
        await fetch(`${outside.origin}${secret}/alice`),
        "console_fixture_sign_in",
      );
      const elsewhere = new URL((await login()).authorize);
      elsewhere.searchParams.set("redirect_uri", "https://elsewhere.example.test/callback");
      const away = await fetch(atListener(elsewhere.toString()), {
        redirect: "manual",
        headers: { cookie: fresh },
      });
      expect(away.status).toBe(400);
    } finally {
      await outside.close();
    }
  }, 120_000);

  it("runs a plugin's hooks itself: a decision answered on the board moves the plugin's record", async () => {
    const admin = await started.harness.signIn(BROWSER_ADMIN);
    const bob = await started.harness.signIn("bob");
    const enabled = await started.harness.request(
      pluginPath("leave", "enable"),
      json(
        {
          consent: [
            "board:read",
            "board:tasks",
            "board:decisions",
            "board:documents",
            "events:console",
            "jobs",
            "people:read",
            "people:read:all",
            "outbound:api.example.test",
          ],
          board: {
            create: { key: "leave-board", name: "Leave", description: "Leave and its approval." },
          },
          projects: ["leave-board"],
        },
        admin,
      ),
    );
    expect(enabled.status, await enabled.clone().text()).toBe(200);
    const bobId = (
      (await (
        await started.harness.request("/api/v1/me", { headers: { cookie: bob } })
      ).json()) as { person: { id: string } }
    ).person.id;
    const listed = await started.harness.request(
      projectPath("leave-board", "members"),
      json({ personId: bobId, role: "member" }, admin),
    );
    expect(listed.status, await listed.clone().text()).toBe(201);

    const requested = await started.harness.request(
      pluginPath("leave", "invoke"),
      json(
        { argv: ["request", "--from", "2026-12-01", "--to", "2026-12-02", "--approver", "alice"] },
        bob,
      ),
    );
    expect(requested.status, await requested.clone().text()).toBe(200);
    const { data } = (await requested.json()) as {
      data: { record: { id: string }; decision: { id: string } };
    };

    const answered = await started.harness.request(
      `${projectPath("leave-board", "decisions", data.decision.id)}/answer`,
      json({ option: "1" }, admin),
    );
    expect(answered.status, await answered.clone().text()).toBe(200);

    // Nobody dispatches by hand: the preview's own dispatcher delivers the event to the hook.
    const record = await eventually(
      async () =>
        (await (
          await started.harness.request(
            pluginPath("leave", "records", "requests", data.record.id),
            {
              headers: { cookie: bob },
            },
          )
        ).json()) as { data: { state: string } },
      (found) => found.data.state === "approved",
      20_000,
    );
    expect(record.data.state).toBe("approved");
  });

  it("makes an invented organization's work once: a board shown at a glance on a member's page (ADR-0105), and something on every page", async () => {
    const admin = await started.harness.signIn(BROWSER_ADMIN);
    const member = await started.harness.signIn("bob");
    /** The day the work is made on, by this test's own clock. */
    const SEEDED = new Date("2026-11-14T09:00:00Z");
    // When the work is begun, and on what: told once the board's project is made, with the
    // projects listed before it, which decide whether a kept database may go on a failure.
    const told: { readonly projectsBefore: number }[] = [];
    const seed = () =>
      seedPreviewBoard({
        harness: started.harness,
        origin: started.origin,
        admin,
        member,
        now: SEEDED,
        onMade: (begun) => told.push(begun),
      });
    const before = (
      (await (
        await started.harness.request(REST_ROUTES.projects, { headers: { cookie: admin } })
      ).json()) as { readonly items: readonly unknown[] }
    ).items.length;
    expect(await seed()).toBe(true);
    expect(told).toEqual([{ projectsBefore: before }]);
    const project = restProjectSchema.parse(
      await (
        await started.harness.request(projectPath(PREVIEW_BOARD_KEY), {
          headers: { cookie: member },
        })
      ).json(),
    );
    const glance = restProjectGlanceSchema.parse(
      await (
        await started.harness.request(`${projectPath(PREVIEW_BOARD_KEY)}/glance`, {
          headers: { cookie: member },
        })
      ).json(),
    );
    expect(glance.taskCounts).toEqual({
      idea: 0,
      ready: 3,
      in_progress: 6,
      in_review: 3,
      done: 3,
      dropped: 0,
    });
    expect(project.openDecisions).toBe(1);
    const me = restMeSchema.parse(
      await (await started.harness.request(REST_ROUTES.me, { headers: { cookie: member } })).json(),
    );
    expect(me.home?.layouts[12]).toEqual([
      { tile: `project:${project.id}`, x: 0, y: 0, size: "large" },
    ]);
    expect(me.home?.layouts[8]?.[0]?.size).toBe("wide");
    // Made once: a database kept from an earlier run keeps what was there, a page arranged since too.
    expect(await seed()).toBe(false);
    expect(told).toHaveLength(1);

    // The rest of the work, by what the pages read: how many of each there are.
    const read = async (path: string, cookie = admin) =>
      (await (await started.harness.request(path, { headers: { cookie } })).json()) as {
        readonly items: readonly Record<string, unknown>[];
      };
    const count = async (path: string, cookie = admin) => (await read(path, cookie)).items.length;
    const website = (collection: "tasks" | "goals" | "runs" | "decisions") =>
      projectPath("website", collection);
    // The administrator sees every project; a member, not the private one.
    const keys = async (cookie: string) =>
      (await read(REST_ROUTES.projects, cookie)).items.map((project) => project.key);
    expect(await keys(admin)).toEqual(
      expect.arrayContaining(["handbook", "lab", "ledger", "ops", "website"]),
    );
    const seen = await keys(await started.harness.signIn("carol"));
    expect(seen).toContain("website");
    expect(seen).not.toContain("ops");
    expect(await count(REST_ROUTES.teams)).toBe(4);
    expect(await count(REST_ROUTES.categories)).toBe(8);
    expect(await count(`${website("tasks")}?limit=100`)).toBeGreaterThan(30);
    expect(await count(website("goals"))).toBe(8);
    expect(await count(website("runs"))).toBe(7);
    // What was finished in the weeks before is dated back to them, for a page that counts what
    // was done by week: the board itself dates a task done at the moment it is moved there. Read
    // against the day the work was made on, since the board's own moments are the real day's.
    const done = (await read(`${website("tasks")}?state=done&limit=100`)).items;
    const weeksAgo = done.filter(
      (task) =>
        typeof task.doneAt === "string" &&
        SEEDED.getTime() - new Date(task.doneAt).getTime() > 20 * 86_400_000,
    );
    expect(weeksAgo.length).toBe(4);
    expect(await count(projectPath("lab", "tasks"))).toBe(0);
    expect(await count(projectPath("handbook", "docs"))).toBeGreaterThan(0);
    // Decisions that wait for the administrator, in a project open to all and in a private one,
    // and a record of more than a page.
    expect(await count(`${REST_ROUTES.decisions}?open=true`)).toBeGreaterThan(3);
    expect(await count(`${website("decisions")}?open=false&limit=100`)).toBeGreaterThan(20);
    // The people: six who signed in, one of them taken out again, and a login nobody used.
    const people = await read(REST_ROUTES.people);
    expect(people.items.filter((person) => person.kind !== "agent").length).toBeGreaterThan(5);
    expect(people.items.some((person) => person.status === "deactivated")).toBe(true);
    // The agent accounts, one in every state an account stands in, and one that never signed in.
    const agents = restAgentsSchema.parse(
      await (
        await started.harness.request(REST_ROUTES.agents, { headers: { cookie: admin } })
      ).json(),
    );
    expect(
      Object.fromEntries(
        agents.items.map((agent) => [agent.person.handle, agent.state?.state ?? null]),
      ),
    ).toEqual({
      mira: "running",
      nell: "running",
      ivo: "running",
      tess: "running",
      juno: "stopped",
      otis: "refused",
      wren: "failed",
      pax: "unheard",
      remy: null,
    });
    // Those their runners run, each at something else (ADR-0332): one at work, one free, one
    // whose sub-agents go on past its turn, and one whose work was cut.
    const workOf = (handle: string) =>
      agents.items.find((one) => one.person.handle === handle)?.work;
    expect(workOf("mira")).toMatchObject({ turn: { by: "board" }, subagents: { count: 2 } });
    expect(workOf("nell")).toMatchObject({ turn: null, subagents: null });
    expect(Date.now() - Date.parse(workOf("nell")?.endedAt ?? "")).toBeGreaterThan(40 * 60_000);
    expect(workOf("ivo")).toMatchObject({ turn: null, subagents: { count: 4 }, endedAt: null });
    expect(workOf("tess")).toMatchObject({ turn: null, subagents: null });
    expect(workOf("juno")).toBeUndefined();
    const sessions = await read(agentPath("mira", "sessions"));
    expect(sessions.items).toHaveLength(3);
    expect(Number(sessions.items[0]?.events)).toBeGreaterThan(20);
    // A week of her turns before them, received as they happened, so that her Turns have days
    // to show (ADR-0236): woken by several sources, some calling no tool, the tokens counted.
    const week = new Date(Date.now() - 8 * 86_400_000).toISOString();
    const turns = restAgentTurnsSchema.parse(
      await read(`${agentPath("mira", "turns")}?since=${week}&limit=200`),
    );
    expect(new Set(turns.items.map((turn) => turn.begun.slice(0, 10))).size).toBeGreaterThanOrEqual(
      5,
    );
    const sources = turns.items.flatMap((turn) => turn.woke.map((signal) => signal.source));
    expect([...new Set(sources)].sort()).toEqual(["board", "messenger", "person", "schedule"]);
    expect(turns.items.some((turn) => turn.tools + turn.subagentTools === 0)).toBe(true);
    expect(turns.items.some((turn) => turn.read !== null)).toBe(true);
    // What a turn wrote and read from the cache is there for the page's figures (ADR-0265).
    expect(turns.items.some((turn) => (turn.written ?? 0) > 0 && turn.cached !== null)).toBe(true);
    // Where she listens by her own word, so that her Settings have the list to show (ADR-0209):
    // a conversation left out and one followed (ADR-0323), a thread followed and one let go.
    expect(await count(agentPath("mira", "listens"))).toBe(4);
    // The administrator's front page: a project at every size it comes in, and the widget.
    const adminMe = restMeSchema.parse(
      await (await started.harness.request(REST_ROUTES.me, { headers: { cookie: admin } })).json(),
    );
    expect(Object.keys(adminMe.home?.layouts ?? {})).toEqual(["4", "6", "8", "12"]);
    expect(adminMe.home?.layouts[12]?.map((tile) => tile.size)).toEqual([
      "large",
      "wide",
      "medium",
      "small",
      "icon",
      "medium",
    ]);
    // Several hundred requests one after another: the bound is for a hang, not for a busy machine.
  }, 300_000);
});
