import type { RestEventData } from "@skillcdn/console/api";
import { and, asc, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { type Database, drizzleOf, type Transaction } from "../client.js";
import { notifications, people, pluginFirstSteps, pluginInstalls, workspaces } from "../schema.js";
import { tellPeople } from "./changes.js";
import { recordEvent } from "./events.js";
import type { PersonRecord } from "./people.js";

// The first steps of the plugins (ADR-0337): which a plugin said are there to be done here, and
// how each member stands to them. What a step is and whom it is for are the manifest's, which the
// registry reads; these keep what was said and what was done. The plugin says who did a step, the
// member closes one, and the console asks for one, each once.

/** A step of a plugin, in a workspace. */
export interface FirstStepRef {
  readonly workspaceId: string;
  readonly plugin: string;
  readonly step: string;
}

/** On a `plugin_first_steps` row: whether it is of this step. */
const ofStep = (ref: FirstStepRef) =>
  and(
    eq(pluginFirstSteps.workspaceId, ref.workspaceId),
    eq(pluginFirstSteps.pluginKey, ref.plugin),
    eq(pluginFirstSteps.step, ref.step),
  );

/** On a `plugin_first_steps` row: whether the member has the step no more, done or closed. */
const settled = or(isNotNull(pluginFirstSteps.doneAt), isNotNull(pluginFirstSteps.closedAt));
/** Whether they have it to do still. */
const unsettled = and(isNull(pluginFirstSteps.doneAt), isNull(pluginFirstSteps.closedAt));

/**
 * Holds the workspace and then the plugin's install, in the order whatever changes an install
 * takes them, so that what is written of its steps never comes after a purge took them: the
 * install as it stands, or nothing where the plugin is not installed any more.
 */
async function holdInstall(
  tx: Transaction,
  ref: FirstStepRef,
  how: "key share" | "share" | "update",
) {
  await tx
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(eq(workspaces.id, ref.workspaceId))
    .for("key share");
  const [install] = await tx
    .select({ openSteps: pluginInstalls.openSteps, state: pluginInstalls.state })
    .from(pluginInstalls)
    .where(and(eq(pluginInstalls.workspaceId, ref.workspaceId), eq(pluginInstalls.key, ref.plugin)))
    .for(how);
  return install;
}

/** Whether the step is there to be done: the plugin is on and says so. */
const isOpen = (install: Awaited<ReturnType<typeof holdInstall>>, ref: FirstStepRef): boolean =>
  install?.state === "enabled" && install.openSteps.includes(ref.step);

/**
 * Says that a step is there to be done here, or is not; said again as it stands, nothing
 * changes. Whoever was asked and has it to do still is told of either: their front page shows it
 * again, or shows it no more, and what asked them of a step that is not there is read.
 */
export async function setFirstStepOpen(
  database: Database,
  ref: FirstStepRef,
  open: boolean,
  now: Date,
): Promise<void> {
  const { openSteps } = pluginInstalls;
  await drizzleOf(database).transaction(async (tx) => {
    const changed = await tx
      .update(pluginInstalls)
      .set({
        openSteps: open
          ? sql`${openSteps} || to_jsonb(${ref.step}::text)`
          : sql`${openSteps} - ${ref.step}::text`,
        updatedAt: now,
      })
      .where(
        and(
          eq(pluginInstalls.workspaceId, ref.workspaceId),
          eq(pluginInstalls.key, ref.plugin),
          open ? sql`not ${openSteps} ? ${ref.step}::text` : sql`${openSteps} ? ${ref.step}::text`,
        ),
      )
      .returning({ key: pluginInstalls.key });
    if (changed.length === 0) {
      return;
    }
    const waiting = await tx
      .select({
        personId: pluginFirstSteps.personId,
        askedEventId: pluginFirstSteps.askedEventId,
      })
      .from(pluginFirstSteps)
      .where(and(ofStep(ref), unsettled, isNotNull(pluginFirstSteps.askedEventId)));
    if (open) {
      await tellPeople(
        tx,
        waiting.map((row) => row.personId),
        ["plugins"],
      );
    } else {
      await letGo(tx, waiting, now);
    }
  });
}

/** Everyone who is in, as much of each as whom a step is for is read of. */
export async function activeMembers(
  database: Database,
  workspaceId: string,
): Promise<readonly Pick<PersonRecord, "id" | "kind" | "role">[]> {
  return drizzleOf(database)
    .select({ id: people.id, kind: people.kind, role: people.role })
    .from(people)
    .where(and(eq(people.workspaceId, workspaceId), eq(people.status, "active")))
    .orderBy(asc(people.id));
}

/** The steps of a plugin a member did or closed, by their keys: what they are shown no more. */
export async function settledFirstSteps(
  database: Database,
  workspaceId: string,
  plugin: string,
  personId: string,
): Promise<ReadonlySet<string>> {
  const rows = await drizzleOf(database)
    .select({ step: pluginFirstSteps.step })
    .from(pluginFirstSteps)
    .where(
      and(
        eq(pluginFirstSteps.workspaceId, workspaceId),
        eq(pluginFirstSteps.pluginKey, plugin),
        eq(pluginFirstSteps.personId, personId),
        settled,
      ),
    );
  return new Set(rows.map((row) => row.step));
}

/**
 * The members have a step no more: what they were asked of it is read, and their windows are told
 * that the step is gone from the front page and the bell from being marked for it.
 */
async function letGo(
  tx: Transaction,
  rows: readonly { readonly personId: string; readonly askedEventId: number | null }[],
  now: Date,
): Promise<void> {
  const asked = rows.flatMap((row) => (row.askedEventId === null ? [] : [row.askedEventId]));
  const persons = rows.map((row) => row.personId);
  if (asked.length > 0) {
    await tx
      .update(notifications)
      .set({ readAt: now })
      .where(
        and(
          inArray(notifications.personId, persons),
          inArray(notifications.eventId, [...new Set(asked)]),
          isNull(notifications.readAt),
        ),
      );
  }
  await tellPeople(tx, persons, ["me", "plugins"]);
}

/** Writes that a step was done by some people, or closed by one, for those of whom it was not written yet. */
async function settle(
  database: Database,
  ref: FirstStepRef,
  how: "doneAt" | "closedAt",
  personIds: readonly string[],
  now: Date,
): Promise<void> {
  await drizzleOf(database).transaction(async (tx) => {
    if ((await holdInstall(tx, ref, "key share")) === undefined) {
      return;
    }
    const here = await tx
      .select({ id: people.id })
      .from(people)
      .where(and(eq(people.workspaceId, ref.workspaceId), inArray(people.id, [...personIds])))
      // In one order whoever writes, so that two that write of the same people wait for each other.
      .orderBy(asc(people.id));
    if (here.length === 0) {
      return;
    }
    const written = await tx
      .insert(pluginFirstSteps)
      .values(
        here.map(({ id }) => ({
          workspaceId: ref.workspaceId,
          pluginKey: ref.plugin,
          step: ref.step,
          personId: id,
          [how]: now,
        })),
      )
      .onConflictDoUpdate({
        target: [
          pluginFirstSteps.workspaceId,
          pluginFirstSteps.pluginKey,
          pluginFirstSteps.step,
          pluginFirstSteps.personId,
        ],
        set: { [how]: now },
        setWhere: isNull(pluginFirstSteps[how]),
      })
      .returning({
        personId: pluginFirstSteps.personId,
        askedEventId: pluginFirstSteps.askedEventId,
      });
    if (written.length > 0) {
      await letGo(tx, written, now);
    }
  });
}

/** These people did the step; an id of nobody of the workspace is passed over. */
export const firstStepDone = (
  database: Database,
  ref: FirstStepRef,
  personIds: readonly string[],
  now: Date,
): Promise<void> => settle(database, ref, "doneAt", personIds, now);

/** The member closed the step: they are shown it no more, whatever the plugin says of it. */
export const closeFirstStep = (
  database: Database,
  ref: FirstStepRef,
  personId: string,
  now: Date,
): Promise<void> => settle(database, ref, "closedAt", [personId], now);

/** These people have the step to do again; that they closed it, or were asked, stands. */
export async function firstStepUndone(
  database: Database,
  ref: FirstStepRef,
  personIds: readonly string[],
): Promise<void> {
  await drizzleOf(database).transaction(async (tx) => {
    const did = and(ofStep(ref), isNotNull(pluginFirstSteps.doneAt));
    // Held in the order `settle` writes them in, so that the two wait for each other.
    const rows = await tx
      .select({ personId: pluginFirstSteps.personId })
      .from(pluginFirstSteps)
      .where(and(did, inArray(pluginFirstSteps.personId, [...personIds])))
      .orderBy(asc(pluginFirstSteps.personId))
      .for("update");
    if (rows.length === 0) {
      return;
    }
    const undone = rows.map((row) => row.personId);
    await tx
      .update(pluginFirstSteps)
      .set({ doneAt: null })
      .where(and(did, inArray(pluginFirstSteps.personId, undone)));
    await tellPeople(tx, undone, ["plugins"]);
  });
}

/** Who did a step, closed it or was asked for it: whoever is left was never asked. */
export async function metFirstStep(
  database: Database,
  ref: FirstStepRef,
): Promise<ReadonlySet<string>> {
  return metIn(drizzleOf(database), ref);
}

async function metIn(
  handle: Transaction | ReturnType<typeof drizzleOf>,
  ref: FirstStepRef,
): Promise<ReadonlySet<string>> {
  const rows = await handle
    .select({ personId: pluginFirstSteps.personId })
    .from(pluginFirstSteps)
    .where(and(ofStep(ref), or(settled, isNotNull(pluginFirstSteps.askedEventId))));
  return new Set(rows.map((row) => row.personId));
}

/**
 * Asks some members for a step, each once however often it is called and by however many
 * processes: one event for all of them, which names nobody, and with it who was asked, by which
 * the board's pass over the feed tells them. The install's row is held meanwhile, so that two
 * passes at once ask one after the other. How many were asked.
 */
export async function askForFirstStep(
  database: Database,
  ref: FirstStepRef,
  input: {
    readonly personIds: readonly string[];
    readonly step: NonNullable<RestEventData["step"]>;
    readonly now: Date;
  },
): Promise<number> {
  return drizzleOf(database).transaction(async (tx) => {
    const install = await holdInstall(tx, ref, "update");
    if (!isOpen(install, ref)) {
      return 0;
    }
    const met = await metIn(tx, ref);
    const personIds = input.personIds.filter((id) => !met.has(id)).sort();
    if (personIds.length === 0) {
      return 0;
    }
    const askedEventId = await recordEvent(tx, {
      workspaceId: ref.workspaceId,
      kind: "plugin.asked",
      actor: undefined,
      plugin: ref.plugin,
      data: { key: ref.plugin, step: input.step, members: personIds.length },
      now: input.now,
    });
    await tx
      .insert(pluginFirstSteps)
      .values(
        personIds.map((personId) => ({
          workspaceId: ref.workspaceId,
          pluginKey: ref.plugin,
          step: ref.step,
          personId,
          askedEventId,
        })),
      )
      .onConflictDoUpdate({
        target: [
          pluginFirstSteps.workspaceId,
          pluginFirstSteps.pluginKey,
          pluginFirstSteps.step,
          pluginFirstSteps.personId,
        ],
        set: { askedEventId },
        setWhere: isNull(pluginFirstSteps.askedEventId),
      });
    return personIds.length;
  });
}

/** The step a `plugin.asked` asks for; nothing of an event that asks for none. */
export function stepAskedFor(event: {
  readonly workspaceId: string;
  readonly plugin?: string | undefined;
  readonly data: RestEventData;
}): FirstStepRef | undefined {
  const { workspaceId, plugin, data } = event;
  return plugin === undefined || data.step === undefined
    ? undefined
    : { workspaceId, plugin, step: data.step.key };
}

/** Whom an event asked for a step, those who have it to do still: nobody who did it or closed it since, and nobody where it is not there any more. */
export async function askedBy(
  database: Database,
  ref: FirstStepRef,
  eventId: number,
): Promise<string[]> {
  const rows = await drizzleOf(database)
    .select({ personId: pluginFirstSteps.personId })
    .from(pluginFirstSteps)
    .innerJoin(
      pluginInstalls,
      and(
        eq(pluginInstalls.workspaceId, pluginFirstSteps.workspaceId),
        eq(pluginInstalls.key, pluginFirstSteps.pluginKey),
        eq(pluginInstalls.state, "enabled"),
        sql`${pluginInstalls.openSteps} ? ${ref.step}::text`,
      ),
    )
    .where(and(ofStep(ref), eq(pluginFirstSteps.askedEventId, eventId), unsettled));
  return rows.map((row) => row.personId);
}

/**
 * Whether one member has the step an event asked them for to do still, held until their
 * notification is written with it: whoever does or closes it meanwhile, or the plugin that closes
 * it for all, comes after, and finds the notification to read.
 */
export async function holdAsked(
  tx: Transaction,
  ref: FirstStepRef,
  eventId: number,
  personId: string,
): Promise<boolean> {
  if (!isOpen(await holdInstall(tx, ref, "share"), ref)) {
    return false;
  }
  const rows = await tx
    .select({ personId: pluginFirstSteps.personId })
    .from(pluginFirstSteps)
    .where(
      and(
        ofStep(ref),
        eq(pluginFirstSteps.personId, personId),
        eq(pluginFirstSteps.askedEventId, eventId),
        unsettled,
      ),
    )
    .for("share");
  return rows.length > 0;
}

/** Forgets every member's standing to the steps of a plugin, as it is purged. */
export async function forgetFirstSteps(
  tx: Transaction,
  input: { readonly workspaceId: string; readonly plugin: string },
): Promise<void> {
  await tx
    .delete(pluginFirstSteps)
    .where(
      and(
        eq(pluginFirstSteps.workspaceId, input.workspaceId),
        eq(pluginFirstSteps.pluginKey, input.plugin),
      ),
    );
}
