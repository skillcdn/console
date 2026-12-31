import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { pino } from "pino";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WorkspacesConfig } from "../config/config.js";
import { CONNECT_MS, createDatabase } from "../db/client.js";
import { findWorkspaceRow } from "../db/control/workspaces.js";
import { migrateDatabase } from "../db/migrate.js";
import { ensureWorkspace } from "../db/queries/workspaces.js";
import { runAdmin } from "../roles/admin.js";
import { runMigrate } from "../roles/migrate.js";
import { runReseal } from "../roles/reseal.js";
import { runVerify } from "../roles/verify.js";
import type { Role } from "../roles.js";
import { connections } from "../testing/connections.js";
import { workspacesOf } from "../testing/workspaces.js";
import type { WorkspaceStep } from "./admin.js";
import { runWorkspacesRole } from "./roles.js";
import { workspaceConfigOf } from "./unit-config.js";

// How long an operator's word waits for the server to take a connection, over every word there
// is: a server that is busy, or that somebody holds up, takes seconds to let a session in, and a
// word that gives up before then leaves its work half done. Each word runs to its end against
// real databases, and every connection the process opens for it is asked how long it would have
// waited. A word that is new has no line here, and this file does not compile until it has one.

const deployment = workspacesOf(process.env.TEST_DATABASE_URL, ["acme", "globex"]);
const logger = pino({ level: "silent" });
/** Every word, one after the other, the making of a workspace and of a console among them. */
const WORDS_MS = 300_000;

afterEach(() => {
  vi.restoreAllMocks();
});

type Word = Exclude<WorkspaceStep, { readonly usage: string }>["step"];
/** The roles an operator runs by hand, or a rollout does, beside `admin`: they end by themselves. */
type Run = Exclude<Role, "api" | "worker" | "runner" | "admin">;

describe("an operator's word", () => {
  it("waits as long where the console is one of its own", { timeout: WORDS_MS }, async () => {
    const row = await findWorkspaceRow(deployment.control, { slug: "acme" });
    const unit = row === undefined ? undefined : workspaceConfigOf(deployment.config, row);
    if (unit?.auth === undefined) {
      throw new Error("the workspace is not there");
    }
    const { auth } = unit;
    const each: Record<Run | "admin" | "reseal", () => Promise<unknown>> = {
      admin: () => runAdmin(unit, ["list"]),
      verify: () => runVerify(unit, logger, []),
      migrate: () => runMigrate(unit, logger),
      reseal: () =>
        runReseal(
          { ...unit, auth: { ...auth, previousSecret: randomBytes(36).toString("base64url") } },
          logger,
        ),
    };
    for (const [word, run] of Object.entries(each)) {
      const opened = connections();
      await run();
      vi.restoreAllMocks();
      expect(opened.length, word).toBeGreaterThan(0);
      expect(
        opened.filter(({ waits }) => waits < CONNECT_MS),
        word,
      ).toEqual([]);
    }
  });

  it("waits as long as any other for each connection it opens, whichever word it is", {
    timeout: WORDS_MS,
  }, async () => {
    const { admin, config, controlRole, run } = deployment;
    const folder = await mkdtemp(join(tmpdir(), "console-words-"));
    // A console of its own, for the word that takes one in: started once, and empty.
    const former = `console_test_${run}_former`;
    const password = randomBytes(18).toString("base64url");
    deployment.dropLater("role", former);
    deployment.dropLater("database", former);
    await admin.query(
      `create role "${former}" with login password ${admin.escapeLiteral(password)}`,
    );
    await admin.query(`create database "${former}" owner "${former}"`);
    await admin.query(`grant "${former}" to "${controlRole}" with inherit true, set false`);
    const formerUrl = deployment.urlOf(former, former, password);
    await migrateDatabase(formerUrl);
    const single = createDatabase({ connectionString: formerUrl, maxConnections: 1 });
    await ensureWorkspace(single, { name: "Umbrella", now: new Date(), rename: false });
    await single.close();

    const adopting = deployment.configWith({
      ADOPT_DATABASE_URL: formerUrl,
      ADOPT_AUTH_SECRET: randomBytes(36).toString("base64url"),
    });
    const turned = deployment.configWith({
      AUTH_SECRET: randomBytes(36).toString("base64url"),
      AUTH_SECRET_PREVIOUS: config.auth.secret,
    });
    type Said = readonly [words: readonly string[], config?: WorkspacesConfig];
    const said: Record<Word, readonly Said[]> & Record<Run, readonly Said[]> = {
      list: [[["workspace", "list"]]],
      check: [[["workspace", "check"]]],
      limits: [[["workspace", "limits", "acme"]]],
      operator: [
        [["operator", "list"]],
        [["operator", "grant", "bob"]],
        [["operator", "revoke", "bob"]],
      ],
      suspend: [[["workspace", "suspend", "acme"]]],
      close: [[["workspace", "close", "acme"]]],
      resume: [[["workspace", "resume", "acme"]]],
      members: [
        [["list", "--workspace", "acme"]],
        [["grant", "bob", "--workspace", "acme"]],
        [["revoke", "bob", "--workspace", "acme"]],
      ],
      rotate: [[["workspace", "rotate", "globex"]]],
      export: [[["workspace", "export", "acme", "--to", join(folder, "acme.txt")]]],
      new: [[["workspace", "new", "hooli", "ada", "--host", "hooli.console.example.com"]]],
      delete: [
        [["workspace", "close", "hooli"]],
        [["workspace", "delete", "hooli", "--confirm", "hooli", "--now"]],
      ],
      adopt: [
        [["workspace", "adopt", "umbrella", "--host", "umbrella.console.example.com"], adopting],
      ],
      verify: [[["--workspace", "acme"]]],
      // The last of them all: what the control database keeps opens under the new secret from then on.
      migrate: [[[]], [["reseal", "--workspace", "globex"]], [["reseal"], turned]],
    };
    try {
      for (const [word, each] of Object.entries(said)) {
        for (const [words, by] of each) {
          const role = word === "migrate" || word === "verify" ? word : "admin";
          const opened = connections();
          const answered = await runWorkspacesRole(by ?? config, logger, role, words);
          vi.restoreAllMocks();
          const asked = [role, ...words].join(" ");
          // Run to its end, or what it opens after where it stopped is not among them.
          expect(
            "left" in answered ? answered.left : "usage" in answered ? answered.usage : 0,
            asked,
          ).toBe(0);
          expect("said" in answered && answered.refused ? answered.said : "", asked).toBe("");
          expect(opened.length, asked).toBeGreaterThan(0);
          expect(
            opened.filter(({ waits }) => waits < CONNECT_MS),
            asked,
          ).toEqual([]);
        }
      }
    } finally {
      await admin.query(`revoke "${former}" from "${controlRole}"`);
      await rm(folder, { recursive: true, force: true });
    }
  });
});
