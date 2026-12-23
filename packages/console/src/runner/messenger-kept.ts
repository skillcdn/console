// What a wake source keeps from one run of its own to the next (`WakeHost.kept`, ADR-0166):
// names of its own with an id, a moment or a word under each, never a secret and never a word
// of a message. Every source bounds it in the one way: the latest so many names. Which names
// there are, and what shape each holds, is the source's own to say and to check.

/** How many names a source keeps, of the messages its wakes carried and of where they were raised: the latest. */
export const MAX_KEPT = 2000;

/**
 * Keeps a name as the latest, and lets go of the oldest past the most, but for what is kept
 * apart: the names `apart` answers for, which a source writes too seldom to stay among the
 * latest and cannot do without.
 */
export function keep(
  kept: Map<string, string>,
  name: string,
  value: string,
  apart: (name: string) => boolean = () => false,
): void {
  kept.delete(name);
  kept.set(name, value);
  for (const oldest of kept.keys()) {
    if (kept.size <= MAX_KEPT) {
      break;
    }
    if (oldest !== name && !apart(oldest)) {
      kept.delete(oldest);
    }
  }
}
