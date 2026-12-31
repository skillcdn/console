import { ERASURE_WAIT_DAYS } from "@skillcdn/console/api";
import { and, asc, eq, lt, lte, notInArray } from "drizzle-orm";
import { type Database, drizzleOf } from "../client.js";
import { people } from "../schema.js";
import { type ErasedPerson, erasePerson } from "./erasure.js";
import { type Actor, recordEvent } from "./events.js";
import {
  lockedPerson,
  noLongerErased,
  PersonError,
  type PersonRecord,
  personColumns,
  toPerson,
} from "./people.js";

// The seven days before an erasure (ADR-0406). Asked for, it waits on the member's row and
// nothing else is changed: they stay out, with all that is kept for them. Called off, or once
// they are back in, nothing waits. When its day has come the worker begins it as `erasePerson`
// does, in the name of whoever asked.

/**
 * Asks for the erasure of a member who is out, to begin in seven days; asked again, it begins
 * when it was to. A member who is in is refused as `erasePerson` refuses them, and one who was
 * erased is answered as they stand.
 */
export async function askForErasure(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly actor: Actor;
    readonly personId: string;
    readonly now: Date;
  },
): Promise<PersonRecord> {
  const { workspaceId, actor, personId, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    const person = await lockedPerson(tx, workspaceId, personId, "erased");
    if (person.erased === true || person.eraseAt !== undefined) {
      return person;
    }
    if (person.status !== "deactivated") {
      throw new PersonError("person.still_in");
    }
    const eraseAt = new Date(now.getTime() + ERASURE_WAIT_DAYS * 86_400_000);
    const [row] = await tx
      .update(people)
      .set({ eraseAt, eraseById: actor.id, eraseAgent: actor.agent ?? null, updatedAt: now })
      .where(eq(people.id, personId))
      .returning(personColumns(people));
    if (row === undefined) {
      throw new PersonError("person.not_found");
    }
    await recordEvent(tx, {
      workspaceId,
      kind: "person.erasure_asked",
      actor,
      data: { login: person.login, personId, until: eraseAt.toISOString() },
      now,
    });
    return toPerson(row);
  });
}

/** Calls the erasure of a member off: they stay out, and nothing of theirs went. Nothing changes where none waits. */
export async function callOffErasure(
  database: Database,
  input: {
    readonly workspaceId: string;
    readonly actor: Actor;
    readonly personId: string;
    readonly now: Date;
  },
): Promise<PersonRecord> {
  const { workspaceId, actor, personId, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    const person = await lockedPerson(tx, workspaceId, personId);
    if (person.eraseAt === undefined) {
      return person;
    }
    return noLongerErased(tx, { workspaceId, actor, person, now });
  });
}

/** From when on an erasure is found late: a worker that runs passes every workspace within minutes. */
const LATE_MS = 3_600_000;
/** How much longer one waits, once, that is found late. */
const WAITS_AGAIN_MS = 86_400_000;

/**
 * Lets every erasure that is found more than an hour late wait a day more, once: found late again
 * it begins, or it never would on a console that is switched on now and then. The console was off
 * meanwhile, or its database is a backup's, on which somebody may still have to call off what
 * was called off since.
 */
export async function letLateOnesWait(database: Database, now: Date): Promise<void> {
  await drizzleOf(database)
    .update(people)
    .set({ eraseAt: new Date(now.getTime() + WAITS_AGAIN_MS), erasePutOff: true })
    .where(
      and(lt(people.eraseAt, new Date(now.getTime() - LATE_MS)), eq(people.erasePutOff, false)),
    );
}

/**
 * Begins the erasure whose day came first, of those not `passed`, and answers whose it is. By
 * whoever asked, who may be out by now or erased themselves: what they asked for was theirs to
 * ask, and anyone who administers could call it off until today.
 */
export async function beginErasureDue(
  database: Database,
  input: {
    readonly now: Date;
    readonly passed: readonly string[];
    /** Told whose is begun before it is, so that one that fails is passed over by the next asking. */
    readonly begins: (personId: string) => void;
  },
): Promise<ErasedPerson | "called_off" | undefined> {
  const { now, passed } = input;
  const [due] = await drizzleOf(database)
    .select({
      id: people.id,
      workspaceId: people.workspaceId,
      byId: people.eraseById,
      agent: people.eraseAgent,
    })
    .from(people)
    .where(
      and(
        lte(people.eraseAt, now),
        passed.length === 0 ? undefined : notInArray(people.id, [...passed]),
      ),
    )
    .orderBy(asc(people.eraseAt), asc(people.id))
    .limit(1);
  if (due === undefined || due.byId === null) {
    return undefined;
  }
  input.begins(due.id);
  return await erasePerson(database, {
    workspaceId: due.workspaceId,
    actor: { id: due.byId, agent: due.agent ?? undefined },
    personId: due.id,
    now,
    due: true,
  });
}
