import { useEffect, useState } from "react";

/** How often what a page counts from a moment is drawn again, where it is told to the minute. */
const CLOCK_MS = 5_000;

/**
 * The moment it is, for what a page counts from one: how long an account is at work, and that
 * it is not any more a minute after its work ended. The page keeps that time by itself, and
 * reads nothing for it. Every clock of a page turns at the same moments, so that two things
 * counted from one never disagree. A moment given is the one it stays at, as a list that has
 * a clock of its own, a test or a drawing gives it.
 */
export function useClock(fixed?: number | undefined): number {
  const [now, setNow] = useState(() => Date.now());
  const ticks = fixed === undefined;
  useEffect(() => {
    if (!ticks) {
      return;
    }
    const untilNext = () => CLOCK_MS - (Date.now() % CLOCK_MS);
    let timer = setTimeout(function turn() {
      setNow(Date.now());
      timer = setTimeout(turn, untilNext());
    }, untilNext());
    return () => clearTimeout(timer);
  }, [ticks]);
  return fixed ?? now;
}
