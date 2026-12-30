import { setTimeout as after } from "node:timers/promises";
import { sql } from "drizzle-orm";
import { type ControlDatabase, controlDrizzleOf } from "./client.js";
import { namesOf } from "./cluster.js";

// Who stands at a database's door (ADR-0364): who holds or waits for the lock on a database as an
// object of the server. Any role of the server may ask for one, by the database's name alone: it
// changes a setting of its own there in a transaction it leaves open, or asks for the database to
// be dropped, which is refused only once the lock was got. One that waits for the whole lock keeps
// everyone who connects to that database waiting behind it, and one at `template0` every making;
// no right of the server's takes that away. So whoever stands there is looked for first, whatever
// their role is called, and whose the role is only says who may end their sessions.

/** Who may end the sessions of a role that stands at a door. */
export type EndedBy =
  /** The role that asks, once it lent itself what that role holds: it made it, and administers it. */
  | "administrator"
  /** The role that asks, as it is: it holds what that role holds, or may end anybody's session. */
  | "asker"
  /** Neither: a superuser of the server. */
  | "superuser";

/** A role that stands at the doors of some databases. */
export interface AtADoor {
  /**
   * The role's name; nothing where it is gone and its sessions go on, or where a prepared
   * transaction stands there, which has neither a role's session nor an end of its own.
   */
  readonly role: string | undefined;
  /** The role's number at the server, by which its sessions are found whatever it is called. */
  readonly id: number;
  /** The databases whose lock its sessions hold or wait for. */
  readonly databases: readonly string[];
  /** The sessions' numbers at the server; none for prepared transactions. */
  readonly pids: readonly number[];
  readonly endedBy: EndedBy;
}

/**
 * The databases of a server that are nobody's and every deployment's: the one a workspace's is
 * copied from, which is then not copied while somebody stands at its door, and those that whoever
 * is kept out elsewhere may still sign in to.
 */
const EVERYONES: readonly string[] = ["template0", "template1", "postgres"];

/** How long one who passes may take: whoever is at the same door after it stands there. */
const PASSING_MS = 1_000;

/**
 * Whoever stands at the door of one of `databases`, of the control database or of one that is
 * everyone's ({@link EVERYONES}), and every role the one that asks administers that stands at any
 * database's, since those sessions are its own to end. What another deployment's role does at
 * another's database is that one's to read.
 *
 * Looked for twice where anybody is there: a grant, a rename or a drop takes the lock for a
 * moment and passes. Whoever signs in to a database (`RowExclusiveLock`) and whoever copies one
 * (`ShareLock`) is not at its door but on the way through, and waits there behind others; and
 * what a process of the console's does as the role that asks ends by the bounds of its own
 * connection, the drop of a large database among it.
 */
export async function readDoors(
  control: ControlDatabase,
  databases: readonly string[],
  { passingMs = PASSING_MS }: { readonly passingMs?: number | undefined } = {},
): Promise<AtADoor[]> {
  const look = async () => {
    const { rows } = await controlDrizzleOf(control).execute<{
      session: string;
      pid: number | null;
      id: number;
      role: string | null;
      database: string;
      ended_by: EndedBy;
    }>(
      sql`select concat_ws(' ', coalesce(l.pid::text, l.virtualtransaction), d.oid) as session, l.pid, coalesce(a.usesysid, 0) as id, r.rolname::text as role, d.datname::text as database, case when l.pid is null or r.rolsuper then 'superuser' when pg_has_role(r.oid, 'MEMBER WITH ADMIN OPTION') then 'administrator' when pg_has_role(r.oid, 'USAGE') or pg_has_role('pg_signal_backend', 'USAGE') then 'asker' else 'superuser' end as ended_by from pg_locks l join pg_database d on d.oid = l.objid left join pg_stat_activity a on a.pid = l.pid left join pg_roles r on r.oid = a.usesysid where l.locktype = 'object' and l.classid = 'pg_database'::regclass and l.mode not in ('RowExclusiveLock', 'ShareLock') and (d.datname = current_database() or d.datname = any(${namesOf([...databases, ...EVERYONES])}) or pg_has_role(r.oid, 'MEMBER WITH ADMIN OPTION')) and not (r.rolname is not distinct from current_user and starts_with(a.application_name, 'console-')) order by r.rolname, l.pid, d.datname`,
    );
    return rows;
  };
  const seen = new Set((await look()).map((one) => one.session));
  if (seen.size === 0) {
    return [];
  }
  await after(passingMs);
  const standing = (await look()).filter((one) => seen.has(one.session));
  return [...Map.groupBy(standing, (one) => one.id).values()].flatMap((of) => {
    const [first] = of;
    return first === undefined
      ? []
      : [
          {
            role: first.role ?? undefined,
            id: first.id,
            databases: [...new Set(of.map((one) => one.database))].sort(),
            pids: [...new Set(of.flatMap((one) => (one.pid === null ? [] : [one.pid])))],
            endedBy: first.ended_by,
          },
        ];
  });
}
