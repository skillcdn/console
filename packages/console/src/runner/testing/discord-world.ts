import { wakeTextOf } from "../../wake-text.js";
import { directAs } from "../discord-kept.js";
import type { WakeListen } from "../types.js";
import {
  type AskedOfDiscord,
  BOT,
  CHANNEL,
  DIRECT,
  type DiscordAnswer,
  dispatch,
  hello,
  ready,
  SERVER,
  THREAD,
} from "./discord.js";
import { AT, idAt, OTHER_CHANNEL, ROLE, serverOf } from "./discord-frames.js";
import { begin, place } from "./discord-source.js";

// A Discord that is made up, with people who write in it, add the bot to a thread and take it
// out, an account that says what it follows, a console that takes a wake or does not, and a
// runner that is started again: what `discord-model.test.ts` lets happen at random, by the clock
// of the source's own tests. It keeps, by the one rule of whose a message of a thread is
// (docs/specs/runner/discord.md), what each message was to the agent as it was written, whether
// or not anything listened, and says at the end what became of it.

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const OTHER_THREAD = "700000000000000012";

/** How a message is written: to the bot by its name, by a role it holds, to somebody else, or to nobody. */
export type How = "named" | "role" | "others" | "plain";

interface Written {
  readonly id: string;
  readonly n: number;
  readonly place: string;
  readonly at: number;
  /** What it was to the agent: said to it, said to somebody else in a thread it follows, or neither. */
  readonly said: "wake" | "wait" | undefined;
  /** Whether that is so whoever follows the place. */
  readonly direct: boolean;
  readonly own: boolean;
  readonly json: Record<string, unknown>;
}

interface Thread {
  readonly id: string;
  readonly parent: string;
  archived: boolean;
  /** Since when the bot is a member, where it is one. */
  member: number | undefined;
  /** Whether what is written there is the account's, by the latest that says so, and when that ended last. */
  follows: boolean;
  ended: number;
}

/** A wake says in one of four sentences how many messages it does not carry were said to the agent. */
const COUNTED = /(\d+) (?:of those messages |messages? )?(?:was|were) said to you/g;

export class DiscordWorld {
  /** What Discord answers in place of what it was asked for, and whether the console takes a wake. */
  fails: DiscordAnswer | undefined;
  takes = true;
  readonly threads: ReadonlyMap<string, Thread>;
  private readonly words: WakeListen[] = [];
  private readonly written: Written[] = [];
  /** How often a wake said of a message that it was said to the agent, and how many of a place wakes counted beside. */
  private readonly told = new Map<number, number>();
  private readonly counted = new Map<string, number>();
  private readonly kept = new Map([[directAs(DIRECT), idAt(90 * MINUTE)]]);
  private source: ReturnType<typeof begin>;
  private taken: boolean[] = [];
  /** Whether a connection stands, and what Discord sends once one does: what a session gone on with missed, or a word of a membership a moment after its answer. */
  private up = false;
  private missed: [string, unknown][] = [];
  private seq = 1;
  private sessions = 0;

  constructor(members: readonly string[]) {
    this.threads = new Map(
      [
        { id: THREAD, parent: CHANNEL },
        { id: OTHER_THREAD, parent: OTHER_CHANNEL },
      ].map((one) => {
        const member = members.includes(one.id);
        const joined = member ? AT - 60 * MINUTE : undefined;
        return [one.id, { ...one, archived: false, member: joined, follows: member, ended: 0 }];
      }),
    );
    this.source = this.begins(AT);
  }

  private begins(now: number): ReturnType<typeof begin> {
    this.taken = [];
    return begin({
      beats: true,
      now,
      kept: this.kept,
      listens: () => this.words,
      rest: (asked) => this.answer(asked),
      takes: () => {
        this.taken.push(this.takes);
        return this.takes;
      },
    });
  }

  get now(): number {
    return this.source.now();
  }

  /** Lets time go by; what Discord says of itself comes a moment after what it is about. */
  async pass(ms: number): Promise<void> {
    await this.source.pass(Math.min(ms, 100));
    this.says();
    await this.source.pass(Math.max(ms - 100, 0));
    this.says();
    await this.source.settle();
  }

  private says(): void {
    if (this.up) {
      for (const [name, data] of this.missed.splice(0)) {
        this.seq += 1;
        this.source.socket().say(dispatch(name, data, this.seq));
      }
    }
  }

  private last(id: string): string | null {
    return this.written.findLast((one) => one.place === id)?.id ?? null;
  }

  private shown(one: Thread, member: boolean): Record<string, unknown> {
    return {
      id: one.id,
      type: 11,
      guild_id: SERVER,
      parent_id: one.parent,
      last_message_id: this.last(one.id),
      thread_metadata: { archived: one.archived, locked: false },
      ...(member && one.member !== undefined
        ? { member: { join_timestamp: new Date(one.member).toISOString() } }
        : {}),
    };
  }

  private answer(asked: AskedOfDiscord): DiscordAnswer | undefined {
    const [, id = "", of] = /^\/channels\/([0-9]+)(?:\/([a-z-]+))?/.exec(asked.path) ?? [];
    if (id === "") {
      return undefined;
    }
    if (this.fails !== undefined) {
      return this.fails;
    }
    const thread = this.threads.get(id);
    if (of === "messages") {
      const { before = "9".repeat(19), limit = "50" } = asked.query;
      const page = this.written.filter(
        (one) => one.place === id && BigInt(one.id) < BigInt(before),
      );
      const answered = page.slice(-Number(limit)).toReversed();
      return {
        json: answered.map((one) => ({
          ...one.json,
          guild_id: undefined,
          channel_type: undefined,
        })),
      };
    }
    if (of === "thread-members" && thread !== undefined) {
      if (thread.archived) {
        return { status: 400, json: { code: 50083 } };
      }
      if ((thread.member === undefined) === (asked.method === "PUT")) {
        this.member(thread, asked.method === "PUT");
      }
      return { status: 204 };
    }
    return {
      json: thread === undefined ? { id, type: 0, guild_id: SERVER } : this.shown(thread, true),
    };
  }

  /** The bot is a member of a thread from now on, or none any more, and Discord says so. */
  private member(thread: Thread, is: boolean): void {
    thread.member = is ? this.now : undefined;
    const one = { id: thread.id, user_id: BOT, join_timestamp: new Date(this.now).toISOString() };
    this.missed.push([
      "THREAD_MEMBERS_UPDATE",
      {
        id: thread.id,
        guild_id: SERVER,
        ...(is ? { added_members: [one] } : { removed_member_ids: [BOT] }),
      },
    ]);
  }

  private follow(thread: Thread | undefined, follows: boolean): void {
    if (thread !== undefined) {
      thread.follows = follows;
      thread.ended = follows ? thread.ended : this.now;
    }
  }

  /** Whether the account said a word of a thread within the half minute the source looks at its words by. */
  private justSaid(id: string): boolean {
    return this.words.some((one) => one.thread === id && this.now - one.at < MINUTE / 2);
  }

  /** Someone adds the bot to a thread, or takes it out: not right after a word of the account's, since Discord does not say when, and what the source hears later may have come first. */
  async person(id: string): Promise<void> {
    const thread = this.threads.get(id);
    if (thread !== undefined && !thread.archived && !this.justSaid(id)) {
      this.says();
      await this.source.pass(2);
      const is = thread.member === undefined;
      this.member(thread, is);
      this.follow(thread, is);
    }
  }

  /** The account says that it follows a thread, or lets it go: not twice in that half minute, since the source knows the last word alone. */
  async word(id: string, off: boolean): Promise<void> {
    await this.source.pass(2);
    const thread = this.threads.get(id);
    if (this.justSaid(id)) {
      return;
    }
    this.words.splice(0, this.words.length, ...this.words.filter((one) => one.thread !== id));
    this.words.push(place(thread?.parent ?? id, id, off, this.now));
    this.follow(thread, !off);
  }

  archive(id: string): void {
    const thread = this.threads.get(id);
    if (thread !== undefined && !thread.archived) {
      thread.archived = true;
      this.missed.push(["THREAD_UPDATE", this.shown(thread, false)]);
    }
  }

  /** A message is written; the first in a thread that was archived brings it back, which Discord says before the message or after it. */
  async write(
    id: string,
    author: string,
    how: How,
    { kindless = false, after = false } = {},
  ): Promise<void> {
    await this.source.pass(3);
    const n = this.written.length;
    const thread = this.threads.get(id);
    const own = author === BOT;
    const direct = id === DIRECT || how === "named" || how === "role";
    const json = {
      id: idAt(AT - this.now, n),
      channel_id: id,
      type: 0,
      flags: 0,
      content: `${how} [m${n}]`,
      author: { id: author, username: "x", bot: own },
      mentions:
        how === "named" ? [{ id: BOT }] : how === "others" ? [{ id: "600000000000000007" }] : [],
      mention_roles: how === "role" ? [ROLE] : [],
      ...(id === DIRECT ? {} : { guild_id: SERVER }),
      ...(kindless ? {} : { channel_type: id === DIRECT ? 1 : thread === undefined ? 0 : 11 }),
    };
    this.written.push({
      id: json.id,
      n,
      place: id,
      at: this.now,
      said: own
        ? undefined
        : direct
          ? "wake"
          : thread?.follows === true
            ? how === "others"
              ? "wait"
              : "wake"
            : undefined,
      direct,
      own,
      json,
    });
    if (own || how === "named") {
      this.follow(thread, true);
    }
    const events: [string, unknown][] = [["MESSAGE_CREATE", json]];
    if (thread?.archived === true) {
      thread.archived = false;
      const back: [string, unknown][] = [["THREAD_UPDATE", this.shown(thread, false)]];
      if (thread.member !== undefined) {
        const joined = new Date(thread.member).toISOString();
        const one = { id, guild_id: SERVER, user_id: BOT, join_timestamp: joined };
        back.push(["THREAD_MEMBER_UPDATE", one]);
      }
      events.splice(after ? 1 : 0, 0, ...back);
    }
    this.missed.push(...events);
    this.says();
    await this.source.settle();
  }

  /** Discord takes the connection the source opens, and begins a session or goes on with the last. */
  async connects(resumes = false): Promise<void> {
    const { source } = this;
    while (source.sockets.length === 0 || source.socket().over()) {
      await source.pass(SECOND);
    }
    source.socket().say(hello());
    await source.settle();
    this.up = true;
    if (resumes && source.socket().sent[0]?.op === 6) {
      this.says();
      source.socket().say(dispatch("RESUMED", {}, this.seq + 1));
      await source.settle();
      return;
    }
    this.missed = [];
    if (source.socket().sent[0]?.op === 6) {
      this.up = false;
      source.socket().say({ op: 9, d: false });
      await source.settle();
      return this.connects();
    }
    this.sessions += 1;
    this.seq = 2;
    source.socket().say(ready(1, { session_id: `session-${this.sessions}` }));
    const threads = [...this.threads.values()].filter((one) => !one.archived);
    const server = serverOf({
      channels: [CHANNEL, OTHER_CHANNEL].map((id) => ({
        id,
        type: 0,
        last_message_id: this.last(id),
      })),
      threads: threads.map((one) => this.shown(one, true)),
    });
    source.socket().say(dispatch("GUILD_CREATE", server, 2));
    await source.settle();
  }

  /** The connection ends. What is written from now on is sent again only where the session is gone on with. */
  async breaks(): Promise<void> {
    this.up = false;
    this.source.socket().end(4000);
    await this.source.settle();
  }

  /** The runner stops, and is started again after so long. */
  async restarts(ms: number, meanwhile: () => Promise<void>): Promise<void> {
    await this.stops();
    this.source = this.begins(this.now + ms);
    await meanwhile();
    await this.connects();
  }

  async stops(): Promise<void> {
    this.up = false;
    this.source.stop.abort();
    await this.source.ended;
    this.reads();
  }

  /** What the wakes the console took told the agent of, by the words they carry and the lines before them. */
  private reads(): void {
    for (const [at, wake] of this.source.raised.entries()) {
      if (this.taken[at] !== true || !("parts" in wake) || wake.key === "discord:gathered") {
        continue;
      }
      const [, channel = "", thread] = wake.key.split(":");
      const of =
        channel === DIRECT ? channel : this.threads.has(thread ?? "") ? (thread ?? "") : channel;
      let first = true;
      let too = false;
      for (const line of wakeTextOf(wake.parts).split("\n")) {
        const n = Number(/\[m(\d+)\]/.exec(line)?.[1]);
        if (line.startsWith("# ")) {
          too = line.includes(", said to you too");
          for (const [, count] of line.matchAll(COUNTED)) {
            this.counted.set(of, (this.counted.get(of) ?? 0) + Number(count));
          }
        } else if (first || too) {
          this.told.set(n, (this.told.get(n) ?? 0) + 1);
          first = false;
        }
      }
    }
  }

  /**
   * What went wrong, a line each: a message told as said to the agent twice, or that was not; a
   * place whose wakes left out more messages said to the agent than they counted, or counted
   * more than they left out; and a thread the bot is a member of and the account does not
   * follow, or the other way about. One the account wrote after there is no longer owed, nor is
   * one that was the account's by its following the thread alone, once that ended.
   */
  wrongs(): string[] {
    const wrongs: string[] = [];
    for (const id of [CHANNEL, OTHER_CHANNEL, THREAD, OTHER_THREAD, DIRECT]) {
      const here = this.written.filter((one) => one.place === id);
      const thread = this.threads.get(id);
      for (const one of here) {
        const times = this.told.get(one.n) ?? 0;
        if (times > (one.said === undefined ? 0 : 1)) {
          wrongs.push(`m${one.n} (${one.said ?? "to nobody"}) was told ${times} times`);
        }
      }
      const untold = here.filter((one) => one.said === "wake" && !this.told.has(one.n));
      const owed = untold.filter(
        (one) =>
          !here.some((other) => other.own && other.n > one.n) &&
          (one.direct || (thread?.ended ?? 0) < one.at),
      );
      const counted = this.counted.get(id) ?? 0;
      if (counted < owed.length || counted > untold.length) {
        wrongs.push(
          `${id}: ${counted} counted, of ${untold.length} not told and these owed: ${owed.map((one) => `m${one.n}`).join(", ")}`,
        );
      }
      if (thread?.archived === false && thread.follows !== (thread.member !== undefined)) {
        wrongs.push(
          `${id} is ${thread.follows ? "followed and has no" : "let go and has a"} member`,
        );
      }
    }
    return wrongs;
  }
}
