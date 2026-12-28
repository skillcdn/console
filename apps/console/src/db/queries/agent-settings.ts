import {
  type AgentSettingKey,
  type AgentSettings,
  changedSettings,
  filledSettings,
  MAX_AGENT_SETTINGS_LENGTH,
  type RestAgentSettingsInput,
  type RestAgentSettingsMovedInput,
  restAgentSettingsSchema,
} from "@skillcdn/console/api";
import { eq } from "drizzle-orm";
import { DomainError } from "../../errors.js";
import { type Database, drizzleOf, type Transaction } from "../client.js";
import { agentSettings } from "../schema.js";
import { tellAgent } from "./changes.js";
import { type Actor, recordEvent } from "./events.js";
import { notErased, type PersonRecord } from "./people.js";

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

const NONE: SettingsRecord = { settings: {}, revision: 0, moved: false, updatedAt: null };

type Row = typeof agentSettings.$inferSelect;

/**
 * A row as its record. The document is read as an answer of the console's is, by the schema
 * and with a word it does not know passed over: a release run again after a newer one wrote a
 * key it has no name for reads the rest. A document that does not read at all is none.
 */
const toRecord = (row: Row): SettingsRecord => {
  const parsed = restAgentSettingsSchema.shape.settings.safeParse(row.settings);
  return {
    settings: parsed.success ? parsed.data : {},
    revision: row.revision,
    moved: row.movedAt !== null,
    updatedAt: row.updatedAt,
  };
};

/** An account's settings; every key at its default where it has none. */
export async function settingsOf(database: Database, personId: string): Promise<SettingsRecord> {
  const [row] = await drizzleOf(database)
    .select()
    .from(agentSettings)
    .where(eq(agentSettings.personId, personId));
  return row === undefined ? NONE : toRecord(row);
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
 * whose word a setting is.
 */
export async function beginSettings(tx: Transaction, personId: string, now: Date): Promise<void> {
  await tx
    .insert(agentSettings)
    .values({ personId, settings: {}, movedAt: now })
    .onConflictDoNothing();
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
    // A page of the account that is open elsewhere shows them as they are now.
    await tellAgent(tx, account.id);
  }
  return toRecord(row ?? before);
}

/**
 * Takes a change of an account's settings: each key named whole, `null` for one put back to
 * its default, the rest as they are. Whoever read them first says the revision they read, and
 * is refused where they were changed since. A change that changes nothing counts as none.
 */
export async function changeSettings(
  database: Database,
  input: {
    readonly account: PersonRecord;
    readonly actor: Actor;
    readonly change: RestAgentSettingsInput["settings"];
    readonly revision?: number | undefined;
    readonly now: Date;
  },
): Promise<SettingsRecord> {
  return drizzleOf(database).transaction(async (tx) => {
    const before = await locked(tx, input.account.id);
    if (input.revision !== undefined && input.revision !== before.revision) {
      throw new SettingsChangedError();
    }
    return write(tx, {
      account: input.account,
      actor: input.actor,
      before,
      next: changedSettings(toRecord(before).settings, input.change),
      moved: false,
      now: input.now,
    });
  });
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
      next: filledSettings(toRecord(before).settings, input.file),
      moved: true,
      now: input.now,
    });
  });
}
