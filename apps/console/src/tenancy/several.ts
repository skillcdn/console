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
