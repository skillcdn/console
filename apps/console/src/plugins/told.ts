/** How many plugins' failures are remembered as told, before the oldest are forgotten and told again. */
const TOLD_AT_MOST = 10_000;
/** How long the end of a plugin is told once for its reason before it is told again. */
const END_EVERY_MS = 60 * 60_000;

/** Keeps `what` as the newest, and forgets the oldest past the bound. */
function keep<T>(all: Map<string, T>, what: string, value: T): void {
  all.delete(what);
  all.set(what, value);
  for (const oldest of all.keys()) {
    if (all.size <= TOLD_AT_MOST) {
      return;
    }
    all.delete(oldest);
  }
}

/**
 * What the boards were told of plugins that are on and do not work: a failure once, however often
 * stock is taken, and that the plugin works again once it does. A console's process takes stock of
 * its plugins as it starts; one that serves several workspaces takes stock of a workspace's each
 * time it is used (ADR-0372), and remembers for all of them, by the workspace and the plugin. So it
 * does with why a plugin was ended, which is told once an hour for each reason.
 */
export class Told {
  private readonly told = new Map<string, string>();
  private readonly ends = new Map<string, number>();

  /** Whether this is told now: another problem than the one that was told last. */
  first(what: string, problem: string): boolean {
    if (this.told.get(what) === problem) {
      return false;
    }
    keep(this.told, what, problem);
    return true;
  }

  /** Whether that is told now which was told as a problem: it is one no more. */
  over(what: string): boolean {
    return this.told.delete(what);
  }

  /** Whether an end for this reason is told now: none was within the hour before. */
  endDue(what: string, why: string, now: number): boolean {
    const last = this.ends.get(`${what} ${why}`);
    return last === undefined || now - last >= END_EVERY_MS;
  }

  /** An end for this reason was told, by whichever event. */
  endTold(what: string, why: string, now: number): void {
    keep(this.ends, `${what} ${why}`, now);
  }
}
