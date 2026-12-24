import {
  type DiscordHears,
  type DiscordPlace,
  type DiscordState,
  discordEndedSince,
  discordHearsOf,
  discordJoinedSince,
  discordMadeFor,
  discordMemberOf,
  discordStateAsks,
  discordStateBegan,
  discordStateJoined,
  discordStateLearns,
  discordStateLeft,
  discordStateLetGo,
  discordStateRefused,
} from "./discord-event.js";
import {
  discordOwedOf,
  followedAs,
  forgetSaid,
  keepDiscord,
  keepSaid,
  keepUnseen,
  owedAs,
  saidAs,
  unseenAs,
} from "./discord-kept.js";
import {
  type DiscordChannel,
  type DiscordClient,
  type DiscordRefusal,
  discordForNow,
  isDiscordThread,
  isSnowflake,
  momentOfSnowflake,
} from "./discord-rest.js";
import { gapPlaces } from "./messenger-gap.js";
import { within } from "./messenger-reads.js";
import type { WakeHost, WakeListen } from "./types.js";

// What the account said of a thread, brought about at Discord (ADR-0322): the bot joins a thread
// the account said to follow and leaves one it let go, and joins a thread the account wrote in.
// The membership is how a following is brought about, and decides none (`discordFollowedAt`);
// this part makes the calls, one after another in an order of its own, so that none of them
// holds a wake:
//
// - each call within the wait a wake's reads have, and no longer;
// - what is to do is asked again when a call's turn comes, by what the account says and what
//   the source knows at that moment, and not by what stood when it was lined up;
// - a word is done with once Discord did it, or refused it for a reason of the thread's own
//   that no waiting mends; a thread that is archived, or that does not exist yet, is asked
//   again once it is heard of, however many sessions begin meanwhile, and so is a thread to
//   leave that Discord refuses the bot the sight of, since it takes nobody out of a thread for
//   that: kept from one run to the next, since Discord refuses the sight of a private thread
//   the bot is no member of the same, which nothing says again; and a call that got no answer,
//   met a limit or a refused token is asked again after a wait that doubles, so many times;
// - no thread is left on what the source merely does not know: where nothing says whether the
//   bot is a member of a thread the account let go, Discord is asked of the thread first, and
//   the bot leaves only where it has been a member since before the word;
// - a join for what the account follows by itself, a thread it wrote in or followed again while
//   the bot was leaving it, is asked wherever the bot is no member, but while one is under way
//   or has its turn to come: a message heard while no session stands is owed its join until one
//   does, a call that came to nothing is tried again as a word's is, and one Discord refused
//   for good where the account writes there again, a try a message;
// - where nothing says whether the place the account wrote in is a thread, Discord is asked of
//   the place first;
// - a thread the account let go and followed again since, by a message of its own or one that
//   names it, is left alone: where only what the source keeps says so, that name is kept again
//   as the latest whenever anything else was kept since, for as long as the word stands.

/** How long a limit on requests is waited out to join or leave a thread, within the wait a call has. */
const PATIENCE_MS = 5000;
/**
 * How long a word whose call came to nothing waits before it is asked again the first time:
 * twice as long each time after, so the last of the tries comes a little over half an hour
 * after the first, and later where Discord names a longer wait.
 */
export const DISCORD_WORD_WAIT_MS = 15_000;
/** How many times a word is asked in all, until a session begins anew or the account says the word again. */
export const DISCORD_WORD_TRIES = 8;
/** Of how many threads the source remembers that a line said something, before it forgets them all. */
const MAX_SAID = 1000;
/** How many joins for what the account follows by itself wait for their turn: the latest. */
const MAX_OWED = 100;

/** A word's moment as it is kept once the word was brought about. */
const momentOf = (word: WakeListen): string => String(Math.max(0, Math.floor(word.at)));

/** What is to do of a thread at this moment. */
type Deed =
  | { readonly does: "nothing" }
  /** What the source knows says that the word is brought about already. */
  | { readonly does: "settled"; readonly word: WakeListen }
  /** A thread to leave of which nothing says whether the bot is a member: Discord is asked first. */
  | { readonly does: "ask"; readonly word: WakeListen }
  | { readonly does: "leave"; readonly word: WakeListen }
  /** With no word, for a message of the account's own. */
  | { readonly does: "join"; readonly word: WakeListen | undefined };

const NOTHING: Deed = { does: "nothing" };

/** A word whose call came to nothing and is asked again: which word, how many times so far, and not before when. */
interface Tried {
  readonly at: number;
  readonly count: number;
  readonly next: number;
}

/**
 * A word that waits for its thread to be heard of: which word, and the thread as the source
 * knew it when the wait began, where it knew it as one that is not archived. Discord saying the
 * thread again, among those of a server or of channels the bot came to see, in an event of the
 * thread or in an answer, puts another in its place: the thread is heard of then, where it is
 * said as one that is not archived. A word of the bot's membership alone puts none, and is
 * heard of by its event (`heardOf`).
 */
interface Waits {
  readonly at: number;
  readonly seen: DiscordPlace | undefined;
}

/** A join for what the account follows by itself that Discord did not answer yet: how many times it came to nothing, not before when it is asked, and whether it is the join back after a leave. */
interface Owed {
  readonly count: number;
  readonly next: number;
  readonly back: boolean;
}

/** How long a call that came to nothing waits before it is asked the next time. */
const waitOf = (count: number, answer: DiscordRefusal): number =>
  Math.max((answer.after ?? 0) * 1000, DISCORD_WORD_WAIT_MS * 2 ** (count - 1));

/**
 * The refusals that say the bot may not see a thread or its channel, by Discord's number or by
 * a 403 that names none. Discord takes nobody out of a thread for that (its page on threads):
 * the bot may be a member still, so a word that lets such a thread go is not done with. It
 * answers the same of a private thread the bot is no member of, where there is nothing to
 * leave and nothing says the thread again: so the wait is kept from one run to the next
 * (`unseenAs`), and no start of the runner asks of that thread again.
 */
const NO_SIGHT: ReadonlySet<string> = new Set([
  "missing_access",
  "missing_permissions",
  "http_403",
]);

/**
 * Whether Discord refused a call for good, for a reason of the thread's own that no waiting
 * mends: by the one notion of what comes to nothing for now (`discordForNow`), so that nothing
 * a door before Discord answers has a word done with.
 */
const forGood = (answer: DiscordRefusal): boolean => !discordForNow(answer);

/** The joining and the leaving of threads as the account said, and as it wrote. */
export interface DiscordThreads {
  /**
   * Looks at what the account said of threads and lines up what is not brought about yet: at an
   * interval, once a session's servers were said, and when a thread a word waited for is heard of.
   */
  look(): void;
  /**
   * The account wrote in a thread: the bot joins it where the source does not know it as a
   * member, once a session stands. Or in a place nothing says the kind of: Discord is asked
   * whether it is a thread first.
   */
  wrote(thread: string): void;
  /**
   * A thread was read, or a wake of it raised: where the account follows it and the bot did not
   * join it by then (`DiscordState.begun`), the bot joins it as one the account wrote in. Not
   * while the thread is known as archived: whoever writes there next brings it back.
   */
  follows(thread: string): void;
  /**
   * A session began anew: what was given up is asked again. What waits for a thread to be heard
   * of waits on, and is asked where the session says the thread among those that are not archived.
   */
  anew(): void;
  /**
   * An event of Discord's named a thread, made, changed or with a member added or taken out,
   * and the source took it: a word that waited for the thread is looked at again where the
   * source then knows the thread as one that is not archived.
   */
  heardOf(thread: string): void;
  /**
   * Ends the calls under way (`stopped`) and waits for them to be over: a stop of the runner
   * does not wait for Discord to answer. A thread followed that the bot did not join by then is
   * kept for the next run, which joins it.
   */
  end(): Promise<void>;
}

export function discordThreads(options: {
  readonly host: Pick<WakeHost, "listens" | "kept" | "wait" | "log">;
  readonly state: DiscordState;
  /** The calls of the bot, by the token the account keeps now; nothing while it keeps none. */
  client(): DiscordClient | undefined;
  now(): number;
  /**
   * What was written in a thread from that moment on is the account's, and the source could not
   * tell so as it was heard: the account's word to follow it, known only now, or a place that
   * turned out a thread. `joined` once such a word is brought about: the bot may read by then
   * what it was sent nothing of.
   */
  late?(thread: string, since: number, joined?: boolean): void;
}): DiscordThreads {
  const { host, state, now } = options;
  const stopping = new AbortController();
  let calling: Promise<void> = Promise.resolve();
  /** What is lined up or under way: a thread's word, and a thread's joining for a message of the account's own. */
  const under = new Set<string>();
  /** The words that wait for their thread to be heard of, for as long as the source runs. */
  const waits = new Map<string, Waits>();
  /** The words whose wait a line said, so that it is said once while the source runs. */
  const waitSaid = new Set<string>();
  const tried = new Map<string, Tried>();
  /** The joins for what the account follows by itself that Discord did not answer yet, those a run before this one left among them. */
  const owed = new Map<string, Owed>();
  for (const [thread, since] of discordOwedOf(host.kept)) {
    host.kept.delete(owedAs(thread));
    state.begun.set(thread, { at: since });
    owed.set(thread, { count: 0, next: 0, back: false });
  }
  /** The joins for what the account follows by itself whose refusal for good a line said, so that it is said once a thread until a session begins anew. */
  const refusedSaid = new Set<string>();
  /** The words outweighed by a name the source keeps alone, each by its moment, and the name this part kept again last. */
  const keptAgain = new Map<string, number>();
  let keptLast: string | undefined;

  const hears = () => discordHearsOf(host.listens(), host.kept, state);

  /**
   * What is to do of a thread now: for a message of the account's own (`own`), which has the
   * bot join where it is no member and the account did not let the thread go since; or for the
   * account's last word of it.
   */
  const deedOf = (thread: string, own: boolean): Deed => {
    const heard = hears();
    const word = heard.threadWord(thread);
    const known = state.threads.get(thread);
    const member = known?.member === true;
    const letGo = word?.off === true && !heard.followsThread(thread);
    if (own) {
      return discordMemberOf(state, thread) || letGo || discordEndedSince(state, thread)
        ? NOTHING
        : { does: "join", word: undefined };
    }
    // No word, a word outweighed since, or one brought about once already: nothing is to do.
    if (
      word === undefined ||
      (word.off && !letGo) ||
      host.kept.get(saidAs(thread)) === momentOf(word)
    ) {
      return NOTHING;
    }
    if (word.off) {
      // What says nothing of the membership settles nothing and has nothing left: a thread the
      // source does not know, or knows from an event that carries no membership, may be one
      // the bot has been a member of since after the word.
      if (known === undefined || known.unsure === true) {
        return { does: "ask", word };
      }
      return member ? { does: "leave", word } : { does: "settled", word };
    }
    return member ? { does: "settled", word } : { does: "join", word };
  };

  const settle = (thread: string, word: WakeListen): void => {
    keepSaid(host.kept, thread, momentOf(word));
    host.kept.delete(unseenAs(thread));
    waits.delete(thread);
    tried.delete(thread);
  };

  /**
   * A word the account follows a thread by was tried: what was heard there after it and before
   * the source knew it was nobody's, and is the account's, whether the bot is in the thread
   * by now (`joined`) or not. What is heard from then on wakes by its own event.
   */
  const reads = (thread: string, joined: boolean): void => {
    const begun = state.begun.get(thread);
    if (begun?.word === true) {
      options.late?.(thread, begun.at, joined);
    }
  };

  /** A word is brought about, once: this one, and one before it that was not. */
  const brought = (thread: string, word: WakeListen): void => {
    settle(thread, word);
    reads(thread, true);
    const begun = state.begun.get(thread);
    if (begun !== undefined) {
      state.begun.set(thread, { ...begun, word: undefined });
    }
  };

  /**
   * A thread a run before this one was still to read back, which the bot joined by then: that run
   * knew from which word or message on the account follows it, and Discord says no more than when
   * the bot joined. The account's word and the name kept say it again, where that is what it was
   * to be read back from: anything else there may be from before the bot was taken out.
   */
  const followsStill = (heard: DiscordHears): void => {
    for (const [thread, since] of gapPlaces(host.kept)) {
      if (!discordMemberOf(state, thread)) {
        continue;
      }
      const word = heard.threadWord(thread);
      const message = host.kept.get(followedAs(thread));
      for (const from of [
        ...(word === undefined ? [] : [word.at]),
        ...(isSnowflake(message) ? [momentOfSnowflake(message)] : []),
      ]) {
        if (from >= since) {
          discordStateBegan(state, thread, from, heard);
        }
      }
    }
  };

  /** The moment of what a join is made for: the account's word, or the message that had it follow the thread by itself, as the source keeps it. */
  const madeFor = (thread: string, word: WakeListen | undefined): number | undefined => {
    if (word !== undefined) {
      return word.at;
    }
    const since = host.kept.get(followedAs(thread));
    return isSnowflake(since) ? momentOfSnowflake(since) : undefined;
  };

  /**
   * A word waits for its thread to be heard of, said in a line once while the source runs. One
   * that waits for the sight of its thread (`unseen`) is kept from one run to the next: a
   * runner started again asks nothing of it, and its line is said once a word. The line names
   * both ways a word that waits is asked again, since the source cannot tell which is open: a
   * thread of a server it does not read is never heard of, and its word is asked again only
   * where the account says it again, or a runner is started again for a wait that is not kept.
   */
  const wait = (thread: string, word: WakeListen, line?: string, unseen = false): void => {
    const known = state.threads.get(thread);
    waits.set(thread, {
      at: word.at,
      seen: known !== undefined && !known.archived ? known : undefined,
    });
    if (line === undefined) {
      return;
    }
    const said = `${line}; it is asked again once the thread is heard of in a server the source reads, or once the account says so again`;
    if (unseen) {
      if (host.kept.get(unseenAs(thread)) !== momentOf(word)) {
        keepUnseen(host.kept, thread, momentOf(word));
        host.log(said);
      }
      return;
    }
    const name = `${thread}:${word.at}`;
    if (!waitSaid.has(name)) {
      if (waitSaid.size >= MAX_SAID) {
        waitSaid.clear();
      }
      waitSaid.add(name);
      host.log(said);
    }
  };

  const ask = (
    calls: DiscordClient,
    does: "join" | "leave",
    thread: string,
  ): Promise<{ readonly ok: true } | DiscordRefusal> =>
    within(host, stopping.signal, (until) =>
      does === "leave"
        ? calls.leave(thread, { until, patience: PATIENCE_MS })
        : calls.join(thread, { until, patience: PATIENCE_MS }),
    );

  /** Remembers a join as owed, among the latest. */
  const owe = (thread: string, one: Owed): void => {
    owed.delete(thread);
    owed.set(thread, one);
    for (const oldest of owed.keys()) {
      if (owed.size <= MAX_OWED) {
        break;
      }
      owed.delete(oldest);
    }
  };

  /**
   * A join for what the account follows by itself came to nothing, or the question whether the
   * place is a thread (`asks`): given up where Discord refuses it for good, and tried again
   * otherwise, by the bounds a word's call has.
   */
  const owes = (thread: string, answer: DiscordRefusal, back: boolean, asks = false): void => {
    const was = owed.get(thread);
    const again = was?.back === true || back;
    const line = asks
      ? `the discord wake source could not ask Discord whether a place the account wrote in or was named in is a thread (${answer.why})`
      : again
        ? `the discord wake source could not join again a thread the account followed again as the bot left it (${answer.why})`
        : `the discord wake source could not join a thread the account wrote in or was named in (${answer.why})`;
    owed.delete(thread);
    discordStateRefused(state, thread, answer);
    if (forGood(answer)) {
      // Given up, and tried afresh where the account writes there again: a try a message of
      // its own, and the line once a thread, since the refusal is the same each time.
      const name = `${again ? "back" : "own"}:${thread}`;
      if (!refusedSaid.has(name)) {
        if (refusedSaid.size >= MAX_SAID) {
          refusedSaid.clear();
        }
        refusedSaid.add(name);
        host.log(line);
      }
      return;
    }
    const count = (was?.count ?? 0) + 1;
    owe(thread, { count, next: now() + waitOf(count, answer), back: again });
    if (count === 1) {
      host.log(line);
    } else if (count === DISCORD_WORD_TRIES) {
      host.log(
        `${line}, ${count} times: it is tried no more until a session begins anew or the account writes there again, or is named there`,
      );
    }
  };

  /** A call came to nothing: the word is done with, waits for its thread, or is asked again. */
  const failed = (
    thread: string,
    does: "join" | "leave" | "ask",
    word: WakeListen | undefined,
    answer: DiscordRefusal,
  ): void => {
    if (word === undefined) {
      owes(thread, answer, false);
      return;
    }
    const line =
      does === "ask"
        ? `the discord wake source could not ask Discord of a thread the account let go (${answer.why})`
        : `the discord wake source could not ${does} a thread as the account said (${answer.why})`;
    const unseen = does !== "join" && NO_SIGHT.has(answer.why);
    if (unseen || forGood(answer)) {
      tried.delete(thread);
      // An archived thread is neither joined nor left, and a thread to follow may hang from no
      // message yet: the word stands, and is asked once the thread is heard of. So does the
      // word of a thread to leave that the bot may not see, at the question or at the leave:
      // it may be a member still, and leaves once Discord says the thread again. A thread to
      // leave that Discord does not know is none the bot is in.
      if (
        unseen ||
        answer.why === "thread_archived" ||
        (does === "join" && answer.why === "unknown_channel")
      ) {
        wait(thread, word, line, unseen);
        return;
      }
      if (does === "join") {
        discordStateRefused(state, thread, answer);
      }
      settle(thread, word);
      host.log(line);
      return;
    }
    // No answer, a limit on requests, a failure of Discord's own, what is no answer of Discord's
    // or a token it refuses: asked again after a wait that doubles, and no sooner than Discord
    // asks to be left alone.
    const was = tried.get(thread);
    const count = (was?.at === word.at ? was.count : 0) + 1;
    tried.set(thread, { at: word.at, count, next: now() + waitOf(count, answer) });
    if (count === 1) {
      host.log(line);
    } else if (count === DISCORD_WORD_TRIES) {
      host.log(
        `${line}, ${count} times: it is asked no more until a session begins anew or the account says so again`,
      );
    }
  };

  /** Asks Discord of a place by its id, and takes what it says into what the source knows: the place, where it answered of that one, and whether the source knows it now. */
  const question = async (
    calls: DiscordClient,
    id: string,
  ): Promise<
    | { readonly ok: true; readonly place: DiscordChannel; readonly learned: boolean }
    | DiscordRefusal
  > => {
    const sent = discordStateAsks(state);
    const answer = await within(host, stopping.signal, (until) =>
      calls.channel(id, { until, patience: PATIENCE_MS }),
    );
    if (!answer.ok) {
      return answer;
    }
    const place = answer.channel;
    return place.id === id
      ? { ok: true, place, learned: discordStateLearns(state, place, sent) }
      : { ok: false, why: "unreadable", refused: false };
  };

  /**
   * Whether the place the account wrote in or was named in is a thread, where nothing said its
   * kind as it was: known by now, or asked of Discord. What was written there since, and was
   * nobody's as nothing said that the place is one, is the account's then: read back once.
   */
  const provedThread = async (calls: DiscordClient, id: string): Promise<boolean> => {
    const begun = state.begun.get(id);
    if (begun?.unsure !== true) {
      return !state.channels.has(id);
    }
    if (!state.threads.has(id)) {
      const answer = await question(calls, id);
      if (stopping.signal.aborted) {
        return false;
      }
      if (!answer.ok) {
        owes(id, answer, false, true);
        return false;
      }
      if (!state.threads.has(id)) {
        owed.delete(id);
        return false;
      }
    }
    options.late?.(id, begun.at);
    return true;
  };

  /**
   * Asks Discord of a thread the account let go of which nothing says whether the bot is a
   * member, and answers what is to do by what it says: nothing to leave where it names no
   * member of the bot's, or no thread; nothing to do where the bot has been a member since
   * after the word, which then waits for the thread to be heard of; and the leave otherwise.
   * What is answered is taken into what the source knows, where it is of a server it knows,
   * and weighed by when it was asked: what the source heard of the membership while the
   * question was on its way stands against it.
   */
  const asked = async (calls: DiscordClient, thread: string, word: WakeListen): Promise<Deed> => {
    const answer = await question(calls, thread);
    if (stopping.signal.aborted) {
      return NOTHING;
    }
    if (!answer.ok) {
      failed(thread, "ask", word, answer);
      return NOTHING;
    }
    const { place, learned } = answer;
    if (!isDiscordThread(place.type)) {
      return { does: "settled", word };
    }
    // The membership as the source knows it now, the answer weighed. Of a thread it knows
    // nothing of still, by the answer, and by a join of its own that Discord answered while
    // the question was on its way, which an answer that names no member leaves standing: that
    // join stands behind the membership whatever the source knows of the thread.
    const join = state.joins.get(thread);
    const joined = place.member ? place.joined : join?.at;
    const mine: Pick<DiscordPlace, "member" | "joined" | "made"> | undefined = learned
      ? state.threads.get(thread)
      : place.member || join !== undefined
        ? { member: true, joined, made: discordMadeFor(state, thread, joined) }
        : undefined;
    if (mine?.member !== true) {
      return { does: "settled", word };
    }
    if (discordJoinedSince(mine, word.at) || hears().followsThread(thread)) {
      wait(thread, word);
      return NOTHING;
    }
    return { does: "leave", word };
  };

  /**
   * Discord took the source's own join. A word that let the thread go may have been done with
   * while the join was on its way, the bot being no member then: it is looked at again.
   */
  const joined = (thread: string, word: WakeListen | undefined): void => {
    owed.delete(thread);
    discordStateJoined(state, thread, now(), madeFor(thread, word));
    if (hears().threadWord(thread)?.off === true) {
      host.kept.delete(saidAs(thread));
    }
  };

  const carry = async (thread: string, own: boolean): Promise<void> => {
    const calls = options.client();
    if (calls === undefined || stopping.signal.aborted) {
      return;
    }
    if (own && !(await provedThread(calls, thread))) {
      return;
    }
    const first = deedOf(thread, own);
    const deed = first.does === "ask" ? await asked(calls, thread, first.word) : first;
    if (deed.does === "nothing" || deed.does === "ask") {
      // A join owed for what the account follows by itself is owed no more where nothing is
      // to do: the bot is a member by now, or the account let the thread go.
      if (own && !stopping.signal.aborted) {
        owed.delete(thread);
      }
      return;
    }
    if (deed.does === "settled") {
      settle(thread, deed.word);
      return;
    }
    const answer = await ask(calls, deed.does, thread);
    if (!answer.ok) {
      // A call the runner's stop ended says nothing of the word.
      if (!stopping.signal.aborted) {
        failed(thread, deed.does, deed.word, answer);
        reads(thread, false);
      }
      return;
    }
    if (deed.does === "join") {
      joined(thread, deed.word);
      if (deed.word !== undefined) {
        brought(thread, deed.word);
      }
      return;
    }
    settle(thread, deed.word);
    discordStateLeft(state, thread, deed.word.at);
    // The account wrote there, or was named there, while the bot was leaving: it follows the
    // thread again, and the bot goes back where Discord lets it, tried again where it did not.
    const heard = hears();
    if (heard.followsThread(thread)) {
      const since = madeFor(thread, undefined);
      if (since !== undefined) {
        discordStateBegan(state, thread, since, heard);
      }
      const back = await ask(calls, "join", thread);
      if (back.ok) {
        joined(thread, undefined);
      } else if (!stopping.signal.aborted) {
        owes(thread, back, true);
      }
    }
  };

  const line = (thread: string, own: boolean): void => {
    const name = `${own ? "own" : "word"}:${thread}`;
    if (under.has(name)) {
      return;
    }
    under.add(name);
    calling = calling
      .then(() => carry(thread, own))
      .catch((error: unknown) => {
        host.log(
          `the discord wake source could not bring about what the account said of a thread (${error instanceof Error ? error.name : "error"})`,
        );
      })
      .finally(() => {
        under.delete(name);
      });
  };

  const look = (): void => {
    if (options.client() === undefined || stopping.signal.aborted) {
      return;
    }
    // A thread is named under its channel, or by its own id, which the source tells from a
    // channel's by knowing the thread, or by what it keeps of an earlier word of it, where no
    // session names the thread: both spellings are one place, and the last word of either is
    // the word (`DiscordHears.threadWord`).
    const isThread = (id: string): boolean =>
      state.threads.has(id) ||
      (!state.channels.has(id) && (host.kept.has(unseenAs(id)) || host.kept.has(saidAs(id))));
    const threads = new Set<string>();
    /** Every id a word names, as a thread or as a conversation: what was kept of a word stays while any names its thread. */
    const named = new Set<string>();
    const words = host.listens();
    for (const word of words) {
      named.add(word.conversation);
      if (word.thread !== undefined) {
        named.add(word.thread);
      }
      const thread = word.thread ?? (isThread(word.conversation) ? word.conversation : undefined);
      if (isSnowflake(thread)) {
        threads.add(thread);
      }
    }
    for (const thread of [...waits.keys(), ...tried.keys(), ...keptAgain.keys()]) {
      if (!threads.has(thread)) {
        waits.delete(thread);
        tried.delete(thread);
        keptAgain.delete(thread);
      }
    }
    // What was kept of a word the account says no more is let go. Not where no word is said at
    // all, which is also how the words read before the console answered them.
    if (words.length > 0) {
      forgetSaid(host.kept, (thread) => named.has(thread));
    }
    const at = now();
    // A join owed for what the account follows by itself, once its wait is over.
    for (const [thread, one] of owed) {
      if (one.count < DISCORD_WORD_TRIES && at >= one.next) {
        line(thread, true);
      }
    }
    const heard = hears();
    followsStill(heard);
    // Whether anything was kept since this part last kept a name again: the last name kept is
    // then another than its own.
    const stirred = [...host.kept.keys()].at(-1) !== keptLast;
    for (const thread of threads) {
      const word = heard.threadWord(thread);
      if (word === undefined) {
        continue;
      }
      if (word.off) {
        if (!heard.followsThread(thread)) {
          discordStateLetGo(state, thread, word.at);
        }
        // Followed again by a message after the word, in a thread the bot has been a member of
        // since before it: only the name kept says so, and it stays among the latest, kept
        // again when the word is first met and at every look before which anything else was
        // kept. A look after which nothing was kept writes nothing.
        const known = state.threads.get(thread);
        const since = host.kept.get(followedAs(thread));
        const byDiscord = discordJoinedSince(known, word.at);
        if (
          !byDiscord &&
          isSnowflake(since) &&
          momentOfSnowflake(since) > word.at &&
          (stirred || keptAgain.get(thread) !== word.at)
        ) {
          keepDiscord(host.kept, followedAs(thread), since);
          keptAgain.set(thread, word.at);
          keptLast = followedAs(thread);
        }
      }
      const deed = deedOf(thread, false);
      if (deed.does === "nothing") {
        continue;
      }
      if (!word.off) {
        if (discordEndedSince(state, thread, word.at)) {
          // Somebody took the bot out after the word: that is what came last.
          settle(thread, word);
          continue;
        }
        discordStateBegan(state, thread, word.at, heard, { word: true });
      }
      if (deed.does === "settled") {
        brought(thread, deed.word);
        continue;
      }
      let waiting = waits.get(thread);
      if (waiting === undefined && word.off && host.kept.get(unseenAs(thread)) === momentOf(word)) {
        // Refused the sight of in a run before this one: the word waits on, as it does where
        // a session begins anew, and nothing is asked until Discord says the thread.
        waiting = { at: word.at, seen: undefined };
        waits.set(thread, waiting);
      }
      if (waiting?.at === word.at) {
        // Heard of since: the source knows the thread as one that is not archived, by another
        // saying of Discord's than when the wait began. A session's own list of its threads
        // says so, and that of channels the bot came to see, with no event of the thread.
        const known = state.threads.get(thread);
        if (known === undefined || known.archived || known === waiting.seen) {
          continue;
        }
        waits.delete(thread);
      }
      const was = tried.get(thread);
      if (was?.at === word.at && (was.count >= DISCORD_WORD_TRIES || at < was.next)) {
        continue;
      }
      line(thread, false);
    }
  };

  const joins = (thread: string): void => {
    if (discordMemberOf(state, thread)) {
      return;
    }
    // Not where one is under way, or came to nothing and has its turn by the wait it stands at.
    const one = owed.get(thread);
    if (one !== undefined && one.count > 0 && one.count < DISCORD_WORD_TRIES) {
      return;
    }
    owe(thread, { count: 0, next: 0, back: one?.back ?? false });
    if (options.client() !== undefined) {
      // Asked at the next look where no session stands yet.
      line(thread, true);
    }
  };

  return {
    look,
    wrote: joins,
    follows(thread) {
      if (state.begun.has(thread) && state.threads.get(thread)?.archived !== true) {
        joins(thread);
      }
    },
    anew() {
      tried.clear();
      keptAgain.clear();
      refusedSaid.clear();
      // What the session says of its threads is what the source knows from here on: a word
      // that waits is asked where that names its thread as one that is not archived.
      for (const [thread, one] of waits) {
        waits.set(thread, { at: one.at, seen: undefined });
      }
      for (const [thread, one] of owed) {
        owed.set(thread, { count: 0, next: 0, back: one.back });
      }
    },
    heardOf(thread) {
      // Heard of as a thread that is not archived, by what the source knows once it took the
      // event: one that says the thread archived tells nothing new, since an archived thread
      // is neither joined nor left and the answer is known, and of a thread the source took
      // nothing of, one of a server it does not know, nothing says that it is not.
      const known = state.threads.get(thread);
      if (known === undefined || known.archived) {
        return;
      }
      if (waits.delete(thread)) {
        look();
      }
    },
    async end() {
      stopping.abort("stopped");
      await calling;
      // The threads the account follows and the bot is no member of, whether Discord answered a
      // join yet or a wake was to ask for it, each by the moment it is followed from. Not one a
      // word is still asked for: the next run asks by the word.
      const apart = [...state.begun].filter(
        ([thread, one]) =>
          Number.isFinite(one.at) && one.word !== true && !discordMemberOf(state, thread),
      );
      for (const [thread, one] of apart.slice(-MAX_OWED)) {
        keepDiscord(host.kept, owedAs(thread), String(Math.max(0, Math.floor(one.at))));
      }
    },
  };
}
