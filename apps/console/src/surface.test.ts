import { generateKeyPairSync } from "node:crypto";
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
  AUTH_SECRET: "0123456789abcdef0123456789abcdef",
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
        "where they are a closed list, its bounds and its pattern. A name in _FILE names a file",
        "that holds the value. A variable not listed is not read.",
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
