import { randomBytes } from "node:crypto";
import type { WorkspacesConfig } from "../config/config.js";
import { recordOperatorAct } from "../db/control/audit.js";
import type { ControlDatabase } from "../db/control/client.js";
import { beginWorkspaceRotation, forgetWorkspaceSecretBefore } from "../db/control/workspaces.js";
import type { Logger } from "../logger.js";
import { runReseal } from "../roles/reseal.js";
import { drawWorkspaceSecret, type Random } from "./keys.js";
import { workspaceNamed } from "./unit-config.js";

// The rotation of one workspace's own secret (ADR-0369), which seals what its database keeps: as
// the deployment's secret is rotated (ADR-0127), with the registry's row in place of the two
// settings. `admin workspace rotate <slug>` turns it: a new secret is drawn, and the one it had
// is kept beside it as the one before, so that every value still opens. `migrate reseal
// --workspace <slug>` seals again, under the new one, what only the one before opens. `admin
// workspace rotate <slug> --forget` ends it: the one before is kept no more, once nothing is left
// that it alone opens. No other workspace's secret or value is read by any of the three.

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
 * `migrate reseal --workspace <slug>`: seals again, under the workspace's current secret, every
 * value its database keeps that only its secret before opens, and says how many of each kind, as
 * the step over a console's database does. Refused where the workspace keeps no secret before:
 * no rotation of it is under way. Answers how many values the secret before still opens alone.
 */
export async function resealWorkspace(
  options: RotationOptions,
  slug: string,
): Promise<{ readonly left: number } | RotationAnswer> {
  const { config, control, now } = options;
  const named = await workspaceNamed(config, control, slug);
  if ("said" in named) {
    return { said: named.said, refused: true };
  }
  if (named.unit.auth?.previousSecret === undefined) {
    return {
      said: `${slug} keeps no secret before its own: admin workspace rotate ${slug} turns its secret first`,
      refused: true,
    };
  }
  const { left } = await runReseal(named.unit, options.logger.child({ slug }), options.rowsAtATime);
  await recordOperatorAct(control, {
    act: "workspace reseal",
    workspaceId: named.row.id,
    outcome: left === 0 ? "done" : "failed",
    detail: { slug, left },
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
  const record = (outcome: "done" | "refused", workspaceId?: string): Promise<void> =>
    recordOperatorAct(control, {
      act: "workspace rotate",
      workspaceId,
      outcome,
      detail: { slug },
      now,
    });
  const named = await workspaceNamed(config, control, slug);
  if ("said" in named) {
    await record("refused");
    return { said: named.said, refused: true };
  }
  const { row } = named;
  if (row.secretPreviousSealed !== null) {
    await record("refused", row.id);
    return {
      said: `${slug} keeps a secret before its own already: migrate reseal --workspace ${slug}, then admin workspace rotate ${slug} --forget, end that rotation first`,
      refused: true,
    };
  }
  const turned = await beginWorkspaceRotation(control, row.id, {
    was: row.secretSealed,
    next: drawWorkspaceSecret(config, options.random ?? randomBytes),
  });
  if (!turned) {
    await record("refused", row.id);
    return { said: `${slug} was changed meanwhile: run the same words again`, refused: true };
  }
  await record("done", row.id);
  return {
    said: `${slug} has a new secret, and keeps the one before beside it: once every process has read the registry again, within a minute, run migrate reseal --workspace ${slug}, then admin workspace rotate ${slug} --forget`,
    refused: false,
  };
}

/**
 * `admin workspace rotate <slug> --forget`: ends the rotation. It seals again what a process
 * wrote under the secret before since the last sealing, and keeps that secret no more only where
 * nothing is left that it alone opens: a value it sealed would otherwise be lost with it.
 */
export async function forgetWorkspaceSecret(
  options: RotationOptions,
  slug: string,
): Promise<RotationAnswer> {
  const { config, control, now } = options;
  const record = (
    outcome: "done" | "refused",
    workspaceId?: string,
    left?: number,
  ): Promise<void> =>
    recordOperatorAct(control, {
      act: "workspace rotate forget",
      workspaceId,
      outcome,
      detail: { slug, left },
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
  const { left } = await runReseal(named.unit, options.logger.child({ slug }), options.rowsAtATime);
  if (left > 0) {
    await record("refused", row.id, left);
    return {
      said: `${left} ${left === 1 ? "value" : "values"} of ${slug} still open under its secret before alone, written while they were read: run migrate reseal --workspace ${slug}, then these words again`,
      refused: true,
    };
  }
  if (!(await forgetWorkspaceSecretBefore(control, row.id, row.secretPreviousSealed))) {
    await record("refused", row.id);
    return { said: `${slug} was changed meanwhile: run the same words again`, refused: true };
  }
  await record("done", row.id, 0);
  return { said: `${slug} keeps its one secret, and the one before no more`, refused: false };
}
