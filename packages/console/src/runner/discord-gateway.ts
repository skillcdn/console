import * as z from "zod/mini";
import { type DiscordClient, snowflakeOf } from "./discord-rest.js";
import type { WakeHost } from "./types.js";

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

/**
 * Why Discord closed a connection for good, by the number it closes with: asked again at once,
 * it would close again, and a bot that goes on asking loses its token. Each with what the
 * account's page says of it, in the source's own words.
 */
const NEVER: Readonly<Record<number, { readonly why: string; readonly words: string }>> = {
  4004: {
    why: "authentication_failed",
    words: "Discord refuses the token kept as discord.bot_token",
  },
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
      "the app's Message Content intent is off: it is turned on in the app's settings at Discord, under Bot",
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
}

/** The connection each source holds now, by what that source keeps: the one thing `run` and `show` are both handed (ADR-0327). */
const connections = new WeakMap<object, DiscordConnection>();
/** The connection the source of this host holds now, by the map of what it keeps; nothing where none stands. */
export const discordConnectionOf = (kept: object): DiscordConnection | undefined =>
  connections.get(kept);

export interface DiscordGatewayOptions {
  /** The calls of the same bot: the gateway's address and the count of sessions are asked through it. */
  readonly client: DiscordClient;
  /** Ends the connection for good: the runner stops. */
  readonly signal: AbortSignal;
  /** The presence a session begins with, and is said again after one is resumed: asked at the moment it is sent. */
  presence?(): DiscordPresence | undefined;
  /** A session began anew: nothing from before it is sent again, and what was written meanwhile is the source's to read. */
  ready?(bot: { readonly user: string; readonly application: string | undefined }): void;
  /** A session was gone on with: what was missed has been sent again before this is said. */
  resumed?(): void;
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
  | { readonly next: "never"; readonly why: string; readonly words: string }
  /** `held`: whether it stood for a while as a session. */
  | { readonly next: "resume" | "anew"; readonly held: boolean };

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
 * `stopped`, or what Discord refused it for, after the source has said so on the account's page
 * and waited before it is looked at again.
 */
export async function discordGateway(
  host: Host,
  token: string,
  options: DiscordGatewayOptions,
): Promise<string> {
  const { client, signal } = options;
  const random = (): number => {
    const one = options.random?.() ?? Math.random();
    return Number.isFinite(one) ? Math.min(0.999, Math.max(0, one)) : 0.5;
  };
  const now = (): number => host.now?.() ?? Date.now();
  /** The session to go on with: its id, where to ask for it, and the number of the last event of it. */
  let session: { readonly id: string; readonly url: string; seq: number | null } | undefined;
  /** Who the bot is, as the session's first word said: known for as long as the session is gone on with. */
  let bot: { readonly user: string; readonly application: string | undefined } | undefined;
  let identifiedAt = 0;
  /** How many connections in a row ended before one held. */
  let quick = 0;

  const refusedFor = async (why: string, words: string): Promise<string> => {
    host.log(`the discord wake source is refused by Discord (${why}); it looks again in a while`);
    host.stands("waiting", words);
    await host.wait(DISCORD_REFUSED_WAIT_MS, signal);
    return signal.aborted ? "stopped" : why;
  };

  /** One connection, from its opening to its end. */
  const connect = async (address: string): Promise<Ended> => {
    const socket = host.socket(address);
    const over = new AbortController();
    let closedByUs: "stopped" | "resume" | "anew" | undefined;
    const close = (how: "stopped" | "resume" | "anew"): void => {
      closedByUs ??= how;
      over.abort();
      socket.close(how === "resume" ? CLOSE_TO_RESUME : CLOSE_FOR_GOOD);
    };
    const stop = (): void => close("stopped");
    signal.addEventListener("abort", stop, { once: true });
    if (signal.aborted) {
      stop();
    }
    const sent: number[] = [];
    const send = (frame: unknown): void => {
      sent.push(now());
      socket.send(JSON.stringify(frame));
    };
    let stood: number | undefined;
    let acknowledged = true;
    let greeted = false;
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
          close("resume");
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
        close("resume");
      }
    });
    const presenceBy = (presence: DiscordPresence): boolean => {
      const from = now() - SENDS_WINDOW_MS;
      while (sent.length > 0 && (sent[0] ?? 0) <= from) {
        sent.shift();
      }
      if (over.signal.aborted || stood === undefined || sent.length >= SENDS_MOST) {
        return false;
      }
      send({ op: OP.presence, d: presenceOf(presence) });
      return true;
    };
    let handle: DiscordConnection | undefined;
    const stands = (who: { readonly user: string; readonly application: string | undefined }) => {
      stood = now();
      handle = { ...who, presence: presenceBy };
      connections.set(host.kept, handle);
      host.stands("connected");
    };
    try {
      for await (const text of socket.messages) {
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
          beating = beats(every);
          if (session === undefined) {
            identifiedAt = now();
            const presence = options.presence?.();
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
          beat();
          continue;
        }
        if (op === OP.reconnect) {
          close("resume");
          continue;
        }
        if (op === OP.invalidSession) {
          // Gone on with only where Discord says in so many words that it may be.
          close(d === true && session !== undefined ? "resume" : "anew");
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
            close("anew");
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
          stands(bot);
          host.log("the discord wake source is connected");
          options.ready?.(bot);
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
          stands(bot);
          host.log("the discord wake source is connected again, with what it missed");
          options.resumed?.();
          // What is to be shown may be another thing than when the connection ended.
          const presence = options.presence?.();
          if (presence !== undefined) {
            presenceBy(presence);
          }
          continue;
        }
        // What Discord sends again of what was missed comes before it says the session goes on.
        try {
          options.event(name, d);
        } catch {
          host.log(`the discord wake source could not take an event (${name})`);
        }
      }
    } finally {
      signal.removeEventListener("abort", stop);
      over.abort();
      if (handle !== undefined && connections.get(host.kept) === handle) {
        connections.delete(host.kept);
      }
      socket.close(closedByUs === "resume" ? CLOSE_TO_RESUME : undefined);
      await beating;
    }
    const held = stood !== undefined && now() - stood >= HELD_MS;
    if (signal.aborted || closedByUs === "stopped") {
      return { next: "stopped" };
    }
    if (closedByUs !== undefined) {
      return { next: closedByUs, held };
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
    return {
      next: closed !== undefined && SESSION_OVER.has(closed.code) ? "anew" : "resume",
      held,
    };
  };

  for (;;) {
    if (signal.aborted) {
      return "stopped";
    }
    let address: string | undefined;
    if (session === undefined) {
      // A session is begun anew: Discord is asked where, and how many it still lets the bot begin.
      const asked = await client.gateway({ until: signal, patience: 10_000 });
      if (signal.aborted) {
        return "stopped";
      }
      if (!asked.ok) {
        if (asked.why === "unauthorized") {
          return refusedFor("authentication_failed", NEVER[4004]?.words ?? asked.why);
        }
        if (asked.why === "not_a_token") {
          return refusedFor(asked.why, "what is kept as discord.bot_token is no token");
        }
        quick += 1;
        host.stands("waiting", `Discord does not say where to connect (${asked.why})`);
        await host.wait(
          Math.min(
            MAX_PAUSE_MS,
            asked.after === undefined ? 5000 * 2 ** Math.min(quick, 6) : asked.after * 1000,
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
        host.stands("waiting", "Discord named an address that is not its gateway's");
        await host.wait(Math.min(MAX_PAUSE_MS, 5000 * 2 ** Math.min(quick, 6)), signal);
        continue;
      }
      const apart = identifiedAt + IDENTIFY_APART_MS - now();
      if (identifiedAt !== 0 && apart > 0) {
        await host.wait(apart, signal);
        if (signal.aborted) {
          return "stopped";
        }
      }
    } else {
      address = session.url;
    }
    const ended = await connect(address);
    if (ended.next === "stopped") {
      return "stopped";
    }
    if (ended.next === "never") {
      return refusedFor(ended.why, ended.words);
    }
    if (ended.next === "anew") {
      session = undefined;
      bot = undefined;
    }
    quick = ended.held ? 0 : quick + 1;
    host.stands("waiting");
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
