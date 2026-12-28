import { and, asc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { type Database, drizzleOf } from "../client.js";
import { agentReports } from "../schema.js";
import { AGENTS_CHANNEL } from "./agent-runners.js";
import { stillIn } from "./people.js";

// What a session of an agent account's product reported of its turns (ADR-0383), kept until
// the account's runner read it: a report is the account's own word of its own work, sent from
// a machine nobody here controls. Stored as the text the console read, answered to the
// account's runner alone, and emptied once that runner was sent it. No record of the board and
// no signal: it is no word for the agent.

/** The hour a count of reports is taken over. */
const HOUR_MS = 60 * 60_000;
/** How many reports of an account are kept, the latest: what names one is kept so that the same one sent again is one. */
export const REPORTS_KEPT = 200;

/** What became of a report that was sent: kept, known already by its name, or one too many within the hour. */
export type ReportKept = "kept" | "known" | "too_many";

/**
 * Keeps a report of `account` under its `key`, and wakes the account's stream. One of that
 * name the account sent before is known, and nothing changes. `perHour` bounds what an account
 * sends within an hour, counted among what is kept. Past `REPORTS_KEPT`, the oldest go.
 */
export async function keepReport(
  database: Database,
  input: {
    readonly account: string;
    readonly key: string;
    readonly text: string;
    readonly perHour: number;
    readonly now: Date;
  },
): Promise<ReportKept> {
  const { account, key, text, now } = input;
  return await drizzleOf(database).transaction(async (tx) => {
    await stillIn(tx, account);
    const [known] = await tx
      .select({ key: agentReports.key })
      .from(agentReports)
      .where(and(eq(agentReports.personId, account), eq(agentReports.key, key)))
      .limit(1);
    if (known !== undefined) {
      return "known";
    }
    const [counted] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(agentReports)
      .where(
        and(
          eq(agentReports.personId, account),
          gt(agentReports.createdAt, new Date(now.getTime() - HOUR_MS)),
        ),
      );
    if ((counted?.count ?? 0) >= input.perHour) {
      return "too_many";
    }
    const written = await tx
      .insert(agentReports)
      .values({ personId: account, key, text, sentAt: null, createdAt: now })
      .onConflictDoNothing()
      .returning({ key: agentReports.key });
    if (written.length === 0) {
      // Sent twice at once: the other one is the report.
      return "known";
    }
    await tx.execute(sql`
      delete from agent_reports
      where person_id = ${account}
        and key in (
          select key from agent_reports
          where person_id = ${account}
          order by created_at desc, key desc
          offset ${REPORTS_KEPT}
        )
    `);
    await tx.execute(sql`select pg_notify(${AGENTS_CHANNEL}, ${account})`);
    return "kept";
  });
}

/** The reports of `account` its runner was not sent yet, the oldest first. */
export async function reportsToSend(
  database: Database,
  account: string,
  limit: number,
): Promise<{ readonly key: string; readonly text: string }[]> {
  return await drizzleOf(database)
    .select({ key: agentReports.key, text: agentReports.text })
    .from(agentReports)
    .where(and(eq(agentReports.personId, account), isNull(agentReports.sentAt)))
    .orderBy(asc(agentReports.createdAt), asc(agentReports.key))
    .limit(limit);
}

/**
 * Says of some reports of `account` that its runner was sent them: their words are kept no
 * longer, and their names are, so that one sent again is known.
 */
export async function reportsSent(
  database: Database,
  account: string,
  keys: readonly string[],
  now: Date,
): Promise<void> {
  if (keys.length === 0) {
    return;
  }
  await drizzleOf(database)
    .update(agentReports)
    .set({ sentAt: now, text: "" })
    .where(and(eq(agentReports.personId, account), inArray(agentReports.key, [...keys])));
}
