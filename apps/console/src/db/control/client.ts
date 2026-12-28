import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { type DatabaseOptions, openPool } from "../client.js";
import * as schema from "./schema.js";

// The control database's handle (ADR-0363), a type of its own: a query of a board is never handed
// it, and a query of the control database never a board's.

export type ControlDrizzle = NodePgDatabase<typeof schema>;
/** What a function that must compose with others runs in. For this directory only. */
export type ControlTransaction = Parameters<Parameters<ControlDrizzle["transaction"]>[0]>[0];

/**
 * An open pool on the control database. Opaque, as a board's `Database` is: whoever holds it
 * passes it to the functions of this directory, and sees no ORM and no SQL.
 */
export interface ControlDatabase {
  /** True when a query reaches the server. Never throws. */
  ping(): Promise<boolean>;
  /** Waits for checked-out connections to come back, or to be cut off (`over`), then closes the pool. */
  close(): Promise<void>;
}

const handles = new WeakMap<ControlDatabase, ControlDrizzle>();

export function createControlDatabase(options: DatabaseOptions): ControlDatabase {
  const { pool, close } = openPool({
    maxConnections: 2,
    applicationName: "console-control",
    ...options,
  });
  const control: ControlDatabase = Object.freeze({
    ping: async () => {
      try {
        await pool.query("select 1");
        return true;
      } catch {
        return false;
      }
    },
    close,
  });
  handles.set(control, drizzle({ client: pool, schema, casing: "snake_case" }));
  return control;
}

/** Who acts through a handle, by the id of their row: an operator at the deployment's own pages. */
const actors = new WeakMap<ControlDatabase, string>();

/**
 * The same control database, in the hands of an operator (ADR-0367): whatever is done through it
 * is written in the record as theirs, by whichever function writes it, so that none has to be
 * told who asked. Closing it closes nothing: the pool is the one it was made from.
 */
export function controlAs(control: ControlDatabase, operatorId: string): ControlDatabase {
  const theirs: ControlDatabase = Object.freeze({
    ping: control.ping,
    close: async () => {},
  });
  handles.set(theirs, controlDrizzleOf(control));
  actors.set(theirs, operatorId);
  return theirs;
}

/** For this directory only: whose acts a handle's are; nothing for the image's `admin` role. */
export function operatorIdOf(control: ControlDatabase): string | undefined {
  return actors.get(control);
}

/** For this directory only: the ORM behind a {@link ControlDatabase}. */
export function controlDrizzleOf(control: ControlDatabase): ControlDrizzle {
  const handle = handles.get(control);
  if (handle === undefined) {
    throw new TypeError("not a ControlDatabase created by createControlDatabase");
  }
  return handle;
}
