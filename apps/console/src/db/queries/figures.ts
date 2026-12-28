import type { WorkspaceBound } from "@skillcdn/console/api";
import { WORKSPACE_TROUBLES, type WorkspaceTrouble } from "@skillcdn/console/front-door/api";
import { and, count, eq, gt, inArray, isNotNull, sql } from "drizzle-orm";
import { type Database, drizzleOf } from "../client.js";
import { agentRunners, people, pluginJobs, runs, workspaces } from "../schema.js";
import { workspaceUsageOf } from "./usage.js";

// A workspace in numbers, for whoever operates the deployment it is one of (ADR-0367): how much
// it holds, which versions its runners run from, and how often what goes wrong. Counts and
// versions alone leave this file: no name, title, address or word anybody wrote. What a runner
// says of its own version is an agent's word, and is passed on only where it is a version.

export interface FiguresRead {
  readonly held: Readonly<Record<WorkspaceBound, number>>;
  readonly runners: readonly {
    readonly version: string;
    readonly count: number;
    readonly heard: number;
  }[];
  readonly troubles: readonly { readonly kind: WorkspaceTrouble; readonly count: number }[];
}

/** A version as the package's releases are numbered; anything else a runner says is `other`. */
const VERSION = /^\d{1,5}\.\d{1,5}\.\d{1,5}$/;
const OTHER_VERSION = "other";

/** Reads the numbers of the one workspace a database holds; nothing where it holds none yet. */
export async function readFigures(
  database: Database,
  asked: { readonly heardSince: Date; readonly endedSince: Date },
): Promise<FiguresRead | undefined> {
  const db = drizzleOf(database);
  const [workspace] = await db.select({ id: workspaces.id }).from(workspaces).limit(1);
  if (workspace === undefined) {
    return undefined;
  }
  const standing = and(
    eq(people.workspaceId, workspace.id),
    eq(people.kind, "agent"),
    eq(people.status, "active"),
  );
  const said = await db
    .select({
      runner: agentRunners.runner,
      count: count(),
      heard: sql<number>`count(*) filter (where ${gt(agentRunners.heardAt, asked.heardSince)})::int`,
    })
    .from(agentRunners)
    .innerJoin(people, eq(people.id, agentRunners.personId))
    .where(and(standing, isNotNull(agentRunners.runner)))
    .groupBy(agentRunners.runner);
  const versions = new Map<string, { count: number; heard: number }>();
  for (const one of said) {
    const version = one.runner !== null && VERSION.test(one.runner) ? one.runner : OTHER_VERSION;
    const before = versions.get(version) ?? { count: 0, heard: 0 };
    versions.set(version, { count: before.count + one.count, heard: before.heard + one.heard });
  }

  const ended = await db
    .select({ status: runs.status, count: count() })
    .from(runs)
    .where(
      and(
        eq(runs.workspaceId, workspace.id),
        inArray(runs.status, ["failed", "abandoned"]),
        gt(runs.endedAt, asked.endedSince),
      ),
    )
    .groupBy(runs.status);
  const stands = await db
    .select({ reason: agentRunners.reason, count: count() })
    .from(agentRunners)
    .innerJoin(people, eq(people.id, agentRunners.personId))
    .where(
      and(
        standing,
        inArray(
          agentRunners.reason,
          // How an account stands, by the reason a runner or the console kept, as a trouble of its own.
          WORKSPACE_TROUBLES.filter((kind) => kind.startsWith("agents_")).map((kind) =>
            kind.slice("agents_".length),
          ),
        ),
      ),
    )
    .groupBy(agentRunners.reason);
  const [jobs] = await db
    .select({ count: count() })
    .from(pluginJobs)
    .where(and(eq(pluginJobs.workspaceId, workspace.id), isNotNull(pluginJobs.failedSince)));
  const counted = new Map<string, number>([
    ...ended.map((one) => [`runs_${one.status}`, one.count] as const),
    ...stands.map((one) => [`agents_${one.reason}`, one.count] as const),
    ["plugin_jobs", jobs?.count ?? 0],
  ]);

  return {
    held: await workspaceUsageOf(database, workspace.id),
    runners: [...versions]
      .map(([version, of]) => ({ version, ...of }))
      .sort((one, other) =>
        other.version.localeCompare(one.version, "en", { numeric: true, sensitivity: "base" }),
      ),
    troubles: WORKSPACE_TROUBLES.flatMap((kind) => {
      const of = counted.get(kind) ?? 0;
      return of === 0 ? [] : [{ kind, count: of }];
    }),
  };
}
