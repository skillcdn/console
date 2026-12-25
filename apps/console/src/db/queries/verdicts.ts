import type { TaskVerdict } from "@skillcdn/console/api";
import { and, eq } from "drizzle-orm";
import { type Database, drizzleOf } from "../client.js";
import { tasks } from "../schema.js";
import { type CommentRecord, mentionedIn, writeCommentIn } from "./comments.js";
import type { Actor, Scope } from "./events.js";
import { excerptOf } from "./runs.js";
import { TaskError, type TaskRecord, updateTaskIn } from "./tasks.js";

// The verdict on a task that is up for review (ADR-0215): the words it is given with, written
// as a comment of the member's, and the move of the task, to done or back to ready, in one
// transaction. The feed keeps both, each naming the verdict, and the board tells of the move
// alone, with the words in it.

/** Where a verdict moves a task. */
const STATE_AFTER = { pass: "done", back: "ready" } as const;

/**
 * Gives a verdict. Refused with a {@link TaskError} where the task is not there, or is not up
 * for review: a verdict is on what a run ended with, and a task anywhere else is moved by its
 * state. A verdict without words writes no comment.
 */
export async function giveVerdict(
  database: Database,
  input: {
    readonly scope: Scope;
    readonly actor: Actor;
    readonly taskId: string;
    readonly verdict: TaskVerdict;
    readonly words: string | undefined;
    /** How many comments a task may carry. */
    readonly commentLimit: number;
    readonly now: Date;
  },
): Promise<{ readonly task: TaskRecord; readonly comment: CommentRecord | undefined }> {
  const { scope, actor, taskId, verdict, now } = input;
  const words = input.words ?? "";
  return drizzleOf(database).transaction(async (tx) => {
    // Locked before it is read: two verdicts given at once are one given and one refused.
    const [current] = await tx
      .select({ state: tasks.state })
      .from(tasks)
      .where(and(eq(tasks.projectId, scope.projectId), eq(tasks.id, taskId)))
      .for("update");
    if (current === undefined) {
      throw new TaskError("task.not_found");
    }
    if (current.state !== "in_review") {
      throw new TaskError("task.not_in_review");
    }
    const comment =
      words.trim().length === 0
        ? undefined
        : await writeCommentIn(tx, {
            scope,
            actor,
            taskId,
            body: words,
            files: [],
            limit: input.commentLimit,
            fileLimit: 0,
            verdict,
            now,
          });
    const task = await updateTaskIn(tx, {
      scope,
      actor,
      taskId,
      patch: { state: STATE_AFTER[verdict] },
      verdict: {
        verdict,
        excerpt: comment === undefined ? undefined : excerptOf(words),
        commentId: comment?.id,
        ...mentionedIn((comment?.mentions ?? []).map(({ member }) => member.id)),
      },
      now,
    });
    return { task, comment };
  });
}
