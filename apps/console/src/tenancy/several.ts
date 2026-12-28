/**
 * Runs `run` over every item, `atATime` of them at once, and resolves when each has ended. `run`
 * answers for its own failures: one that throws is waited for no longer, and rejects the whole.
 */
export async function severalAtATime<T>(
  items: readonly T[],
  atATime: number,
  run: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const lane = async (): Promise<void> => {
    while (next < items.length) {
      const item = items[next] as T;
      next += 1;
      await run(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(atATime, items.length) }, lane));
}

/**
 * Answers a function that runs what it is given, `atATime` of them at once at most, the others
 * in the order they came. A place that is given up is handed to the one that waited longest.
 */
export function atMost(atATime: number): <T>(run: () => Promise<T>) => Promise<T> {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async <T>(run: () => Promise<T>): Promise<T> => {
    if (running < atATime) {
      running += 1;
    } else {
      await new Promise<void>((resolve) => waiting.push(resolve));
    }
    try {
      return await run();
    } finally {
      const next = waiting.shift();
      if (next === undefined) {
        running -= 1;
      } else {
        next();
      }
    }
  };
}
