import type { DirectoryFailure, ProviderKey } from "@skillcdn/console/api";
import { and, eq, inArray, isNotNull, notInArray, sql } from "drizzle-orm";
import { UNCONNECTED } from "../../own-notices.js";
import { type Database, drizzleOf, type Transaction } from "../client.js";
import { memberDirectories, people } from "../schema.js";
import { type Actor, recordEvent } from "./events.js";
import { closeOwnNotice } from "./own-notices.js";
import { NO_ERASURE_WAITS } from "./people.js";
import { whereAnswerersMove } from "./who-answers.js";

// Where the workspace reads who is in (ADR-0242, ADR-0243): how each directory's readings stand,
// the grant the Workspace's directory at Google is read with, and the administrators told, once
// a state, of what waits for them: a directory not read for hours, a grant taken back, the
// Workspace's directory not connected. Every change that tells is one transaction with its
// event, on the directory's row held for it, so that two processes reading at once tell once.

/** How long every reading of a directory fails before the administrators are told (ADR-0243). */
export const TELL_FAILING_AFTER_MS = 3 * 60 * 60_000;

/** A directory's row as the console keeps it. `token` is sealed, and never leaves the server. */
export interface MemberDirectoryRecord {
  readonly host: ProviderKey;
  readonly token: string | null;
  readonly account: string | null;
  readonly domain: string | null;
  readonly connectedById: string | null;
  readonly connectedAt: Date | null;
  readonly readAt: Date | null;
  readonly members: number | null;
  readonly failingSince: Date | null;
  readonly failure: string | null;
  readonly toldAt: Date | null;
}

const columns = {
  host: memberDirectories.host,
  token: memberDirectories.token,
  account: memberDirectories.account,
  domain: memberDirectories.domain,
  connectedById: memberDirectories.connectedById,
  connectedAt: memberDirectories.connectedAt,
  readAt: memberDirectories.readAt,
  members: memberDirectories.members,
  failingSince: memberDirectories.failingSince,
  failure: memberDirectories.failure,
  toldAt: memberDirectories.toldAt,
};

const ofDirectory = (workspaceId: string, host: ProviderKey) =>
  and(eq(memberDirectories.workspaceId, workspaceId), eq(memberDirectories.host, host));

/** The directories of the workspace that have a row: read, connected, or told of. */
export async function listMemberDirectories(
  database: Database,
  workspaceId: string,
): Promise<MemberDirectoryRecord[]> {
  return drizzleOf(database)
    .select(columns)
    .from(memberDirectories)
    .where(eq(memberDirectories.workspaceId, workspaceId));
}

export async function findMemberDirectory(
  database: Database,
  workspaceId: string,
  host: ProviderKey,
): Promise<MemberDirectoryRecord | undefined> {
  const [row] = await drizzleOf(database)
    .select(columns)
    .from(memberDirectories)
    .where(ofDirectory(workspaceId, host))
    .limit(1);
  return row;
}

/** The directory's row, made where there is none, and held until the transaction ends. */
async function heldRow(
  tx: Transaction,
  workspaceId: string,
  host: ProviderKey,
  now: Date,
): Promise<MemberDirectoryRecord> {
  await tx
    .insert(memberDirectories)
    .values({ workspaceId, host, updatedAt: now })
    .onConflictDoNothing();
  const [row] = await tx
    .select(columns)
    .from(memberDirectories)
    .where(ofDirectory(workspaceId, host))
    .for("update");
  if (row === undefined) {
    throw new Error("a directory's row was made and is not there");
  }
  return row;
}

/** Tells the board how a directory's reading stands, by nobody unless an administrator did it. */
async function tell(
  tx: Transaction,
  input: {
    readonly workspaceId: string;
    readonly host: ProviderKey;
    readonly directory: "unconnected" | "connected" | "failing" | "read";
    readonly detail?: string | undefined;
    readonly actor?: Actor | undefined;
    readonly now: Date;
  },
): Promise<void> {
  await recordEvent(tx, {
    workspaceId: input.workspaceId,
    kind: "workspace.directory_changed",
    actor: input.actor,
    data: {
      host: input.host,
      directory: input.directory,
      ...(input.detail === undefined ? {} : { detail: input.detail }),
    },
    now: input.now,
  });
}

/**
 * Keeps the grant an administrator gave for the Workspace's directory, and the first reading
 * made with it: connected from now on, nothing failing, nothing told; the board is told who
 * connected it.
 */
export async function connectMemberDirectory(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly token: string;
    readonly account: string | undefined;
    readonly domain: string;
    readonly members: number;
    readonly actor: Actor;
    readonly now: Date;
  },
): Promise<void> {
  const { workspaceId, now } = input;
  await drizzleOf(database).transaction(async (tx) => {
    await heldRow(tx, workspaceId, "google", now);
    await tx
      .update(memberDirectories)
      .set({
        token: input.token,
        account: input.account ?? null,
        domain: input.domain,
        connectedById: input.actor.id,
        connectedAt: now,
        readAt: now,
        members: input.members,
        failingSince: null,
        failure: null,
        toldAt: null,
        updatedAt: now,
      })
      .where(ofDirectory(workspaceId, "google"));
    await tell(tx, {
      workspaceId,
      host: "google",
      directory: "connected",
      actor: input.actor,
      now,
    });
  });
}

/**
 * Lets the Workspace's directory go, at an administrator's word: the grant is dropped here and
 * answered, sealed, for the caller to take back at Google; the board is told who let it go,
 * which tells the other administrators, and nothing is told of it again until it is connected
 * once more. Nothing where it was not connected.
 */
export async function disconnectMemberDirectory(
  database: Database,
  input: { readonly workspaceId: string; readonly actor: Actor; readonly now: Date },
): Promise<string | undefined> {
  const { workspaceId, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    const row = await heldRow(tx, workspaceId, "google", now);
    if (row.token === null) {
      return undefined;
    }
    await tx
      .update(memberDirectories)
      .set({
        token: null,
        account: null,
        connectedById: null,
        connectedAt: null,
        failingSince: null,
        failure: null,
        toldAt: now,
        updatedAt: now,
      })
      .where(ofDirectory(workspaceId, "google"));
    await tell(tx, {
      workspaceId,
      host: "google",
      directory: "unconnected",
      actor: input.actor,
      now,
    });
    // Whoever let it go knows, and has nothing to be told of (ADR-0404); the others have.
    await closeOwnNotice(tx, {
      workspaceId,
      personId: input.actor.id,
      key: "directory",
      item: "google",
      occasion: UNCONNECTED,
      now,
    });
    return row.token;
  });
}

/**
 * Lets the Workspace's directory go where the member being erased connected it (ADR-0352): the
 * grant was given by their account at Google and names it, so it goes with them, and the board
 * is told that the directory is not connected, by whoever erased them. In the erasure's own
 * transaction; nothing where another member connected it, or nobody did. The grant is dropped
 * here and taken back nowhere: nothing can use it any more, and it stands at Google until the
 * account that gave it, or the Workspace, removes it there.
 */
export async function forgetDirectoryGrantOf(
  tx: Transaction,
  input: {
    readonly workspaceId: string;
    readonly personId: string;
    readonly actor: Actor;
    readonly now: Date;
  },
): Promise<void> {
  const { workspaceId, personId, now } = input;
  const gone = await tx
    .update(memberDirectories)
    .set({
      token: null,
      account: null,
      connectedById: null,
      connectedAt: null,
      failingSince: null,
      failure: null,
      toldAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(memberDirectories.workspaceId, workspaceId),
        eq(memberDirectories.connectedById, personId),
      ),
    )
    .returning({ host: memberDirectories.host });
  for (const { host } of gone) {
    await tell(tx, { workspaceId, host, directory: "unconnected", actor: input.actor, now });
  }
}

/**
 * A reading of a directory that went through: when, and how many it listed. Where the
 * administrators were told it was failing, they are told it is read again.
 */
export async function noteDirectoryRead(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly host: ProviderKey;
    readonly members: number;
    readonly now: Date;
  },
): Promise<void> {
  const { workspaceId, host, now } = input;
  await drizzleOf(database).transaction(async (tx) => {
    const row = await heldRow(tx, workspaceId, host, now);
    const wasTold = row.toldAt !== null && row.failingSince !== null;
    await tx
      .update(memberDirectories)
      .set({
        readAt: now,
        members: input.members,
        failingSince: null,
        failure: null,
        ...(wasTold ? { toldAt: null } : {}),
        updatedAt: now,
      })
      .where(ofDirectory(workspaceId, host));
    if (wasTold) {
      await tell(tx, { workspaceId, host, directory: "read", now });
    }
  });
}

/**
 * A reading of a directory that failed, and why: failing since the first of a streak. The
 * administrators are told once a streak, when it has lasted `tellAfterMs`, or at once for a
 * grant taken back, which no reading after brings back. Answers whether they were told now.
 */
export async function noteDirectoryFailed(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly host: ProviderKey;
    readonly failure: DirectoryFailure;
    readonly now: Date;
    readonly tellAfterMs?: number | undefined;
  },
): Promise<boolean> {
  const { workspaceId, host, failure, now } = input;
  const after = input.tellAfterMs ?? TELL_FAILING_AFTER_MS;
  return drizzleOf(database).transaction(async (tx) => {
    const row = await heldRow(tx, workspaceId, host, now);
    const since = row.failingSince ?? now;
    const due =
      row.toldAt === null && (failure === "revoked" || now.getTime() - since.getTime() >= after);
    await tx
      .update(memberDirectories)
      .set({
        failingSince: since,
        failure,
        ...(due ? { toldAt: now } : {}),
        updatedAt: now,
      })
      .where(ofDirectory(workspaceId, host));
    if (due) {
      await tell(tx, { workspaceId, host, directory: "failing", detail: failure, now });
    }
    return due;
  });
}

/**
 * The Workspace's directory is not connected where the deployment names a domain: the
 * administrators are told once, and not again until it was connected and let go of. Answers
 * whether they were told now.
 */
export async function noteDirectoryUnconnected(
  database: Database,
  input: { readonly workspaceId: string; readonly domain: string; readonly now: Date },
): Promise<boolean> {
  const { workspaceId, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    const row = await heldRow(tx, workspaceId, "google", now);
    if (row.token !== null || row.toldAt !== null) {
      // Looked at still: the notice that it is not connected stands while this deployment asks (ADR-0404).
      await tx
        .update(memberDirectories)
        .set({ updatedAt: now })
        .where(ofDirectory(workspaceId, "google"));
      return false;
    }
    await tx
      .update(memberDirectories)
      .set({ domain: input.domain, toldAt: now, updatedAt: now })
      .where(ofDirectory(workspaceId, "google"));
    await tell(tx, { workspaceId, host: "google", directory: "unconnected", now });
    return true;
  });
}

/**
 * Keeps the people a Workspace domain let in as its directory has them (ADR-0242): of the
 * members whose source is the domain and whose address is of it, those the directory does not
 * list as in, suspended, archived or gone, are deactivated, by nobody, and marked so; those it
 * lists as in again are let back in, only where a reading had them out, so that someone an
 * administrator deactivated stays so. By the account's id, so that a renamed account changes
 * nothing. Answers the logins, each way.
 */
export async function syncWorkspaceDirectory(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly domain: string;
    /** The ids of the domain's accounts that are in: listed, neither suspended nor archived. */
    readonly activeIds: readonly string[];
    readonly now: Date;
  },
): Promise<{ readonly deactivated: string[]; readonly reactivated: string[] }> {
  const { workspaceId, activeIds, now } = input;
  const domain = input.domain.trim().toLowerCase();
  if (activeIds.length === 0) {
    // A Workspace has its administrators at least: nobody in is a reading gone wrong.
    return { deactivated: [], reactivated: [] };
  }
  return whereAnswerersMove(database, { workspaceId, now }, async (tx) => {
    const ofDomain = and(
      eq(people.workspaceId, workspaceId),
      eq(people.host, "google"),
      eq(people.source, "domain"),
      isNotNull(people.hostAccountId),
      sql`split_part(lower(${people.login}), '@', 2) = ${domain}`,
    );
    const gone = await tx
      .update(people)
      .set({ status: "deactivated", deactivatedAt: now, outOfDirectoryAt: now, updatedAt: now })
      .where(
        and(
          ofDomain,
          eq(people.status, "active"),
          notInArray(people.hostAccountId, [...activeIds]),
        ),
      )
      .returning({ id: people.id, login: people.login });
    const back = await tx
      .update(people)
      .set({
        status: "active",
        deactivatedAt: null,
        outOfDirectoryAt: null,
        ...NO_ERASURE_WAITS,
        updatedAt: now,
      })
      .where(
        and(
          ofDomain,
          eq(people.status, "deactivated"),
          isNotNull(people.outOfDirectoryAt),
          inArray(people.hostAccountId, [...activeIds]),
        ),
      )
      .returning({ id: people.id, login: people.login });
    for (const row of gone) {
      await recordEvent(tx, {
        workspaceId,
        kind: "person.deactivated",
        actor: undefined,
        data: { login: row.login, personId: row.id },
        now,
      });
    }
    for (const row of back) {
      await recordEvent(tx, {
        workspaceId,
        kind: "person.reactivated",
        actor: undefined,
        data: { login: row.login, personId: row.id },
        now,
      });
    }
    return {
      deactivated: gone.map((row) => row.login),
      reactivated: back.map((row) => row.login),
    };
  });
}
