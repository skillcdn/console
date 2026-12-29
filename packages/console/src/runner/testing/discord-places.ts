import { runInNewContext } from "node:vm";
import { snowflakeAt } from "../discord-rest.js";
import { discordPartsOf } from "../discord-say.js";
import type { WakeAccount, WakeWriter } from "../types.js";
import {
  type AskedOfDiscord,
  BOT,
  CHANNEL,
  DIRECT,
  type DiscordAnswer,
  fakeDiscord,
  NOVA,
  SERVER,
  THREAD,
  TOM,
} from "./discord.js";

// A server of Discord as the tests of the account's own commands speak for one: its channels,
// the messages written in them, and answers to the calls that read, write and open a thread,
// as Discord's documentation describes them. Nothing calls Discord.

export const FORUM = "700000000000000004";
export const ELSEWHERE = "700000000000000005";
export const NEWS = "700000000000000006";

type Json = Record<string, unknown>;

/** What Discord answers where it refuses, by its number, with words of its own that no line may carry. */
export const refuses = (status: number, code: number): DiscordAnswer => ({
  status,
  json: { code, message: "Discord's own words <b>of it</b>" },
});

/**
 * The cut of words at Discord under a bound of the tests' own: one that never ends is stopped a
 * little before a test's own time is up (`testTimeout`, which cannot stop what never gives the
 * thread back) and fails its test. The bound is no measure of a slow one: on a busy machine a
 * thread may wait for seconds before it is given its turn. Every test that cuts, cuts by this.
 */
export const discordCut = (words: string): ReturnType<typeof discordPartsOf> =>
  runInNewContext("cut(words)", { cut: discordPartsOf, words }, { timeout: 50_000 }) as ReturnType<
    typeof discordPartsOf
  >;

export function discordPlaces(
  over: {
    /** What Discord answers a call in place of what the server would: nothing for the server's own answer. */
    readonly rest?: (asked: AskedOfDiscord, calls: number) => DiscordAnswer | undefined;
    /** Something that happens as a message of the bot is about to be made. */
    readonly beforeSent?: (content: string) => void;
    readonly token?: string | undefined;
    /** Whether the console answers who wrote: it does not, where left out. */
    readonly console?: boolean;
  } = {},
) {
  const channels = new Map<string, Json>([
    [CHANNEL, { id: CHANNEL, type: 0, guild_id: SERVER }],
    [THREAD, { id: THREAD, type: 11, guild_id: SERVER, parent_id: CHANNEL }],
    [DIRECT, { id: DIRECT, type: 1, recipients: [{ id: TOM }] }],
    [FORUM, { id: FORUM, type: 15, guild_id: SERVER }],
    [ELSEWHERE, { id: ELSEWHERE, type: 0, guild_id: SERVER }],
    [NEWS, { id: NEWS, type: 5, guild_id: SERVER }],
  ]);
  /** The messages of each channel, the oldest first. */
  const messages = new Map<string, Json[]>();
  const nonces = new Map<string, Json>();
  const added: { readonly thread: string; readonly account: string }[] = [];
  let made = 0;
  let calls = 0;

  const writers = (accounts: readonly WakeAccount[]): WakeWriter[] =>
    accounts.map((one) => ({
      ...one,
      told: one.workspace === SERVER,
      member:
        one.workspace === SERVER && one.account === TOM
          ? { login: "tom", kind: "person", supervisor: true, line: "manager" }
          : null,
    }));
  const at = fakeDiscord({
    ...("token" in over ? { token: over.token } : {}),
    ...(over.console === true ? { writers } : {}),
    rest: (asked) => {
      calls += 1;
      return over.rest?.(asked, calls) ?? answer(asked);
    },
  });

  /** An id of a moment so many seconds ago, each later than the one made before it at that moment. */
  const idAt = (secondsAgo: number): string => {
    made += 1;
    return String(BigInt(snowflakeAt(at.now() - secondsAgo * 1000)) + BigInt(made));
  };
  const listOf = (channel: string): Json[] => {
    const list = messages.get(channel) ?? [];
    messages.set(channel, list);
    return list;
  };
  /** Someone wrote in a channel, so many seconds ago: the id of the message. */
  const wrote = (
    channel: string,
    author: string,
    content: string,
    secondsAgo: number,
    more: Json = {},
  ): string => {
    const id = idAt(secondsAgo);
    const list = listOf(channel);
    list.push({
      id,
      channel_id: channel,
      type: 0,
      author: { id: author, bot: author === BOT || author === NOVA },
      content,
      ...more,
    });
    list.sort((one, other) => (BigInt(String(one.id)) < BigInt(String(other.id)) ? -1 : 1));
    return id;
  };

  function answer(asked: AskedOfDiscord): DiscordAnswer | undefined {
    if (asked.path === "/users/@me") {
      return { json: { id: BOT, bot: true } };
    }
    if (asked.path === "/users/@me/guilds") {
      return { json: [{ id: SERVER, name: "a server's name" }] };
    }
    const [top, id, kind, message, under] = asked.path.split("/").filter((part) => part !== "");
    if (top !== "channels" || id === undefined) {
      return undefined;
    }
    const channel = channels.get(id);
    if (channel === undefined) {
      return refuses(404, 10003);
    }
    const body = (asked.body ?? {}) as Json;
    if (kind === undefined) {
      return { json: channel };
    }
    if (kind === "messages" && message === undefined && asked.method === "GET") {
      const limit = Number(asked.query.limit ?? "50");
      const { after, before } = asked.query;
      const list = listOf(id);
      // After a message, the ones next after it; otherwise the latest, or the latest before one:
      // the newest first.
      const answered =
        after === undefined
          ? list
              .filter((one) => before === undefined || BigInt(String(one.id)) < BigInt(before))
              .slice(-limit)
          : list.filter((one) => BigInt(String(one.id)) > BigInt(after)).slice(0, limit);
      return { json: answered.toReversed() };
    }
    // As the real one answers: a forum takes no message, and lists none where it is read.
    if (kind === "messages" && asked.method === "POST" && channel.type === 15) {
      return refuses(400, 50008);
    }
    if (kind === "messages" && message === undefined && asked.method === "POST") {
      const nonce = typeof body.nonce === "string" ? body.nonce : undefined;
      const before = nonce === undefined ? undefined : nonces.get(nonce);
      if (before !== undefined && body.enforce_nonce === true) {
        return { json: before };
      }
      over.beforeSent?.(String(body.content));
      const named = body.message_reference as Json | undefined;
      const there = named !== undefined && listOf(id).some((each) => each.id === named.message_id);
      // A reply to a message that is gone is refused, by a number the documentation does not
      // name, unless the sender asks for a plain message in its place.
      if (named !== undefined && !there && named.fail_if_not_exists !== false) {
        return refuses(400, 50035);
      }
      const reference = there ? named : undefined;
      const one: Json = {
        id: idAt(0),
        channel_id: id,
        type: reference === undefined ? 0 : 19,
        author: { id: BOT, bot: true },
        content: body.content,
        ...(reference === undefined
          ? {}
          : { message_reference: { message_id: reference.message_id, channel_id: id } }),
      };
      listOf(id).push(one);
      if (nonce !== undefined) {
        nonces.set(nonce, one);
      }
      return { json: one };
    }
    if (kind === "messages" && message !== undefined && under === undefined) {
      const one = listOf(id).find((each) => each.id === message);
      return one === undefined ? refuses(404, 10008) : { json: one };
    }
    if (kind === "messages" && message !== undefined && under === "threads") {
      // A thread begun from a message has the message's id, and names whoever opened it.
      const thread = { id: message, type: 11, guild_id: SERVER, parent_id: id, owner_id: BOT };
      channels.set(message, thread);
      return { status: 201, json: thread };
    }
    if (kind === "threads" && asked.method === "POST") {
      const thread = idAt(0);
      const one = {
        id: thread,
        type: body.message === undefined ? body.type : 11,
        guild_id: SERVER,
        parent_id: id,
        owner_id: BOT,
      };
      channels.set(thread, one);
      if (body.message === undefined) {
        return { status: 201, json: one };
      }
      // A post of a forum is made with its first message, which has the thread's id.
      const first = {
        id: thread,
        channel_id: thread,
        type: 0,
        author: { id: BOT, bot: true },
        content: (body.message as Json).content,
      };
      listOf(thread).push(first);
      return { status: 201, json: { ...one, message: first } };
    }
    if (kind === "thread-members" && asked.method === "PUT" && message !== undefined) {
      added.push({ thread: id, account: message });
      return { status: 204 };
    }
    return undefined;
  }

  return {
    ...at,
    channels,
    messages,
    added,
    wrote,
    idAt,
    /** What was asked of Discord, each as its method and its path. */
    called: (): string[] => at.asked.map((one) => `${one.method} ${one.path}`),
    /** The messages the bot was asked to make, each by where and what was sent. */
    posted: (): { readonly channel: string; readonly body: Json }[] =>
      at.asked
        .filter((one) => one.method === "POST" && /^\/channels\/[0-9]+\/messages$/.test(one.path))
        .map((one) => ({ channel: one.path.split("/")[2] ?? "", body: one.body as Json })),
    /** What stands in a channel, by the words of each message, the oldest first. */
    stands: (channel: string): string[] => listOf(channel).map((one) => String(one.content)),
  };
}
