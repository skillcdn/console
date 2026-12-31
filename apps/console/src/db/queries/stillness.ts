import { and, eq, gt, gte, isNotNull, isNull, ne, notExists, or, sql } from "drizzle-orm";
import { type Database, drizzleOf } from "../client.js";
import {
  agentHosted,
  agentRunners,
  memberDirectories,
  people,
  runs,
  sessions,
  tokens,
  transcriptSessions,
  workspaces,
} from "../schema.js";
import { restsAtConsole } from "./hosting.js";

// The time in which a workspace was served to nobody (ADR-0407), taken out of its dates in one
// step as it is opened again: what counts by time goes on from there as if none had passed, and
// no reader of a date has to know that the workspace ever stood still.

/**
 * Moves on, by the time the workspace stood still from `since` until `now`, what counts by time
 * in it: the sessions and the tokens that were good as it began keep the time they had left, one
 * begun since, as a suspended workspace lets its members, from then; a run that is open keeps
 * its silence, and so does an account's session, whose month of the transcript is put away for
 * one that is too long; whoever waits to be erased keeps their days; a list of members that could
 * not be read is no longer unread for it, where nobody was told yet; and every runner that was not
 * missed yet is heard from now, so that it has its time from here to say that it is there, and
 * what one on a machine left before it is still the last word of it. What had ended, run out or
 * been revoked is not touched.
 *
 * Until when it was done is written with it: run again from the same `since`, for the opening
 * was cut off before the registry said that the workspace is served, it moves what is left of
 * the time, and run twice at once the second finds none.
 */
export async function takeStillnessOut(
  database: Database,
  { since, now }: { readonly since: Date; readonly now: Date },
): Promise<void> {
  await drizzleOf(database).transaction(async (tx) => {
    const [workspace] = await tx
      .select({ id: workspaces.id, stillUntil: workspaces.stillUntil })
      .from(workspaces)
      .for("update");
    if (workspace === undefined) {
      return;
    }
    const { stillUntil } = workspace;
    const from = stillUntil !== null && stillUntil > since ? stillUntil : since;
    if (from >= now) {
      return;
    }
    const until = sql`${now.toISOString()}::timestamptz`;
    const began = sql`${from.toISOString()}::timestamptz`;
    const stood = sql`(${until} - ${began})`;
    await tx
      .update(sessions)
      .set({
        expiresAt: sql`${sessions.expiresAt} + (${until} - greatest(${began}, ${sessions.lastSeenAt}))`,
      })
      .where(
        and(
          isNull(sessions.endedAt),
          gt(sessions.expiresAt, from),
          // The console's own runner makes itself one at every start, and holds none it left.
          or(isNull(sessions.madeFor), ne(sessions.madeFor, "runner")),
        ),
      );
    await tx
      .update(tokens)
      .set({ expiresAt: sql`${tokens.expiresAt} + ${stood}` })
      .where(gt(tokens.expiresAt, from));
    await tx
      .update(runs)
      .set({
        updatedAt: sql`least(${until}, ${runs.updatedAt} + ${stood})`,
        lastHeardAt: sql`least(${until}, ${runs.lastHeardAt} + ${stood})`,
      })
      .where(eq(runs.status, "running"));
    // One with no event yet is silent since it began, which is a record and stays.
    await tx
      .update(transcriptSessions)
      .set({
        lastEventAt: sql`least(${until}, coalesce(${transcriptSessions.lastEventAt}, ${transcriptSessions.startedAt}) + ${stood})`,
      })
      .where(isNull(transcriptSessions.endedAt));
    await tx
      .update(memberDirectories)
      .set({ failingSince: sql`${memberDirectories.failingSince} + ${stood}` })
      .where(and(isNotNull(memberDirectories.failingSince), isNull(memberDirectories.toldAt)));
    // What a machine's runner left is its last word as long as it is no older than when it was heard.
    const missedByNobody = and(
      isNotNull(agentRunners.heardAt),
      or(isNull(agentRunners.state), ne(agentRunners.state, "unheard")),
      isNull(agentRunners.stopSignal),
      notExists(restsAtConsole(tx)),
    );
    await tx
      .update(agentHosted)
      .set({ leftAt: now })
      .from(agentRunners)
      .where(
        and(
          eq(agentRunners.personId, agentHosted.personId),
          gte(agentHosted.leftAt, agentRunners.heardAt),
          missedByNobody,
        ),
      );
    await tx.update(agentRunners).set({ heardAt: now }).where(missedByNobody);
    await tx
      .update(people)
      .set({ eraseAt: sql`${people.eraseAt} + ${stood}` })
      .where(isNotNull(people.eraseAt));
    await tx.update(workspaces).set({ stillUntil: now }).where(eq(workspaces.id, workspace.id));
  });
}
