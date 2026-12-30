import type { Database } from "./db/client.js";
import type { Scope } from "./db/queries/events.js";
import { fileBytesOf } from "./db/queries/files.js";
import { ProjectError } from "./db/queries/projects.js";
import { BoundError, storedBytesOf } from "./db/queries/usage.js";
import type { Quotas } from "./quotas.js";

// Whether there is room for some bytes more under a bound (ADR-0365), asked in this one place for
// every way a file comes in: handed in by a run, put in a comment or on a decision, attached to a
// page, sent with a signal, handed in for a transcript, uploaded for a plugin. A picture's
// preview is drawn into memory and kept nowhere, and asks nothing here.
//
// What a count found is kept apart from what is on its way: a file let in is counted from that
// moment, though its row is written a while later and a count before then does not see it. So as
// many as are sent at once are let in as there is room for, and no more, in one process. What
// other processes have written a count finds; what they are writing at that very moment it does
// not, and that much several of them together may pass a bound by.

/** How often the bytes are counted again before a refusal, where what is under way may be counted twice. */
const COUNTED_AGAIN_AT_MOST = 3;

export interface ByteRoomOptions {
  /** The bound as it stands now: one that ends is read as it is asked. */
  readonly atMost: () => number;
  /** How many bytes the database says are held. */
  readonly count: () => Promise<number>;
}

/** The room under one bound on bytes, as one process sees it. */
export class ByteRoom {
  readonly #options: ByteRoomOptions;
  /** What the last count found. */
  #found = 0;
  /** All the bytes ever kept here, and how many of them there were as the last count began. */
  #kept = 0;
  #keptBefore = 0;
  /** The bytes let in and neither kept nor given up yet. */
  #underWay = 0;
  #counting: Promise<void> | undefined;

  constructor(options: ByteRoomOptions) {
    this.#options = options;
  }

  /**
   * Keeps the bytes where there is room for them, and refuses them before anything of them is
   * kept where there is none. They are counted from the moment they are let in: until `keep` has
   * written them as on their way, after it as held, and no more where it gave up.
   */
  async keeping<T>(bytes: number, refusal: () => Error, keep: () => Promise<T>): Promise<T> {
    await this.#letIn(bytes, refusal);
    try {
      const written = await keep();
      this.#kept += bytes;
      return written;
    } finally {
      this.#underWay -= bytes;
    }
  }

  async #letIn(bytes: number, refusal: () => Error): Promise<void> {
    if (bytes > 0 && Number.isFinite(this.#options.atMost())) {
      await this.#count();
      for (let again = 0; this.#over(bytes); again += 1) {
        // Counted again where something is under way, or was kept while it was counted: a count
        // that saw its row already has it twice.
        const sure = this.#underWay === 0 && this.#kept === this.#keptBefore;
        if (sure || again === COUNTED_AGAIN_AT_MOST) {
          throw refusal();
        }
        await this.#count();
      }
    }
    // With nothing awaited since the room was found: whoever waited for the same count finds it
    // taken.
    this.#underWay += bytes;
  }

  #over(bytes: number): boolean {
    const held = this.#found + (this.#kept - this.#keptBefore);
    return held + this.#underWay + bytes > this.#options.atMost();
  }

  /** Counts once for everybody who waits for a count. */
  #count(): Promise<void> {
    this.#counting ??= this.#counted().finally(() => {
      this.#counting = undefined;
    });
    return this.#counting;
  }

  async #counted(): Promise<void> {
    const before = this.#kept;
    this.#found = await this.#options.count();
    this.#keptBefore = before;
  }
}

/** What an `api` process asks before it keeps a file: one for everything of it that keeps any. */
export interface FileRoom {
  /** Keeps files of a project: within what one project's may hold, then within the workspace's. */
  ofProject<T>(scope: Scope, bytes: number, keep: () => Promise<T>): Promise<T>;
  /** Keeps files that are no project's: within what the workspace's may hold. */
  ofWorkspace<T>(workspaceId: string, bytes: number, keep: () => Promise<T>): Promise<T>;
}

export function createFileRoom(options: {
  readonly database: Database;
  readonly quotas: Pick<Quotas, "storedBytes" | "fileBytesPerProject">;
}): FileRoom {
  const { database, quotas } = options;
  const workspaces = roomsBy(
    (workspaceId: string) => workspaceId,
    (workspaceId) => ({
      atMost: () => quotas.storedBytes,
      count: () => storedBytesOf(database, workspaceId),
    }),
  );
  const projects = roomsBy(
    (scope: Scope) => scope.projectId,
    (scope) => ({
      atMost: () => quotas.fileBytesPerProject,
      count: () => fileBytesOf(database, scope),
    }),
  );
  const ofWorkspace: FileRoom["ofWorkspace"] = (workspaceId, bytes, keep) =>
    workspaces(workspaceId).keeping(bytes, () => new BoundError("workspace.too_many_bytes"), keep);
  return {
    ofWorkspace,
    ofProject: (scope, bytes, keep) =>
      projects(scope).keeping(
        bytes,
        () => new ProjectError("project.too_many_bytes"),
        () => ofWorkspace(scope.workspaceId, bytes, keep),
      ),
  };
}

/** The rooms of one kind of holder, by its name, each made as it is first asked for. */
export function roomsBy<Holder>(
  nameOf: (holder: Holder) => string,
  made: (holder: Holder) => ByteRoomOptions,
): (holder: Holder) => ByteRoom {
  const rooms = new Map<string, ByteRoom>();
  return (holder) => {
    const name = nameOf(holder);
    const room = rooms.get(name) ?? new ByteRoom(made(holder));
    rooms.set(name, room);
    return room;
  };
}
