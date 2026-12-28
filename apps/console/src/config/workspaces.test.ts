import { describe, expect, it } from "vitest";
import {
  ConfigError,
  holdsWorkspaces,
  loadConfig,
  loadDeployment,
  RUNNER_API_POOL_MAX,
  RUNNER_POOL_MAX,
  WORKER_POOL_MAX,
} from "./config.js";

// The configuration of a deployment that holds several workspaces (ADR-0363): a control database
// named in place of the one database, never beside it, and what is and is not read with it. A
// deployment of one console reads exactly what it read before.

const DATABASE_URL = "postgres://user:not-a-real-password@db.internal:5432/console";
const CONTROL_DATABASE_URL = "postgres://user:not-a-real-password@db.internal:5432/control";
const signIn = {
  PUBLIC_URL: "https://console.example.com",
  AUTH_SECRET: "an-auth-secret-of-at-least-32-characters",
  GITHUB_CLIENT_ID: "client-id-of-the-app",
  GITHUB_CLIENT_SECRET: "client-secret-of-the-app",
};
const workspaces = { CONTROL_DATABASE_URL, ...signIn };
const noFiles = (): string => {
  throw new Error("no file expected");
};

function problemsOf(
  environment: Record<string, string | undefined>,
  load: typeof loadDeployment | typeof loadConfig = loadDeployment,
  readFile: (path: string) => string = noFiles,
): readonly string[] {
  try {
    load(environment, readFile);
  } catch (error) {
    if (error instanceof ConfigError) {
      return error.problems;
    }
    throw error;
  }
  throw new Error("expected the configuration to be rejected");
}

describe("a deployment of one console", () => {
  it("is read as it was: the same configuration, with nothing of workspaces in it", () => {
    for (const environment of [{ DATABASE_URL }, { DATABASE_URL, ...signIn, ADMINS: "ada" }]) {
      const deployment = loadDeployment(environment, noFiles);
      expect(deployment).toEqual(loadConfig(environment, noFiles));
      expect(holdsWorkspaces(deployment)).toBe(false);
      expect(Object.keys(deployment)).not.toContain("control");
    }
    expect(loadDeployment({ DATABASE_URL }, noFiles)).toMatchObject({
      database: { url: DATABASE_URL, poolMax: 10, ca: undefined },
      auth: undefined,
    });
  });

  it("still needs its database, and says so in the words it had", () => {
    expect(problemsOf({})).toEqual(["DATABASE_URL: required"]);
    expect(problemsOf({}, loadConfig)).toEqual(["DATABASE_URL: required"]);
    expect(problemsOf({ ...signIn })).toEqual(["DATABASE_URL: required"]);
    expect(problemsOf({ DATABASE_URL: "", CONTROL_DATABASE_URL: "" })).toEqual([
      "DATABASE_URL: required",
    ]);
  });

  it("reads nothing that only a deployment of several reads", () => {
    expect(
      problemsOf({
        DATABASE_URL,
        WORKSPACE_HOST_PATTERN: "{label}.console.example.com",
        WORKSPACE_CONNECTION_LIMIT: "30",
        ADOPT_DATABASE_URL: DATABASE_URL,
        ADOPT_AUTH_SECRET: signIn.AUTH_SECRET,
      }),
    ).toEqual([
      "WORKSPACE_HOST_PATTERN, WORKSPACE_CONNECTION_LIMIT, ADOPT_DATABASE_URL, ADOPT_AUTH_SECRET: read only with CONTROL_DATABASE_URL set",
    ]);
    expect(
      problemsOf({
        DATABASE_URL,
        WORKSPACE_POOL_MAX: "2",
        WORKSPACE_IDLE_SECONDS: "60",
        WORKSPACES_AWAKE_AT_MOST: "10",
        WORKSPACES_PLUGIN_HOSTS_AT_MOST: "3",
      }),
    ).toEqual([
      "WORKSPACE_POOL_MAX, WORKSPACE_IDLE_SECONDS, WORKSPACES_AWAKE_AT_MOST, WORKSPACES_PLUGIN_HOSTS_AT_MOST: read only with CONTROL_DATABASE_URL set",
    ]);
  });
});

describe("a deployment that holds several workspaces", () => {
  it("names a control database in place of the one database, with signing in configured", () => {
    const deployment = loadDeployment(workspaces, noFiles);
    expect(holdsWorkspaces(deployment)).toBe(true);
    expect(deployment).toMatchObject({
      control: {
        url: CONTROL_DATABASE_URL,
        hostPattern: undefined,
        connectionLimit: 50,
        poolMax: 4,
        idleMs: 300_000,
        awakeAtMost: 100,
        adopt: { databaseUrl: undefined, secret: undefined },
        pluginHostsAtMost: 8,
      },
      database: { poolMax: 10, ca: undefined },
      auth: { secret: signIn.AUTH_SECRET, previousSecret: undefined },
      plugins: { dir: undefined },
    });
    // No address of one board is in it: every workspace has its own, kept in the control database.
    expect(Object.keys(deployment.database)).toEqual(["poolMax", "ca"]);
  });

  it("is never the configuration of one console", () => {
    expect(problemsOf(workspaces, loadConfig)).toEqual([
      "CONTROL_DATABASE_URL: names the control database of several workspaces, where the configuration of one console was asked for",
    ]);
  });

  it("is one or the other, never both", () => {
    expect(problemsOf({ ...workspaces, DATABASE_URL })).toEqual([
      "DATABASE_URL, CONTROL_DATABASE_URL: set one of them: the database of one console, or the control database of several workspaces",
    ]);
  });

  it("needs signing in, whose secret seals what the control database keeps", () => {
    expect(problemsOf({ CONTROL_DATABASE_URL })).toEqual([
      "PUBLIC_URL, AUTH_SECRET: required with CONTROL_DATABASE_URL",
    ]);
    // Half configured, signing in says what it lacks itself, once.
    expect(problemsOf({ CONTROL_DATABASE_URL, PUBLIC_URL: signIn.PUBLIC_URL })).toEqual([
      "AUTH_SECRET: required once signing in is configured",
    ]);
    expect(problemsOf({ ...workspaces, AUTH_SECRET: "hunter2" })).toEqual([
      "AUTH_SECRET: must be at least 32 characters",
    ]);
  });

  it("refuses what would let anyone into every workspace at once", () => {
    expect(problemsOf({ ...workspaces, ADMINS: "ada" })).toEqual([
      "ADMINS: not read with CONTROL_DATABASE_URL, where who is in a workspace is listed in it",
    ]);
    expect(
      problemsOf({
        ...workspaces,
        GOOGLE_CLIENT_ID: "123-example.apps.googleusercontent.com",
        GOOGLE_CLIENT_SECRET: "client-secret-of-the-client",
        GOOGLE_WORKSPACE_DOMAIN: "example.com",
      }),
    ).toEqual([
      "GOOGLE_WORKSPACE_DOMAIN: not read with CONTROL_DATABASE_URL, where who is in a workspace is listed in it",
    ]);
    // Built from parts, so that the secret scan does not take a fixture for a key.
    const armor = (what: string) => `-----${what} RSA PRIVATE KEY-----`;
    expect(
      problemsOf({
        ...workspaces,
        GITHUB_APP_ID: "12345",
        GITHUB_APP_PRIVATE_KEY: `${armor("BEGIN")}\nfixture\n${armor("END")}\n`,
        GITHUB_ORG: "acme",
      }),
    ).toEqual([
      "GITHUB_APP_ID, GITHUB_APP_PRIVATE_KEY, GITHUB_ORG: not read with CONTROL_DATABASE_URL, where who is in a workspace is listed in it",
    ]);
  });

  it("reads the host a new workspace is given, and how many connections its role may hold", () => {
    const deployment = loadDeployment(
      {
        ...workspaces,
        WORKSPACE_HOST_PATTERN: "{label}.Console.Example.com",
        WORKSPACE_CONNECTION_LIMIT: "40",
      },
      noFiles,
    );
    expect(holdsWorkspaces(deployment) && deployment.control).toEqual({
      url: CONTROL_DATABASE_URL,
      hostPattern: "{label}.console.example.com",
      connectionLimit: 40,
      poolMax: 4,
      idleMs: 300_000,
      awakeAtMost: 100,
      adopt: { databaseUrl: undefined, secret: undefined },
      pluginHostsAtMost: 8,
    });
    for (const pattern of [
      "console.example.com",
      "{label}",
      "{label}.",
      "{label}-console.example.com",
      "w.{label}.example.com",
      "{label}.{label}.example.com",
      "{label}.example.com:443",
      "{label}.exa mple.com",
      "https://{label}.example.com",
      `{label}.${"a".repeat(200)}.com`,
    ]) {
      expect(problemsOf({ ...workspaces, WORKSPACE_HOST_PATTERN: pattern }), pattern).toEqual([
        "WORKSPACE_HOST_PATTERN: must be {label} and a domain after it, such as {label}.console.example.com",
      ]);
    }
    for (const limit of ["3", "0", "-1", "10001", "many", "4.5"]) {
      const [problem, ...more] = problemsOf({ ...workspaces, WORKSPACE_CONNECTION_LIMIT: limit });
      expect(problem, limit).toMatch(/^WORKSPACE_CONNECTION_LIMIT: /);
      expect(more).toEqual([]);
    }
  });

  it("holds the control database's address to one a workspace's own can be made from", () => {
    for (const address of [
      CONTROL_DATABASE_URL,
      "postgresql://user:not-a-real-password@db.internal/control",
      "postgres://user:not-a-real-password@[::1]:5432/control?sslmode=require",
      "postgres://user:not%2Da%2Dreal%2Dpassword@db.internal:5432/control?application_name=x",
    ]) {
      const deployment = loadDeployment({ ...workspaces, CONTROL_DATABASE_URL: address }, noFiles);
      expect(holdsWorkspaces(deployment) && deployment.control.url, address).toBe(address);
    }
    for (const address of [
      // The host among the parameters, as a socket's path is written, or with nobody before it.
      "postgres://user:not-a-real-password@/control?host=/var/run/postgresql",
      "postgresql:///control?host=db.internal&user=user&password=not-a-real-password",
      "postgres://user:not-a-real-password@db.internal/control?host=other.internal",
      "postgres://user:not-a-real-password@db.internal/control?hostaddr=192.0.2.1",
      "postgres://user:not-a-real-password@db.internal/control?port=6432",
      // Several hosts.
      "postgres://user:not-a-real-password@db1.internal,db2.internal/control",
      "postgres://user:not-a-real-password@db1.internal:5432,db2.internal:5432/control",
      // Nobody to sign in as, nothing to sign in with, or no database.
      "postgres://db.internal:5432/control",
      "postgres://user@db.internal:5432/control",
      "postgres://user:not-a-real-password@db.internal:5432",
      "postgres://user:not-a-real-password@db.internal:5432/",
      // More than a database after the host.
      "postgres://user:not-a-real-password@db.internal:5432/control/other",
      // Who signs in, or to what, said a second time among the parameters.
      "postgres://user:not-a-real-password@db.internal/control?user=other",
      "postgres://user:not-a-real-password@db.internal/control?password=not-a-real-password",
      "postgres://user:not-a-real-password@db.internal/control?dbname=other",
      "postgres://user:not-a-real-password@db.internal/control?service=other",
    ]) {
      expect(problemsOf({ ...workspaces, CONTROL_DATABASE_URL: address }), address).toEqual([
        "CONTROL_DATABASE_URL: must name one host, with a user and a password before it and a database after it, as postgres://user:password@host:5432/database, and none of them among its parameters: the address of each workspace's database is made from it",
      ]);
    }
    // One console's own address is read as it was.
    expect(
      loadDeployment({ DATABASE_URL: "postgresql:///console?host=/var/run/postgresql" }, noFiles),
    ).toMatchObject({ database: { url: "postgresql:///console?host=/var/run/postgresql" } });
  });

  it("reads the plugins the operator installed, which every workspace turns on for itself", () => {
    const deployment = loadDeployment({ ...workspaces, PLUGINS_DIR: "/plugins" }, noFiles);
    expect(holdsWorkspaces(deployment) && deployment.plugins.dir).toBe("/plugins");
  });

  it("reads what a process keeps of a workspace: its connections, how long, and how many at once", () => {
    const deployment = loadDeployment(
      {
        ...workspaces,
        WORKSPACE_POOL_MAX: "2",
        WORKSPACE_IDLE_SECONDS: "60",
        WORKSPACES_AWAKE_AT_MOST: "10",
        WORKSPACES_PLUGIN_HOSTS_AT_MOST: "3",
      },
      noFiles,
    );
    expect(holdsWorkspaces(deployment) && deployment.control).toMatchObject({
      poolMax: 2,
      idleMs: 60_000,
      awakeAtMost: 10,
      pluginHostsAtMost: 3,
    });
    for (const [name, values] of [
      ["WORKSPACE_POOL_MAX", ["0", "-1", "201", "some", "1.5"]],
      ["WORKSPACE_IDLE_SECONDS", ["0", "-1", "86401", "soon"]],
      ["WORKSPACES_AWAKE_AT_MOST", ["0", "-1", "10001", "all"]],
      ["WORKSPACES_PLUGIN_HOSTS_AT_MOST", ["0", "1", "1001", "all"]],
    ] as const) {
      for (const value of values) {
        const [problem, ...more] = problemsOf({ ...workspaces, [name]: value });
        expect(problem, `${name}=${value}`).toMatch(new RegExp(`^${name}: `));
        expect(more).toEqual([]);
      }
    }
  });

  it("has one process alone hold no more at a workspace's database than its user may: the pool, the one that listens, and the worker's", () => {
    const holding = (more: Record<string, string>) => ({
      ...workspaces,
      WORKSPACE_CONNECTION_LIMIT: "20",
      ...more,
    });
    const fitting: Record<string, string>[] = [
      { WORKSPACE_POOL_MAX: "19" },
      { WORKSPACE_POOL_MAX: "15", WORKER_IN_PROCESS: "true" },
      { WORKSPACE_POOL_MAX: "11", WORKER_IN_PROCESS: "true", PLUGINS_DIR: "/plugins" },
      { WORKSPACE_POOL_MAX: "19", PLUGINS_DIR: "/plugins" },
      { WORKSPACE_POOL_MAX: "3", WORKSPACE_CONNECTION_LIMIT: "4" },
    ];
    for (const fits of fitting) {
      expect(holdsWorkspaces(loadDeployment(holding(fits), noFiles))).toBe(true);
    }
    expect(problemsOf(holding({ WORKSPACE_POOL_MAX: "20" }))).toEqual([
      "WORKSPACE_POOL_MAX: one process would hold 21 connections to a workspace's database (20 of its pool and 1 that listens), and WORKSPACE_CONNECTION_LIMIT lets its user hold 20",
    ]);
    // The pool where nothing says how large it is.
    expect(problemsOf(holding({ WORKSPACE_CONNECTION_LIMIT: "4" }))).toEqual([
      "WORKSPACE_POOL_MAX: one process would hold 5 connections to a workspace's database (4 of its pool and 1 that listens), and WORKSPACE_CONNECTION_LIMIT lets its user hold 4",
    ]);
    expect(problemsOf(holding({ WORKSPACE_POOL_MAX: "16", WORKER_IN_PROCESS: "true" }))).toEqual([
      "WORKSPACE_POOL_MAX: one process would hold 21 connections to a workspace's database (16 of its pool, 1 that listens and 4 for the worker's work), and WORKSPACE_CONNECTION_LIMIT lets its user hold 20",
    ]);
    // The plugins' pass is apart from the other jobs', over connections of its own.
    expect(
      problemsOf(
        holding({ WORKSPACE_POOL_MAX: "12", WORKER_IN_PROCESS: "true", PLUGINS_DIR: "/plugins" }),
      ),
    ).toEqual([
      "WORKSPACE_POOL_MAX: one process would hold 21 connections to a workspace's database (12 of its pool, 1 that listens and 8 for the worker's work), and WORKSPACE_CONNECTION_LIMIT lets its user hold 20",
    ]);
  });

  it("lets a workspace's user hold, by default, what a whole deployment opens in the middle of a rollout", () => {
    const deployment = loadDeployment(workspaces, noFiles);
    if (!holdsWorkspaces(deployment)) {
      throw new Error("read as one console");
    }
    const { connectionLimit, poolMax } = deployment.control;
    const api = poolMax + 1;
    // The plugins of a quiet workspace have a pass of their own (ADR-0372).
    const worker = 2 * WORKER_POOL_MAX;
    const runner = RUNNER_POOL_MAX + RUNNER_API_POOL_MAX + 1;
    // The new processes are up before the old ones end; of the runners one works at a time.
    expect(2 * (2 * api + worker) + 2 + runner).toBeLessThanOrEqual(connectionLimit);
    // The runner is in no sum a process is refused by: it fits within the least limit there may be.
    expect(problemsOf({ ...workspaces, WORKSPACE_CONNECTION_LIMIT: String(runner - 1) })).toEqual([
      expect.stringMatching(/^WORKSPACE_CONNECTION_LIMIT: /),
    ]);
  });

  it("refuses what says something of one console alone, each with what stands in its place", () => {
    expect(problemsOf({ ...workspaces, WORKSPACE_NAME: "Acme", DATABASE_POOL_MAX: "33" })).toEqual([
      "DATABASE_POOL_MAX: not read with CONTROL_DATABASE_URL: WORKSPACE_POOL_MAX says how many connections a process keeps for each workspace",
      "WORKSPACE_NAME: not read with CONTROL_DATABASE_URL: each workspace has a name of its own, given as it is made (admin workspace new --name)",
    ]);
    // Set to nothing is not set, as everywhere; and one console reads both.
    expect(
      holdsWorkspaces(
        loadDeployment({ ...workspaces, WORKSPACE_NAME: "", DATABASE_POOL_MAX: "" }, noFiles),
      ),
    ).toBe(true);
    expect(
      loadDeployment({ DATABASE_URL, WORKSPACE_NAME: "Acme", DATABASE_POOL_MAX: "33" }, noFiles),
    ).toMatchObject({ workspace: { name: "Acme" }, database: { poolMax: 33 } });
  });

  it("reads the console that is taken in for one run, from files too, and says neither in a problem", () => {
    const deployment = loadDeployment(
      {
        ...workspaces,
        ADOPT_DATABASE_URL: DATABASE_URL,
        ADOPT_AUTH_SECRET_FILE: "/run/secrets/old",
      },
      (path) => {
        expect(path).toBe("/run/secrets/old");
        return `${"o".repeat(32)}\n`;
      },
    );
    expect(holdsWorkspaces(deployment) && deployment.control.adopt).toEqual({
      databaseUrl: DATABASE_URL,
      secret: "o".repeat(32),
    });
    expect(
      problemsOf({
        ...workspaces,
        ADOPT_DATABASE_URL: "mysql://user:hunter2-secret@db/x",
        ADOPT_AUTH_SECRET: "hunter2",
      }),
    ).toEqual([
      "ADOPT_DATABASE_URL: must be a postgres:// connection string",
      "ADOPT_AUTH_SECRET: must be at least 32 characters",
    ]);
    // A password with a character of the address's own is no address, and is not said either.
    expect(
      problemsOf({ ...workspaces, ADOPT_DATABASE_URL: "postgres://user:hunter2/secret@db/x" }),
    ).toEqual([
      "ADOPT_DATABASE_URL: must be an address, with what is no letter or digit in its password written as %XX",
    ]);
  });

  it("takes the control database's address from a file, and never says it in a problem", () => {
    const deployment = loadDeployment(
      { ...signIn, CONTROL_DATABASE_URL_FILE: "/run/secrets/control" },
      (path) => {
        expect(path).toBe("/run/secrets/control");
        return `${CONTROL_DATABASE_URL}\n`;
      },
    );
    expect(holdsWorkspaces(deployment) && deployment.control.url).toBe(CONTROL_DATABASE_URL);
    const leak = problemsOf({
      ...signIn,
      CONTROL_DATABASE_URL: "mysql://user:hunter2-secret@db/x",
    });
    expect(leak).toEqual(["CONTROL_DATABASE_URL: must be a postgres:// connection string"]);
    expect(
      problemsOf({
        ...workspaces,
        CONTROL_DATABASE_URL: `${CONTROL_DATABASE_URL}?sslmode=require`,
        DATABASE_CA: "-----BEGIN CERTIFICATE-----\nfixture\n-----END CERTIFICATE-----",
      }),
    ).toEqual([
      "CONTROL_DATABASE_URL: sslmode cannot be set together with DATABASE_CA; remove them from the URL",
    ]);
  });
});
