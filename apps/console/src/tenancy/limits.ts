import { createHash } from "node:crypto";
import type { WorkspacesConfig } from "../config/config.js";
import {
  BOUND_NAMES,
  boundsUnread,
  DEFAULT_LIMIT_SET,
  eachOf,
  limitsOf,
  ownBoundsRead,
  type ProtectFigures,
} from "../config/limit-sets.js";
import { type OperatorAct, recordOperatorAct } from "../db/control/audit.js";
import type { ControlDatabase } from "../db/control/client.js";
import {
  changeWorkspaceLimitsRow,
  findWorkspaceRow,
  type LimitsSaid,
  type WorkspaceRow,
} from "../db/control/workspaces.js";
import type { Quotas } from "../quotas.js";
import type { AdminAnswer } from "../roles/admin.js";

// What a workspace is held to, kept by the deployment's operator (ADR-0365): `admin workspace
// limits <slug>` says it, and with flags changes it: the named set it is in, and bounds of its
// own beyond that set, until a day or without end. A set is a name the operator wrote in
// `WORKSPACE_LIMIT_SETS` and a list of numbers; nothing here knows what one means beyond them.

/** What `admin workspace limits` was asked to change; nothing said, it only reads. */
export interface LimitsAsked {
  readonly slug: string;
  /** The set to be in; `null` for the deployment's `default`; left out, as it is. */
  readonly set?: string | null;
  /** Bounds of its own to add to those it has; left out, none added. */
  readonly bounds?: Partial<Quotas>;
  /** Whether the bounds of its own, and their end, are taken away first. */
  readonly clear: boolean;
  /**
   * With `clear`, whether those stay all the same that this image does not read: whoever says
   * the bounds whole on a page was never shown them.
   */
  readonly keepsUnread?: boolean;
  /** Until when its own bounds hold; `null` for without end; left out, as it is. */
  readonly until?: Date | null;
}

/**
 * A day as an operator types one, `2027-03-31`, read as the end of that day by the universal
 * clock, or a whole moment as ISO 8601 writes one; nothing where it is neither.
 */
export function untilTyped(word: string): Date | undefined {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(word);
  if (day !== null) {
    const start = Date.parse(`${word}T00:00:00.000Z`);
    if (Number.isNaN(start) || new Date(start).toISOString().slice(0, 10) !== word) {
      return undefined;
    }
    return new Date(start + 86_400_000);
  }
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(word)) {
    return undefined;
  }
  const moment = Date.parse(word);
  return Number.isNaN(moment) ? undefined : new Date(moment);
}

/** Some bounds, a line each, in the order the console names them. */
const boundLines = (quotas: Partial<Quotas>, indent: string): string[] =>
  BOUND_NAMES.flatMap((bound) =>
    quotas[bound] === undefined ? [] : [`${indent}${bound}: ${quotas[bound]}`],
  );

/** Whether the row's own bounds ended: they are kept as they were said, and hold no more. */
const endedAt = (row: WorkspaceRow, now: Date): boolean =>
  row.limitsUntil !== null && row.limitsUntil.getTime() <= now.getTime();

/** What there is to know of bounds a row keeps and this build does not read; nothing where it reads them all. */
const unreadSaid = (row: WorkspaceRow, unread: readonly string[]): string[] =>
  unread.length === 0
    ? []
    : [
        `${row.slug} keeps bounds of its own that this image does not read, and is not held to them: ${unread.join(", ")}`,
      ];

/** What a workspace is held to, in the words the operator reads. */
export function limitsSaid(config: WorkspacesConfig, row: WorkspaceRow, now: Date): string {
  const held = limitsOf(config.limits.sets, row);
  const named = row.limitSet ?? DEFAULT_LIMIT_SET;
  const lines = [
    held.unknownSet !== undefined
      ? `${row.slug} names the set ${held.unknownSet}, which WORKSPACE_LIMIT_SETS does not hold: it is held to ${DEFAULT_LIMIT_SET} until the setting names it again, or admin workspace limits ${row.slug} --set says another`
      : `${row.slug} is held to the set ${named}${config.limits.sets.has(named) ? "" : ", which WORKSPACE_LIMIT_SETS does not say: it is held to the console's own bounds alone"}`,
    ...boundLines(held.quotas, "  "),
  ];
  if (held.protect !== undefined) {
    const said = (of: ProtectFigures): string =>
      `${of.pointsPerMinute} points (${of.burst} at once after a pause), ${of.atOnce} requests in flight, ${of.busyMsPerMinute} ms of answering`;
    lines.push(
      `  of one process in a minute: ${said(held.protect)}`,
      `  and each credential of it: ${said(eachOf(held.protect))}`,
    );
  }
  if (held.own !== undefined) {
    const ended = endedAt(row, now);
    lines.push(
      held.own.until === undefined
        ? "bounds of its own, without end:"
        : ended
          ? `bounds of its own, which ended ${held.own.until.toISOString()} and hold no more:`
          : `bounds of its own, until ${held.own.until.toISOString()}:`,
      ...boundLines(held.own.quotas, "  "),
    );
  }
  lines.push(...unreadSaid(row, held.unread));
  return lines.join("\n");
}

/** What the limits are read and changed with. */
export interface LimitsContext {
  readonly config: WorkspacesConfig;
  readonly control: ControlDatabase;
  readonly now: Date;
}

/** Why what was asked of a workspace's limits is not done; what went wrong in words beside it. */
export type LimitsRefusal =
  "gone" | "changed" | "no_sets" | "unknown_set" | "nothing_to_end" | "past";

/**
 * A mark of what a workspace is held to, whatever its row says of it, what this build does not
 * read as well: another wherever any of it is. A page sends back the mark of the limits it was
 * drawn from.
 */
export function limitsMark(row: Pick<WorkspaceRow, "limitSet" | "limits" | "limitsUntil">): string {
  const bounds = Object.entries(row.limits ?? {}).sort(([one], [other]) => (one < other ? -1 : 1));
  return createHash("sha256")
    .update(JSON.stringify([row.limitSet, bounds, row.limitsUntil?.toISOString() ?? null]))
    .digest("hex")
    .slice(0, 32);
}

/** What a workspace is held to, as the record says it: the set's name and its own bounds, each as it is typed. */
function limitsRecorded(row: WorkspaceRow): string {
  const { quotas: own } = ownBoundsRead(row.limits);
  return [
    row.limitSet ?? DEFAULT_LIMIT_SET,
    ...BOUND_NAMES.flatMap((bound) =>
      own?.[bound] === undefined ? [] : [`${bound}=${own[bound]}`],
    ),
    ...(own === undefined || row.limitsUntil === null
      ? []
      : [`until ${row.limitsUntil.toISOString()}`]),
  ].join(" ");
}

/**
 * Reads, or changes, what one workspace is held to, from the image's words: the change itself is
 * `changeWorkspaceLimits`, which the operator's pages ask too.
 */
export async function runWorkspaceLimits(
  context: LimitsContext,
  asked: LimitsAsked,
): Promise<AdminAnswer> {
  const { config, control, now } = context;
  const row = await findWorkspaceRow(control, { slug: asked.slug });
  if (row === undefined) {
    return {
      said: `no workspace is called ${asked.slug}: admin workspace list says which there are`,
      refused: true,
    };
  }
  const changes =
    asked.set !== undefined ||
    asked.bounds !== undefined ||
    asked.clear ||
    asked.until !== undefined;
  if (!changes) {
    await recordOperatorAct(control, {
      act: "workspace limits",
      workspaceId: row.id,
      outcome: "done",
      detail: { slug: row.slug, read: true },
      now,
    });
    return { said: limitsSaid(config, row, now), refused: false };
  }
  const changed = await changeWorkspaceLimits(context, row, asked);
  return "refused" in changed
    ? { said: changed.said, refused: true }
    : { said: limitsSaid(config, changed.row, now), refused: false };
}

/**
 * Changes what one workspace is held to, and writes the act to the operator's record with what
 * it was held to before and is from now on, and never a number of anybody's use: both of the row
 * as it is locked, whatever was read of it before. `from` is the mark of what a page was drawn
 * from, and limits somebody changed since are left as they are. A set must be
 * one the setting holds, so that a typing mistake is said here and not found as a workspace held
 * to nothing; an end without bounds of its own to end is refused. Bounds that ended are over: one
 * given after their end stands alone, and without an end where none is said, so that it holds.
 * A bound that this image does not read stays as it is, for the image that wrote it, until the
 * row's own bounds are cleared at the server.
 */
export async function changeWorkspaceLimits(
  context: LimitsContext,
  workspace: Pick<WorkspaceRow, "id" | "slug">,
  asked: Omit<LimitsAsked, "slug"> & { readonly from?: string | undefined },
): Promise<{ readonly row: WorkspaceRow } | LimitsRefused> {
  const { control, now } = context;
  const { id: workspaceId, slug } = workspace;
  const changed = (await changeWorkspaceLimitsRow<LimitsRefused>(control, workspaceId, (row) =>
    decideLimits(context, row, asked),
  )) ?? { refused: { refused: "gone" as const, said: `${slug} is there no more` } };
  if ("row" in changed) {
    return changed;
  }
  await recordOperatorAct(control, {
    act: "workspace limits",
    workspaceId,
    outcome: "refused",
    detail: { slug },
    now,
  });
  return changed.refused;
}

/** What was refused of a change of the limits, and why in words. */
interface LimitsRefused {
  readonly refused: LimitsRefusal;
  readonly said: string;
}

/** What a workspace's row becomes by what was asked, of the row as it is locked, or why it stays as it is. */
function decideLimits(
  { config, now }: LimitsContext,
  row: WorkspaceRow,
  asked: Omit<LimitsAsked, "slug"> & { readonly from?: string | undefined },
):
  | { readonly to: LimitsSaid; readonly act: (changed: WorkspaceRow) => OperatorAct }
  | { readonly refused: LimitsRefused } {
  const refuse = (refused: LimitsRefusal, said: string) => ({ refused: { refused, said } });
  if (asked.from !== undefined && asked.from !== limitsMark(row)) {
    return refuse("changed", `what ${row.slug} is held to was changed meanwhile`);
  }
  if (typeof asked.set === "string" && !config.limits.sets.has(asked.set)) {
    const names = [...config.limits.sets.keys()].sort();
    return refuse(
      names.length === 0 ? "no_sets" : "unknown_set",
      names.length === 0
        ? `WORKSPACE_LIMIT_SETS names no set: write ${asked.set} there first`
        : `WORKSPACE_LIMIT_SETS names no set called ${asked.set}: it names ${names.join(", ")}`,
    );
  }
  const ended = endedAt(row, now);
  const kept = asked.clear && asked.keepsUnread === true ? boundsUnread(row.limits) : row.limits;
  const own: Readonly<Record<string, number>> = {
    ...(ended || (asked.clear && asked.keepsUnread !== true) ? {} : kept),
    ...asked.bounds,
  };
  const none = Object.keys(own).length === 0;
  const revives = ended && !asked.clear && asked.until === null;
  if (none && ((asked.until !== undefined && asked.until !== null) || revives)) {
    return refuse(
      "nothing_to_end",
      ended && !asked.clear
        ? `its own bounds ended ${row.limitsUntil?.toISOString()}: say those it is to have again with --limit <bound>=<number>`
        : "an end needs bounds of its own to end: say them with --limit <bound>=<number>",
    );
  }
  if (asked.until instanceof Date && asked.until.getTime() <= now.getTime()) {
    return refuse("past", "that end is past already: say a day to come, or none for without end");
  }
  const to: LimitsSaid = {
    ...(asked.set === undefined ? {} : { limitSet: asked.set }),
    ...(asked.bounds === undefined && !asked.clear && !ended ? {} : { limits: none ? null : own }),
    // Cleared, or left with none, an end has nothing to end; said, it is kept as said.
    // Bounds given after the end of those before have the end that was said with them, or none.
    ...(none
      ? { limitsUntil: null }
      : asked.until === undefined
        ? ended || asked.clear
          ? { limitsUntil: null }
          : {}
        : { limitsUntil: asked.until }),
  };
  const act = (changed: WorkspaceRow): OperatorAct => ({
    act: "workspace limits",
    workspaceId: row.id,
    outcome: "done",
    detail: {
      slug: row.slug,
      ...(asked.set === undefined ? {} : { set: asked.set ?? DEFAULT_LIMIT_SET }),
      ...(asked.clear ? { cleared: true } : {}),
      ...(asked.bounds === undefined ? {} : { bounds: Object.keys(asked.bounds) }),
      ...(asked.until === undefined
        ? {}
        : { until: asked.until === null ? "none" : asked.until.toISOString() }),
      before: limitsRecorded(row),
      after: limitsRecorded(changed),
    },
    now,
  });
  return { to, act };
}

/** What `admin workspace list` adds to a workspace's line of what it is held to; nothing where it is `default` and no more. */
export function limitsNoted(row: WorkspaceRow, now: Date): string {
  const { quotas: own, unread } = ownBoundsRead(row.limits);
  return [
    row.limitSet === null ? "" : `, set ${row.limitSet}`,
    own === undefined || endedAt(row, now) ? "" : ", bounds of its own",
    unread.length === 0 ? "" : ", bounds of its own that do not read",
  ].join("");
}

/** What `admin workspace check` says there is to know of the workspaces' limits: a set a row names that the setting does not hold, and bounds of a row's own that do not read. */
export function limitsToKnow(config: WorkspacesConfig, rows: readonly WorkspaceRow[]): string[] {
  return rows.flatMap((row) => {
    const { unknownSet, unread } = limitsOf(config.limits.sets, row);
    return [
      ...(unknownSet === undefined
        ? []
        : [
            `${row.slug} names the set ${unknownSet}, which WORKSPACE_LIMIT_SETS does not hold: it is held to ${DEFAULT_LIMIT_SET}`,
          ]),
      ...unreadSaid(row, unread),
    ];
  });
}
