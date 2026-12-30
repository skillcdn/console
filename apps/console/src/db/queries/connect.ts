import type { ConnectAs } from "@skillcdn/console/api";
import { and, asc, count, eq, gt, inArray, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { type ConnectRoom, makingWay } from "../../auth/connect-room.js";
import { DomainError } from "../../errors.js";
import type { ClientPlace } from "../../http/client-place.js";
import { type Database, drizzleOf } from "../client.js";
import { connectRequests, workspaces } from "../schema.js";
import { stillIn } from "./people.js";

// An agent asking to connect (ADR-0011): the code a person approves, the hash of the secret the
// command claims the token with, what the agent calls itself, and the approval once given. The
// row goes when the token is claimed or the request expires; the token itself is never here.

export interface ConnectRequestRecord {
  readonly id: string;
  readonly workspaceId: string;
  readonly code: string;
  /** What the agent calls itself, and where it runs, as the command said. */
  readonly agent: string;
  /** What it asks to be (ADR-0084): an agent of the approver's, with a token; or the approver themselves, with a session of the command's. */
  readonly as: ConnectAs;
  /** The address the request came from, as the trusted proxies resolve it; nothing when the console could not tell. */
  readonly clientAddress: string | undefined;
  /** The place of that address, as a trusted proxy named it (ADR-0240); nothing when none did. */
  readonly clientPlace: ClientPlace | undefined;
  /** What the client called itself, cut to a line; nothing when it said nothing. */
  readonly userAgent: string | undefined;
  /** The person who approved, once one did. */
  readonly approvedById: string | undefined;
  /** What the token is to be called, once approved. */
  readonly name: string | undefined;
  /** How many days the token is to be good for; nothing, once approved, for one that does not expire. */
  readonly tokenDays: number | undefined;
  readonly approvedAt: Date | undefined;
  readonly expiresAt: Date;
  readonly createdAt: Date;
}

/** What is wrong with a connection asked for. `code` is what the API answers with. */
export class ConnectError extends DomainError {
  constructor(code: "connect.not_found" | "connect.approved" | "connect.too_many") {
    super(
      code,
      code === "connect.not_found"
        ? "no connection waits under this code"
        : code === "connect.approved"
          ? "the connection was approved already"
          : "as many connections of the person's are approved and not yet taken up as may be at once",
    );
  }
}

const columns = {
  id: connectRequests.id,
  workspaceId: connectRequests.workspaceId,
  code: connectRequests.code,
  agent: connectRequests.agent,
  as: connectRequests.as,
  clientAddress: connectRequests.clientAddress,
  clientCountry: connectRequests.clientCountry,
  clientRegion: connectRequests.clientRegion,
  clientCity: connectRequests.clientCity,
  userAgent: connectRequests.userAgent,
  approvedById: connectRequests.approvedById,
  name: connectRequests.name,
  tokenDays: connectRequests.tokenDays,
  approvedAt: connectRequests.approvedAt,
  expiresAt: connectRequests.expiresAt,
  createdAt: connectRequests.createdAt,
};

interface Row {
  readonly id: string;
  readonly workspaceId: string;
  readonly code: string;
  readonly agent: string;
  readonly as: string;
  readonly clientAddress: string | null;
  readonly clientCountry: string | null;
  readonly clientRegion: string | null;
  readonly clientCity: string | null;
  readonly userAgent: string | null;
  readonly approvedById: string | null;
  readonly name: string | null;
  readonly tokenDays: number | null;
  readonly approvedAt: Date | null;
  readonly expiresAt: Date;
  readonly createdAt: Date;
}

const toRecord = (row: Row): ConnectRequestRecord => ({
  id: row.id,
  workspaceId: row.workspaceId,
  code: row.code,
  agent: row.agent,
  as: row.as === "self" ? "self" : "agent",
  clientAddress: row.clientAddress ?? undefined,
  clientPlace:
    row.clientCountry === null && row.clientRegion === null && row.clientCity === null
      ? undefined
      : {
          country: row.clientCountry ?? undefined,
          region: row.clientRegion ?? undefined,
          city: row.clientCity ?? undefined,
        },
  userAgent: row.userAgent ?? undefined,
  approvedById: row.approvedById ?? undefined,
  name: row.name ?? undefined,
  tokenDays: row.tokenDays ?? undefined,
  approvedAt: row.approvedAt ?? undefined,
  expiresAt: row.expiresAt,
  createdAt: row.createdAt,
});

/** A request still waiting at `now`: one that has not expired. */
const live = (now: Date) => gt(connectRequests.expiresAt, now);

/**
 * Writes a request down. The workspace holds a bounded number that nobody approved yet, and one
 * network a bounded number of those (ADR-0047): at either bound older ones make way for the new
 * one, as `makingWay` says, so that nobody who begins one is ever refused for what others hold.
 * An approved request is about to be claimed: it stays, and takes nobody's room
 * (`approveConnectRequest` bounds those). What waits is read and the new one written under one
 * lock, so that two asked at once cannot both be the last one there is room for. A code taken by
 * a live request fails the insert.
 */
export async function createConnectRequest(
  database: Database,
  request: {
    readonly workspaceId: string;
    readonly code: string;
    readonly secretHash: string;
    readonly agent: string;
    /** What it asks to be; an agent of the approver's when left out. */
    readonly as?: ConnectAs | undefined;
    /** The address the request came from; nothing when the console could not tell, which counts it with the others it could not tell of. */
    readonly clientAddress: string | undefined;
    /** The place of that address, as a trusted proxy named it; nothing when none did. */
    readonly clientPlace?: ClientPlace | undefined;
    /** What the client called itself, cut to a line already. */
    readonly userAgent?: string | undefined;
    readonly expiresAt: Date;
    readonly now: Date;
    /** How many may wait at once that nobody approved, this one included. */
    readonly room: ConnectRoom;
  },
): Promise<ConnectRequestRecord> {
  return drizzleOf(database).transaction(async (tx) => {
    // The requests are counted one begin at a time, under a lock of their own: a begin anyone
    // may send, nobody signed in, holds up the next begin in the workspace and nothing else, no
    // sign-in and no write of the board.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`connect_requests:${request.workspaceId}`}))`,
    );
    const [workspace] = await tx
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.id, request.workspaceId));
    if (workspace === undefined) {
      throw new Error("the workspace was not found");
    }
    const waiting = await tx
      .select({ id: connectRequests.id, address: connectRequests.clientAddress })
      .from(connectRequests)
      .where(
        and(
          eq(connectRequests.workspaceId, request.workspaceId),
          isNull(connectRequests.approvedAt),
          live(request.now),
        ),
      )
      .orderBy(asc(connectRequests.createdAt), asc(connectRequests.id));
    const makes = makingWay(
      waiting.map((one) => ({ id: one.id, address: one.address ?? undefined })),
      request.clientAddress,
      request.room,
    );
    if (makes.length > 0) {
      // One approved since it was read stays: it is its person's by now.
      await tx
        .delete(connectRequests)
        .where(and(inArray(connectRequests.id, [...makes]), isNull(connectRequests.approvedAt)));
    }
    // A code is unique among the live requests; one that expired makes way for it.
    await tx
      .delete(connectRequests)
      .where(
        and(
          eq(connectRequests.workspaceId, request.workspaceId),
          eq(connectRequests.code, request.code),
          lte(connectRequests.expiresAt, request.now),
        ),
      );
    const [row] = await tx
      .insert(connectRequests)
      .values({
        workspaceId: request.workspaceId,
        code: request.code,
        secretHash: request.secretHash,
        agent: request.agent,
        as: request.as ?? "agent",
        clientAddress: request.clientAddress ?? null,
        clientCountry: request.clientPlace?.country ?? null,
        clientRegion: request.clientPlace?.region ?? null,
        clientCity: request.clientPlace?.city ?? null,
        userAgent: request.userAgent ?? null,
        expiresAt: request.expiresAt,
        createdAt: request.now,
      })
      .returning(columns);
    if (row === undefined) {
      throw new Error("connect request insert returned no row");
    }
    return toRecord(row);
  });
}

/** The live request under a code, for the person who approves it. */
export async function findConnectRequest(
  database: Database,
  workspaceId: string,
  code: string,
  now: Date,
): Promise<ConnectRequestRecord | undefined> {
  const [row] = await drizzleOf(database)
    .select(columns)
    .from(connectRequests)
    .where(
      and(eq(connectRequests.workspaceId, workspaceId), eq(connectRequests.code, code), live(now)),
    )
    .limit(1);
  return row === undefined ? undefined : toRecord(row);
}

/**
 * Notes the approval on the live request under the code: who, what the token is to be called,
 * and for how many days. Nothing for a code no live request has; a request approved already
 * stays as it was and says so. A person holds a bounded number that are approved and not yet
 * claimed, refused beyond it, since nothing makes those go before their time.
 */
export async function approveConnectRequest(
  database: Database,
  approval: {
    readonly workspaceId: string;
    readonly code: string;
    readonly personId: string;
    readonly name: string;
    /** Nothing for a token that does not expire. */
    readonly tokenDays: number | undefined;
    readonly now: Date;
    /** How many of the person's may be approved and not yet claimed, this one included. */
    readonly limit: number;
  },
): Promise<ConnectRequestRecord | undefined> {
  return drizzleOf(database).transaction(async (tx) => {
    await stillIn(tx, approval.personId);
    // One approval of a person's at a time, so that two at once are not both the last one allowed.
    await tx.execute(
      sql`select pg_advisory_xact_lock(hashtext(${`connect_approvals:${approval.personId}`}))`,
    );
    const [found] = await tx
      .select(columns)
      .from(connectRequests)
      .where(
        and(
          eq(connectRequests.workspaceId, approval.workspaceId),
          eq(connectRequests.code, approval.code),
          live(approval.now),
        ),
      )
      .for("update");
    if (found === undefined) {
      return undefined;
    }
    if (found.approvedAt !== null) {
      throw new ConnectError("connect.approved");
    }
    const [theirs] = await tx
      .select({ count: count() })
      .from(connectRequests)
      .where(
        and(
          eq(connectRequests.approvedById, approval.personId),
          isNotNull(connectRequests.approvedAt),
          live(approval.now),
        ),
      );
    if ((theirs?.count ?? 0) >= approval.limit) {
      throw new ConnectError("connect.too_many");
    }
    const [row] = await tx
      .update(connectRequests)
      .set({
        approvedById: approval.personId,
        name: approval.name,
        tokenDays: approval.tokenDays ?? null,
        approvedAt: approval.now,
      })
      .where(eq(connectRequests.id, found.id))
      .returning(columns);
    return row === undefined ? undefined : toRecord(row);
  });
}

/** Takes the live request under a code away: the person said no. True when there was one. */
export async function deleteConnectRequest(
  database: Database,
  workspaceId: string,
  code: string,
  now: Date,
): Promise<boolean> {
  const rows = await drizzleOf(database)
    .delete(connectRequests)
    .where(
      and(eq(connectRequests.workspaceId, workspaceId), eq(connectRequests.code, code), live(now)),
    )
    .returning({ id: connectRequests.id });
  return rows.length > 0;
}

/** What the command gets when it claims with its secret's hash: wait, the approval once, or nothing. */
export type Claim =
  | { readonly status: "pending"; readonly expiresAt: Date }
  | {
      readonly status: "approved";
      readonly personId: string;
      readonly name: string;
      readonly tokenDays: number | undefined;
      /** What the request asked to be: what the claim hands over, a token or a session. */
      readonly as: ConnectAs;
    };

/**
 * The approval under a secret, handed over once: the request's row goes with it, so that a
 * second claim finds nothing. A request not yet approved says to wait.
 */
export async function claimConnectRequest(
  database: Database,
  secretHash: string,
  now: Date,
): Promise<Claim | undefined> {
  return drizzleOf(database).transaction(async (tx) => {
    const [found] = await tx
      .select(columns)
      .from(connectRequests)
      .where(and(eq(connectRequests.secretHash, secretHash), live(now)))
      .for("update");
    if (found === undefined) {
      return undefined;
    }
    if (found.approvedAt === null || found.approvedById === null || found.name === null) {
      return { status: "pending", expiresAt: found.expiresAt };
    }
    await tx.delete(connectRequests).where(eq(connectRequests.id, found.id));
    return {
      status: "approved",
      personId: found.approvedById,
      name: found.name,
      tokenDays: found.tokenDays ?? undefined,
      as: found.as === "self" ? "self" : "agent",
    };
  });
}

/** Removes what time has ended; every read checks the time itself, so this only keeps the table small. */
export async function deleteExpiredConnectRequests(database: Database, now: Date): Promise<number> {
  const rows = await drizzleOf(database)
    .delete(connectRequests)
    .where(lte(connectRequests.expiresAt, now))
    .returning({ id: connectRequests.id });
  return rows.length;
}
