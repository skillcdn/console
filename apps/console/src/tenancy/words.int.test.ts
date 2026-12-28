import { randomBytes } from "node:crypto";
import process from "node:process";
import { Client } from "pg";
import { pino } from "pino";
import { describe, expect, it } from "vitest";
import { createSecrets } from "../auth/secrets.js";
import { listOperatorActs } from "../db/control/audit.js";
import { findWorkspaceRow, type WorkspaceRow } from "../db/control/workspaces.js";
import { workspacesOf } from "../testing/workspaces.js";
import { WORKSPACE_ADMIN_USAGE } from "./admin.js";
import { openWorkspaceKeys, type WorkspaceKeys } from "./keys.js";
import { MIGRATE_USAGE, runWorkspacesRole, VERIFY_USAGE } from "./roles.js";

// The words an operator says of one workspace of a deployment (ADR-0369), against real
// databases: `migrate reseal --workspace`, `admin workspace rotate`, `verify --workspace` and
// `admin list | grant | revoke --workspace` each reach the database of the workspace named, under
// its own secret, and no other's.

const deployment = workspacesOf(process.env.TEST_DATABASE_URL, ["acme", "globex"]);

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

describe("the rotation of one workspace's secret", () => {
  it("turns it, seals the workspace's values again and forgets the one before, while another's values still open", async () => {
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
    expect(await run("admin", ["workspace", "rotate", "acme"])).toEqual({
      refused: false,
      said: "acme has a new secret, and keeps the one before beside it: once every process has read the registry again, within a minute, run migrate reseal --workspace acme, then admin workspace rotate acme --forget",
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
    expect(await run("admin", ["workspace", "rotate", "acme"])).toEqual({
      refused: true,
      said: "acme keeps a secret before its own already: migrate reseal --workspace acme, then admin workspace rotate acme --forget, end that rotation first",
    });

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

    // Forgotten, with what a process sealed under the one before meanwhile sealed again first.
    const late = `a token kept late ${randomBytes(6).toString("hex")}`;
    await keep(acme, createSecrets(was.secret).seal("pack-token", late));
    expect(await run("admin", ["workspace", "rotate", "acme", "--forget"])).toEqual({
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
    expect(createSecrets(turning.secret).open("pack-token", await kept(acme))).toBe(late);

    // The other workspace was not read: its row and its value are what they were, and open.
    expect(await rowOf("globex")).toEqual(globex);
    expect(await kept(globex)).toBe(globexSealed);
    expect(createSecrets(keysOf(globex).secret).open("pack-token", await kept(globex))).toBe(
      ofGlobex,
    );
    expect(createSecrets(turning.secret).open("pack-token", await kept(globex))).toBeUndefined();

    // The operator's record says each act, and no secret.
    const acts = (await listOperatorActs(deployment.control, 5)).reverse();
    expect(acts.map((act) => [act.act, act.outcome, act.workspaceId, act.detail])).toEqual([
      ["workspace rotate forget", "refused", acme.id, { slug: "acme" }],
      ["workspace rotate", "done", acme.id, { slug: "acme" }],
      ["workspace rotate", "refused", acme.id, { slug: "acme" }],
      ["workspace reseal", "done", acme.id, { slug: "acme", left: 0 }],
      ["workspace rotate forget", "done", acme.id, { slug: "acme", left: 0 }],
    ]);
    const written = JSON.stringify(await listOperatorActs(deployment.control));
    for (const secret of [was.secret, turning.secret, ofAcme, late]) {
      expect(written).not.toContain(secret);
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
