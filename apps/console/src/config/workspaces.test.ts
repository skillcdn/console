import { describe, expect, it } from "vitest";
import { ConfigError, holdsWorkspaces, loadConfig, loadDeployment } from "./config.js";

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
      }),
    ).toEqual([
      "WORKSPACE_HOST_PATTERN, WORKSPACE_CONNECTION_LIMIT: read only with CONTROL_DATABASE_URL set",
    ]);
  });
});

describe("a deployment that holds several workspaces", () => {
  it("names a control database in place of the one database, with signing in configured", () => {
    const deployment = loadDeployment(workspaces, noFiles);
    expect(holdsWorkspaces(deployment)).toBe(true);
    expect(deployment).toMatchObject({
      control: { url: CONTROL_DATABASE_URL, hostPattern: undefined, connectionLimit: 20 },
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

  it("refuses what would let anyone into every workspace at once, and plugins", () => {
    expect(problemsOf({ ...workspaces, ADMINS: "ada" })).toEqual([
      "ADMINS: not read with CONTROL_DATABASE_URL, where who is in a workspace is listed in it and no plugin runs",
    ]);
    expect(
      problemsOf({
        ...workspaces,
        GOOGLE_CLIENT_ID: "123-example.apps.googleusercontent.com",
        GOOGLE_CLIENT_SECRET: "client-secret-of-the-client",
        GOOGLE_WORKSPACE_DOMAIN: "example.com",
        PLUGINS_DIR: "/plugins",
      }),
    ).toEqual([
      "GOOGLE_WORKSPACE_DOMAIN, PLUGINS_DIR: not read with CONTROL_DATABASE_URL, where who is in a workspace is listed in it and no plugin runs",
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
      "GITHUB_APP_ID, GITHUB_APP_PRIVATE_KEY, GITHUB_ORG: not read with CONTROL_DATABASE_URL, where who is in a workspace is listed in it and no plugin runs",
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
