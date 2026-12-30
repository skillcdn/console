// How many calls of the products run at once at the console (ADR-0380): each is a process of its
// own, of the products' size, on a machine the console shares among everybody's agents.

/** One call that wants a place. */
interface Asked {
  readonly workspace: string;
  readonly long: boolean;
  readonly take: (release: () => void) => void;
}

export interface Places {
  /**
   * Waits for a place and answers what gives it up; nothing where the wait was given up first.
   * A place goes to whoever waited longest among those that may have one: a workspace holds so
   * many at once, and the calls that last as long as a turn leave one place to those that only
   * hand a message over, of all there are and of a workspace's own, where there is more than one.
   */
  take(asked: {
    readonly workspace: string;
    readonly long: boolean;
    readonly signal: AbortSignal;
  }): Promise<(() => void) | undefined>;
}

/** Room for what waits for a person, which nobody stands in line for: there is some now, or there is none. */
export interface Room {
  /** Takes some for a workspace and answers what gives it up; nothing where the process or the workspace has its share. */
  take(workspace: string): (() => void) | undefined;
}

export function createRoom(bounds: { readonly atOnce: number; readonly aWorkspace: number }): Room {
  const of = new Map<string, number>();
  let taken = 0;
  return {
    take(workspace) {
      const its = of.get(workspace) ?? 0;
      if (taken >= bounds.atOnce || its >= bounds.aWorkspace) {
        return undefined;
      }
      taken += 1;
      of.set(workspace, its + 1);
      let held = true;
      return () => {
        if (!held) {
          return;
        }
        held = false;
        taken -= 1;
        const left = (of.get(workspace) ?? 1) - 1;
        if (left === 0) {
          of.delete(workspace);
        } else {
          of.set(workspace, left);
        }
      };
    },
  };
}

export function createPlaces(bounds: {
  readonly atOnce: number;
  readonly aWorkspace: number;
}): Places {
  const longAtMost = Math.max(1, bounds.atOnce - 1);
  const longAWorkspace = Math.max(1, bounds.aWorkspace - 1);
  let taken = 0;
  let long = 0;
  const of = new Map<string, number>();
  const longOf = new Map<string, number>();
  /** So many more or fewer of a workspace, whose name goes with the last. */
  const add = (to: Map<string, number>, workspace: string, more: number): void => {
    const now = (to.get(workspace) ?? 0) + more;
    if (now === 0) {
      to.delete(workspace);
    } else {
      to.set(workspace, now);
    }
  };
  const waiting: Asked[] = [];

  const may = (asked: Asked): boolean =>
    taken < bounds.atOnce &&
    (of.get(asked.workspace) ?? 0) < bounds.aWorkspace &&
    (!asked.long || (long < longAtMost && (longOf.get(asked.workspace) ?? 0) < longAWorkspace));

  const give = (): void => {
    for (let index = 0; index < waiting.length && taken < bounds.atOnce; ) {
      const asked = waiting[index] as Asked;
      if (!may(asked)) {
        index += 1;
        continue;
      }
      waiting.splice(index, 1);
      taken += 1;
      add(of, asked.workspace, 1);
      if (asked.long) {
        long += 1;
        add(longOf, asked.workspace, 1);
      }
      let held = true;
      asked.take(() => {
        if (!held) {
          return;
        }
        held = false;
        taken -= 1;
        add(of, asked.workspace, -1);
        if (asked.long) {
          long -= 1;
          add(longOf, asked.workspace, -1);
        }
        give();
      });
    }
  };

  return {
    take: ({ workspace, long: lasts, signal }) =>
      new Promise((resolve) => {
        if (signal.aborted) {
          resolve(undefined);
          return;
        }
        const giveUp = (): void => {
          const index = waiting.indexOf(asked);
          if (index >= 0) {
            waiting.splice(index, 1);
          }
          resolve(undefined);
        };
        const asked: Asked = {
          workspace,
          long: lasts,
          take: (release) => {
            signal.removeEventListener("abort", giveUp);
            resolve(release);
          },
        };
        signal.addEventListener("abort", giveUp, { once: true });
        waiting.push(asked);
        give();
      }),
  };
}
