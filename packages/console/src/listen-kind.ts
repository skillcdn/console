import type { RestListen } from "./schemas.js";

// What a row of where an agent account listens is (ADR-0190, ADR-0216, ADR-0323), as the
// account's page and the command's listing both say it: read from the name alone, since the
// console keeps a place as a name and asks no messenger what it is.

/**
 * The wake sources of the package's own at which a thread is also named by its own id, as a
 * conversation is: at Discord a thread is a channel, and a wake whose channel the source did
 * not know names the thread alone. A row of such a source with no colon may be either, and the
 * runner is what finds out.
 */
const NAMES_A_THREAD_ALONE: ReadonlySet<string> = new Set(["discord"]);

/**
 * A thread followed or let go, a conversation followed or left out of what is gathered, or, at
 * a source that names a thread by its own id too, a row that is one or the other.
 */
export type ListenKind =
  "followed" | "letGo" | "conversationFollowed" | "leftOut" | "eitherFollowed" | "eitherLeftOut";

/** What a row is, by its source, its place and whether its word is `off`. */
export function listenKindOf(listen: Pick<RestListen, "source" | "place" | "off">): ListenKind {
  if (listen.place.includes(":")) {
    return listen.off ? "letGo" : "followed";
  }
  if (NAMES_A_THREAD_ALONE.has(listen.source)) {
    return listen.off ? "eitherLeftOut" : "eitherFollowed";
  }
  return listen.off ? "leftOut" : "conversationFollowed";
}
