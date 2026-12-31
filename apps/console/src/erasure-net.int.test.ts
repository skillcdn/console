import { randomUUID } from "node:crypto";
import { readdir } from "node:fs/promises";
import process from "node:process";
import { fileURLToPath } from "node:url";
import {
  AUTH_ROUTES,
  agentPath,
  pluginPath,
  projectPath,
  REST_ROUTES,
  restErasedSchema,
  restTokenCreatedSchema,
} from "@skillcdn/console/api";
import { eq, sql } from "drizzle-orm";
import { pino } from "pino";
import { beforeAll, describe, expect, it } from "vitest";
import { createPgBlobStore } from "./adapters/pg-blob-store.js";
import { drizzleOf } from "./db/client.js";
import { sayRole } from "./db/queries/hosting.js";
import { agentProductLinks, people } from "./db/schema.js";
import { Archivist } from "./jobs/archivist.js";
import { BoundsWatch } from "./jobs/bounds-watch.js";
import { Eraser } from "./jobs/eraser.js";
import { IdentityReport } from "./jobs/identity-report.js";
import { OrganizationSync } from "./jobs/organization-sync.js";
import { RunCloser } from "./jobs/run-closer.js";
import { RunnerWatch } from "./jobs/runner-watch.js";
import { PluginDispatcher } from "./plugins/dispatcher.js";
import { PluginScheduler } from "./plugins/scheduler.js";
import { PackError } from "./ports/skill-source.js";
import { quotasOf } from "./quotas.js";
import { type As, apiOf, bearer, wakesOf } from "./testing/api.js";
import { columnsSaying, everyRow, occurrences } from "./testing/everything.js";
import { createFixtureDirectory } from "./testing/fixture-directory.js";
import { createFixtureOrganization } from "./testing/fixture-organization.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { cookieOf } from "./testing/harness.js";
import { tinyPng } from "./testing/picture-bytes.js";
import { pluginsOn } from "./testing/plugin-console.js";
import {
  CHAT_PLUGIN_DIR,
  CLUB_PLUGIN_DIR,
  HELLO_PLUGIN_DIR,
  LEAVE_PLUGIN_DIR,
  VAULT_PLUGIN_DIR,
} from "./testing/plugins.js";

// What an erasure must find is whatever any writer of the console writes (ADR-0352). So the
// writers are walked here: every route that changes something, read off the routes as they are
// registered, and every job, read off its folder. Each is acted out by a person and by an agent
// account, through an agent whose name is looked for, and what takes a member by name is acted
// out of them too; or it is named below with why it is not. A route or a job added later fails
// here until somebody places it. Then both members are erased, and every column of every table
// is searched for what said who they were: what may be found is listed, each with its reason.
// Needs PostgreSQL and the compiled plugin host.

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** The day the test calls today, far from the machine's. */
const TODAY = Date.parse("2031-03-10T12:00:00.000Z");
const begunAt = Date.now();
let ahead = 0;
const clock = { now: () => new Date(TODAY + ahead + (Date.now() - begunAt)) };
const tomorrow = () => new Date(clock.now().getTime() + DAY).toISOString();
const logger = pino({ level: "silent" });

/** What says who the person is, each spelled as nothing else in the database is. */
const PERSON = {
  login: "Quenby-Ashdown",
  name: "Marlow of Tern",
  accountId: "acct-qu-60417",
  avatar: "https://avatars.example/qu-portrait-60417.png",
  email: "qu-work-60417@acme.test",
  title: "Keeper of qu-title-60417",
  token: "qu-laptop-60417",
} as const;
/** And the agent account. */
const ACCOUNT = {
  login: "fennick-acct-71528",
  name: "Osprey Ledgerwood",
  accountId: "acct-fx-71528",
  handle: "ffolkes",
  title: "Scribe of fx-title-71528",
  token: "fx-token-71528",
  machine: "fx-mac-mini-71528",
  user: "fx-os-user-71528",
  /** Its session at the provider of its product, which stands in what was reported of it alone. */
  cloudSession: "cse_fx71528QpNwYvRt",
} as const;
/** The agent of a member who stays, which no erasure may touch. */
const BOBS_AGENT = "bobs-agent-30991";

const directory = createFixtureDirectory();
const h = pluginsOn(
  process.env,
  {
    chat: CHAT_PLUGIN_DIR,
    club: CLUB_PLUGIN_DIR,
    hello: HELLO_PLUGIN_DIR,
    leave: LEAVE_PLUGIN_DIR,
    vault: VAULT_PLUGIN_DIR,
  },
  {
    clock,
    harness: {
      clock,
      directory,
      domains: ["acme.test"],
      providers: [
        createFixtureProvider("google"),
        createFixtureProvider("gh", {
          changed: {
            carol: {
              accountId: PERSON.accountId,
              login: PERSON.login,
              name: PERSON.name,
              avatarUrl: PERSON.avatar,
            },
            "acme-mira": { accountId: ACCOUNT.accountId, login: ACCOUNT.login },
          },
        }),
      ],
      admins: ["alice"],
      listed: ["alice", "bob", PERSON.login, "acme-nell", "acme-ivo", "acme-tess"],
      sessionTtlMs: 400 * DAY,
      skills: { address: "/gh/acme/skills", source: { open: packOf } },
      packConnector: {
        connect: async () => ({
          code: "ABCD-EFGH",
          url: "https://skillcdn.test/connect/ABCD-EFGH",
          secret: "scdn_cx_secret",
          intervalSeconds: 1,
          expiresAt: tomorrow(),
        }),
        claim: async () => ({
          status: "pending",
          expiresAt: tomorrow(),
        }),
      },
    },
  },
);

/** A pack that is there and holds nothing. */
function packOf(address: never) {
  const nothing = async () => {
    throw new PackError(404, "file.not_found", "Nothing at that path.");
  };
  return {
    address,
    location: { kind: "deployment", url: "https://skillcdn.test" },
    mount: async () => ({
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
      commit: "0123456789abcdef0123456789abcdef01234567",
      path: "",
      verified: false,
      image: null,
      index: {
        status: "ready",
        truncated: false,
        manifest: null,
        skillCount: 0,
        documentCount: 0,
        skills: [],
        documents: [],
        diagnostics: [],
      },
    }),
    skill: nothing,
    file: nothing,
    rows: nothing,
    code: nothing,
    browse: nothing,
    find: nothing,
  } as never;
}

// ---- What is walked ----------------------------------------------------------------------

type Label = "person" | "account";

/** What the search may still find of them, by the column and the word, and why it stays. */
const MAY_SAY: Readonly<Record<string, string>> = {
  [`public.comments.body: ${PERSON.login}`]: "the words of another member's comment",
  [`public.comments.body: ${ACCOUNT.login}`]: "the words of another member's comment",
  [`public.events.data.excerpt: ${PERSON.login}`]: "the beginning of that comment, quoted",
  [`public.events.data.excerpt: ${ACCOUNT.login}`]: "the beginning of that comment, quoted",
  [`public.agent_signals.text: ${PERSON.login}`]:
    "the words of that comment, as an agent account was handed them",
  [`public.agent_signals.text: ${ACCOUNT.login}`]:
    "the words of that comment, as an agent account was handed them",
  [`public.plugin_events.data.login: ${PERSON.login}`]:
    "what a plugin put in an event of its own, which goes with its age",
  [`public.plugin_events.data.login: ${ACCOUNT.login}`]:
    "what a plugin put in an event of its own, which goes with its age",
};

/** The routes that change something, by method and pattern; one for every method is `ANY`. */
const writes = (): readonly string[] =>
  [
    ...new Set(
      h.app.routes
        .filter(
          // What stands before the routes, or after them all, ends in a star and is none of them:
          // but for a plugin's endpoint, which is a path of the plugin's own.
          ({ method, path }) =>
            ["POST", "PUT", "PATCH", "DELETE"].includes(method) ||
            (method === "ALL" && (!path.endsWith("*") || path.includes("/x/:name"))),
        )
        .map(({ method, path }) => `${method === "ALL" ? "ANY" : method} ${path}`),
    ),
  ].sort();

/** The routes a member does not act out, by themselves, with why. */
const NOT_BY: Readonly<Record<Label, (route: string) => string | undefined>> = {
  person: (route) =>
    BY_NOBODY[route] ??
    (route.includes(`${REST_ROUTES.agents}/me/`) ? "an agent account's own" : undefined),
  account: (route) =>
    BY_NOBODY[route] ??
    (/\/(?:product-sign-ins|environments)\b/.test(route)
      ? "a person's alone, on the console's pages"
      : undefined),
};
const BY_NOBODY: Readonly<Record<string, string>> = {
  [`POST ${REST_ROUTES.connect}`]:
    "is asked by a command that is nobody yet: the walk asks it, and a member approves",
  [`POST ${REST_ROUTES.connect}/claim`]:
    "is asked by the same command: the walk claims what a member approved",
};
/** A route that takes a member by its path: it is asked of them by somebody else too. */
const OF_A_MEMBER = /\/people\/:id|\/:personId|\/agents\/:handle/;
/** And those that are not asked of one of them, with why. */
const NOT_OF: Readonly<Record<Label, (route: string) => string | undefined>> = {
  person: (route) => (route.includes("/agents/:handle") ? "a person has no handle" : undefined),
  account: (route) =>
    route.endsWith("/:handle/invitation")
      ? "is of an account that has not signed in: the walk makes one of another's"
      : undefined,
};

/** The jobs that are not run below, by their files, with why. */
const JOBS_LEFT: Readonly<Record<string, string>> = {
  "jobs/briefings.ts": "is no job of its own: what the board's wakes say of a morning",
  "jobs/directory-sync.ts": "is run by the route that reads the directory now, which is walked",
  "jobs/janitor.ts": "writes nothing of a member: it removes",
  "jobs/transcript-archivist.ts":
    "detaches a month's tables and writes no row: erasure.int.test.ts erases over such months",
};

interface Member {
  readonly label: Label;
  readonly id: string;
  readonly login: string;
  /** The session on the pages, the token of an agent of theirs or of their own command, and whom the provider signs in. */
  readonly cookie: string;
  readonly secret: string;
  readonly signsIn: string;
  readonly token: string;
}

/** Whose a request is, by what it carries. */
const callers = new Map<string, string>();
/** Of whom an administrator's request is, while one of the walks below names a member. */
let about: Label | undefined;
/** Who acted out what: by route, `person`, `account`, `of person`, `of account`. */
const acted = new Map<string, Set<string>>();

/** The route a request met, of those that change something: the one with the fewest names of the path left open. */
const routeOf = (method: string, path: string): string | undefined => {
  const at = path.split("?")[0] ?? path;
  const open = (one: string) => one.match(/[:*]/g)?.length ?? 0;
  return writes()
    .filter((one) => {
      const [verb, pattern = ""] = one.split(" ");
      const reads = pattern.replace(/\/\*$/, "/.+").replace(/:\w+(?:\{[^}]*\})?/g, "[^/]+");
      return (verb === "ANY" || verb === method) && new RegExp(`^${reads}$`).test(at);
    })
    .sort((one, other) => open(one) - open(other))[0];
};

const api = apiOf({
  signIn: (name) => h.signIn(name),
  request: async (path, init) => {
    const answer = await h.request(path, init);
    const route = routeOf(init?.method ?? "GET", path);
    // A sign-in and what connects end in a redirect, with a cookie of their own beside the session's.
    if (answer.status < 400 && route !== undefined) {
      const headers = new Headers(init?.headers as Record<string, string> | undefined);
      const session = headers.get("cookie")?.split("; ")[0];
      const who = callers.get(headers.get("authorization") ?? session ?? "");
      const by = acted.get(route) ?? new Set<string>();
      by.add(who ?? "nobody");
      if (about !== undefined && who === "alice") {
        by.add(`of ${about}`);
      }
      acted.set(route, by);
    }
    return answer;
  },
});
const { get, send, sendAs, idOf, commandOf, tokenOf, makeAgent } = api;

/** What an answer holds, read as it comes: the shapes are the other tests' to hold. */
// biome-ignore lint/suspicious/noExplicitAny: an answer of any route.
type Answered = any;

/** A request that must pass, by the first of `as` it passes for: a token cannot do everything a session can. */
async function pass(
  as: As | readonly As[],
  method: string,
  path: string,
  body?: unknown,
): Promise<Answered> {
  const said: string[] = [];
  for (const one of Array.isArray(as) ? as : [as]) {
    let answer = await send(one, method, path, body);
    // A plugin whose host took too long to start on a busy machine is started again after a
    // while of up to half a minute, and refused at once until then: it is asked for that long.
    for (const until = Date.now() + 60_000; answer.status === 503 && Date.now() < until; ) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      answer = await send(one, method, path, body);
    }
    const text = await answer.text();
    if (answer.ok) {
      return text === "" ? undefined : JSON.parse(text);
    }
    said.push(`${answer.status} ${text}`);
  }
  throw new Error(`${method} ${path}: ${said.join("; ")}`);
}
const readBy = async (as: As, path: string): Promise<Answered> => (await get(as, path)).json();

const png = () => {
  const form = new FormData();
  form.set("file", new File([Uint8Array.from(tinyPng())], "screen.png", { type: "image/png" }));
  return form;
};
const db = () => drizzleOf(h.database);

let alice: string;
let bob: string;
let bobId: string;
let bobsAgent: string;
let nell: { readonly id: string; readonly secret: string };
let person: Member;
let account: Member;

/** The git host's organization as it is read once the person has left it. */
const organization = createFixtureOrganization({ Alice: "1001", bob: "1002" });

const statusOf = async (who: Member) =>
  (await db().select({ status: people.status }).from(people).where(eq(people.id, who.id)))[0]
    ?.status;

/** Every job of the list, once: what each writes of either member is there to be found. */
async function runJobs(): Promise<string[]> {
  const run: string[] = [];
  const job = async (file: string, work: () => Promise<unknown>) => {
    await work();
    run.push(file);
  };
  const common = { database: h.database, clock, logger };
  const workspace = async () => h.workspace;
  const workspaceId = async () => h.workspace.id;
  await job("jobs/board-wakes.ts", () => wakesOf(h, clock).sweep());
  await job("jobs/runner-watch.ts", () => new RunnerWatch(common).sweep());
  await job("jobs/run-closer.ts", () => new RunCloser({ ...common, afterHours: 1 }).sweep());
  await job("jobs/archivist.ts", () => new Archivist({ ...common, afterDays: 1 }).sweep());
  await job("jobs/eraser.ts", () =>
    new Eraser({ ...common, blobs: async () => createPgBlobStore(h.database) }).sweep(),
  );
  // One bound is at what the workspace holds already, so that this pass has something to tell.
  await job("jobs/bounds-watch.ts", () =>
    new BoundsWatch({ ...common, workspaceId, quotas: quotasOf({ people: 1 }) }).sweep(),
  );
  // It writes no row here: what it says is the control database's to keep (ADR-0368).
  await job("jobs/identity-report.ts", () =>
    new IdentityReport({ ...common, workspaceId, tell: async () => undefined }).sweep(),
  );
  await job("jobs/organization-sync.ts", () =>
    new OrganizationSync({ ...common, organization, workspaceId }).sync(),
  );
  await job("plugins/dispatcher.ts", () =>
    new PluginDispatcher({ ...common, workspace, plugins: h.plugins }).dispatch(),
  );
  await job("plugins/scheduler.ts", () =>
    new PluginScheduler({ ...common, workspace, plugins: h.plugins }).tick(),
  );
  // Once more for what the others wrote: a wake is of a line of the feed.
  await wakesOf(h, clock).sweep();
  return run;
}

/** A session of an account's, begun and not ended. */
const begin = async (secret: string, name: string, user: string): Promise<string> =>
  (
    await pass(bearer(secret), "POST", agentPath("me", "sessions"), {
      product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: true },
      model: "opus",
      effort: null,
      resumed: false,
      machine: { name, os: "macOS 15.1", user },
    })
  ).id;

/** Words an agent account lets a token through in, by its form, to the member of a login (ADR-0398). */
const letsThrough = (secret: string, to: string) =>
  pass(bearer(secret), "POST", agentPath("me", "words"), {
    texts: [`${"ghp"}_${"kL5mN8".repeat(6)}`],
    said: { secrets: ["github-token"], place: "slack", to },
  });

/** The board, as a member works on it through their agent: every route of a project. */
async function worksOnTheBoard(who: Member): Promise<void> {
  const act = (method: string, path: string, body?: unknown) =>
    pass([bearer(who.secret), who.cookie], method, path, body);
  const key = `${who.label}-own`;
  const own = projectPath(key);
  await act("POST", REST_ROUTES.projects, { key, name: "A project", visibility: "private" });
  await act("PATCH", own, { name: "A project renamed" });
  await act("POST", `${own}/icon`, png());
  await act("DELETE", `${own}/icon`);
  await act("POST", `${own}/members`, { personId: bobId, role: "member" });
  await act("PATCH", `${own}/members/${bobId}`, { role: "owner" });
  await act("DELETE", `${own}/members/${bobId}`);
  await act("POST", `${own}/members`, { personId: bobId, role: "member" });
  await act("POST", `${own}/members`, { personId: nell.id, role: "member" });
  for (const pack of [`${own}/pack-token`, REST_ROUTES.workspacePackToken]) {
    await act("POST", `${pack}/connect`);
    await act("POST", `${pack}/connect/claim`);
    await act("DELETE", `${pack}/connect`);
    await act("PUT", pack, { token: "scdn_repo_of_the_test" });
    await act("DELETE", pack);
  }
  const goal = await act("POST", `${own}/goals`, { title: "A goal" });
  await act("PATCH", `${own}/goals/${goal.id}`, { title: "A goal renamed" });
  const task = await act("POST", `${own}/tasks`, { title: "A task", goalId: goal.id });
  const at = `${own}/tasks/${task.id}`;
  await act("PATCH", at, { title: "A task renamed", workerIds: [who.id, nell.id] });
  await act("POST", `${at}/comments`, { body: "For @nell to read." });
  await act("PUT", `${at}/follow`, { on: true });
  // A run of theirs that they end themselves, under a name they gave it.
  const run = await act("POST", `${own}/runs`, { taskId: task.id, agent: `${who.token} typed` });
  await act("POST", `${own}/runs/${run.id}/reports`, { body: "A report." });
  await act("POST", `${own}/runs/${run.id}/artifacts`, { url: "https://work.example/1" });
  await act("POST", `${own}/runs/${run.id}/files`, png());
  await act("POST", `${own}/runs/${run.id}/end`, { status: "finished", summary: "Done." });
  await act("PATCH", at, { state: "in_review", reviewerId: who.id });
  await act("POST", `${at}/verdict`, { verdict: "pass" });
  await act("POST", `${at}/archive`);
  await act("POST", `${at}/restore`);
  await act("POST", `${own}/tasks/archive`, { goalId: goal.id });
  for (const answers of [`${own}/decisions`, REST_ROUTES.decisions]) {
    const asked = await act("POST", `${own}/decisions`, {
      question: "Ship it?",
      options: [{ label: "Yes" }, { label: "No" }],
      deciderIds: [who.id],
    });
    await act("PUT", `${own}/decisions/${asked.id}/deciders`, { deciderIds: [who.id, bobId] });
    await act("POST", `${answers}/${asked.id}/answer`, { option: "1" });
    await act("PATCH", `${own}/decisions/${asked.id}`, { outcome: "Shipped." });
  }
  await act("PUT", `${own}/docs/guide`, { title: "A guide", body: "Words." });
  await act("POST", `${own}/docs/guide/files`, png());
  await act("POST", `${own}/docs/guide/archive`);
  await act("POST", `${own}/docs/guide/restore`);
  await act("POST", `${own}/archive`);
  await act("POST", `${own}/restore`);
}

/** The runs that somebody else ends, or takes, and the one the member takes from another (ADR-0352). */
async function runsWithOthers(who: Member): Promise<void> {
  const open = projectPath("open");
  const run = async (as: As) => {
    const task = await pass(alice, "POST", `${open}/tasks`, { title: "A task for a run" });
    const begun = await pass(as, "POST", `${open}/runs`, { taskId: task.id });
    return { taskId: task.id as string, runId: begun.id as string };
  };
  const theirs = bearer(who.secret);
  // Given up by an administrator.
  const givenUp = await run(theirs);
  await pass(alice, "POST", `${open}/runs/${givenUp.runId}/end`, { status: "abandoned" });
  // Taken over by another member, and one of another member's taken over.
  const taken = await run(theirs);
  await pass(bearer(bobsAgent), "POST", `${open}/runs`, { taskId: taken.taskId });
  const taking = await run(bearer(bobsAgent));
  await pass(theirs, "POST", `${open}/runs`, { taskId: taking.taskId });
  // And left running, for the console to end.
  await run(theirs);
}

/** Connects the Workspace's directory, as a member's browser does: to its page and back. */
async function connectsDirectory(who: Member): Promise<void> {
  const left = await get(
    { cookie: who.cookie, "sec-fetch-site": "same-origin" },
    AUTH_ROUTES.directory,
  );
  const state = new URL(left.headers.get("location") ?? "").searchParams.get("state") ?? "";
  const query = new URLSearchParams({ code: directory.codeFor(state), state });
  const cookie = `${who.cookie}; ${cookieOf(left, "console_directory")}`;
  const back = await get({ cookie }, `${AUTH_ROUTES.callback("google")}?${query}`);
  expect(back.headers.get("location")).toContain("connected");
}

/** The workspace, as a member who administers it governs it through their agent. */
async function governs(who: Member): Promise<void> {
  const act = (method: string, path: string, body?: unknown) =>
    pass([bearer(who.secret), who.cookie], method, path, body);
  const { label } = who;
  await connectsDirectory(who);
  await act("POST", `${REST_ROUTES.workspaceDirectory}/read`);
  await act("DELETE", REST_ROUTES.workspaceDirectory);
  // And once more, so that what they connected stands when they are erased.
  await connectsDirectory(who);
  await act("PATCH", REST_ROUTES.workspace, { weekStart: "monday", packKeeperId: who.id });
  await act("PUT", REST_ROUTES.rules, { body: `Be kind, ${label}.` });
  await act("POST", `${REST_ROUTES.rules}/archive`);
  const category = `${REST_ROUTES.categories}/${label}-kind`;
  await act("POST", REST_ROUTES.categories, { key: `${label}-kind`, name: `Kind ${label}` });
  await act("PATCH", category, { color: "blue" });
  await act("DELETE", category);
  const team = `${REST_ROUTES.teams}/${label}-team`;
  await act("POST", REST_ROUTES.teams, { key: `${label}-team`, name: `Team ${label}` });
  await act("PATCH", team, { name: `Team ${label} renamed` });
  await act("POST", `${team}/members`, { personId: bobId });
  await act("DELETE", `${team}/members/${bobId}`);
  await act("DELETE", team);
  const listing = await act("POST", REST_ROUTES.listings, { host: "gh", login: `guest-${label}` });
  await act("DELETE", `${REST_ROUTES.listings}/${listing.id}`);
  await act("PATCH", `${REST_ROUTES.people}/${bobId}`, { title: `Titled by ${label}` });
  const token = await sendAs(restTokenCreatedSchema, bob, "POST", REST_ROUTES.tokens, {
    name: "a spare of bob's",
  });
  await act("DELETE", `${REST_ROUTES.people}/${bobId}/tokens/${token.token.id}`);
  const goneId = await idOf(await h.signIn(label === "person" ? "acme-ivo" : "acme-tess"));
  await act("PATCH", `${REST_ROUTES.people}/${goneId}`, { status: "deactivated" });
  const erasing = `${REST_ROUTES.people}/${goneId}/erase`;
  await act("POST", erasing, {});
  await act("DELETE", erasing);
  await act("POST", erasing, { now: true });
  await act("POST", `${REST_ROUTES.outsiders}/erase`, { source: "slack", writer: "U0GUEST123" });

  const made = `${label}-made`;
  const login = label === "person" ? "acme-otis" : "acme-wren";
  await act("POST", REST_ROUTES.agents, { host: "gh", login, handle: made, name: "An account" });
  await act("POST", agentPath(made, "invitation"));
  await act("DELETE", agentPath(made, "invitation"));
  await supervises(act, "nell", nell.secret, "acme-nell");
  if (label === "person") {
    await linksSignIns(who.cookie, "nell");
  }
}

/** The console's own role that runs accounts is up, as it says of itself. */
async function runsAccounts(): Promise<void> {
  const now = clock.now();
  const until = new Date(now.getTime() + DAY);
  const role = { workspaceId: h.workspace.id, instance: randomUUID(), version: "0.9.0" };
  await sayRole(h.database, { ...role, now, until });
}

/** What a supervisor does with an agent account: every route that names one by its handle. */
async function supervises(
  act: (method: string, path: string, body?: unknown) => Promise<Answered>,
  handle: string,
  secret: string,
  signsIn: string,
): Promise<void> {
  const at = (...parts: string[]) => agentPath(handle, ...parts);
  await act("PATCH", at(), { accounts: { slack: `${handle}-there` } });
  await act("PATCH", at("settings"), { settings: { cloud: { repository: `${handle}/desk` } } });
  await act("POST", at("signals"), { kind: "tell", text: "Words." });
  // One that the account set for itself, taken away by whoever supervises it.
  const wake = { key: "weekly", at: tomorrow(), text: "Look." };
  await pass(bearer(secret), "POST", agentPath("me", "wakes"), wake);
  await act("DELETE", at("wakes", "weekly"));
  await act("POST", at("secret-offers"), { name: "mail.password", value: "v" });
  await act("PUT", at("secrets", "api.key"), { value: "v" });
  const page = { name: "api.key", host: "accounts.example", within: "example.com" };
  const approval = await act("POST", at("secret-approvals"), page);
  await act("DELETE", at("secret-approvals", approval.id));
  await act("DELETE", at("secrets", "api.key"));
  // Asked once more after it was called off: that stands as whoever asked, or the account, is erased.
  await runsAccounts();
  await act("PUT", at("move"), { to: "cloud" });
  await act("DELETE", at("move"));
  await act("PUT", at("move"), { to: "cloud" });
  const session = await begin(secret, `${handle}-box`, `${handle}-user`);
  const said = { n: 1, kind: "assistant", at: clock.now().toISOString(), text: "Words." };
  await pass(bearer(secret), "POST", agentPath("me", "sessions", session, "events"), {
    events: [said],
  });
  await act("POST", at("sessions", session, "events", "1", "seal"), { reason: "Asked." });
  await h.signIn(signsIn);
  const { items } = await readBy(alice, at("sign-ins"));
  const browser = items.find((one: { kind: string }) => one.kind !== "command");
  await act("DELETE", at("sign-ins", browser.id));
}

/**
 * What a person gives an account by their own hand and by no agent's: the sign-in of its product
 * at the console (ADR-0387), and one of the account itself for an environment (ADR-0390).
 */
async function linksSignIns(cookie: string, handle: string): Promise<void> {
  const at = (...parts: string[]) => agentPath(handle, "product-sign-ins", ...parts);
  await runsAccounts();
  await pass(cookie, "POST", at("linking"), { driver: "claude-cloud" });
  // As the role writes it, once the product's command showed its page.
  await db().update(agentProductLinks).set({ state: "shown", takesCode: true });
  await pass(cookie, "POST", at("linking", "code"), { code: "a-code" });
  await pass(cookie, "DELETE", at("linking"));
  const text = JSON.stringify({
    tokens: { id_token: "invented", access_token: "invented", refresh_token: "too" },
  });
  const link = () => pass(cookie, "POST", at(), { driver: "codex-cloud", text });
  await link();
  await pass(cookie, "DELETE", at("codex-cloud"));
  const environment = { name: "An environment" };
  const made = await pass(cookie, "POST", agentPath(handle, "environments"), environment);
  await pass(cookie, "DELETE", agentPath(handle, "environments", made.environment.id));
  await pass(cookie, "POST", agentPath(handle, "environments"), environment);
  // And once more of each, so that both stand when whoever began them, or the account, is erased.
  await link();
  await pass(cookie, "POST", at("linking"), { driver: "claude-cloud" });
}

/** A member's own: how they set the console, their sessions, their tokens and what connects as them. */
async function keepsTheirOwn(who: Member): Promise<void> {
  const act = (method: string, path: string, body?: unknown) =>
    pass([bearer(who.secret), who.cookie], method, path, body);
  await act("PATCH", REST_ROUTES.me, { language: "ko" });
  await act("PUT", `${REST_ROUTES.notifications}/settings`, { ownAgents: true });
  await act("POST", `${REST_ROUTES.notifications}/read`, { all: true });
  const spare = await act("POST", REST_ROUTES.tokens, { name: `${who.token} spare` });
  await act("DELETE", `${REST_ROUTES.tokens}/${spare.token.id}`);
  const given = await act("POST", REST_ROUTES.tokens, { name: `${who.token} given up` });
  callers.set(`Bearer ${given.secret}`, who.label);
  await pass(bearer(given.secret), "DELETE", `${REST_ROUTES.me}/token`);
  const asks = () => pass({}, "POST", REST_ROUTES.connect, { agent: "claude-code" });
  const asked = await asks();
  await act("POST", `${REST_ROUTES.connect}/${asked.code}/approve`, { name: `${who.token} here` });
  await pass({}, "POST", `${REST_ROUTES.connect}/claim`, { secret: asked.secret });
  await act("POST", `${REST_ROUTES.connect}/${(await asks()).code}/deny`);
  await h.signIn(who.signsIn);
  await h.signIn(who.signsIn);
  const { items } = await readBy(who.cookie, REST_ROUTES.sessions);
  const another = items.find(
    (one: { current: boolean; kind: string }) => !one.current && one.kind !== "command",
  );
  await act("DELETE", `${REST_ROUTES.sessions}/${another.id}`);
  const note = await act("POST", REST_ROUTES.packNotes, { body: "A skill lacks a step." });
  await act("POST", `${REST_ROUTES.packNotes}/${note.note.id}/close`, {
    state: "done",
    outcome: "Mended.",
  });
  await act("DELETE", `${REST_ROUTES.sessions}/others`);
  const spent = await h.signIn(who.signsIn);
  callers.set(spent, who.label);
  expect((await send(spent, "POST", AUTH_ROUTES.logout)).status).toBeLessThan(400);
}

/** The plugins, turned on, set, used and turned off by a member. */
async function usesPlugins(who: Member): Promise<void> {
  const act = (method: string, path: string, body?: unknown) =>
    pass([bearer(who.secret), who.cookie], method, path, body);
  const enable = (key: string, consent: readonly string[], board: unknown = null) =>
    act("POST", pluginPath(key, "enable"), { consent, board, projects: "all" });
  await enable("chat", ["outbound:chat.example.test"]);
  const apiKey = pluginPath("chat", "secrets", "apiKey");
  await act("PUT", apiKey, { value: "a value" });
  await act("DELETE", apiKey);
  const keyed = pluginPath("chat", "secrets", "tokens", "keys", "T1");
  await act("PUT", keyed, { value: "a value" });
  await act("DELETE", keyed);
  await enable("hello", ["people:read"]);
  await act("PATCH", pluginPath("hello", "settings"), { values: { greeting: "Hi" } });
  await act("POST", pluginPath("hello", "commands", "greet"), { args: { to: "everyone" } });
  await enable("vault", ["endpoints", "files", "people:read", "plugins:audit"]);
  await act("PATCH", pluginPath("vault", "consent"), { optional: { "people:act": true } });
  const role = { role: "keeper", person: who.id };
  const grant = await act("POST", pluginPath("vault", "grants"), role);
  const sent = await act("POST", pluginPath("vault", "files"), png());
  const argv = ["keep", "a paper", "--paper", sent.handle];
  await act("POST", pluginPath("vault", "invoke"), { argv });
  // A file sent and used by nothing waits for its hour.
  await act("POST", pluginPath("vault", "files"), png());
  for (const under of ["any", "any/more"]) {
    const answer = await get(bearer(who.secret), `${pluginPath("vault")}/x/${under}`);
    expect(answer.status, under).toBe(200);
  }
  await act("DELETE", pluginPath("vault", "grants", grant.id));
  await enable("club", ["people:read"]);
  await act("POST", pluginPath("club", "notices", "link", "close"), { item: "", occasion: "" });
  await act("POST", `${REST_ROUTES.notices}/close`, { key: "plugin", item: "club", occasion: "" });
  const board = { create: { key: "leave-board", name: "Leave", description: "" } };
  await enable(
    "leave",
    [
      "board:read",
      "board:tasks",
      "board:decisions",
      "board:documents",
      "people:read",
      "people:read:all",
    ],
    who.label === "person" ? board : { project: "leave-board" },
  );
  const optional = { "events:console": true, jobs: true, "people:accounts": true };
  await act("PATCH", pluginPath("leave", "consent"), { optional });
  const leave = (name: string, args: unknown) =>
    act("POST", pluginPath("leave", "commands", name), { args });
  // Its argument is a member by their login, which the line of the feed says as it was given.
  await leave("request", { from: "2031-04-01", to: "2031-04-02", approver: who.login });
  await leave("task", { title: "Count the days" });
  await leave("page", {});
  await act("POST", pluginPath("club", "disable"));
  await act("POST", pluginPath("chat", "disable"));
  await act("POST", pluginPath("chat", "purge"), { confirm: "chat" });
}

/** What an agent account does as itself: its runner, its wakes, its secrets and its sessions. */
async function runsItself(who: Member): Promise<void> {
  // Under another agent account, which the console tells how it fares, by its handle.
  await pass(alice, "PATCH", `${REST_ROUTES.people}/${who.id}`, { managerId: nell.id });
  const mine = (...parts: string[]) => agentPath("me", ...parts);
  const act = (method: string, path: string, body?: unknown) =>
    pass(bearer(who.secret), method, path, body);
  const at = clock.now().toISOString();
  for (const [state, reason] of [
    ["running", "started"],
    ["failed", "model_refused"],
    ["running", "started"],
  ]) {
    await act("PUT", mine("runner"), {
      state,
      reason,
      delivered: 0,
      session: null,
      machine: { name: ACCOUNT.machine, os: "macOS 15.1", user: ACCOUNT.user },
      runner: "0.9.0",
      product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: true },
      offers: { models: ["opus"], efforts: ["low"], steer: true, images: true, resume: true },
      running: { model: null, effort: null },
      sources: [],
      usage: [],
      reasonAt: clock.now().toISOString(),
      signIn: null,
    });
    await wakesOf(h, clock).sweep();
  }
  // What a session of its product says of a turn, in its own words.
  await act("POST", mine("reports"), {
    session: ACCOUNT.cloudSession,
    key: "a-turn",
    over: true,
    events: [{ kind: "assistant", text: `I am ${ACCOUNT.handle}.` }],
  });
  // What the runner of its machine keeps, as the account moves to the console's own.
  const machine = { name: ACCOUNT.machine, os: "macOS 15.1", user: ACCOUNT.user };
  await act("PUT", mine("runner", "left"), { machine, state: null, kept: {} });
  // Asked to move, it says what goes along.
  await runsAccounts();
  await pass(alice, "PUT", agentPath(ACCOUNT.handle, "move"), { to: "cloud" });
  const brought = [`The notes of ${ACCOUNT.handle}: notes.md in the desk`];
  await act("PUT", mine("move", "prepared"), { brought, stays: [], needs: [] });
  // How it runs, by its desk's file first and by its own word after.
  const cloud = { repository: `${ACCOUNT.login}/desk` };
  await act("POST", mine("settings", "moved"), { settings: { cloud } });
  await act("PATCH", mine("settings"), { settings: { cloud: null, conversation: "daily" } });
  const wake = { kind: "wake", source: "messenger", key: "C1", text: "Words.", waits: false };
  await act("POST", mine("signals"), wake);
  await act("POST", mine("wakes"), { key: "daily", at: tomorrow(), text: "Look." });
  await act("DELETE", mine("wakes", "daily"));
  await act("POST", mine("listens"), {
    listens: [{ source: "slack", place: "C0001" }],
    writers: [{ source: "slack", writer: "U0GUEST123", how: "off" }],
  });
  const asked = { messenger: "slack", accounts: [{ workspace: "T0001", account: "U0GUEST123" }] };
  await act("POST", mine("writers"), asked);
  expect(await letsThrough(who.secret, "bob")).toEqual({ held: [] });
  await act("PUT", mine("secrets", "own.key"), { value: "v" });
  await act("PUT", mine("secrets", "own.key", "host"), { host: "accounts.example" });
  expect((await get(bearer(who.secret), mine("secrets", "own.key"))).status).toBe(200);
  await act("DELETE", mine("secrets", "own.key"));
  const offers = agentPath(ACCOUNT.handle, "secret-offers");
  const offer = (name: string) => pass(alice, "POST", offers, { name, value: "v" });
  await act("POST", mine("secret-offers", (await offer("one.key")).id, "take"), {});
  await act("DELETE", mine("secret-offers", (await offer("another.key")).id));
  const session = await begin(who.secret, ACCOUNT.machine, ACCOUNT.user);
  const file = await act("POST", mine("sessions", session, "files"), png());
  const text = `I am ${ACCOUNT.handle}. ${"Many words. ".repeat(4_000)}`;
  await act("POST", mine("sessions", session, "events"), {
    events: [
      { n: 1, kind: "assistant", at, text },
      { n: 2, kind: "tool_result", at, text: "", files: [file.id] },
    ],
  });
  await act("POST", mine("sessions", session, "end"), { how: "stopped" });
  await act("POST", mine("reset"), { text: "To begin anew." });
}

/** What an administrator does of a member: every route that takes one by name, and what names one in its body. */
async function isGoverned(who: Member): Promise<void> {
  const act = (method: string, path: string, body?: unknown) => pass(alice, method, path, body);
  about = who.label;
  const them = `${REST_ROUTES.people}/${who.id}`;
  const words = who.label === "person" ? PERSON : ACCOUNT;
  await act("PATCH", them, { title: words.title });
  if (who.label === "person") {
    await act("PATCH", them, { email: PERSON.email });
  }
  await act("PATCH", them, { managerId: bobId });
  await letsThrough(nell.secret, who.login);
  await act("PATCH", `${REST_ROUTES.people}/${nell.id}`, { managerId: who.id });
  const team = `${REST_ROUTES.teams}/of-${who.label}`;
  await act("POST", REST_ROUTES.teams, { key: `of-${who.label}`, name: `Of ${who.label}` });
  await act("POST", `${team}/members`, { personId: who.id });
  await act("DELETE", `${team}/members/${who.id}`);
  const closed = projectPath("closed");
  await act("POST", `${closed}/members`, { personId: who.id, role: "member" });
  await act("PATCH", `${closed}/members/${who.id}`, { role: "owner" });
  await act("DELETE", `${closed}/members/${who.id}`);
  const open = projectPath("open");
  const task = await act("POST", `${open}/tasks`, {
    title: "For them",
    workerIds: [who.id, nell.id],
    reviewerId: who.id,
  });
  await act("POST", `${open}/tasks/${task.id}/comments`, { body: `Over to @${who.login}.` });
  const options = [{ label: "Yes" }, { label: "No" }];
  const deciderIds = [who.id, bobId];
  await act("POST", `${open}/decisions`, { question: "Theirs?", options, deciderIds });
  await answersForCosts(who);
  const token = await pass(who.cookie, "POST", REST_ROUTES.tokens, { name: `${who.token} more` });
  await act("DELETE", `${them}/tokens/${token.token.id}`);
  if (who.label === "account") {
    await supervises(act, ACCOUNT.handle, who.secret, who.signsIn);
    await linksSignIns(alice, ACCOUNT.handle);
  }
  about = undefined;
}

/**
 * What an agent account may not do on its own word (ADR-0374): another account's, which the
 * member is named to answer for, and of an account its own too. Each is answered elsewhere, and
 * the account that asked writes down whose answer it was.
 */
async function answersForCosts(who: Member): Promise<void> {
  const decisions = `${projectPath("open")}/decisions`;
  const costs = async (as: string, by: string) => {
    const act = (path: string, body: unknown) => pass(bearer(as), "POST", path, body);
    const asked = await act(decisions, {
      question: "Buy a seat?",
      options: [{ label: "Yes" }, { label: "No" }],
      cost: "Ten a month, for as long as it is kept.",
    });
    const answered = await act(`${decisions}/${asked.id}/answer`, { option: "1", by });
    expect(answered.answer.by.id).toBe(by);
  };
  // Whoever was named before stays named, so that each stands there when they are erased.
  const named = [person.id, account.id].slice(0, who.label === "person" ? 1 : 2);
  await pass(alice, "PATCH", agentPath("nell", "settings"), {
    settings: { costs: [...named, bobId] },
  });
  await costs(nell.secret, who.id);
  if (who.label === "account") {
    await costs(who.secret, bobId);
  }
}

/** Everything a member does and is done to, by every route there is. */
async function lives(who: Member): Promise<void> {
  if (who.label === "account") {
    await runsItself(who);
  }
  await worksOnTheBoard(who);
  await runsWithOthers(who);
  await governs(who);
  await usesPlugins(who);
  await isGoverned(who);
  await keepsTheirOwn(who);
}

/** Two minutes a walk beside a whole check on a loaded machine, so far more than that. */
const LONG = 600_000;

beforeAll(async () => {
  alice = await h.signIn("alice");
  callers.set(alice, "alice");
  bob = await h.signIn("bob");
  bobId = await idOf(bob);
  callers.set(bob, "bob");
  bobsAgent = await tokenOf(bob, BOBS_AGENT);
  callers.set(`Bearer ${bobsAgent}`, "bob");
  const nellId = await makeAgent(alice, { login: "acme-nell", handle: "nell", name: "Nell" });
  const nells = await h.signIn("acme-nell");
  callers.set(nells, "nell");
  nell = { id: nellId, secret: await commandOf(nells) };
  callers.set(`Bearer ${nell.secret}`, "nell");
  await h.project(alice, { key: "open", name: "Open", visibility: "workspace" });
  await h.project(alice, { key: "closed", name: "Closed", visibility: "private" });
  // Where the board's wakes read the feed from.
  await wakesOf(h, clock).sweep();
  const administers = async (id: string) =>
    pass(alice, "PATCH", `${REST_ROUTES.people}/${id}`, { role: "admin" });
  const memberOf = async (
    label: Label,
    signsIn: string,
    words: { readonly login: string; readonly token: string },
    secretOf: (cookie: string) => Promise<string>,
  ): Promise<Member> => {
    const cookie = await h.signIn(signsIn);
    callers.set(cookie, label);
    const id = await idOf(cookie);
    const secret = await secretOf(cookie);
    await administers(id);
    callers.set(`Bearer ${secret}`, label);
    return { label, id, login: words.login, cookie, secret, signsIn, token: words.token };
  };
  person = await memberOf("person", "carol", PERSON, (cookie) => tokenOf(cookie, PERSON.token));
  const { login, handle, name } = ACCOUNT;
  await makeAgent(alice, { login, handle, name });
  account = await memberOf("account", "acme-mira", ACCOUNT, commandOf);
}, LONG);

describe("the writers of the console", () => {
  it("are acted out by a person", () => lives(person), LONG);
  it("are acted out by an agent account", () => lives(account), LONG);

  it("are run as the jobs they are, over what both did", async () => {
    // The run left running is not heard from, and what is done is of days ago.
    ahead += 2 * DAY;
    // One the organization let in is let go by it, and by no administrator.
    await db().update(people).set({ source: "organization" }).where(eq(people.id, person.id));
    const files = (await readdir(fileURLToPath(new URL("./jobs/", import.meta.url))))
      .filter((file) => file.endsWith(".ts") && !file.includes(".test."))
      .map((file) => `jobs/${file}`);
    // The plugins' hooks and jobs are the worker's too.
    const all = [...files, "plugins/dispatcher.ts", "plugins/scheduler.ts"].sort();
    const run = await runJobs();
    expect(
      [...run, ...Object.keys(JOBS_LEFT)].sort(),
      "a job is run here, or says why not",
    ).toEqual(all);
    expect(await statusOf(person)).toBe("deactivated");
  });
});

describe("taking out whoever they wrote for", () => {
  /** What is not the same afterwards, by its table, with why; whatever else there is, is. */
  const CHANGES: Readonly<Record<string, readonly string[]>> = {
    // When the row was last written.
    "public.people": ["updated_at"],
    // Their listing is made anew, by whoever took them back in.
    "public.listings": ["id", "created_at", "listed_by_id"],
  };
  /** Every row there is but for those, by its table. */
  const everything = async () => {
    const all = [...(await everyRow(h.database))].map(([table, rows]) => {
      const kept = rows.map((row) => {
        const said = Object.entries(JSON.parse(row) as Record<string, unknown>);
        return JSON.stringify(said.filter(([key]) => CHANGES[table]?.includes(key) !== true));
      });
      return [table, kept.sort()] as const;
    });
    return new Map(all);
  };

  it.each(["person", "account"] as const)(
    "loses nothing of the %s, nor does an erasure that waits (ADR-0406)",
    async (label) => {
      const who = label === "person" ? person : account;
      about = label;
      const them = `${REST_ROUTES.people}/${who.id}`;
      const stands = (status: string) => pass(alice, "PATCH", them, { status });
      if ((await statusOf(who)) === "deactivated") {
        await stands("active");
      }
      // As they came in: the jobs above had one of them of the organization.
      await db().update(people).set({ source: "listed" }).where(eq(people.id, who.id));
      const before = await everything();
      await stands("deactivated");
      const ask = () => sendAs(restErasedSchema, alice, "POST", `${them}/erase`, {}, 200);
      expect(await ask()).toMatchObject({ stands: "waiting", erasedAt: null });
      await pass(alice, "DELETE", `${them}/erase`);
      expect((await ask()).person.eraseAt).toBeDefined();
      await stands("active");
      about = undefined;
      const after = await everything();
      // The feed says each of the five, and nothing it said before is another line.
      const told = after.get("public.events") ?? [];
      const lines = new Set(before.get("public.events"));
      expect(told.filter((line) => !lines.has(line))).toHaveLength(5);
      expect(told).toHaveLength(lines.size + 5);
      before.delete("public.events");
      after.delete("public.events");
      expect(after).toEqual(before);
    },
    LONG,
  );
});

describe("the erasure of whoever they wrote for", () => {
  /** What says who each is, and that all of it is there to be found. */
  const wordsOf = (who: Member) => Object.values(who.label === "person" ? PERSON : ACCOUNT);
  /** That another account's settings name them by their id, which is no reference the row that is left is for. */
  const answers = (who: Member) => `public.agent_settings.settings.costs: ${who.id}`;

  it(
    "has every word of both to find, and the agent of one who stays",
    async () => {
      const said = await columnsSaying(h.database, [...wordsOf(person), ...wordsOf(account)]);
      for (const word of [...wordsOf(person), ...wordsOf(account)]) {
        expect(
          said.some((one) => one.endsWith(`: ${word}`)),
          word,
        ).toBe(true);
      }
      // What each kind of writer left, which the search must be known to see.
      for (const cell of [
        `public.events.data.login: ${PERSON.login}`,
        `public.events.data.manager: ${PERSON.login}`,
        `public.events.data.deciders: ${PERSON.login}`,
        `public.events.data.args: ${PERSON.login}`,
        `public.events.data.agent: ${PERSON.token}`,
        `public.events.agent: ${PERSON.token}`,
        `public.events.data.handle: ${ACCOUNT.handle}`,
        `public.events.data.agent: ${ACCOUNT.token}`,
        `public.agent_signals.text: ${PERSON.login}`,
        `public.agent_signals.key: ${ACCOUNT.handle}`,
      ]) {
        expect(said, cell).toContain(cell);
      }
      const ids = await columnsSaying(h.database, [person.id, account.id]);
      expect(ids).toEqual(expect.arrayContaining([answers(person), answers(account)]));
    },
    LONG,
  );

  it.each(["person", "account"] as const)(
    "leaves no word of the %s, and every word of who stays",
    async (label) => {
      const who = label === "person" ? person : account;
      const bobs = await occurrences(h.database, BOBS_AGENT);
      expect(bobs.get("public.events.data")).toBeGreaterThan(0);
      about = label;
      const them = `${REST_ROUTES.people}/${who.id}`;
      if ((await statusOf(who)) === "active") {
        await pass(alice, "PATCH", them, { status: "deactivated" });
      }
      const erase = () =>
        sendAs(restErasedSchema, alice, "POST", `${them}/erase`, { now: true }, 200);
      while ((await erase()).stands === "going") {
        // The names are read out of the feed a few seconds at each asking.
      }
      about = undefined;
      // The jobs once more: nothing they write of what came before names whoever is gone.
      await runJobs();
      const said = await columnsSaying(h.database, wordsOf(who));
      expect(said.filter((cell) => MAY_SAY[cell] === undefined)).toEqual([]);
      expect(await columnsSaying(h.database, [who.id])).not.toContain(answers(who));
      // Of a message to an agent account that is somebody's words alone, which it carries behind
      // `>`: a line of the console's own that says one was written with nobody in its `names`.
      const lines = await db().execute<{ line: string }>(sql`
        select line from agent_signals, unnest(string_to_array(text, chr(10))) as line
        where source in ('board', 'console') and line not like '>%'`);
      expect(
        lines.rows
          .map(({ line }) => line)
          .filter((line) =>
            wordsOf(who).some((word) => line.toLowerCase().includes(word.toLowerCase())),
          ),
      ).toEqual([]);
      // Each reason is of something: one that nothing meets any more is taken out.
      const own = Object.keys(MAY_SAY).filter((cell) =>
        wordsOf(who).some((word) => cell.endsWith(`: ${word}`)),
      );
      expect(said.toSorted()).toEqual(own.toSorted());
      expect(await occurrences(h.database, BOBS_AGENT)).toEqual(bobs);
    },
    LONG,
  );
});

describe("what was walked", () => {
  const missing = (by: string, not: (route: string) => string | undefined) =>
    writes().filter((route) => acted.get(route)?.has(by) !== true && not(route) === undefined);

  it.each(["person", "account"] as const)(
    "is every route that changes something, by the %s",
    (label) => {
      // A new route fails here: act it out in one of the walks above, or say in NOT_BY why not.
      expect(missing(label, NOT_BY[label])).toEqual([]);
      expect(
        missing(`of ${label}`, (route) =>
          OF_A_MEMBER.test(route) ? NOT_OF[label](route) : "of nobody",
        ),
      ).toEqual([]);
    },
  );

  it("was asked by nobody only where nobody is who asks", () => {
    const asked = [...acted].filter(([, by]) => by.has("nobody")).map(([route]) => route);
    expect(asked.toSorted()).toEqual(Object.keys(BY_NOBODY).toSorted());
  });
});
