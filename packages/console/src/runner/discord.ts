import {
  type DiscordHeard,
  type DiscordNoted,
  type DiscordState,
  discordChannelTypeOf,
  discordHearsOf,
  discordMeantOf,
  discordState,
  discordStateBegins,
  discordStateHeard,
  discordStateTakes,
} from "./discord-event.js";
import { DISCORD_REFUSED_WAIT_MS, discordGateway } from "./discord-gateway.js";
import { raiseDiscordGathered } from "./discord-gather.js";
import {
  carriedAs,
  discordKeptFits,
  discordNotedOf,
  followedAs,
  freshAs,
  KEPT_GATHERED,
  keepDirect,
  keepDiscord,
  saidAs,
} from "./discord-kept.js";
import { type DiscordMessage, discordMessageOf, discordPlaceOf } from "./discord-message.js";
import {
  DISCORD_BOT_TOKEN,
  type DiscordClient,
  discordClient,
  isSnowflake,
  snowflakeBefore,
} from "./discord-rest.js";
import { readOf, sayOf } from "./discord-say.js";
import { discordPresenceOf, discordTypingOf, showDiscordStatus } from "./discord-status.js";
import { raiseDiscordWake } from "./discord-wake.js";
import { gatherClock, wakeQueue } from "./messenger-queue.js";
import type { WakeHost, WakeListen, WakeSource } from "./types.js";

// The `discord` wake source (ADR-0322): one app's bot for one agent account, which hears over
// Discord's gateway what the bot may read and raises a wake for what is said to the agent.
// This file is the source and its `run`: the connection (`discord-gateway.ts`) looped on, each
// event handed to what knows where the bot is and which message wakes (`discord-event.ts`),
// each wake raised in the order heard with what it says (`discord-wake.ts`), what woke nobody
// handed over gathered at an interval (`discord-gather.ts`), and what the account said of where
// it listens brought about at Discord.

/** How often the source looks at what the account said of where it listens, to join and leave the threads it names. */
const WORDS_LOOK_MS = 15_000;
/** How long a limit on requests is waited out to join or leave a thread as the account said. */
const WORD_PATIENCE_MS = 5000;
/** How many threads the source remembers having joined for a message of the account's own, before it forgets them all. */
const MAX_JOINED = 1000;

/**
 * What the source holds while it runs, as whatever is added to its listening is handed it: the
 * gathered wake and the read after a gap begin from here.
 */
interface DiscordRunning {
  readonly host: WakeHost;
  /** What the source knows of where its bot is: the servers, their channels and threads with the last message of each, and the threads the bot is a member of. */
  readonly state: DiscordState;
  /** The calls of the bot, by the token the account keeps now; nothing while it keeps none. */
  client(): DiscordClient | undefined;
  /** Takes a message by the rules an event of one meets, whoever read it: it wakes, is noted, or is nobody's. */
  take(message: DiscordMessage, channelType: number | undefined): void;
  /** Raises the wake of a message that wakes, in its turn among the wakes. */
  hear(heard: DiscordHeard): void;
  /** Notes a message that woke nobody in a channel the account follows, to be handed over gathered. */
  note(noted: DiscordNoted): void;
}

/** Has the account follow a place from a message of its own or one that names it: kept as the latest, and never back to an earlier message. */
function follow(kept: Map<string, string>, place: string, message: string): void {
  const name = followedAs(place);
  const was = kept.get(name);
  keepDiscord(kept, name, isSnowflake(was) && snowflakeBefore(message, was) ? was : message);
}

/** Keeps a place the account follows by itself among the latest names when something is heard in it, with the message it was followed from as it is. */
function heardIn(kept: Map<string, string>, place: string): void {
  const name = followedAs(place);
  const was = kept.get(name);
  if (was !== undefined) {
    keepDiscord(kept, name, was);
  }
}

export const discord: WakeSource = {
  name: "discord",
  async run(host: WakeHost, signal: AbortSignal): Promise<void> {
    // What a runner before this one kept comes from a file: held to the source's own shapes
    // before anything is compared with it.
    discordKeptFits(host.kept);
    const now = (): number => host.now?.() ?? Date.now();
    const state = discordState();
    const typing = discordTypingOf(host.kept);
    let client: DiscordClient | undefined;
    // What is raised, one wake after another in the order the events arrived: the place is
    // read for each before it is raised, and the connection is not kept waiting for that.
    const queue = wakeQueue(host);

    const hear = (heard: DiscordHeard): void => {
      const calls = client;
      if (calls === undefined) {
        return;
      }
      // Whoever wrote sees that the agent has the message from this moment (ADR-0170, ADR-0327),
      // and not once the wake went up. Not for a message that woke already and whose event came
      // again, nor for one whose wake waits, which is on its way to nobody's turn (ADR-0214).
      const shown = !(heard.waits || host.kept.get(carriedAs(heard.message.id)) === "woke");
      // The bot is shown as typing where something was said to the agent itself, and nowhere else.
      if (
        shown &&
        (heard.kind === "direct" || heard.kind === "mention" || heard.kind === "reply")
      ) {
        typing.said(heard.where.id, now());
      }
      queue.hear(
        (reading) =>
          raiseDiscordWake(host, calls, heard, [...state.servers.keys()], reading, state),
        shown,
      );
    };

    // What wakes nobody in a channel the account follows is noted by its channel, with the first
    // such message since the last hand-over (ADR-0216), and handed over gathered at an interval,
    // in the one order of wakes. The latest noted in each channel is remembered while it waits,
    // so that what is written while a hand-over reads is not let go with it. A host that says no
    // moment gathers nothing.
    const seen = new Map<string, string>();
    const note = (noted: DiscordNoted): void => {
      if (host.now === undefined) {
        return;
      }
      seen.set(noted.channel, noted.message);
      const name = freshAs(noted.channel);
      keepDiscord(host.kept, name, host.kept.get(name) ?? noted.message);
    };
    // When the source last handed over what it gathered, or first listened, by the runner's clock.
    const gatheredAt = (): number | undefined => {
      const last = host.kept.get(KEPT_GATHERED);
      return last === undefined ? undefined : Number(last);
    };
    // Once a minute the source looks whether the interval has passed since it last handed over
    // (`gatherClock`), and says how its gathering stands, for whoever asks the console of the
    // account: counts and a moment. It reads with the token it listens with.
    const clock = gatherClock(
      host,
      queue,
      {
        name: "discord",
        // Nothing is due before a session stood in this run: until then the bot's own account
        // is not known, to tell its own messages by, and the source holds no calls to read
        // with. After that the interval is counted from what is kept.
        last: () => (client === undefined || state.me === undefined ? now() : gatheredAt()),
        mark: (at) => keepDiscord(host.kept, KEPT_GATHERED, String(Math.max(0, Math.floor(at)))),
        gather: async (reading) => {
          if (client !== undefined) {
            await raiseDiscordGathered(host, client, state, seen, now(), reading);
          }
        },
        tell: async () => {
          const { noted, refused } = discordNotedOf(host.kept);
          host.gathers?.({
            reads: client !== undefined,
            waiting: noted.length,
            refused,
            at: gatheredAt(),
          });
        },
      },
      signal,
    );

    const take = (message: DiscordMessage, channelType: number | undefined): void => {
      discordStateHeard(state, message);
      const hears = discordHearsOf(host.listens(), host.kept);
      const meant = discordMeantOf(message, channelType, state, hears);
      if (meant === undefined) {
        return;
      }
      if (meant.what === "noted") {
        heardIn(host.kept, meant.noted.channel);
        note(meant.noted);
        return;
      }
      const where = meant.what === "own" ? meant.where : meant.heard.where;
      if (where.direct) {
        // Discord lists a bot none of its direct conversations: each is kept as it is heard in.
        keepDirect(host.kept, where.id, message.id);
      }
      if (meant.what === "own") {
        // Discord takes the sign of typing away with a message, and the account follows the
        // channel it wrote in, unless it let it go by its word; a thread it let go by its word
        // and is a member of still, it follows again from here.
        typing.wrote(where.id);
        if (where.thread) {
          if (hears.threadWord(where.id)?.off === true) {
            follow(host.kept, where.id, message.id);
          }
          if (state.threads.get(where.id)?.member !== true) {
            join(where.id);
          }
        } else if (!where.direct && !hears.leftOut(where.id)) {
          follow(host.kept, where.id, message.id);
        }
        return;
      }
      const heard = meant.heard;
      if (heard.begins !== undefined) {
        // Named there, the account follows the place, whether this wake goes up or not.
        follow(host.kept, where.id, message.id);
      } else {
        heardIn(host.kept, where.id);
      }
      hear(heard);
    };

    // The account follows a thread it writes in, and a thread is followed by the bot being a
    // member of it: where the source does not know it as one, the bot joins, once a thread for
    // as long as a session is gone on with. No page of Discord's says that writing in a thread
    // adds a bot to it.
    const asking = new Set<string>();
    const joined = new Set<string>();
    const join = (thread: string): void => {
      const calls = client;
      if (calls === undefined || joined.has(thread) || asking.has(thread)) {
        return;
      }
      if (joined.size >= MAX_JOINED) {
        joined.clear();
      }
      joined.add(thread);
      asking.add(thread);
      queue.after(async (reading) => {
        try {
          const answer = await calls.join(thread, { until: reading, patience: WORD_PATIENCE_MS });
          if (!answer.ok) {
            host.log(
              `the discord wake source could not join a thread the account wrote in (${answer.why})`,
            );
          }
        } finally {
          asking.delete(thread);
        }
      });
    };

    // What the account said of a thread is brought about at Discord (ADR-0322): the bot joins
    // one it said to follow and leaves one it let go, once for each word, in the one order of
    // wakes. Where Discord refuses, the word counts as acted on, and the runner's lines say why.
    // A thread it let go and wrote in or was named in since is followed again: the word is
    // done with, and the bot leaves nothing.
    const words = (): void => {
      const calls = client;
      if (calls === undefined) {
        return;
      }
      const said = new Map<string, WakeListen>();
      for (const word of host.listens()) {
        const thread =
          word.thread ?? (state.threads.has(word.conversation) ? word.conversation : undefined);
        const was = thread === undefined ? undefined : said.get(thread);
        if (isSnowflake(thread) && (was === undefined || word.at >= was.at)) {
          said.set(thread, word);
        }
      }
      const hears = discordHearsOf(host.listens(), host.kept);
      for (const [thread, word] of said) {
        const name = saidAs(thread);
        const at = String(Math.max(0, Math.floor(word.at)));
        if (host.kept.get(name) === at || asking.has(thread)) {
          continue;
        }
        if (word.off && hears.followsThread(thread)) {
          keepDiscord(host.kept, name, at);
          continue;
        }
        asking.add(thread);
        queue.after(async (reading) => {
          try {
            const ask = { until: reading, patience: WORD_PATIENCE_MS };
            const answer = word.off
              ? await calls.leave(thread, ask)
              : await calls.join(thread, ask);
            // A limit, whichever Discord names, is waited out and the word asked again.
            if (answer.ok || (answer.refused && answer.after === undefined)) {
              keepDiscord(host.kept, name, at);
            }
            if (!answer.ok) {
              host.log(
                `the discord wake source could not ${word.off ? "leave" : "join"} a thread as the account said (${answer.why})`,
              );
            }
          } finally {
            asking.delete(thread);
          }
        });
      }
    };

    // A connection stands, on a session begun anew or on one gone on with: after the first,
    // nothing written meanwhile was sent, and after the second all of it was, before this.
    const stood = (how: "anew" | "resumed"): void => {
      if (how === "anew") {
        joined.clear();
      }
      words();
    };

    const running: DiscordRunning = { host, state, client: () => client, take, hear, note };
    const looking = new AbortController();
    const stop = (): void => looking.abort();
    signal.addEventListener("abort", stop, { once: true });
    const looks = (async (): Promise<void> => {
      while (!looking.signal.aborted && !signal.aborted) {
        await host.wait(WORDS_LOOK_MS, looking.signal);
        words();
      }
    })();
    try {
      while (!signal.aborted) {
        const token = await host.secret(DISCORD_BOT_TOKEN);
        if (token === undefined) {
          host.log(`the discord wake source finds no ${DISCORD_BOT_TOKEN} in the account's store`);
          host.stands("waiting", `no ${DISCORD_BOT_TOKEN} in the account's store`);
          await host.wait(DISCORD_REFUSED_WAIT_MS, signal);
          continue;
        }
        const calls = discordClient(host, token);
        client = calls;
        // Listens until the runner stops, or until Discord refuses the bot for good, which the
        // connection says on the account's page and waits out: the token is then read again,
        // since the account may keep another.
        await discordGateway(host, token, {
          client: calls,
          signal,
          presence: () => discordPresenceOf(host.kept),
          ready: (bot) => {
            discordStateBegins(state, bot.user);
            stood("anew");
          },
          resumed: () => stood("resumed"),
          // Every event is read by schema by whatever takes it, and one that does not read
          // is passed over.
          event: (name, data) => {
            if (name === "MESSAGE_CREATE") {
              const message = discordMessageOf(data);
              if (message !== undefined) {
                running.take(message, discordChannelTypeOf(data));
              }
              return;
            }
            discordStateTakes(state, name, data);
          },
        });
      }
    } finally {
      signal.removeEventListener("abort", stop);
      looking.abort();
      await looks;
      await clock.end();
      // What was heard before the source ended is raised still, with nothing more read for it:
      // a stop of the runner does not wait for Discord to answer.
      await queue.end();
    }
  },
  place: discordPlaceOf,
  show: (host, status, options) => showDiscordStatus(host, status, options),
  // How the account writes and reads there by its own command (ADR-0192, ADR-0326): the lines
  // a wake ends with and names what was said before with are taken as they are written.
  say: sayOf,
  read: readOf,
};
