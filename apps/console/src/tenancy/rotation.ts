import { randomBytes } from "node:crypto";
import type { WorkspacesConfig } from "../config/config.js";
import { lastDone, recordOperatorAct } from "../db/control/audit.js";
import type { ControlDatabase } from "../db/control/client.js";
import { beginWorkspaceRotation, forgetWorkspaceSecretBefore } from "../db/control/workspaces.js";
import type { Logger } from "../logger.js";
import { runReseal } from "../roles/reseal.js";
import { APP_NAME } from "../version.js";
import { drawWorkspaceSecret, type Random } from "./keys.js";
import { REGISTRY_REFRESH_EVERY_MS } from "./registry.js";
import { type NamedWorkspace, workspaceNamed, workspaceSchemaOf } from "./unit-config.js";

// The rotation of one workspace's own secret (ADR-0369), which seals what its database keeps: as
// the deployment's secret is rotated (ADR-0127), with the registry's row in place of the two
// settings. `admin workspace rotate <slug>` turns it: a new secret is drawn, and the one it had
// is kept beside it as the one before, so that every value still opens. `migrate reseal
// --workspace <slug>` seals again, under the new one, what only the one before opens. `admin
// workspace rotate <slug> --forget` ends it: the one before is kept no more, once the turn is old
// enough that every process the control database answers has read it, and a sealing of its own
// found nothing that secret still opened. Forgetting cannot be undone and keeping costs nothing,
// so where it cannot show that nobody writes under the secret before, it keeps it. No other
// workspace's secret or value is read by any of the three.

/** The act the turn is written as in the operator's record, which is where its end reads when it was. */
const TURN = "workspace rotate";

/**
 * How long after a workspace's secret was turned the one before is kept, whatever is asked. A
 * process holds the registry in memory (ADR-0363): it reads a change as the control database
 * tells it, and the whole of it every `REGISTRY_REFRESH_EVERY_MS` in case a telling was missed,
 * so one the control database answers seals under the secret before for that long at most. Ten
 * times that, for a reading that was slow and a process that began as the secret turned. Nothing
 * bounds a process the control database does not answer: it goes on with what it read, and seals
 * under the secret before until it reads again. This floor does not know of such a process, and
 * neither does the sealing below, unless it wrote lately.
 */
export const FORGET_NOT_BEFORE_MS = 10 * REGISTRY_REFRESH_EVERY_MS;

export type RotationAnswer = { readonly said: string; readonly refused: boolean };

export interface RotationOptions {
  readonly config: WorkspacesConfig;
  readonly control: ControlDatabase;
  readonly logger: Logger;
  readonly now: Date;
  /** Random bytes for the new secret; a test's own where it must know them. */
  readonly random?: Random | undefined;
  /** How many rows the sealing again reads at a time; the step's own number unless a test says otherwise. */
  readonly rowsAtATime?: number | undefined;
}

/**
 * Why a word that reads a workspace's sealed values is refused before it reads any: its database
 * is behind this build's schema, and a sealing over it would end in a statement that fails on
 * what it lacks. Nothing where it is at the build's. Rejects where the database does not answer,
 * as the sealing itself would.
 */
async function unmigrated({ row, unit }: NamedWorkspace): Promise<string | undefined> {
  const schema = await workspaceSchemaOf(unit, `${APP_NAME}-migrate`);
  if (schema.away) {
    throw new Error(`the database of ${row.slug} does not answer`);
  }
  return schema.current
    ? undefined
    : `the database of ${row.slug} does not hold this build's schema yet (${schema.expected}): run migrate first`;
}

/**
 * `migrate reseal --workspace <slug>`: seals again, under the workspace's current secret, every
 * value its database keeps that only its secret before opens, and says how many of each kind, as
 * the step over a console's database does. Refused where the workspace keeps no secret before,
 * no rotation of it being under way, and where its database is behind this build's schema; a
 * refusal is written to the operator's record as a refused turn is. Answers how many values the
 * secret before still opens alone.
 */
export async function resealWorkspace(
  options: RotationOptions,
  slug: string,
): Promise<{ readonly left: number } | RotationAnswer> {
  const { config, control, now } = options;
  const refused = async (said: string, workspaceId?: string): Promise<RotationAnswer> => {
    await recordOperatorAct(control, {
      act: "workspace reseal",
      workspaceId,
      outcome: "refused",
      detail: { slug },
      now,
    });
    return { said, refused: true };
  };
  const named = await workspaceNamed(config, control, slug);
  if ("said" in named) {
    // A control database behind this build's schema is written nothing, the refusal neither.
    return named.why === "schema" ? { said: named.said, refused: true } : refused(named.said);
  }
  if (named.unit.auth?.previousSecret === undefined) {
    return refused(
      `${slug} keeps no secret before its own: admin workspace rotate ${slug} turns its secret first`,
      named.row.id,
    );
  }
  const behind = await unmigrated(named);
  if (behind !== undefined) {
    return refused(behind, named.row.id);
  }
  const { left, resealed } = await runReseal(
    named.unit,
    options.logger.child({ slug }),
    options.rowsAtATime,
  );
  await recordOperatorAct(control, {
    act: "workspace reseal",
    workspaceId: named.row.id,
    outcome: left === 0 ? "done" : "failed",
    detail: { slug, left, resealed },
    now,
  });
  return { left };
}

/**
 * `admin workspace rotate <slug>`: draws the workspace a new secret, and keeps the one it had
 * beside it. Refused while a secret before is kept already: that rotation is ended first.
 */
export async function turnWorkspaceSecret(
  options: RotationOptions,
  slug: string,
): Promise<RotationAnswer> {
  const { config, control, now } = options;
  const refused = (workspaceId?: string): Promise<void> =>
    recordOperatorAct(control, {
      act: TURN,
      workspaceId,
      outcome: "refused",
      detail: { slug },
      now,
    });
  const named = await workspaceNamed(config, control, slug);
  if ("said" in named) {
    await refused();
    return { said: named.said, refused: true };
  }
  const { row } = named;
  if (row.secretPreviousSealed !== null) {
    await refused(row.id);
    return {
      said: `${slug} keeps a secret before its own already: migrate reseal --workspace ${slug}, then admin workspace rotate ${slug} --forget, end that rotation first`,
      refused: true,
    };
  }
  // Written with the turn, or not at all: the end of the rotation reads there when it began.
  const turned = await beginWorkspaceRotation(control, row.id, {
    was: row.secretSealed,
    next: drawWorkspaceSecret(config, options.random ?? randomBytes),
    done: { act: TURN, workspaceId: row.id, outcome: "done", detail: { slug }, now },
  });
  if (!turned) {
    await refused(row.id);
    return { said: `${slug} was changed meanwhile: run the same words again`, refused: true };
  }
  return {
    said: `${slug} has a new secret, and keeps the one before beside it: once every process has read the registry again, within a minute, run migrate reseal --workspace ${slug}. admin workspace rotate ${slug} --forget ends the rotation, and is heard from ${forgetFrom(now).toISOString()} on`,
    refused: false,
  };
}

/** From when a secret turned at `turnedAt` may be forgotten. */
const forgetFrom = (turnedAt: Date): Date => new Date(turnedAt.getTime() + FORGET_NOT_BEFORE_MS);

const counted = (count: number): string => `${count} ${count === 1 ? "value" : "values"}`;

/**
 * `admin workspace rotate <slug> --forget`: ends the rotation, where it can show that nobody
 * writes under the secret before, and keeps that secret where it cannot. A value sealed under a
 * secret that is forgotten opens under nothing, for good.
 *
 * It refuses while the turn is younger than `FORGET_NOT_BEFORE_MS`, or the operator's record does
 * not say when it was. Then it seals again, itself, what the secret before still opens: where
 * that is anything at all, a process wrote under it since the last sealing, or no sealing had
 * run, and the secret is kept until a run of these words finds none. What it cannot know: a
 * process that holds an older reading of the registry and writes after this sealing read its
 * kind, which is a process the control database did not answer since the turn.
 */
export async function forgetWorkspaceSecret(
  options: RotationOptions,
  slug: string,
): Promise<RotationAnswer> {
  const { config, control, now } = options;
  const record = (
    outcome: "done" | "refused",
    workspaceId?: string,
    found?: { readonly left: number; readonly resealed: number },
  ): Promise<void> =>
    recordOperatorAct(control, {
      act: "workspace rotate forget",
      workspaceId,
      outcome,
      detail: { slug, ...found },
      now,
    });
  const named = await workspaceNamed(config, control, slug);
  if ("said" in named) {
    await record("refused");
    return { said: named.said, refused: true };
  }
  const { row } = named;
  if (row.secretPreviousSealed === null) {
    await record("refused", row.id);
    return { said: `${slug} keeps no secret before its own: nothing to forget`, refused: true };
  }
  // Before its sealing reads a value, and before a wait is asked for that would end here anyway.
  const behind = await unmigrated(named);
  if (behind !== undefined) {
    await record("refused", row.id);
    return { said: behind, refused: true };
  }
  // The turn's age, by the record the turn was written with. One the record does not hold, or
  // one after this run's own clock, is not known to be old: the secret is kept.
  const turnedAt = (await lastDone(control, TURN, row.id))?.at;
  if (turnedAt === undefined) {
    await record("refused", row.id);
    return {
      said: `the operator's record does not say when the secret of ${slug} was turned: the one before is kept, since nothing says for how long a process may have written under it`,
      refused: true,
    };
  }
  if (now.getTime() < forgetFrom(turnedAt).getTime()) {
    await record("refused", row.id);
    return {
      said: `the secret of ${slug} was turned at ${turnedAt.toISOString()}, and the one before is kept until ${forgetFrom(turnedAt).toISOString()} whatever is asked: until then a process may hold the registry as it read it before, and write under that secret. Run migrate reseal --workspace ${slug} meanwhile, and these words after`,
      refused: true,
    };
  }
  const found = await runReseal(named.unit, options.logger.child({ slug }), options.rowsAtATime);
  if (found.left > 0) {
    await record("refused", row.id, found);
    return {
      said: `${counted(found.left)} of ${slug} still open under its secret before alone, written while they were read: a process writes under it now. The secret before is kept: run these words again in a few minutes`,
      refused: true,
    };
  }
  if (found.resealed > 0) {
    // Sealed again, and still no leave to forget: whoever wrote them may write once more.
    await record("refused", row.id, found);
    return {
      said: `${counted(found.resealed)} of ${slug} still opened under its secret before alone, and ${found.resealed === 1 ? "was" : "were"} sealed again now: a process wrote under it since the last sealing, or none had run. The secret before is kept: run these words again in a few minutes, and it is forgotten once a sealing finds none`,
      refused: true,
    };
  }
  if (!(await forgetWorkspaceSecretBefore(control, row.id, row.secretPreviousSealed))) {
    await record("refused", row.id);
    return { said: `${slug} was changed meanwhile: run the same words again`, refused: true };
  }
  await record("done", row.id, found);
  return { said: `${slug} keeps its one secret, and the one before no more`, refused: false };
}
