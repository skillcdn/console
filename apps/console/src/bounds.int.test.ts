import { randomBytes } from "node:crypto";
import process from "node:process";
import {
  agentPath,
  connectPath,
  MAX_AGENT_SECRETS,
  MAX_ARTIFACTS_PER_RUN,
  MAX_CATEGORIES,
  MAX_COMMENTS_PER_TASK,
  MAX_FILES_PER_COMMENT,
  MAX_FILES_PER_DECISION,
  MAX_FILES_PER_DOCUMENT,
  MAX_OWN_WAKES,
  MAX_REPORTS_PER_RUN,
  MAX_TEAMS,
  MAX_VERSIONS_PER_DOCUMENT,
  pluginPath,
  projectPath,
  REST_ROUTES,
  restConnectionSchema,
  restDocumentSchema,
  restRunSchema,
  restTaskSchema,
} from "@skillcdn/console/api";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { MAX_APPROVED_PER_PERSON } from "./auth/connect.js";
import { drizzleOf } from "./db/client.js";
import { MAX_GRANTS_PER_PLUGIN } from "./db/queries/plugins.js";
import {
  agentSecrets,
  agentWakes,
  artifacts,
  categories,
  comments,
  connectRequests,
  documentFiles,
  documents,
  pluginGrants,
  reports,
  teams,
} from "./db/schema.js";
import { apiOf, bearer, errorOf, formOf } from "./testing/api.js";
import { pluginApiOf, pluginsOn } from "./testing/plugin-console.js";
import { VAULT_CONSENT, VAULT_PLUGIN_DIR } from "./testing/plugins.js";

// How many of a thing one task, run, page, account, plugin or workspace holds: what a runaway
// script meets, and where nobody has to sign in, what a stranger does. Rows make up all but the
// last of a bound, and the request that is one too many is refused by its code. The bounds a
// deployment's `quotas` narrow are in rest-projects.int.test.ts, how large a body may be in
// every-route.int.test.ts. Needs PostgreSQL and the compiled plugin host.

const h = pluginsOn(process.env, { vault: VAULT_PLUGIN_DIR });
const { send, sendAs, idOf, commandOf, makeAgent } = apiOf(h);
const IN = projectPath("web");
let admin: string;
let adminId: string;
let projectId: string;
/** The command of an agent account, signed in as the account itself. */
let mira: Readonly<Record<string, string>>;
let miraId: string;

const db = () => drizzleOf(h.database);
/** `count` things, each by its number. */
const of = <T>(count: number, one: (n: number) => T): T[] =>
  Array.from({ length: Math.max(0, count) }, (_, n) => one(n));
const task = async () =>
  (await sendAs(restTaskSchema, admin, "POST", `${IN}/tasks`, { title: "Draw" }, 201)).id;
const run = async () =>
  (await sendAs(restRunSchema, admin, "POST", `${IN}/runs`, { taskId: await task() }, 201)).id;
const page = async (path: string) =>
  (
    await sendAs(
      restDocumentSchema,
      admin,
      "PUT",
      `${IN}/docs/${path}`,
      { title: path, body: "First." },
      201,
    )
  ).id;
const text = (name: string) => ({ name, type: "text/plain", bytes: "a line" });

beforeAll(async () => {
  admin = await h.signIn("alice");
  adminId = await idOf(admin);
  projectId = (await h.project(admin, { key: "web", name: "The web app", visibility: "workspace" }))
    .id;
  miraId = await makeAgent(admin, { login: "carol", handle: "mira", name: "Mira" });
  mira = bearer(await commandOf(await h.signIn("carol")));
  await pluginApiOf(h).enable(admin, "vault", { consent: VAULT_CONSENT });
}, 120_000);

/** One bound: how many there may be, and the code and the status of the one too many. */
interface Bound {
  readonly what: string;
  readonly most: number;
  readonly code: string;
  readonly status: number;
  /** Fills up to one below the bound, by rows; answers how one more is made, by the API. */
  readonly fill: (count: number) => Promise<(n: number) => Promise<Response>>;
}

const artifactOf = (runId: string) => (n: number) => ({
  runId,
  url: `https://example.test/${n}`,
});

const BOUNDS: readonly Bound[] = [
  {
    what: "a run's reports",
    most: MAX_REPORTS_PER_RUN,
    code: "run.too_many_reports",
    status: 400,
    fill: async (count) => {
      const id = await run();
      await db()
        .insert(reports)
        .values(of(count, (n) => ({ runId: id, body: `report ${n}` })));
      return () => send(admin, "POST", `${IN}/runs/${id}/reports`, { body: "One more." });
    },
  },
  {
    what: "a run's artifacts, handed in as links",
    most: MAX_ARTIFACTS_PER_RUN,
    code: "run.too_many_artifacts",
    status: 400,
    fill: async (count) => {
      const id = await run();
      await db()
        .insert(artifacts)
        .values(of(count, artifactOf(id)));
      return () =>
        send(admin, "POST", `${IN}/runs/${id}/artifacts`, { url: "https://example.test/more" });
    },
  },
  {
    what: "a run's artifacts, handed in as files",
    most: MAX_ARTIFACTS_PER_RUN,
    code: "run.too_many_artifacts",
    status: 400,
    fill: async (count) => {
      const id = await run();
      await db()
        .insert(artifacts)
        .values(of(count, artifactOf(id)));
      return () => send(admin, "POST", `${IN}/runs/${id}/files`, formOf({}, [text("more.txt")]));
    },
  },
  {
    what: "a task's comments",
    most: MAX_COMMENTS_PER_TASK,
    code: "comment.too_many",
    status: 400,
    fill: async (count) => {
      const taskId = await task();
      await db()
        .insert(comments)
        .values(
          of(count, (n) => ({
            workspaceId: h.workspace.id,
            projectId,
            taskId,
            authorId: adminId,
            body: `comment ${n}`,
          })),
        );
      return () => send(admin, "POST", `${IN}/tasks/${taskId}/comments`, { body: "One more." });
    },
  },
  {
    what: "a page's versions",
    most: MAX_VERSIONS_PER_DOCUMENT,
    code: "document.too_many_versions",
    status: 409,
    fill: async (count) => {
      const id = await page("versions");
      await db().update(documents).set({ version: count }).where(eq(documents.id, id));
      return (n) =>
        send(admin, "PUT", `${IN}/docs/versions`, { title: "versions", body: `Again, ${n}.` });
    },
  },
  {
    what: "a page's files",
    most: MAX_FILES_PER_DOCUMENT,
    code: "document.too_many_files",
    status: 409,
    fill: async (count) => {
      const documentId = await page("files");
      await db()
        .insert(documentFiles)
        .values(
          of(count, (n) => ({
            documentId,
            fileName: `${n}.txt`,
            fileSize: 1,
            contentType: "text/plain",
            sha256: "0".repeat(64),
            addedById: adminId,
          })),
        );
      return () => send(admin, "POST", `${IN}/docs/files/files`, formOf({}, [text("more.txt")]));
    },
  },
  {
    what: "an account's secrets",
    most: MAX_AGENT_SECRETS,
    code: "secret.too_many",
    status: 409,
    fill: async (count) => {
      await db()
        .insert(agentSecrets)
        .values(
          of(count, (n) => ({
            personId: miraId,
            name: `kept.${n}`,
            sealed: "nothing opens it",
            setAt: new Date(),
          })),
        );
      return (n) =>
        send(mira, "PUT", agentPath("me", "secrets", `more.${n}`), { value: "not a real one" });
    },
  },
  {
    what: "the wakes an account keeps for later",
    most: MAX_OWN_WAKES,
    code: "wake.too_many",
    status: 409,
    fill: async (count) => {
      await db()
        .insert(agentWakes)
        .values(
          of(count, (n) => ({
            personId: miraId,
            key: `kept-${n}`,
            at: new Date(Date.now() + 86_400_000),
            text: "Look again.",
            createdAt: new Date(),
          })),
        );
      return (n) =>
        send(mira, "POST", agentPath("me", "wakes"), {
          key: `more-${n}`,
          at: new Date(Date.now() + 86_400_000).toISOString(),
          text: "And again.",
        });
    },
  },
  {
    what: "the workspace's categories",
    most: MAX_CATEGORIES,
    code: "category.too_many",
    status: 409,
    fill: async (count) => {
      const there = await db().$count(categories);
      await db()
        .insert(categories)
        .values(
          of(count - there, (n) => ({
            workspaceId: h.workspace.id,
            key: `kept-${n}`,
            name: `Kept ${n}`,
          })),
        );
      return (n) =>
        send(admin, "POST", REST_ROUTES.categories, {
          key: `more-${n}`,
          name: `More ${n}`,
          color: "gray",
        });
    },
  },
  {
    what: "the workspace's teams",
    most: MAX_TEAMS,
    code: "team.too_many",
    status: 409,
    fill: async (count) => {
      await db()
        .insert(teams)
        .values(
          of(count, (n) => ({ workspaceId: h.workspace.id, key: `kept-${n}`, name: `Kept ${n}` })),
        );
      return (n) => send(admin, "POST", REST_ROUTES.teams, { key: `more-${n}`, name: `More ${n}` });
    },
  },
  {
    what: "a plugin's grants",
    most: MAX_GRANTS_PER_PLUGIN,
    code: "plugin.too_many",
    status: 409,
    fill: async (count) => {
      await db()
        .insert(pluginGrants)
        .values(
          of(count, (n) => ({
            workspaceId: h.workspace.id,
            pluginKey: "vault",
            role: `kept-${n}`,
            personId: adminId,
          })),
        );
      const roles = ["keeper", "reader"];
      return (n) =>
        send(admin, "POST", pluginPath("vault", "grants"), { role: roles[n], person: adminId });
    },
  },
  {
    // Those nobody approved make way for one another (rest-tokens.int.test.ts), and these never go.
    what: "the connections a person approved that no command took up",
    most: MAX_APPROVED_PER_PERSON,
    code: "connect.too_many",
    status: 429,
    fill: async (count) => {
      await db()
        .insert(connectRequests)
        .values(
          of(count, (n) => ({
            workspaceId: h.workspace.id,
            code: `KEPT-${n}`,
            secretHash: randomBytes(32).toString("hex"),
            agent: "an agent",
            expiresAt: new Date(Date.now() + 600_000),
            approvedById: adminId,
            approvedAt: new Date(),
            name: "an agent",
          })),
        );
      return async () => {
        const body = { agent: "one more" };
        const { code } = await sendAs(restConnectionSchema, {}, "POST", REST_ROUTES.connect, body);
        return send(admin, "POST", connectPath(code, "approve"), { name: "one more" });
      };
    },
  },
];

describe("how many of a thing there may be", () => {
  it.each(BOUNDS)("$what: $most, and one more is $code", async ({ most, code, status, fill }) => {
    const more = await fill(most - 1);
    const last = await more(0);
    expect(last.ok, await last.clone().text()).toBe(true);
    const over = await more(1);
    expect(over.status).toBe(status);
    expect(await errorOf(over)).toBe(code);
  });

  it("an account at the bound of its secrets still sets one it has anew", async () => {
    const again = await send(mira, "PUT", agentPath("me", "secrets", "kept.0"), { value: "other" });
    expect(again.status, await again.clone().text()).toBe(200);
  });

  it.each([
    {
      what: "a comment's files",
      most: MAX_FILES_PER_COMMENT,
      code: "comment.too_many_files",
      make: async () => ({
        path: `${IN}/tasks/${await task()}/comments`,
        parts: { body: "Here." },
      }),
    },
    {
      what: "a decision's files",
      most: MAX_FILES_PER_DECISION,
      code: "decision.too_many_files",
      make: async () => ({
        path: `${IN}/decisions`,
        parts: { decision: { question: "Which?", options: [{ label: "a" }, { label: "b" }] } },
      }),
    },
  ])("$what: $most, and a form with one more is refused whole", async ({ most, code, make }) => {
    const { path, parts } = await make();
    const filled = await send(
      admin,
      "POST",
      path,
      formOf(
        parts,
        of(most, (n) => text(`${n}.txt`)),
      ),
    );
    expect(filled.status, await filled.clone().text()).toBe(201);
    const over = await send(
      admin,
      "POST",
      path,
      formOf(
        parts,
        of(most + 1, (n) => text(`${n}.txt`)),
      ),
    );
    expect(over.status).toBe(400);
    expect(await errorOf(over)).toBe(code);
  });
});
