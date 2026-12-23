import { ApiError } from "./api.js";

/** How long a read of the feed waits before it asks again, where the console could not say where the feed stands. */
export const FEED_UNSETTLED_RETRY_MS = 1_000;
/** How many times such a read asks before it gives the refusal to whoever asked. */
export const FEED_UNSETTLED_TRIES = 10;
/** How many times it asks where the console says that more happened than it answered (`behind`), before it is taken as it stands. */
export const FEED_BEHIND_TRIES = 3;

/**
 * A read of the feed, asked again while the console answers that it cannot be read yet
 * (`feed.unsettled`, a 503): a process of the console that has not seen the feed settle since
 * it began, while a change is still under way, cannot say where the feed stands, and says so in
 * place of an empty page. An empty page would be a board on which nothing ever happened, and the
 * page would go on from the beginning and be sent the whole history. It is over within a
 * moment: the change ends, or another process answers. Any other refusal is whoever asked's at
 * once, and so is this one after `FEED_UNSETTLED_TRIES`. An answer that says it is `behind` is
 * asked for again too, where whoever asked reads it once and is told of nothing more.
 */
export async function whileFeedSettles<T>(
  read: () => Promise<T>,
  options: {
    readonly signal?: AbortSignal | undefined;
    /** Whether an answer is short of what happened; none is, where left out. */
    readonly behind?: ((answer: T) => boolean) | undefined;
    /** How a wait is made: a timer where left out. */
    readonly sleep?: ((milliseconds: number) => Promise<void>) | undefined;
  } = {},
): Promise<T> {
  const sleep =
    options.sleep ??
    ((milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds)));
  for (let asked = 1; ; asked += 1) {
    try {
      const answer = await read();
      const short = options.behind?.(answer) === true && options.signal?.aborted !== true;
      if (!short || asked >= FEED_BEHIND_TRIES) {
        return answer;
      }
    } catch (failure) {
      const unsettled = failure instanceof ApiError && failure.code === "feed.unsettled";
      if (!unsettled || asked >= FEED_UNSETTLED_TRIES || options.signal?.aborted === true) {
        throw failure;
      }
    }
    await sleep(FEED_UNSETTLED_RETRY_MS);
  }
}
