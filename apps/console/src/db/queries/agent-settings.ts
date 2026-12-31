import {
  type AgentSettingKey,
  type AgentSettings,
  changedSettings,
  filledSettings,
  MAX_AGENT_SETTINGS_LENGTH,
  type RestAgentSettingsInput,
  type RestAgentSettingsMovedInput,
  readAgentSettings,
} from "@skillcdn/console/api";
import { and, eq, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { answersCostsOf } from "../../auth/policy.js";
import { DomainError } from "../../errors.js";
import { type Database, drizzleOf, type Transaction } from "../client.js";
import { agentSettings, people } from "../schema.js";
import { noteMoved } from "./agent-moves.js";
import { type Actor, recordEvent } from "./events.js";
import { notErased, type PersonRecord, personColumns, toPerson } from "./people.js";
import { whereAnswerersMove } from "./who-answers.js";

// An agent account's settings (ADR-0385, docs/specs/runner/settings.md): what the account is on
// whichever machine its runner is, and where it has none. Kept as one small document of names,
// read by the account, its runner and its supervisors, and changed by the account or a
// supervisor, each for the keys that are theirs to say, which the route decides. Every change
// is one transaction with the event that says who made it.

/** An account's settings as the console keeps them. */
export interface SettingsRecord {
  readonly settings: AgentSettings;
  /** How many times they were said anew: what a runner's heartbeat is answered. */
  readonly revision: number;
  /** Whether a desk's `runner.json` was taken into them, after which no desk's file counts. */
  readonly moved: boolean;
  readonly updatedAt: Date | null;
  /** What is kept of them and not read here, by name: a later release's words. */
  readonly notRead: readonly string[];
}

/** Whoever changes the settings read them at another revision than they stand at. */
export class SettingsChangedError extends DomainError {
  constructor() {
    super("agent.settings_changed", "the settings were changed since they were read");
  }
}

/** The settings would be more than an account's may be. */
export class SettingsTooLargeError extends DomainError {
  constructor() {
    super("agent.settings_too_large", "the settings are more than an account's may be");
  }
}

const NONE: SettingsRecord = {
  settings: {},
  revision: 0,
  moved: false,
  updatedAt: null,
  notRead: [],
};

type Row = typeof agentSettings.$inferSelect;

/**
 * A row as its record. The document is read word by word: a release run again after a newer one
 * passes over each word of it that it has no name for, says which, and reads the rest.
 */
const toRecord = (row: Row): SettingsRecord => ({
  ...readAgentSettings(row.settings),
  revision: row.revision,
  moved: row.movedAt !== null,
  updatedAt: row.updatedAt,
});

/** The document as it is kept, with what this release does not read of it: what a change is written onto. */
const documentOf = (row: Row): Readonly<Record<string, unknown>> => ({ ...Object(row.settings) });

/** An account's settings; every key at its default where it has none. */
export async function settingsOf(database: Database, personId: string): Promise<SettingsRecord> {
  const [row] = await drizzleOf(database)
    .select()
    .from(agentSettings)
    .where(eq(agentSettings.personId, personId));
  return row === undefined ? NONE : toRecord(row);
}

/** The settings of several accounts, by their ids: none where an account has none. */
export async function settingsOfAccounts(
  database: Database,
  personIds: readonly string[],
): Promise<ReadonlyMap<string, AgentSettings>> {
  if (personIds.length === 0) {
    return new Map();
  }
  const rows = await drizzleOf(database)
    .select()
    .from(agentSettings)
    .where(inArray(agentSettings.personId, [...personIds]));
  return new Map(rows.map((row) => [row.personId, toRecord(row).settings]));
}

/** Whoever the settings of an account name: `people` again, under another name. */
const named = alias(people, "named");

/** A member named for an account's costs, and whether their answer counts now. */
export interface NamedForCosts {
  readonly person: PersonRecord;
  readonly answers: boolean;
}

/**
 * Who the members are that an account's settings name for its costs, in the order named, whoever
 * asks: nobody who may answer for it is hidden from whoever reads its settings (ADR-0418).
 */
export async function namedForCostsOf(
  database: Database,
  account: string,
  members: readonly string[],
): Promise<readonly NamedForCosts[]> {
  if (members.length === 0) {
    return [];
  }
  const rows = await drizzleOf(database)
    .select({
      person: personColumns(named),
      answers: sql<boolean>`coalesce(${answersCostsOf(named)}, false)`,
    })
    .from(people)
    .innerJoin(named, eq(named.workspaceId, people.workspaceId))
    .where(and(eq(people.id, account), inArray(named.id, [...members])));
  return members.flatMap((id) => {
    const row = rows.find((one) => one.person.id === id);
    return row === undefined ? [] : [{ person: toPerson(row.person), answers: row.answers }];
  });
}

/** How many times an account's settings were said anew: nought where it has none. */
export async function settingsRevisionOf(database: Database, personId: string): Promise<number> {
  const [row] = await drizzleOf(database)
    .select({ revision: agentSettings.revision })
    .from(agentSettings)
    .where(eq(agentSettings.personId, personId));
  return row?.revision ?? 0;
}

/**
 * Marks an account that is made as one with no desk's file to hand over (ADR-0385): only a desk
 * written before the console kept the settings names any, and an account made since has none.
 * What its first desk's file says of them is then never taken, so that no file is a way round
 * whose word a setting is. What whoever makes it said of where it runs stands from the start
 * (ADR-0393), and counts as said once.
 */
export async function beginSettings(
  tx: Transaction,
  personId: string,
  settings: AgentSettings,
  now: Date,
): Promise<void> {
  const said = Object.values(settings).some((value) => value !== undefined);
  await tx
    .insert(agentSettings)
    .values({
      personId,
      settings,
      movedAt: now,
      ...(said ? { revision: 1, updatedAt: now } : {}),
    })
    .onConflictDoNothing();
}

/** An account's settings as they are, and as they stay until the transaction ends: whatever changes them waits for it. */
export async function settingsHeld(tx: Transaction, personId: string): Promise<SettingsRecord> {
  return toRecord(await locked(tx, personId));
}

/** The account's row, made when there was none, and held for the change that follows. */
async function locked(tx: Transaction, personId: string): Promise<Row> {
  await notErased(tx, personId);
  await tx.insert(agentSettings).values({ personId, settings: {} }).onConflictDoNothing();
  const [row] = await tx
    .select()
    .from(agentSettings)
    .where(eq(agentSettings.personId, personId))
    .for("update");
  if (row === undefined) {
    throw new Error("agent settings row was not made");
  }
  return row;
}

async function write(
  tx: Transaction,
  input: {
    readonly account: PersonRecord;
    readonly actor: Actor;
    readonly asAsked?: boolean | undefined;
    readonly before: Row;
    readonly next: { readonly settings: AgentSettings; readonly keys: readonly AgentSettingKey[] };
    readonly moved: boolean;
    readonly now: Date;
  },
): Promise<SettingsRecord> {
  const { account, before, next, now } = input;
  if (next.keys.length === 0 && !input.moved) {
    return toRecord(before);
  }
  if (JSON.stringify(next.settings).length > MAX_AGENT_SETTINGS_LENGTH) {
    throw new SettingsTooLargeError();
  }
  const [row] = await tx
    .update(agentSettings)
    .set({
      settings: next.settings,
      ...(next.keys.length === 0 ? {} : { revision: before.revision + 1, updatedAt: now }),
      ...(input.moved ? { movedAt: now } : {}),
    })
    .where(eq(agentSettings.personId, account.id))
    .returning();
  const runsAt = (settings: AgentSettings) => (settings.runs === "hosted" ? "cloud" : "machine");
  if (runsAt(next.settings) !== runsAt(before.settings)) {
    const by = input.asAsked === true ? undefined : input.actor;
    await noteMoved(tx, account, by, runsAt(next.settings), now);
  }
  if (next.keys.length > 0) {
    await recordEvent(tx, {
      workspaceId: account.workspaceId,
      kind: "person.updated",
      actor: input.actor,
      data: {
        login: account.login,
        handle: account.handle,
        personId: account.id,
        fields: ["settings"],
      },
      now,
    });
  }
  return toRecord(row ?? before);
}

/**
 * Takes a change of an account's settings: each key named whole, `null` for one put back to
 * its default, the rest as they are, also what this release does not read. Whoever read them
 * first says the revision they read, and is refused where they were changed since; and what of
 * them they did not read themselves, which stays too. A change that changes nothing counts as
 * none. `asAsked` is said of a move the console makes for `actor`, who asked for it before: it is
 * made where that is so still once nobody else changes the settings.
 */
export async function changeSettings(
  database: Database,
  input: {
    readonly account: PersonRecord;
    readonly actor: Actor;
    readonly asAsked?: ((tx: Transaction) => Promise<boolean>) | undefined;
    readonly change: RestAgentSettingsInput["settings"];
    readonly revision?: number | undefined;
    readonly notRead?: readonly string[] | undefined;
    readonly now: Date;
  },
): Promise<SettingsRecord> {
  const work = async (tx: Transaction): Promise<SettingsRecord> => {
    const before = await locked(tx, input.account.id);
    if (
      (input.revision !== undefined && input.revision !== before.revision) ||
      (input.asAsked !== undefined && !(await input.asAsked(tx)))
    ) {
      throw new SettingsChangedError();
    }
    return write(tx, {
      account: input.account,
      actor: input.actor,
      asAsked: input.asAsked !== undefined,
      before,
      next: changedSettings(documentOf(before), input.change, input.notRead),
      moved: false,
      now: input.now,
    });
  };
  // Who else answers for the account: a question that waits goes on to who does now.
  return input.change.costs === undefined
    ? drizzleOf(database).transaction(work)
    : whereAnswerersMove(
        database,
        { workspaceId: input.account.workspaceId, now: input.now },
        work,
      );
}

/**
 * Takes what a desk's `runner.json` said of the settings, once an account (ADR-0385): each key
 * fills what the console holds no word of, one it holds stays, and from then on no desk's file
 * is taken, this account's second desk among them. Answers the settings as they are then.
 */
export async function takeMovedSettings(
  database: Database,
  input: {
    readonly account: PersonRecord;
    readonly file: RestAgentSettingsMovedInput["settings"];
    readonly now: Date;
  },
): Promise<SettingsRecord> {
  return drizzleOf(database).transaction(async (tx) => {
    const before = await locked(tx, input.account.id);
    if (before.movedAt !== null) {
      return toRecord(before);
    }
    return write(tx, {
      account: input.account,
      actor: { id: input.account.id },
      before,
      next: filledSettings(documentOf(before), input.file),
      moved: true,
      now: input.now,
    });
  });
}
