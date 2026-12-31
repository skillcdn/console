import type { ProviderKey } from "@skillcdn/console/api";
import { and, asc, eq, gt, isNull, lte, sql } from "drizzle-orm";
import { writeOperatorAct } from "./audit.js";
import { type ControlDatabase, controlAs, controlDrizzleOf } from "./client.js";
import type { ControlIdentity } from "./identities.js";
import { operatorSessions, operators } from "./schema.js";

// Who operates the deployment through its own pages (ADR-0367), and where they are signed in.
// An operator is granted by a login from the image's `admin` role and is a member of nothing: no
// workspace's database has a word of them, and nothing here says anything of a workspace's
// people. A login stands for one account from its first sign-in on. A session is kept as a hash,
// and goes with the grant, in one transaction.

/** An operator as the image's words and the pages say one. */
export interface OperatorSaid {
  readonly id: string;
  readonly provider: ProviderKey;
  readonly login: string;
}

const providerOf = (value: string): ProviderKey => (value === "google" ? "google" : "gh");

const standing = isNull(operators.revokedAt);
const called = (login: string) => sql`lower(${operators.login}) = lower(${login})`;

/** Lets the account a login names operate the deployment; `already` where it may. */
export async function grantOperator(
  control: ControlDatabase,
  input: { readonly provider: ProviderKey; readonly login: string; readonly now: Date },
): Promise<"granted" | "already"> {
  return controlDrizzleOf(control).transaction(async (tx) => {
    const made = await tx
      .insert(operators)
      .values({ provider: input.provider, login: input.login, grantedAt: input.now })
      .onConflictDoNothing()
      .returning({ id: operators.id });
    if (made.length === 0) {
      return "already";
    }
    await writeOperatorAct(control, tx, {
      act: "operator grant",
      outcome: "done",
      detail: { login: input.login },
      now: input.now,
    });
    return "granted";
  });
}

/**
 * Takes the grant of a login back, and every sign-in under it with it: the request that comes
 * after this commit is nobody's. `none` where no grant stands.
 */
export async function revokeOperator(
  control: ControlDatabase,
  input: { readonly provider: ProviderKey; readonly login: string; readonly now: Date },
): Promise<"revoked" | "none"> {
  return controlDrizzleOf(control).transaction(async (tx) => {
    const [gone] = await tx
      .update(operators)
      .set({ revokedAt: input.now })
      .where(and(eq(operators.provider, input.provider), called(input.login), standing))
      .returning({ id: operators.id });
    if (gone === undefined) {
      return "none";
    }
    await tx.delete(operatorSessions).where(eq(operatorSessions.operatorId, gone.id));
    await writeOperatorAct(control, tx, {
      act: "operator revoke",
      outcome: "done",
      detail: { login: input.login },
      now: input.now,
    });
    return "revoked";
  });
}

/** Everybody who may operate the deployment, by login, with whether they have signed in. */
export async function listOperators(
  control: ControlDatabase,
): Promise<(OperatorSaid & { readonly lastSignedInAt: Date | null })[]> {
  const rows = await controlDrizzleOf(control)
    .select()
    .from(operators)
    .where(standing)
    .orderBy(asc(sql`lower(${operators.login})`), asc(operators.provider));
  return rows.map((row) => ({
    id: row.id,
    provider: providerOf(row.provider),
    login: row.login,
    lastSignedInAt: row.lastSignedInAt,
  }));
}

/**
 * Whether a grant that stands is bound to this account. One whose operator never signed in to
 * the deployment's pages is bound to none, and is nobody's here: its login alone would say who.
 */
export async function isOperatorAccount(
  control: ControlDatabase,
  identity: ControlIdentity,
): Promise<boolean> {
  const [bound] = await controlDrizzleOf(control)
    .select({ id: operators.id })
    .from(operators)
    .where(
      and(
        eq(operators.provider, identity.provider),
        eq(operators.accountId, identity.accountId),
        standing,
      ),
    )
    .limit(1);
  return bound !== undefined;
}

/**
 * Signs in the operator an account at a provider is, or nobody: the grant that is bound to the
 * account, or else the one of its login that is bound to none yet, which is bound to it from now
 * on. The login is kept as the provider says it today, unless another grant stands under it.
 */
export async function signOperatorIn(
  control: ControlDatabase,
  input: {
    readonly provider: ProviderKey;
    readonly accountId: string;
    readonly login: string;
    readonly tokenHash: string;
    readonly expiresAt: Date;
    readonly now: Date;
  },
): Promise<OperatorSaid | undefined> {
  return controlDrizzleOf(control).transaction(async (tx) => {
    const [bound] = await tx
      .select({ id: operators.id, login: operators.login })
      .from(operators)
      .where(
        and(
          eq(operators.provider, input.provider),
          eq(operators.accountId, input.accountId),
          standing,
        ),
      )
      .for("update");
    const [granted] =
      bound !== undefined
        ? [bound]
        : await tx
            .select({ id: operators.id, login: operators.login })
            .from(operators)
            .where(
              and(
                eq(operators.provider, input.provider),
                called(input.login),
                isNull(operators.accountId),
                standing,
              ),
            )
            .for("update");
    if (granted === undefined) {
      return undefined;
    }
    const [another] = await tx
      .select({ id: operators.id })
      .from(operators)
      .where(
        and(
          eq(operators.provider, input.provider),
          called(input.login),
          standing,
          sql`${operators.id} <> ${granted.id}`,
        ),
      );
    const login = another === undefined ? input.login : granted.login;
    await tx
      .update(operators)
      .set({ accountId: input.accountId, login, lastSignedInAt: input.now })
      .where(eq(operators.id, granted.id));
    // What ended of anybody's is swept where one begins: the table holds the sign-ins that stand.
    await tx.delete(operatorSessions).where(lte(operatorSessions.expiresAt, input.now));
    await tx.insert(operatorSessions).values({
      operatorId: granted.id,
      tokenHash: input.tokenHash,
      createdAt: input.now,
      expiresAt: input.expiresAt,
    });
    await writeOperatorAct(controlAs(control, granted.id), tx, {
      act: "operator sign-in",
      outcome: "done",
      now: input.now,
    });
    return { id: granted.id, provider: input.provider, login };
  });
}

/** Whose sign-in a token's hash is, while it lasts and its grant stands, or nobody's. */
export async function findOperatorSession(
  control: ControlDatabase,
  tokenHash: string,
  now: Date,
): Promise<{ readonly operator: OperatorSaid; readonly expiresAt: Date } | undefined> {
  const [row] = await controlDrizzleOf(control)
    .select({
      id: operators.id,
      provider: operators.provider,
      login: operators.login,
      expiresAt: operatorSessions.expiresAt,
    })
    .from(operatorSessions)
    .innerJoin(operators, eq(operators.id, operatorSessions.operatorId))
    .where(
      and(eq(operatorSessions.tokenHash, tokenHash), gt(operatorSessions.expiresAt, now), standing),
    )
    .limit(1);
  return row === undefined
    ? undefined
    : {
        operator: { id: row.id, provider: providerOf(row.provider), login: row.login },
        expiresAt: row.expiresAt,
      };
}

/** Ends one sign-in, by the hash of its token. */
export async function endOperatorSession(
  control: ControlDatabase,
  tokenHash: string,
): Promise<void> {
  await controlDrizzleOf(control)
    .delete(operatorSessions)
    .where(eq(operatorSessions.tokenHash, tokenHash));
}
