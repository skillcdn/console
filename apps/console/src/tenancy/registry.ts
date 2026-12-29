import { systemClock } from "../adapters/system-clock.js";
import type { ControlDatabase } from "../db/control/client.js";
import {
  CONTROL_CHANNEL,
  findWorkspaceRow,
  listWorkspaceRows,
  type WorkspaceRow,
} from "../db/control/workspaces.js";
import { startChannelListener } from "../db/listener.js";
import type { Logger } from "../logger.js";
import type { Clock } from "../ports/clock.js";
import { normalizeHost } from "./host.js";

// The workspaces of a deployment as a process holds them (ADR-0363): read from the control
// database once, kept in memory with every sealed value still sealed, and read again when the
// control database tells of a change and on a timer, in case a telling was missed. A request is
// never answered from the control database itself, and asks it nothing: a host is whatever a
// stranger sends, and one that names no workspace in memory names none, at no cost. While the
// control database is away, the workspaces in memory go on being found, and what changed
// meanwhile is read when it is back.

/**
 * How often the registry is read whole, whatever was told: the longest a process the control
 * database answers goes on with a reading older than a change it was not told of.
 */
export const REGISTRY_REFRESH_EVERY_MS = 30_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** A workspace that is in the registry now and was not, was and is not, or stands otherwise than it did. */
export interface RegistryChange {
  readonly id: string;
  readonly before: WorkspaceRow | undefined;
  readonly after: WorkspaceRow | undefined;
}

export interface RegistryOptions {
  readonly control: ControlDatabase;
  /** The control database's address, for the connection that listens to it. */
  readonly connectionString: string;
  readonly ca?: string | undefined;
  readonly logger: Logger;
  readonly clock?: Clock | undefined;
  readonly refreshEveryMs?: number | undefined;
  /** The listening connection's waits, which a test makes short. */
  readonly reconnectDelayMs?: number | undefined;
  readonly askEveryMs?: number | undefined;
  readonly answerWithinMs?: number | undefined;
  /** Aborted when the time its process has to end is over: its connection is hung up on then. */
  readonly over?: AbortSignal | undefined;
}

export interface WorkspaceRegistry {
  /**
   * The workspace a request's `Host` header names, in whatever state it is, or nothing: for a
   * header that is not one name (`normalizeHost`), and for a name no workspace in memory has.
   * Answered from memory alone: one made since the last reading is found once the registry was
   * told of it, or read again.
   */
  byHost(header: string | undefined): WorkspaceRow | undefined;
  /** A workspace in memory by its id. */
  byId(id: string): WorkspaceRow | undefined;
  /** Every workspace in memory. */
  all(): readonly WorkspaceRow[];
  /** Whether the control database answered the last time it was read, and when it last did. */
  status(): { readonly reachable: boolean; readonly readAt: Date };
  /** Calls back with what a reading found changed; answers what takes the listener away. */
  onChange(listener: (changes: readonly RegistryChange[]) => void): () => void;
  /** Reads the registry whole now. Rejects where the control database does not answer; what is in memory stays. */
  refresh(): Promise<void>;
  close(): Promise<void>;
}

const same = (a: WorkspaceRow, b: WorkspaceRow): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * Opens the registry: reads it whole, and only then answers. Rejects where the control database
 * cannot be read at the start, when there is nothing in memory to answer from.
 */
export async function openRegistry(options: RegistryOptions): Promise<WorkspaceRegistry> {
  const { control, logger } = options;
  const clock = options.clock ?? systemClock;
  let byId = new Map<string, WorkspaceRow>();
  let byHost = new Map<string, WorkspaceRow>();
  const listeners = new Set<(changes: readonly RegistryChange[]) => void>();
  let reachable = true;
  let readAt = clock.now();
  let closed = false;

  const tell = (changes: readonly RegistryChange[]): void => {
    if (changes.length === 0) {
      return;
    }
    for (const listener of listeners) {
      try {
        listener(changes);
      } catch (error) {
        logger.error({ err: error }, "a listener of the registry failed");
      }
    }
  };

  /** Puts one row in memory, or takes it out, and answers the change where it is one. */
  const put = (id: string, row: WorkspaceRow | undefined): RegistryChange | undefined => {
    const before = byId.get(id);
    if (before !== undefined && byHost.get(before.host) === before) {
      byHost.delete(before.host);
    }
    if (row === undefined) {
      byId.delete(id);
    } else {
      byId.set(id, row);
      byHost.set(row.host, row);
    }
    if (before === undefined ? row === undefined : row !== undefined && same(before, row)) {
      return undefined;
    }
    return { id, before, after: row };
  };

  const readAll = async (): Promise<void> => {
    let rows: WorkspaceRow[];
    try {
      rows = await listWorkspaceRows(control);
    } catch (error) {
      reachable = false;
      throw error;
    }
    reachable = true;
    readAt = clock.now();
    const before = byId;
    byId = new Map(rows.map((row) => [row.id, row]));
    byHost = new Map(rows.map((row) => [row.host, row]));
    const changes: RegistryChange[] = [];
    for (const row of rows) {
      const was = before.get(row.id);
      if (was === undefined || !same(was, row)) {
        changes.push({ id: row.id, before: was, after: row });
      }
    }
    for (const [id, was] of before) {
      if (!byId.has(id)) {
        changes.push({ id, before: was, after: undefined });
      }
    }
    tell(changes);
  };

  const readOne = async (id: string): Promise<void> => {
    let row: WorkspaceRow | undefined;
    try {
      row = await findWorkspaceRow(control, { id });
    } catch (error) {
      reachable = false;
      throw error;
    }
    reachable = true;
    const change = put(id, row);
    tell(change === undefined ? [] : [change]);
  };

  // One reading at a time, in the order asked: a row read before another's change is never
  // written over a later reading.
  let queue: Promise<void> = Promise.resolve();
  /** A whole reading that waits its turn, which every asker until it begins shares. */
  let whole: Promise<void> | undefined;
  const refresh = (): Promise<void> => {
    if (whole === undefined) {
      const next = queue.then(() => {
        whole = undefined;
        return closed ? undefined : readAll();
      });
      whole = next;
      queue = next.catch(() => {});
    }
    return whole;
  };
  const refreshOne = (id: string): void => {
    queue = queue
      .then(() => (closed ? undefined : readOne(id)))
      .catch((error: unknown) => {
        logger.warn({ err: error }, "the registry could not be read after a change");
      });
  };
  const refreshLater = (): void => {
    refresh().catch((error: unknown) => {
      logger.warn({ err: error }, "the registry could not be read; what is in memory stays");
    });
  };

  await readAll();

  const listener = startChannelListener({
    connectionString: options.connectionString,
    ca: options.ca,
    logger,
    what: "registry",
    applicationName: "console-registry",
    channels: [CONTROL_CHANNEL],
    onNotification: (_channel, payload) => {
      if (UUID.test(payload)) {
        refreshOne(payload);
      } else {
        refreshLater();
      }
    },
    // What changed before it listened, or while its connection was lost, was told to nobody.
    onListening: refreshLater,
    reconnectDelayMs: options.reconnectDelayMs,
    askEveryMs: options.askEveryMs,
    answerWithinMs: options.answerWithinMs,
    over: options.over,
  });
  const timer = setInterval(refreshLater, options.refreshEveryMs ?? REGISTRY_REFRESH_EVERY_MS);
  timer.unref();

  return {
    byHost(header) {
      const host = normalizeHost(header);
      return host === undefined ? undefined : byHost.get(host);
    },
    byId: (id) => byId.get(id),
    all: () => [...byId.values()],
    status: () => ({ reachable, readAt }),
    onChange(heard) {
      listeners.add(heard);
      return () => {
        listeners.delete(heard);
      };
    },
    refresh,
    async close() {
      closed = true;
      clearInterval(timer);
      listeners.clear();
      await listener.close();
      await queue;
    },
  };
}
