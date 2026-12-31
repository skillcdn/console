import { MAX_DECIDERS } from "@skillcdn/console/api";
import { and, asc, desc, eq, inArray, isNotNull, isNull, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  answersCostsOf,
  answersFor,
  mayWorkIn,
  namedForCosts,
  projectInUse,
  reportsTo,
} from "../../auth/policy.js";
import { type Database, drizzleOf, type Transaction } from "../client.js";
import { decisions, people, projects, workspaces } from "../schema.js";
import { tellPeople } from "./changes.js";
import { recordOwnEvents } from "./events.js";
import type { PersonRecord } from "./people.js";

// Whom a question that waits is addressed to, once who may answer it moves (ADR-0374). What an
// agent account may not do on its own word is answered by its supervisors and whom they named,
// as they stand when they answer: whoever it was asked of may be none of these by then, since
// they left, left the project, no longer administer, or the account reports to somebody else. It
// would then lie on the plate of somebody who is refused, and reach nobody who is not.
//
// So every change that can take that from a member runs in `whereAnswerersMove`, and the
// questions left with nobody are addressed anew by it. `who-answers.test.ts` reads the sources
// for a change that does not.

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

/** On a `decisions` row: whether it waits, and is for what an agent account may not do on its own word. */
const waitsForCost = (workspaceId: string) =>
  and(
    eq(decisions.workspaceId, workspaceId),
    isNotNull(decisions.cost),
    isNull(decisions.answeredAt),
  );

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

/**
 * Whom a question is for where it names nobody and is for no cost (ADR-0042). A person's is for
 * themselves, whose agent asks it. An agent account's is for whoever answers for the account, or
 * it would ask itself and wait: its manager, where they may work in the project, else every
 * supervisor who may; its own again where there is none, as where it administers alone. A
 * plugin's question reaches its people outside the project too (`anywhere`), so that being in is
 * enough. Those named for its costs answer its costs alone.
 */
export async function askedWhereNobodyIsNamed(
  tx: Transaction,
  input: { readonly projectId: string; readonly asker: string; readonly anywhere: boolean },
): Promise<readonly string[]> {
  const manages = sql<boolean>`coalesce(${people.managerId} = ${answering.id}, false)`;
  const rows = await tx
    .select({ id: answering.id, manages })
    .from(people)
    .innerJoin(answering, and(eq(answering.workspaceId, people.workspaceId), answersFor(answering)))
    .where(
      and(
        eq(people.id, input.asker),
        input.anywhere ? undefined : mayWorkIn(input.projectId, answering.id),
      ),
    )
    .orderBy(desc(manages), answering.id)
    .limit(MAX_DECIDERS);
  const [first] = rows;
  if (first === undefined) {
    return [input.asker];
  }
  return first.manages ? [first.id] : rows.map((row) => row.id);
}

/**
 * Holds the workspace's row for a question that is asked for a cost, before any other row: whom
 * it is for is read, and the question written, while no change of who answers is under way, so
 * that none is addressed to somebody who is taken off at that moment and seen by nobody.
 */
export async function holdAnswerers(tx: Transaction, workspaceId: string): Promise<void> {
  await tx
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .for("share");
}

/**
 * Addresses anew the questions of a workspace that wait for a cost and are for somebody who
 * cannot answer them, as they stand in this transaction: such a one is taken off where another
 * they are for still can, and where none can they go to whoever would be asked now, who are told
 * as at the asking. Nobody did it but the console, so that whoever made the change is told too
 * where it is them. In a project that is archived nobody answers, and they stay as they are until
 * it is restored. All of them at once, however many wait, with what changed or not at all, and by no
 * statement of each one's own, since every answer to one of them waits meanwhile; the oldest first,
 * as the feed then says them.
 */
export async function addressAnew(
  tx: Transaction,
  input: { readonly workspaceId: string; readonly now: Date },
): Promise<void> {
  const { workspaceId, now } = input;
  const waiting = await tx
    .select({
      id: decisions.id,
      projectId: decisions.projectId,
      question: decisions.question,
      taskId: decisions.taskId,
      runId: decisions.runId,
      raisedById: decisions.raisedById,
      deciderIds: decisions.deciderIds,
    })
    .from(decisions)
    .innerJoin(projects, eq(projects.id, decisions.projectId))
    .where(and(waitsForCost(workspaceId), projectInUse()))
    .orderBy(asc(decisions.createdAt), asc(decisions.id))
    .for("no key update", { of: decisions });
  if (waiting.length === 0) {
    return;
  }
  const answerersOf = await costAnswerersOf(
    tx,
    waiting.map((one) => one.raisedById),
  );
  const here = new Map<string, Asked>();
  for (const row of await tx
    .select({ decision: decisions.id, id: deciders.id, login: deciders.login })
    .from(decisions)
    .innerJoin(deciders, sql`${deciders.id} = any(${decisions.deciderIds})`)
    .where(and(waitsForCost(workspaceId), mayWorkIn(decisions.projectId, deciders.id)))) {
    here.set(`${row.decision} ${row.id}`, { id: row.id, login: row.login });
  }
  /** Whom each account's questions in a project go to now, looked up once however many wait. */
  const asked = new Map<string, readonly Asked[]>();
  /** The questions that go to the same members, which one statement writes. */
  const together = new Map<string, { readonly deciderIds: string[]; readonly of: string[] }>();
  const told = new Set<string>();
  const addressed: Parameters<typeof recordOwnEvents>[1][number][] = [];
  for (const one of waiting) {
    const answer = answerersOf(one.raisedById);
    const left = one.deciderIds.flatMap((id) => {
      const member = answer.some((able) => able.id === id)
        ? here.get(`${one.id} ${id}`)
        : undefined;
      return member ?? [];
    });
    if (left.length === one.deciderIds.length) {
      continue;
    }
    let anew = left;
    if (left.length === 0) {
      const key = `${one.projectId} ${one.raisedById}`;
      anew = [...(asked.get(key) ?? (await askedIn(tx, one.projectId, answer)))];
      asked.set(key, anew);
    }
    const deciderIds = anew.map((member) => member.id);
    if (deciderIds.length === 0) {
      continue;
    }
    const same = together.get(deciderIds.join(" ")) ?? { deciderIds, of: [] };
    same.of.push(one.id);
    together.set(deciderIds.join(" "), same);
    addressed.push({
      workspaceId,
      projectId: one.projectId,
      kind: "decision.addressed",
      taskId: one.taskId ?? undefined,
      decisionId: one.id,
      runId: one.runId ?? undefined,
      data: {
        question: one.question,
        deciders: anew.map((member) => member.login),
        // Each login's member, in the same order: what an erasure finds the name by (ADR-0352).
        deciderIds,
        ...(left.length === 0 ? { decidersAdded: deciderIds } : {}),
      },
      now,
    });
    for (const id of [one.raisedById, ...one.deciderIds, ...deciderIds]) {
      told.add(id);
    }
  }
  await recordOwnEvents(tx, addressed);
  for (const { deciderIds, of } of together.values()) {
    await tx
      .update(decisions)
      .set({ deciderId: deciderIds[0], deciderIds, updatedAt: now })
      .where(inArray(decisions.id, of));
  }
  await tellPeople(tx, [...told]);
}

/**
 * Runs a change that can take from a member what they answer for an agent account: who is in, who
 * administers, who reports to whom, who is named for an account's costs, who may work in a
 * project. In its transaction the questions it leaves with nobody are addressed anew
 * (`addressAnew`), so that nothing is left to be done after it.
 *
 * The workspace's row is held first, as every change to the directory takes it, and then the
 * questions that wait, before `change` holds a project or a member: an answer holds its question
 * before it writes in the project, and neither then waits for the other. They are held against
 * an answer and not against a row that only points at them (`no key update`): the worker writes
 * a notification that holds the project before the question, and each would wait for the other.
 */
export async function whereAnswerersMove<T>(
  database: Database,
  input: { readonly workspaceId: string; readonly now: Date },
  change: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return drizzleOf(database).transaction(async (tx) => {
    await tx
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.id, input.workspaceId))
      .for("no key update");
    await tx
      .select({ id: decisions.id })
      .from(decisions)
      .where(waitsForCost(input.workspaceId))
      .orderBy(asc(decisions.id))
      .for("no key update");
    const done = await change(tx);
    await addressAnew(tx, input);
    return done;
  });
}

/**
 * Those of some members whom a supervisor of an agent account may name for its costs: who is in
 * and whom they see (`visible`, on a `people` row), and neither the account itself nor whoever
 * reports to it, directly or below, whom it can tell what to answer.
 */
export async function nameableForCosts(
  database: Database,
  account: Pick<PersonRecord, "id" | "workspaceId">,
  members: readonly string[],
  visible: SQL,
): Promise<ReadonlySet<string>> {
  if (members.length === 0) {
    return new Set();
  }
  const [seen, below] = await Promise.all([
    drizzleOf(database)
      .select({ id: people.id })
      .from(people)
      .where(
        and(
          eq(people.workspaceId, account.workspaceId),
          inArray(people.id, [...members]),
          eq(people.status, "active"),
          visible,
        ),
      ),
    drizzleOf(database)
      .select({ id: deciders.id })
      .from(people)
      .innerJoin(deciders, reportsTo(deciders.id))
      .where(and(eq(people.id, account.id), inArray(deciders.id, [...members]))),
  ]);
  const not = new Set([account.id, ...below.map((row) => row.id)]);
  return new Set(seen.map((row) => row.id).filter((id) => !not.has(id)));
}
