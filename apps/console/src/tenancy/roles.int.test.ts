import { randomBytes } from "node:crypto";
import process from "node:process";
import { Client } from "pg";
import { pino } from "pino";
import { describe, expect, it } from "vitest";
import { ConfigError } from "../config/config.js";
import { readSchemaTarget } from "../db/control/meta.js";
import { getControlSchemaStatus, latestControlMigration } from "../db/control/migrate.js";
import { latestMigration } from "../db/migrate.js";
import { deploymentOf } from "../testing/workspaces.js";
import { WORKSPACE_ADMIN_USAGE } from "./admin.js";
import { MIGRATE_USAGE, runWorkspacesRole, VERIFY_USAGE } from "./roles.js";

// The roles of the image where the deployment names a control database (ADR-0363): what each
// does over it, and that none treats it as a board's.

const deployment = deploymentOf(process.env.TEST_DATABASE_URL, { migrated: false });
/** One whose address signs in as a superuser of the server, before anything ran over it. */
const almighty = deploymentOf(process.env.TEST_DATABASE_URL, { migrated: false, superuser: true });
const LATEST = latestMigration()?.tag ?? "none";
/** The control database's own, whichever this build ships last. */
const CONTROL = latestControlMigration()?.tag ?? "none";

/** A logger that keeps what it was told, a line an entry. */
function logged(): { logger: pino.Logger; lines: Record<string, unknown>[] } {
  const lines: Record<string, unknown>[] = [];
  return {
    lines,
    logger: pino(
      { level: "info" },
      { write: (line: string) => void lines.push(JSON.parse(line) as Record<string, unknown>) },
    ),
  };
}

describe("the roles of a deployment that holds several workspaces", () => {
  it("admin says the control database lacks its schema, before migrate ran", async () => {
    const { logger } = logged();
    expect(
      await runWorkspacesRole(deployment.config, logger, "admin", ["workspace", "list"]),
    ).toEqual({
      refused: true,
      said: `the control database is not reachable, or does not hold this build's schema yet (${CONTROL}): run migrate first`,
    });
    // The words that name one workspace say so too, and write nothing there: its record is
    // not made yet.
    const behind = {
      refused: true,
      said: `the control database does not hold this build's schema yet (${CONTROL}): run migrate first`,
    };
    expect(
      await runWorkspacesRole(deployment.config, logger, "verify", ["--workspace", "acme"]),
    ).toEqual(behind);
    expect(
      await runWorkspacesRole(deployment.config, logger, "migrate", [
        "reseal",
        "--workspace",
        "acme",
      ]),
    ).toEqual(behind);
  });

  it("verify and migrate reseal of a workspace end as a failure where the control database does not answer", async () => {
    const { logger } = logged();
    // The control database at a port nothing listens at.
    const address = new URL(deployment.config.control.url);
    address.port = "1";
    const away = {
      ...deployment.config,
      control: { ...deployment.config.control, url: address.href },
    };
    for (const [role, words] of [
      ["verify", ["--workspace", "acme"]],
      ["migrate", ["reseal", "--workspace", "acme"]],
    ] as const) {
      // Not the answer of a transcript that does not hold, or of a value left under the secret
      // before: whoever watches the code would be told of one when a server was restarted.
      await expect(runWorkspacesRole(away, logger, role, words), role).rejects.toThrow(
        "the control database does not answer",
      );
    }
    // An `admin` word says it and refuses, as a single console's does over its database.
    expect(await runWorkspacesRole(away, logger, "admin", ["list", "--workspace", "acme"])).toEqual(
      {
        refused: true,
        said: `the control database is not reachable, or does not hold this build's schema yet (${CONTROL}): run migrate first`,
      },
    );
  });

  it("migrate writes nothing where the control database's role is a superuser", async () => {
    const { logger, lines } = logged();
    const refused = runWorkspacesRole(almighty.config, logger, "migrate", []);
    await expect(refused).rejects.toBeInstanceOf(ConfigError);
    await expect(refused).rejects.toThrow("the control database's role is a superuser");
    expect(lines).toEqual([]);
    const session = new Client({ connectionString: almighty.adminUrlOf(almighty.controlDatabase) });
    await session.connect();
    try {
      const { rows } = await session.query(
        "select (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname !~ '^pg_' and n.nspname <> 'information_schema') as relations, (select array_agg(nspname::text order by 1) from pg_namespace where nspname !~ '^pg_' and nspname <> 'information_schema') as schemas",
      );
      expect(rows).toEqual([{ relations: 0, schemas: ["public"] }]);
    } finally {
      await session.end();
    }
  });

  it("migrate brings the control database to this build's schema and closes it to every other role", async () => {
    const { logger, lines } = logged();
    const public_ = async (): Promise<boolean> =>
      (
        await deployment.admin.query(
          "select exists (select 1 from aclexplode(coalesce(d.datacl, acldefault('d', d.datdba))) a where a.grantee = 0 and a.privilege_type = 'CONNECT') as open from pg_database d where d.datname = $1",
          [deployment.controlDatabase],
        )
      ).rows[0].open;
    expect(await public_()).toBe(true);
    expect(await runWorkspacesRole(deployment.config, logger, "migrate", [])).toEqual({ left: 0 });
    expect(await getControlSchemaStatus(deployment.control)).toMatchObject({ current: true });
    expect(await public_()).toBe(false);
    expect(lines.map((line) => line.msg)).toEqual([
      "control migrations applied",
      "the control database is closed to every role but its own",
      "workspaces migrated",
    ]);
    expect(lines[0]).toMatchObject({ latest: CONTROL });
    // The rollout over the workspaces, of which there is none yet: its target is written.
    expect(lines[2]).toMatchObject({ target: LATEST, workspaces: 0, migrated: 0, behind: [] });
    expect(await readSchemaTarget(deployment.control)).toBe(LATEST);
    // Run again, it finds nothing to do.
    expect(await runWorkspacesRole(deployment.config, logger, "migrate", [])).toEqual({ left: 0 });
    expect(await runWorkspacesRole(deployment.config, logger, "migrate", ["everything"])).toEqual({
      usage: MIGRATE_USAGE,
    });
  });

  it("admin reads the words of workspaces, and a single console's only of a workspace that is named", async () => {
    const { logger } = logged();
    expect(
      await runWorkspacesRole(deployment.config, logger, "admin", ["workspace", "list"]),
    ).toEqual({
      refused: false,
      said: "no workspace yet: make the first with admin workspace new <slug> <login>",
    });
    for (const words of [["list"], ["grant", "ada"], ["revoke", "ada"], []]) {
      expect(await runWorkspacesRole(deployment.config, logger, "admin", words)).toEqual({
        usage: WORKSPACE_ADMIN_USAGE,
      });
    }
  });

  it("migrate reseal reads the secret before, and is a setting at fault without it", async () => {
    const { logger, lines } = logged();
    await expect(
      runWorkspacesRole(deployment.config, logger, "migrate", ["reseal"]),
    ).rejects.toBeInstanceOf(ConfigError);
    const rotating = deployment.configWith({
      AUTH_SECRET_PREVIOUS: randomBytes(36).toString("base64url"),
    });
    expect(await runWorkspacesRole(rotating, logger, "migrate", ["reseal"])).toEqual({ left: 0 });
    expect(lines.at(-1)).toMatchObject({
      msg: "sealed again",
      resealed: 0,
      left: 0,
      kinds: {
        workspaceDatabasePasswords: { values: 0 },
        workspaceDatabaseAddresses: { values: 0 },
        workspaceSecrets: { values: 0 },
        workspaceSecretsBefore: { values: 0 },
      },
    });
  });

  it("verify names the workspace it checks, and reads nothing without the name", async () => {
    const { logger } = logged();
    expect(await runWorkspacesRole(deployment.config, logger, "verify", [])).toEqual({
      usage: VERIFY_USAGE,
    });
  });

  it("refuses an api whose origin is an address, as a setting at fault, before it asks any database", async () => {
    const { logger } = logged();
    const refused = runWorkspacesRole(
      deployment.configWith({ PUBLIC_URL: "https://203.0.113.7" }),
      logger,
      "api",
      [],
    );
    await expect(refused).rejects.toBeInstanceOf(ConfigError);
    await expect(refused).rejects.toThrow("PUBLIC_URL: with CONTROL_DATABASE_URL it is");
    // And made nothing there for it.
    const { rows } = await deployment.admin.query(
      "select count(*)::int as sessions from pg_stat_activity where datname = $1 and application_name in ('console-api', 'console-worker', 'console-listener')",
      [deployment.controlDatabase],
    );
    expect(rows).toEqual([{ sessions: 0 }]);
  });
});
