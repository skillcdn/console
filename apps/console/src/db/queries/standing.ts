import { namedTo, type RestTaskSaidBy } from "@skillcdn/console/api";
import { and, desc, eq, gt, inArray, isNull, ne, or, type SQL, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { supervisedBy } from "../../auth/policy.js";
import { type Database, drizzleOf } from "../client.js";
import { events, people, type SignalName } from "../schema.js";
import { calledInWords } from "./agent-runners.js";
import type { EventRecord } from "./events.js";
import { actors, type PersonRecord, personColumns, toPerson } from "./people.js";

// Whose word something on the board is to an agent account, and how they stand to it: what the
// wakes, a task and a decision say of whoever gave, wrote or answered it, so that the account
// neither looks it up nor guesses it (ADR-0260). Anybody who may work in a project writes there
// and gives work to anybody in it (ADR-0042), so that a thing is on the board says nothing of
// whether a supervisor of the account wrote it. Who supervises is the policy's (`supervisedBy`),
// asked as the thing is told or read: whoever left, or supervises the account no longer, is none.

/** Who did a thing of the feed: a member, or a plugin. */
export type Doer =
  | { readonly person: PersonRecord; readonly plugin?: undefined }
  | { readonly plugin: string; readonly person?: undefined };

/**
 * Who did what an event says, for somebody who asks whose word it is. A plugin that acted for a
 * member who did it elsewhere (`via`, ADR-0072) did it as them; what came of a plugin otherwise
 * is the plugin's, though the event names whoever enabled it or ran it: the two are recorded
 * alike, and who enabled it did nothing by it (ADR-0352).
 */
export function doerOf(event: Pick<EventRecord, "actor" | "plugin" | "via">): Doer | undefined {
  if (event.plugin !== undefined && event.via === undefined) {
    return { plugin: event.plugin };
  }
  return event.actor === undefined ? undefined : { person: event.actor };
}

/** Whether a member supervises an agent account, each by their id. */
export type Supervision = (member: string, account: string) => boolean;

const asking = alias(people, "asking");

/**
 * Which of some members supervise which of some agent accounts (ADR-0084): an administrator or
 * whoever is above the account in the reporting line, while they are in, and never the account
 * itself.
 */
export async function supervisionOf(
  database: Database,
  members: readonly (string | undefined)[],
  accounts: readonly string[],
): Promise<Supervision> {
  const asked = [...new Set(members.filter((id) => id !== undefined))];
  if (asked.length === 0 || accounts.length === 0) {
    return () => false;
  }
  const rows = await drizzleOf(database)
    .select({ member: asking.id, account: people.id })
    .from(people)
    .innerJoin(
      asking,
      and(
        eq(asking.workspaceId, people.workspaceId),
        eq(asking.status, "active"),
        ne(asking.id, people.id),
        inArray(asking.id, asked),
      ),
    )
    .where(and(inArray(people.id, [...accounts]), supervisedBy(asking)));
  const known = new Set(rows.map((row) => `${row.member} ${row.account}`));
  return (member, account) => known.has(`${member} ${account}`);
}

/** A member as a wake of the console's names them. */
export const known = (person: PersonRecord): string => `@${calledInWords(person).as}`;

/** Whom the words of a wake may call by name of those who did what it tells of, for its signal to keep beside them (ADR-0352). */
export const namesOf = (doers: readonly (Doer | undefined)[]): SignalName[] =>
  doers.flatMap((doer) =>
    doer?.person === undefined || doer.person.erased === true ? [] : [calledInWords(doer.person)],
  );

/** Whoever did a thing, as a wake of an agent account's names them: by their name alone where they supervise it, else with the words that they do not; with `answersCosts`, that what they answered was theirs to answer all the same (ADR-0374). */
export function doerTo(
  doer: Doer,
  account: string,
  supervises: Supervision,
  answersCosts = false,
): string {
  if (doer.person === undefined) {
    return namedTo(`the plugin ${doer.plugin}`, false);
  }
  const { person } = doer;
  return namedTo(
    person.erased === true ? "a member who was removed" : known(person),
    supervises(person.id, account),
    answersCosts,
  );
}

/** A doing of the feed that makes a task somebody's word. */
interface Doing {
  readonly id: number;
  readonly doer: Doer;
}

/** Built per read, since the module of the people may still be loading when this one is. */
const doingColumns = () => ({
  id: events.id,
  plugin: events.plugin,
  via: events.via,
  added: sql<string[] | null>`${events.data}->'workersAdded'`,
  actor: personColumns(actors),
});

function toDoing(row: {
  readonly id: number;
  readonly plugin: string | null;
  readonly via: string | null;
  readonly actor: Parameters<typeof toPerson>[0] | null;
}): Doing | undefined {
  const doer = doerOf({
    actor: row.actor === null ? undefined : toPerson(row.actor),
    plugin: row.plugin ?? undefined,
    via: row.via ?? undefined,
  });
  return doer === undefined ? undefined : { id: row.id, doer };
}

/** Whether an account did a thing itself. */
const own = (doing: Doing, account: string): boolean => doing.doer.person?.id === account;

/** Whose word a task is to an agent account. */
export interface TaskGiven extends Doing {
  /** Whether they put the account to work on it; else they wrote it, and it took the task itself or is not at work on it. */
  readonly gave: boolean;
}

/**
 * Whose word a task is to each of some agent accounts (ADR-0260): of one at work on it, the last
 * to put it there; where that was the account itself, and of one that is not at work on it,
 * whoever wrote it. Whoever wrote it gave it too, where the account was at work on it from then on.
 */
export async function givenOf(
  database: Database,
  task: { readonly id: string; readonly workers: readonly string[] },
  accounts: readonly string[],
): Promise<Map<string, TaskGiven>> {
  const given = new Map<string, TaskGiven>();
  if (accounts.length === 0) {
    return given;
  }
  const rows = await drizzleOf(database)
    .select(doingColumns())
    .from(events)
    .leftJoin(actors, eq(actors.id, events.actorId))
    .where(
      and(
        eq(events.taskId, task.id),
        or(
          eq(events.kind, "task.created"),
          and(
            eq(events.kind, "task.updated"),
            sql`${events.data}->'workersAdded' ?| ${textArray(accounts)}`,
          ),
        ),
      ),
    )
    .orderBy(desc(events.id));
  const written = rows.find((row) => row.added === null);
  for (const account of accounts) {
    const works = task.workers.includes(account);
    const added = works ? rows.filter((row) => row.added?.includes(account) === true) : [];
    // The last alone: what somebody gave and took back is their word no more.
    const last = added[0] === undefined ? undefined : toDoing(added[0]);
    const wrote = written === undefined ? undefined : toDoing(written);
    if (last !== undefined && !own(last, account)) {
      given.set(account, { ...last, gave: true });
    } else if (wrote !== undefined) {
      const gave = works && added.length === 0 && !own(wrote, account);
      given.set(account, { ...wrote, gave });
    }
  }
  return given;
}

/**
 * Whose word a task is to the agent account that reads it, as the API says it (`saidBy`): who
 * gave it to the account or wrote it, and whoever changed what it says since, its title, its text
 * or its links, and does not supervise the account, the last to first. A supervisor who took a
 * task over as it stood gave it as it stood; what another member wrote into it after is not theirs.
 */
export async function saidByOf(
  database: Database,
  task: { readonly id: string; readonly workers: readonly string[] },
  account: string,
  restPerson: (person: PersonRecord) => NonNullable<RestTaskSaidBy["by"]>,
): Promise<RestTaskSaidBy[]> {
  const given = (await givenOf(database, task, [account])).get(account);
  if (given === undefined) {
    return [];
  }
  const changes = await drizzleOf(database)
    .selectDistinctOn([events.actorId, events.plugin, events.via], doingColumns())
    .from(events)
    .leftJoin(actors, eq(actors.id, events.actorId))
    .where(
      and(
        eq(events.taskId, task.id),
        eq(events.kind, "task.updated"),
        gt(events.id, given.id),
        sql`${events.data}->'fields' ?| ${textArray(["title", "body", "links"])}`,
        or(isNull(events.actorId), ne(events.actorId, account)),
      ),
    )
    .orderBy(events.actorId, events.plugin, events.via, desc(events.id));
  const later = changes.flatMap((row) => toDoing(row) ?? []).sort((a, b) => b.id - a.id);
  const supervises = await supervisionOf(
    database,
    [given, ...later].map((doing) => doing.doer.person?.id),
    [account],
  );
  const said = (did: RestTaskSaidBy["did"], { doer }: Doing): RestTaskSaidBy => ({
    did,
    by: doer.person === undefined ? null : restPerson(doer.person),
    plugin: doer.plugin ?? null,
    supervisor: doer.person !== undefined && supervises(doer.person.id, account),
  });
  const first = own(given, account) ? [] : [said(given.gave ? "gave" : "wrote", given)];
  return [
    ...first,
    ...later
      .map((doing) => said("changed", doing))
      .filter((one) => !one.supervisor && !sameDoer(one, first[0])),
  ];
}

/** Whether two sayings are one member's, or one plugin's. */
const sameDoer = (one: RestTaskSaidBy, other: RestTaskSaidBy | undefined): boolean =>
  other !== undefined && one.by?.id === other.by?.id && one.plugin === other.plugin;

/** Some texts as an array of the database's. */
const textArray = (texts: readonly string[]): SQL =>
  sql`array[${sql.join(
    texts.map((text) => sql`${text}`),
    sql`, `,
  )}]::text[]`;
