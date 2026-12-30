import { randomBytes } from "node:crypto";
import { connect, createServer } from "node:net";
import process from "node:process";
import { REST_ROUTES, restMeSchema } from "@skillcdn/console/api";
import { Client } from "pg";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  findWorkspaceRow,
  insertWorkspaceRow,
  newWorkspaceId,
  noteWorkspaceActive,
  setWorkspaceLimits,
  setWorkspaceState,
  WORKSPACE_AWAKE_CHANNEL,
  type WorkspaceRow,
} from "../db/control/workspaces.js";
import { tokenIn } from "../testing/workspace-people.js";
import { deploymentOf, workspacesOf } from "../testing/workspaces.js";
import { type Answered, type Serving, serveWorkspaces } from "../testing/workspaces-api.js";
import { runControlMigrate } from "./roles.js";

// One process serving the workspaces of a deployment (ADR-0360, ADR-0361), over real databases:
// each host answered from its own database, a unit built once and closed when it is not used,
// a workspace that cannot be served refused alone, and nothing left open at the end. The server
// is asked over a socket, by a client that names the host it means.

const deployment = workspacesOf(process.env.TEST_DATABASE_URL, ["acme", "globex", "initech"]);
const unmigrated = deploymentOf(process.env.TEST_DATABASE_URL, { migrated: false });

const hostOf = (slug: string): string => `${slug}.console.example.com`;
const bearer = (secret: string) => ({ authorization: `Bearer ${secret}` });
/** A grace no end here uses up, on a machine that has other work: what is open then would be cut off. */
const here = { SHUTDOWN_GRACE_SECONDS: "60" };
const WAIT = { timeout: 20_000, interval: 50 };

const NOTHING = { error: { code: "not_found", message: "There is nothing at this path." } };
const UNAVAILABLE = {
  error: {
    code: "workspace.unavailable",
    message: "This workspace cannot be reached for now. Try again shortly.",
  },
};

let acme: WorkspaceRow;
let globex: WorkspaceRow;
let initech: WorkspaceRow;
let ada: string;
/** The time the units go by, which a test moves on. */
let at = Date.now();
let serving: Serving;

/** The sessions the server holds at a workspace's database, by who and what each called itself; its own vacuum there is none. */
async function sessionsAt(database: string): Promise<{ role: string; name: string }[]> {
  const { rows } = await deployment.admin.query<{ role: string; name: string }>(
    "select usename::text as role, application_name as name from pg_stat_activity where datname = $1 and backend_type = 'client backend' and application_name <> 'console-test' order by 2, 1",
    [database],
  );
  return rows;
}

/** The process's own sessions at the control database, by what each called itself. */
async function controlSessions(): Promise<string[]> {
  const { rows } = await deployment.admin.query<{ name: string }>(
    "select application_name as name from pg_stat_activity where datname = $1 and application_name in ('console-api', 'console-registry') order by 1",
    [deployment.controlDatabase],
  );
  return rows.map((row) => row.name);
}

/** What `/api/v1/me` answered, or the answer itself where it is no such thing: a failure then says what came. */
const meOf = (answered: Answered) => {
  if (answered.status !== 200) {
    throw new Error(`answered ${answered.status}: ${answered.text}`);
  }
  return restMeSchema.parse(answered.json());
};

/** How often a line was logged for a workspace. */
const said = (lines: readonly Record<string, unknown>[], workspace: string, msg: string): number =>
  lines.filter((line) => line.workspace === workspace && line.msg === msg).length;

const BEHIND = "a workspace is not served: its database is behind this build's schema";
const NOT_HELD_APART =
  "a workspace is not served: it is not held apart from the others (admin workspace check reads the same)";

/**
 * Asks a workspace until it is refused for what is meant, which its line in the log says, and
 * answers that refusal. The status alone does not say it: where the machine has other work, a
 * connection that took too long is a 503 as well, and is asked past once it is believed no more.
 */
const refusedFor = (row: WorkspaceRow, msg: string): Promise<Answered> => {
  const before = said(serving.lines, row.id, msg);
  return vi.waitFor(async () => {
    const asked = await serving.ask(hostOf(row.slug), REST_ROUTES.me);
    const now = said(serving.lines, row.id, msg);
    if (asked.status === 503 && now === before) {
      at += 10_001;
    }
    expect([asked.status, now]).toEqual([503, before + 1]);
    return asked;
  }, WAIT);
};

/**
 * Moves the units' time past what a workspace is kept unused, until it sleeps. At every look and
 * not once: a workspace was last used when the server saw a request's connection close, which may
 * be after its client did, and a time moved before that is the time it was used at.
 */
const asleep = (row: WorkspaceRow): Promise<void> =>
  vi.waitFor(async () => {
    at += deployment.config.control.idleMs + 1;
    expect(await sessionsAt(row.databaseName)).toEqual([]);
  }, WAIT);

beforeAll(async () => {
  [acme, globex, initech] = deployment.workspaces as [WorkspaceRow, WorkspaceRow, WorkspaceRow];
  ada = await tokenIn(deployment, acme);
  serving = await serveWorkspaces(deployment.configWith(here), {
    units: { clock: { now: () => new Date(at) }, sweepEveryMs: 50 },
    registry: { refreshEveryMs: 500 },
  });
  await vi.waitFor(
    async () => expect((await serving.ask("probe", "/readyz")).status).toBe(200),
    WAIT,
  );
}, 240_000);

afterAll(async () => {
  await serving?.stop();
});

describe("the api of a deployment that holds several workspaces", () => {
  it("answers each host from that workspace's own database, as its own role", async () => {
    expect(await sessionsAt(acme.databaseName)).toEqual([]);
    expect(await sessionsAt(globex.databaseName)).toEqual([]);

    const atAcme = await serving.ask(hostOf("acme"), REST_ROUTES.me, { headers: bearer(ada) });
    expect(atAcme.status).toBe(200);
    expect(meOf(atAcme)).toMatchObject({
      workspace: { name: "acme" },
      person: { login: "ada", role: "admin" },
      // The provider the deployment names, which the front door asks for every workspace.
      signIn: [{ key: "gh" }],
    });
    // Globex is still asleep: nothing of this process is at its database.
    expect(await sessionsAt(globex.databaseName)).toEqual([]);

    // Ada's token is Acme's: at Globex it is nobody's, and Globex says its own name.
    const atGlobex = await serving.ask(hostOf("globex"), REST_ROUTES.me, { headers: bearer(ada) });
    expect(meOf(atGlobex)).toMatchObject({ workspace: { name: "globex" }, person: null });
    const refused = await serving.ask(hostOf("globex"), REST_ROUTES.projects, {
      headers: bearer(ada),
    });
    expect(refused.status).toBe(401);

    // What is written in one is read in that one alone.
    const made = await serving.ask(hostOf("acme"), REST_ROUTES.projects, {
      method: "POST",
      headers: { ...bearer(ada), "content-type": "application/json" },
      body: JSON.stringify({ key: "ops", name: "Operations" }),
    });
    expect(made.status).toBe(201);
    const grace = await tokenIn(deployment, globex, "ada");
    const listOf = async (slug: string, token: string): Promise<string> =>
      (await serving.ask(hostOf(slug), REST_ROUTES.projects, { headers: bearer(token) })).text;
    expect(await listOf("acme", ada)).toContain("Operations");
    expect(await listOf("globex", grace)).not.toContain("Operations");

    // Each database is reached by its own role, and by no other.
    for (const row of [acme, globex]) {
      const sessions = await sessionsAt(row.databaseName);
      expect(sessions.length).toBeGreaterThan(0);
      expect(new Set(sessions.map((session) => session.role))).toEqual(new Set([row.databaseName]));
      // The pool, held to what the deployment gives a workspace in one process, and one that listens.
      expect(
        sessions.filter((session) => session.name === "console-api").length,
      ).toBeLessThanOrEqual(deployment.config.control.poolMax);
      expect(sessions.filter((session) => session.name === "console-listener")).toHaveLength(1);
    }
  });

  it("says to a workspace's administrator that nothing says who is in but the workspace itself", async () => {
    const path = REST_ROUTES.workspaceDirectory;
    for (const [method, at] of [
      ["GET", path],
      ["POST", `${path}/read`],
    ] as const) {
      const answered = await serving.ask(hostOf("acme"), at, { method, headers: bearer(ada) });
      expect(answered.status, answered.text).toBe(200);
      expect(answered.json()).toEqual({ organization: null, google: null });
    }
    expect((await serving.ask(hostOf("acme"), path)).status).toBe(401);
  });

  it("builds a workspace's unit once, however many ask at once", async () => {
    const answers = await Promise.all(
      Array.from({ length: 12 }, () => serving.ask(hostOf("initech"), REST_ROUTES.me)),
    );
    expect(answers.map((answered) => answered.status)).toEqual(Array(12).fill(200));
    expect(new Set(answers.map((answered) => meOf(answered).workspace.name))).toEqual(
      new Set(["initech"]),
    );
    expect(said(serving.lines, initech.id, "a workspace's unit is built")).toBe(1);
    expect(
      (await sessionsAt(initech.databaseName)).filter((one) => one.name === "console-listener"),
    ).toHaveLength(1);
  });

  it("writes down that a workspace is in use, and tells whoever listens for it", async () => {
    await vi.waitFor(async () => {
      const row = await findWorkspaceRow(deployment.control, { id: acme.id });
      expect(row?.lastActiveAt).toBeInstanceOf(Date);
    }, WAIT);
    const listening = new Client({
      connectionString: deployment.adminUrlOf(deployment.controlDatabase),
      application_name: "console-test",
    });
    await listening.connect();
    try {
      const heard: string[] = [];
      const changed: string[] = [];
      listening.on("notification", (message) => {
        (message.channel === WORKSPACE_AWAKE_CHANNEL ? heard : changed).push(message.payload ?? "");
      });
      await listening.query(`listen ${WORKSPACE_AWAKE_CHANNEL}`);
      await listening.query("listen control_changed");
      const now = new Date("2031-05-06T07:08:09.000Z");
      await noteWorkspaceActive(deployment.control, globex.id, now);
      await vi.waitFor(() => expect(heard).toEqual([globex.id]), WAIT);
      expect((await findWorkspaceRow(deployment.control, { id: globex.id }))?.lastActiveAt).toEqual(
        now,
      );
      // Not a change of the registry: no process reads it again for this.
      expect(changed).toEqual([]);
    } finally {
      await listening.end();
    }
  });

  it("answers a name that is no workspace's with nothing of any workspace in it", async () => {
    for (const host of [
      "umbrella.console.example.com",
      "console.example.com",
      "example.com",
      `127.0.0.1:${serving.port}`,
      "acme.console.example.com.evil.example",
    ]) {
      const answered = await serving.ask(host, REST_ROUTES.me, { headers: bearer(ada) });
      expect(answered.status, host).toBe(404);
      expect(answered.json()).toEqual(NOTHING);
      for (const word of ["acme", "globex", "initech", "cw_"]) {
        expect(`${answered.text}${JSON.stringify(answered.headers)}`).not.toContain(word);
      }
    }
  });

  it("is not moved by a header a stranger sends: two hosts, a forwarded host, none at all", async () => {
    // A forwarded host is noise.
    const forwarded = await serving.ask(hostOf("acme"), REST_ROUTES.me, {
      headers: { ...bearer(ada), "x-forwarded-host": hostOf("globex") },
    });
    expect(meOf(forwarded)).toMatchObject({
      workspace: { name: "acme" },
      person: { login: "ada" },
    });
    const other = await serving.ask(hostOf("globex"), REST_ROUTES.me, {
      headers: { ...bearer(ada), "x-forwarded-host": hostOf("acme") },
    });
    expect(meOf(other)).toMatchObject({ workspace: { name: "globex" }, person: null });

    // Two Host headers name nothing; no answer comes from either workspace.
    const two = await serving.raw(
      `GET ${REST_ROUTES.me} HTTP/1.1\r\nHost: ${hostOf("acme")}\r\nHost: ${hostOf("globex")}\r\nAuthorization: Bearer ${ada}\r\nConnection: close\r\n\r\n`,
    );
    expect(two).toMatch(/^HTTP\/1\.1 4\d\d /);
    expect(two).not.toContain('"workspace"');
    const joined = await serving.raw(
      `GET ${REST_ROUTES.me} HTTP/1.1\r\nHost: ${hostOf("acme")}, ${hostOf("globex")}\r\nConnection: close\r\n\r\n`,
    );
    expect(joined).toMatch(/^HTTP\/1\.1 4\d\d /);
    expect(joined).not.toContain('"workspace"');

    // None at all: the address it was sent to names no workspace.
    const none = await serving.raw(`GET ${REST_ROUTES.me} HTTP/1.0\r\n\r\n`);
    expect(none).toMatch(/^HTTP\/1\.[01] 4\d\d /);
    expect(none).not.toContain('"workspace"');
  });

  it("answers the probes of the process at every name, without waking a workspace", async () => {
    const before = serving.lines.length;
    for (const host of [
      `127.0.0.1:${serving.port}`,
      hostOf("acme"),
      "umbrella.console.example.com",
    ]) {
      const health = await serving.ask(host, "/healthz");
      expect([health.status, health.json()]).toEqual([200, { status: "ok" }]);
      const ready = await serving.ask(host, "/readyz");
      expect([ready.status, ready.json()]).toEqual([200, { status: "ready" }]);
    }
    expect(serving.lines.slice(before).filter((line) => "workspace" in line)).toEqual([]);
  });

  it("lets a suspended workspace be read, and takes no change in it", async () => {
    // A stream held from before, as a runner holds the one its signals come on.
    const held = await serving.open(hostOf("acme"), REST_ROUTES.changes, {
      headers: bearer(ada),
    });
    expect(held.status).toBe(200);
    await setWorkspaceState(deployment.control, acme.id, "suspended");
    // It is let go: nothing that was open before is handed anything after.
    await held.ended;
    const write = () =>
      serving.ask(hostOf("acme"), REST_ROUTES.projects, {
        method: "POST",
        headers: { ...bearer(ada), "content-type": "application/json" },
        body: JSON.stringify({ key: "lab", name: "Laboratory" }),
      });
    // The registry is told with the change's commit, and heard a moment after: a write that asks
    // for nothing says when.
    const probe = () => serving.ask(hostOf("acme"), "/api/v1/nothing-here", { method: "POST" });
    await vi.waitFor(async () => expect((await probe()).status).toBe(403), WAIT);
    expect((await write()).json()).toEqual({
      error: {
        code: "workspace.suspended",
        message: "This workspace is suspended: it can be read, and nothing in it can be changed.",
      },
    });
    const read = await serving.ask(hostOf("acme"), REST_ROUTES.projects, { headers: bearer(ada) });
    expect(read.status).toBe(200);
    expect(read.text).toContain("Operations");
    expect(read.text).not.toContain("Laboratory");
    // No agent is woken: a runner's stream of signals is refused before it reaches the board.
    const signals = await serving.ask(hostOf("acme"), `${REST_ROUTES.agents}/me/signals/stream`, {
      headers: bearer(ada),
    });
    expect(signals.status).toBe(403);
    // The others are as they were.
    expect((await serving.ask(hostOf("globex"), REST_ROUTES.me)).status).toBe(200);

    await setWorkspaceState(deployment.control, acme.id, "active");
    await vi.waitFor(async () => expect((await probe()).status).not.toBe(403), WAIT);
    expect((await write()).status).toBe(201);
    // Suspended and back, its unit was built again each time, the one before it closed.
    await vi.waitFor(
      () => expect(said(serving.lines, acme.id, "a workspace's unit is closed")).toBe(2),
      WAIT,
    );
    expect(said(serving.lines, acme.id, "a workspace's unit is built")).toBe(3);
  });

  it("ends what is in flight in a workspace that is taken away, and serves it to nobody", async () => {
    const stream = await serving.open(hostOf("acme"), REST_ROUTES.changes, {
      headers: bearer(ada),
    });
    expect(stream.status).toBe(200);
    await setWorkspaceState(deployment.control, acme.id, "deleting");
    // The stream is let go, not cut: the unit closes once it has ended.
    await stream.ended;
    await vi.waitFor(
      async () => expect((await serving.ask(hostOf("acme"), REST_ROUTES.me)).status).toBe(404),
      WAIT,
    );
    expect(
      (await serving.ask(hostOf("acme"), REST_ROUTES.me, { headers: bearer(ada) })).json(),
    ).toEqual(NOTHING);
    await vi.waitFor(async () => expect(await sessionsAt(acme.databaseName)).toEqual([]), WAIT);
    expect(said(serving.lines, acme.id, "a workspace's unit is closed")).toBe(3);
    // Globex never noticed.
    expect((await serving.ask(hostOf("globex"), REST_ROUTES.me)).status).toBe(200);

    await setWorkspaceState(deployment.control, acme.id, "active");
    await vi.waitFor(
      async () =>
        expect(
          (await serving.ask(hostOf("acme"), REST_ROUTES.me, { headers: bearer(ada) })).status,
        ).toBe(200),
      WAIT,
    );
    expect(said(serving.lines, acme.id, "a workspace's unit is built")).toBe(4);
  });

  it("closes the unit of a workspace nobody asked anything of for long enough", async () => {
    expect((await serving.ask(hostOf("globex"), REST_ROUTES.me)).status).toBe(200);
    expect((await sessionsAt(globex.databaseName)).length).toBeGreaterThan(0);
    // A stream held open keeps its workspace awake, however long.
    const stream = await serving.open(hostOf("acme"), REST_ROUTES.changes, {
      headers: bearer(ada),
    });
    await asleep(globex);
    expect((await sessionsAt(acme.databaseName)).length).toBeGreaterThan(0);
    expect(said(serving.lines, acme.id, "a workspace's unit is closed")).toBe(3);
    // Asked again, Globex is built again.
    expect(meOf(await serving.ask(hostOf("globex"), REST_ROUTES.me)).workspace.name).toBe("globex");
    // Once the stream is let go, Acme sleeps too.
    stream.close();
    await stream.ended;
    await asleep(acme);
  });

  it("refuses a workspace whose database is behind this build's schema, and that one alone", async () => {
    // Initech is asleep by now; its last migration is taken back.
    await vi.waitFor(async () => expect(await sessionsAt(initech.databaseName)).toEqual([]), WAIT);
    const board = new Client({
      connectionString: deployment.adminUrlOf(initech.databaseName),
      application_name: "console-test",
    });
    await board.connect();
    try {
      const { rows } = await board.query<{ id: number; hash: string; created_at: string }>(
        "delete from drizzle.__drizzle_migrations where created_at = (select max(created_at) from drizzle.__drizzle_migrations) returning id, hash, created_at",
      );
      const [last] = rows;
      if (last === undefined) {
        throw new Error("the workspace's database keeps no migration");
      }
      const refused = await refusedFor(initech, BEHIND);
      expect(refused.json()).toEqual(UNAVAILABLE);
      expect(Number(refused.headers["retry-after"])).toBeGreaterThan(0);
      // Nothing of a unit that was not built is left at its database.
      await vi.waitFor(
        async () => expect(await sessionsAt(initech.databaseName)).toEqual([]),
        WAIT,
      );
      // Asked again at once, it is refused without another try.
      expect((await serving.ask(hostOf("initech"), REST_ROUTES.me)).status).toBe(503);
      expect(said(serving.lines, initech.id, BEHIND)).toBe(1);
      // The others are served as before.
      expect((await serving.ask(hostOf("globex"), REST_ROUTES.me)).status).toBe(200);

      // Brought to the build's schema, it is served once the refusal is no longer believed.
      await board.query(
        "insert into drizzle.__drizzle_migrations (id, hash, created_at) values ($1, $2, $3)",
        [last.id, last.hash, last.created_at],
      );
      at += 10_001;
      expect(meOf(await serving.ask(hostOf("initech"), REST_ROUTES.me)).workspace.name).toBe(
        "initech",
      );
    } finally {
      await board.end();
    }
  });

  it("refuses a workspace whose role reaches what is not its own, and says why in its log alone", async () => {
    await asleep(initech);
    const name = (identifier: string): string => deployment.admin.escapeIdentifier(identifier);
    const literal = (text: string): string => deployment.admin.escapeLiteral(text);
    const between = `console_test_${deployment.run}_between`;
    deployment.dropLater("role", between);
    const breaches: [string, string, string][] = [
      [
        `grant connect on database ${name(deployment.controlDatabase)} to ${name(initech.databaseName)}`,
        `revoke connect on database ${name(deployment.controlDatabase)} from ${name(initech.databaseName)}`,
        "its role may connect to the control database",
      ],
      [
        `alter database ${name(initech.databaseName)} owner to ${name(initech.databaseName)}`,
        `alter database ${name(initech.databaseName)} owner to ${name(deployment.controlRole)}; grant connect, create, temporary on database ${name(initech.databaseName)} to ${name(initech.databaseName)}`,
        "its database belongs to its own role, which may let anyone in",
      ],
      [
        `grant connect on database ${name(initech.databaseName)} to ${name(initech.databaseName)} with grant option`,
        `revoke grant option for connect on database ${name(initech.databaseName)} from ${name(initech.databaseName)}`,
        "its database may be opened to others by its own role",
      ],
      [
        `grant connect on database ${name(initech.databaseName)} to ${name(globex.databaseName)}`,
        `revoke connect on database ${name(initech.databaseName)} from ${name(globex.databaseName)}`,
        "1 other roles are let into its database",
      ],
      [
        `grant connect on database ${name(initech.databaseName)} to public`,
        `revoke connect on database ${name(initech.databaseName)} from public`,
        "its database is open to every role of the server",
      ],
      [
        `grant ${name(globex.databaseName)} to ${name(initech.databaseName)}`,
        `revoke ${name(globex.databaseName)} from ${name(initech.databaseName)}`,
        "its role is a member of 1 roles that hold more than it may",
      ],
      [
        // By way of a role between them, which holds nothing else and is no workspace's.
        `create role ${name(between)}; grant ${name(globex.databaseName)} to ${name(between)}; grant ${name(between)} to ${name(initech.databaseName)}`,
        `drop role ${name(between)}`,
        "its role is a member of 1 roles that hold more than it may",
      ],
      [
        // What a role it is a member of may do, it may once it becomes that role.
        `create role ${name(between)} createdb; grant ${name(between)} to ${name(initech.databaseName)}`,
        `drop role ${name(between)}`,
        "its role is a member of 1 roles that hold more than it may",
      ],
      [
        // One of the server's own, which reads every table of every database it may enter.
        `grant pg_read_all_data to ${name(initech.databaseName)}`,
        `revoke pg_read_all_data from ${name(initech.databaseName)}`,
        "its role is a member of 1 roles that hold more than it may",
      ],
      [
        // As a restored database comes back: no right on it is written down, and the server's own apply.
        `update pg_database set datacl = null where datname = ${literal(initech.databaseName)}`,
        `revoke all on database ${name(initech.databaseName)} from public; grant connect, create, temporary on database ${name(initech.databaseName)} to ${name(initech.databaseName)}`,
        "its database is open to every role of the server",
      ],
      [
        `alter role ${name(initech.databaseName)} createdb`,
        `alter role ${name(initech.databaseName)} nocreatedb`,
        "its role may make databases",
      ],
      [
        `alter role ${name(initech.databaseName)} createrole`,
        `alter role ${name(initech.databaseName)} nocreaterole`,
        "its role may make roles",
      ],
      [
        // One that holds what its role holds, though it may not become it: it is let in as that
        // role is.
        `grant ${name(initech.databaseName)} to ${name(globex.databaseName)} with inherit true, set false`,
        `revoke ${name(initech.databaseName)} from ${name(globex.databaseName)}`,
        "1 other roles may act as its role",
      ],
      [
        // One that may only give its role away gives it to itself with one statement.
        `grant ${name(initech.databaseName)} to ${name(globex.databaseName)} with admin true, inherit false, set false`,
        `revoke ${name(initech.databaseName)} from ${name(globex.databaseName)}`,
        "1 other roles may act as its role",
      ],
    ];
    for (const [breach, mend, amiss] of breaches) {
      const before = serving.lines.length;
      await deployment.admin.query(breach);
      try {
        const refused = await refusedFor(initech, NOT_HELD_APART);
        // The answer says nothing of why.
        expect(refused.json()).toEqual(UNAVAILABLE);
        expect(
          serving.lines
            .slice(before)
            .filter((line) => line.workspace === initech.id && line.msg === NOT_HELD_APART),
          breach,
        ).toMatchObject([{ level: 50, amiss: expect.arrayContaining([amiss]) as unknown }]);
        await vi.waitFor(
          async () => expect(await sessionsAt(initech.databaseName)).toEqual([]),
          WAIT,
        );
      } finally {
        await deployment.admin.query(mend);
      }
      at += 10_001;
    }
    // Held apart again, it is served again; the others were served throughout.
    expect((await serving.ask(hostOf("initech"), REST_ROUTES.me)).status).toBe(200);
    expect((await serving.ask(hostOf("globex"), REST_ROUTES.me)).status).toBe(200);
  });

  it("goes on serving every workspace beside one whose making stopped", async () => {
    // What a making leaves that stopped between its first statement at the server and the next:
    // a row that says so, and a database that takes no connection, with the rights PostgreSQL
    // makes every database with.
    const half = `cw_${randomBytes(8).toString("hex")}`;
    deployment.dropLater("database", half);
    const id = await newWorkspaceId(deployment.control);
    expect(
      await insertWorkspaceRow(deployment.control, {
        id,
        slug: "hooli",
        name: "Hooli",
        host: hostOf("hooli"),
        databaseName: half,
        databasePasswordSealed: acme.databasePasswordSealed ?? "",
        secretSealed: acme.secretSealed,
        blobPrefix: `w/${id}/`,
        now: new Date(),
      }),
    ).toBe("inserted");
    await deployment.admin.query(
      `create database ${deployment.admin.escapeIdentifier(half)} template template0 allow_connections false`,
    );
    // The process has the row, so that its database is among those it asks about.
    await vi.waitFor(
      async () => expect((await serving.ask(hostOf("hooli"), REST_ROUTES.me)).status).toBe(404),
      WAIT,
    );
    await asleep(acme);
    await asleep(initech);
    const before = serving.lines.length;
    for (const slug of ["acme", "initech"]) {
      const asked = await serving.ask(hostOf(slug), REST_ROUTES.me);
      expect([slug, asked.status]).toEqual([slug, 200]);
    }
    expect(serving.lines.slice(before).filter((line) => line.level === 50)).toEqual([]);
  });

  it("refuses the workspace whose database lets others in, and that one alone: the others are served, and it is named", async () => {
    const name = (identifier: string): string => deployment.admin.escapeIdentifier(identifier);
    const open = `connect on database ${name(globex.databaseName)}`;
    for (const whom of ["public", name(acme.databaseName)]) {
      // One in use when it is opened, and two that sleep: what is served from before says nothing.
      expect((await serving.ask(hostOf("globex"), REST_ROUTES.me)).status).toBe(200);
      await asleep(acme);
      await asleep(initech);
      expect((await serving.ask(hostOf("globex"), REST_ROUTES.me)).status).toBe(200);
      const before = serving.lines.length;
      await deployment.admin.query(`grant ${open} to ${whom}`);
      try {
        for (const slug of ["acme", "initech"]) {
          const asked = await serving.ask(hostOf(slug), REST_ROUTES.me);
          expect([whom, slug, asked.status]).toEqual([whom, slug, 200]);
        }
        // Found open by another's reading, it is let go of, though it was in use, and refused.
        await refusedFor(globex, NOT_HELD_APART);
        const lines = serving.lines.slice(before).filter((line) => line.level === 50);
        // Named once however many units were built beside it, by the name that says nothing.
        expect(
          lines.filter((line) => line.workspace === undefined).map((line) => line.databases),
        ).toEqual([[globex.databaseName]]);
        expect(
          lines.filter((line) => line.msg === NOT_HELD_APART).map((line) => line.workspace),
        ).toEqual([globex.id]);
      } finally {
        await deployment.admin.query(`revoke ${open} from ${whom}`);
      }
      // Closed again, it is served once the refusal is no longer believed; and a breach made
      // later is said again, the time between two sayings having passed.
      at += 3_600_000;
      expect((await serving.ask(hostOf("globex"), REST_ROUTES.me)).status).toBe(200);
    }
  });

  it("is not stopped by what another database lets in, a workspace's or nobody's", async () => {
    // Its role let in at another workspace's database is a breach of that one, which is refused
    // for it: one bad grant stops one workspace, never every other. And a database of another
    // deployment's at the same server, or one somebody left there, is nothing to either.
    await asleep(initech);
    await asleep(globex);
    const name = (identifier: string): string => deployment.admin.escapeIdentifier(identifier);
    const stranger = name(`cw_${randomBytes(8).toString("hex")}`);
    await deployment.admin.query(`create database ${stranger} template template0`);
    await deployment.admin.query(
      `grant connect on database ${name(globex.databaseName)} to ${name(initech.databaseName)}`,
    );
    try {
      const built = said(serving.lines, initech.id, "a workspace's unit is built");
      expect((await serving.ask(hostOf("initech"), REST_ROUTES.me)).status).toBe(200);
      expect(said(serving.lines, initech.id, "a workspace's unit is built")).toBe(built + 1);
      const before = serving.lines.length;
      await refusedFor(globex, NOT_HELD_APART);
      expect(
        serving.lines
          .slice(before)
          .filter((line) => line.workspace === globex.id && line.msg === NOT_HELD_APART),
      ).toMatchObject([{ level: 50, amiss: ["1 other roles are let into its database"] }]);
    } finally {
      await deployment.admin.query(
        `revoke connect on database ${name(globex.databaseName)} from ${name(initech.databaseName)}`,
      );
      await deployment.admin.query(`drop database ${stranger}`);
    }
    at += 10_001;
    expect((await serving.ask(hostOf("globex"), REST_ROUTES.me)).status).toBe(200);
  });

  it("goes on serving who is signed in while the control database is away", async () => {
    expect(
      (await serving.ask(hostOf("acme"), REST_ROUTES.me, { headers: bearer(ada) })).status,
    ).toBe(200);
    const role = deployment.admin.escapeIdentifier(deployment.controlRole);
    const before = serving.lines.length;
    await deployment.admin.query(`alter role ${role} nologin`);
    try {
      await deployment.admin.query(
        "select pg_terminate_backend(pid) from pg_stat_activity where usename = $1",
        [deployment.controlRole],
      );
      // The process has noticed: the connection it listens to the registry on is gone.
      await vi.waitFor(
        () =>
          expect(
            serving.lines
              .slice(before)
              .some((line) =>
                /listener (lost its connection|could not connect)/.test(String(line.msg)),
              ),
          ).toBe(true),
        WAIT,
      );
      // A workspace that is awake, and one that was asleep, are served from what is in memory.
      await asleep(globex);
      const signedIn = await serving.ask(hostOf("acme"), REST_ROUTES.me, { headers: bearer(ada) });
      expect(meOf(signedIn)).toMatchObject({
        workspace: { name: "acme" },
        person: { login: "ada" },
      });
      expect(meOf(await serving.ask(hostOf("globex"), REST_ROUTES.me)).workspace.name).toBe(
        "globex",
      );
      // The process stays in service.
      expect((await serving.ask("probe", "/readyz")).status).toBe(200);
      // A name it does not know is nobody's, as before.
      expect((await serving.ask("umbrella.console.example.com", REST_ROUTES.me)).status).toBe(404);
    } finally {
      await deployment.admin.query(`alter role ${role} login`);
    }
    // And it hears of a change again once the control database is back.
    await vi.waitFor(async () => {
      await setWorkspaceState(deployment.control, globex.id, "suspended");
      const refused = await serving.ask(hostOf("globex"), REST_ROUTES.projects, { method: "POST" });
      expect(refused.status).toBe(403);
    }, WAIT);
    await setWorkspaceState(deployment.control, globex.id, "active");
  });

  it("leaves no session at any database once it has shut down", async () => {
    for (const slug of ["acme", "globex", "initech"]) {
      await vi.waitFor(
        async () => expect((await serving.ask(hostOf(slug), REST_ROUTES.me)).status).toBe(200),
        WAIT,
      );
    }
    const stream = await serving.open(hostOf("acme"), REST_ROUTES.changes, {
      headers: bearer(ada),
    });
    // A probe whose asking is under way when the signal comes is told that the process ends.
    const probe = connect({ host: "127.0.0.1", port: serving.port });
    let told = "";
    probe.on("data", (chunk: Buffer) => {
      told += chunk.toString("utf8");
    });
    probe.on("error", () => undefined);
    probe.write("GET /readyz HTTP/1.1\r\nHost: probe\r\n");
    expect((await serving.ask("probe", "/readyz")).status).toBe(200);
    const stopped = serving.stop();
    await vi.waitFor(
      () => expect(serving.lines.map((line) => line.msg)).toContain("shutting down"),
      WAIT,
    );
    probe.write("Connection: close\r\n\r\n");
    await vi.waitFor(() => expect(told).toContain("shutting_down"), WAIT);
    expect(told).toMatch(/^HTTP\/1\.1 503 /);
    probe.destroy();
    await stopped;
    await stream.ended;
    // The stream was let go as the end began, and not cut once the grace was over.
    expect(serving.lines.map((line) => line.msg)).not.toContain(
      "grace period over; closing open connections",
    );
    // The process has closed them all; the server takes each off its list a moment later.
    await vi.waitFor(async () => {
      for (const row of [acme, globex, initech]) {
        expect(await sessionsAt(row.databaseName), row.slug).toEqual([]);
      }
      expect(await controlSessions()).toEqual([]);
    }, WAIT);
    expect(serving.lines.at(-1)).toMatchObject({ msg: "shutdown complete" });
    // Stopped twice is stopped once.
    await serving.stop();
  });
});

describe("a workspace held to what it may take of the process (ADR-0366)", () => {
  it("is refused by its own set's figures and keeps no other waiting, until its set changes", async () => {
    // Five points at once for the one who asks, and one more a minute: what is refused stays
    // refused while the test runs.
    const five = { pointsPerMinute: 1, burst: 5, atOnce: 50, busyMsPerMinute: 300_000 };
    const whole = { pointsPerMinute: 2, burst: 10, atOnce: 100, busyMsPerMinute: 600_000 };
    // Named before anybody asks: a process that serves already hears of it at its next look alone.
    await setWorkspaceLimits(deployment.control, acme.id, { limitSet: "small" });
    const held = await serveWorkspaces(
      deployment.configWith({
        ...here,
        WORKSPACE_LIMIT_SETS: JSON.stringify({
          small: { protect: { ...whole, member: five } },
        }),
      }),
      { registry: { refreshEveryMs: 200 } },
    );
    const asked = async (slug: string, times: number): Promise<number[]> => {
      const statuses: number[] = [];
      for (let n = 0; n < times; n += 1) {
        const answered = await held.ask(hostOf(slug), REST_ROUTES.me, { headers: bearer(ada) });
        statuses.push(answered.status);
      }
      return statuses;
    };
    try {
      await vi.waitFor(
        async () => expect((await held.ask("probe", "/readyz")).status).toBe(200),
        WAIT,
      );
      expect(await asked("acme", 7)).toEqual([200, 200, 200, 200, 200, 429, 429]);
      const refused = await held.ask(hostOf("acme"), REST_ROUTES.me, { headers: bearer(ada) });
      expect(refused.json()).toMatchObject({ error: { code: "request.limited" } });
      expect(refused.headers["retry-after"]).toMatch(/^[0-9]+$/);
      // Globex is in no set, and the deployment names no `default`: nothing of it is counted.
      expect(await asked("globex", 20)).toEqual(Array(20).fill(200));
      // Taken out of the set, it is served by a unit built from the row as it now is.
      await setWorkspaceLimits(deployment.control, acme.id, { limitSet: null });
      await vi.waitFor(async () => expect(await asked("acme", 1)).toEqual([200]), WAIT);
      expect(await asked("acme", 20)).toEqual(Array(20).fill(200));
    } finally {
      await setWorkspaceLimits(deployment.control, acme.id, { limitSet: null });
      await held.stop();
    }
  });
});

describe("a process that keeps as many workspaces as it may", () => {
  it("closes the one unused the longest for another", async () => {
    const crowded = await serveWorkspaces(
      deployment.configWith({ ...here, WORKSPACES_AWAKE_AT_MOST: "1" }),
    );
    try {
      await vi.waitFor(
        async () => expect((await crowded.ask("probe", "/readyz")).status).toBe(200),
        WAIT,
      );
      expect(meOf(await crowded.ask(hostOf("acme"), REST_ROUTES.me)).workspace.name).toBe("acme");
      expect(meOf(await crowded.ask(hostOf("globex"), REST_ROUTES.me)).workspace.name).toBe(
        "globex",
      );
      await vi.waitFor(async () => expect(await sessionsAt(acme.databaseName)).toEqual([]), WAIT);
      expect((await sessionsAt(globex.databaseName)).length).toBeGreaterThan(0);
      // And back: each is served, one at a time.
      expect(meOf(await crowded.ask(hostOf("acme"), REST_ROUTES.me)).workspace.name).toBe("acme");
      await vi.waitFor(async () => expect(await sessionsAt(globex.databaseName)).toEqual([]), WAIT);
    } finally {
      await crowded.stop();
    }
  });
});

describe("behind a proxy the deployment trusts", () => {
  it("serves the host in Host, and is moved by no header the proxy passes on", async () => {
    const behind = await serveWorkspaces(
      deployment.configWith({ ...here, TRUSTED_PROXIES: "127.0.0.1/32" }),
    );
    try {
      await vi.waitFor(
        async () => expect((await behind.ask("probe", "/readyz")).status).toBe(200),
        WAIT,
      );
      // What a client writes and the proxy passes on: the workspace is the one asked for, and
      // what a rule of the proxy's own holds by name is held.
      for (const passedOn of [hostOf("globex"), `${hostOf("globex")}, ${hostOf("acme")}`, ""]) {
        const crossed = await behind.ask(hostOf("acme"), REST_ROUTES.me, {
          headers: { ...bearer(ada), "x-forwarded-host": passedOn },
        });
        expect(meOf(crossed), passedOn).toMatchObject({
          workspace: { name: "acme" },
          person: { login: "ada" },
        });
      }
      // A proxy that sends a name of its own in Host is answered as nobody, whatever else it says.
      const renamed = await behind.ask("upstream.internal", REST_ROUTES.me, {
        headers: { "x-forwarded-host": hostOf("globex") },
      });
      expect([renamed.status, renamed.json()]).toEqual([404, NOTHING]);
    } finally {
      await behind.stop();
    }
  });
});

describe("a process started before the control database is ready", () => {
  it("answers its probes, serves no workspace, and is ready once migrate has run", async () => {
    const early = await serveWorkspaces(unmigrated.configWith(here), { openAgainAfterMs: 100 });
    try {
      expect((await early.ask("probe", "/healthz")).status).toBe(200);
      await vi.waitFor(async () => {
        const unready = await early.ask("probe", "/readyz");
        expect([unready.status, unready.json()]).toEqual([
          503,
          { status: "control_schema_behind" },
        ]);
      }, WAIT);
      // It cannot say yet whose a name is: every one is unavailable, none is nobody's.
      const asked = await early.ask(hostOf("acme"), REST_ROUTES.me);
      expect([asked.status, asked.json()]).toEqual([503, UNAVAILABLE]);
      expect(Number(asked.headers["retry-after"])).toBeGreaterThan(0);
      expect(early.lines.filter((line) => line.level === 40)).toMatchObject([
        {
          msg: "the control database does not answer, or is behind this build's schema: no workspace is served until migrate has run over it",
        },
      ]);

      await runControlMigrate(unmigrated.config, pino({ level: "silent" }));
      await vi.waitFor(
        async () => expect((await early.ask("probe", "/readyz")).status).toBe(200),
        WAIT,
      );
      expect((await early.ask(hostOf("acme"), REST_ROUTES.me)).status).toBe(404);
    } finally {
      await early.stop();
    }
  });
});

describe("a process that is told to end while it reads which workspaces there are", () => {
  it("closes what it read, and leaves no session at the control database", async () => {
    const holding = new Client({
      connectionString: deployment.adminUrlOf(deployment.controlDatabase),
      application_name: "console-test",
    });
    await holding.connect();
    try {
      await holding.query("begin");
      await holding.query("lock table workspaces in access exclusive mode");
      const early = await serveWorkspaces(deployment.configWith(here), { openAgainAfterMs: 50 });
      await vi.waitFor(async () => {
        const { rows } = await deployment.admin.query(
          "select 1 from pg_stat_activity where datname = $1 and application_name = 'console-api' and wait_event_type = 'Lock'",
          [deployment.controlDatabase],
        );
        expect(rows).toHaveLength(1);
      }, WAIT);
      const stopped = early.stop();
      await vi.waitFor(
        () => expect(early.lines.map((line) => line.msg)).toContain("shutting down"),
        WAIT,
      );
      // The reading that waited ends now, and the registry it opens is nobody's.
      await holding.query("rollback");
      await stopped;
      await vi.waitFor(async () => expect(await controlSessions()).toEqual([]), WAIT);
    } finally {
      await holding.end();
    }
  });
});

describe("a process whose port is taken", () => {
  it("ends with the failure, and leaves nothing open behind it", async () => {
    const taken = createServer();
    await new Promise<void>((resolve) => taken.listen(0, "127.0.0.1", resolve));
    try {
      const address = taken.address();
      if (address === null || typeof address === "string") {
        throw new Error("the port was not taken");
      }
      await expect(
        serveWorkspaces(deployment.configWith(here), { port: address.port }),
      ).rejects.toMatchObject({ code: "EADDRINUSE" });
      // What it had opened before it found the port taken is closed: the process can end. The
      // server takes a session off its list a moment after that.
      await vi.waitFor(async () => expect(await controlSessions()).toEqual([]), WAIT);
    } finally {
      await new Promise((resolve) => taken.close(resolve));
    }
  });
});

describe("the api role's own settings", () => {
  it("refuse an origin that is an address", async () => {
    await expect(
      serveWorkspaces(deployment.configWith({ ...here, PUBLIC_URL: "https://203.0.113.7" })),
    ).rejects.toThrow(
      "PUBLIC_URL: with CONTROL_DATABASE_URL it is the deployment's own origin, beside which each workspace has one: a name, never an address in numbers",
    );
  });
});
