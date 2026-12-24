import type { RaisedWake, WakeHost, WakeSource } from "../types.js";
import { partsOf } from "./slack.js";

// A Slack that is made up, with people who write in it, a console that takes a wake or does not,
// and a runner that starts the source and stops it, all by a clock of its own: what
// `slack-model.test.ts` lets happen at random. It keeps, by the rules of which messages wake
// (docs/specs/runner/slack.md), what each message was to the agent as it was written, whether or
// not anything listened, and says at the end what became of it. It judges only what was said to
// the agent, and no news a gathering hands over. It knows no trouble with a token, nobody who
// joins or leaves, no clock of the messenger's that differs, no word of the account's on where
// it listens and no conversation of the agent's begun anew: `slack-gap.test.ts` has those.

export const ME = "U0MIRA";
export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
const START = 1_762_800_000_000;

type Kind = "im" | "mpim" | "channel";

interface Written {
  readonly n: number;
  readonly channel: string;
  readonly ts: string;
  readonly at: number;
  readonly user: string;
  readonly text: string;
  readonly thread: string | undefined;
  readonly broadcast: boolean;
  /** What it was to the agent: said to it, said in a thread it follows to somebody else, or neither. */
  readonly said: "wake" | "wait" | undefined;
  /** Whether that is so whatever thread it was written in, and whoever follows it. */
  readonly direct: boolean;
  /** Where nothing listened as it was written, the last moment something had. */
  readonly gap: number | undefined;
}

/** A wake says in one of four sentences how many messages it does not carry were said to the agent. */
const COUNTED = /(\d+) (?:of those messages |messages? )?(?:was|were) said to you/g;

/** The connection a source opened: what the messenger sends over it, until one of the two ends it. */
class Connection {
  open = true;
  hears = false;
  private readonly sent: string[] = [];
  private next: (() => void) | undefined;

  push(json: unknown): void {
    if (this.open) {
      this.sent.push(JSON.stringify(json));
      this.next?.();
    }
  }

  end(): void {
    this.open = false;
    this.hears = false;
    this.next?.();
  }

  async *messages(): AsyncGenerator<string> {
    while (this.open || this.sent.length > 0) {
      const one = this.sent.shift();
      if (one !== undefined) {
        yield one;
      } else {
        await new Promise<void>((resolve) => {
          this.next = resolve;
        });
      }
    }
  }
}

export class SlackWorld {
  now = START;
  /** What the messenger answers a request with in place of what was asked for, and whether the console takes a wake. */
  fails: ((channel: string) => string | undefined) | undefined;
  takes = true;
  /** The runner's own lines. */
  readonly log: string[] = [];
  private readonly source: WakeSource;
  private readonly kinds: ReadonlyMap<string, Kind>;
  private readonly written: Written[] = [];
  /** The threads the account follows, by their place, and since when the source can know it. */
  private readonly followed = new Set<string>();
  private readonly known = new Map<string, number>();
  /** Of each message, the wakes that said it was said to the agent, with when. */
  private readonly told = new Map<number, number[]>();
  /** How many messages a wake counted without carrying them, and which it can have meant: those said to the agent in its place before its own message that no wake had told of. */
  private readonly counted: { readonly count: number; readonly ones: readonly Written[] }[] = [];
  private readonly later = new Set<{ readonly at: number; readonly go: () => void }>();
  private connections: Connection[] = [];
  /** How long the messenger takes to say where a new connection is opened, in milliseconds. */
  opening = 60;
  private heardLast = START;
  private kept = new Map<string, string>();
  private running: { readonly stop: AbortController; readonly done: Promise<void> } | undefined;

  constructor(source: WakeSource, kinds: Readonly<Record<string, Kind>>) {
    this.source = source;
    this.kinds = new Map(Object.entries(kinds));
  }

  get runs(): boolean {
    return this.running !== undefined;
  }

  after(ms: number, go: () => void): () => void {
    const one = { at: this.now + ms, go };
    this.later.add(one);
    return () => this.later.delete(one);
  }

  /** Lets time go by: what waits for a moment is done in its turn, once all before it is through. */
  async pass(ms: number): Promise<void> {
    const end = this.now + ms;
    for (;;) {
      await new Promise<void>((resolve) => setImmediate(resolve));
      const next = [...this.later].reduce<{ at: number; go: () => void } | undefined>(
        (first, one) => (one.at <= end && (first === undefined || one.at < first.at) ? one : first),
        undefined,
      );
      const listening = this.connection() !== undefined;
      this.now = next?.at ?? end;
      this.heardLast = listening ? this.now : this.heardLast;
      if (next === undefined) {
        return;
      }
      this.later.delete(next);
      next.go();
    }
  }

  private sleep(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      const off = this.after(ms, resolve);
      const stop = (): void => {
        off();
        resolve();
      };
      if (signal.aborted) {
        stop();
      }
      signal.addEventListener("abort", stop, { once: true });
    });
  }

  private connection(): Connection | undefined {
    return this.connections.findLast((one) => one.hears);
  }

  /** The first messages of a conversation's latest threads. */
  begun(channel: string): Written[] {
    return this.written
      .filter((one) => one.channel === channel && one.thread === undefined)
      .slice(-6);
  }

  write(channel: string, user: string, text: string, thread?: string, broadcast = false): void {
    const kind = this.kinds.get(channel);
    const n = this.written.length;
    const micro = String(n % 1000).padStart(3, "0");
    const ts = `${Math.floor(this.now / 1000)}.${String(this.now % 1000).padStart(3, "0")}${micro}`;
    const place = `${channel}:${thread ?? ts}`;
    const named = text.includes(`<@${ME}>`);
    const mine = user === ME;
    const direct =
      kind === "im" ||
      named ||
      text.includes("<!here>") ||
      (kind === "mpim" && (thread === undefined || broadcast));
    const following = thread !== undefined && this.followed.has(place);
    const connection = this.connection();
    const one: Written = {
      n,
      channel,
      ts,
      at: this.now,
      user,
      text: `${text} [m${n}]`,
      thread,
      broadcast: thread !== undefined && broadcast,
      said: mine
        ? undefined
        : direct
          ? "wake"
          : following
            ? text.includes("<@")
              ? "wait"
              : "wake"
            : undefined,
      direct,
      gap: connection === undefined ? this.heardLast : undefined,
    };
    this.written.push(one);
    if (mine || named) {
      this.followed.add(place);
      if (!this.known.has(place) && !this.hidden(one)) {
        this.known.set(place, one.at);
      }
    }
    this.after(30, () =>
      connection?.push({
        type: "events_api",
        envelope_id: `e-${n}`,
        payload: {
          type: "event_callback",
          team_id: "T0ACME",
          event_id: `Ev${n}`,
          event_time: Math.floor(this.now / 1000),
          authorizations: [{ team_id: "T0ACME", user_id: ME, is_bot: false }],
          event: { ...this.shown(one), channel, channel_type: kind },
        },
      }),
    );
  }

  /** A message as the messenger shows it, with what stands under it by now. */
  private shown(one: Written): Record<string, unknown> {
    const under = this.written.filter(
      (other) => other.channel === one.channel && other.thread === one.ts,
    );
    return {
      type: "message",
      user: one.user,
      text: one.text,
      ts: one.ts,
      ...(one.broadcast ? { subtype: "thread_broadcast" } : {}),
      ...(one.thread !== undefined
        ? { thread_ts: one.thread }
        : under.length > 0
          ? { thread_ts: one.ts, reply_count: under.length, latest_reply: under.at(-1)?.ts }
          : {}),
    };
  }

  private answer(url: URL): Record<string, unknown> {
    const asked = (name: string): string | undefined => url.searchParams.get(name) ?? undefined;
    const method = url.pathname.replace("/api/", "");
    if (method === "apps.connections.open") {
      return { ok: true, url: "wss://wss.slack.com/link/?ticket=1" };
    }
    if (method === "auth.test") {
      return { ok: true, user_id: ME, team_id: "T0ACME" };
    }
    if (method === "users.conversations") {
      return {
        ok: true,
        channels: [...this.kinds].map(([id, kind]) => ({ id, [`is_${kind}`]: true })),
      };
    }
    const [oldest, latest] = [Number(asked("oldest") ?? 0), Number(asked("latest") ?? Infinity)];
    const ends = asked("inclusive") === "true";
    const limit = Number(asked("limit") ?? 100);
    const from = Number(asked("cursor") ?? 0);
    const thread = method === "conversations.replies" ? asked("ts") : undefined;
    const all = this.written.filter((one) => {
      const at = Number(one.ts);
      return (
        one.channel === asked("channel") &&
        (thread === undefined
          ? one.thread === undefined || one.broadcast
          : one.thread === thread) &&
        ((at > oldest && at < latest) || (ends && (at === oldest || at === latest)))
      );
    });
    // A conversation is answered from its latest message back, a thread from its first on, page
    // by page, with the message that began it before the first.
    const page =
      thread === undefined ? all.toReversed().slice(0, limit) : all.slice(from, from + limit);
    const root = this.written.filter((one) => one.ts === thread && from === 0);
    const more = from + limit < all.length;
    return {
      ok: true,
      messages: [...root, ...page].map((one) => this.shown(one)),
      has_more: more,
      response_metadata: { next_cursor: thread !== undefined && more ? String(from + limit) : "" },
    };
  }

  /** What a wake the console took told the agent of, by the words it carries and the lines before them. */
  private take(wake: RaisedWake): void {
    if (wake.key === "slack:gathered") {
      return;
    }
    const counts: number[] = [];
    let line = "";
    let main: Written | undefined;
    for (const part of partsOf(wake)) {
      if (!("words" in part)) {
        line = part.says;
        counts.push(...[...line.matchAll(COUNTED)].map(([, count]) => Number(count)));
        continue;
      }
      const n = Number(/\[m(\d+)\]/.exec(part.words)?.[1]);
      if (main === undefined || line.includes("said to you too")) {
        this.told.set(n, [...(this.told.get(n) ?? []), this.now]);
      }
      main ??= this.written[n];
    }
    const ones = this.written.filter(
      (one) =>
        one.said === "wake" &&
        !this.told.has(one.n) &&
        one.n < (main?.n ?? 0) &&
        one.channel === main?.channel &&
        // A channel shows a reply sent to it too, and a thread the message it began with.
        (main.thread === undefined
          ? one.thread === undefined || one.broadcast
          : one.thread === main.thread || one.ts === main.thread),
    );
    for (const count of counts) {
      this.counted.push({ count, ones });
    }
  }

  private host(signal: AbortSignal): WakeHost {
    return {
      secret: async (name) => (name === "slack.app_token" ? "xapp-1" : "xoxp-1"),
      listens: () => [],
      kept: this.kept,
      now: () => this.now,
      gatherEvery: () => 60 * MINUTE,
      log: (line) => this.log.push(line),
      stands: () => undefined,
      wait: (ms, until) => this.sleep(ms, until),
      raise: async (wake) => {
        await this.sleep(20, signal);
        if (this.takes) {
          this.take(wake);
        }
        return this.takes;
      },
      fetch: async (address, { signal: until }) => {
        const url = new URL(address);
        const error = url.pathname.endsWith("connections.open")
          ? undefined
          : this.fails?.(url.searchParams.get("channel") ?? "");
        await this.sleep(url.pathname.endsWith("connections.open") ? this.opening : 60, until);
        until.throwIfAborted();
        const answer = error === undefined ? this.answer(url) : { ok: false, error };
        return {
          status: error === "ratelimited" ? 429 : 200,
          headers: {
            get: (name) =>
              name.toLowerCase() === "date" ? new Date(this.now).toUTCString() : null,
          },
          json: async () => answer,
        };
      },
      socket: () => {
        const one = new Connection();
        this.connections = [...this.connections.filter((other) => other.open), one];
        this.after(40, () => {
          one.hears = one.open;
          one.push({ type: "hello", num_connections: 1 });
        });
        return { messages: one.messages(), send: () => undefined, close: () => one.end() };
      },
    };
  }

  /** Starts the source as a runner does, which runs it again five seconds after it ended. */
  start(): void {
    const stop = new AbortController();
    const run = async (): Promise<void> => {
      while (!stop.signal.aborted) {
        await this.source.run?.(this.host(stop.signal), stop.signal).catch(() => undefined);
        await this.sleep(5 * SECOND, stop.signal);
      }
    };
    this.running = { stop, done: run() };
  }

  /** Stops the source, and keeps for the next runner what it kept, as it stands in a file. */
  async stop(): Promise<void> {
    const { running } = this;
    if (running === undefined) {
      return;
    }
    running.stop.abort();
    this.breaks();
    await this.pass(MINUTE);
    await running.done;
    this.kept = new Map(this.kept);
    this.running = undefined;
  }

  /** The messenger asks for a new connection in place of the one there is, as it does every few hours. */
  asksAnew(): void {
    this.connections.at(-1)?.push({ type: "disconnect", reason: "refresh_requested" });
  }

  /** The connection ends, as the source sees it. */
  breaks(): void {
    for (const one of this.connections) {
      one.end();
    }
  }

  /** Whether nothing listened as a reply was written, in a thread that only its own first message names, which is older than that gap: no list of the messenger's names it. */
  private hidden(one: Written): boolean {
    const root = this.written.find((other) => other.ts === one.thread);
    return (
      root !== undefined && one.gap !== undefined && !one.broadcast && root.at < one.gap - MINUTE
    );
  }

  /**
   * Whether the documents say of a message that no read finds it: a reply in a thread that
   * nothing told the source of before it, that the account follows it or, in a direct
   * conversation, by a wake, where the reply is hidden or names nobody.
   */
  private unfound(one: Written): boolean {
    if (this.kinds.get(one.channel) !== "im") {
      const known = this.known.get(`${one.channel}:${one.thread}`) ?? Infinity;
      return one.thread !== undefined && known > one.at && (!one.direct || this.hidden(one));
    }
    const before = (at: number): boolean => at < (one.gap ?? 0) - SECOND;
    return (
      this.hidden(one) &&
      !this.written.some(
        (other) => other.thread === one.thread && (this.told.get(other.n) ?? []).some(before),
      )
    );
  }

  /**
   * What went wrong, a line each: a message told as said to the agent twice; a wake that counted
   * more than were left to count in its place; and a message said to the agent that no wake told
   * it of and none can have counted. One the account answered after is no longer owed.
   */
  wrongs(): string[] {
    const named = (one: Written): string => `m${one.n} in ${one.channel}`;
    const answered = (one: Written): boolean =>
      this.written.some(
        (own) =>
          own.user === ME &&
          own.channel === one.channel &&
          own.thread === one.thread &&
          own.n > one.n,
      );
    const twice = this.written.flatMap((one) => {
      const times = this.told.get(one.n)?.length ?? 0;
      return times > (one.said === undefined ? 0 : 1)
        ? [`${named(one)} (${one.said ?? "to nobody"}) was told ${times} times`]
        : [];
    });
    const covered = new Set<Written>();
    const over = this.counted.flatMap(({ count, ones }) => {
      const left = ones.filter((one) => !this.told.has(one.n) && !covered.has(one));
      // Which it counted it does not say: the latest, as far as it goes back.
      for (const one of left.slice(-count)) {
        covered.add(one);
      }
      return count > left.length ? [`${count} counted, of ${left.map(named).join(", ")}`] : [];
    });
    const lost = this.written.filter(
      (one) =>
        one.said === "wake" &&
        !this.told.has(one.n) &&
        !covered.has(one) &&
        !this.unfound(one) &&
        !answered(one),
    );
    return [...twice, ...over, ...lost.map((one) => `${named(one)} was told by nothing`)];
  }
}
