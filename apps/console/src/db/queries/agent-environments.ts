import { type EnvironmentStanding, MAX_ENVIRONMENTS } from "@skillcdn/console/api";
import { and, count, desc, eq, gt, isNull, lte } from "drizzle-orm";
import { DomainError } from "../../errors.js";
import { type Database, drizzleOf, type Transaction } from "../client.js";
import { people, sessions } from "../schema.js";
import { tellAgent } from "./changes.js";
import { recordEvent } from "./events.js";
import { notErased, type PersonRecord, personColumns, stillIn, toPerson } from "./people.js";
import { answeredFor } from "./sessions.js";

// The environments an agent account's command is signed in at, away from every machine
// (ADR-0390): each a session of the account made for that place by whoever supervises it.
// It lets in whom the account's own session lets in, ends on its day whether it is used or not,
// and lets nobody in once whoever made it, who alone was shown its secret, supervises the account
// no more. It is no sign-in of the account's: no list of those holds it, and none of what ends
// those ends it, so that a person who ends one here sees all there are.

export class EnvironmentError extends DomainError {
  constructor(code: "agent.environment_not_found" | "agent.too_many_environments") {
    super(
      code,
      code === "agent.environment_not_found"
        ? "the account has no such environment"
        : `an account has ${MAX_ENVIRONMENTS} environments at the most: end one that is not used`,
    );
  }
}

export interface EnvironmentRecord {
  readonly id: string;
  readonly name: string;
  readonly createdAt: Date;
  readonly expiresAt: Date;
  /** When its session was last noted as used; nothing where it never was. */
  readonly lastUsedAt: Date | undefined;
  readonly madeBy: PersonRecord;
  /** Whether it lets anybody in: `left` where whoever made it does not supervise the account now. */
  readonly standing: EnvironmentStanding;
}

/** What a session that nobody presented yet was last seen at: before any use of it, so that its first is noted at once. */
const NEVER = new Date(0);

const columns = {
  id: sessions.id,
  name: sessions.name,
  createdAt: sessions.createdAt,
  expiresAt: sessions.expiresAt,
  lastSeenAt: sessions.lastSeenAt,
};
type Row = {
  readonly id: string;
  readonly name: string | null;
  readonly createdAt: Date;
  readonly expiresAt: Date;
  readonly lastSeenAt: Date;
};
const toEnvironment = (
  { lastSeenAt, name, ...row }: Row,
  madeBy: PersonRecord,
  standing: EnvironmentStanding,
): EnvironmentRecord => ({
  ...row,
  name: name ?? "",
  lastUsedAt: lastSeenAt.getTime() === NEVER.getTime() ? undefined : lastSeenAt,
  madeBy,
  standing,
});

/** An account's environments whose session was not ended, and whose day has not passed at `now`. */
const standing = (personId: string, now: Date) =>
  and(
    eq(sessions.personId, personId),
    eq(sessions.madeFor, "environment"),
    isNull(sessions.endedAt),
    gt(sessions.expiresAt, now),
  );

export async function listEnvironments(
  database: Database,
  personId: string,
  now: Date,
): Promise<EnvironmentRecord[]> {
  const rows = await drizzleOf(database)
    .select({ session: columns, by: personColumns(people) })
    .from(sessions)
    .innerJoin(people, eq(people.id, sessions.madeById))
    .where(standing(personId, now))
    .orderBy(desc(sessions.createdAt), desc(sessions.id));
  const good = await answeredFor(
    database,
    rows.map((row) => row.session.id),
  );
  return rows.map(({ session, by }) =>
    toEnvironment(session, toPerson(by), good.has(session.id) ? "good" : "left"),
  );
}

const tell = async (
  tx: Transaction,
  account: PersonRecord,
  by: PersonRecord,
  now: Date,
): Promise<void> => {
  await recordEvent(tx, {
    workspaceId: account.workspaceId,
    kind: "person.updated",
    actor: { id: by.id },
    data: {
      login: account.login,
      handle: account.handle,
      personId: account.id,
      fields: ["environments"],
    },
    now,
  });
  await tellAgent(tx, account.id);
};

/** Makes the account's session for one environment, by the hash of its secret, and writes on the board who did. */
export async function makeEnvironment(
  database: Database,
  input: {
    readonly account: PersonRecord;
    readonly name: string;
    readonly tokenHash: string;
    readonly expiresAt: Date;
    readonly by: PersonRecord;
    readonly now: Date;
  },
): Promise<EnvironmentRecord> {
  const { account, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    // Before any row is held. One for an account that was let go is its manager to make, as
    // whatever else is written to it is; for one that was erased, nobody makes any (ADR-0352).
    await stillIn(tx, input.by.id);
    await notErased(tx, account.id);
    // Two made at once are counted one after the other: under a lock that stands beside the one
    // each of them holds of the account by now, or the two would wait for each other.
    await tx
      .select({ id: people.id })
      .from(people)
      .where(eq(people.id, account.id))
      .for("no key update");
    const [there] = await tx.select({ n: count() }).from(sessions).where(standing(account.id, now));
    if ((there?.n ?? 0) >= MAX_ENVIRONMENTS) {
      throw new EnvironmentError("agent.too_many_environments");
    }
    const [row] = await tx
      .insert(sessions)
      .values({
        personId: account.id,
        kind: "command",
        madeFor: "environment",
        madeById: input.by.id,
        name: input.name,
        tokenHash: input.tokenHash,
        createdAt: now,
        expiresAt: input.expiresAt,
        lastSeenAt: NEVER,
      })
      .returning(columns);
    if (row === undefined) {
      throw new Error("session insert returned no row");
    }
    await tell(tx, account, input.by, now);
    return toEnvironment(row, input.by, "good");
  });
}

/** Ends one: from the next request on, nothing there is the account. */
export async function endEnvironment(
  database: Database,
  input: {
    readonly account: PersonRecord;
    readonly id: string;
    readonly by: PersonRecord;
    readonly now: Date;
  },
): Promise<void> {
  const { account, now } = input;
  await drizzleOf(database).transaction(async (tx) => {
    await stillIn(tx, input.by.id);
    await notErased(tx, account.id);
    const rows = await tx
      .delete(sessions)
      .where(and(eq(sessions.id, input.id), standing(account.id, now)))
      .returning({ name: sessions.name });
    const [ended] = rows;
    if (ended === undefined) {
      throw new EnvironmentError("agent.environment_not_found");
    }
    // Those whose day passed and that this one was made in place of go with it: their end is seen
    // to, and is not said again (ADR-0404).
    await tx
      .delete(sessions)
      .where(
        and(
          eq(sessions.personId, account.id),
          eq(sessions.madeFor, "environment"),
          eq(sessions.name, ended.name ?? ""),
          lte(sessions.expiresAt, now),
        ),
      );
    await tell(tx, account, input.by, now);
  });
}
