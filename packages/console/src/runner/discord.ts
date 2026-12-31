import { isWriterId } from "../schemas.js";
import {
  type DiscordHeard,
  type DiscordMeant,
  type DiscordNoted,
  discordChannelTypeOf,
  discordHearsOf,
  discordMeantOf,
  discordSentUnjoined,
  discordState,
  discordStateBegins,
  discordStateBrings,
  discordStateFollows,
  discordStateHeard,
  discordStateTakes,
  discordStateWrote,
} from "./discord-event.js";
import {
  DISCORD_GAP_MESSAGES,
  type DiscordLeft,
  type DiscordRunning,
  discordFollowsRead,
  discordGapOwes,
  discordGapSaid,
  discordSaidInGap,
  sweepDiscordGap,
} from "./discord-gap.js";
import { DISCORD_REFUSED_WAIT_MS, discordConnectionOf, discordGateway } from "./discord-gateway.js";
import { type DiscordSeen, noteDiscord, raiseDiscordGathered } from "./discord-gather.js";
import { discordHold } from "./discord-hold.js";
import {
  discordHas,
  discordKeptFits,
  discordNotedOf,
  followedAs,
  KEPT_GATHERED,
  keepDirect,
  keepDiscord,
  keepFollowed,
} from "./discord-kept.js";
import { type DiscordMessage, discordMessageOf, discordPlaceOf } from "./discord-message.js";
import { DISCORD_OUTSIDE, discordTaken } from "./discord-outsiders.js";
import {
  DISCORD_BOT_TOKEN,
  type DiscordClient,
  discordClient,
  momentOfSnowflake,
  snowflakeOf,
} from "./discord-rest.js";
import { onlyReaderOf, readOf, sayOf } from "./discord-say.js";
import {
  discordPresenceOf,
  discordShowsAgain,
  discordTypingOf,
  showDiscordStatus,
} from "./discord-status.js";
import { discordThreads } from "./discord-threads.js";
import { raiseDiscordWake } from "./discord-wake.js";
import { gapWatch, KEPT_LISTENED } from "./messenger-gap.js";
import { outsiderBounds, outsidersOf } from "./messenger-outsiders.js";
import { gatherClock, wakeQueue } from "./messenger-queue.js";
import type { WakeHost, WakeSource } from "./types.js";

// The `discord` wake source (ADR-0322): one app's bot for one agent account, which hears over
// Discord's gateway what the bot may read and raises a wake for what is said to the agent.
// This file is the source and its `run`: the connection (`discord-gateway.ts`) looped on, each
// event handed to what knows where the bot is and which message wakes (`discord-event.ts`),
// each wake raised in the order heard with what it says (`discord-wake.ts`), what woke nobody
// handed over gathered at an interval (`discord-gather.ts`), what arrives before the event it is
// read by held for that event (`discord-hold.ts`), and what the account said of where it listens
// brought about at Discord (`discord-threads.ts`).

/** How often the source looks at what the account said of where it listens, to join and leave the threads it names. */
const WORDS_LOOK_MS = 15_000;
/**
 * How often the source looks at the token the account keeps, while it listens with one and
 * while it waits for one. A look asks the console nothing: the runner reads the account's store
 * again with its own heartbeat, half a minute apart, and answers the source from what it read
 * last, so a look more often would find nothing sooner.
 */
const TOKEN_LOOK_MS = 30_000;
/** The events that say a thread, by its id: one a word of the account's waited for is looked at again. */
const THREAD_HEARD_OF: ReadonlySet<string> = new Set([
  "THREAD_CREATE",
  "THREAD_UPDATE",
  "THREAD_MEMBER_UPDATE",
  "THREAD_MEMBERS_UPDATE",
]);

/** How long after the account said a word of a thread the source knows it at the latest: the words are asked of the console and looked at that often. */
const DISCORD_WORD_KNOWN_MS = 60_000;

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
    discordKeptFits(host.kept, host.now?.());
    const now = (): number => host.now?.() ?? Date.now();
    /** When this run began, and when the one before it last knew itself to listen. */
    const began = now();
    const listened = Number(host.kept.get(KEPT_LISTENED) ?? 0);
    // What the source knows is held against Discord's clock, as Discord's own answers say it: a
    // machine whose clock is behind would take every joining of a thread for one still to come.
    const discordNow = (): number => now() + (client?.ahead() ?? 0);
    const state = discordState(discordNow);
    const typing = discordTypingOf(host.kept);
    let client: DiscordClient | undefined;
    // What is raised, one wake after another in the order the events arrived: the place is
    // read for each before it is raised, and the connection is not kept waiting for that.
    const queue = wakeQueue(host);

    // Whoever wrote sees that the agent has the message from the moment its wake is on its way
    // (ADR-0170, ADR-0327), and not once the wake went up. Not for a message that woke already
    // and whose event came again, nor for one a wake counted as said to the agent, nor for one
    // whose wake waits, which is on its way to nobody's turn (ADR-0214).
    const types = (heard: DiscordHeard): void => {
      // The bot is shown as typing where something was said to the agent itself, and nowhere else.
      if (heard.kind === "direct" || heard.kind === "mention" || heard.kind === "reply") {
        typing.said(heard.where.id, now());
      }
    };
    // A wake of a read after a gap may come back with nothing raised: whoever raises it says
    // that the bot types once it went up (`typed` false, then `types`).
    const shows = (heard: DiscordHeard, typed = true): boolean => {
      const shown = !(heard.waits || discordHas(host.kept, heard, state.awaited));
      if (shown && typed) {
        types(heard);
      }
      return shown;
    };
    // What people outside the console write is taken by who wrote it (ADR-0354), where the
    // host says a moment: without one nothing is handed over, and everything wakes as it did.
    const outside = host.now === undefined ? undefined : outsidersOf(host, DISCORD_OUTSIDE);
    const hear = (heard: DiscordHeard): void => {
      const calls = client;
      if (calls === undefined) {
        return;
      }
      const raise = async (reading: AbortSignal): Promise<void> => {
        const has = await raiseDiscordWake(
          host,
          calls,
          heard,
          [...state.servers.keys()],
          reading,
          state,
          {
            // While a gap is read, what the wake carries of it that was said to the agent says
            // so: told by Discord's clock, as its answers to these calls say it.
            toAgent: (message) =>
              discordSaidInGap({ host, state }, message, heard.where.direct, calls.ahead()),
            // And it counts what the read of the gap judged said to the agent there, further
            // back than its own read reaches.
            said: discordGapSaid(watch.left(), heard.where.id),
            met: running.met,
          },
        );
        if (has !== true) {
          // A wake the console did not take leaves the agent nothing of the message: its place
          // is read back from its moment, and the read finds and raises it (ADR-0325).
          watch.missed(heard.message.at, heard.where.id);
        }
        if (heard.where.unknown === true && state.threads.has(heard.where.id)) {
          late(heard.where.id, heard.message.at);
        }
        // Joined by no wake that went up, or not taken by Discord with this one: still to do.
        threads.follows(heard.where.id);
      };
      const writer = heard.message.author?.id;
      // Whose message is taken by who wrote it: an account's, where the host hands over.
      const judges =
        outside !== undefined && writer !== undefined && heard.message.author?.webhook !== true;
      // Nothing shows that the agent has a message of a writer whose last one was held, and
      // the bot types only once the message is known to wake.
      const shown = shows(heard, !judges) && !(judges && outside.quiet(writer));
      queue.hear(async (reading) => {
        if (!judges || discordHas(host.kept, heard, state.awaited)) {
          return raise(reading);
        }
        // What is held for the hand-over or left by the account's word goes no further, and
        // an outsider's wake at once waits for its writer to be done, a later message of the
        // place taking its turn.
        const how = await discordTaken(host, heard, [...state.servers.keys()], reading).catch(
          () => "wake" as const,
        );
        if (how === "held" || how === "left") {
          return;
        }
        if (shown) {
          types(heard);
        }
        if (how === "settle") {
          outside.settle(
            host,
            { place: heard.where.id, writer, message: heard.message.id },
            () => queue.hear(raise, shown),
            () => undefined,
          );
          return;
        }
        await raise(reading);
      }, shown);
    };

    // The moment the source last knew itself to listen is kept while a session stands, and what
    // was written in a gap is read once one begins anew, in the background of the listening and
    // in the one order of wakes (ADR-0325, `gapWatch`). A name the watch keeps is kept apart from
    // the latest names, so one that stands is written where it stands: a minute that passes
    // moves no name, and whatever looks for what was kept since finds nothing new in it.
    const watch = gapWatch<DiscordLeft>(host, {
      name: "discord",
      alone: true,
      keep: (name, value) => {
        if (host.kept.has(name)) {
          host.kept.set(name, value);
        } else {
          keepDiscord(host.kept, name, value);
        }
      },
      sweep: (pass, until, told) => sweepDiscordGap(running, pass, until, told),
    });
    /** Whether a session stands on a connection, when it last brought anything, the servers the last one begun anew named, and how many were begun anew. */
    let up = false;
    let lastHeard: number | undefined;
    let named: readonly string[] = [];
    let sessions = 0;

    // What wakes nobody in a channel the account follows is noted by its channel, with the first
    // such message since the last hand-over (ADR-0216), and handed over gathered at an interval,
    // in the one order of wakes. What is noted in a channel while a hand-over reads it is
    // remembered (`seen`), so that it is not let go with what was read. A host that says no
    // moment gathers nothing.
    const seen: DiscordSeen = new Map();
    const note = (noted: DiscordNoted): void => {
      if (host.now !== undefined) {
        noteDiscord(host.kept, seen, noted);
      }
    };
    // When the source last handed over what it gathered, or first listened, by the runner's clock.
    const gatheredAt = (): number | undefined => {
      const last = host.kept.get(KEPT_GATHERED);
      return last === undefined ? undefined : Number(last);
    };
    // How its gathering stands, for whoever asks the console of the account: counts and a
    // moment. It reads with the token it listens with, so nothing is said while it holds none.
    const tell = (): void => {
      if (client === undefined) {
        return;
      }
      const { noted, refused } = discordNotedOf(
        host.kept,
        discordHearsOf(host.listens(), host.kept).leftOut,
      );
      host.gathers?.({ reads: true, waiting: noted.length, refused, at: gatheredAt() });
    };
    // Once a minute the source looks whether the interval has passed since it last handed over
    // (`gatherClock`), and says how its gathering stands. It hands nothing over while a pass of
    // a read after a gap reads, which it would share Discord's limits with.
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
            // What it reads that was said to the agent goes the way an event of it goes.
            await raiseDiscordGathered(
              host,
              client,
              // No place the read after a gap owes its wake still is read meanwhile. Nothing
              // is owed while no session stands, since no pass begins then: the gathering
              // reads the channel and raises what was said to the agent itself, which the
              // read that goes on later finds woken.
              {
                state,
                seen,
                take,
                met: running.met,
                owes: (channel) => up && discordGapOwes(watch.left(), channel),
              },
              now(),
              reading,
            );
          }
        },
        tell: async () => tell(),
        holds: () => watch.reads(),
      },
      signal,
    );
    // What outsiders wrote is handed over at an interval of its own (ADR-0354), in the one
    // order of wakes: it reads nothing at Discord, so it waits for no session. Each look says
    // the day's counts, and looks after a hand-over that waited for the agent's turn.
    const outsideClock =
      outside === undefined
        ? undefined
        : gatherClock(
            host,
            queue,
            {
              name: "discord, of people outside the console,",
              every: () => outsiderBounds(host).every,
              last: outside.handedAt,
              mark: outside.mark,
              gather: () => outside.handOver(host),
              tell: async () => {
                await outside.look(host);
                host.outside?.(outside.counts());
              },
            },
            signal,
          );

    // What the account said of a thread is brought about at Discord (ADR-0322): the bot joins
    // one it said to follow and leaves one it let go, and joins one the account wrote in, each
    // call in an order of its own beside the wakes and within the wait a wake's reads have.
    // Nothing is asked while no session stands: a token Discord refused is asked nothing with.
    const threads = discordThreads({
      host,
      state,
      client: () => (discordConnectionOf(host.kept) === undefined ? undefined : client),
      now,
      late: (thread, since, joined) => late(thread, since, joined),
    });

    /**
     * What was written in a thread since that moment is the account's, and the source could not
     * tell so as it was heard. What it holds is taken now, and the thread is read back alone for
     * what it let go of since: nothing is read where it heard nothing there but what woke. Once
     * the bot is in the thread (`joined`) it is read for what the source was sent nothing of,
     * too, and for what a run before this one heard there while it did not know the word yet.
     */
    const late = (thread: string, since: number, joined = false): void => {
      hold.look();
      const told = state.threads.get(thread)?.told;
      const before =
        since < began &&
        since > listened - DISCORD_WORD_KNOWN_MS &&
        told !== undefined &&
        momentOfSnowflake(told) > since;
      if (
        hold.letGo(thread, since) ||
        (joined && (before || !discordSentUnjoined(state, thread)))
      ) {
        watch.missed(since, thread);
      }
    };

    /** The threads a read after a gap is at, each with what was nobody's there as the session brought it meanwhile (`DiscordRunning.meanwhile`). */
    const meanwhile = new Map<string, DiscordMessage[]>();

    const take = (
      message: DiscordMessage,
      channelType: number | undefined,
      read?: (heard: DiscordHeard) => void,
    ): DiscordMeant | undefined => {
      discordStateHeard(state, message);
      const hears = discordHearsOf(host.listens(), host.kept, state);
      const meant = discordMeantOf(message, channelType, state, hears);
      if (meant === undefined) {
        // Nobody's as things stand: of a thread the source does not know as the bot's, it is
        // held a moment for the event that says the membership, which may come after it. What
        // a read answered waits for no event.
        hold.passed(message, channelType, read === undefined);
        if (read === undefined) {
          const beside = meanwhile.get(message.channel);
          if (beside !== undefined && beside.length < DISCORD_GAP_MESSAGES) {
            beside.push(message);
          }
        }
        return undefined;
      }
      if (read === undefined) {
        discordStateFollows(state, meant, message, hears);
      } else {
        discordFollowsRead({ host, state }, meant, message, hears);
      }
      if (meant.what === "noted") {
        heardIn(host.kept, meant.noted.channel);
        // What a read answered is noted by whoever read it, once it knows what the agent has
        // of the place (`running.note`).
        if (read === undefined) {
          note(meant.noted);
        }
        return meant;
      }
      const where = meant.what === "own" ? meant.where : meant.heard.where;
      if (where.direct) {
        // Discord lists a bot none of its direct conversations: each is kept as it is heard in.
        keepDirect(host.kept, where.id, message.id);
      }
      if (meant.what === "own") {
        // Discord takes the sign of typing away with a message, and the account follows where
        // it writes: a channel, unless it let it go by its word, and a thread, which the bot
        // joins where the source does not know it as a member. The message is kept for the
        // thread whatever the account said of it so far: a word that let the thread go before
        // this message is outweighed by it whenever that word reaches the source.
        typing.wrote(where.id);
        // What a read after a gap holds of there from before this message is let go, as where
        // the read finds such a message: the account was there since.
        if (read === undefined) {
          discordStateWrote(state, where.id, message.id);
          watch.left()?.places.own(where.id, message.id);
          // What is written there wakes at once for a while: the account is in the
          // conversation. Only in a direct conversation or a thread does its word let go of
          // what waited there before it: in a channel it may answer nobody who wrote.
          outside?.own(where.id, message.at, where.direct || where.thread);
        }
        // A place nothing says the kind of may be a thread, and is one the account wrote in then.
        const unsure = state.begun.get(where.id)?.unsure === true;
        if (where.thread || unsure || !(where.direct || hears.leftOut(where.id))) {
          keepFollowed(host.kept, where.id, message.id);
        }
        // What a read answered has the bot join once the thread was read, with the wake there
        // where one is owed (`running.follows`).
        if (read === undefined && (where.thread || unsure)) {
          threads.wrote(where.id);
        }
        return meant;
      }
      const heard = meant.heard;
      const named = heard.kind === "mention" || heard.kind === "reply";
      if (heard.begins !== undefined || ((where.thread || where.unknown === true) && named)) {
        // Named there, the account follows the place, whether this wake goes up or not; and in
        // a thread the message is kept as the latest that names it, for a word that let the
        // thread go before it and reaches the source after it.
        keepFollowed(host.kept, where.id, message.id);
      } else {
        heardIn(host.kept, where.id);
      }
      (read ?? hear)(heard);
      return meant;
    };

    // What arrives before the event it is read by waits for it, within a bound (`discord-hold.ts`):
    // a message for the servers a session named, one of a thread for the news that the bot is a
    // member of it, an app's answer for the update that ends it. Once a session's servers were
    // said, the account's words are looked at, against what the source knows by then.
    const running: DiscordRunning = {
      host,
      state,
      client: () => client,
      met: (message) => hold.met(message),
      awaited: (place) => hold.awaited(place),
      take,
      hear,
      note,
      follows: (thread) => threads.follows(thread),
      meanwhile,
      queue,
      shows,
      types,
      named: () => named,
      waits: () => hold.waits(),
      sessions: () => sessions,
    };
    const hold = discordHold({
      host,
      state,
      now,
      take: running.take,
      means: (message, channelType) =>
        discordMeantOf(
          message,
          channelType,
          state,
          discordHearsOf(host.listens(), host.kept, state),
        ),
      arrived: () => {
        threads.anew();
        threads.look();
      },
    });

    // A connection stands, on a session begun anew or on one gone on with: after the first,
    // nothing written meanwhile was sent, and after the second all of it was, before this. The
    // account's words are looked at now after the second, and after the first once its servers
    // were said (`arrived`).
    const stood = (how: "anew" | "resumed"): void => {
      if (how === "resumed") {
        threads.look();
      }
      // On a session gone on with, Discord itself sent again what was written meanwhile: no gap.
      up = true;
      state.behind = undefined;
      lastHeard = discordNow();
      watch.stands(how === "resumed");
    };

    const looking = new AbortController();
    const stop = (): void => looking.abort();
    signal.addEventListener("abort", stop, { once: true });
    const looks = (async (): Promise<void> => {
      while (!looking.signal.aborted && !signal.aborted) {
        await host.wait(WORDS_LOOK_MS, looking.signal);
        if (!hold.waits()) {
          threads.look();
        }
      }
    })();
    // What the account keeps is what the source goes by. It listens with one token, or waits
    // for one, for a stretch that ends with the runner and once the account keeps that token no
    // more, or another: a session that stands is ended at Discord then, so that the bot is
    // shown as away, and nothing more is asked with the token that was. The token is looked at
    // every `TOKEN_LOOK_MS`, and at once where Discord refused it on a call: the account may
    // keep another by then. Where it keeps the same one still, Discord refuses the token the
    // source listens with: the calls ask nothing more by themselves, by the refusal they
    // remember, and the listening is told (`refused`), which ends the session and waits as it
    // does where Discord closes a connection for the token. The stretch goes on through that
    // wait, so a token kept meanwhile cuts it.
    const stretchOf = (token: string | undefined) => {
      const over = new AbortController();
      const refused = new AbortController();
      const ends = (): void => over.abort(signal.reason);
      signal.addEventListener("abort", ends, { once: true });
      if (signal.aborted) {
        ends();
      }
      // A look is waited for by nobody where it follows a call, and only as the stretch ends
      // otherwise. So none rejects, whatever the host throws: what nobody takes ends the runner.
      const look = async (onCall = false): Promise<void> => {
        let kept: string | undefined;
        try {
          kept = await host.secret(DISCORD_BOT_TOKEN);
        } catch {
          // A look that fails says nothing of what is kept: the next one does.
          kept = token;
        }
        if (over.signal.aborted) {
          return;
        }
        if (kept === token) {
          if (onCall) {
            refused.abort();
          }
          return;
        }
        calls?.end();
        if (token !== undefined && kept !== undefined) {
          try {
            host.log(
              `the discord wake source finds another ${DISCORD_BOT_TOKEN} in the account's store; it listens with that one`,
            );
          } catch {
            // A line that cannot be written is no reason to listen on with the token that was.
          }
        }
        over.abort();
      };
      const calls =
        token === undefined
          ? undefined
          : discordClient(host, token, { unauthorized: () => void look(true) });
      const looked = (async (): Promise<void> => {
        while (!over.signal.aborted) {
          await host.wait(TOKEN_LOOK_MS, over.signal);
          await look();
        }
      })();
      return {
        signal: over.signal,
        refused: refused.signal,
        calls,
        /** Ends the stretch's looks. Its calls are ended apart, once nothing waits to be raised with them. */
        end: async (): Promise<void> => {
          signal.removeEventListener("abort", ends);
          over.abort();
          await looked;
        },
      };
    };
    let stretch: ReturnType<typeof stretchOf> | undefined;
    try {
      while (!signal.aborted) {
        // No calls outlive their stretch, whichever way it ended: with the token gone or
        // another, or after the wait Discord's refusal for good is followed by.
        await stretch?.end();
        stretch?.calls?.end();
        const token = await host.secret(DISCORD_BOT_TOKEN);
        stretch = stretchOf(token);
        const calls = stretch.calls;
        if (token === undefined || calls === undefined) {
          // The token is gone: so are the calls made with it.
          client = undefined;
          host.log(`the discord wake source finds no ${DISCORD_BOT_TOKEN} in the account's store`);
          host.stands("waiting", `no ${DISCORD_BOT_TOKEN} in the account's store`, "no_token");
          await host.wait(DISCORD_REFUSED_WAIT_MS, stretch.signal);
          continue;
        }
        client = calls;
        // Said before the connection stands: the runner says both on in one word, and has no
        // other for a minute.
        try {
          tell();
        } catch {
          // Said by the clock's next look.
        }
        // Listens until the stretch ends, or until Discord refuses the bot for good, which the
        // connection says on the account's page and waits out: the token is then read again.
        await discordGateway(host, token, {
          client: calls,
          signal: stretch.signal,
          refused: stretch.refused,
          presence: () => discordPresenceOf(host.kept),
          ready: (bot) => {
            discordStateBegins(state, bot.user);
            sessions += 1;
            named = bot.servers;
            hold.begins(bot.servers);
            stood("anew");
          },
          // What is shown beside the bot's name is said again once a session was gone on with.
          resumed: () => {
            stood("resumed");
            discordShowsAgain(host.kept);
          },
          // Only the runner's stop, with the last heartbeat answered, says that the source
          // heard until a connection's end, and keeps that moment for the runner that follows.
          // After any other end a session gone on with brings what was written since, and one
          // begun anew finds a gap, however soon it stands: so too where the source ended the
          // session itself within a run, for a token the account keeps no more or Discord
          // refuses, since the session that follows is another and is sent nothing of what was
          // written between the two.
          ended: (heard) => {
            up = false;
            state.behind = lastHeard;
            watch.ended(heard && signal.aborted);
          },
          // Every event is read by schema by whatever takes it, and one that does not read
          // is passed over. A message is taken by the rules (`running.take`) at once, or once
          // what it is read by arrived; a change of one is nobody's, but for the one that ends
          // an app's answer that was still to come.
          event: (name, data) => {
            // A word on a session that stands says that the connection lives, which matters to
            // one a minute came late on (`gapWatch`), and nothing more: a frame the machine
            // took in before it slept says nothing of what was written while it slept. So the
            // doubt is lifted with the gap found, from the moment kept before it, and what the
            // connection brought meanwhile is told apart by what woke. Only a session gone on
            // with says that nothing was missed (`resumed`).
            if (up) {
              watch.stands();
              lastHeard = discordNow();
            }
            if (name === "MESSAGE_CREATE" || name === "MESSAGE_UPDATE") {
              const message = discordMessageOf(data);
              if (message === undefined) {
                return;
              }
              if (name === "MESSAGE_CREATE") {
                discordStateBrings(state, message);
                hold.written(message, discordChannelTypeOf(data));
              } else {
                hold.changed(message, discordChannelTypeOf(data));
              }
              return;
            }
            discordStateTakes(state, name, data);
            hold.news(name, data);
            if (THREAD_HEARD_OF.has(name)) {
              const thread = snowflakeOf(
                typeof data === "object" && data !== null && "id" in data ? data.id : undefined,
              );
              if (thread !== undefined) {
                threads.heardOf(thread);
              }
            }
          },
        });
      }
    } finally {
      try {
        signal.removeEventListener("abort", stop);
        looking.abort();
        await looks;
        await stretch?.end();
        await clock.end();
        await outsideClock?.end();
        // A wake that waited for its writer to be done goes up now.
        outside?.end();
        // A pass under way reads no further: what it has not read or raised, the next goes on
        // from.
        await watch.end();
        // What was heard before the source ended is raised still, with nothing more read for it,
        // what waited for a session's servers among it: a stop of the runner does not wait for
        // Discord to answer, a call to join or leave a thread no more than a wake's read.
        hold.end();
        await threads.end();
        await queue.end();
      } finally {
        // Ended last: what was heard before the runner stopped says of what it could not read
        // that the runner stopped, and not that the account keeps no token. And ended whatever
        // the lines above threw, a turn among the wakes that failed say: no calls outlive the
        // source's run.
        stretch?.calls?.end();
      }
    }
  },
  place: discordPlaceOf,
  writer: (named) => (isWriterId("discord", named) ? named : undefined),
  show: (host, status, options) => showDiscordStatus(host, status, options),
  // How the account writes and reads there by its own command (ADR-0192, ADR-0326): the lines
  // a wake ends with and names what was said before with are taken as they are written.
  say: sayOf,
  onlyReader: (host, where, { signal }) => onlyReaderOf(host, where, signal),
  read: readOf,
};
