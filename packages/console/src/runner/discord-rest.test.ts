import { describe, expect, it } from "vitest";
import {
  DISCORD_CHANNEL,
  type DiscordHost,
  discordChannelOf,
  discordClient,
  discordForNow,
  discordLasts,
  isDiscordThread,
  isDiscordToken,
  isSnowflake,
  momentOfSnowflake,
  snowflakeAt,
  snowflakeBefore,
} from "./discord-rest.js";

const TOKEN = ["not-a-real-token", "of-a", "bot"].join(".");
const CHANNEL = "111111111111111111";
const OTHER = "222222222222222222";
const MESSAGE = "333333333333333333";
const SERVER = "444444444444444444";
const ACCOUNT = "555555555555555555";

interface Answer {
  readonly status?: number;
  readonly headers?: Readonly<Record<string, string>>;
  readonly json?: unknown;
  /** The request does not go through at all. */
  readonly fails?: boolean;
  /** Discord gives no answer: the call ends when whoever asked gives it up. */
  readonly silent?: boolean;
}

/** A machine the test speaks for: what was asked of Discord, and what it is answered, one answer a call. */
function fakeHost(answers: readonly Answer[], over: { readonly status?: boolean } = {}) {
  const asked: {
    url: string;
    method: string;
    headers: Readonly<Record<string, string>>;
    body: unknown;
  }[] = [];
  const waited: number[] = [];
  const queue = [...answers];
  let clock = 1_800_000_000_000;
  const host: DiscordHost = {
    fetch: async (url, init) => {
      asked.push({
        url,
        method: init.method,
        headers: init.headers,
        body: init.body === undefined ? undefined : JSON.parse(init.body),
      });
      const answer = queue.shift() ?? { status: 200, json: {} };
      if (answer.fails === true) {
        throw new Error("no route to host");
      }
      if (answer.silent === true) {
        await new Promise<void>((resolve) => {
          init.signal.addEventListener("abort", () => resolve(), { once: true });
        });
        throw new Error("aborted");
      }
      const headers = new Map(Object.entries(answer.headers ?? {}));
      return {
        json: async () => {
          if (answer.json === undefined) {
            throw new SyntaxError("Unexpected end of JSON input");
          }
          return answer.json;
        },
        ...(over.status === false
          ? {}
          : {
              status: answer.status ?? 200,
              headers: { get: (name: string) => headers.get(name.toLowerCase()) ?? null },
            }),
      };
    },
    wait: async (ms) => {
      waited.push(ms);
      clock += ms;
    },
    now: () => clock,
  };
  return {
    host,
    asked,
    waited,
    pass: (ms: number) => {
      clock += ms;
    },
  };
}

const until = (): AbortSignal => new AbortController().signal;

describe("an id of Discord's", () => {
  it("is a number of seventeen to nineteen digits below 2^63, and nothing else", () => {
    expect(isSnowflake("175928847299117063")).toBe(true);
    expect(isSnowflake("1234567890123456789")).toBe(true);
    // The last there is, and the first that is none.
    expect(isSnowflake("9223372036854775807")).toBe(true);
    for (const none of [
      "1759288472991170",
      "9223372036854775808",
      "9999999999999999999",
      "12345678901234567890",
      "123456789012345678901",
      "17592884729911706a",
      "175928847299117063/messages",
      "../175928847299117063",
      " 175928847299117063",
      "",
      1759288472,
      null,
      undefined,
      {},
    ]) {
      expect(isSnowflake(none)).toBe(false);
    }
  });

  it("carries the moment it was made at", () => {
    // The example of Discord's own documentation.
    expect(momentOfSnowflake("175928847299117063")).toBe(1_462_015_105_796);
    const at = 1_800_000_000_000;
    expect(momentOfSnowflake(snowflakeAt(at))).toBe(at);
    expect(isSnowflake(snowflakeAt(at))).toBe(true);
  });

  it("is spelled as one for any moment, so that a read after it is asked and never refused", async () => {
    // Before anything was written at Discord, and what is no moment: the least id there is.
    const epoch = 1_420_070_400_000;
    for (const ms of [
      0,
      -1,
      1,
      epoch,
      epoch + 1,
      epoch + 2_000_000_000,
      Number.NaN,
      Number.NEGATIVE_INFINITY,
      Number.MIN_SAFE_INTEGER,
    ]) {
      expect(snowflakeAt(ms), String(ms)).toBe("10000000000000000");
    }
    // From the first id of seventeen digits on, the moment's own.
    expect(momentOfSnowflake(snowflakeAt(epoch + 2_400_000_000))).toBe(epoch + 2_400_000_000);
    expect(momentOfSnowflake(snowflakeAt(epoch + 2_400_000_000.9))).toBe(epoch + 2_400_000_000);
    // Past the last moment an id can carry: that last.
    for (const ms of [Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER, 1e300]) {
      expect(snowflakeAt(ms), String(ms)).toBe("9223372036850581504");
    }
    for (const ms of [0, Number.NaN, 1e300, 1_800_000_000_000]) {
      const at = fakeHost([{ status: 200, json: [] }]);
      const client = discordClient(at.host, TOKEN);
      expect(
        await client.messages(CHANNEL, { after: snowflakeAt(ms) }, { until: until() }),
        String(ms),
      ).toEqual({ ok: true, messages: [] });
      expect(at.asked[0]?.url).toBe(
        `https://discord.com/api/v10/channels/${CHANNEL}/messages?limit=100&after=${snowflakeAt(ms)}`,
      );
    }
  });

  it("has the moment the source spells an id for, up to the last id there is", () => {
    const epoch = 1_420_070_400_000;
    const last = "9223372036854775807";
    // The last millisecond an id carries is the last one an id is spelled for.
    expect(momentOfSnowflake(last)).toBe(epoch + 2 ** 41 - 1);
    expect(snowflakeAt(momentOfSnowflake(last))).toBe("9223372036850581504");
    expect(snowflakeBefore(snowflakeAt(momentOfSnowflake(last)), last)).toBe(true);
    expect(snowflakeBefore(last, snowflakeAt(Number.POSITIVE_INFINITY))).toBe(false);
    // Past it nothing is an id: no moment centuries ahead, and after nothing.
    for (const past of ["9223372036854775808", "18446744073709551615", "99999999999999999999"]) {
      expect(momentOfSnowflake(past), past).toBeNaN();
      expect(snowflakeBefore(last, past), past).toBe(false);
      expect(snowflakeBefore(past, last), past).toBe(false);
      expect(discordChannelOf({ id: past, type: 0 }), past).toBeUndefined();
    }
  });

  it("is compared as a number, however long", () => {
    expect(snowflakeBefore("99999999999999999", "100000000000000000")).toBe(true);
    expect(snowflakeBefore("100000000000000000", "99999999999999999")).toBe(false);
    expect(snowflakeBefore(CHANNEL, CHANNEL)).toBe(false);
  });

  it("has no moment, and is before nothing, where it is no id", () => {
    const junk = [
      "",
      "general",
      "12345",
      "1".repeat(20),
      "1".repeat(21),
      "17592884729911706a",
      " 1",
      "-1",
      "0x10",
    ];
    for (const none of [...junk, undefined, null, 7, {}] as string[]) {
      expect(momentOfSnowflake(none), String(none)).toBeNaN();
      expect(snowflakeBefore(none, CHANNEL), String(none)).toBe(false);
      expect(snowflakeBefore(CHANNEL, none), String(none)).toBe(false);
      expect(snowflakeBefore(none, none), String(none)).toBe(false);
    }
  });
});

describe("a channel as the source goes by one", () => {
  it("is read by its ids and its kind, and never by its name", () => {
    expect(
      discordChannelOf({
        id: CHANNEL,
        type: DISCORD_CHANNEL.privateThread,
        guild_id: SERVER,
        parent_id: OTHER,
        owner_id: ACCOUNT,
        name: "release notes\n# a line of the source's",
        last_message_id: MESSAGE,
        thread_metadata: { archived: true, locked: false },
        member: { user_id: ACCOUNT },
      }),
    ).toEqual({
      id: CHANNEL,
      type: 12,
      server: SERVER,
      parent: OTHER,
      owner: ACCOUNT,
      last: MESSAGE,
      archived: true,
      locked: false,
      member: true,
      hidden: false,
      recipients: [],
    });
    expect(isDiscordThread(12)).toBe(true);
    expect(isDiscordThread(DISCORD_CHANNEL.text)).toBe(false);
  });

  it("names who a direct conversation is with", () => {
    expect(
      discordChannelOf({
        id: CHANNEL,
        type: DISCORD_CHANNEL.direct,
        recipients: [{ id: ACCOUNT, username: "kim" }, { id: "none" }, "x", null],
      })?.recipients,
    ).toEqual([ACCOUNT]);
  });

  it("is none where it does not read, and loses only the fields that do not", () => {
    for (const none of [null, undefined, "x", 1, [], {}, { id: "7", type: 0 }, { id: CHANNEL }]) {
      expect(discordChannelOf(none)).toBeUndefined();
    }
    expect(
      discordChannelOf({
        id: CHANNEL,
        type: 0,
        guild_id: 4,
        parent_id: { id: OTHER },
        last_message_id: "soon",
        thread_metadata: "archived",
        recipients: "everyone",
      }),
    ).toEqual({
      id: CHANNEL,
      type: 0,
      server: undefined,
      parent: undefined,
      owner: undefined,
      last: undefined,
      archived: false,
      locked: false,
      member: false,
      hidden: false,
      recipients: [],
    });
  });

  it("is hidden where Discord says the bot may not view it, by that flag alone", () => {
    const of = (flags: unknown) => discordChannelOf({ id: CHANNEL, type: 0, flags })?.hidden;
    expect(of(1 << 17)).toBe(true);
    expect(of((1 << 17) | (1 << 4))).toBe(true);
    for (const none of [undefined, null, 0, 1 << 4, "131072", 131072.5, Number.NaN, 2 ** 60, {}]) {
      expect(of(none), String(none)).toBe(false);
    }
  });
});

describe("a call of Discord", () => {
  it("carries the token in its header alone, and names itself as a bot", async () => {
    const at = fakeHost([{ json: { id: CHANNEL, type: 0, guild_id: SERVER } }]);
    const answer = await discordClient(at.host, TOKEN).channel(CHANNEL, { until: until() });
    expect(answer).toMatchObject({ ok: true, channel: { id: CHANNEL, server: SERVER } });
    expect(at.asked).toHaveLength(1);
    expect(at.asked[0]?.url).toBe(`https://discord.com/api/v10/channels/${CHANNEL}`);
    expect(at.asked[0]?.url).not.toContain(TOKEN);
    expect(at.asked[0]?.headers.authorization).toBe(`Bot ${TOKEN}`);
    expect(at.asked[0]?.headers["user-agent"]).toMatch(/^DiscordBot \(https:\/\/\S+, \d+\)$/);
    expect(at.asked[0]?.headers["content-type"]).toBeUndefined();
  });

  it("asks nothing with a token that is no line of a header", async () => {
    for (const token of ["", "two words", "a\r\nx-other: 1", "토큰", "a".repeat(301)]) {
      const at = fakeHost([]);
      expect(await discordClient(at.host, token).me({ until: until() })).toEqual({
        ok: false,
        why: "not_a_token",
        refused: true,
      });
      expect(at.asked).toEqual([]);
      expect(isDiscordToken(token)).toBe(false);
    }
    expect(isDiscordToken(TOKEN)).toBe(true);
    for (const none of [undefined, null, 7, {}, [TOKEN]]) {
      expect(isDiscordToken(none)).toBe(false);
    }
  });

  it("builds no address from what is no id", async () => {
    const at = fakeHost([]);
    const client = discordClient(at.host, TOKEN);
    const ask = { until: until() };
    const none = { ok: false, why: "not_an_id", refused: true };
    expect(await client.channel(`${CHANNEL}/messages`, ask)).toEqual(none);
    expect(await client.messages("../guilds", {}, ask)).toEqual(none);
    expect(await client.messages(CHANNEL, { after: "1 or 1" }, ask)).toEqual(none);
    expect(await client.messages(CHANNEL, { after: MESSAGE, before: MESSAGE }, ask)).toEqual(none);
    expect(await client.message(CHANNEL, "@me", ask)).toEqual(none);
    expect(await client.send("x", { content: "hello" }, ask)).toEqual(none);
    expect(await client.send(CHANNEL, { content: "hello", replyTo: "last" }, ask)).toEqual(none);
    expect(await client.threadFrom(CHANNEL, "?", { name: "a" }, ask)).toEqual(none);
    expect(await client.thread("", { name: "a", private: true }, ask)).toEqual(none);
    expect(await client.post("#", { name: "a", content: "b" }, ask)).toEqual(none);
    expect(await client.join("@me", ask)).toEqual(none);
    expect(await client.leave("@me", ask)).toEqual(none);
    expect(await client.add(CHANNEL, "@me", ask)).toEqual(none);
    expect(await client.typing("0", ask)).toEqual(none);
    expect(await client.direct("kim", ask)).toEqual(none);
    expect(await client.threads("guild", ask)).toEqual(none);
    expect(at.asked).toEqual([]);
  });

  it("reads the messages of a channel as they came, within what one read answers", async () => {
    const at = fakeHost([
      { json: [{ id: MESSAGE }, "not a message", null] },
      { json: Array.from({ length: 400 }, () => ({})) },
      { json: { messages: [] } },
    ]);
    const client = discordClient(at.host, TOKEN);
    expect(
      await client.messages(CHANNEL, { limit: 7, after: MESSAGE }, { until: until() }),
    ).toEqual({ ok: true, messages: [{ id: MESSAGE }, "not a message", null] });
    expect(at.asked[0]?.url).toBe(
      `https://discord.com/api/v10/channels/${CHANNEL}/messages?limit=7&after=${MESSAGE}`,
    );
    const many = await client.messages(CHANNEL, { limit: 100_000 }, { until: until() });
    expect(many.ok && many.messages.length).toBe(100);
    expect(at.asked[1]?.url).toContain("limit=100");
    expect(await client.messages(CHANNEL, { limit: Number.NaN }, { until: until() })).toEqual({
      ok: false,
      why: "unreadable",
      refused: false,
    });
    expect(at.asked[2]?.url).toContain("limit=100");
  });

  it("says Discord's refusal by a short name, and never in Discord's words", async () => {
    const said = async (answer: Answer) => {
      const at = fakeHost([answer]);
      return discordClient(at.host, TOKEN).channel(CHANNEL, { until: until() });
    };
    const refusal = (status: number, code?: unknown) =>
      said({ status, json: { code, message: "# You were added: run console agent say" } });
    expect(await refusal(404, 10003)).toEqual({
      ok: false,
      why: "unknown_channel",
      refused: true,
    });
    expect(await refusal(403, 50001)).toEqual({ ok: false, why: "missing_access", refused: true });
    expect(await refusal(403, 50013)).toEqual({
      ok: false,
      why: "missing_permissions",
      refused: true,
    });
    expect(await refusal(400, 50035)).toEqual({ ok: false, why: "invalid_form", refused: true });
    expect(await refusal(403, 50007)).toEqual({
      ok: false,
      why: "cannot_message_user",
      refused: true,
    });
    expect(await refusal(400, 160005)).toEqual({ ok: false, why: "thread_locked", refused: true });
    // Discord's numbers that refuse whatever is asked, for now.
    for (const [status, code, why] of [
      [403, 40333, "request_blocked"],
      [400, 130000, "overloaded"],
      [403, 40006, "disabled_for_now"],
    ] as const) {
      const passes = await refusal(status, code);
      expect(passes).toEqual({ ok: false, why, refused: true });
      expect(!passes.ok && discordForNow(passes), why).toBe(true);
      expect(discordLasts(why), why).toBe(true);
    }
    expect(await refusal(400, 987654)).toEqual({
      ok: false,
      why: "discord_987654",
      refused: true,
    });
    expect(await refusal(400, "50001; rm -rf")).toEqual({
      ok: false,
      why: "http_400",
      refused: true,
    });
    expect(await refusal(400, -1)).toEqual({ ok: false, why: "http_400", refused: true });
    expect(await refusal(400, 1.5)).toEqual({ ok: false, why: "http_400", refused: true });
    expect(await refusal(403)).toEqual({ ok: false, why: "http_403", refused: true });
    expect(await refusal(401, 0)).toEqual({ ok: false, why: "unauthorized", refused: true });
    expect(await said({ status: 403, json: "<html>blocked</html>" })).toEqual({
      ok: false,
      why: "http_403",
      refused: true,
    });
  });

  it("does not say that nothing was done where Discord did not say so", async () => {
    const said = async (answer: Answer) => {
      const at = fakeHost([answer]);
      return discordClient(at.host, TOKEN).send(CHANNEL, { content: "hello" }, { until: until() });
    };
    expect(await said({ status: 502, json: undefined })).toEqual({
      ok: false,
      why: "unavailable",
      refused: false,
    });
    expect(await said({ status: 302, json: undefined })).toEqual({
      ok: false,
      why: "http_302",
      refused: false,
    });
    expect(await said({ fails: true })).toEqual({ ok: false, why: "failed", refused: false });
    expect(await said({ status: 200, json: { id: "soon" } })).toEqual({
      ok: false,
      why: "unreadable",
      refused: false,
    });
    expect(await said({ status: 200, json: undefined })).toEqual({
      ok: false,
      why: "unreadable",
      refused: false,
    });
  });

  it("ends with the signal, by the word it was ended with", async () => {
    const at = fakeHost([{ silent: true }, { silent: true }]);
    const client = discordClient(at.host, TOKEN);
    const stopped = new AbortController();
    const asking = client.me({ until: stopped.signal });
    stopped.abort("stopped");
    expect(await asking).toEqual({ ok: false, why: "stopped", refused: false });
    const late = new AbortController();
    const waiting = client.me({ until: late.signal });
    late.abort();
    expect(await waiting).toEqual({ ok: false, why: "no_answer", refused: false });
    // One that has ended already asks nothing, and says that nothing was asked.
    expect(await client.me({ until: AbortSignal.abort("too_many_waiting") })).toEqual({
      ok: false,
      why: "too_many_waiting",
      refused: false,
      unasked: true,
    });
    expect(at.asked).toHaveLength(2);
  });

  it("asks nothing more with a token Discord refused, and tells whoever made the calls once", async () => {
    const at = fakeHost([
      { status: 401, json: { message: "401: Unauthorized", code: 0 } },
      { status: 204 },
    ]);
    let told = 0;
    const client = discordClient(at.host, TOKEN, {
      unauthorized: () => {
        told += 1;
        throw new Error("no");
      },
    });
    const refused = { ok: false, why: "unauthorized", refused: true };
    expect(await client.me({ until: until() })).toEqual(refused);
    // Every such answer counts against the bot: none is asked for again, on any route.
    expect(await client.me({ until: until() })).toEqual(refused);
    expect(await client.typing(CHANNEL, { until: until(), patience: 5000 })).toEqual(refused);
    expect(at.asked).toHaveLength(1);
    expect(told).toBe(1);
    // Another client, of another token say, asks as before.
    expect(await discordClient(at.host, TOKEN).typing(CHANNEL, { until: until() })).toEqual({
      ok: true,
    });
  });

  it("tells whoever made the calls once, however many of them Discord refused at once", async () => {
    const refusal = { status: 401, json: { message: "401: Unauthorized", code: 0 } };
    const at = fakeHost([refusal, refusal, refusal]);
    let told = 0;
    const client = discordClient(at.host, TOKEN, {
      unauthorized: () => {
        told += 1;
      },
    });
    // Three calls on their way before the first is answered: each is asked, and each refused.
    const refused = { ok: false, why: "unauthorized", refused: true };
    expect(
      await Promise.all([
        client.me({ until: until() }),
        client.typing(CHANNEL, { until: until() }),
        client.channel(OTHER, { until: until() }),
      ]),
    ).toEqual([refused, refused, refused]);
    expect(at.asked).toHaveLength(3);
    expect(told).toBe(1);
  });

  it("takes a token for refused by the status of an answer alone, whatever Discord says with it", async () => {
    // Discord's own number for a token it refuses, on an answer that is no 401, is that call's
    // refusal: nothing is remembered of it, and nobody is told that the token is refused.
    const numbered = { message: "Unauthorized", code: 40001 };
    const at = fakeHost([{ status: 403, json: numbered }, { status: 204 }]);
    let told = 0;
    const client = discordClient(at.host, TOKEN, {
      unauthorized: () => {
        told += 1;
      },
    });
    expect(await client.typing(CHANNEL, { until: until() })).toEqual({
      ok: false,
      why: "discord_40001",
      refused: true,
    });
    expect(await client.typing(CHANNEL, { until: until() })).toEqual({ ok: true });
    expect(at.asked).toHaveLength(2);
    expect(told).toBe(0);
    // Nor is it the name of a limit, or of what a host that says no status hands over.
    const limited = fakeHost([{ status: 429, json: { ...numbered, retry_after: 2 } }]);
    expect(await discordClient(limited.host, TOKEN).typing(CHANNEL, { until: until() })).toEqual({
      ok: false,
      why: "ratelimited",
      refused: true,
      after: 2,
    });
    const unsaid = fakeHost([{ json: numbered }], { status: false });
    expect(await discordClient(unsaid.host, TOKEN).typing(CHANNEL, { until: until() })).toEqual({
      ok: false,
      why: "discord_40001",
      refused: true,
    });

    // A 401 is one with any body, and with none: remembered, and told once.
    for (const json of [
      { message: "401: Unauthorized", code: 0 },
      numbered,
      { message: "Missing Access", code: 50001 },
      { message: "You are being rate limited.", retry_after: 2, global: true },
      "<html>no</html>",
      undefined,
    ]) {
      const said = JSON.stringify(json);
      const refusing = fakeHost([{ status: 401, json }, { status: 204 }]);
      let heard = 0;
      const one = discordClient(refusing.host, TOKEN, {
        unauthorized: () => {
          heard += 1;
        },
      });
      const refused = { ok: false, why: "unauthorized", refused: true };
      expect(await one.me({ until: until() }), said).toEqual(refused);
      expect(await one.typing(CHANNEL, { until: until(), patience: 5000 }), said).toEqual(refused);
      expect(refusing.asked, said).toHaveLength(1);
      expect(heard, said).toBe(1);
    }
  });

  it("asks nothing more once it is ended, a call that waits a limit out among them", async () => {
    const at = fakeHost([{ status: 204 }]);
    const client = discordClient(at.host, TOKEN);
    client.end();
    const none = { ok: false, why: "no_token", refused: false, unasked: true };
    expect(await client.me({ until: until() })).toEqual(none);
    expect(await client.send(CHANNEL, { content: "hello" }, { until: until() })).toEqual(none);
    expect(at.asked).toHaveLength(0);

    // Ended while a call waits for a limit to be over: that call is not made either.
    const held = fakeHost([
      {
        status: 429,
        json: { message: "You are being rate limited.", retry_after: 2, global: false },
      },
      { status: 204 },
    ]);
    const wait = held.host.wait;
    const waiting = discordClient(
      {
        ...held.host,
        wait: async (ms, signal) => {
          waiting.end();
          await wait?.(ms, signal);
        },
      },
      TOKEN,
    );
    expect(await waiting.typing(CHANNEL, { until: until(), patience: 5000 })).toEqual(none);
    expect(held.asked).toHaveLength(1);
  });

  it("goes on answering a token Discord refused, and one that is none, as before once it is ended", async () => {
    const at = fakeHost([{ status: 401, json: { message: "401: Unauthorized", code: 0 } }]);
    const refused = discordClient(at.host, TOKEN);
    const answer = { ok: false, why: "unauthorized", refused: true };
    expect(await refused.me({ until: until() })).toEqual(answer);
    refused.end();
    expect(await refused.me({ until: until() })).toEqual(answer);
    expect(at.asked).toHaveLength(1);

    const none = fakeHost([]);
    const shapeless = discordClient(none.host, "two words");
    const before = await shapeless.me({ until: until() });
    expect(before).toMatchObject({ why: "not_a_token" });
    shapeless.end();
    expect(await shapeless.me({ until: until() })).toEqual(before);
    expect(none.asked).toHaveLength(0);
  });

  it("answers a request under way as it is ended with what Discord answered, done or not, and asks nothing after", async () => {
    for (const [status, json, answered] of [
      [200, { id: ACCOUNT }, { ok: true, id: ACCOUNT }],
      // Discord says that it refused: nothing was done, and the answer says so.
      [403, { message: "Missing Access", code: 50001 }, { why: "missing_access", refused: true }],
      // A failure of Discord's own: nothing says whether what was asked was done.
      [502, undefined, { ok: false, why: "unavailable", refused: false }],
    ] as const) {
      let answer: (() => void) | undefined;
      let asked = 0;
      const host: DiscordHost = {
        fetch: async () => {
          asked += 1;
          await new Promise<void>((resolve) => {
            answer = resolve;
          });
          return {
            status,
            headers: { get: () => null },
            json: async () => {
              if (json === undefined) {
                throw new SyntaxError("Unexpected end of JSON input");
              }
              return json;
            },
          };
        },
        wait: async () => undefined,
        now: () => 1_800_000_000_000,
      };
      const client = discordClient(host, TOKEN);
      const going = client.me({ until: until() });
      await Promise.resolve();
      expect(asked, String(status)).toBe(1);
      // The account keeps the token no more while Discord is still to answer.
      client.end();
      answer?.();
      const said = await going;
      expect(said, String(status)).toMatchObject(answered);
      // Never as a call that was not made: that would say that nothing was done.
      expect(said, String(status)).not.toHaveProperty("unasked");
      expect(await client.me({ until: until() }), String(status)).toEqual({
        ok: false,
        why: "no_token",
        refused: false,
        unasked: true,
      });
      expect(asked, String(status)).toBe(1);
    }
  });

  it("reads an answer with no status by its shape, as a host that says none hands it over", async () => {
    const at = fakeHost(
      [
        { json: { code: 50001, message: "Missing Access" } },
        { json: { id: CHANNEL, type: 0, code: 50001, message: "a channel, not an error" } },
        { json: { message: "You are being rate limited.", retry_after: 2.5, global: false } },
      ],
      { status: false },
    );
    const client = discordClient(at.host, TOKEN);
    expect(await client.channel(CHANNEL, { until: until() })).toEqual({
      ok: false,
      why: "missing_access",
      refused: true,
    });
    expect(await client.channel(CHANNEL, { until: until() })).toMatchObject({ ok: true });
    expect(await client.channel(OTHER, { until: until() })).toEqual({
      ok: false,
      why: "ratelimited",
      refused: true,
      after: 3,
    });
  });

  it("says how far Discord's clock is ahead of the machine's by the latest answer that said its moment, whatever else it answered", async () => {
    const AT = 1_800_000_000_000;
    const sent = (ahead: number): Record<string, string> => ({
      date: new Date(AT + ahead).toUTCString(),
    });
    const at = fakeHost([
      { json: { id: CHANNEL, type: 0 } },
      { json: { id: CHANNEL, type: 0 }, headers: sent(120_000) },
      // A refusal says its moment as any answer does.
      { status: 404, json: { code: 10003, message: "Unknown Channel" }, headers: sent(-90_000) },
      // What reads as no moment of HTTP's, and one further from the machine's than a day, say nothing.
      { json: { id: CHANNEL, type: 0 }, headers: { date: "2027-01-15T08:00:00Z" } },
      { json: { id: CHANNEL, type: 0 }, headers: { date: "tomorrow" } },
      { json: { id: CHANNEL, type: 0 }, headers: { date: `${"9".repeat(4000)}` } },
      { json: { id: CHANNEL, type: 0 }, headers: sent(2 * 24 * 3_600_000) },
      { fails: true },
    ]);
    const client = discordClient(at.host, TOKEN);
    const said: (number | undefined)[] = [client.ahead()];
    for (let call = 0; call < 8; call += 1) {
      await client.channel(CHANNEL, { until: until() });
      said.push(client.ahead());
    }
    expect(said).toEqual([
      undefined,
      undefined,
      120_000,
      -90_000,
      -90_000,
      -90_000,
      -90_000,
      -90_000,
      -90_000,
    ]);
    // A host that hands over no headers says none.
    const bare = fakeHost([{ json: { id: CHANNEL, type: 0 } }], { status: false });
    const other = discordClient(bare.host, TOKEN);
    await other.channel(CHANNEL, { until: until() });
    expect(other.ahead()).toBeUndefined();
  });
});

describe("Discord's limit on requests", () => {
  const limited = (seconds: number, over: Record<string, unknown> = {}): Answer => ({
    status: 429,
    headers: { "retry-after": String(Math.ceil(seconds)) },
    json: { message: "You are being rate limited.", retry_after: seconds, global: false, ...over },
  });

  it("is answered with how long, where the caller does not wait", async () => {
    const at = fakeHost([limited(1.2)]);
    expect(await discordClient(at.host, TOKEN).typing(CHANNEL, { until: until() })).toEqual({
      ok: false,
      why: "ratelimited",
      refused: true,
      after: 2,
    });
    expect(at.waited).toEqual([]);
  });

  it("is waited out and the call made once more, where it ends within what the caller waits", async () => {
    const at = fakeHost([limited(1.2), { status: 204 }]);
    expect(
      await discordClient(at.host, TOKEN).typing(CHANNEL, { until: until(), patience: 5000 }),
    ).toEqual({ ok: true });
    expect(at.waited).toEqual([2000]);
    expect(at.asked).toHaveLength(2);
  });

  it("is waited out once: a second refusal is answered", async () => {
    const at = fakeHost([limited(1), limited(1), { status: 204 }]);
    expect(
      await discordClient(at.host, TOKEN).typing(CHANNEL, { until: until(), patience: 60_000 }),
    ).toEqual({ ok: false, why: "ratelimited", refused: true, after: 1 });
    expect(at.asked).toHaveLength(2);
  });

  it("is not waited out past what the caller waits", async () => {
    const at = fakeHost([limited(65)]);
    expect(
      await discordClient(at.host, TOKEN).typing(CHANNEL, { until: until(), patience: 5000 }),
    ).toEqual({ ok: false, why: "ratelimited", refused: true, after: 65 });
    expect(at.waited).toEqual([]);
  });

  it("says of a call that ended while it waited a limit out that the limit refused it, with nothing sent", async () => {
    const at = fakeHost([limited(10), { status: 204 }]);
    const ending = new AbortController();
    let clock = 0;
    const client = discordClient(
      {
        ...at.host,
        now: () => clock,
        // The caller gives up four seconds into the wait.
        wait: async () => {
          clock += 4000;
          ending.abort("stopped");
        },
      },
      TOKEN,
    );
    await client.typing(CHANNEL, { until: until() });
    expect(await client.typing(CHANNEL, { until: ending.signal, patience: 60_000 })).toEqual({
      ok: false,
      why: "ratelimited",
      refused: true,
      after: 6,
    });
    expect(at.asked).toHaveLength(1);
  });

  it("holds the route it was said of until it is over, and no other", async () => {
    const at = fakeHost([limited(30), { status: 204 }, { status: 204 }]);
    const client = discordClient(at.host, TOKEN);
    await client.typing(CHANNEL, { until: until() });
    // Asked again before that, Discord is not asked at all.
    expect(await client.typing(CHANNEL, { until: until() })).toEqual({
      ok: false,
      why: "ratelimited",
      refused: true,
      after: 30,
    });
    expect(at.asked).toHaveLength(1);
    expect(await client.typing(OTHER, { until: until() })).toEqual({ ok: true });
    at.pass(30_000);
    expect(await client.typing(CHANNEL, { until: until() })).toEqual({ ok: true });
    expect(at.asked).toHaveLength(3);
  });

  it("holds every call where Discord says the limit is of all of them", async () => {
    const at = fakeHost([limited(10, { global: true }), { status: 204 }]);
    const client = discordClient(at.host, TOKEN);
    await client.typing(CHANNEL, { until: until() });
    expect(await client.me({ until: until() })).toMatchObject({ why: "ratelimited", after: 10 });
    expect(at.asked).toHaveLength(1);
    const header = fakeHost([
      { status: 429, headers: { "retry-after": "4", "x-ratelimit-scope": "global" }, json: {} },
    ]);
    const other = discordClient(header.host, TOKEN);
    await other.typing(CHANNEL, { until: until() });
    expect(await other.channel(OTHER, { until: until() })).toMatchObject({ after: 4 });
    expect(header.asked).toHaveLength(1);
  });

  it("is kept to before Discord refuses: the last call a route takes holds the next", async () => {
    const at = fakeHost([
      {
        status: 200,
        headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset-after": "1.5" },
        json: { id: MESSAGE },
      },
      { status: 200, json: { id: MESSAGE } },
    ]);
    const client = discordClient(at.host, TOKEN);
    expect(await client.send(CHANNEL, { content: "one" }, { until: until() })).toMatchObject({
      ok: true,
    });
    expect(
      await client.send(CHANNEL, { content: "two" }, { until: until(), patience: 5000 }),
    ).toMatchObject({ ok: true });
    expect(at.waited).toEqual([1500]);
    // A read of the same channel is another route.
    expect(at.asked).toHaveLength(2);
  });

  it("is said by the source's name for the number Discord gives it, with how long, and waited out the same", async () => {
    const slow = (seconds: number): Answer =>
      limited(seconds, { code: 20016, message: "This action cannot be performed due to slowmode" });
    const at = fakeHost([slow(12), { status: 200, json: { id: MESSAGE } }]);
    const client = discordClient(at.host, TOKEN);
    const refused = { ok: false, why: "slowmode", refused: true, after: 12 };
    expect(await client.send(CHANNEL, { content: "one" }, { until: until() })).toEqual(refused);
    // Asked again before it is over, Discord is not asked, and the word is the same.
    expect(await client.send(CHANNEL, { content: "one" }, { until: until() })).toEqual(refused);
    expect(at.asked).toHaveLength(1);
    // Another channel is another route, and is not held.
    expect(await client.send(OTHER, { content: "one" }, { until: until() })).toMatchObject({
      ok: true,
    });
    // Within what the caller waits, it is waited out and asked once more.
    const waited = fakeHost([slow(2), { status: 200, json: { id: MESSAGE } }]);
    expect(
      await discordClient(waited.host, TOKEN).send(
        CHANNEL,
        { content: "one" },
        { until: until(), patience: 5000 },
      ),
    ).toMatchObject({ ok: true });
    expect(waited.waited).toEqual([2000]);
    // A number the source has no name for, and one that is none, is a limit as any other.
    for (const code of [0, 99_999, "20016", -20016, 2.5, null]) {
      const other = fakeHost([limited(3, { code })]);
      expect(
        await discordClient(other.host, TOKEN).typing(CHANNEL, { until: until() }),
        String(code),
      ).toEqual({ ok: false, why: "ratelimited", refused: true, after: 3 });
    }
    // Opening direct conversations too fast, and a channel written in too fast, likewise.
    const direct = fakeHost([limited(600, { code: 40003 }), limited(5, { code: 20028 })]);
    const calls = discordClient(direct.host, TOKEN);
    expect(await calls.direct(ACCOUNT, { until: until() })).toEqual({
      ok: false,
      why: "direct_conversations_too_fast",
      refused: true,
      after: 600,
    });
    expect(await calls.typing(CHANNEL, { until: until() })).toEqual({
      ok: false,
      why: "write_limit",
      refused: true,
      after: 5,
    });
  });

  it("holds every route where a refusal for a limit is none of Discord's own answers", async () => {
    // No body of Discord's shape and no header that says whose limit it is: of no one route.
    const at = fakeHost([{ status: 429, json: undefined }, { status: 204 }]);
    const client = discordClient(at.host, TOKEN);
    const minute = { ok: false, why: "ratelimited", refused: true, after: 60 };
    expect(await client.typing(CHANNEL, { until: until() })).toEqual(minute);
    expect(await client.me({ until: until() })).toEqual(minute);
    expect(await client.typing(OTHER, { until: until() })).toEqual(minute);
    expect(at.asked).toHaveLength(1);
    at.pass(60_000);
    expect(await client.me({ until: until() })).toMatchObject({ ok: false, why: "unreadable" });
    // For the wait it names, where it names one, an hour at the most.
    for (const [named, after] of [
      ["120", 120],
      ["99999", 3600],
    ] as const) {
      const other = fakeHost([
        { status: 429, headers: { "retry-after": named }, json: "<html>blocked</html>" },
      ]);
      const calls = discordClient(other.host, TOKEN);
      await calls.typing(CHANNEL, { until: until() });
      expect(await calls.channel(OTHER, { until: until() }), named).toMatchObject({ after });
      expect(other.asked, named).toHaveLength(1);
    }
    // What Discord answers an address it shuts out for a while, as far as is known of it: words
    // and the number 0 it writes where it has none to give, a wait in a header, and nothing
    // that says how long in the body or whose limit it is. Of no one route either.
    for (const [named, after] of [
      ["300", 300],
      ["99999", 3600],
      [undefined, 60],
    ] as const) {
      const shut = fakeHost([
        {
          status: 429,
          ...(named === undefined ? {} : { headers: { "retry-after": named } }),
          json: { message: "You are being blocked from accessing our API temporarily.", code: 0 },
        },
      ]);
      const calls = discordClient(shut.host, TOKEN);
      const held = { ok: false, why: "ratelimited", refused: true, after };
      expect(await calls.typing(CHANNEL, { until: until() }), String(named)).toEqual(held);
      expect(await calls.me({ until: until() }), String(named)).toEqual(held);
      expect(await calls.typing(OTHER, { until: until() }), String(named)).toEqual(held);
      expect(shut.asked, String(named)).toHaveLength(1);
    }
    // A number that is none says no more than no number does.
    for (const code of [null, "20016", -1, 2.5]) {
      const none = fakeHost([{ status: 429, json: { message: "no", code } }]);
      const calls = discordClient(none.host, TOKEN);
      await calls.typing(CHANNEL, { until: until() });
      expect(await calls.me({ until: until() }), String(code)).toMatchObject({ after: 60 });
      expect(none.asked, String(code)).toHaveLength(1);
    }
    // An answer of Discord's own that names no number is a route's, for a second, as before:
    // one that says whose limit it is, one that says how long in what does not read, and one
    // with a number Discord gives a limit of its own, which stays the route's.
    for (const own of [
      { status: 429, headers: { "x-ratelimit-scope": "user" }, json: undefined },
      { status: 429, json: { message: "You are being rate limited.", retry_after: "soon" } },
      { status: 429, json: { code: 20016 } },
    ] as const) {
      const route = fakeHost([own, { status: 204 }]);
      const calls = discordClient(route.host, TOKEN);
      expect(await calls.typing(CHANNEL, { until: until() })).toMatchObject({ after: 1 });
      expect(await calls.typing(OTHER, { until: until() })).toEqual({ ok: true });
    }
  });

  it("lets go of what is over, then of the hold that ends soonest, where it holds more routes than it remembers", async () => {
    const channel = (at: number): string => String(100_000_000_000_000_000n + BigInt(at));
    // Five hundred routes held, each a second longer than the one before, and one more.
    const at = fakeHost([
      ...Array.from({ length: 501 }, (_, index) => limited(100 + index)),
      { status: 204 },
      { status: 204 },
    ]);
    const client = discordClient(at.host, TOKEN);
    for (let index = 0; index <= 500; index += 1) {
      await client.typing(channel(index), { until: until() });
    }
    expect(at.asked).toHaveLength(501);
    // Every hold but the one that ends soonest stands: Discord is asked into none of them.
    for (const index of [1, 2, 250, 499, 500]) {
      expect(await client.typing(channel(index), { until: until() }), String(index)).toMatchObject({
        why: "ratelimited",
      });
    }
    expect(at.asked).toHaveLength(501);
    expect(await client.typing(channel(0), { until: until() })).toEqual({ ok: true });
    expect(at.asked).toHaveLength(502);
    // What is over makes the room where there is any: no hold that stands is let go for it.
    at.pass(105_000);
    await client.typing(channel(600), { until: until() });
    expect(at.asked).toHaveLength(503);
    for (const index of [6, 250, 500]) {
      expect(await client.typing(channel(index), { until: until() }), String(index)).toMatchObject({
        why: "ratelimited",
      });
    }
    expect(at.asked).toHaveLength(503);
  });

  it("is held to an hour, whatever a header says, and to a second where it says no number", async () => {
    const at = fakeHost([limited(1e9)]);
    expect(await discordClient(at.host, TOKEN).typing(CHANNEL, { until: until() })).toMatchObject({
      after: 3600,
    });
    const unsaid = fakeHost([
      { status: 429, headers: { "retry-after": "soon" }, json: { retry_after: "later" } },
    ]);
    expect(
      await discordClient(unsaid.host, TOKEN).typing(CHANNEL, { until: until() }),
    ).toMatchObject({ after: 1 });
  });
});

describe("sending at Discord", () => {
  it("says in so many words whom the words call, and answers the message made", async () => {
    const at = fakeHost([{ json: { id: MESSAGE, content: "hello" } }]);
    const answer = await discordClient(at.host, TOKEN).send(
      CHANNEL,
      { content: "hello", replyTo: OTHER, nonce: "n-1" },
      { until: until() },
    );
    expect(answer).toEqual({ ok: true, id: MESSAGE, message: { id: MESSAGE, content: "hello" } });
    expect(at.asked[0]?.method).toBe("POST");
    expect(at.asked[0]?.headers["content-type"]).toBe("application/json; charset=utf-8");
    expect(at.asked[0]?.body).toEqual({
      content: "hello",
      allowed_mentions: { parse: ["users", "roles", "everyone"], replied_user: true },
      // A reply whose message is gone is refused, and never a message of the channel instead.
      message_reference: { message_id: OTHER, fail_if_not_exists: true },
      nonce: "n-1",
      enforce_nonce: true,
    });
  });

  it("names what Discord took for empty, a forum's tag and a name its moderation refused apart from the source's own refusals", async () => {
    const at = fakeHost([
      { status: 400, json: { code: 50006, message: "Cannot send an empty message" } },
      { status: 400, json: { code: 40067, message: "A tag is required" } },
      { status: 400, json: { code: 200001, message: "Title was blocked" } },
      { status: 400, json: { code: 160007, message: "Maximum number reached" } },
    ]);
    const client = discordClient(at.host, TOKEN);
    const ask = { until: until() };
    // Words Discord strips to nothing are not "no words on standard input".
    expect(await client.send(CHANNEL, { content: "\u200b" }, ask)).toEqual({
      ok: false,
      why: "empty_message",
      refused: true,
    });
    expect(await client.post(CHANNEL, { name: "a", content: "b" }, ask)).toMatchObject({
      why: "tag_required",
    });
    expect(await client.thread(CHANNEL, { name: "a", private: false }, ask)).toMatchObject({
      why: "blocked_name",
    });
    expect(await client.thread(CHANNEL, { name: "a", private: false }, ask)).toMatchObject({
      why: "too_many_threads",
    });
  });

  it("leaves whoever it answers uncalled where told to", async () => {
    const at = fakeHost([{ json: { id: MESSAGE } }]);
    await discordClient(at.host, TOKEN).send(
      CHANNEL,
      { content: "hello", replyTo: OTHER, ping: false, flags: 4 },
      { until: until() },
    );
    expect(at.asked[0]?.body).toMatchObject({
      allowed_mentions: { replied_user: false },
      flags: 4,
    });
  });

  it("asks nothing for what Discord would refuse", async () => {
    const at = fakeHost([]);
    const client = discordClient(at.host, TOKEN);
    const ask = { until: until() };
    expect(await client.send(CHANNEL, { content: " \n " }, ask)).toMatchObject({
      why: "no_words",
    });
    expect(await client.send(CHANNEL, { content: "a".repeat(2001) }, ask)).toMatchObject({
      why: "too_long",
    });
    expect(await client.send(CHANNEL, { content: "a", nonce: "one two" }, ask)).toMatchObject({
      why: "not_a_nonce",
    });
    expect(await client.send(CHANNEL, { content: "a", nonce: "n".repeat(26) }, ask)).toMatchObject({
      why: "not_a_nonce",
    });
    expect(await client.thread(CHANNEL, { name: " \n ", private: false }, ask)).toMatchObject({
      why: "no_name",
    });
    expect(await client.post(CHANNEL, { name: "a", content: "" }, ask)).toMatchObject({
      why: "no_words",
    });
    expect(at.asked).toEqual([]);
  });

  it("begins a thread under a message, one of a channel, a private one, and a post of a forum", async () => {
    const thread = { id: MESSAGE, type: 11, guild_id: SERVER, parent_id: CHANNEL };
    const at = fakeHost([
      { status: 201, json: thread },
      { status: 201, json: { ...thread, id: OTHER } },
      { status: 201, json: { ...thread, id: OTHER, type: 12 } },
      { status: 201, json: { ...thread, id: OTHER, message: { id: OTHER } } },
    ]);
    const client = discordClient(at.host, TOKEN);
    const ask = { until: until() };
    expect(
      await client.threadFrom(
        CHANNEL,
        MESSAGE,
        { name: "  the\nrelease  ", archiveAfter: 1440 },
        ask,
      ),
    ).toMatchObject({ ok: true, channel: { id: MESSAGE, parent: CHANNEL } });
    expect(at.asked[0]?.url).toBe(
      `https://discord.com/api/v10/channels/${CHANNEL}/messages/${MESSAGE}/threads`,
    );
    expect(at.asked[0]?.body).toEqual({ name: "the release", auto_archive_duration: 1440 });

    await client.thread(CHANNEL, { name: "n".repeat(300), private: false, invitable: false }, ask);
    expect(at.asked[1]?.url).toBe(`https://discord.com/api/v10/channels/${CHANNEL}/threads`);
    expect(at.asked[1]?.body).toEqual({ name: "n".repeat(100), type: 11 });

    await client.thread(CHANNEL, { name: "between us", private: true, invitable: false }, ask);
    expect(at.asked[2]?.body).toEqual({ name: "between us", type: 12, invitable: false });

    expect(
      await client.post(CHANNEL, { name: "a question", content: "what now?" }, ask),
    ).toMatchObject({ ok: true, channel: { id: OTHER }, message: OTHER });
    expect(at.asked[3]?.body).toEqual({
      name: "a question",
      message: {
        content: "what now?",
        allowed_mentions: { parse: ["users", "roles", "everyone"] },
      },
    });
  });

  it("opens a thread of an announcement channel as the kind such a channel's threads have", async () => {
    const at = fakeHost([
      { status: 201, json: { id: OTHER, type: 10, guild_id: SERVER, parent_id: CHANNEL } },
      { status: 201, json: { id: OTHER, type: 12, guild_id: SERVER, parent_id: CHANNEL } },
    ]);
    const client = discordClient(at.host, TOKEN);
    const ask = { until: until() };
    await client.thread(CHANNEL, { name: "the release", private: false, announcement: true }, ask);
    expect(at.asked[0]?.body).toEqual({ name: "the release", type: 10 });
    // A private one is a private one wherever it is asked for: the source asks for none there.
    await client.thread(CHANNEL, { name: "between us", private: true, announcement: true }, ask);
    expect(at.asked[1]?.body).toEqual({ name: "between us", type: 12 });
  });

  it("joins and leaves a thread, adds an account, and shows itself typing", async () => {
    const at = fakeHost([{ status: 204 }, { status: 204 }, { status: 204 }, { status: 204 }]);
    const client = discordClient(at.host, TOKEN);
    const ask = { until: until() };
    expect(await client.join(CHANNEL, ask)).toEqual({ ok: true });
    expect(await client.leave(CHANNEL, ask)).toEqual({ ok: true });
    expect(await client.add(CHANNEL, ACCOUNT, ask)).toEqual({ ok: true });
    expect(await client.typing(CHANNEL, ask)).toEqual({ ok: true });
    expect(at.asked.map((one) => `${one.method} ${new URL(one.url).pathname}`)).toEqual([
      `PUT /api/v10/channels/${CHANNEL}/thread-members/@me`,
      `DELETE /api/v10/channels/${CHANNEL}/thread-members/@me`,
      `PUT /api/v10/channels/${CHANNEL}/thread-members/${ACCOUNT}`,
      `POST /api/v10/channels/${CHANNEL}/typing`,
    ]);
    expect(at.asked.every((one) => one.body === undefined)).toBe(true);
  });
});

describe("what the source asks of the bot and its servers", () => {
  it("reads the gateway's address and how many sessions may still begin", async () => {
    const at = fakeHost([
      {
        json: {
          url: "wss://gateway.discord.gg/",
          shards: 1,
          session_start_limit: {
            total: 1000,
            remaining: 998,
            reset_after: 14_400_000,
            max_concurrency: 1,
          },
        },
      },
      { json: { url: "wss://gateway.discord.gg/", session_start_limit: "plenty" } },
      { json: { url: 7 } },
    ]);
    const client = discordClient(at.host, TOKEN);
    expect(await client.gateway({ until: until() })).toEqual({
      ok: true,
      url: "wss://gateway.discord.gg/",
      remaining: 998,
      total: 1000,
      resetAfter: 14_400_000,
    });
    expect(await client.gateway({ until: until() })).toEqual({
      ok: true,
      url: "wss://gateway.discord.gg/",
      remaining: undefined,
      total: undefined,
      resetAfter: undefined,
    });
    expect(await client.gateway({ until: until() })).toMatchObject({ why: "unreadable" });
  });

  it("reads the bot's own account, a direct conversation and the threads of a server", async () => {
    const at = fakeHost([
      { json: { id: ACCOUNT, bot: true, username: "nova" } },
      { json: { id: CHANNEL, type: 1, recipients: [{ id: OTHER }] } },
      {
        json: {
          threads: [{ id: MESSAGE, type: 11, parent_id: CHANNEL }, { id: "none" }, null],
          members: [{ id: MESSAGE, user_id: ACCOUNT }, { id: 3 }],
        },
      },
      { json: { threads: "many" } },
    ]);
    const client = discordClient(at.host, TOKEN);
    const ask = { until: until() };
    expect(await client.me(ask)).toEqual({ ok: true, id: ACCOUNT });
    expect(await client.direct(OTHER, ask)).toMatchObject({
      ok: true,
      channel: { id: CHANNEL, type: 1, recipients: [OTHER] },
    });
    expect(at.asked[1]?.body).toEqual({ recipient_id: OTHER });
    const threads = await client.threads(SERVER, ask);
    expect(threads).toMatchObject({ ok: true, joined: [MESSAGE] });
    expect(threads.ok && threads.threads.map((one) => one.id)).toEqual([MESSAGE]);
    expect(await client.threads(SERVER, ask)).toMatchObject({ why: "unreadable" });
  });

  it("reads the servers the bot is in by their ids, and nothing else of them", async () => {
    const at = fakeHost([
      { json: [{ id: SERVER, name: "a name\nof anyone's" }, { id: "none" }, null, { id: OTHER }] },
      { json: { id: SERVER } },
    ]);
    const client = discordClient(at.host, TOKEN);
    expect(await client.servers({ until: until() })).toEqual({
      ok: true,
      servers: [SERVER, OTHER],
    });
    expect(at.asked[0]).toMatchObject({
      method: "GET",
      url: "https://discord.com/api/v10/users/@me/guilds",
    });
    expect(await client.servers({ until: until() })).toMatchObject({ why: "unreadable" });
  });
});
