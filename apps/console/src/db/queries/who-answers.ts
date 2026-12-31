import { MAX_DECIDERS } from "@skillcdn/console/api";
import { and, eq, inArray, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { answersCostsOf, mayWorkIn, namedForCosts, reportsTo } from "../../auth/policy.js";
import { type Database, drizzleOf, type Transaction } from "../client.js";
import { people } from "../schema.js";

// Who answers what an agent account may not do on its own word (ADR-0374), and whom of them it is
// asked of: read where it is asked and where it is answered, as they stand then.

/** The members a question is for: `people` again, under another name. */
const deciders = alias(people, "deciders");

/** Whoever may answer for an account: `people` again too. */
const answering = alias(people, "answering");

/** A member who answers what an agent account may not do on its own word. */
export interface CostAnswerer {
  readonly id: string;
  /** Whether it is asked before the others: the account's manager, or whom its supervisors named. */
  readonly first: boolean;
}

/**
 * Who answers what each of some agent accounts may not do on its own word (ADR-0374), as
 * `answersCostsOf` says: its supervisors, and those they named for it, whoever is asked first
 * before the rest and the manager before all. An account that administers and whom nobody in
 * supervises has nobody of these: it answers for itself, so that nothing waits for good.
 */
export async function costAnswerersOf(
  handle: Transaction | ReturnType<typeof drizzleOf>,
  accounts: readonly string[],
): Promise<(account: string) => readonly CostAnswerer[]> {
  if (accounts.length === 0) {
    return () => [];
  }
  const rows = await handle
    .select({
      account: people.id,
      administers: sql<boolean>`${people.role} = 'admin'`,
      answers: answering.id,
      manages: sql<boolean>`coalesce(${people.managerId} = ${answering.id}, false)`,
      named: sql<boolean>`coalesce(${namedForCosts(answering.id)}, false)`,
    })
    .from(people)
    .leftJoin(
      answering,
      and(eq(answering.workspaceId, people.workspaceId), answersCostsOf(answering)),
    )
    .where(inArray(people.id, [...new Set(accounts)]))
    .orderBy(answering.id);
  return (account) => {
    const own = rows.filter((row) => row.account === account);
    const [none] = own;
    if (none !== undefined && none.answers === null) {
      return none.administers ? [{ id: account, first: true }] : [];
    }
    const rank = (row: (typeof own)[number]): number => (row.manages ? 0 : row.named ? 1 : 2);
    return [...own]
      .sort((one, other) => rank(one) - rank(other))
      .flatMap((row) => (row.answers === null ? [] : [{ id: row.answers, first: rank(row) < 2 }]));
  };
}

/** A member a question is for, as its event names them. */
interface Asked {
  readonly id: string;
  readonly login: string;
}

/**
 * Whom what an agent account may not do on its own word is asked of in a project, of those who
 * answer it: its manager and whom its supervisors named for that, who may work there; where none
 * of them may, every supervisor who does. Nobody where none of all these may, as in a project
 * that is archived.
 */
export async function askedIn(
  tx: Transaction,
  projectId: string,
  answer: readonly CostAnswerer[],
): Promise<readonly Asked[]> {
  const rows = await tx
    .select({ id: deciders.id, login: deciders.login })
    .from(deciders)
    .where(
      and(
        inArray(
          deciders.id,
          answer.map((one) => one.id),
        ),
        mayWorkIn(projectId, deciders.id),
      ),
    );
  const here = new Map(rows.map((row) => [row.id, row]));
  const able = answer.filter((one) => here.has(one.id));
  const first = able.filter((one) => one.first);
  return (first.length > 0 ? first : able)
    .slice(0, MAX_DECIDERS)
    .flatMap((one) => here.get(one.id) ?? []);
}

/** Those of some members who report to an agent account, directly or below: nobody it can tell what to answer is named for its costs. */
export async function thoseBelow(
  database: Database,
  account: string,
  members: readonly string[],
): Promise<readonly string[]> {
  if (members.length === 0) {
    return [];
  }
  const rows = await drizzleOf(database)
    .select({ id: deciders.id })
    .from(people)
    .innerJoin(deciders, reportsTo(deciders.id))
    .where(and(eq(people.id, account), inArray(deciders.id, [...members])));
  return rows.map((row) => row.id);
}
