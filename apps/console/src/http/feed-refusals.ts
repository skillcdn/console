import type { Context } from "hono";
import type { Quotas } from "../quotas.js";
import { errorBody } from "./app.js";
import type { LiveFeed } from "./live-feed.js";

// What a stream or a read of a feed is refused with, by every route that answers one.

/**
 * The refusal of one stream more than `owner` may hold, or than the process holds for the workspace:
 * a browser with a tab too many, or a script that opens streams and never closes them, is told
 * to close one or try again later. Nothing where there is room. Asked of every stream there is,
 * the feed's and an agent account's alike, so that all of them count against the one bound.
 */
export function tooManyStreams(
  c: Context,
  feed: Pick<LiveFeed, "streams" | "streamsOf">,
  quotas: Pick<Quotas, "streams" | "streamsPerPerson">,
  owner: string,
): Response | undefined {
  if (feed.streamsOf(owner) < quotas.streamsPerPerson && feed.streams < quotas.streams) {
    return undefined;
  }
  c.header("retry-after", "30");
  return c.json(
    errorBody(
      "feed.too_many",
      "As many streams of the feed are open as one may hold at once. Close one, or try again later.",
    ),
    429,
  );
}

/**
 * The refusal of a read of a feed in a process that never saw the feed settle while a writer is
 * under way (ADR-0125): it cannot say where the feed stands, and an empty page would be taken
 * for a feed with nothing in it, whose reader then goes on from the beginning and is sent the
 * whole history. The reader asks again in a second, by when the writer has ended or another
 * process answers.
 */
export function feedUnsettled(c: Context): Response {
  c.header("retry-after", "1");
  return c.json(
    errorBody("feed.unsettled", "The feed cannot be read yet. Try again in a moment."),
    503,
  );
}
