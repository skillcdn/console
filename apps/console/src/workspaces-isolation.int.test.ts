import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { agentPath, REST_ROUTES, restWorkspaceUsageSchema } from "@skillcdn/console/api";
import { FRONT_ROUTES } from "@skillcdn/console/front-door/api";
import { is, sql } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import type { Hono } from "hono";
import { Client, DatabaseError } from "pg";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as z from "zod";
import type { Config } from "./config/config.js";
import { createDatabase, type Database, drizzleOf } from "./db/client.js";
import { settleIdentities } from "./db/control/identities.js";
import * as schema from "./db/schema.js";
import { NOT_LOOKED_THROUGH } from "./http/words-held.js";
import { buildWorkerUnit } from "./roles/worker.js";
import { runWorkspaceAdmin } from "./tenancy/admin.js";
import { unitConfigOf } from "./tenancy/units.js";
import { unservedOver } from "./tenancy/unserved.js";
import { startWorkspacesWorker } from "./tenancy/worker.js";
import { bearer, formOf } from "./testing/api.js";
import { pngOf, quarters, type Rgba } from "./testing/picture-pixels.js";
import { BY_HEADER, type SignIn } from "./testing/ways-in.js";
import { listenToBodies } from "./testing/workspace-bodies.js";
import { atWorkspace, plantFor } from "./testing/workspace-jobs.js";
import { accountOf, operatorAt, signedInTo, visitorAt } from "./testing/workspace-people.js";
import {
  type Asker,
  type Asking,
  askingFor,
  BY_QUERY,
  CHANGES,
  carriedBy,
  GIVEN,
  isServed,
  namingOf,
  OF_A_PLUGIN,
  paramsOf,
  type Route,
  routesOf,
  shortly,
  standsFor,
} from "./testing/workspace-routes.js";
import {
  formBody,
  inProject,
  NOBODYS,
  type Refs,
  type Seeded,
  seedWorkspace,
  sha256Of,
} from "./testing/workspace-seed.js";
import { workspacesOf } from "./testing/workspaces.js";
import { type Answered, type Serving, serveWorkspaces } from "./testing/workspaces-api.js";

// The wall between two workspaces of a deployment, knocked at from every side (ADR-0371). Two
// workspaces are seeded alike over real databases, the same people at the same provider and the
// same names in both, and every route the process registers is asked for the other's: the routes
// are taken from the routers as they are made and not from a list, so a new one is asked before
// anybody thinks of it, and one this file cannot ask fails here with what to add.

/** Every app the process makes, the units' and the front door's, as each is made. */
const apps = vi.hoisted(() => [] as unknown[]);
vi.mock("hono", async (original) => {
  const real = await original<typeof import("hono")>();
  class Recorded extends real.Hono {
    constructor(...given: ConstructorParameters<typeof real.Hono>) {
      super(...given);
      apps.push(this);
    }
  }
  return { ...real, Hono: Recorded };
});

// The thread that draws previews is compiled: the process of these tests names the built one.
vi.mock("./previews/previews.js", async (original) => ({
  ...(await original<typeof import("./previews/previews.js")>()),
  PREVIEW_WORKER: new URL("../dist/previews/preview-worker.js", import.meta.url),
}));

// The packs of the machine, which every workspace of a deployment may read: one that is nobody's
// own and read by both, and one named by a project of each, in the words of that workspace.
const PACKS = mkdtempSync(join(tmpdir(), "console-packs-"));
for (const [owner, word] of [
  ["common", "everybody"],
  ["acme", "acmemark"],
  ["globex", "globexmark"],
] as const) {
  const pack = join(PACKS, owner, "skills");
  mkdirSync(join(pack, "review"), { recursive: true });
  mkdirSync(join(pack, "docs"));
  for (const [path, lines] of [
    [
      "SKILLCDN.md",
      ["---", `name: ${word}`, "description: Skills.", "documents:", "  - docs", "---", "Be kind."],
    ],
    [
      "review/SKILL.md",
      ["---", "name: review", `description: Reviews for ${word}.`, "---", "Read the diff."],
    ],
    [
      "docs/how.md",
      ["# How", "", "```sh", `ls ${word}`, "```", "", "| Who |", "| --- |", `| ${word} |`],
    ],
  ] as const) {
    writeFileSync(join(pack, path), `${lines.join("\n")}\n`);
  }
}
afterAll(() => rmSync(PACKS, { recursive: true, force: true }));

/** How long what follows by itself is waited for: a change told, a unit built again. */
const WAIT = { timeout: 60_000, interval: 25 } as const;
/**
 * How long the seed, or a knock at every route, may take. It ends no request that hangs, which
 * has a bound of its own below: thousands are asked, a few seconds' work on a machine at rest
 * and many times that beside every other test file.
 */
const KNOCKING_MS = 900_000;
/** How long a handle of this file's own waits to be let in: a pool's five seconds are a page's patience, and no test's. */
const LET_IN_MS = 60_000;

const deployment = workspacesOf(process.env.TEST_DATABASE_URL, ["acme", "globex"], {
  environment: {
    SKILLS_DIR: PACKS,
    SKILLS_ADDRESS: "/local/common/skills",
    // Nothing of a test asks a deployment for a pack: a port nobody listens on.
    SKILLCDN_URL: "http://127.0.0.1:9",
    LOG_LEVEL: "info",
    // Every request below comes from a proxy the deployment trusts: its word is taken on who the
    // client is, and never on which workspace is asked.
    TRUSTED_PROXIES: "127.0.0.1/32",
    // As many as ask at once below: a request that waits for one of them longer than a pool
    // lets it is answered `500`, on a machine that is loaded.
    WORKSPACE_POOL_MAX: "10",
  },
});

let serving: Serving;
/** The one who asks, and the one whose things are asked for. */
let acme: Seeded;
let globex: Seeded;
/** The handle acme's unit has: made from the same configuration, and nothing beside it. */
let handle: Database;
let settings: Config;

beforeAll(async () => {
  serving = await serveWorkspaces(deployment.config);
  await vi.waitFor(async () => expect((await serving.ask("probe", "/readyz")).status).toBe(200), {
    timeout: 60_000,
    interval: 50,
  });
  const [one, other] = deployment.workspaces;
  if (one === undefined || other === undefined) {
    throw new Error("the deployment was made with no two workspaces");
  }
  [acme, globex] = await Promise.all([
    seedWorkspace(deployment, serving, one),
    seedWorkspace(deployment, serving, other),
  ]);
  const read = unitConfigOf(deployment.config, acme.row);
  if (read === undefined) {
    throw new Error("what the control database keeps sealed of acme did not open");
  }
  settings = read;
  handle = createDatabase({
    connectionString: settings.database.url,
    maxConnections: 2,
    connectTimeoutMs: LET_IN_MS,
  });
}, KNOCKING_MS);
afterAll(async () => {
  await handle?.close();
  await serving?.stop();
});

/** The routes of a unit, and of the front door, as the process made them. */
function registered(): { readonly unit: readonly Route[]; readonly door: readonly Route[] } {
  const each = (apps as Hono[]).map(routesOf);
  const units = each.filter((routes) => routes.length > 50);
  // The front door is the one a provider sends people back to: what it answers its operators and
  // whoever has an invitation (ADR-0367, ADR-0368) is made apart and stands in it.
  const door = each.filter(
    (routes) =>
      routes.length <= 50 && routes.some(({ key }) => key === "GET /auth/:provider/callback"),
  );
  expect(units.length, "both workspaces' units were made").toBeGreaterThanOrEqual(2);
  expect(door.length, "the front door was made").toBe(1);
  expect(units[0]?.length).toBeGreaterThan(200);
  return { unit: units[0] ?? [], door: door[0] ?? [] };
}

/** A secret of the same shape that is nobody's: its words kept, and what was drawn drawn again. */
const madeUp = (secret: string): string =>
  secret.replace(/[A-Za-z0-9_-]{43}$/, () => randomBytes(32).toString("base64url"));

/** What an answer says, without what differs between two askings of one thing: when, and the number of the request. */
const sayingOf = (route: Route, { status, headers, text: body }: Answered): string => {
  const { date: _date, "x-request-id": _id, ...said } = headers;
  const saying = JSON.stringify([status, said, body]);
  // What is anyone's to ask for may draw a value anew for each: a sign-in that begins.
  return GIVEN[route.key]?.open === undefined ? saying : saying.replace(/[\w-]{40,}/g, "<drawn>");
};
/**
 * An answer with what was asked for taken out, and with every id, moment and number a success
 * writes anew: two askings that say the same but for the name they were asked with.
 */
const namesTakenOut = (saying: string, asked: string): string =>
  saying
    .replaceAll(asked, "<asked>")
    .replaceAll(encodeURIComponent(asked), "<asked>")
    // How long the body is, which is compared itself: two names need not be as long.
    .replace(/"content-length":"\d+",?/, "")
    .replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, "<id>")
    .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "<at>");
/**
 * Whether two answers, as they are written above, say the same. A stream is let go after a
 * moment, and how much of it had come by then is the machine's word and not the route's: what
 * came of one is the beginning of what came of the other.
 */
const isAlike = (route: Route, one: string, other: string): boolean => {
  if (GIVEN[route.key]?.stream !== true) {
    return one === other;
  }
  const [less = "", more = ""] = [one, other]
    .map((saying) => saying.slice(0, -'"]'.length))
    .sort((a, b) => a.length - b.length);
  return more.startsWith(less);
};
/** Asks many things, a few at a time: more would wait for a connection of the workspace's pool. */
async function each<T>(items: readonly T[], ask: (item: T) => Promise<void>): Promise<void> {
  const waiting = [...items];
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let one = waiting.shift(); one !== undefined; one = waiting.shift()) {
        await ask(one);
      }
    }),
  );
}

/** How long an answer may take before it is said to be none: a stream nobody said is one. */
const ANSWERED_WITHIN_MS = 60_000;
/** How long a stream is listened to. */
const LISTENED_MS = 250;

/** Whether an answer is a pool's that had no connection in its time: the machine's word, and not the route's. */
const outOfTime = ({ status, headers }: Answered): boolean =>
  status === 500 &&
  serving.lines.some(
    ({ requestId, err }) =>
      requestId === headers["x-request-id"] &&
      /timeout exceeded when trying to connect|due to connection timeout|(?:statement|lock|read) timeout|timeout expired/i.test(
        JSON.stringify(err),
      ),
  );

/** What the process logged of a request it could not serve, beside its answer. */
const whyOf = ({ status, headers }: Answered): string =>
  status < 500
    ? ""
    : JSON.stringify(
        serving.lines.find(
          ({ requestId, err }) => err !== undefined && requestId === headers["x-request-id"],
        )?.err ?? "nothing logged",
      ).slice(0, 600);

/** What an answer says, with what the process logged of it where it could not serve: for a failure to be read by. */
const withWhy = (route: Route, answered: Answered): string =>
  `${sayingOf(route, answered)} ${whyOf(answered)}`.trim();

/** Asks, and asks again where the machine was too slow to say anything. */
async function answerTo(...asked: Parameters<typeof answerOnce>): Promise<Answered> {
  for (let tries = 1; ; tries += 1) {
    const answered = await answerOnce(...asked);
    if (tries === 3 || !outOfTime(answered)) {
      return answered;
    }
  }
}

/** Asks, and answers with all that was said: a stream is read for its first words, and let go. */
async function answerOnce(
  host: string,
  route: Route,
  asking: Asking,
  as: Readonly<Record<string, string>>,
): Promise<Answered> {
  const init = { method: asking.method, headers: { ...asking.headers, ...as }, body: asking.body };
  if (GIVEN[route.key]?.stream === true) {
    const stream = await serving.open(host, asking.path, init);
    await Promise.race([
      stream.ended,
      new Promise((done) => {
        setTimeout(done, stream.status < 300 ? LISTENED_MS : ANSWERED_WITHIN_MS).unref();
      }),
    ]);
    stream.close();
    const said = stream.text();
    return {
      status: stream.status,
      headers: stream.headers,
      text: said,
      bytes: Buffer.from(said),
      json: () => JSON.parse(said),
    };
  }
  return await Promise.race([
    serving.ask(host, asking.path, init),
    new Promise<never>((_, refuse) => {
      setTimeout(
        () => refuse(new Error(`${route.key} did not end: a stream is said to be one in GIVEN`)),
        ANSWERED_WITHIN_MS,
      ).unref();
    }),
  ]);
}

/** Asks one thing of every table there is in a database, whatever schema it is in: its name, and what `said` counts of its rows. */
async function ofEveryTable(
  session: Client,
  said: string,
  values: readonly unknown[] = [],
): Promise<{ readonly name: string; readonly said: string }[]> {
  const { rows: tables } = await session.query<{ schema: string; name: string }>(
    `select n.nspname as schema, c.relname as name
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where c.relkind = 'r' and n.nspname not in ('pg_catalog', 'information_schema')
     order by 1, 2`,
  );
  const asked = tables.map(
    ({ schema, name }) =>
      `select ${session.escapeLiteral(`${schema}.${name}`)} as name, (${said})::text as said
       from ${session.escapeIdentifier(schema)}.${session.escapeIdentifier(name)} t`,
  );
  const { rows } = await session.query<{ name: string; said: string }>(asked.join(" union all "), [
    ...values,
  ]);
  return rows;
}

/** What every table of a workspace holds, and how far each of its counters is, as one line each. */
const digestOf = (row: Seeded["row"]): Promise<Record<string, string>> =>
  atWorkspace(deployment, row, async (session) => {
    const held = await ofEveryTable(
      session,
      "count(*) || ' ' || md5(coalesce(string_agg(md5(t::text), '' order by md5(t::text)), ''))",
    );
    const { rows: counters } = await session.query<{ name: string; said: string }>(
      "select schemaname || '.' || sequencename as name, coalesce(last_value::text, 'none') as said from pg_sequences",
    );
    return Object.fromEntries([...held, ...counters].map(({ name, said }) => [name, said]));
  });

/** The same once nothing writes any more: what a request leaves behind its answer, the time a token was last used among it. */
async function restingDigestOf(row: Seeded["row"]): Promise<Record<string, string>> {
  let before = await digestOf(row);
  for (let tries = 0; tries < 20; tries += 1) {
    const after = await digestOf(row);
    if (JSON.stringify(after) === JSON.stringify(before)) {
      return after;
    }
    before = after;
  }
  throw new Error(`the database of ${row.slug} did not come to rest`);
}

/** What no request of these tests brings to the other: its mark, its host, its own id, its project's picture, and the ids of its people. */
const wordsOf = (of: Seeded): string[] => [
  of.mark,
  of.host,
  of.row.id,
  of.icon,
  of.ada.id,
  of.mira.id,
];

/** The tables of a workspace that hold a word of the other's. */
const holdingOf = (row: Seeded["row"], of: Seeded): Promise<string[]> =>
  atWorkspace(deployment, row, async (session) => {
    const words = wordsOf(of).map((word) => `%${word}%`);
    const held = await ofEveryTable(
      session,
      "count(*) filter (where t::text ilike any ($1::text[]))",
      [words],
    );
    return held.filter(({ said }) => said !== "0").map(({ name, said }) => `${name}: ${said}`);
  });

/** What in an answer is another workspace's: its mark, its host, or an id of its own. */
function foreignIn(answered: Answered, of: Seeded): string[] {
  const said = `${JSON.stringify(answered.headers)}\n${answered.text}`;
  return [...wordsOf(of), ...Object.values(of.only)].filter((word) => said.includes(word));
}

/** The one route that writes by being read: who read a secret, a line for each time. */
const NOTES_WHO_READ = "GET /api/v1/agents/me/secrets/:name";
const READS = "public.agent_secret_accesses";
const readsIn = (digest: Readonly<Record<string, string>>): number =>
  Number(digest[READS]?.split(" ")[0]);
const butReads = (digest: Readonly<Record<string, string>>) =>
  Object.fromEntries(Object.entries(digest).filter(([name]) => !name.startsWith(READS)));

const me = REST_ROUTES.me;
/** Has each sign-in of a workspace noted as used, which is done once in a while: what it reads after writes nothing. */
const noted = async (of: Seeded): Promise<void> => {
  for (const asker of ["ada", "mira", "runner"] satisfies Asker[]) {
    const answered = await serving.ask(of.host, me, { headers: carriedBy(of, asker) });
    expect(namedIn(answered.text)[1], asker).toBeDefined();
  }
};
/** Whom an answer of `/me` names, and at which workspace; nothing where it is none. */
const namedIn = (said: string): readonly [string | undefined, string | undefined] => [
  /"workspace":\{[^{}]*?"name":"([^"]+)"/.exec(said)?.[1],
  /"login":"([^"]+)"/.exec(said)?.[1],
];

// --- What is asked.

const ADD =
  "say in GIVEN what the route is asked with, in BY_PLACE what a parameter of its path stands for or in BY_QUERY what one of its query does, and give the seed one of it";

describe("code that leaves out whose a thing is", () => {
  /** Where a session of one role is let in, or the code it is refused with. */
  const entering = async (connectionString: string): Promise<string> => {
    const client = new Client({ connectionString });
    try {
      await client.connect();
      return "let in";
    } catch (error) {
      return error instanceof DatabaseError ? (error.code ?? "") : String(error);
    } finally {
      await client.end().catch(() => undefined);
    }
  };
  /** Acme's own way in, at another database of the server. */
  const at = (database: string): string => {
    const address = new URL(settings.database.url);
    address.pathname = `/${database}`;
    return address.href;
  };

  it("reads its own rows and no other's from every table, with no condition at all", async () => {
    const tables = Object.values(schema).filter((one) => is(one, PgTable));
    expect(tables.length).toBeGreaterThan(50);
    const empty: string[] = [];
    let rows = 0;
    for (const table of tables) {
      const { name, schema: within } = getTableConfig(table);
      const read = await drizzleOf(handle).select().from(table);
      rows += read.length;
      if (read.length === 0) {
        empty.push(within === undefined ? name : `${within}.${name}`);
      }
      const said = JSON.stringify(read);
      for (const word of [globex.mark, globex.host, ...Object.values(globex.only)]) {
        expect(said.includes(word), `${name} answers ${word}`).toBe(false);
      }
    }
    // As many as the seed fills, or nothing would be shown by what they do not answer: the
    // plugins' own are empty with none installed, and so are the locks of `feed_order`.
    expect(tables.length - empty.length, `empty: ${empty.join(", ")}`).toBeGreaterThan(35);
    expect(rows).toBeGreaterThan(100);
  });

  it("is let into no other database of the server by its own sign-in", async () => {
    expect(await entering(settings.database.url)).toBe("let in");
    // `42501`: the database's own refusal, which no query of the console can forget.
    expect(await entering(at(globex.row.databaseName))).toBe("42501");
    expect(await entering(at(deployment.controlDatabase))).toBe("42501");
  });

  it("reaches no other database from within its own", async () => {
    const other = globex.row.databaseName;
    const saying = async (statement: string): Promise<string> => {
      try {
        const { rows } = await drizzleOf(handle).execute(sql.raw(statement));
        return `answered ${JSON.stringify(rows)}`;
      } catch (error) {
        const cause = error instanceof Error && error.cause !== undefined ? error.cause : error;
        return cause instanceof DatabaseError ? (cause.code ?? "") : String(error);
      }
    };
    // Another database's table by its whole name, another role's name taken, a way out of the
    // server's own making, its files and its programs.
    expect(await saying(`select * from ${other}.public.tasks`)).toBe("0A000");
    expect(await saying(`set role ${other}`)).toBe("42501");
    expect(await saying(`set session authorization ${other}`)).toBe("42501");
    expect(await saying("create extension dblink")).toBe("42501");
    expect(await saying("create extension postgres_fdw")).toBe("42501");
    expect(await saying("copy (select 1) to program 'true'")).toBe("42501");
    expect(await saying("select pg_read_file('PG_VERSION')")).toBe("42501");
    expect(await saying(`create role ${other}_too`)).toBe("42501");
    expect(await saying(`grant ${other} to current_user`)).toBe("42501");
    // What the server tells every role of the sessions of the others: not what they ask.
    const seen = await saying(
      `select query, application_name from pg_stat_activity where datname = '${other}'`,
    );
    expect(seen).toMatch(/^answered /);
    expect(seen).not.toMatch(/select (?!.*insufficient)|globex/);
  });

  it("is not served from a database that lets another's role in, nor by a role the control database lets in", async () => {
    // One granted way in is enough, and stops the workspace whose fault it is, not the other.
    const read = unitConfigOf(deployment.config, globex.row);
    const theirs = createDatabase({
      connectionString: read?.database.url ?? "",
      maxConnections: 1,
      connectTimeoutMs: LET_IN_MS,
    });
    const stopped = async (): Promise<readonly (string | undefined)[]> => [
      (await unservedOver(deployment.config, acme.row, handle))?.reason,
      (await unservedOver(deployment.config, globex.row, theirs))?.reason,
    ];
    const name = (identifier: string): string => deployment.admin.escapeIdentifier(identifier);
    const role = name(acme.row.databaseName);
    try {
      expect(await stopped()).toEqual([undefined, undefined]);
      for (const [database, found] of [
        [globex.row.databaseName, [undefined, "separation"]],
        [deployment.controlDatabase, ["separation", undefined]],
      ] as const) {
        await deployment.admin.query(`grant connect on database ${name(database)} to ${role}`);
        try {
          expect(await stopped(), database).toEqual(found);
        } finally {
          await deployment.admin.query(`revoke connect on database ${name(database)} from ${role}`);
        }
      }
      expect(await stopped()).toEqual([undefined, undefined]);
    } finally {
      await theirs.close();
    }
  });
});

describe("two workspaces of one deployment, seeded alike", () => {
  it("are asked at every route the process has, each with arguments of its own", () => {
    const { unit, door } = registered();
    const missing = [...unit, ...door].flatMap((route) => [
      ...paramsOf(route.path)
        .filter(({ name, before }) => standsFor(route, name, before) === undefined)
        .map(({ name }) => `${route.key}: nothing stands for :${name}`),
      ...(CHANGES.has(route.method) &&
      GIVEN[route.key]?.body === undefined &&
      !OF_A_PLUGIN.test(route.path)
        ? [`${route.key}: nothing is said of its body`]
        : []),
      ...(OF_A_PLUGIN.test(route.path) ? [] : route.query)
        .filter((name) => !(name in BY_QUERY))
        .map((name) => `${route.key}: nothing is said of ?${name}`),
    ]);
    expect(missing, ADD).toEqual([]);
    const keys = new Set([...unit, ...door].map((route) => route.key));
    expect(
      Object.keys(GIVEN).filter((key) => !keys.has(key)),
      "given arguments and registered no more: take the line out",
    ).toEqual([]);
    const names = new Set([...unit, ...door].flatMap((route) => route.query));
    expect(
      Object.keys(BY_QUERY).filter((name) => !names.has(name)),
      "said of a query and read by no route any more: take the line out",
    ).toEqual([]);
  });

  it("take no words with a secret in them on any route an agent writes at, and write nothing of them (ADR-0398)", async () => {
    // Shaped as a git host's token, and nobody's: a form is held whoever's agent writes.
    const secret = `${"ghp"}_${"kL5mN8".repeat(6)}`;
    const made = await serving.ask(acme.host, REST_ROUTES.tokens, {
      method: "POST",
      headers: { ...carriedBy(acme, "ada"), "content-type": "application/json" },
      body: JSON.stringify({ name: "a walker" }),
    });
    const token = bearer(z.object({ secret: z.string() }).parse(made.json()).secret);
    await noted(acme);
    await serving.ask(acme.host, me, { headers: token });
    const before = await restingDigestOf(acme.row);
    const taken: string[] = [];
    let asked = 0;
    await each(
      registered().unit.filter(
        (route) =>
          typeof GIVEN[route.key]?.body === "function" &&
          !Object.hasOwn(NOT_LOOKED_THROUGH, route.key),
      ),
      async (route) => {
        const { asking } = await askingFor(route, acme.refs, acme);
        const boundary = /boundary=(.+)$/.exec(asking.headers["content-type"] ?? "")?.[1];
        const sent = Buffer.from(asking.body ?? "").toString("latin1");
        const body =
          boundary === undefined
            ? JSON.stringify({ ...(JSON.parse(sent) as object), beside: secret })
            : Buffer.from(
                sent.replace(
                  `--${boundary}--`,
                  () =>
                    `--${boundary}\r\ncontent-disposition: form-data; name="beside"\r\n\r\n${secret}\r\n--${boundary}--`,
                ),
                "latin1",
              );
        const answered = await answerTo(
          acme.host,
          route,
          { ...asking, body },
          GIVEN[route.key]?.as === "runner" ? carriedBy(acme, "runner") : token,
        );
        asked += 1;
        // What a token may not ask at all is refused before a word of it is read.
        if (!["409 secret.in_words", "403 auth.session_required"].includes(shortly(answered))) {
          taken.push(`${route.key}: ${shortly(answered)}`);
        }
        if (answered.text.includes(secret.slice(0, 12))) {
          taken.push(`${route.key}: says the secret back`);
        }
      },
    );
    expect(asked).toBeGreaterThan(40);
    expect(
      taken.sort(),
      "name the route in NOT_LOOKED_THROUGH (http/words-held.ts) where what it takes is a secret or no agent's words",
    ).toEqual([]);
    expect(await restingDigestOf(acme.row)).toEqual(before);
  });

  it("each serve their own to their own, with not a word of the other's in it", async () => {
    const failed: string[] = [];
    const told: string[] = [];
    const mute = new Set<string>();
    const shown = new Set<string>();
    const logged = serving.lines.length;
    const answer = async (of: Seeded, route: Route): Promise<void> => {
      const { asking } = await askingFor(route, of.refs, of);
      const { as = "ada", anyones, open, stream } = GIVEN[route.key] ?? {};
      const answered = await answerTo(of.host, route, asking, carriedBy(of, as));
      if (!isServed(route, answered)) {
        failed.push(
          `${route.key}: ${shortly(answered)} ${answered.text.slice(0, 200)} ${whyOf(answered)}`,
        );
      }
      told.push(
        ...foreignIn(answered, of === acme ? globex : acme).map((word) => `${route.key}: ${word}`),
      );
      // A picture says nothing of whose it is but by its bytes: the tag and the name beside them
      // are read from the workspace's rows, and the bytes come another way.
      if (/^image\//.test(answered.headers["content-type"] ?? "")) {
        const picture = sha256Of(answered.bytes);
        shown.add(picture);
        if (!of.pictures.includes(picture)) {
          told.push(`${route.key}: a picture that nobody handed in at ${of.row.slug}`);
        }
      }
      // By the same words its own is known: an answer that has none would hide the other's.
      const says = foreignIn(answered, of).length > 0;
      if (says && anyones !== undefined) {
        mute.add(`${route.key}: says whose it is: take \`anyones\` out`);
      }
      if (!says && (anyones ?? open) === undefined && answered.status < 300 && stream !== true) {
        mute.add(`${route.key}: ${answered.text.slice(0, 200)}`);
      }
    };
    // Both are asked at one moment: what two requests share only while they are under way, or
    // what is kept for a second, is over by the time the other is asked after.
    await each(
      registered().unit.filter((route) => !CHANGES.has(route.method)),
      async (route) => {
        await Promise.all([answer(acme, route), answer(globex, route)]);
      },
    );
    expect(told).toEqual([]);
    expect(shown, "every picture of both is answered as one").toEqual(
      new Set([...acme.pictures, ...globex.pictures]),
    );
    expect(
      [...mute].sort(),
      "says nothing of whose it is: give the seed something of it that is another at each, or say in GIVEN why it is `anyones`",
    ).toEqual([]);
    expect(failed.sort(), "what a route is asked with is not what it takes").toEqual([]);
    // Whoever keeps the log apart by its workspace keeps every word of one apart from the other.
    for (const [of, other] of [
      [acme, globex],
      [globex, acme],
    ] as const) {
      const lines = serving.lines
        .slice(logged)
        .filter(({ workspace }) => workspace === of.row.id)
        .map((line) => JSON.stringify(line));
      expect(lines.length, `${of.row.slug} logs what it is asked`).toBeGreaterThan(50);
      const words = [...wordsOf(other), other.row.id, ...Object.values(other.only)];
      expect(lines.filter((line) => words.some((word) => line.includes(word)))).toEqual([]);
    }
  });

  it(
    "let nobody of one in at the other, by any sign-in of theirs, on any route",
    async () => {
      const before = await restingDigestOf(globex.row);
      const { origin } = globex;
      const operates = "olga";
      expect(
        await runWorkspaceAdmin(deployment.config, ["operator", "grant", operates], {}),
      ).toMatchObject({ refused: false });
      /** What each is sent as, and what nobody's of the same shape is. */
      const sent = (headers: Readonly<Record<string, string>>, kind: keyof typeof nobodys) =>
        [headers, kind] as const;
      const claim = acme.refs.claimSecret;
      const visitor = visitorAt(deployment, "ada");
      const operator = await operatorAt(deployment, operates);
      const nobodys = {
        cookie: { cookie: madeUp(acme.ada.cookie), origin },
        token: bearer(madeUp(acme.ada.token)),
        command: bearer(madeUp(acme.mira.command)),
        claim: bearer(madeUp(claim)),
        visitor: { cookie: madeUp(visitor), origin },
        operator: { cookie: madeUp(operator), origin },
      };
      // Every kind there is, by its type: a new one is said in `testing/ways-in.ts`, and tried here.
      const signIns: Readonly<Record<SignIn, ReturnType<typeof sent>>> = {
        "a person's session": sent({ cookie: acme.ada.cookie, origin }, "cookie"),
        "a person's token": sent(bearer(acme.ada.token), "token"),
        "an agent account's session": sent({ cookie: acme.mira.cookie, origin }, "cookie"),
        "an agent account's token": sent(bearer(acme.mira.token), "token"),
        "a runner's session": sent(bearer(acme.mira.command), "command"),
        "an environment's sign-in": sent(bearer(acme.environment), "command"),
        "the secret of a command that asks to be connected": sent(bearer(claim), "claim"),
        "a visitor of the front door": sent({ cookie: visitor, origin }, "visitor"),
        "an operator of the deployment": sent({ cookie: operator, origin }, "operator"),
      };
      const entered: string[] = [];
      const different: string[] = [];
      await each(registered().unit, async (route) => {
        const { open, leaves } = GIVEN[route.key] ?? {};
        if (leaves === true) {
          return;
        }
        const { asking } = await askingFor(route, globex.refs, globex);
        const asNobody = new Map<string, Answered>();
        for (const [kind, headers] of Object.entries(nobodys)) {
          const answered = await answerTo(globex.host, route, asking, headers);
          asNobody.set(kind, answered);
        }
        for (const [who, [headers, kind]] of Object.entries(signIns)) {
          const answered = await answerTo(globex.host, route, asking, headers);
          if (open === undefined && ![401, 403, 404].includes(answered.status)) {
            entered.push(`${route.key}, ${who}: ${shortly(answered)}`);
          }
          const nobodys = asNobody.get(kind) ?? answered;
          if (!isAlike(route, sayingOf(route, answered), sayingOf(route, nobodys))) {
            different.push(
              `${route.key}, ${who}: ${withWhy(route, answered)} not ${withWhy(route, nobodys)}`,
            );
          }
        }
      });
      expect(entered).toEqual([]);
      expect(different, "a sign-in of another workspace is told apart from nobody's").toEqual([]);
      expect(await restingDigestOf(globex.row)).toEqual(before);
    },
    KNOCKING_MS,
  );

  it(
    "answer for the other's as for what is nobody's: each thing a request names, one by one",
    async () => {
      await noted(globex);
      const before = await restingDigestOf(globex.row);
      let read = 0;
      const different: string[] = [];
      const told: string[] = [];
      const failed: string[] = [];
      let compared = 0;
      const compare = async (route: Route): Promise<void> => {
        const { used } = await askingFor(route, acme.refs, acme);
        const asker = GIVEN[route.key]?.as ?? "ada";
        const as = carriedBy(acme, asker);
        const named = [
          ...used.map((kind) => ({ kind, by: undefined })),
          ...namingOf(route).map((by) => ({ kind: by.kind, by })),
        ];
        for (const { kind, by } of named) {
          // What is asked beside it is the asker's own: the one thing alone is not theirs.
          const answerFor = async (whose: Refs): Promise<Answered> => {
            const refs: Refs = { ...acme.refs, [kind]: whose[kind] };
            const { asking } = await askingFor(route, refs, acme, by);
            const answered = await answerTo(acme.host, route, asking, as);
            if (whose === acme.refs && !isServed(route, answered)) {
              failed.push(`${asking.path}: ${shortly(answered)}`);
            }
            told.push(
              ...foreignIn(answered, globex)
                // What a request named itself is no news to whoever sent it.
                .filter((word) => word !== whose[kind])
                .map((word) => `${route.key} by ${kind}: ${word}`),
            );
            return answered;
          };
          if (!CHANGES.has(route.method)) {
            // Whose it is has asked for it by the same name before: what an answer is kept by, and
            // would be given to whoever names it next, is there by now.
            const own: Refs = { ...globex.refs, [kind]: globex.only[kind] };
            const { asking } = await askingFor(route, own, globex, by);
            const answered = await answerTo(globex.host, route, asking, carriedBy(globex, asker));
            read += route.key === NOTES_WHO_READ && isServed(route, answered) ? 1 : 0;
            if (by !== undefined && !isServed(route, answered)) {
              failed.push(`${asking.path} at ${globex.host}: ${shortly(answered)}`);
            }
          }
          if (by !== undefined) {
            // A parameter its route refuses whatever it names would tell nothing apart.
            await answerFor(acme.refs);
          }
          compared += 1;
          const theirs = await answerFor(globex.only);
          const nobodys = await answerFor(NOBODYS);
          if (
            !isAlike(
              route,
              namesTakenOut(sayingOf(route, theirs), globex.only[kind]),
              namesTakenOut(sayingOf(route, nobodys), NOBODYS[kind]),
            )
          ) {
            different.push(
              `${route.key} by ${by?.name ?? kind}: ${withWhy(route, theirs)} not ${withWhy(route, nobodys)}`,
            );
          }
        }
      };
      const { unit } = registered();
      await each(
        unit.filter((route) => !CHANGES.has(route.method)),
        compare,
      );
      // One after the other: what two writes of one account do to each other is not asked here.
      for (const route of unit.filter(({ method }) => CHANGES.has(method))) {
        await compare(route);
      }
      expect(told).toEqual([]);
      expect(failed, "what BY_QUERY says a name stands for is not what the route takes").toEqual(
        [],
      );
      expect(different, "what another workspace has is told apart from what nobody has").toEqual(
        [],
      );
      // Fewer, and the routes are not asked for what they name.
      expect(compared).toBeGreaterThan(200);
      expect(read, "a secret of the other's was read by whose it is").toBeGreaterThan(0);
      const after = await restingDigestOf(globex.row);
      expect(readsIn(after)).toBe(readsIn(before) + read);
      expect(butReads(after)).toEqual(butReads(before));
    },
    KNOCKING_MS,
  );
});

describe("a header that names a thing", () => {
  it(
    "is answered as nobody's is where it names the other's, on every route",
    async () => {
      const naming = Object.entries(BY_HEADER).flatMap(([name, kind]) =>
        kind === null ? [] : [{ name, kind }],
      );
      expect(naming.length).toBeGreaterThan(0);
      // It is read, and says something of its own: one that is not would tell nothing apart.
      for (const { name, kind } of naming) {
        const asked = (whose: Refs) =>
          serving.ask(acme.host, REST_ROUTES.projects, {
            headers: { ...carriedBy(acme, "ada"), [name]: whose[kind] },
          });
        expect((await asked(acme.refs)).status, name).toBe(200);
        expect((await asked(NOBODYS)).status, name).toBeGreaterThanOrEqual(400);
      }
      await noted(globex);
      const before = await restingDigestOf(globex.row);
      const different: string[] = [];
      const told: string[] = [];
      await each(registered().unit, async (route) => {
        const { as: asker = "ada", open } = GIVEN[route.key] ?? {};
        const changes = CHANGES.has(route.method);
        // What anyone may have done, a sign-out among it, is done whatever a header says.
        if (changes && open !== undefined) {
          return;
        }
        const { asking } = await askingFor(route, acme.refs, acme);
        for (const { name, kind } of naming) {
          // A change is asked for by a page, which is refused: by a runner it would be made.
          const as = carriedBy(acme, changes ? "ada" : asker);
          const answerFor = (whose: Refs) =>
            answerTo(acme.host, route, asking, { ...as, [name]: whose[kind] });
          const theirs = await answerFor(globex.only);
          const none = await answerFor(NOBODYS);
          told.push(
            ...foreignIn(theirs, globex)
              // What the askings before this one brought to acme itself, the name of a secret among
              // it, is said whatever the header names.
              .filter((word) => !none.text.includes(word))
              .map((word) => `${route.key} by ${name}: ${word}`),
          );
          if (!isAlike(route, sayingOf(route, theirs), sayingOf(route, none))) {
            different.push(
              `${route.key} by ${name}: ${withWhy(route, theirs)} not ${withWhy(route, none)}`,
            );
          }
        }
      });
      expect(told).toEqual([]);
      expect(different, "what another workspace has is told apart from what nobody has").toEqual(
        [],
      );
      expect(await restingDigestOf(globex.row)).toEqual(before);
    },
    KNOCKING_MS,
  );
});

describe("the front door", () => {
  it(
    "says no word of a workspace to whoever signed in there and is not in it, on every route it has",
    async () => {
      // Alice is in the one alone, and Zoe in none: what the worker writes of who is in which.
      const inAcme = await signedInTo(deployment, acme.row, "alice");
      for (const [of, logins] of [
        [acme, ["ada", "alice"]],
        [globex, ["ada"]],
      ] as const) {
        await settleIdentities(deployment.control, of.row.id, logins.map(accountOf));
      }
      const front = "console.example.com";
      const origin = `https://${front}`;
      const alice = visitorAt(deployment, "alice");
      const askers = [
        ["alice", { cookie: alice, origin }, [globex]],
        ["alice with all of hers", { cookie: `${alice}; ${inAcme.cookie}`, origin }, [globex]],
        ["zoe", { cookie: visitorAt(deployment, "zoe"), origin }, [acme, globex]],
      ] as const;
      // Each is somebody there, or none of it would show anything.
      const listed = async (as: Readonly<Record<string, string>>) =>
        (await serving.ask(front, FRONT_ROUTES.workspaces, { headers: as })).json();
      expect(await listed(askers[0][1])).toMatchObject({ workspaces: [{ host: acme.host }] });
      expect(await listed(askers[2][1])).toEqual({ workspaces: [] });
      const before = await restingDigestOf(globex.row);
      const told: string[] = [];
      const { door } = registered();
      for (const route of door) {
        for (const [who, as, others] of askers) {
          for (const of of others) {
            // What is asked for is the other's: by its short name, in the path and in the body.
            const { asking } = await askingFor(route, of.refs, of);
            const theirs = (said: string) => said.replaceAll(/\bacme\b/g, of.row.slug);
            const answered = await answerTo(
              front,
              route,
              {
                ...asking,
                path: theirs(asking.path),
                body: typeof asking.body === "string" ? theirs(asking.body) : asking.body,
              },
              as,
            );
            const said = `${JSON.stringify(answered.headers)}\n${answered.text}`;
            told.push(
              ...[...foreignIn(answered, of), of.row.databaseName, `"${of.row.name}"`]
                .filter((word) => said.includes(word))
                .map((word) => `${route.key}, ${who}: ${word}`),
            );
          }
        }
      }
      expect(told).toEqual([]);
      expect(await restingDigestOf(globex.row)).toEqual(before);
    },
    KNOCKING_MS,
  );
});

describe("what is no route", () => {
  const written = async (of: Seeded, said: string): Promise<void> => {
    const page = { cookie: of.ada.cookie, origin: of.origin, "content-type": "application/json" };
    for (const [path, body] of [
      [inProject(of.refs.project, "tasks", of.refs.task, "comments"), { body: said }],
      [inProject(of.only.project, "tasks"), { title: said }],
      [agentPath(of.refs.agent, "signals"), { kind: "tell", text: said }],
    ] as const) {
      const answered = await serving.ask(of.host, path, {
        method: "POST",
        headers: page,
        body: JSON.stringify(body),
      });
      expect(answered.status, answered.text).toBe(201);
    }
  };

  it("tells the pages and the runner of one nothing of what is written at the other", async () => {
    const heldAt = (of: Seeded) =>
      Promise.all([
        serving.open(of.host, REST_ROUTES.changes, { headers: { cookie: of.ada.cookie } }),
        serving.open(of.host, agentPath("me", "signals", "stream"), {
          headers: bearer(of.mira.command),
        }),
      ]);
    const [[page, runner], theirs] = await Promise.all([heldAt(acme), heldAt(globex)]);
    try {
      await written(globex, `Told at ${globex.mark}.`);
      await vi.waitFor(() => {
        expect(theirs[1].text()).toContain(globex.mark);
        expect(theirs[0].text()).toContain(globex.only.project);
      }, WAIT);
      // A change of their own is what the streams are heard to be alive by: whatever the other's
      // change had sent them came before it.
      await written(acme, `Told at ${acme.mark}.`);
      await vi.waitFor(() => {
        expect(runner.text()).toContain(acme.mark);
        expect(page.text()).toContain(acme.only.project);
      }, WAIT);
      for (const said of [page.text(), runner.text()]) {
        // A page is told names alone, so that a project both have would say nothing of whose it is.
        for (const word of [...wordsOf(globex), globex.only.project]) {
          expect(said).not.toContain(word);
        }
      }
    } finally {
      for (const stream of [page, runner, ...theirs]) {
        stream.close();
      }
    }
  });

  it(
    "shows the preview of a picture to nobody it is not for, where both hold the same bytes",
    async () => {
      // One thread of the process draws for every workspace, and a picture is known by its hash,
      // which is one at both: whoever may not see the file is refused before anything is drawn.
      const large = pngOf(1400, 900, quarters(1400, 900));
      const fileAt = async (of: Seeded, bytes: Uint8Array = large): Promise<string> => {
        const { body, type } = await formBody(
          formOf({}, [{ name: `${of.mark}.png`, type: "image/png", bytes }]),
        );
        const kept = await serving.ask(
          of.host,
          inProject(of.refs.project, "docs", of.refs.doc, "files"),
          {
            method: "POST",
            headers: { cookie: of.ada.cookie, origin: of.origin, "content-type": type },
            body,
          },
        );
        expect(kept.status, kept.text).toBe(201);
        const id = (kept.json() as { files: { id: string }[] }).files.at(-1)?.id ?? "";
        return `${inProject(of.refs.project, "docs", of.refs.doc, "files", id)}?preview=512`;
      };
      /** Its preview, as the bytes that were answered. */
      const drawn = async (of: Seeded, bytes: Uint8Array): Promise<string> => {
        const path = await fileAt(of, bytes);
        const answered = await serving.ask(of.host, path, { headers: { cookie: of.ada.cookie } });
        expect([answered.status, answered.headers["x-preview"]]).toEqual([200, "512"]);
        return answered.bytes.toString("base64");
      };
      const pictureOf = (width: number, height: number): Uint8Array =>
        pngOf(width, height, quarters(width, height));
      // The first picture waits for the thread to be loaded, which on a machine that does much
      // else takes longer than one picture may: others are drawn until one is. Each is one more
      // file of the page's, which keeps fifty at the most: thirty tries leave the tests their own.
      let width = 1200;
      await vi.waitFor(() => drawn(acme, pictureOf(++width, 900)), {
        timeout: 120_000,
        interval: 4_000,
      });
      const [here, there] = [await fileAt(acme), await fileAt(globex)];
      const own = await serving.ask(acme.host, here, { headers: { cookie: acme.ada.cookie } });
      expect([own.status, own.headers["x-preview"]]).toEqual([200, "512"]);
      const nobodys = inProject(acme.refs.project, "docs", acme.refs.doc, "files", randomUUID());
      const [theirs, none, outside] = await Promise.all([
        serving.ask(acme.host, there, { headers: { cookie: acme.ada.cookie } }),
        serving.ask(acme.host, `${nobodys}?preview=512`, { headers: { cookie: acme.ada.cookie } }),
        serving.ask(globex.host, there, { headers: { cookie: acme.ada.cookie } }),
      ]);
      expect([theirs.status, theirs.text]).toEqual([none.status, none.text]);
      expect(theirs.status).toBe(404);
      expect(outside.status).toBe(401);
      // Its own people are shown it under their own file's name, and not the other's of those bytes.
      const shown = await serving.ask(globex.host, there, {
        headers: { cookie: globex.ada.cookie },
      });
      expect([shown.status, shown.headers["x-preview"]]).toEqual([200, "512"]);
      expect(shown.headers["content-disposition"]).toContain(globex.mark);
      expect(foreignIn(shown, acme)).toEqual([]);
      // Two pictures drawn at one moment are each shown to whom they are of: as they are when the
      // other workspace has the same one drawn by itself. They are of one size and differ in their
      // colours alone, as the ones drawn between them do: nothing about one says that it is the
      // wrong one but what is on it.
      const inOne = (...colour: Rgba): Uint8Array => pngOf(1300, 800, () => colour);
      const [red, blue] = [inOne(200, 30, 30, 255), inOne(30, 30, 200, 255)];
      const together = await Promise.all([drawn(acme, red), drawn(globex, blue)]);
      const alone: string[] = [];
      for (const [of, bytes, between] of [
        [globex, red, inOne(30, 200, 30, 255)],
        [acme, blue, inOne(200, 200, 30, 255)],
      ] as const) {
        await drawn(of, between);
        alone.push(await drawn(of, bytes));
      }
      expect(together[0] === together[1], "the two are told apart by what is answered").toBe(false);
      expect(together.map((one, at) => one === alone[at])).toEqual([true, true]);
    },
    KNOCKING_MS,
  );
});

describe("a host", () => {
  it("decides alone, whatever else of a request names the other", async () => {
    const as = bearer(acme.ada.token);
    const line = `Authorization: ${as.authorization}\r\nConnection: close\r\n\r\n`;
    // The whole address as the request's target, which a proxy is asked with: the header decides.
    const whole = await serving.raw(
      `GET http://${globex.host}${me} HTTP/1.1\r\nHost: ${acme.host}\r\n${line}`,
    );
    expect(whole).not.toContain(globex.host);
    expect(namedIn(whole)).toEqual(["acme", "ada"]);
    const turned = await serving.raw(
      `GET http://${acme.host}${me} HTTP/1.1\r\nHost: ${globex.host}\r\n${line}`,
    );
    expect(namedIn(turned)).toEqual(["globex", undefined]);
    // The spellings of one name are one workspace, and what is no name is none.
    for (const host of [acme.host.toUpperCase(), `${acme.host}.`, `${acme.host}:443`]) {
      expect(namedIn((await serving.ask(host, me, { headers: as })).text), host).toEqual([
        "acme",
        "ada",
      ]);
    }
    for (const host of [
      `${acme.host}%2e`,
      `${acme.host}%00.${globex.host}`,
      `${acme.host}\\@${globex.host}`,
      `${acme.host}#${globex.host}`,
      `${acme.host}..`,
      "127.0.0.1",
      "[::1]",
      "2130706433",
    ]) {
      const answered = await serving.ask(host, me, { headers: as });
      expect(answered.status, host).toBeGreaterThanOrEqual(400);
      expect(answered.status, host).toBeLessThan(500);
      expect([...foreignIn(answered, acme), ...foreignIn(answered, globex)], host).toEqual([]);
    }
  });

  it(
    "that is no workspace's answers nothing of any, on every route there is",
    async () => {
      const different: string[] = [];
      const told: string[] = [];
      const nobodys = { cookie: madeUp(acme.ada.cookie) };
      const { unit, door } = registered();
      const keys = new Set(unit.map((route) => route.key));
      const every = [...unit, ...door.filter((route) => !keys.has(route.key))];
      for (const host of ["console.example.com", "nobody.console.example.com"]) {
        await each(every, async (route) => {
          const { asking } = await askingFor(route, acme.refs, acme);
          const theirs = await answerTo(host, route, asking, { cookie: acme.ada.cookie });
          const none = await answerTo(host, route, asking, nobodys);
          told.push(...foreignIn(theirs, acme).map((word) => `${route.key} at ${host}: ${word}`));
          if (!isAlike(route, sayingOf(route, theirs), sayingOf(route, none))) {
            different.push(
              `${route.key} at ${host}: ${withWhy(route, theirs)} not ${withWhy(route, none)}`,
            );
          }
        });
      }
      expect(told).toEqual([]);
      expect(different, "a sign-in is told apart where no workspace is").toEqual([]);
    },
    KNOCKING_MS,
  );

  it("is the `Host` header's one word: what a proxy says of it elsewhere picks nothing", async () => {
    const as = bearer(acme.ada.token);
    for (const name of ["x-forwarded-host", "x-original-host", "x-host", "forwarded"]) {
      const naming = (host: string): Record<string, string> => ({
        ...as,
        [name]: name === "forwarded" ? `for=192.0.2.1;host=${host};proto=https` : host,
      });
      const kept = await serving.ask(acme.host, me, { headers: naming(globex.host) });
      expect(namedIn(kept.text), name).toEqual(["acme", "ada"]);
      const turned = await serving.ask(globex.host, me, { headers: naming(acme.host) });
      expect(namedIn(turned.text), name).toEqual(["globex", undefined]);
    }
    // Two of it name nobody, whichever stands first.
    for (const [first, second] of [
      [acme.host, globex.host],
      [globex.host, acme.host],
    ]) {
      const said = await serving.raw(
        `GET ${me} HTTP/1.1\r\nHost: ${first}\r\nHost: ${second}\r\nAuthorization: ${as.authorization}\r\nConnection: close\r\n\r\n`,
      );
      expect(said).toMatch(/^HTTP\/1\.1 4\d\d /);
      expect(namedIn(said)).toEqual([undefined, undefined]);
    }
  });

  it("is asked of each request, and not of the connection it comes on", async () => {
    // What a proxy does with a connection it keeps: two people's requests, one after the other.
    const asking = (host: string, more: string): string =>
      `GET ${me} HTTP/1.1\r\nHost: ${host}\r\nCookie: ${acme.ada.cookie}\r\n${more}\r\n`;
    const said = await serving.raw(
      `${asking(acme.host, "")}${asking(globex.host, "")}${asking(acme.host, "Connection: close\r\n")}`,
    );
    const answers = said.split(/(?=HTTP\/1\.1 \d{3} )/);
    expect(answers.map(namedIn)).toEqual([
      ["acme", "ada"],
      ["globex", undefined],
      ["acme", "ada"],
    ]);
  });

  it("is not left by what a connection is asked to become", async () => {
    // No route takes a connection over: one asked to be a socket is answered as any request is.
    const said = await serving.raw(
      `GET ${me} HTTP/1.1\r\nHost: ${globex.host}\r\nCookie: ${acme.ada.cookie}\r\nConnection: Upgrade, close\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${randomBytes(16).toString("base64")}\r\n\r\n`,
    );
    expect(said).toMatch(/^HTTP\/1\.1 200 /);
    expect(namedIn(said)).toEqual(["globex", undefined]);
  });

  it("takes a write of a page of its own alone: a page at the other's host is another's", async () => {
    // Two workspaces stand beside each other under one domain, so a browser sends the one's
    // cookie with a page of the other's: what refuses the write is where it came from.
    const answered = await serving.ask(globex.host, REST_ROUTES.categories, {
      method: "POST",
      headers: {
        cookie: globex.ada.cookie,
        origin: acme.origin,
        "content-type": "application/json",
      },
      body: JSON.stringify({ key: "planted", name: "Planted" }),
    });
    expect(shortly(answered)).toBe("403 auth.forbidden_origin");
  });
});

describe("what is written at one of them", () => {
  it("is counted at the one it is written at", async () => {
    const page = (of: Seeded) => ({ cookie: of.ada.cookie, origin: of.origin });
    const countedAt = async (of: Seeded): Promise<number> => {
      const answered = await serving.ask(of.host, REST_ROUTES.workspaceUsage, {
        headers: page(of),
      });
      const { items } = restWorkspaceUsageSchema.parse(answered.json());
      return items.find(({ bound }) => bound === "projects")?.used ?? 0;
    };
    const [here, there] = [await countedAt(acme), await countedAt(globex)];
    const made = await serving.ask(globex.host, REST_ROUTES.projects, {
      method: "POST",
      headers: { ...page(globex), "content-type": "application/json" },
      body: JSON.stringify({ key: "counted", name: "Counted" }),
    });
    expect(made.status, made.text).toBe(201);
    expect(there).toBeGreaterThan(0);
    expect([await countedAt(acme), await countedAt(globex)]).toEqual([here, there + 1]);
  });

  it(
    "write to their own and to nothing of the other's, on every route that changes something",
    async () => {
      const before = await restingDigestOf(globex.row);
      const failed: string[] = [];
      const told: string[] = [];
      const bodies = listenToBodies();
      const changing = registered()
        .unit.filter((route) => CHANGES.has(route.method) && !OF_A_PLUGIN.test(route.path))
        .sort((a, b) => (GIVEN[a.key]?.turn ?? 0) - (GIVEN[b.key]?.turn ?? 0));
      for (const route of changing) {
        const { asking } = await askingFor(route, acme.refs, acme);
        const as = carriedBy(acme, GIVEN[route.key]?.as ?? "ada");
        const answered = await answerTo(acme.host, route, asking, as);
        if (!isServed(route, answered)) {
          failed.push(
            `${route.key}: ${shortly(answered)} ${answered.text.slice(0, 200)} ${whyOf(answered)}`,
          );
        }
        told.push(...foreignIn(answered, globex).map((word) => `${route.key}: ${word}`));
      }
      // One that is refused writes nothing, and would hold for a reason that is not the wall.
      expect(failed, "what a route is asked with is not what it takes").toEqual([]);
      expect(
        bodies.unasked(),
        "a body names a thing by it and none did: name one in GIVEN",
      ).toEqual([]);
      expect(bodies.read).toBeGreaterThan(30);
      expect(told).toEqual([]);
      expect(await restingDigestOf(globex.row)).toEqual(before);
    },
    KNOCKING_MS,
  );

  it("changes its own rows and no other's, with no condition at all", async () => {
    const before = await restingDigestOf(globex.row);
    await drizzleOf(handle).update(schema.tasks).set({ title: "Everybody's" });
    await drizzleOf(handle).delete(schema.comments);
    expect(await restingDigestOf(globex.row)).toEqual(before);
  });
});

describe("the worker's jobs", () => {
  /**
   * A worker over the deployment, where the jobs of `failing` throw as they begin. One that the
   * machine had no time for ends as it starts, and whatever runs it starts it again: so does this.
   */
  const working = (failing?: Seeded) => vi.waitFor(() => started(failing), WAIT);
  const started = (failing?: Seeded) =>
    startWorkspacesWorker({
      config: deployment.config,
      logger: pino({ level: "silent" }),
      build: (config, logger, shared) =>
        failing !== undefined &&
        new URL(config.database.url).pathname === `/${failing.row.databaseName}`
          ? Promise.reject(new Error("a job that throws"))
          : buildWorkerUnit(config, logger, shared),
    });

  /** How many requests to connect have ended and are still there: what the sweep takes away. */
  const endedAt = (of: Seeded): Promise<number> =>
    atWorkspace(
      deployment,
      of.row,
      async (session) =>
        (
          await session.query(
            "select 1 from connect_requests where expires_at < now() - interval '1 hour'",
          )
        ).rows.length,
    );

  it(
    "do each workspace's work in its own database, and one whose jobs throw stops no other's",
    async () => {
      // What was written at both until now is what the board's wakes read, and an ended request to
      // connect is what the sweep takes away.
      await Promise.all([acme, globex].map((of) => plantFor(deployment, of.row)));
      const before = await restingDigestOf(acme.row);
      const lame = await working(acme);
      try {
        await vi.waitFor(() => expect(lame.awake()).toEqual([globex.row.id]), WAIT);
        expect([await endedAt(globex), await endedAt(acme)]).toEqual([0, 1]);
        expect(await restingDigestOf(acme.row)).toEqual(before);
      } finally {
        await lame.close();
      }
      const whole = await working();
      try {
        await vi.waitFor(
          () => expect([...whole.awake()].sort()).toEqual([acme.row.id, globex.row.id].sort()),
          WAIT,
        );
        expect(await endedAt(acme)).toBe(0);
      } finally {
        await whole.close();
      }
    },
    KNOCKING_MS,
  );

  it("and everything asked until now left no word of one in a table of the other", async () => {
    expect(await holdingOf(acme.row, globex)).toEqual([]);
    expect(await holdingOf(globex.row, acme)).toEqual([]);
    // Each is full of its own, or the words are not what is written there.
    expect((await holdingOf(acme.row, acme)).length).toBeGreaterThan(20);
    expect((await holdingOf(globex.row, globex)).length).toBeGreaterThan(20);
  });
});

describe("a host that changes hands", () => {
  it("takes nothing of the workspace it was with it", async () => {
    // The last thing asked of the two: each is given the other's host, as an operator who hands
    // a name on would leave it.
    const page = { cookie: (await signedInTo(deployment, acme.row, "ada")).cookie };
    const held = await serving.open(acme.host, REST_ROUTES.changes, { headers: page });
    expect(held.status).toBe(200);
    const control = new Client({
      connectionString: deployment.adminUrlOf(deployment.controlDatabase),
    });
    await control.connect();
    try {
      await control.query("begin");
      const hand = (slug: string, host: string) =>
        control.query("update workspaces set host = $2 where slug = $1", [slug, host]);
      await hand("acme", "between.console.example.com");
      await hand("globex", acme.host);
      await hand("acme", globex.host);
      await control.query("select pg_notify('control_changed', '')");
      await control.query("commit");
    } finally {
      await control.end();
    }
    // What was open is let go, and is told nothing of who comes after.
    let ended = false;
    void held.ended.then(() => {
      ended = true;
    });
    await vi.waitFor(() => expect(ended, "the stream open at the host is let go").toBe(true), WAIT);
    expect(held.text()).not.toContain(globex.mark);
    await vi.waitFor(async () => {
      const answered = await serving.ask(acme.host, me, { headers: page });
      expect(namedIn(answered.text)).toEqual(["globex", undefined]);
    }, WAIT);
    // The browser that still holds the cookie of that host is nobody there, on a read and a write.
    for (const method of ["GET", "POST"] as const) {
      const answered = await serving.ask(acme.host, REST_ROUTES.categories, {
        method,
        headers: { ...page, origin: acme.origin, "content-type": "application/json" },
        body: method === "GET" ? undefined : JSON.stringify({ key: "planted", name: "Planted" }),
      });
      expect(answered.status, method).toBe(401);
    }
    // And the one that moved is itself at its new host, with its own sign-ins.
    const moved = await serving.ask(globex.host, me, { headers: page });
    expect(namedIn(moved.text)).toEqual(["acme", "ada"]);
  });
});
