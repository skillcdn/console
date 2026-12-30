import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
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
/** What the image itself sets a variable to, for whoever leaves it out. */
const ofTheImage = (name: string): string | undefined =>
  new RegExp(`^(?:ENV| ) *${name}=(\\S+)`, "m").exec(
    readFileSync(new URL("../../../deploy/Dockerfile", import.meta.url), "utf8"),
  )?.[1];
/**
 * What a variable stands for where it is left out, as deploy/README.md says it, and what an
 * installation that never set it would lose the day it stood for something else. Every variable
 * the image reads is in this list or in one of the two under it, and in one alone.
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
  RUNNER_REGISTRY_URL: [
    started.runner.registry,
    "https://registry.npmjs.org",
    "the products its accounts at the console are run with, which are fetched there",
  ],
  S3_CREDENTIALS: [
    started.blobs.bucket?.credentials.kind,
    "keys",
    "its bucket, whose requests its keys sign",
  ],
  S3_KEY_PREFIX: [
    started.blobs.bucket?.keyPrefix,
    "",
    "every file it keeps, each at the key it was written to",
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
  SKILLS_DIR: [ofTheImage("SKILLS_DIR"), "/app/packs", "the packs the image and its mounts hold"],
  TRUSTED_PROXIES: [
    http.trustedProxies,
    [],
    "what keeps a client from naming an address of its own: nobody is believed unnamed",
  ],
  WEB_ROOT: [ofTheImage("WEB_ROOT"), "/app/web", "its pages"],
  WORKER_IN_PROCESS: [
    started.worker.inProcess,
    false,
    "its worker's work done once, by the worker beside its api",
  ],
  WORKSPACE_NAME: [started.workspace.name, "Console", "the name its people know it by"],
};
/**
 * What stands for nothing where it is left out: a part that is not set up, a bound nobody set,
 * or a setting another one takes the place of. The day one stands for something, each
 * installation that left it out has what it never asked for. Its line of the record,
 * `left out = nothing`, is gone then, whichever of the other two lists its name goes to, and the
 * check of what was released asks for the mark (scripts/check-version-line.mjs, `surfaceProblems`).
 */
const STANDS_FOR_NOTHING = [
  "ADOPT_AUTH_SECRET",
  "ADOPT_DATABASE_URL",
  "AUTH_SECRET",
  "AUTH_SECRET_PREVIOUS",
  "AWS_CONTAINER_AUTHORIZATION_TOKEN",
  "AWS_CONTAINER_AUTHORIZATION_TOKEN_FILE",
  "AWS_CONTAINER_CREDENTIALS_FULL_URI",
  "AWS_CONTAINER_CREDENTIALS_RELATIVE_URI",
  "CLIENT_CITY_HEADER",
  "CLIENT_COUNTRY_HEADER",
  "CLIENT_REGION_HEADER",
  "CONTROL_DATABASE_URL",
  "DATABASE_CA",
  "DATABASE_URL",
  "GITHUB_APP_ID",
  "GITHUB_APP_PRIVATE_KEY",
  "GITHUB_CLIENT_ID",
  "GITHUB_CLIENT_SECRET",
  "GITHUB_ORG",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "GOOGLE_WORKSPACE_DOMAIN",
  "PLUGINS_DIR",
  "PLUGIN_FILE_BYTES_AT_MOST",
  "PROJECT_FILE_BYTES_AT_MOST",
  "PROXY_HEADERS",
  "PUBLIC_URL",
  "RUNNER_DATA_DIR",
  "S3_ACCESS_KEY_ID",
  "S3_BUCKET",
  "S3_ENDPOINT",
  "S3_SECRET_ACCESS_KEY",
  "S3_SESSION_TOKEN",
  "SKILLS_ADDRESS",
  "TOKEN_DAYS_AT_MOST",
  "WORKSPACE_HOST_PATTERN",
  "WORKSPACE_LIMIT_SETS",
];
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
  "RUNNER_CALLS_AT_ONCE",
  "RUNNER_CALLS_A_WORKSPACE",
  "RUN_ENDED_AFTER_HOURS",
  "SESSION_HISTORY_DAYS",
  "SESSION_TTL_DAYS",
  "SHUTDOWN_GRACE_SECONDS",
  "TASK_ARCHIVE_AFTER_DAYS",
  "TRANSCRIPT_PUT_AWAY_AFTER_DAYS",
  "WORKSPACES_AWAKE_AT_MOST",
  "WORKSPACES_PLUGIN_HOSTS_AT_MOST",
  "WORKSPACE_CONNECTION_LIMIT",
  "WORKSPACE_IDLE_SECONDS",
  "WORKSPACE_POOL_MAX",
];

/**
 * What an installation made with `deploy/compose.yaml` goes by, as it stands under a key of the
 * file, and what it would lose with the file of a release that said it otherwise: one line among
 * those there, or, as a list, all that stands there, where a line more would take as much away.
 */
const COMPOSED: readonly (readonly [
  under: readonly string[],
  stands: string | RegExp | readonly string[],
  lost: string,
])[] = [
  [
    ["name"],
    ["skillcdn-console"],
    "its database: the volume is made under this name, so under another one it comes up empty beside the one that holds its work",
  ],
  [["volumes"], "postgres-data:", "its database, which is in the volume of this name"],
  [
    ["volumes", "postgres-data"],
    [],
    "its database: with a name of its own under the key, a driver or a folder, the volume is another one, and empty",
  ],
  [
    ["services", "postgres", "volumes"],
    ["- postgres-data:/var/lib/postgresql"],
    "its database: the server would find its directory empty and begin another",
  ],
  [
    ["services", "postgres", "image"],
    /^\$\{POSTGRES_IMAGE:-postgres:18\./,
    "its database until somebody moves it by hand: the files of the volume are read by the major that wrote them and by no other",
  ],
  [
    ["services", "postgres", "environment"],
    [
      "POSTGRES_USER: console",
      `POSTGRES_PASSWORD: \${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD}`,
      "POSTGRES_DB: console",
    ],
    "its database: the user and the database were made under these names with the volume, in the directory the server's image goes by",
  ],
  [
    ["x-console", "environment"],
    [
      `DATABASE_URL: postgres://console:\${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD}@postgres:5432/console`,
      'WORKER_IN_PROCESS: "true"',
      "SKILLS_DIR: /app/packs",
    ],
    "its database, which is asked for by the user, the password and the name it was made with, or all that its worker does, since it runs none beside its api, or its packs; and with a line more the setting of that name its operator wrote, which gives way to what stands here",
  ],
  [
    ["x-console", "env_file"],
    ["- path: .env", "  required: false"],
    "every setting its operator wrote, and with a file more the ones that file says otherwise",
  ],
  [
    ["services", "api", "ports"],
    `- "\${CONSOLE_BIND:-127.0.0.1}:\${CONSOLE_PORT:-11199}:11199"`,
    "the address its proxy passes requests to, or what keeps the port from the network around it",
  ],
  [
    ["services", "api", "volumes"],
    `- \${PACKS_PATH:-./packs}:/app/packs/\${PACKS_OWNER:-org}:ro`,
    "the packs its projects are bound to at /local/org/<name>",
  ],
  [
    ["services"],
    "postgres:",
    "its backups, which ask the service of this name for the database, and the host its console asks",
  ],
  [
    ["services"],
    "api:",
    "the way to its administrators' role and to its log, and its port, which the container of this name holds until it is taken down",
  ],
  [
    ["services"],
    "migrate:",
    "what its operator reads and runs again where a release did not come up",
  ],
  [
    ["services"],
    "runner:",
    "the agent accounts it runs itself, which its operator asks for by the profile of this name",
  ],
  [
    ["services", "runner", "profiles"],
    ['["runner"]'],
    "the agent accounts it runs itself, which COMPOSE_PROFILES=runner in its settings starts",
  ],
  [
    ["services", "runner", "volumes"],
    ["- runner-data:/app/runner"],
    "what the agent accounts it runs itself have on their disk",
  ],
  [["volumes"], "runner-data:", "what the agent accounts it runs itself have on their disk"],
];

/** What stands under a key of the compose file, a line each, as deep as it is within it and without the comments. */
function under(file: string, keys: readonly string[]): readonly string[] {
  let lines = file.split("\n").filter((line) => !/^\s*(?:#|$)/.test(line));
  for (const key of keys) {
    const at = lines.findIndex((line) => line === `${key}:` || line.startsWith(`${key}: `));
    const rest = at < 0 ? [] : lines.slice(at + 1);
    const next = rest.findIndex((line) => !line.startsWith("  "));
    const value = (lines[at] ?? "").slice(key.length + 2).replace(/^&\S+\s*/, "");
    lines = [
      ...(value === "" ? [] : [value]),
      ...rest.slice(0, next < 0 ? undefined : next).map((line) => line.slice(2)),
    ];
  }
  return lines;
}

/** The services the commands of a text ask `docker compose` for. */
const servicesOf = (text: string): readonly string[] =>
  [
    ...text.matchAll(
      /\bcompose (exec|run|ps|logs|stop)((?: --?[a-z-]+(?: (?:running|\d+)(?= ))?)*)((?: [a-z]+)*)/g,
    ),
  ].flatMap(([, verb = "", , words = ""]) => {
    const named = words.split(" ").filter((word) => word !== "");
    // After the service come the words of what is run in it.
    return verb === "exec" || verb === "run" ? named.slice(0, 1) : named;
  });

describe("an installation that moves to the next release", () => {
  it("finds what it left out standing for what it did, and for nothing where it did", async () => {
    const variables = environmentNames();
    expect(
      [...Object.keys(LEFT_OUT), ...STANDS_FOR_NOTHING, ...PROMISED_TO_NOBODY].sort(),
      "A variable the image reads is in none of the three lists, or in two, or one is read no more: whoever adds it says what stands for it where it is left out",
    ).toEqual(variables.map(({ name }) => name).sort());
    // The default of the schema, or one the reading of it falls back on.
    const config = await readFile(new URL("./config/config.ts", import.meta.url), "utf8");
    const standing = variables.filter(
      ({ name, said }) =>
        said.default !== undefined ||
        ofTheImage(name) !== undefined ||
        new RegExp(`\\benv\\.${name} \\?\\? (?!preset\\?\\.\\w+,)`).test(config),
    );
    // Fewer, and neither is read as it is written.
    expect(standing.length).toBeGreaterThan(30);
    const names = standing.map(({ name }) => name);
    expect(
      names.filter((name) => STANDS_FOR_NOTHING.includes(name)),
      "An installation that sets none of these would have what it never asked for",
    ).toEqual([]);
    // `ADMINS` is no number: it was given up, and is read once still for whoever set it (ADR-0244).
    expect(
      PROMISED_TO_NOBODY.filter((name) => !names.includes(name) && name !== "ADMINS"),
      "One with no default is no number that is tuned: it is among those that stand for nothing, which the record writes down",
    ).toEqual([]);
    for (const [name, [stands, was, lost]] of Object.entries(LEFT_OUT)) {
      expect(stands, `An installation that sets no ${name} would lose ${lost}`).toEqual(was);
    }
  });

  it("finds its database, its settings and its address where the compose file had them", async () => {
    const file = await readFile(new URL("../../../deploy/compose.yaml", import.meta.url), "utf8");
    for (const [keys, stands, lost] of COMPOSED) {
      const lines = under(file, keys);
      const said = `An installation made with compose.yaml would lose ${lost} (${keys.join(".")})`;
      if (stands instanceof RegExp) {
        expect(lines.join("\n"), said).toMatch(stands);
      } else if (typeof stands === "string") {
        expect(lines, said).toContain(stands);
      } else {
        expect(lines, said).toEqual(stands);
      }
    }
  });

  it("finds each service where the scripts and the pages beside the compose file ask for it", async () => {
    const folder = new URL("../../../deploy/", import.meta.url);
    const services = under(await readFile(new URL("compose.yaml", folder), "utf8"), ["services"]);
    const asked = new Set<string>();
    for (const name of (await readdir(folder)).filter((one) => /\.(?:sh|md|mjs)$/.test(one))) {
      for (const service of servicesOf(await readFile(new URL(name, folder), "utf8"))) {
        asked.add(service);
        expect(services, `${name} asks docker compose for the service ${service}`).toContain(
          `${service}:`,
        );
      }
    }
    expect([...asked].sort()).toEqual(["api", "migrate", "postgres"]);
  });
});

/** How long a duration of a compose file is, in milliseconds: `1m30s`, or with a unit twice. */
const durationOf = (said: string): number =>
  [...said.matchAll(/(\d+)(ms|s|m|h)(?![a-z])/g)].reduce(
    (sum, [, count, unit]) =>
      sum + Number(count) * ({ ms: 1, s: 1_000, m: 60_000, h: 3_600_000 }[unit as string] ?? 0),
    0,
  );

// Docker kills a container this long after it told it to stop, where its file says nothing.
const DOCKERS_OWN_MS = 10_000;

describe("a compose file that runs the console", () => {
  it("lets a role told to stop end by itself, whatever grace its settings give it", async () => {
    const folder = new URL("../../../deploy/", import.meta.url);
    const { http } = loadDeployment({ DATABASE_URL: VALUES.DATABASE_URL });
    const roles: string[] = [];
    for (const name of (await readdir(folder)).filter((one) => /^compose.*\.ya?ml$/.test(one))) {
      const [, services = ""] = (await readFile(new URL(name, folder), "utf8")).split(
        /^services:\n/m,
      );
      for (const service of services.split(/^(?= {2}[\w-]+:\n)/m)) {
        if (!/<<: \*console|image: .*console/.test(service)) {
          continue;
        }
        // The image's own command is the api. The other roles end by themselves and take no signal.
        const role = /command: \["([a-z]+)"/.exec(service)?.[1] ?? "api";
        if (!["api", "worker", "runner"].includes(role)) {
          continue;
        }
        roles.push(`${name}: ${role}`);
        const [, bound] = /^ {4}stop_grace_period: (.+)$/m.exec(service) ?? [];
        for (const grace of [undefined, "1", "600"]) {
          const said = bound?.replace(
            /\$\{SHUTDOWN_GRACE_SECONDS:-(\d+)\}/,
            (_all, left: string) => grace ?? left,
          );
          const graceMs = grace === undefined ? http.shutdownGraceMs : Number(grace) * 1_000;
          // It has ended less than a second after its grace (deploy/README.md, "Process contract").
          expect(
            said === undefined ? DOCKERS_OWN_MS : durationOf(said),
            `${name} kills the ${role} at ${said ?? "docker's own bound"}, with a grace of ${graceMs} ms`,
          ).toBeGreaterThanOrEqual(graceMs + 1_000);
        }
      }
    }
    expect(roles).toEqual(expect.arrayContaining(["compose.yaml: api", "compose.yaml: runner"]));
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
        "is left out, which may be nothing, but for the numbers that are tuned from release to",
        "release. A name in _FILE names a file that holds the value. A variable not listed is",
        "not read.",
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
            ...(STANDS_FOR_NOTHING.includes(name) ? [`${name} left out = nothing`] : []),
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
