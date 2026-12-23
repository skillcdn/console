import {
  type DiscordState,
  discordHearsOf,
  discordStateJoined,
  discordStateLeft,
} from "./discord-event.js";
import { followedAs, keepDiscord, saidAs } from "./discord-kept.js";
import {
  type DiscordClient,
  type DiscordRefusal,
  isSnowflake,
  momentOfSnowflake,
} from "./discord-rest.js";
import { within } from "./messenger-reads.js";
import type { WakeHost, WakeListen } from "./types.js";

// What the account said of a thread, brought about at Discord (ADR-0322): the bot joins a thread
// the account said to follow and leaves one it let go, and joins a thread the account wrote in.
// Discord keeps the membership, and with it the truth of what is followed; this part makes the
// calls, one after another in an order of its own, so that none of them holds a wake:
//
// - each call within the wait a wake's reads have, and no longer;
// - what is to do is asked again when a call's turn comes, by what the account says and what
//   the source knows at that moment, and not by what stood when it was lined up;
// - a word is done with once Discord did it, or refused it for a reason of the thread's own
//   that no waiting mends; a thread that is archived, or that does not exist yet, is asked
//   again once it is heard of; and a call that got no answer, met a limit or a refused token is
//   asked again after a wait that doubles, so many times in all;
// - a thread the account let go and followed again since, by a message of its own or one that
//   names it, is left alone: where only what the source keeps says so, that name is kept again
//   as the latest whenever anything else was kept since, for as long as the word stands.

/** How long a limit on requests is waited out to join or leave a thread, within the wait a call has. */
const PATIENCE_MS = 5000;
/** How long a word whose call came to nothing waits before it is asked again the first time: twice as long each time after, an hour at the most. */
export const DISCORD_WORD_WAIT_MS = 15_000;
const WORD_WAIT_MOST_MS = 60 * 60_000;
/** How many times a word is asked in all, until a session begins anew or the account says the word again. */
export const DISCORD_WORD_TRIES = 8;
/** How many threads the source remembers having joined for a message of the account's own, before it forgets them all. */
const MAX_WROTE = 1000;

/** A word's moment as it is kept once the word was brought about. */
const momentOf = (word: WakeListen): string => String(Math.max(0, Math.floor(word.at)));

/** What is to do of a thread at this moment. */
type Deed =
  | { readonly does: "nothing" }
  /** What the source knows says that the word is brought about already. */
  | { readonly does: "settled"; readonly word: WakeListen }
  /** A call; with no word, for a message of the account's own. */
  | { readonly does: "join" | "leave"; readonly word: WakeListen | undefined };

const NOTHING: Deed = { does: "nothing" };

/** A word whose call came to nothing and is asked again: which word, how many times so far, and not before when. */
interface Tried {
  readonly at: number;
  readonly count: number;
  readonly next: number;
}

/** The joining and the leaving of threads as the account said, and as it wrote. */
export interface DiscordThreads {
  /**
   * Looks at what the account said of threads and lines up what is not brought about yet: at an
   * interval, once a session's servers were said, and when a thread a word waited for is heard of.
   */
  look(): void;
  /** The account wrote in a thread: the bot joins it where the source does not know it as a member, once a thread a session. */
  wrote(thread: string): void;
  /** A session began anew: what was given up, and what waited for a thread to be heard of, is asked again. */
  anew(): void;
  /** A thread was heard of, made or changed: a word that waited for it is looked at again. */
  heardOf(thread: string): void;
  /** Ends the calls under way (`stopped`) and waits for them to be over: a stop of the runner does not wait for Discord to answer. */
  end(): Promise<void>;
}

export function discordThreads(options: {
  readonly host: Pick<WakeHost, "listens" | "kept" | "wait" | "log">;
  readonly state: DiscordState;
  /** The calls of the bot, by the token the account keeps now; nothing while it keeps none. */
  client(): DiscordClient | undefined;
  now(): number;
}): DiscordThreads {
  const { host, state, now } = options;
  const stopping = new AbortController();
  let calling: Promise<void> = Promise.resolve();
  /** What is lined up or under way: a thread's word, and a thread's joining for a message of the account's own. */
  const under = new Set<string>();
  const wrote = new Set<string>();
  /** The words that wait for their thread to be heard of, each by its moment. */
  const waits = new Map<string, number>();
  const tried = new Map<string, Tried>();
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
      return member || letGo ? NOTHING : { does: "join", word: undefined };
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
      return known !== undefined && !member ? { does: "settled", word } : { does: "leave", word };
    }
    return member ? { does: "settled", word } : { does: "join", word };
  };

  const settle = (thread: string, word: WakeListen): void => {
    keepDiscord(host.kept, saidAs(thread), momentOf(word));
    waits.delete(thread);
    tried.delete(thread);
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

  /** A call came to nothing: the word is done with, waits for its thread, or is asked again. */
  const failed = (
    thread: string,
    does: "join" | "leave",
    word: WakeListen | undefined,
    answer: DiscordRefusal,
  ): void => {
    if (word === undefined) {
      host.log(
        `the discord wake source could not join a thread the account wrote in (${answer.why})`,
      );
      return;
    }
    const line = `the discord wake source could not ${does} a thread as the account said (${answer.why})`;
    const ofTheToken = answer.why === "unauthorized" || answer.why === "not_a_token";
    if (answer.refused && answer.after === undefined && !ofTheToken) {
      tried.delete(thread);
      // An archived thread is neither joined nor left, and a thread to follow may hang from no
      // message yet: the word stands, and is asked once the thread is heard of. A thread to
      // leave that Discord does not know is none the bot is in.
      if (
        answer.why === "thread_archived" ||
        (does === "join" && answer.why === "unknown_channel")
      ) {
        waits.set(thread, word.at);
        host.log(`${line}; it is asked again once the thread is heard of`);
        return;
      }
      settle(thread, word);
      host.log(line);
      return;
    }
    // No answer, a limit on requests, a failure of Discord's own or a token it refuses: asked
    // again after a wait that doubles, and no sooner than Discord asks to be left alone.
    const was = tried.get(thread);
    const count = (was?.at === word.at ? was.count : 0) + 1;
    const wait = Math.max(
      (answer.after ?? 0) * 1000,
      Math.min(WORD_WAIT_MOST_MS, DISCORD_WORD_WAIT_MS * 2 ** (count - 1)),
    );
    tried.set(thread, { at: word.at, count, next: now() + wait });
    if (count === 1) {
      host.log(line);
    } else if (count === DISCORD_WORD_TRIES) {
      host.log(
        `${line}, ${count} times: it is asked no more until a session begins anew or the account says so again`,
      );
    }
  };

  const carry = async (thread: string, own: boolean): Promise<void> => {
    const calls = options.client();
    if (calls === undefined || stopping.signal.aborted) {
      return;
    }
    const deed = deedOf(thread, own);
    if (deed.does === "nothing") {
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
      }
      return;
    }
    if (deed.word !== undefined) {
      settle(thread, deed.word);
    }
    if (deed.does === "join") {
      discordStateJoined(state, thread, now());
      return;
    }
    discordStateLeft(state, thread);
    // The account wrote there, or was named there, while the bot was leaving: it follows the
    // thread again, and the bot goes back where Discord lets it.
    if (hears().followsThread(thread)) {
      const back = await ask(calls, "join", thread);
      if (back.ok) {
        discordStateJoined(state, thread, now());
      } else if (!stopping.signal.aborted) {
        host.log(
          `the discord wake source could not join again a thread the account followed again as the bot left it (${back.why})`,
        );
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
    // channel's by knowing the thread: both spellings are one place, and the last word of
    // either is the word (`DiscordHears.threadWord`).
    const threads = new Set<string>();
    for (const word of host.listens()) {
      const thread =
        word.thread ?? (state.threads.has(word.conversation) ? word.conversation : undefined);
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
    const at = now();
    const heard = hears();
    // Whether anything was kept since this part last kept a name again: the last name kept is
    // then another than its own.
    const stirred = [...host.kept.keys()].at(-1) !== keptLast;
    for (const thread of threads) {
      const word = heard.threadWord(thread);
      if (word === undefined) {
        continue;
      }
      if (word.off) {
        // Followed again by a message after the word, in a thread the bot has been a member of
        // since before it: only the name kept says so, and it stays among the latest, kept
        // again when the word is first met and at every look before which anything else was
        // kept. A look after which nothing was kept writes nothing.
        const known = state.threads.get(thread);
        const since = host.kept.get(followedAs(thread));
        const byDiscord =
          known?.member === true && known.joined !== undefined && known.joined > word.at;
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
      if (deed.does === "settled") {
        settle(thread, deed.word);
        continue;
      }
      const was = tried.get(thread);
      if (
        waits.get(thread) === word.at ||
        (was?.at === word.at && (was.count >= DISCORD_WORD_TRIES || at < was.next))
      ) {
        continue;
      }
      line(thread, false);
    }
  };

  return {
    look,
    wrote(thread) {
      if (
        options.client() === undefined ||
        wrote.has(thread) ||
        state.threads.get(thread)?.member === true
      ) {
        return;
      }
      if (wrote.size >= MAX_WROTE) {
        wrote.clear();
      }
      wrote.add(thread);
      line(thread, true);
    },
    anew() {
      wrote.clear();
      waits.clear();
      tried.clear();
      keptAgain.clear();
    },
    heardOf(thread) {
      if (waits.delete(thread)) {
        look();
      }
    },
    async end() {
      stopping.abort("stopped");
      await calling;
    },
  };
}
