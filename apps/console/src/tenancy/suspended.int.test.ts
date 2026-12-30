import { readFileSync } from "node:fs";
import process from "node:process";
import { projectPath, REST_ROUTES } from "@skillcdn/console/api";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  changeWorkspaceName,
  setWorkspaceState,
  type WorkspaceRow,
} from "../db/control/workspaces.js";
import { commandSessionIn, tokenIn } from "../testing/workspace-people.js";
import { workspacesOf } from "../testing/workspaces.js";
import { type Answered, type Serving, serveWorkspaces } from "../testing/workspaces-api.js";

// A workspace that is suspended (ADR-0361) is read and holds still: every read the API has is
// asked of one, as its routes are recorded (`surface/routes.txt`, which `every-route.int.test.ts`
// holds to the router), under a trigger on every table that writes down what is written. A route
// added later is held to it without a line here.

const deployment = workspacesOf(process.env.TEST_DATABASE_URL, ["acme"]);
const HOST = "acme.console.example.com";
const WAIT = { timeout: 20_000, interval: 50 };
/** How many reads are asked at once: what one of them wrote is said of all of them. */
const AT_ONCE = 8;

let acme: WorkspaceRow;
let serving: Serving;
/** The database as the server's superuser, who made what watches it. */
let watched: Client;
let ada: string;
/** What the command of an agent account presents, signed in as it: the account has a secret of its own. */
let mira: string;
/** What stands for each part of a path, where the board has one. */
const ids: Record<string, string> = {};

const headersOf = (token: string | undefined): Record<string, string> =>
  token === undefined ? {} : { authorization: `Bearer ${token}` };

const say = async (
  token: string,
  method: string,
  path: string,
  body: unknown,
): Promise<Record<string, unknown>> => {
  const answered = await serving.ask(HOST, path, {
    method,
    headers: { ...headersOf(token), "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (answered.status >= 300) {
    throw new Error(`${method} ${path}: ${answered.status} ${answered.text}`);
  }
  return answered.text === "" ? {} : (answered.json() as Record<string, unknown>);
};

/** What was written since it was last asked, each table and what was done to it. */
const written = async (): Promise<string[]> => {
  const { rows } = await watched.query<{ said: string }>(
    "with gone as (delete from watch.writes returning said) select said from gone order by 1",
  );
  return rows.map((row) => row.said);
};

/** The reads the API has: every recorded `GET`, without the lines that say more of one than its path. */
const reads = (): readonly string[] =>
  readFileSync(new URL("../../surface/routes.txt", import.meta.url), "utf8")
    .split("\n")
    .filter((line) => /^GET \/api\/v1\/\S+$/.test(line))
    .map((line) => line.slice("GET ".length));

/** A read's path with what the board has for each of its parts, and a name nothing has for the rest. */
const pathOf = (route: string): string =>
  route
    .replace(`${REST_ROUTES.projects}/:key`, projectPath("web"))
    .replace("/tasks/:id", `/tasks/${ids.task}`)
    .replace("/docs/:path", "/docs/handbook")
    .replace("/people/:id", `/people/${ids.ada}`)
    .replace("/agents/:handle", "/agents/mira")
    .replace("/secrets/:name", "/secrets/registry")
    .replace(/:\w+/g, "none")
    .replace("/*", "/none");

/** Asks a read, and lets go at once of one that is a stream. */
const askFor = async (token: string | undefined, path: string): Promise<number> => {
  const stream = await serving.open(HOST, path, { headers: headersOf(token) });
  if (!path.endsWith("/stream") && path !== REST_ROUTES.changes) {
    await stream.ended;
  }
  stream.close();
  return stream.status;
};

beforeAll(async () => {
  [acme] = deployment.workspaces as [WorkspaceRow];
  ada = await tokenIn(deployment, acme);
  serving = await serveWorkspaces(deployment.configWith({ SHUTDOWN_GRACE_SECONDS: "5" }));
  await vi.waitFor(
    async () => expect((await serving.ask("probe", "/readyz")).status).toBe(200),
    WAIT,
  );
  // A board with something at each kind of address.
  const me = (await serving.ask(HOST, REST_ROUTES.me, { headers: headersOf(ada) })).json() as {
    person: { id: string };
  };
  ids.ada = me.person.id;
  await say(ada, "POST", REST_ROUTES.projects, { key: "web", name: "The web app" });
  ids.task = String(
    (await say(ada, "POST", `${projectPath("web")}/tasks`, { title: "Draw the page" })).id,
  );
  await say(ada, "PUT", `${projectPath("web")}/docs/handbook`, {
    title: "Handbook",
    body: "How the work is done.",
  });
  await say(ada, "POST", REST_ROUTES.agents, {
    host: "gh",
    login: "mira-works",
    handle: "mira",
    name: "Mira",
  });
  mira = await commandSessionIn(deployment, acme, "mira-works");
  await say(mira, "PUT", `${REST_ROUTES.agents}/me/secrets/registry`, { value: "an-invented-one" });

  watched = new Client({
    connectionString: deployment.adminUrlOf(acme.databaseName),
    application_name: "console-test",
  });
  await watched.connect();
  await watched.query(`
    create schema watch;
    create table watch.writes (said text not null);
    create function watch.note() returns trigger language plpgsql security definer as $$
    begin
      insert into watch.writes values (tg_op || ' ' || tg_table_name);
      return null;
    end $$;
    do $$ declare one record; begin
      for one in select schemaname, tablename from pg_tables where schemaname not in ('pg_catalog', 'information_schema', 'watch') loop
        execute format('create trigger watched after insert or update or delete on %I.%I for each row execute function watch.note()', one.schemaname, one.tablename);
      end loop;
    end $$;
  `);
}, 240_000);

afterAll(async () => {
  await watched?.end();
  await serving?.stop();
});

const suspended = async (): Promise<void> => {
  await setWorkspaceState(deployment.control, acme.id, "suspended");
  await vi.waitFor(async () => {
    const probe = await serving.ask(HOST, "/api/v1/nothing-here", { method: "POST" });
    expect(probe.status).toBe(403);
  }, WAIT);
};

describe("a workspace that is suspended", () => {
  it("is written nothing by any read, by whoever asks", { timeout: 240_000 }, async () => {
    // What watches it does: a write is seen.
    await say(ada, "POST", `${projectPath("web")}/tasks`, { title: "Draw it again" });
    expect(await written()).toContain("INSERT tasks");
    // Nobody has been here for a while: what is written down of a session's or a token's use
    // once an hour is due.
    await watched.query("update tokens set last_used_at = now() - interval '2 hours'");
    await watched.query("update sessions set last_seen_at = now() - interval '2 hours'");
    await suspended();
    await written();

    const asked = reads();
    // Fewer, and the record is not read as it is written.
    expect(asked.length).toBeGreaterThan(90);
    const wrote: string[] = [];
    const answered = new Map<string, number>();
    for (const [who, token] of [
      ["nobody", undefined],
      ["ada", ada],
      ["mira", mira],
    ] as const) {
      for (let from = 0; from < asked.length; from += AT_ONCE) {
        const some = asked.slice(from, from + AT_ONCE);
        await Promise.all(
          some.map(async (route) => {
            answered.set(`${who} ${route}`, await askFor(token, pathOf(route)));
          }),
        );
        for (const said of await written()) {
          wrote.push(`${who}, by one of ${some.join(", ")}: ${said}`);
        }
      }
    }
    // What a request leaves to be written once it is answered.
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    expect([...wrote, ...(await written())]).toEqual([]);
    // The reads were read, and not refused or missed.
    for (const read of [
      `ada ${REST_ROUTES.projects}/:key/tasks/:id`,
      `ada ${REST_ROUTES.projects}/:key/docs/:path`,
      `ada ${REST_ROUTES.people}/:id/work`,
      `ada ${REST_ROUTES.agents}/:handle/secrets`,
      `mira ${REST_ROUTES.agents}/me/secrets`,
      `mira ${REST_ROUTES.agents}/me/signals`,
    ]) {
      expect([read, answered.get(read)]).toEqual([read, 200]);
    }
  });

  it("is called by the name it had in its own database, until it is served again", async () => {
    await suspended();
    const units = (): number =>
      serving.lines.filter((line) => line.msg === "a workspace's unit is closed").length;
    const called = async (name: { readonly from: string; readonly to: string }): Promise<void> => {
      const before = units();
      const act = { act: "workspace name", workspaceId: acme.id, outcome: "done" } as const;
      expect(
        await changeWorkspaceName(deployment.control, acme.id, name, { ...act, now: new Date() }),
      ).toBe(true);
      // The next request is let into a unit that is made with the new name.
      await vi.waitFor(() => expect(units()).toBeGreaterThan(before), WAIT);
    };
    const named = async (): Promise<unknown> => {
      const me = await serving.ask(HOST, REST_ROUTES.me, { headers: headersOf(ada) });
      expect(me.status).toBe(200);
      return (me.json() as { workspace: { name: unknown } }).workspace.name;
    };
    const other = { from: acme.name, to: "Called by another name" };
    expect(await named()).toBe(acme.name);
    await written();
    await called(other);
    try {
      expect(await named()).toBe(acme.name);
      expect(await written()).toEqual([]);
      await setWorkspaceState(deployment.control, acme.id, "active");
      await vi.waitFor(async () => expect(await named()).toBe(other.to), WAIT);
      expect(await written()).toContain("UPDATE workspaces");
    } finally {
      await called({ from: other.to, to: other.from });
    }
  });

  it("hands an agent no secret of its own, and hands it out again once it is served", async () => {
    await suspended();
    const secret = (): Promise<Answered> =>
      serving.ask(HOST, `${REST_ROUTES.agents}/me/secrets/registry`, { headers: headersOf(mira) });
    const refused = await secret();
    expect(refused.status).toBe(403);
    expect(refused.json()).toMatchObject({ error: { code: "workspace.suspended" } });
    expect(refused.text).not.toContain("an-invented-one");

    await setWorkspaceState(deployment.control, acme.id, "active");
    await vi.waitFor(async () => {
      const handed = await secret();
      expect([handed.status, handed.text.includes("an-invented-one")]).toEqual([200, true]);
    }, WAIT);
  });
});
