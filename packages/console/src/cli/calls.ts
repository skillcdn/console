import { MAX_COMMENT_MENTIONS } from "../limits.js";
import {
  type CommentMention,
  keptPlaces,
  mentionNames,
  mentionsIn,
  type NameableMember,
  namesOfMembers,
} from "../mentions.js";

// What the calls of a comment just written came to (ADR-0338), for whoever wrote it at the
// command: the console answers with whom it kept, and why another word after an `@` tells nobody
// is read here, in the same way and among the same members. A call is told from another by where
// it stands, since one name may be the beginning of the next. Pure: no I/O.

/** What a comment was kept with: its words, who wrote it, and whom it names, with where. */
export interface WrittenCalls {
  readonly body: string;
  readonly author: NameableMember;
  readonly mentions: readonly CommentMention[];
}

/**
 * Why a word after an `@` tells nobody: `several` who may work in the project are called so, or
 * `nobody` is, or a member who may not work there, `elsewhere`; or it was `unread`, since it
 * stands right after a name of several words that the console knows nobody of the project by; or
 * it is `past` as many as a comment keeps; or a console of another version reads it `otherwise`.
 */
export type WhyUncalled = "several" | "elsewhere" | "nobody" | "unread" | "past" | "otherwise";

export interface UncalledWord {
  /** As written: the whole name where a member is called so, and else the one word. */
  readonly word: string;
  /** The reason, or each that it may be where that is all that is known. */
  readonly why: readonly WhyUncalled[];
}

/** What the writer sees of the members, and of the console that read the calls. */
export interface SeenByWriter<T> {
  /** Who may work in the project; nothing where that is not known. */
  readonly within: readonly T[] | undefined;
  /** Who may not. */
  readonly outside: readonly T[];
  /** Whether the console reads calls as this command does: it is of the same version. */
  readonly alike: boolean;
}

export interface CallsCameTo<T> {
  /** The members it names past as many as a comment keeps, each once. */
  readonly past: readonly T[];
  /** What looks like a call and tells nobody, each once, in the order they come. */
  readonly uncalled: readonly UncalledWord[];
}

/** The first of those that are the same, whatever the case. */
function eachOnce<T>(items: readonly T[], keyOf: (item: T) => string): T[] {
  const first = new Map<string, T>();
  for (const item of items) {
    const key = keyOf(item).toLowerCase();
    if (!first.has(key)) {
      first.set(key, item);
    }
  }
  return [...first.values()];
}

/** Every name of some members, each standing for one thing whoever has it. */
const namesAs = <T>(members: readonly NameableMember[], of: T) =>
  [...namesOfMembers(members).held.keys()].map((name) => [name, of] as const);

/**
 * What looks like a call and was kept for nobody. Read by the names that were `kept` and by the
 * writer's `own`, since a call may stand right after the end of another (`@io/@mira`).
 */
function strays({ body, author, mentions }: WrittenCalls) {
  const kept = keptPlaces(body, mentions);
  const read = mentionsIn(
    body,
    mentionNames<"kept" | "own">([
      ...mentions.map(({ as }) => [as, "kept"] as const),
      ...namesAs([author], "own" as const),
    ]),
  );
  return {
    named: read.named.filter(({ start }) => !kept.has(start)),
    unknown: read.unknown.filter(({ start }) => !kept.has(start)),
    doubtful: read.doubtful.filter((start) => !kept.has(start)),
  };
}

/** Whether all that looks like a call in a comment was kept, so that there is no more to say of it. */
export const allKept = (written: WrittenCalls): boolean =>
  Object.values(strays(written)).every((places) => places.length === 0);

/** Whether a comment names as many as it keeps, so that one more is not among them. */
const isFull = ({ mentions }: WrittenCalls): boolean => mentions.length >= MAX_COMMENT_MENTIONS;
const pastOf = (written: WrittenCalls) => (isFull(written) ? (["past"] as const) : []);

/** What is known of the calls where who may work in the project is not. */
function uncalledAlone(written: WrittenCalls, alike: boolean): UncalledWord[] {
  const { named, unknown } = strays(written);
  const past = pastOf(written);
  const otherwise = alike ? [] : (["otherwise"] as const);
  // As the console reads them, which does not know the writer's own name there.
  const read = mentionsIn(
    written.body,
    mentionNames(written.mentions.map(({ as }) => [as, true] as const)),
  );
  const here = new Set([...read.named, ...read.unknown].map(({ start }) => start));
  const places = [
    // A name that was kept stands there and was not kept there: it begins a longer one, of
    // several. A console that reads otherwise may have passed over the name itself, whose member
    // is told by the other call.
    ...named
      .filter(({ start, of }) => alike && of === "kept" && here.has(start))
      .map(({ start, as }) => ({ start, word: `${as} …`, why: ["several", ...past] as const })),
    ...unknown.map(({ start, word }) => ({
      start,
      word,
      why: here.has(start)
        ? (["nobody", "several", ...past, ...otherwise] as const)
        : (["unread"] as const),
    })),
  ].sort((one, other) => one.start - other.start);
  return eachOnce(places, ({ word }) => word).map(({ start: _, ...one }) => one);
}

/**
 * What the calls came to, read among those the writer sees; no more than is known without them
 * where who may work in the project is not. The longest name that stands after an `@` says whose
 * it is, and of two that are the same, that of one in the project goes before the writer's, and
 * the writer's before one outside. A call by the writer's own name is no mistake.
 */
export function callsCameTo<T extends NameableMember>(
  written: WrittenCalls,
  seen: SeenByWriter<T>,
): CallsCameTo<T> {
  const { body, author, mentions } = written;
  if (seen.within === undefined) {
    return { past: [], uncalled: uncalledAlone(written, seen.alike) };
  }
  const others = (members: readonly T[]) => members.filter(({ id }) => id !== author.id);
  const names = namesOfMembers(others(seen.within));
  // As the console reads them, which knows the names of the project alone; and as the writer
  // does, who knows more, and sees a call after a name that the console does not.
  const here = new Set(mentionsIn(body, names).named.map(({ start }) => start));
  const all = mentionsIn(
    body,
    mentionNames<T | "several" | "own" | "elsewhere">([
      ...[...names.held].map(([name, of]) => [name, of ?? "several"] as const),
      // One the console kept whom no listing answered is passed over as the writer's own is.
      ...mentions.map(({ as }) => [as, "own"] as const),
      ...namesAs([author], "own" as const),
      ...namesAs(others(seen.outside), "elsewhere" as const),
    ]),
  );
  const kept = keptPlaces(body, mentions);
  const told = new Set(mentions.map(({ id }) => id));
  const full = isFull(written);
  const past: T[] = [];
  const uncalled: UncalledWord[] = [];
  const places = [
    ...all.named.map(({ start, as, of }) => ({ start, word: as, of })),
    ...all.unknown.map(({ start, word }) => ({ start, word, of: "nobody" as const })),
  ].sort((one, other) => one.start - other.start);
  for (const { start, word, of } of places) {
    if (kept.has(start) || of === "own") {
      continue;
    }
    if (typeof of === "string") {
      uncalled.push({ word, why: [of] });
    } else if (here.has(start) && seen.alike && !full) {
      // A console that reads as this command does named nobody by it, so it is the name of
      // another too, whom the writer does not see.
      uncalled.push({ word, why: ["several"] });
    } else if (!told.has(of.id)) {
      // Whoever another call of the comment names is told all the same.
      if (!here.has(start)) {
        uncalled.push({ word, why: ["unread"] });
      } else if (seen.alike) {
        past.push(of);
      } else {
        uncalled.push({ word, why: ["several", ...pastOf(written), "otherwise"] });
      }
    }
  }
  return {
    past: eachOnce(past, ({ id }) => id),
    uncalled: eachOnce(uncalled, ({ word }) => word),
  };
}
