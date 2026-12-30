/** How many plugins' failures are remembered as told, before the oldest are forgotten and told again. */
const TOLD_AT_MOST = 10_000;

/**
 * What the boards were told of plugins that are on and do not work: a failure once, however often
 * stock is taken, and that the plugin works again once it does. A console's process takes stock of
 * its plugins as it starts; one that serves several workspaces takes stock of a workspace's each
 * time it is used (ADR-0372), and remembers for all of them, by the workspace and the plugin.
 */
export class Told {
  private readonly told = new Map<string, string>();

  /** Whether this is told now: another problem than the one that was told last. */
  first(what: string, problem: string): boolean {
    if (this.told.get(what) === problem) {
      return false;
    }
    this.told.delete(what);
    this.told.set(what, problem);
    for (const oldest of this.told.keys()) {
      if (this.told.size <= TOLD_AT_MOST) {
        break;
      }
      this.told.delete(oldest);
    }
    return true;
  }

  /** Whether that is told now which was told as a problem: it is one no more. */
  over(what: string): boolean {
    return this.told.delete(what);
  }
}
