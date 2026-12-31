import { randomBytes } from "node:crypto";
import process from "node:process";
import { Client } from "pg";
import { pino } from "pino";
import { describe, expect, it } from "vitest";
import { createSecrets } from "../auth/secrets.js";
import { listOperatorActs } from "../db/control/audit.js";
import {
  findWorkspaceRow,
  setWorkspaceState,
  type WorkspaceRow,
} from "../db/control/workspaces.js";
import { latestMigration } from "../db/migrate.js";
import { workspacesOf } from "../testing/workspaces.js";
import { runWorkspaceAdmin, WORKSPACE_ADMIN_USAGE } from "./admin.js";
import { openWorkspaceKeys, type WorkspaceKeys } from "./keys.js";
import { MIGRATE_USAGE, runWorkspacesRole, VERIFY_USAGE } from "./roles.js";

// The words an operator says of one workspace of a deployment (ADR-0369), against real
// databases: `migrate reseal --workspace`, `admin workspace rotate`, `verify --workspace` and
// `admin list | grant | revoke --workspace` each reach the database of the workspace named, under
// its own secret, and no other's.

const deployment = workspacesOf(process.env.TEST_DATABASE_URL, ["acme", "globex"]);
const LATEST = latestMigration()?.tag ?? "none";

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

const { logger, lines } = logged();
const run = (role: "migrate" | "verify" | "admin", words: readonly string[]) =>
  runWorkspacesRole(deployment.config, logger, role, words);

/** The `admin` words said at a time the test names: the end of a rotation reads how old its turn is. */
const adminAt = (when: Date, words: readonly string[]) =>
  runWorkspaceAdmin(deployment.config, words, { clock: { now: () => when }, logger });
const minutes = (after: number): Date => new Date(Date.UTC(2026, 4, 4, 9, after));

const rowOf = async (slug: string): Promise<WorkspaceRow> => {
  const row = await findWorkspaceRow(deployment.control, { slug });
  if (row === undefined) {
    throw new Error(`no workspace is called ${slug}`);
  }
  return row;
};

const keysOf = (row: WorkspaceRow): WorkspaceKeys => {
  const keys = openWorkspaceKeys(deployment.config, row);
  if (keys === undefined) {
    throw new Error("the workspace's keys do not open");
  }
  return keys;
};

/** Runs statements at a workspace's database as the server's superuser. */
async function at<T>(row: WorkspaceRow, work: (session: Client) => Promise<T>): Promise<T> {
  const session = new Client({ connectionString: deployment.adminUrlOf(row.databaseName) });
  await session.connect();
  try {
    return await work(session);
  } finally {
    await session.end();
  }
}

/** Keeps a value sealed in a workspace's database, as its board keeps the token of its pack. */
const keep = (row: WorkspaceRow, sealed: string): Promise<unknown> =>
  at(row, (session) =>
    session.query("update workspaces set pack_token = $1, pack_token_set_at = now()", [sealed]),
  );

const kept = (row: WorkspaceRow): Promise<string> =>
  at(
    row,
    async (session) =>
      (await session.query<{ sealed: string }>("select pack_token as sealed from workspaces"))
        .rows[0]?.sealed ?? "",
  );

/** A whole rotation of one workspace, over a real server on a machine that has other work: a bound for one that hangs. */
const TURNING_MS = 180_000;

describe("the rotation of one workspace's secret", () => {
  it("turns it, seals the workspace's values again and forgets the one before, while another's values still open", {
    timeout: TURNING_MS,
  }, async () => {
    const acme = await rowOf("acme");
    const globex = await rowOf("globex");
    const was = keysOf(acme);
    const ofAcme = `the token of acme ${randomBytes(6).toString("hex")}`;
    const ofGlobex = `the token of globex ${randomBytes(6).toString("hex")}`;
    await keep(acme, createSecrets(was.secret).seal("pack-token", ofAcme));
    const globexSealed = createSecrets(keysOf(globex).secret).seal("pack-token", ofGlobex);
    await keep(globex, globexSealed);

    // No rotation of it is under way: there is nothing to seal again, and nothing to forget.
    expect(await run("migrate", ["reseal", "--workspace", "acme"])).toEqual({
      refused: true,
      said: "acme keeps no secret before its own: admin workspace rotate acme turns its secret first",
    });
    expect(await run("admin", ["workspace", "rotate", "acme", "--forget"])).toEqual({
      refused: true,
      said: "acme keeps no secret before its own: nothing to forget",
    });

    // Turned: a new secret, and the one it had beside it, under which its value still opens.
    expect(await adminAt(minutes(0), ["workspace", "rotate", "acme"])).toEqual({
      refused: false,
      said: "acme has a new secret, and keeps the one before beside it: once every process has read the registry again, within a minute, run migrate reseal --workspace acme. admin workspace rotate acme --forget ends the rotation, and is heard from 2026-05-04T09:05:00.000Z on",
    });
    const turned = await rowOf("acme");
    const turning = keysOf(turned);
    expect(turning.previousSecret).toBe(was.secret);
    expect(turning.secret).not.toBe(was.secret);
    expect(turning.databaseUrl).toBe(was.databaseUrl);
    expect(createSecrets(turning.secret).open("pack-token", await kept(acme))).toBeUndefined();
    expect(
      createSecrets(turning.secret, turning.previousSecret).open("pack-token", await kept(acme)),
    ).toBe(ofAcme);
    expect(await adminAt(minutes(1), ["workspace", "rotate", "acme"])).toEqual({
      refused: true,
      said: "acme keeps a secret before its own already: migrate reseal --workspace acme, then admin workspace rotate acme --forget, end that rotation first",
    });

    // Its database behind this build's schema, as one a rollout left behind: neither word reads
    // a value of it, each says what to run first, and no secret is forgotten.
    const forget = ["workspace", "rotate", "acme", "--forget"];
    const behind = {
      refused: true,
      said: `the database of acme does not hold this build's schema yet (${LATEST}): run migrate first`,
    };
    const newest = await at(
      acme,
      async (session) =>
        (
          await session.query<{ hash: string; created_at: string }>(
            "delete from drizzle.__drizzle_migrations where created_at = (select max(created_at) from drizzle.__drizzle_migrations) returning hash, created_at",
          )
        ).rows[0],
    );
    try {
      expect(await run("migrate", ["reseal", "--workspace", "acme"])).toEqual(behind);
      expect(await adminAt(minutes(1), forget)).toEqual(behind);
    } finally {
      await at(acme, (session) =>
        session.query(
          "insert into drizzle.__drizzle_migrations (hash, created_at) values ($1, $2)",
          [newest?.hash, newest?.created_at],
        ),
      );
    }
    // Its database away, each ends as a failure, and not as a refusal of what was asked.
    const name = deployment.admin.escapeIdentifier(acme.databaseName);
    await deployment.admin.query(`alter database ${name} allow_connections false`);
    try {
      await expect(run("migrate", ["reseal", "--workspace", "acme"])).rejects.toThrow(
        "the database of acme does not answer",
      );
      await expect(adminAt(minutes(1), forget)).rejects.toThrow(
        "the database of acme does not answer",
      );
    } finally {
      await deployment.admin.query(`alter database ${name} allow_connections true`);
    }
    expect(await rowOf("acme")).toEqual(turned);
    expect(createSecrets(turning.secret).open("pack-token", await kept(acme))).toBeUndefined();

    // Sealed again: the new secret alone opens it.
    expect(await run("migrate", ["reseal", "--workspace", "acme"])).toEqual({ left: 0 });
    expect(lines.at(-1)).toMatchObject({
      msg: "sealed again",
      slug: "acme",
      resealed: 1,
      left: 0,
      kinds: { workspacePackTokens: { values: 1, resealed: 1 } },
    });
    expect(createSecrets(turning.secret).open("pack-token", await kept(acme))).toBe(ofAcme);

    // A process that read the registry before the turn seals under the secret before still.
    const late = `a token kept late ${randomBytes(6).toString("hex")}`;
    const lateSealed = createSecrets(was.secret).seal("pack-token", late);
    await keep(acme, lateSealed);
    // Too soon after the turn, the secret before is kept whatever its values say, and no value
    // is read: such a process may not have read the registry again yet.
    expect(
      await adminAt(new Date(minutes(5).getTime() - 1), [
        "workspace",
        "rotate",
        "acme",
        "--forget",
      ]),
    ).toEqual({
      refused: true,
      said: "the secret of acme was turned at 2026-05-04T09:00:00.000Z, and the one before is kept until 2026-05-04T09:05:00.000Z whatever is asked: until then a process may hold the registry as it read it before, and write under that secret. Run migrate reseal --workspace acme meanwhile, and these words after",
    });
    expect(await rowOf("acme")).toEqual(turned);
    expect(await kept(acme)).toBe(lateSealed);

    // Old enough, its own sealing finds what that process wrote: sealed again, and the secret
    // before still kept, since whoever wrote it may write once more.
    expect(await adminAt(minutes(5), ["workspace", "rotate", "acme", "--forget"])).toEqual({
      refused: true,
      said: "1 value of acme still opened under its secret before alone, and was sealed again now: a process wrote under it since the last sealing, or none had run. The secret before is kept: run these words again in a few minutes, and it is forgotten once a sealing finds none",
    });
    expect(await rowOf("acme")).toEqual(turned);
    expect(createSecrets(turning.secret).open("pack-token", await kept(acme))).toBe(late);

    // A value written while it is read, here by a database that takes no change to it, is left
    // under the secret before: kept again.
    const later = `a token kept later ${randomBytes(6).toString("hex")}`;
    const laterSealed = createSecrets(was.secret).seal("pack-token", later);
    await keep(acme, laterSealed);
    await at(acme, async (session) => {
      await session.query(
        "create function fixture_keeps() returns trigger language plpgsql as $$ begin return null; end $$",
      );
      await session.query(
        "create trigger fixture_keeps before update on workspaces for each row execute function fixture_keeps()",
      );
    });
    try {
      expect(await adminAt(minutes(6), ["workspace", "rotate", "acme", "--forget"])).toEqual({
        refused: true,
        said: "1 value of acme still open under its secret before alone, written while they were read: a process writes under it now. The secret before is kept: run these words again in a few minutes",
      });
    } finally {
      await at(acme, async (session) => {
        await session.query("drop trigger fixture_keeps on workspaces");
        await session.query("drop function fixture_keeps()");
      });
    }
    expect(await rowOf("acme")).toEqual(turned);
    expect(await kept(acme)).toBe(laterSealed);
    expect(await adminAt(minutes(7), ["workspace", "rotate", "acme", "--forget"])).toMatchObject({
      refused: true,
      said: expect.stringContaining("was sealed again now"),
    });
    expect(await rowOf("acme")).toEqual(turned);

    // A sealing that finds nothing the secret before opened: forgotten.
    expect(await adminAt(minutes(8), ["workspace", "rotate", "acme", "--forget"])).toEqual({
      refused: false,
      said: "acme keeps its one secret, and the one before no more",
    });
    const after = await rowOf("acme");
    expect(after).toMatchObject({
      secretSealed: turned.secretSealed,
      secretPreviousSealed: null,
      state: "active",
    });
    expect(keysOf(after)).toEqual({ ...turning, previousSecret: undefined });
    expect(createSecrets(turning.secret).open("pack-token", await kept(acme))).toBe(later);

    // The other workspace was not read: its row and its value are what they were, and open.
    expect(await rowOf("globex")).toEqual(globex);
    expect(await kept(globex)).toBe(globexSealed);
    expect(createSecrets(keysOf(globex).secret).open("pack-token", await kept(globex))).toBe(
      ofGlobex,
    );
    expect(createSecrets(turning.secret).open("pack-token", await kept(globex))).toBeUndefined();

    // The operator's record says each act in the order it was done, and no secret.
    const acts = (await listOperatorActs(deployment.control))
      .filter((act) => act.workspaceId === acme.id && act.act !== "workspace new")
      .sort((a, b) => a.id.localeCompare(b.id));
    expect(acts.map((act) => [act.act, act.outcome, act.detail])).toEqual([
      ["workspace reseal", "refused", { slug: "acme" }],
      ["workspace rotate forget", "refused", { slug: "acme" }],
      ["workspace rotate", "done", { slug: "acme" }],
      ["workspace rotate", "refused", { slug: "acme" }],
      ["workspace reseal", "refused", { slug: "acme" }],
      ["workspace rotate forget", "refused", { slug: "acme" }],
      ["workspace reseal", "done", { slug: "acme", left: 0, resealed: 1 }],
      ["workspace rotate forget", "refused", { slug: "acme" }],
      ["workspace rotate forget", "refused", { slug: "acme", left: 0, resealed: 1 }],
      ["workspace rotate forget", "refused", { slug: "acme", left: 1, resealed: 0 }],
      ["workspace rotate forget", "refused", { slug: "acme", left: 0, resealed: 1 }],
      ["workspace rotate forget", "done", { slug: "acme", left: 0, resealed: 0 }],
    ]);
    // The turn stands in the record at the time it was made, which is where its end reads it.
    expect(acts[2]?.at).toEqual(minutes(0));
    const written = JSON.stringify(await listOperatorActs(deployment.control));
    for (const secret of [was.secret, turning.secret, ofAcme, late, later]) {
      expect(written).not.toContain(secret);
    }
  });

  it("keeps the secret before for as long after every turn, and not after the first alone", {
    timeout: TURNING_MS,
  }, async () => {
    const forget = ["workspace", "rotate", "acme", "--forget"];
    expect((await rowOf("acme")).secretPreviousSealed).toBeNull();
    // Two turns, each ended before the next, an hour between them.
    for (const [turnedAt, words] of [
      [60, "2026-05-04T10:00:00.000Z, and the one before is kept until 2026-05-04T10:05:00.000Z"],
      [120, "2026-05-04T11:00:00.000Z, and the one before is kept until 2026-05-04T11:05:00.000Z"],
    ] as const) {
      expect(await adminAt(minutes(turnedAt), ["workspace", "rotate", "acme"])).toMatchObject({
        refused: false,
      });
      const turned = await rowOf("acme");
      expect(await run("migrate", ["reseal", "--workspace", "acme"])).toEqual({ left: 0 });
      // Nothing opens under it any more, and it is kept: a process may write under it still.
      expect(await adminAt(new Date(minutes(turnedAt + 5).getTime() - 1), forget)).toMatchObject({
        refused: true,
        said: expect.stringContaining(`the secret of acme was turned at ${words}`),
      });
      expect(await rowOf("acme")).toEqual(turned);
      expect(await adminAt(minutes(turnedAt + 5), forget)).toMatchObject({ refused: false });
      expect((await rowOf("acme")).secretPreviousSealed).toBeNull();
    }
  });

  it("is of a workspace that is there, and said in words that are read", async () => {
    expect(await run("migrate", ["reseal", "--workspace", "nobody"])).toEqual({
      refused: true,
      said: "no workspace is called nobody: admin workspace list says which there are",
    });
    expect(await run("admin", ["workspace", "rotate", "nobody"])).toEqual({
      refused: true,
      said: "no workspace is called nobody: admin workspace list says which there are",
    });
    // Both refusals stand in the operator's record, of no workspace.
    expect(
      (await listOperatorActs(deployment.control, 2)).map((act) => [
        act.act,
        act.outcome,
        act.workspaceId,
        act.detail,
      ]),
    ).toEqual([
      ["workspace rotate", "refused", null, { slug: "nobody" }],
      ["workspace reseal", "refused", null, { slug: "nobody" }],
    ]);

    // Half made, or being taken away, a workspace is worked on by no word that names one.
    const globex = await rowOf("globex");
    try {
      for (const [state, said] of [
        [
          "making",
          "globex is half made, and served to nobody: finish it with admin workspace new globex <login> --host globex.console.example.com",
        ],
        ["deleting", "globex is being taken away"],
      ] as const) {
        await setWorkspaceState(deployment.control, globex.id, state);
        for (const [role, words] of [
          ["verify", ["--workspace", "globex"]],
          ["migrate", ["reseal", "--workspace", "globex"]],
          ["admin", ["list", "--workspace", "globex"]],
          ["admin", ["workspace", "rotate", "globex"]],
          ["admin", ["workspace", "rotate", "globex", "--forget"]],
        ] as const) {
          expect(await run(role, words), `${state}: ${role} ${words.join(" ")}`).toEqual({
            refused: true,
            said,
          });
        }
      }
      // Suspended or closed, it is: what an operator does to one is not serving it.
      for (const state of ["suspended", "closed"] as const) {
        await setWorkspaceState(deployment.control, globex.id, state);
        expect(await run("verify", ["--workspace", "globex"]), state).toEqual({ left: 0 });
        expect(await run("admin", ["list", "--workspace", "globex"]), state).toMatchObject({
          refused: false,
        });
      }
    } finally {
      await setWorkspaceState(deployment.control, globex.id, "active");
    }
    for (const words of [
      ["--workspace", "acme"],
      ["reseal", "--workspace"],
      ["reseal", "--workspace", "acme", "--workspace", "globex"],
      ["reseal", "acme"],
      ["everything"],
    ]) {
      expect(await run("migrate", words), words.join(" ")).toMatchObject({
        usage: expect.stringContaining(MIGRATE_USAGE),
      });
    }
    expect(await run("migrate", ["reseal", "--workspace", "Acme"])).toEqual({
      usage: `${MIGRATE_USAGE}: a workspace's short name is lowercase letters, digits and hyphens, forty at most, a letter or a digit first and last`,
    });
    for (const words of [
      ["workspace", "rotate"],
      ["workspace", "rotate", "acme", "globex"],
      ["workspace", "rotate", "acme", "--forget", "--forget"],
      ["workspace", "rotate", "acme", "--now"],
    ]) {
      expect(await run("admin", words), words.join(" ")).toEqual({ usage: WORKSPACE_ADMIN_USAGE });
    }
  });
});

describe("verify, where a deployment holds several workspaces", () => {
  it("checks the transcript of the workspace named, and of none without the name", async () => {
    expect(await run("verify", [])).toEqual({ usage: VERIFY_USAGE });
    expect(await run("verify", ["2026-11"])).toEqual({ usage: VERIFY_USAGE });
    expect(await run("verify", ["--workspace", "acme"])).toEqual({ left: 0 });
    expect(lines.at(-1)).toMatchObject({ msg: "transcript verified", slug: "acme", broken: 0 });
    expect(await run("verify", ["--workspace", "acme", "2026-11"])).toEqual({ left: 1 });
    expect(lines.at(-1)).toMatchObject({ slug: "acme", away: ["2026-11"] });
    expect(await run("verify", ["2026-1", "--workspace", "acme"])).toEqual({
      usage: `${VERIFY_USAGE}: a month is named as 2026-11: 2026-1 is not`,
    });
    expect(await run("verify", ["--workspace", "nobody"])).toEqual({
      refused: true,
      said: "no workspace is called nobody: admin workspace list says which there are",
    });
    expect(await run("verify", ["--workspace", "acme'; --"])).toEqual({
      usage: `${VERIFY_USAGE}: a workspace's short name is lowercase letters, digits and hyphens, forty at most, a letter or a digit first and last`,
    });
  });

  it("reads the database of the workspace named, and no other's", async () => {
    const globex = await rowOf("globex");
    const name = deployment.admin.escapeIdentifier(globex.databaseName);
    await deployment.admin.query(`alter database ${name} allow_connections false`);
    try {
      await expect(run("verify", ["--workspace", "globex"])).rejects.toThrow();
      expect(await run("verify", ["--workspace", "acme"])).toEqual({ left: 0 });
    } finally {
      await deployment.admin.query(`alter database ${name} allow_connections true`);
    }
    expect(await run("verify", ["--workspace", "globex"])).toEqual({ left: 0 });
  });
});

describe("who administers a workspace, where a deployment holds several", () => {
  it("is kept by the words of a single console, of the workspace named", async () => {
    const globex = await rowOf("globex");
    for (const words of [["list"], ["grant", "grace"], ["revoke", "grace"], []]) {
      expect(await run("admin", words), words.join(" ")).toEqual({
        usage: WORKSPACE_ADMIN_USAGE,
      });
    }
    expect(WORKSPACE_ADMIN_USAGE).toContain("--workspace <slug>");
    expect(await run("admin", ["grant", "grace", "--workspace", "globex"])).toEqual({
      refused: false,
      said: "grace is let in, and made an administrator at the first sign-in",
    });
    // Listed in the one, and not in the other.
    expect(await run("admin", ["--workspace", "globex", "list"])).toEqual({
      refused: false,
      said: "no administrator has signed in yet\nmade administrators at their first sign-in:\n  ada (gh)\n  grace (gh)",
    });
    expect(await run("admin", ["list", "--workspace", "acme"])).toEqual({
      refused: false,
      said: "no administrator has signed in yet\nmade administrators at their first sign-in:\n  ada (gh)",
    });
    expect(await run("admin", ["revoke", "grace", "--workspace", "globex"])).toEqual({
      refused: false,
      said: "the grant to grace, who never signed in, is taken back",
    });
    expect(await run("admin", ["revoke", "grace", "--workspace", "globex"])).toMatchObject({
      refused: true,
    });

    // Each act is in the operator's record, with the workspace and no login.
    const acts = (await listOperatorActs(deployment.control, 5)).reverse();
    expect(acts.map((act) => [act.act, act.outcome, act.workspaceId, act.detail])).toEqual([
      ["admin grant", "done", globex.id, { slug: "globex" }],
      ["admin list", "done", globex.id, { slug: "globex" }],
      ["admin list", "done", (await rowOf("acme")).id, { slug: "acme" }],
      ["admin revoke", "done", globex.id, { slug: "globex" }],
      ["admin revoke", "refused", globex.id, { slug: "globex" }],
    ]);
    expect(JSON.stringify(await listOperatorActs(deployment.control))).not.toContain("grace");
  });

  it("refuses words it does not read, and a workspace that is not there or not made", async () => {
    expect(await run("admin", ["grant", "--workspace", "globex"])).toEqual({
      usage: WORKSPACE_ADMIN_USAGE,
    });
    expect(await run("admin", ["grant", "not a login", "--workspace", "globex"])).toEqual({
      usage: "not a login is no login at the git host and no address at Google",
    });
    expect(await run("admin", ["list", "--workspace", "Globex"])).toEqual({
      usage:
        "a workspace's short name is lowercase letters, digits and hyphens, forty at most, a letter or a digit first and last",
    });
    expect(await run("admin", ["list", "--workspace", "globex", "--workspace", "acme"])).toEqual({
      usage: WORKSPACE_ADMIN_USAGE,
    });
    expect(await run("admin", ["list", "--workspace", "nobody"])).toEqual({
      refused: true,
      said: "no workspace is called nobody: admin workspace list says which there are",
    });
    expect((await listOperatorActs(deployment.control, 1))[0]).toMatchObject({
      act: "admin list",
      outcome: "refused",
      workspaceId: null,
      detail: { slug: "nobody" },
    });
  });
});
