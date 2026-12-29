import { generateKeyPairSync } from "node:crypto";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { ConfigError, environmentNames, loadDeployment } from "./config/config.js";
import { REFUSALS } from "./refusals.js";
import { ADMIN_USAGE } from "./roles/admin.js";
import { IMAGE_EXIT, ROLE_USAGE, ROLES } from "./roles.js";
import { WORKSPACE_ADMIN_USAGE } from "./tenancy/admin.js";
import { MIGRATE_USAGE, VERIFY_USAGE } from "./tenancy/roles.js";
import { expectRecorded, limitsOf } from "./testing/surface.js";

// The image as it declares itself, compared with its record in `surface/`: part of what a
// release keeps (docs/specs/stability.md, ADR-0340). An installation that ran a release runs
// the next with the settings it has: the roles with their words, what a role exits with, the
// variables with the words and the bounds of each, and the settings it starts with.

/** An invented value for each variable the sets below name, each as short as it may be. */
const VALUES: Readonly<Record<string, string>> = {
  DATABASE_URL: "postgres://console:console@localhost:5432/console",
  CONTROL_DATABASE_URL: "postgres://control:control@localhost:5432/control",
  PUBLIC_URL: "https://console.example.com",
  AUTH_SECRET: "a".repeat(32),
  GITHUB_CLIENT_ID: "client",
  GITHUB_CLIENT_SECRET: "secret",
  GITHUB_APP_ID: "1",
  GITHUB_APP_PRIVATE_KEY: generateKeyPairSync("rsa", { modulusLength: 2048 })
    .privateKey.export({ type: "pkcs8", format: "pem" })
    .toString(),
  GITHUB_ORG: "example",
  GOOGLE_CLIENT_ID: "client",
  GOOGLE_CLIENT_SECRET: "secret",
  GOOGLE_WORKSPACE_DOMAIN: "example.com",
  S3_ENDPOINT: "https://storage.example.com",
  S3_BUCKET: "console",
  S3_ACCESS_KEY_ID: "id",
  S3_SECRET_ACCESS_KEY: "secret",
  S3_CREDENTIALS: "platform",
  AWS_CONTAINER_CREDENTIALS_RELATIVE_URI: "/credentials",
};
const SIGN_IN = ["PUBLIC_URL", "AUTH_SECRET"];
const GITHUB = [...SIGN_IN, "GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET"];
const GOOGLE = [...SIGN_IN, "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"];
/** The settings an installation starts with, each set the least of its kind. */
const STARTS_WITH: readonly (readonly string[])[] = [
  ["DATABASE_URL"],
  ["DATABASE_URL", ...GITHUB],
  ["DATABASE_URL", ...GOOGLE],
  ["DATABASE_URL", ...GOOGLE, "GOOGLE_WORKSPACE_DOMAIN"],
  ["DATABASE_URL", ...GITHUB, "GITHUB_APP_ID", "GITHUB_APP_PRIVATE_KEY", "GITHUB_ORG"],
  ["DATABASE_URL", "S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"],
  [
    "DATABASE_URL",
    "S3_ENDPOINT",
    "S3_BUCKET",
    "S3_CREDENTIALS",
    "AWS_CONTAINER_CREDENTIALS_RELATIVE_URI",
  ],
  ["CONTROL_DATABASE_URL", ...GITHUB],
  ["CONTROL_DATABASE_URL", ...GOOGLE],
];

/** What the image refuses of an environment, as it says it, or nothing where it starts. */
function refusedOf(names: readonly string[]): readonly string[] {
  const environment = Object.fromEntries(names.map((name) => [name, VALUES[name]]));
  try {
    loadDeployment(environment);
    return [];
  } catch (error) {
    if (error instanceof ConfigError) {
      return error.problems;
    }
    throw error;
  }
}

/** The settings the defaults below are read beside: signing in at the git host, and a bucket. */
const WITH_A_BUCKET = [
  "DATABASE_URL",
  ...GITHUB,
  "S3_ENDPOINT",
  "S3_BUCKET",
  "S3_ACCESS_KEY_ID",
  "S3_SECRET_ACCESS_KEY",
];
const { http, ...started } = loadDeployment(
  Object.fromEntries(WITH_A_BUCKET.map((name) => [name, VALUES[name]])),
);
/**
 * What a variable stands for where it is left out, as deploy/README.md says it, and what an
 * installation that never set it would lose the day it stood for something else.
 */
const LEFT_OUT: Readonly<Record<string, readonly [stands: unknown, was: unknown, lost: string]>> = {
  ACCESS_LOG: [http.accessLog, true, "the line of its log for each request"],
  CLIENT_IP_HEADER: [
    http.clientIpHeader,
    "x-forwarded-for",
    "the addresses of whoever asks, behind its proxy",
  ],
  GITHUB_API_URL: [
    started.auth?.github?.apiUrl,
    "https://api.github.com",
    "signing in, at the host its app is registered at",
  ],
  GITHUB_WEB_URL: [
    started.auth?.github?.webUrl,
    "https://github.com",
    "signing in, at the host its app is registered at",
  ],
  HOST: [http.host, "0.0.0.0", "every way in from outside its container"],
  LOG_LEVEL: [started.logLevel, "info", "the lines of its log that whoever watches it reads"],
  NODE_ENV: [started.environment, "production", "running as an installation and not as a trial"],
  PORT: [http.port, 11199, "the port its proxy and its health checks ask at"],
  REQUEST_ID_HEADER: [http.requestIdHeader, "x-request-id", "the ids its proxy gives its requests"],
  S3_CREDENTIALS: [
    started.blobs.bucket?.credentials.kind,
    "keys",
    "its bucket, whose requests its keys sign",
  ],
  S3_PATH_STYLE: [started.blobs.bucket?.pathStyle, true, "its bucket, asked for by its path"],
  S3_REGION: [
    started.blobs.bucket?.region,
    "us-east-1",
    "its bucket, whose store checks the region signed",
  ],
  SKILLCDN_URL: [
    started.skills.source,
    "https://skillcdn.ai",
    "the skills its projects are bound to",
  ],
  TRUSTED_PROXIES: [
    http.trustedProxies,
    [],
    "what keeps a client from naming an address of its own: nobody is believed unnamed",
  ],
  WORKER_IN_PROCESS: [
    started.worker.inProcess,
    false,
    "its worker's work done once, by the worker beside its api",
  ],
  WORKSPACE_NAME: [started.workspace.name, "Console", "the name its people know it by"],
};
/**
 * What else has a default: the numbers that are tuned from release to release, which nobody is
 * promised (docs/specs/stability.md, "What is not covered"), and a setting given up (ADR-0244).
 */
const PROMISED_TO_NOBODY = [
  "ADMINS",
  "DATABASE_POOL_MAX",
  "HTTP_KEEP_ALIVE_SECONDS",
  "HTTP_REQUEST_TIMEOUT_SECONDS",
  "PLUGIN_MEMORY_MB_AT_MOST",
  "RUN_ENDED_AFTER_HOURS",
  "SESSION_HISTORY_DAYS",
  "SESSION_TTL_DAYS",
  "SHUTDOWN_GRACE_SECONDS",
  "TASK_ARCHIVE_AFTER_DAYS",
  "TRANSCRIPT_PUT_AWAY_AFTER_DAYS",
];

/**
 * What an installation made with `deploy/compose.yaml` goes by, as a line of the file says it,
 * and what it would lose with the file of a release that said it otherwise.
 */
const COMPOSED: readonly (readonly [line: string, lost: string])[] = [
  [
    "\nname: skillcdn-console\n",
    "its database: the volume is made under this name, so under another one it comes up empty beside the one that holds its work",
  ],
  ["\nvolumes:\n  postgres-data:\n", "its database, which is in the volume of this name"],
  [
    "      - postgres-data:/var/lib/postgresql\n",
    "its database: the server would find its directory empty and begin another",
  ],
  [
    ":-postgres:18.",
    "its database until somebody moves it by hand: the files of the volume are read by the major that wrote them and by no other",
  ],
  ["      POSTGRES_USER: console\n", "its database: the user was made with the volume"],
  ["      POSTGRES_DB: console\n", "its database, which was made under this name with the volume"],
  [
    `postgres://console:\${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD}@postgres:5432/console`,
    "its database, which is asked for by the user, the password and the name it was made with",
  ],
  [
    `"\${CONSOLE_BIND:-127.0.0.1}:\${CONSOLE_PORT:-11199}:11199"`,
    "the address its proxy passes requests to, or what keeps the port from the network around it",
  ],
  [
    '    WORKER_IN_PROCESS: "true"\n',
    "all that its worker does, since it runs none beside its api",
  ],
  [
    `- \${PACKS_PATH:-./packs}:/app/packs/\${PACKS_OWNER:-org}:ro`,
    "the packs its projects are bound to at /local/org/<name>",
  ],
  ["    - path: .env\n", "every setting its operator wrote"],
];

describe("an installation that moves to the next release", () => {
  it("finds what it left out standing for what it did", () => {
    const declared = environmentNames()
      .filter(({ said }) => said.default !== undefined)
      .map(({ name }) => name);
    // A variable whose default stands in neither list is new: whoever adds it says which it is.
    expect(
      declared.filter((name) => LEFT_OUT[name] === undefined && !PROMISED_TO_NOBODY.includes(name)),
    ).toEqual([]);
    for (const [name, [stands, was, lost]] of Object.entries(LEFT_OUT)) {
      expect(stands, `An installation that sets no ${name} would lose ${lost}`).toEqual(was);
    }
  });

  it("finds its database, its settings and its address where the compose file had them", async () => {
    const file = await readFile(new URL("../../../deploy/compose.yaml", import.meta.url), "utf8");
    for (const [line, lost] of COMPOSED) {
      expect(
        file.includes(line),
        `An installation made with compose.yaml would lose ${lost}: ${line.trim()}`,
      ).toBe(true);
    }
  });
});

describe("the surface of the image", () => {
  it("starts with nothing but the settings its record says", () => {
    expect(refusedOf([])).toEqual(["DATABASE_URL: required"]);
    for (const names of STARTS_WITH) {
      expect(names.filter((name) => VALUES[name] === undefined)).toEqual([]);
      expect({ names, refused: refusedOf(names) }).toEqual({ names, refused: [] });
    }
  });

  it("runs the roles, exits with the codes and reads the variables that are recorded", async () => {
    const variables = environmentNames();
    // Fewer, and the schema is not read as it is written.
    expect(variables.length).toBeGreaterThan(40);
    const words = (usages: string) =>
      usages.split(" | ").map((usage) => `role ${usage.replace(/^console /, "")}`);
    await expectRecorded(
      "image",
      [
        "The image as it declares itself (src/roles.ts, src/config/config.ts): the roles its",
        "first word selects, with the words a role reads after it, over one console and then",
        "over several workspaces; what a role exits with beside 0; the least settings it starts",
        "with, which every role reads alike before its own work, and none of them without its",
        "database; and every variable it reads of the environment, with the words it takes",
        "where they are a closed list, its bounds, its pattern, and what it stands for where it",
        "is left out, but for the numbers that are tuned from release to release. A name in _FILE",
        "names a file that holds the value. A variable not listed is not read.",
      ],
      [
        ...ROLES.map((role) => `role ${role}`),
        ...words(ROLE_USAGE.migrate),
        ...words(ROLE_USAGE.verify),
        ...words(ADMIN_USAGE),
        "",
        ...words(MIGRATE_USAGE),
        ...words(VERIFY_USAGE),
        ...words(WORKSPACE_ADMIN_USAGE),
        "",
        ...Object.entries(IMAGE_EXIT).map(([name, code]) => `exits ${code} (${name})`),
        "",
        "nothing set: DATABASE_URL, or CONTROL_DATABASE_URL in its place (required)",
        ...STARTS_WITH.map((names) => `starts with ${names.join(", ")}`),
        "",
        ...variables
          .flatMap(({ name, file, said }) => [
            name,
            ...(file ? [`${name}_FILE`] : []),
            ...limitsOf(name, said),
            ...(LEFT_OUT[name] === undefined
              ? []
              : [`${name} left out = ${JSON.stringify(LEFT_OUT[name][0])}`]),
          ])
          .sort(),
      ],
    );
  });
});

describe("the surface of a refusal", () => {
  it("answers each code with the status that is recorded", async () => {
    await expectRecorded(
      "refusals",
      [
        "The codes the REST API refuses with (src/refusals.ts), each with the status it is",
        "answered with. When each is answered stands in docs/specs/rest/refusals.md; its words",
        "may change in any release. A refusal in a plugin's own words, plugin.<key>.<code>, is",
        "that plugin's, and a code SkillCDN answered, which the console hands on inside an",
        "answer about skills, is SkillCDN's.",
      ],
      Object.entries(REFUSALS)
        .map(([code, status]) => `${code} ${status}`)
        .sort(),
    );
  });
});
