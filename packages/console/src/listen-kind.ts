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
  | "followed"
  | "letGo"
  | "conversationFollowed"
  | "leftOut"
  | "eitherFollowed"
  | "eitherLeftOut"
  | "consoleAsked"
  | "consoleLeftOut";

/**
 * What the place of a row is: a thread, a conversation, or, where its source names both by an
 * id alone, one or the other; and of the source of the account's other consoles, a console.
 */
export type ListenPlace = "thread" | "conversation" | "either" | "console";

/** The wake source whose places are consoles (ADR-0394): `CONSOLES` of the runner, which no page loads. */
export const OF_CONSOLES = "consoles";

/** What the place of a row is, by its source and its name. */
export function listenPlaceOf(listen: Pick<RestListen, "source" | "place">): ListenPlace {
  if (listen.source === OF_CONSOLES) {
    return "console";
  }
  if (listen.place.includes(":")) {
    return "thread";
  }
  return NAMES_A_THREAD_ALONE.has(listen.source) ? "either" : "conversation";
}

/**
 * Where an account listens in the order a page lists it: what it follows, then what it left out
 * or let go of, each with the conversations before the threads and the latest word first. An
 * account follows a few conversations and, week after week, many threads: in the order of the
 * names, or of the moments alone, the channels it follows are lost among those.
 */
export function listensInOrder<T extends Pick<RestListen, "source" | "place" | "off" | "at">>(
  listens: readonly T[],
): { readonly followed: readonly T[]; readonly left: readonly T[] } {
  const nameOf = (listen: T): string => `${listen.source}:${listen.place}`;
  const rows = [...listens].sort((one, other) => {
    const threads = Number(one.place.includes(":")) - Number(other.place.includes(":"));
    const later = Date.parse(other.at) - Date.parse(one.at);
    // Of two said in one request the moment is one: the name keeps them where they stood.
    return threads || later || (nameOf(one) < nameOf(other) ? -1 : 1);
  });
  return { followed: rows.filter((one) => !one.off), left: rows.filter((one) => one.off) };
}

/** What a row is, by its source, its place and whether its word is `off`. */
export function listenKindOf(listen: Pick<RestListen, "source" | "place" | "off">): ListenKind {
  const place = listenPlaceOf(listen);
  if (place === "thread") {
    return listen.off ? "letGo" : "followed";
  }
  if (place === "console") {
    return listen.off ? "consoleLeftOut" : "consoleAsked";
  }
  if (place === "either") {
    return listen.off ? "eitherLeftOut" : "eitherFollowed";
  }
  return listen.off ? "leftOut" : "conversationFollowed";
}
