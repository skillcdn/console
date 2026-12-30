import {
  projectPath,
  REST_ROUTES,
  restMeSchema,
  restProjectSchema,
  restTaskSchema,
} from "@skillcdn/console/api";
import { WORKSPACE_TROUBLES } from "@skillcdn/console/front-door/api";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { apiOf, boardOf } from "../../testing/api.js";
import { createFixtureProvider } from "../../testing/fixture-provider.js";
import { drizzleOf } from "../client.js";
import { agentRunners, people, pluginJobs, runs } from "../schema.js";
import { readFigures } from "./figures.js";

// The numbers of a workspace that leave it for its deployment's operator (ADR-0367), over a board
// with one of everything they count: that each trouble is counted under its own name, and that
// nothing a runner says of itself but a version is passed on. How an operator is answered them is
// held in `operator.int.test.ts`.

const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider("gh")],
  admins: ["alice"],
  listed: ["alice"],
});
const { readAs, sendAs } = apiOf(h);
const db = () => drizzleOf(h.database);

const NOW = new Date("2026-12-30T09:00:00.000Z");
const HOUR_MS = 60 * 60_000;
const before = (ms: number): Date => new Date(NOW.getTime() - ms);
const asked = { heardSince: before(HOUR_MS), endedSince: before(7 * 24 * HOUR_MS) };
/** What a runner says in the place of its version: an agent's words, which an operator is not to read. */
const SENTENCE = "0.9.0, and the keeper of the hives is allergic";

let workspaceId: string;
let aliceId: string;
let made = 0;

/** An agent account whose runner said this of itself. */
async function runner(said: {
  readonly runner?: string;
  readonly reason?: string;
  readonly heardAt?: Date;
  readonly status?: "deactivated";
}): Promise<void> {
  made += 1;
  const [account] = await db()
    .insert(people)
    .values({
      workspaceId,
      kind: "agent",
      host: "gh",
      hostAccountId: null,
      login: `desk-${made}`,
      handle: `desk-${made}`,
      avatarParts: { set: 1, palette: 3, ground: 0, form: 1, material: 0, accent: 0, vein: 7 },
      managerId: aliceId,
      ...(said.status === undefined ? {} : { status: said.status, deactivatedAt: NOW }),
    })
    .returning({ id: people.id });
  await db()
    .insert(agentRunners)
    .values({
      personId: account?.id ?? "",
      runner: said.runner ?? null,
      reason: said.reason ?? null,
      heardAt: said.heardAt ?? null,
    });
}

beforeAll(async () => {
  const alice = await h.signIn("alice");
  aliceId = (await readAs(restMeSchema, alice, REST_ROUTES.me)).person?.id ?? "";
  const [row] = await db()
    .select({ workspaceId: people.workspaceId })
    .from(people)
    .where(eq(people.id, aliceId));
  workspaceId = row?.workspaceId ?? "";
  await h.project(alice, { key: "ops", name: "Operations", visibility: "workspace" });
  const project = await readAs(restProjectSchema, alice, projectPath("ops"));
  const task = await sendAs(restTaskSchema, alice, "POST", projectPath("ops", "tasks"), {
    title: "Move the hives",
  });
  const run = (status: "failed" | "abandoned" | "finished", endedAt: Date) => ({
    workspaceId,
    projectId: project.id,
    taskId: task.id,
    personId: aliceId,
    agent: "desk",
    status,
    startedAt: before(30 * 24 * HOUR_MS),
    endedAt,
  });
  await db()
    .insert(runs)
    .values([
      run("failed", before(HOUR_MS)),
      run("failed", before(2 * HOUR_MS)),
      run("abandoned", before(HOUR_MS)),
      run("finished", before(HOUR_MS)),
      // Ended before the days that are counted.
      run("failed", before(8 * 24 * HOUR_MS)),
    ]);
  const job = (name: string, failedSince: Date | null) => ({
    workspaceId,
    pluginKey: "desk",
    name,
    failedSince,
  });
  await db()
    .insert(pluginJobs)
    .values([job("sweep", before(HOUR_MS)), job("gather", null)]);

  await runner({ runner: "0.9.0", heardAt: NOW });
  await runner({ runner: "0.9.0", heardAt: before(2 * HOUR_MS) });
  await runner({ runner: "0.10.2", heardAt: NOW });
  await runner({ runner: SENTENCE, heardAt: NOW });
  await runner({ runner: `0.9.0\n${SENTENCE}` });
  for (const kind of WORKSPACE_TROUBLES.filter((one) => one.startsWith("agents_"))) {
    await runner({ reason: kind.slice("agents_".length) });
  }
  // A reason that is no trouble, and an account that is out: neither is counted.
  await runner({ reason: "asked" });
  await runner({ reason: "crashed", runner: "0.1.0", status: "deactivated" });
});

describe("a workspace in numbers", () => {
  it("has each version its runners run from, how many of them were heard from, and none of their words", async () => {
    const figures = await readFigures(h.database, asked);
    expect(figures?.runners).toEqual([
      { version: "other", count: 2, heard: 1 },
      { version: "0.10.2", count: 1, heard: 1 },
      { version: "0.9.0", count: 2, heard: 1 },
    ]);
    expect(JSON.stringify(figures)).not.toMatch(/hives|desk|alice/i);
  });

  it("has each trouble under its own name, as often as there is one", async () => {
    const figures = await readFigures(h.database, asked);
    expect(figures?.troubles).toEqual(
      WORKSPACE_TROUBLES.map((kind) => ({ kind, count: kind === "runs_failed" ? 2 : 1 })),
    );
  });
});
