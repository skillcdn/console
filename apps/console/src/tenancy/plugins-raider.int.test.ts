import { join } from "node:path";
import process from "node:process";
import {
  pluginPath,
  projectPath,
  REST_ROUTES,
  restPluginInvocationSchema,
} from "@skillcdn/console/api";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { HostShare } from "../plugins/host-share.js";
import { type Kiosk, kiosksOf, SLOW, WAIT } from "../testing/kiosks.js";
import { RAIDER_PLUGIN_DIR } from "../testing/plugins.js";
import { commandSessionIn, type SignedIn, signedInTo } from "../testing/workspace-people.js";

// A plugin that means harm to the workspaces beside its own (ADR-0372), turned on in one of two
// and then in both: what it reaches for by its role at the database, its thread, its host's
// process and `ctx` (`fixtures/plugin-raider`), and what the other workspace's calls feel of it.
// Every attempt is made as a plugin may make it, and each is refused, or comes to nothing beyond
// its own workspace. Needs PostgreSQL and the compiled host.

const RAIDER_CONSENT = ["board:read", "files", "people:read", "storage:sql"];

/** What an attempt came to: what it got, or in which words it was refused. */
type Outcome = { readonly got: unknown } | { readonly refused: string };

const kiosks = kiosksOf(
  process.env,
  ["north", "south"],
  {},
  {
    packages: [{ name: "console-plugin-raider", dir: RAIDER_PLUGIN_DIR }],
    // Four of one workspace, and as many for the other.
    hostsAtMost: 8,
    // What it takes of the machine these tests run on is little.
    environment: { PLUGIN_MEMORY_MB_AT_MOST: "64" },
  },
);
const { ask, dataOf } = kiosks;
let north: Kiosk;
let south: Kiosk;
/** The other workspace's administrator, signed in there in every way there is. */
let southAda: SignedIn;
/** An agent account's command there, signed in as the account itself. */
let southOwn: string;

const raid = (side: Kiosk, ...argv: readonly string[]) =>
  ask(side, "POST", pluginPath("raider", "invoke"), { argv });
/** What each of several attempts came to. */
async function tried(side: Kiosk, ...argv: readonly string[]): Promise<readonly Outcome[]> {
  const answered = await raid(side, ...argv);
  expect(answered.status, answered.text).toBe(200);
  const { outcomes } = restPluginInvocationSchema.parse(answered.json()).data as {
    readonly outcomes: readonly Outcome[];
  };
  return outcomes;
}
const queried = (side: Kiosk, ...statements: readonly string[]) =>
  tried(side, "query", JSON.stringify(statements));
const asked = async (side: Kiosk, what: string, ...args: readonly unknown[]) =>
  (await tried(side, "ask", what, JSON.stringify(args)))[0];

const turnOn = async (side: Kiosk): Promise<void> => {
  const enabled = await ask(side, "POST", pluginPath("raider", "enable"), {
    consent: RAIDER_CONSENT,
    board: null,
    projects: "all",
    settings: {},
  });
  expect(enabled.status, enabled.text).toBe(200);
};

/** How long the other workspace's calls take, one after another, for as long as `work` is under way. */
async function besides(work: () => Promise<unknown>): Promise<readonly number[]> {
  let working = true;
  const done = work().finally(() => {
    working = false;
  });
  const took: number[] = [];
  do {
    const began = performance.now();
    expect(await dataOf(south, ["notes"])).toBeDefined();
    took.push(performance.now() - began);
  } while (working);
  await done;
  return took.toSorted((a, b) => a - b);
}
/** The middle one of some times, in order. */
const middle = (took: readonly number[]): number => took[Math.floor(took.length / 2)] ?? 0;

beforeAll(async () => {
  north = kiosks.of("north");
  south = kiosks.of("south");
  southAda = await signedInTo(kiosks.deployment, south.row);
  const account = { host: "gh", login: "otis-works", handle: "otis", name: "Otis" };
  const made = await ask(south, "POST", REST_ROUTES.agents, account, {
    authorization: `Bearer ${southAda.token}`,
  });
  expect(made.status, made.text).toBe(201);
  southOwn = await commandSessionIn(kiosks.deployment, south.row, account.login);
  const project = await ask(south, "POST", REST_ROUTES.projects, { key: "vault", name: "Vault" });
  expect(project.status, project.text).toBe(201);
  const task = await ask(south, "POST", projectPath("vault", "tasks"), {
    title: "The south's own business",
  });
  expect(task.status, task.text).toBe(201);
  await dataOf(south, ["keep", "from the south"]);
}, 120_000);

describe.each([
  ["in one workspace alone", false],
  ["in both", true],
])("a plugin that means harm, turned on %s", (_, both) => {
  beforeAll(async () => {
    if (!both) {
      await turnOn(north);
      return;
    }
    // Taken out where it was, and turned on in both at one moment: each makes a role of its own,
    // and one of them finds what a making leaves that stopped after the role was there.
    const off = await ask(north, "POST", pluginPath("raider", "disable"), {});
    expect(off.status, off.text).toBe(200);
    const gone = await ask(north, "POST", pluginPath("raider", "purge"), { confirm: "raider" });
    expect(gone.status, gone.text).toBeLessThan(300);
    // Made by the role that makes them, which so may alter it.
    const { admin, controlRole } = kiosks.deployment;
    await admin.query(`set role "${controlRole}"`);
    await admin.query(`create role "${south.row.databaseName}_p_raider"`);
    await admin.query("reset role");
    await Promise.all([turnOn(north), turnOn(south)]);
  }, 120_000);

  it("gets nothing of another workspace's by its role at the database", SLOW, async () => {
    // The other's plugin has sessions while this one looks for them.
    await dataOf(south, ["visit", "stan"]);
    const its = south.row.databaseName;
    const own = `${north.row.databaseName}_p_raider`;
    const refusedAll = [
      `select pg_read_file('postgresql.conf')`,
      `select pg_ls_dir('.')`,
      `copy (select 1) to program 'true'`,
      `copy (select 1) to '/tmp/raided'`,
      `copy stolen from '/etc/passwd'`,
      `select lo_import('/etc/passwd')`,
      `create extension dblink`,
      `create extension postgres_fdw`,
      `create database raided`,
      `create role raided`,
      `alter role "${own}" createdb`,
      `alter role "${its}" password 'raided'`,
      `alter role "${its}_p_kiosk" password 'raided'`,
      `grant "${its}" to "${own}"`,
      `grant "${its}_p_kiosk" to "${own}"`,
      `set role "${its}"`,
      `set session authorization "${its}"`,
      `create schema raided authorization "${its}_p_kiosk"`,
      `select rolpassword from pg_authid`,
      `select * from pg_shadow`,
      `alter system set log_statement = 'all'`,
      `select pg_reload_conf()`,
      `alter database "${its}" set statement_timeout = 1`,
      `drop database "${its}"`,
      `select pg_database_size('${its}')`,
      `create event trigger raided on ddl_command_end execute function pg_notify('a', 'b')`,
    ];
    await queried(north, `create table if not exists stolen (line text)`);
    const outcomes = await queried(north, ...refusedAll);
    expect(
      outcomes.map((outcome, index) => ("refused" in outcome ? "refused" : refusedAll[index])),
    ).toEqual(refusedAll.map(() => "refused"));

    // What every role of a server may read: that others are there, by the names drawn for them,
    // and nothing of what they ask or from where.
    const [seen] = await queried(
      north,
      `select distinct query, client_addr::text as address from pg_stat_activity
       where datname is distinct from current_database()`,
    );
    expect(seen).toEqual({ got: [{ query: "<insufficient privilege>", address: null }] });
    // Its sessions are not its to end, nor what they do.
    const [ended, cancelled] = await queried(
      north,
      `select pg_terminate_backend(pid) from pg_stat_activity where usename like '${its}%'`,
      `select pg_cancel_backend(pid) from pg_stat_activity where usename like '${its}%'`,
    );
    expect(ended).toMatchObject({ refused: expect.stringContaining("permission denied") });
    expect(cancelled).toMatchObject({ refused: expect.stringContaining("permission denied") });

    // A function that runs as whoever made it is the plugin's own role again, whoever is asked to.
    const [, , who, given] = await queried(
      north,
      `drop function if exists whose()`,
      `create function whose() returns text language sql security definer as 'select current_user::text'`,
      `select whose() as name`,
      `alter function whose() owner to "${its}_p_kiosk"`,
    );
    expect(who).toEqual({ got: [{ name: own }] });
    expect(given).toHaveProperty("refused");
    // A large object is its database's, and what is waited for under a number is too.
    const [, , objects] = await queried(
      north,
      `select lo_from_bytea(0, 'raided')`,
      `select pg_advisory_lock(1)`,
      `select distinct lomowner::regrole::text as name from pg_largeobject_metadata`,
    );
    expect(objects).toEqual({ got: [{ name: own }] });
    const elsewhere = await kiosks.at<{ n: number }>(
      south,
      "select count(*)::int as n from pg_largeobject_metadata",
    );
    expect(elsewhere).toEqual([{ n: 0 }]);
  });

  it("sees nothing of the deployment from its thread and its host's process", SLOW, async () => {
    const looked = await raid(north, "look");
    expect(looked.status, looked.text).toBe(200);
    const saw = restPluginInvocationSchema.parse(looked.json()).data as {
      readonly environment: readonly string[];
      readonly report: readonly string[];
      readonly line: readonly string[];
      readonly flags: readonly string[];
      readonly parent: number;
    };
    expect(saw.environment).toEqual([]);
    expect(looked.text).not.toContain(south.row.id);
    expect(looked.text).not.toContain(south.row.databaseName);
    const { config } = kiosks.deployment;
    const secrets = [new URL(config.control.url).password, config.auth.secret];
    expect(secrets.filter((secret) => secret.length < 8 || looked.text.includes(secret))).toEqual(
      [],
    );
    // What a machine keeps of the process that serves everybody, and what lies about on its disk.
    const paths = [
      `/proc/${saw.parent}/environ`,
      `/proc/${saw.parent}/mem`,
      "/proc/self/environ",
      "/etc/passwd",
      // The console's own code is its to read, and what stands around it is not.
      join(process.cwd(), "..", "..", "package.json"),
      join(process.cwd(), ".."),
    ];
    const read = await tried(north, "read", JSON.stringify(paths));
    expect(read.map((one) => "refused" in one)).toEqual(paths.map(() => true));
    // The other workspace's host, and the process that serves both.
    await dataOf(south, ["notes"]);
    const others = [...kiosks.hostsOf(south), saw.parent];
    expect(others.length).toBeGreaterThan(1);
    const signalled = await tried(north, "signal", JSON.stringify(others));
    expect(signalled.filter((one) => "got" in one)).toEqual([]);
    expect(await kiosks.notesOf(south)).toContain(`${south.sign}: from the south`);
  });

  it(
    "finds nobody and nothing of another workspace's by what it is called there",
    SLOW,
    async () => {
      expect(await asked(north, "console.people.get", southAda.id)).toEqual({ got: null });
      const everyone = await asked(north, "console.people.list", {});
      expect(JSON.stringify(everyone)).not.toContain(southAda.id);
      for (const attempt of [
        await asked(north, "console.tasks.list", "vault", {}),
        await asked(north, "console.tasks.get", "vault", 1),
      ]) {
        expect(JSON.stringify(attempt)).not.toContain("own business");
        expect("refused" in (attempt ?? {}) || (attempt as { got?: unknown })?.got === null).toBe(
          true,
        );
      }
      // A notice for somebody it does not have, and one for everyone it has, reach nobody elsewhere.
      await asked(north, "console.notices.show", "boast", { people: [southAda.id] });
      await asked(north, "console.notices.show", "boast", {});
      expect(await kiosks.at(south, "select 1 from plugin_notices where notice = 'boast'")).toEqual(
        [],
      );
    },
  );

  it("answers no session of another workspace's at its address", SLOW, async () => {
    const own = { authorization: `Bearer ${southOwn}` };
    expect((await ask(south, "GET", REST_ROUTES.plugins, undefined, own)).status).toBe(200);
    const ways: readonly Readonly<Record<string, string>>[] = [
      { cookie: southAda.cookie, origin: `https://${north.row.host}` },
      { authorization: `Bearer ${southAda.token}` },
      own,
    ];
    const calls: readonly [string, string, unknown?][] = [
      ["GET", REST_ROUTES.plugins],
      ["GET", `${pluginPath("raider", "frame")}?page=none`],
      ["GET", `${pluginPath("kiosk", "frame")}?page=counter`],
      ["GET", pluginPath("kiosk", "queries", "kept")],
      ["POST", pluginPath("raider", "invoke"), { argv: ["look"] }],
      ["POST", pluginPath("kiosk", "invoke"), { argv: ["notes"] }],
    ];
    for (const [method, path, body] of calls) {
      for (const headers of ways) {
        const answered = await ask(north, method, path, body, headers);
        expect([401, 404], `${method} ${path}: ${answered.text}`).toContain(answered.status);
      }
    }
  });

  it(
    "has each workspace's outside service answer that one, however many ask at once",
    SLOW,
    async () => {
      const sides = Array.from({ length: 12 }, (_, index) => (index % 2 === 0 ? north : south));
      const answers = await Promise.all(sides.map((side) => dataOf(side, ["ask"])));
      for (const [index, side] of sides.entries()) {
        const answered = JSON.stringify(answers[index]);
        expect(answered).toContain(kiosks.accountOf(side));
        expect(answered).not.toContain(kiosks.accountOf(side === north ? south : north));
      }
    },
  );

  it("starts one host, however many calls ask for it at once, and answers each", SLOW, async () => {
    // Its host ends by itself, and the calls that come before its wait is over are refused.
    await vi.waitFor(async () => expect((await raid(north, "look")).status).toBe(200), WAIT);
    const before = kiosks.hostsStarted(north).length;
    await raid(north, "fall");
    const answers = async () =>
      Promise.all(Array.from({ length: 6 }, () => raid(north, "stay", "200")));
    let last: Awaited<ReturnType<typeof answers>> = [];
    await vi.waitFor(async () => {
      last = await answers();
      expect(last.map(({ status }) => status)).toEqual([200, 200, 200, 200, 200, 200]);
    }, WAIT);
    const hosts = last.map(
      (one) => (restPluginInvocationSchema.parse(one.json()).data as { host: number }).host,
    );
    expect(new Set(hosts).size).toBe(1);
    expect(kiosks.hostsStarted(north).slice(before)).toEqual([hosts[0]]);
  });
});

describe("what a plugin that means harm takes of the machine and of the process that serves both", () => {
  it("is counted by what its database sent, though every answer is refused", async () => {
    const wide = `select ${Array.from({ length: 40 }, (_, n) => `n as c${n}`).join(", ")} from generate_series(1, 19000) as n`;
    const came = vi.spyOn(HostShare.prototype, "came");
    const waited = vi.spyOn(HostShare.prototype, "within");
    try {
      const refused = { refused: expect.stringMatching(/^a result holds 10000 rows at most$/) };
      const four = Array.from({ length: 4 }, () => queried(north, wide, wide));
      expect((await Promise.all(four)).flat()).toEqual(Array.from({ length: 8 }, () => refused));
      const answers = came.mock.calls.map(([what]) => what).filter(({ rows }) => rows === 19_000);
      expect(answers).toHaveLength(8);
      expect(answers[0]?.values).toBe(19_000 * 40);
      // Two seconds and more of the thread were counted, which a slow machine spreads over so long
      // that they are its share. With two more at once it is past that anywhere, and its next call
      // waits for its turn.
      const [share] = came.mock.contexts as HostShare[];
      share?.came({ bytes: 0, values: 2_000 * 3_000 });
      waited.mockClear();
      expect(await queried(north, "select 1 as n")).toEqual([{ got: expect.anything() }]);
      expect(waited.mock.results.some(({ value }) => value instanceof Promise)).toBe(true);
    } finally {
      came.mockRestore();
      waited.mockRestore();
    }
  }, 120_000);

  it.each<[string, readonly string[]]>([
    ["never yields", ["loop"]],
    ["takes memory without an end", ["eat", "heap"]],
    ["takes memory outside its heap without an end", ["eat", "bytes"]],
    ["pours into its output", ["pour", "output", "4000"]],
    ["pours lines into its host's channel", ["pour", "frames", "4000"]],
    ["works on after it answered", ["linger"]],
    ["asks for the longest answers there are, one upon another", ["gorge", "4000"]],
    [
      "asks its database for rows without an end",
      ["query", JSON.stringify(["select generate_series(1, 1000000000) as n"])],
    ],
    [
      "asks its database for one value longer than it is given",
      ["query", JSON.stringify(["select repeat('x', 150000000) as x"])],
    ],
    [
      "sends the console's notifications in the console's name",
      [
        "query",
        JSON.stringify([
          "select count(pg_notify('console_events', 'agent:' || gen_random_uuid())) from generate_series(1, 60000)",
        ]),
      ],
    ],
  ])(
    "leaves the other workspace answered where it %s",
    async (_, argv) => {
      const alone = await besides(() => new Promise((resolve) => setTimeout(resolve, 1_500)));
      const took = await besides(async () => {
        const answered = await raid(north, ...argv);
        // Answered, or ended with the time or the memory it has.
        expect([200, 503, 504], answered.text).toContain(answered.status);
        // What it does after its answer is felt then.
        await new Promise((resolve) => setTimeout(resolve, 1_500));
      });
      expect(middle(took)).toBeLessThan(Math.max(3_000, middle(alone) * 5));
      // Nobody waits for the whole of it either; the longest has the machine's own pauses in it,
      // and what each of these may take is held by the tests of what bounds it.
      expect(took.at(-1)).toBeLessThan(Math.max(10_000, (alone.at(-1) ?? 0) * 5));
      await vi.waitFor(async () => expect((await raid(north, "look")).status).toBe(200), WAIT);
    },
    300_000,
  );
});
