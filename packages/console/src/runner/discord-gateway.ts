import * as z from "zod/mini";
import type { WakeSourceReason } from "../vocabulary.js";
import { type DiscordClient, isDiscordToken, snowflakeOf } from "./discord-rest.js";
import type { WakeHost, WakeSocket } from "./types.js";

// The connection of the `discord` wake source to Discord's gateway (ADR-0322): one socket for
// one bot, over which Discord sends what the bot may see. The source says who it is (Identify),
// keeps the connection alive (Heartbeat), and goes on with the session it had where a
// connection ends (Resume), so that Discord sends again what was missed meanwhile. Written from
// Discord's own documentation of its gateway (version 10, JSON, uncompressed); a frame is data,
// read by schema and never run, the token stands in the two frames that prove who asks and in
// no line, and nothing Discord says in words reaches a line of the source's.

/** What the source asks to be sent: the servers and their threads, the messages of servers and of direct conversations, and what they say. */
export const DISCORD_INTENTS = (1 << 0) | (1 << 9) | (1 << 12) | (1 << 15);

/** The numbers of the frames, as Discord names them. */
const OP = {
  dispatch: 0,
  heartbeat: 1,
  identify: 2,
  presence: 3,
  resume: 6,
  reconnect: 7,
  invalidSession: 9,
  hello: 10,
  heartbeatAck: 11,
} as const;

/** Why Discord refuses the bot for good: a short name for a line, and what the source says of it, in its own words and by the name of the reason where it has one. */
interface Refused {
  readonly why: string;
  readonly words: string;
  readonly reason?: WakeSourceReason;
}
const TOKEN_REFUSED: Refused = {
  why: "authentication_failed",
  words: "Discord refuses the token kept as discord.bot_token",
  reason: "token_refused",
};
const NOT_A_TOKEN: Refused = {
  why: "not_a_token",
  words: "what is kept as discord.bot_token is no token",
  reason: "not_a_token",
};
/**
 * Why Discord closed a connection for good, by the number it closes with: asked again at once,
 * it would close again, and a bot that goes on asking loses its token.
 */
const NEVER: Readonly<Record<number, Refused>> = {
  4004: TOKEN_REFUSED,
  4010: { why: "invalid_shard", words: "Discord refuses the connection (invalid_shard)" },
  4011: {
    why: "sharding_required",
    words: "the bot is in more servers than one connection takes (sharding_required)",
  },
  4012: { why: "invalid_version", words: "Discord refuses the connection (invalid_version)" },
  4013: { why: "invalid_intents", words: "Discord refuses the connection (invalid_intents)" },
  4014: {
    why: "disallowed_intents",
    words:
      "the app's Message Content intent is off: turn it on by a call with its token, as references/discord-app.md says",
    reason: "intent_off",
  },
};
/** The numbers a session is over with: the next connection begins a new one. */
const SESSION_OVER = new Set([4003, 4007, 4009]);

/** How long the source waits before it looks again, where Discord refused it for good or the account keeps no token. */
export const DISCORD_REFUSED_WAIT_MS = 5 * 60_000;
/** How long a connection may stay without Discord's first word before it is given up. */
const HELLO_WAIT_MS = 30_000;
/** How long the number a connection was closed with is waited for, once its messages ended. */
const CLOSED_WAIT_MS = 1000;
/** The least between two sessions begun, as Discord counts them: one in five seconds. */
const IDENTIFY_APART_MS = 5500;
/** How long a session must have held for the next connection to follow it at once. */
const HELD_MS = 60_000;
/** The longest the source waits between two connections that keep ending at once. */
const MAX_PAUSE_MS = 5 * 60_000;
/**
 * Below so many sessions left to begin within Discord's day, the source begins none: past the
 * last, Discord takes the bot's token away. It waits for the count to be given back, an hour at
 * the most at a time, and says so.
 */
const SESSIONS_KEPT = 20;
const MAX_BUDGET_WAIT_MS = 60 * 60_000;
/**
 * How many sessions the source begins within an hour, by its own count, whatever Discord says
 * of how many are left: a session that keeps ending and being begun anew, each time after it
 * held for a while, comes to no more than these in an hour, which is under half of what Discord
 * lets a bot begin in a day.
 */
const SESSIONS_AN_HOUR = 20;
const HOUR_MS = 60 * 60_000;
/** How long the source waits before it begins a session where Discord does not say how many are left: a runner that keeps being started again begins few enough in a day. */
const UNSAID_WAIT_MS = 5 * 60_000;
/** How long the question for the gateway's address is waited for, a limit on it waited out among it. */
const ASK_WAIT_MS = 30_000;
/** Of the 120 frames Discord takes within a minute, how many a presence may be among: the rest is the heartbeat's. */
const SENDS_WINDOW_MS = 60_000;
const SENDS_MOST = 100;
/** The longest frame that is read: one longer is passed over. */
const MAX_FRAME = 16 * 1024 * 1024;
/** What the source closes a connection with to go on with its session: any number but the two that end one. */
const CLOSE_TO_RESUME = 4900;
/** What it closes with as the runner ends: the session is over, and the bot is shown as away at once. */
const CLOSE_FOR_GOOD = 1000;

const frameSchema = z.object({
  op: z.number(),
  d: z.optional(z.unknown()),
  s: z.optional(z.unknown()),
  t: z.optional(z.unknown()),
});

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The bot's presence as the source sets it: whether it is there, and a line of words beside its name. */
export interface DiscordPresence {
  readonly status: "online" | "idle" | "dnd";
  /** The words of its status; nothing shows none. */
  readonly state?: string | undefined;
}

/** A presence as Discord takes one: a custom status is an activity of its own kind, whose words are its `state`. */
const presenceOf = (presence: DiscordPresence): Record<string, unknown> => ({
  since: null,
  activities:
    presence.state === undefined || presence.state === ""
      ? []
      : [{ type: 4, name: "Custom Status", state: presence.state }],
  status: presence.status,
  afk: false,
});

/** A connection that stands, as whoever shows something through it sees it. */
export interface DiscordConnection {
  /** The bot's own account, and the app it is the bot of, where Discord said. */
  readonly user: string;
  readonly application: string | undefined;
  /** Sends the bot's presence. Answers whether it was sent: not where the connection is over, or where no more may be sent within the minute. */
  presence(presence: DiscordPresence): boolean;
  /**
   * The presence that stands at Discord as far as the source sent it: what the session began
   * with, once Discord took the session, or what was sent over it last. Nothing where that is
   * not known: before Discord took the session, and on a session gone on with until whoever
   * shows a status said it again.
   */
  shown(): DiscordPresence | undefined;
}

/** How many of the servers a session names as the bot's are handed on: more than a source knows the places of. */
const READY_SERVERS_MOST = 200;

/** The connection each source holds now, by what that source keeps: the one thing `run` and `show` are both handed (ADR-0327). */
const connections = new WeakMap<object, DiscordConnection>();
/** The connection the source of this host holds now, by the map of what it keeps; nothing where none stands. */
export const discordConnectionOf = (kept: object): DiscordConnection | undefined =>
  connections.get(kept);

/** The calls of the bot each source listens with, by what that source keeps: one client for one bot, so that a limit Discord named to one who asks is known to the other. */
const clients = new WeakMap<object, DiscordClient>();
/** The calls the source of this host listens with now, by the map of what it keeps; nothing while it does not listen. */
export const discordClientOf = (kept: object): DiscordClient | undefined => clients.get(kept);

/** The moments the source of each host began a session at, within the hour, by what it keeps: counted across every time the source is started while the runner runs. */
const begun = new WeakMap<object, number[]>();

export interface DiscordGatewayOptions {
  /** The calls of the same bot: the gateway's address and the count of sessions are asked through it. */
  readonly client: DiscordClient;
  /** Ends the connection for good: the runner stops. */
  readonly signal: AbortSignal;
  /**
   * Ends once Discord refused the token on a call while the account keeps that token still. The
   * listening then ends as it does on a close with `4004`: the connection is closed as one that
   * is over, the source says so in its line and on the account's page, and waits before the
   * token is looked at again. Where it is refused for good already, nothing more is said.
   */
  readonly refused?: AbortSignal | undefined;
  /** The presence a session begins with: asked at the moment it is sent. */
  presence?(): DiscordPresence | undefined;
  /**
   * A session began anew: nothing from before it is sent again, and what was written meanwhile
   * is the source's to read. `servers` are those Discord named as the bot's, the first so many,
   * each of which it says with an event of its own once it has it (`GUILD_CREATE`).
   */
  ready?(bot: {
    readonly user: string;
    readonly application: string | undefined;
    readonly servers: readonly string[];
  }): void;
  /**
   * A session was gone on with: what was missed has been sent again before this is said. No
   * presence is sent for it: whoever shows a status says it again, in its turn (`shown`).
   */
  resumed?(): void;
  /**
   * A connection that stood is over. `heard` where the source ended it itself, as its signal
   * ended or as the token was refused on a call, with the last heartbeat it sent answered: it
   * heard until then. Otherwise nothing says when it last heard, a connection that had died
   * without a word among them: a session gone on with brings what was written since, and one
   * begun anew brings none of it.
   */
  ended?(heard: boolean): void;
  /** An event of Discord's, by its name, with its data as it came: read by schema by whoever takes it. */
  event(name: string, data: unknown): void;
  /** A number from 0 up to 1, for the waits Discord asks to be spread; the runtime's own where left out. */
  random?(): number;
}

type Host = Pick<WakeHost, "socket" | "wait" | "log" | "stands" | "kept"> &
  Partial<Pick<WakeHost, "now">>;

/** How one connection ended, and what the next one does. */
type Ended =
  | { readonly next: "stopped" }
  | ({ readonly next: "never" } & Refused)
  /** `held`: whether it stood for a while as a session. `why`: what ended it, in the source's own words, which the command shows. */
  | { readonly next: "resume" | "anew"; readonly held: boolean; readonly why: string };

/** The number a socket was closed with, where it is one a socket closes with: the only thing of a close that reaches a line. */
const closeCodeOf = (closed: { readonly code: unknown } | undefined): number | undefined =>
  closed !== undefined &&
  typeof closed.code === "number" &&
  Number.isInteger(closed.code) &&
  closed.code >= 1000 &&
  closed.code <= 4999
    ? closed.code
    : undefined;

/** Whether an address is the gateway's own: a secure socket at a host of Discord's. */
function gatewayOf(url: string): string | undefined {
  const address = URL.canParse(url) ? new URL(url) : undefined;
  if (
    address === undefined ||
    address.protocol !== "wss:" ||
    address.username !== "" ||
    address.password !== "" ||
    !/(^|\.)discord\.(gg|com)$/.test(address.hostname)
  ) {
    return undefined;
  }
  return `wss://${address.host}/?v=10&encoding=json`;
}

/**
 * Listens at Discord's gateway until the signal ends or Discord refuses the bot for good,
 * connection after connection: a session is gone on with where it can be, and begun anew
 * otherwise, never more often than Discord takes. Answers why it ended, in a short name:
 * `stopped`, or what Discord refused it for, by the number of a close or on a call
 * (`options.refused`), after the source has said so on the account's page and waited before it
 * is looked at again.
 */
export async function discordGateway(
  host: Host,
  token: string,
  options: DiscordGatewayOptions,
): Promise<string> {
  // The calls are found for as long as the listening is not ended: from the moment it is, as
  // the runner stops or the account keeps the token no more, nobody is handed them to ask with.
  const gone = (): void => {
    if (clients.get(host.kept) === options.client) {
      clients.delete(host.kept);
    }
  };
  if (!options.signal.aborted) {
    clients.set(host.kept, options.client);
    options.signal.addEventListener("abort", gone, { once: true });
  }
  // What ends a connection and every wait between two: the end of the listening, or the token
  // refused on a call. The calls stay found through the wait after such a refusal, as after any
  // other: whoever is handed them asks with calls that ask nothing, and makes none of its own.
  const ending = new AbortController();
  const ends = (): void => ending.abort();
  options.signal.addEventListener("abort", ends, { once: true });
  options.refused?.addEventListener("abort", ends, { once: true });
  if (options.signal.aborted || options.refused?.aborted === true) {
    ends();
  }
  try {
    return await listen(host, token, options, ending.signal);
  } finally {
    options.signal.removeEventListener("abort", ends);
    options.refused?.removeEventListener("abort", ends);
    options.signal.removeEventListener("abort", gone);
    gone();
  }
}

/**
 * The listening itself, for as long as `discordGateway` holds the calls it is made with.
 * `signal` ends what is under way, a connection or a wait between two: the end of the listening
 * (`options.signal`), or the token refused on a call (`options.refused`).
 */
async function listen(
  host: Host,
  token: string,
  options: DiscordGatewayOptions,
  signal: AbortSignal,
): Promise<string> {
  const { client } = options;
  /** The end of the listening itself, which alone ends the wait after a refusal. */
  const stopped = options.signal;
  const random = (): number => {
    let one: number;
    try {
      one = options.random?.() ?? Math.random();
    } catch {
      one = Number.NaN;
    }
    return Number.isFinite(one) ? Math.min(0.999, Math.max(0, one)) : 0.5;
  };
  const now = (): number => host.now?.() ?? Date.now();
  /**
   * Has whoever listens take something. What it throws, at once or in a promise it answers,
   * costs the connection nothing and is no failure of the runner's: said in a line, by a name
   * of Discord's or of the source's own.
   */
  const taken = (what: string, take: () => unknown): void => {
    const failed = (): void => host.log(`the discord wake source could not take ${what}`);
    try {
      const answer = take();
      if (isObject(answer) && typeof answer.then === "function") {
        Promise.resolve(answer).then(undefined, failed);
      }
    } catch {
      failed();
    }
  };
  /** The presence to show now, as whoever listens says it; none where it cannot say. */
  const presenceNow = (): DiscordPresence | undefined => {
    try {
      return options.presence?.();
    } catch {
      host.log("the discord wake source could not tell what status to show");
      return undefined;
    }
  };
  const sessions = begun.get(host.kept) ?? [];
  begun.set(host.kept, sessions);
  /** How many sessions were begun within the hour: a moment ahead of the clock counts from now. */
  const sessionsBegun = (): number => {
    const at = now();
    for (const [index, one] of sessions.entries()) {
      sessions[index] = Math.min(one, at);
    }
    while (sessions.length > 0 && (sessions[0] ?? 0) <= at - HOUR_MS) {
      sessions.shift();
    }
    return sessions.length;
  };
  /** The session to go on with: its id, where to ask for it, and the number of the last event of it. */
  let session: { readonly id: string; readonly url: string; seq: number | null } | undefined;
  /** Who the bot is, as the session's first word said: known for as long as the session is gone on with. */
  let bot: { readonly user: string; readonly application: string | undefined } | undefined;
  /** The presence that stands at Discord as far as it was sent in this session, and the one the session is begun with, which stands once Discord takes the session. */
  let shows: DiscordPresence | undefined;
  let offered: DiscordPresence = { status: "online" };
  /** How many connections in a row ended before one held. */
  let quick = 0;

  const refusedFor = async ({ why, words, reason }: Refused): Promise<string> => {
    host.log(`the discord wake source is refused by Discord (${why}); it looks again in a while`);
    host.stands("waiting", words, reason);
    await host.wait(DISCORD_REFUSED_WAIT_MS, stopped);
    return stopped.aborted ? "stopped" : why;
  };
  /**
   * What the listening answers once what was under way ended: `stopped` where the listening
   * itself ended, and otherwise the token was refused on a call, which is said and waited out as
   * the same refusal by the number of a close is.
   */
  const endedAs = async (): Promise<string> =>
    stopped.aborted ? "stopped" : refusedFor(TOKEN_REFUSED);

  /** One connection, from its opening to its end. */
  const connect = async (address: string): Promise<Ended> => {
    let socket: WakeSocket;
    try {
      socket = host.socket(address);
    } catch {
      host.log("the discord wake source could not open a connection; it tries again");
      return { next: "resume", held: false, why: "no connection to Discord could be opened" };
    }
    const over = new AbortController();
    /** Closes the socket: one that is closed already, or never opened, has nothing to close. */
    const shut = (code: number | undefined): void => {
      try {
        socket.close(code);
      } catch {
        // Nothing to close.
      }
    };
    let closedByUs: "stopped" | "resume" | "anew" | undefined;
    /** Why the source gave the connection up, as the command says it while the next is waited for. */
    let gaveUp = "";
    const close = (how: "stopped" | "resume" | "anew", why = ""): void => {
      if (closedByUs === undefined) {
        closedByUs = how;
        gaveUp = why;
      }
      over.abort();
      shut(how === "resume" ? CLOSE_TO_RESUME : CLOSE_FOR_GOOD);
    };
    const stop = (): void => close("stopped");
    signal.addEventListener("abort", stop, { once: true });
    if (signal.aborted) {
      stop();
    }
    /** The moments of what was sent within the minute Discord counts by. */
    const sent: number[] = [];
    const sentWithin = (): number => {
      const from = now() - SENDS_WINDOW_MS;
      while (sent.length > 0 && (sent[0] ?? 0) <= from) {
        sent.shift();
      }
      return sent.length;
    };
    const send = (frame: unknown): void => {
      sentWithin();
      sent.push(now());
      try {
        socket.send(JSON.stringify(frame));
      } catch {
        // A socket that takes nothing is over on this side: the session is gone on with.
        if (!over.signal.aborted) {
          host.log("the discord wake source could not send over its connection; it connects again");
          close("resume", "the connection to Discord took nothing more");
        }
      }
    };
    let stood: number | undefined;
    let acknowledged = true;
    let greeted = false;
    let lost = false;
    const beat = (): void => {
      acknowledged = false;
      send({ op: OP.heartbeat, d: session?.seq ?? null });
    };
    const beats = async (every: number): Promise<void> => {
      // The first after a part of the interval, so that not every bot of Discord's beats at once.
      await host.wait(Math.floor(every * random()), over.signal);
      while (!over.signal.aborted) {
        if (!acknowledged) {
          // Discord answered the last beat with nothing: the connection is dead on its side.
          host.log("the discord wake source heard no answer to its heartbeat; it connects again");
          close("resume", "Discord answered no heartbeat");
          return;
        }
        beat();
        await host.wait(every, over.signal);
      }
    };
    let beating: Promise<void> = Promise.resolve();
    // A connection on which Discord says nothing at all is given up.
    void host.wait(HELLO_WAIT_MS, over.signal).then(() => {
      if (!greeted && !over.signal.aborted) {
        host.log(
          "the discord wake source heard nothing from Discord on a connection; it connects again",
        );
        close("resume", "Discord said nothing on a connection");
      }
    });
    const presenceBy = (presence: DiscordPresence): boolean => {
      if (over.signal.aborted || stood === undefined || sentWithin() >= SENDS_MOST) {
        return false;
      }
      send({ op: OP.presence, d: presenceOf(presence) });
      if (over.signal.aborted) {
        return false;
      }
      shows = presence;
      return true;
    };
    let handle: DiscordConnection | undefined;
    const stands = (who: { readonly user: string; readonly application: string | undefined }) => {
      stood = now();
      handle = { ...who, presence: presenceBy, shown: () => shows };
      connections.set(host.kept, handle);
      host.stands("connected");
    };
    try {
      for await (const text of socket.messages) {
        // Closed from this side, as the runner stops or to connect again: what Discord had
        // sent before that is nobody's to take, and makes no connection stand.
        if (over.signal.aborted) {
          break;
        }
        if (text.length > MAX_FRAME) {
          continue;
        }
        let json: unknown;
        try {
          json = JSON.parse(text);
        } catch {
          continue;
        }
        const frame = frameSchema.safeParse(json);
        if (!frame.success) {
          continue;
        }
        const { op, d } = frame.data;
        if (op === OP.hello) {
          const every = isObject(d) ? d.heartbeat_interval : undefined;
          if (greeted || typeof every !== "number" || !(every >= 1000) || every > 600_000) {
            continue;
          }
          greeted = true;
          // What the beating throws ends the connection, and is nobody's failure to hear of.
          beating = beats(every).catch(() => {
            if (!over.signal.aborted) {
              host.log("the discord wake source's heartbeat failed; it connects again");
              close("resume", "the heartbeat of the connection to Discord failed");
            }
          });
          if (session === undefined) {
            sessions.push(now());
            const presence = presenceNow();
            offered = presence ?? { status: "online" };
            shows = undefined;
            send({
              op: OP.identify,
              d: {
                token,
                intents: DISCORD_INTENTS,
                properties: {
                  os: "other",
                  browser: "skillcdn-console",
                  device: "skillcdn-console",
                },
                ...(presence === undefined ? {} : { presence: presenceOf(presence) }),
              },
            });
          } else {
            send({ op: OP.resume, d: { token, session_id: session.id, seq: session.seq ?? 0 } });
          }
          continue;
        }
        if (op === OP.heartbeatAck) {
          acknowledged = true;
          continue;
        }
        if (op === OP.heartbeat) {
          // Discord asks for one now: sent beside the source's own, and no answer is counted
          // on for it, so that the next of its own does not take the connection for dead.
          send({ op: OP.heartbeat, d: session?.seq ?? null });
          continue;
        }
        // What Discord ends a connection with in a frame is said in a line as what it ends one
        // with by a number is: by the number of the frame, and nothing of what the frame holds.
        if (op === OP.reconnect) {
          host.log(
            `the discord wake source was asked by Discord for a new connection (${OP.reconnect}); it connects again`,
          );
          close("resume", "Discord asked for a new connection");
          continue;
        }
        if (op === OP.invalidSession) {
          // Gone on with only where Discord says in so many words that it may be.
          if (d === true && session !== undefined) {
            host.log(
              `the discord wake source was asked by Discord for a new connection (${OP.invalidSession}); it connects again`,
            );
            close("resume", "Discord asked for a new connection");
          } else {
            host.log(
              `the discord wake source's session was ended by Discord (${OP.invalidSession}); it begins another`,
            );
            close("anew", "Discord ended the session");
          }
          continue;
        }
        // An event is taken by its name as Discord spells one, and by nothing else.
        if (
          op !== OP.dispatch ||
          typeof frame.data.t !== "string" ||
          !/^[A-Z0-9_]{1,60}$/.test(frame.data.t)
        ) {
          continue;
        }
        const name = frame.data.t;
        const seq = frame.data.s;
        if (name === "READY") {
          const data = isObject(d) ? d : {};
          const user = isObject(data.user) ? snowflakeOf(data.user.id) : undefined;
          const resume =
            typeof data.resume_gateway_url === "string" && data.resume_gateway_url.length <= 2000
              ? gatewayOf(data.resume_gateway_url)
              : undefined;
          const id = data.session_id;
          if (user === undefined || typeof id !== "string" || id === "" || id.length > 200) {
            // A session nothing can be told of is none to go on with.
            host.log(
              "the discord wake source was given a session that does not say who the bot is; it begins another",
            );
            close("anew", "Discord began a session that does not say who the bot is");
            continue;
          }
          const application = isObject(data.application)
            ? snowflakeOf(data.application.id)
            : undefined;
          session = {
            id,
            // Where Discord names no address of its own to go on at, the one asked for first is.
            url: resume ?? address,
            seq: typeof seq === "number" && Number.isSafeInteger(seq) ? seq : null,
          };
          bot = { user, application };
          // The session stands, and with it what it was begun with.
          shows = offered;
          stands(bot);
          host.log("the discord wake source is connected");
          const began = {
            ...bot,
            servers: (Array.isArray(data.guilds) ? data.guilds : [])
              .slice(0, READY_SERVERS_MOST)
              .flatMap((one) => {
                const server = isObject(one) ? snowflakeOf(one.id) : undefined;
                return server === undefined ? [] : [server];
              }),
          };
          taken("an event (READY)", () => options.ready?.(began));
          continue;
        }
        if (session !== undefined && typeof seq === "number" && Number.isSafeInteger(seq)) {
          session.seq = seq;
        }
        // An event of a session that never said who the bot is belongs to nobody.
        if (bot === undefined) {
          continue;
        }
        if (name === "RESUMED") {
          // What is to be shown may be another thing than when the connection ended, and
          // nothing says what stands: whoever shows a status says it again, in the turn its own
          // count of presences gives it, and nothing is sent for it from here.
          shows = undefined;
          stands(bot);
          host.log("the discord wake source is connected again, with what it missed");
          taken("an event (RESUMED)", () => options.resumed?.());
          continue;
        }
        // What Discord sends again of what was missed comes before it says the session goes on.
        taken(`an event (${name})`, () => options.event(name, d));
      }
    } catch {
      // The host's socket failed: a connection that ended, as one the other side closed.
      if (!over.signal.aborted) {
        host.log("the discord wake source lost its connection; it connects again");
        lost = true;
      }
    } finally {
      signal.removeEventListener("abort", stop);
      over.abort();
      if (handle !== undefined && connections.get(host.kept) === handle) {
        connections.delete(host.kept);
      }
      shut(closedByUs === "resume" ? CLOSE_TO_RESUME : undefined);
      await beating;
      if (stood !== undefined) {
        // Ended from this side, as the listening ended or the token was refused on a call, it
        // heard until now, unless the last heartbeat went unanswered: then the connection may
        // have been dead since before that.
        const heard = (signal.aborted || closedByUs === "stopped") && acknowledged;
        taken("the end of a connection", () => options.ended?.(heard));
      }
    }
    const held = stood !== undefined && now() - stood >= HELD_MS;
    if (signal.aborted || closedByUs === "stopped") {
      return { next: "stopped" };
    }
    if (closedByUs !== undefined) {
      return { next: closedByUs, held, why: gaveUp };
    }
    // Discord ended it: by which number says whether to ask again at all, and with which session.
    const waited = new AbortController();
    const closed = await Promise.race([
      socket.closed ?? Promise.resolve(undefined),
      host.wait(CLOSED_WAIT_MS, waited.signal).then(() => undefined),
    ]);
    waited.abort();
    const never = closed === undefined ? undefined : NEVER[closed.code];
    if (never !== undefined) {
      return { next: "never", ...never };
    }
    // Of how it was closed the number alone is said: the words with it are the other side's.
    const code = closeCodeOf(closed);
    const how = code === undefined ? "with no number said" : `(${code})`;
    if (!lost) {
      host.log(`the discord wake source's connection was closed ${how}; it connects again`);
    }
    return {
      next: code !== undefined && SESSION_OVER.has(code) ? "anew" : "resume",
      held,
      why: `the connection to Discord was ${lost && code === undefined ? "lost" : `closed ${how}`}`,
    };
  };

  // The token is held to its shape before it stands in a frame, as before it stands in a
  // header: whichever the calls were made with, nothing is asked with what is none.
  if (!signal.aborted && !isDiscordToken(token)) {
    return refusedFor(NOT_A_TOKEN);
  }
  /** Asks Discord where to connect, for so long and no longer: an answer that never comes holds no source for good. */
  const ask = async (): ReturnType<DiscordClient["gateway"]> => {
    const asking = new AbortController();
    const ends = (): void => asking.abort(signal.reason);
    signal.addEventListener("abort", ends, { once: true });
    void host.wait(ASK_WAIT_MS, asking.signal).then(() => asking.abort("no_answer"));
    try {
      return await client.gateway({ until: asking.signal, patience: 10_000 });
    } finally {
      asking.abort();
      signal.removeEventListener("abort", ends);
    }
  };

  for (;;) {
    if (signal.aborted) {
      return endedAs();
    }
    let address: string | undefined;
    if (session === undefined) {
      // A session is begun anew: Discord is asked where, and how many it still lets the bot begin.
      const asked = await ask();
      if (signal.aborted) {
        return endedAs();
      }
      if (!asked.ok) {
        if (asked.why === "unauthorized") {
          return refusedFor(TOKEN_REFUSED);
        }
        if (asked.why === "not_a_token") {
          return refusedFor(NOT_A_TOKEN);
        }
        quick += 1;
        host.stands(
          "waiting",
          `Discord does not say where to connect (${asked.why})`,
          "unreachable",
        );
        // Its own wait at the least, longer each time, and Discord's where that is longer.
        await host.wait(
          Math.min(
            MAX_PAUSE_MS,
            Math.max(5000 * 2 ** Math.min(quick, 6), (asked.after ?? 0) * 1000),
          ),
          signal,
        );
        continue;
      }
      if (asked.remaining !== undefined && asked.remaining <= SESSIONS_KEPT) {
        const total = asked.total === undefined ? "" : ` of ${asked.total}`;
        host.log(
          `the discord wake source begins no session: ${asked.remaining}${total} are left to begin before Discord takes the bot's token away; it waits for the count to be given back`,
        );
        host.stands(
          "waiting",
          `${asked.remaining}${total} sessions are left to begin at Discord: it waits for the count to be given back`,
          "holds_back",
        );
        await host.wait(
          Math.min(MAX_BUDGET_WAIT_MS, Math.max(60_000, asked.resetAfter ?? MAX_BUDGET_WAIT_MS)),
          signal,
        );
        continue;
      }
      address = gatewayOf(asked.url);
      if (address === undefined) {
        // The address is Discord's own gateway, or it is not opened.
        quick += 1;
        host.stands("waiting", "Discord named an address that is not its gateway's", "unreachable");
        await host.wait(Math.min(MAX_PAUSE_MS, 5000 * 2 ** Math.min(quick, 6)), signal);
        continue;
      }
      // Its own count, whatever Discord says of how many are left.
      if (sessionsBegun() >= SESSIONS_AN_HOUR) {
        host.log(
          `the discord wake source begins no session: it began ${sessions.length} within the hour; it waits before it begins another`,
        );
        host.stands(
          "waiting",
          `${sessions.length} sessions were begun at Discord within the hour: it waits before it begins another`,
          "holds_back",
        );
        await host.wait(Math.max(1000, (sessions[0] ?? now()) + HOUR_MS - now()), signal);
        continue;
      }
      if (asked.remaining === undefined) {
        // Nothing says how many are left, so nothing says that this one is not the last: it
        // is begun after a wait that keeps a day's sessions few, however often it comes to this.
        host.log(
          "the discord wake source is not told how many sessions are left to begin at Discord; it waits before it begins one",
        );
        host.stands(
          "waiting",
          "Discord does not say how many sessions are left to begin: it waits before it begins one",
          "holds_back",
        );
        await host.wait(UNSAID_WAIT_MS, signal);
        if (signal.aborted) {
          return endedAs();
        }
      }
      // Apart from the last one begun, by this run of the source or by one before it.
      const last = sessions.at(-1);
      const apart = last === undefined ? 0 : Math.min(last, now()) + IDENTIFY_APART_MS - now();
      if (apart > 0) {
        await host.wait(apart, signal);
        if (signal.aborted) {
          return endedAs();
        }
      }
    } else {
      address = session.url;
    }
    const ended = await connect(address);
    if (ended.next === "stopped") {
      return endedAs();
    }
    if (ended.next === "never") {
      return refusedFor(ended);
    }
    if (ended.next === "anew") {
      session = undefined;
      bot = undefined;
    }
    quick = ended.held ? 0 : quick + 1;
    host.stands("waiting", ended.why, "unreachable");
    // Soon where the connection had held, as Discord asks, each bot after a wait of its own;
    // and after longer and longer where one after another ends at once.
    await host.wait(
      quick <= 1
        ? 1000 + Math.floor(4000 * random())
        : Math.min(MAX_PAUSE_MS, 5000 * 2 ** Math.min(quick - 1, 6)),
      signal,
    );
    // A session that could not be gone on with several times over is let go.
    if (quick >= 4) {
      session = undefined;
      bot = undefined;
    }
  }
}
