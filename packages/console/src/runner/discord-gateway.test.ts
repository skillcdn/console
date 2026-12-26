import { describe, expect, it } from "vitest";
import { MAX_RUNNER_LINE_LENGTH } from "../limits.js";
import {
  DISCORD_INTENTS,
  DISCORD_REFUSED_WAIT_MS,
  type DiscordGatewayOptions,
  discordClientOf,
  discordConnectionOf,
  discordGateway,
} from "./discord-gateway.js";
import { discordClient } from "./discord-rest.js";
import {
  APP,
  BOT,
  dispatch,
  fakeDiscord,
  GATEWAY,
  hello,
  RESUME,
  ready,
  SERVER,
  TOKEN,
} from "./testing/discord.js";

// Discord's side of every connection here is the test's own: frames as its documentation
// describes them, and frames it would never send. Nothing connects anywhere.

const AT_FIRST = "wss://gateway.discord.gg/?v=10&encoding=json";
const TO_RESUME = `${RESUME}/?v=10&encoding=json`;

function begin(
  over: Parameters<typeof fakeDiscord>[0] = {},
  options: Partial<DiscordGatewayOptions> = {},
  token = TOKEN,
) {
  const machine = fakeDiscord(over);
  const stop = new AbortController();
  const events: [string, unknown][] = [];
  const told: string[] = [];
  const ended = discordGateway(machine.host, token, {
    client: discordClient(machine.host, token),
    signal: stop.signal,
    random: () => 0.5,
    ready: (bot) => told.push(`ready ${bot.user} ${bot.application}`),
    resumed: () => told.push("resumed"),
    event: (name, data) => events.push([name, data]),
    ...options,
  });
  return { ...machine, stop, events, told, ended };
}

/** A machine whose first session stands. */
async function standing(
  over: Parameters<typeof fakeDiscord>[0] = {},
  options: Partial<DiscordGatewayOptions> = {},
) {
  const t = begin(over, options);
  await t.settle();
  t.socket().say(hello());
  t.socket().say(ready());
  await t.settle();
  return t;
}

const ops = (frames: readonly Record<string, unknown>[]): unknown[] =>
  frames.map((frame) => frame.op);

describe("discordGateway: a session begun", () => {
  it("asks Discord where, and says who it is once Discord has greeted it", async () => {
    const t = begin();
    await t.settle();
    expect(t.asked).toHaveLength(1);
    expect(t.asked[0]).toMatchObject({ method: "GET", path: "/gateway/bot" });
    expect(t.sockets).toHaveLength(1);
    expect(t.socket().url).toBe(AT_FIRST);
    expect(t.socket().sent).toEqual([]);

    t.socket().say(hello());
    await t.settle();
    expect(t.socket().sent).toEqual([
      {
        op: 2,
        d: {
          token: TOKEN,
          intents: 37377,
          properties: { os: "other", browser: "skillcdn-console", device: "skillcdn-console" },
        },
      },
    ]);
    expect(DISCORD_INTENTS).toBe(37377);
    expect(t.told).toEqual([]);
    expect(discordConnectionOf(t.kept)).toBeUndefined();

    t.socket().say(ready());
    await t.settle();
    expect(t.told).toEqual([`ready ${BOT} ${APP}`]);
    expect(t.stood.at(-1)).toBe("connected");
    expect(t.log).toEqual(["the discord wake source is connected"]);
    expect(discordConnectionOf(t.kept)).toMatchObject({ user: BOT, application: APP });
    t.stop.abort();
    expect(await t.ended).toBe("stopped");
  });

  it("begins with the presence it is given", async () => {
    const t = begin({}, { presence: () => ({ status: "online", state: "on a task" }) });
    await t.settle();
    t.socket().say(hello());
    await t.settle();
    expect(t.socket().sent[0]).toHaveProperty("d.presence", {
      since: null,
      activities: [{ type: 4, name: "Custom Status", state: "on a task" }],
      status: "online",
      afk: false,
    });
    t.stop.abort();
    await t.ended;
  });

  it("keeps the token out of every line and of what the account's page says", async () => {
    const t = await standing();
    t.socket().say(dispatch("MESSAGE_CREATE", { content: TOKEN }, 2));
    t.socket().end(4004, `the token ${TOKEN} is refused`);
    await t.pass(DISCORD_REFUSED_WAIT_MS);
    await t.ended;
    expect(t.log.join("\n")).not.toContain(TOKEN);
    expect(t.stood.join("\n")).not.toContain(TOKEN);
    expect([...t.kept.values()].join("\n")).not.toContain(TOKEN);
    expect(t.sockets.map((socket) => socket.url).join("\n")).not.toContain(TOKEN);
    expect(t.asked.map((one) => one.path).join("\n")).not.toContain(TOKEN);
  });

  it("opens no address that is not the gateway's own", async () => {
    for (const gateway of [
      "wss://discord.gg.example.com/",
      "ws://gateway.discord.gg/",
      "wss://someone:word@gateway.discord.gg/",
      "https://gateway.discord.gg/",
      "wss://notdiscord.gg/",
      "not an address",
      "",
    ]) {
      const t = begin({ gateway });
      await t.settle();
      expect(t.sockets, gateway).toHaveLength(0);
      expect(t.stood.at(-1), gateway).toBe(
        "waiting: Discord named an address that is not its gateway's",
      );
      t.stop.abort();
      expect(await t.ended).toBe("stopped");
    }
  });

  it("asks at the address Discord named, with the version and the encoding its own", async () => {
    const t = begin({ gateway: "wss://gateway.discord.gg/?v=6&encoding=etf&compress=zlib-stream" });
    await t.settle();
    expect(t.socket().url).toBe(AT_FIRST);
    t.stop.abort();
    await t.ended;
  });

  it("begins no session where few are left to begin, and says how many", async () => {
    const t = begin({ sessions: { remaining: 20, total: 1000, resetAfter: 2 * 60 * 60_000 } });
    await t.settle();
    expect(t.sockets).toHaveLength(0);
    expect(t.log).toEqual([
      "the discord wake source begins no session: 20 of 1000 are left to begin before Discord takes the bot's token away; it waits for the count to be given back",
    ]);
    expect(t.stood.at(-1)).toBe(
      "waiting: 20 of 1000 sessions are left to begin at Discord: it waits for the count to be given back",
    );
    // An hour at the most at a time, then it asks again.
    await t.pass(60 * 60_000 - 1);
    expect(t.asked).toHaveLength(1);
    await t.pass(1);
    expect(t.asked).toHaveLength(2);
    expect(t.sockets).toHaveLength(0);
    t.stop.abort();
    expect(await t.ended).toBe("stopped");
  });

  it("begins one where one more than that is left", async () => {
    const t = begin({ sessions: { remaining: 21 } });
    await t.settle();
    expect(t.sockets).toHaveLength(1);
    t.stop.abort();
    await t.ended;
  });

  it("waits and asks again where Discord does not say where to connect", async () => {
    let calls = 0;
    const t = begin({
      rest: () => {
        calls += 1;
        return calls === 1 ? { status: 503, json: { message: "upstream" } } : undefined;
      },
    });
    await t.settle();
    expect(t.sockets).toHaveLength(0);
    expect(t.stood.at(-1)).toBe("waiting: Discord does not say where to connect (unavailable)");
    expect(t.reasons.at(-1)).toBe("unreachable");
    await t.pass(10_000);
    expect(t.sockets).toHaveLength(1);
    t.stop.abort();
    await t.ended;
  });

  it("waits a limit on its question out, as long as Discord says", async () => {
    let calls = 0;
    const t = begin({
      rest: () => {
        calls += 1;
        return calls === 1
          ? { status: 429, json: { message: "slow down", retry_after: 2.5, global: false } }
          : undefined;
      },
    });
    await t.settle();
    expect(t.sockets).toHaveLength(0);
    await t.pass(2500);
    expect(t.asked).toHaveLength(2);
    expect(t.sockets).toHaveLength(1);
    t.stop.abort();
    await t.ended;
  });

  it("ends, said on the account's page, where Discord refuses the token over HTTP", async () => {
    const t = begin({ rest: () => ({ status: 401, json: { message: "401", code: 0 } }) });
    await t.settle();
    expect(t.sockets).toHaveLength(0);
    expect(t.stood.at(-1)).toBe("waiting: Discord refuses the token kept as discord.bot_token");
    expect(t.log).toEqual([
      "the discord wake source is refused by Discord (authentication_failed); it looks again in a while",
    ]);
    await t.pass(DISCORD_REFUSED_WAIT_MS);
    expect(await t.ended).toBe("authentication_failed");
    expect(t.asked).toHaveLength(1);
  });

  it("asks Discord nothing with what is no token", async () => {
    const t = begin({}, {}, "a token\nwith a line");
    await t.settle();
    expect(t.asked).toHaveLength(0);
    expect(t.sockets).toHaveLength(0);
    expect(t.stood.at(-1)).toBe("waiting: what is kept as discord.bot_token is no token");
    expect(t.reasons.at(-1)).toBe("not_a_token");
    await t.pass(DISCORD_REFUSED_WAIT_MS);
    expect(await t.ended).toBe("not_a_token");
  });

  it("puts what is no token into no frame, whichever token its calls are made with", async () => {
    for (const token of ["a token\nwith a line", "", "two words", "a".repeat(301)]) {
      const machine = fakeDiscord();
      const stop = new AbortController();
      const ended = discordGateway(machine.host, token, {
        client: discordClient(machine.host, TOKEN),
        signal: stop.signal,
        event: () => {},
      });
      await machine.settle();
      expect(machine.asked).toHaveLength(0);
      expect(machine.sockets).toHaveLength(0);
      expect(machine.stood.at(-1)).toBe("waiting: what is kept as discord.bot_token is no token");
      await machine.pass(DISCORD_REFUSED_WAIT_MS);
      expect(await ended).toBe("not_a_token");
    }
  });

  it("asks again after its own wait at the least, where Discord names a shorter one", async () => {
    const t = begin({
      rest: () => ({ status: 429, json: { message: "slow down", retry_after: 0.01 } }),
    });
    // The limit is waited out once within the call, and the second refusal is answered.
    await t.pass(10);
    expect(t.asked).toHaveLength(2);
    expect(t.stood.at(-1)).toBe("waiting: Discord does not say where to connect (ratelimited)");
    // Ten seconds, not the hundredth of one Discord named.
    await t.pass(9999);
    expect(t.asked).toHaveLength(2);
    await t.pass(1);
    expect(t.asked).toHaveLength(3);
    await t.pass(10);
    expect(t.asked).toHaveLength(4);
    // Then twice as long.
    await t.pass(19_999);
    expect(t.asked).toHaveLength(4);
    await t.pass(1);
    expect(t.asked).toHaveLength(5);
    expect(t.sockets).toHaveLength(0);
    t.stop.abort();
    expect(await t.ended).toBe("stopped");
  });

  it("waits as long as Discord says where that is longer than its own wait", async () => {
    let calls = 0;
    const t = begin({
      rest: () => {
        calls += 1;
        return calls === 1 ? { status: 429, json: { retry_after: 120, global: true } } : undefined;
      },
    });
    await t.settle();
    await t.pass(119_999);
    expect(t.asked).toHaveLength(1);
    expect(t.sockets).toHaveLength(0);
    await t.pass(1);
    expect(t.asked).toHaveLength(2);
    expect(t.sockets).toHaveLength(1);
    t.stop.abort();
    await t.ended;
  });

  it("gives the question for the address up after half a minute, and asks again", async () => {
    let calls = 0;
    const t = begin({
      rest: () => {
        calls += 1;
        return calls === 1 ? { silent: true } : undefined;
      },
    });
    await t.pass(29_999);
    expect(t.asked).toHaveLength(1);
    expect(t.stood).toEqual([]);
    await t.pass(1);
    expect(t.stood.at(-1)).toBe("waiting: Discord does not say where to connect (no_answer)");
    await t.pass(10_000);
    expect(t.asked).toHaveLength(2);
    expect(t.sockets).toHaveLength(1);
    t.stop.abort();
    expect(await t.ended).toBe("stopped");
  });

  it("waits before it begins a session where Discord does not say how many are left", async () => {
    for (const limit of [
      undefined,
      null,
      "999",
      {},
      { total: 1000 },
      { remaining: "999" },
      { remaining: -1 },
      { remaining: 2.5 },
      { remaining: null },
    ]) {
      const said = JSON.stringify(limit);
      const t = begin({
        rest: (asked) =>
          asked.path === "/gateway/bot"
            ? { json: { url: GATEWAY, shards: 1, session_start_limit: limit } }
            : undefined,
      });
      await t.settle();
      expect(t.sockets, said).toHaveLength(0);
      expect(t.log, said).toEqual([
        "the discord wake source is not told how many sessions are left to begin at Discord; it waits before it begins one",
      ]);
      expect(t.stood.at(-1), said).toBe(
        "waiting: Discord does not say how many sessions are left to begin: it waits before it begins one",
      );
      await t.pass(5 * 60_000 - 1);
      expect(t.sockets, said).toHaveLength(0);
      await t.pass(1);
      expect(t.sockets, said).toHaveLength(1);
      // Asked once: the wait is before the session, not before another question.
      expect(t.asked, said).toHaveLength(1);
      t.stop.abort();
      expect(await t.ended).toBe("stopped");
    }
  });

  it("begins no more than twenty sessions within an hour, whatever Discord says is left", async () => {
    const t = begin();
    await t.settle();
    const first = t.now();
    for (let session = 1; session <= 20; session += 1) {
      expect(t.sockets, String(session)).toHaveLength(session);
      t.socket().say(hello());
      t.socket().say(ready(1, { session_id: `session-${session}` }));
      // Each holds for longer than a minute, so that nothing says they end at once.
      await t.pass(61_000);
      t.socket().say({ op: 9, d: false });
      await t.pass(3000);
    }
    await t.settle();
    expect(t.sockets).toHaveLength(20);
    expect(t.log.at(-1)).toBe(
      "the discord wake source begins no session: it began 20 within the hour; it waits before it begins another",
    );
    expect(t.stood.at(-1)).toBe(
      "waiting: 20 sessions were begun at Discord within the hour: it waits before it begins another",
    );
    // Until the first of them is an hour old.
    await t.pass(first + 60 * 60_000 - t.now() - 1);
    expect(t.sockets).toHaveLength(20);
    await t.pass(1);
    expect(t.sockets).toHaveLength(21);
    t.stop.abort();
    expect(await t.ended).toBe("stopped");
  });

  it("counts a session begun by a clock that was ahead from the moment the clock was set right", async () => {
    const t = begin();
    await t.settle();
    for (let session = 1; session <= 20; session += 1) {
      t.socket().say(hello());
      t.socket().say(ready(1, { session_id: `session-${session}` }));
      await t.pass(61_000);
      if (session === 20) {
        // Set back by a day while the last of them stands.
        t.sleeps(-24 * 60 * 60_000);
      }
      t.socket().say({ op: 9, d: false });
      await t.pass(3000);
    }
    expect(t.sockets).toHaveLength(20);
    // An hour on, and not a day and an hour, none of the twenty was begun within the hour.
    await t.pass(60 * 60_000);
    expect(t.sockets).toHaveLength(21);
    t.stop.abort();
    await t.ended;
  });

  /** The source started on a machine, as the runner starts one again that ended. */
  const startedOn = (machine: ReturnType<typeof fakeDiscord>) => {
    const stop = new AbortController();
    const ended = discordGateway(machine.host, TOKEN, {
      client: discordClient(machine.host, TOKEN),
      signal: stop.signal,
      random: () => 0.5,
      event: () => {},
    });
    return { stop, ended };
  };

  it("begins two sessions five and a half seconds apart, also where the source was started again between them", async () => {
    const machine = fakeDiscord();
    const one = startedOn(machine);
    await machine.settle();
    machine.socket().say(hello());
    await machine.settle();
    one.stop.abort();
    await one.ended;
    const two = startedOn(machine);
    await machine.pass(5499);
    expect(machine.asked).toHaveLength(2);
    expect(machine.sockets).toHaveLength(1);
    await machine.pass(1);
    expect(machine.sockets).toHaveLength(2);
    two.stop.abort();
    expect(await two.ended).toBe("stopped");
  });

  it("counts the sessions begun across every time the source is started", async () => {
    const machine = fakeDiscord();
    const start = () => startedOn(machine);
    for (let session = 1; session <= 20; session += 1) {
      const run = start();
      await machine.settle();
      machine.socket().say(hello());
      await machine.settle();
      run.stop.abort();
      await run.ended;
      await machine.pass(6000);
    }
    expect(machine.sockets).toHaveLength(20);
    const run = start();
    await machine.settle();
    expect(machine.sockets).toHaveLength(20);
    expect(machine.stood.at(-1)).toBe(
      "waiting: 20 sessions were begun at Discord within the hour: it waits before it begins another",
    );
    run.stop.abort();
    expect(await run.ended).toBe("stopped");
    // What another account keeps is another count.
    const other = begin();
    await other.settle();
    expect(other.sockets).toHaveLength(1);
    other.stop.abort();
    await other.ended;
  });

  it("holds the calls it listens with for whoever shows the status, for as long as it listens", async () => {
    const machine = fakeDiscord();
    const stop = new AbortController();
    const client = discordClient(machine.host, TOKEN);
    expect(discordClientOf(machine.kept)).toBeUndefined();
    const ended = discordGateway(machine.host, TOKEN, {
      client,
      signal: stop.signal,
      event: () => {},
    });
    expect(discordClientOf(machine.kept)).toBe(client);
    expect(discordClientOf(new Map())).toBeUndefined();
    await machine.settle();
    // From the moment the listening is ended, nobody finds its calls: not while it winds up.
    stop.abort();
    expect(discordClientOf(machine.kept)).toBeUndefined();
    await ended;
    expect(discordClientOf(machine.kept)).toBeUndefined();

    // Ended before it began: none are found at any moment. And the calls of a listening that
    // began since are not taken away by the end of the one before.
    const none = discordGateway(machine.host, TOKEN, {
      client,
      signal: stop.signal,
      event: () => {},
    });
    expect(discordClientOf(machine.kept)).toBeUndefined();
    await none;
    const again = new AbortController();
    const other = discordClient(machine.host, TOKEN);
    const later = discordGateway(machine.host, TOKEN, {
      client: other,
      signal: again.signal,
      event: () => {},
    });
    expect(discordClientOf(machine.kept)).toBe(other);
    again.abort();
    await later;
  });
});

describe("discordGateway: the heartbeat", () => {
  it("beats after a part of the interval, then every interval, with the last number heard", async () => {
    const t = await standing();
    expect(ops(t.socket().sent)).toEqual([2]);
    await t.pass(22_499);
    expect(ops(t.socket().sent)).toEqual([2]);
    await t.pass(1);
    expect(t.socket().sent.at(-1)).toEqual({ op: 1, d: 1 });
    t.socket().say({ op: 11 });
    t.socket().say(dispatch("MESSAGE_CREATE", {}, 7));
    await t.pass(45_000);
    expect(t.socket().sent.at(-1)).toEqual({ op: 1, d: 7 });
    expect(ops(t.socket().sent)).toEqual([2, 1, 1]);
    t.stop.abort();
    await t.ended;
  });

  it("beats with nothing where no event was heard yet", async () => {
    const t = begin({}, { random: () => 0 });
    await t.settle();
    t.socket().say(hello());
    await t.pass(0);
    expect(t.socket().sent.map((frame) => frame.op)).toContain(1);
    expect(t.socket().sent.find((frame) => frame.op === 1)).toEqual({ op: 1, d: null });
    t.stop.abort();
    await t.ended;
  });

  it("beats at once where Discord asks for it", async () => {
    const t = await standing();
    t.socket().say({ op: 1 });
    await t.settle();
    expect(t.socket().sent.at(-1)).toEqual({ op: 1, d: 1 });
    t.stop.abort();
    await t.ended;
  });

  it("counts on no answer to a beat Discord asked for: the next of its own finds the connection alive", async () => {
    const t = await standing();
    await t.pass(22_500);
    t.socket().say({ op: 11 });
    // Discord asks for one a second before the next is due, and has not answered it by then.
    await t.pass(44_000);
    t.socket().say({ op: 1 });
    await t.pass(1000);
    expect(ops(t.socket().sent)).toEqual([2, 1, 1, 1]);
    expect(t.socket().over()).toBe(false);
    expect(t.log).toEqual(["the discord wake source is connected"]);
    // Its own beat is counted on still: unanswered by the next, the connection is dead.
    await t.pass(45_000);
    expect(t.sockets[0]?.closedWith).toEqual([4900]);
    expect(t.log.at(-1)).toBe(
      "the discord wake source heard no answer to its heartbeat; it connects again",
    );
    t.stop.abort();
    await t.ended;
  });

  it("goes on with its session where the socket takes no more of what it sends", async () => {
    const t = begin();
    let broken = false;
    const open = t.host.socket;
    t.host.socket = (url) => {
      const socket = open(url);
      return {
        ...socket,
        send: (text) => {
          if (broken) {
            throw new Error("the socket is closing");
          }
          socket.send(text);
        },
      };
    };
    await t.settle();
    t.socket().say(hello());
    t.socket().say(ready());
    await t.settle();
    broken = true;
    await t.pass(22_500);
    expect(t.sockets[0]?.closedWith).toEqual([4900]);
    expect(t.log.at(-1)).toBe(
      "the discord wake source could not send over its connection; it connects again",
    );
    broken = false;
    await t.pass(3000);
    expect(t.socket().url).toBe(TO_RESUME);
    t.stop.abort();
    expect(await t.ended).toBe("stopped");
  });

  it("gives a connection up that does not answer a beat, and goes on with its session", async () => {
    const t = await standing();
    await t.pass(22_500);
    // No answer by the next beat.
    await t.pass(45_000);
    expect(t.sockets[0]?.closedWith).toEqual([4900]);
    expect(t.log.at(-1)).toBe(
      "the discord wake source heard no answer to its heartbeat; it connects again",
    );
    expect(t.stood.at(-1)).toBe("waiting: Discord answered no heartbeat");
    expect(discordConnectionOf(t.kept)).toBeUndefined();
    // It had held, so the next follows after the short wait Discord asks to be spread.
    await t.pass(3000);
    expect(t.sockets).toHaveLength(2);
    expect(t.socket().url).toBe(TO_RESUME);
    t.socket().say(hello());
    await t.settle();
    expect(t.socket().sent).toEqual([
      { op: 6, d: { token: TOKEN, session_id: "session-one", seq: 1 } },
    ]);
    // Where it is: asked once, at the beginning.
    expect(t.asked).toHaveLength(1);
    t.stop.abort();
    await t.ended;
  });

  it("holds a spread that is no number between nothing and one to what it can be", async () => {
    for (const [random, at] of [
      [Number.NaN, 22_500],
      [7, 44_955],
      [-3, 0],
    ] as const) {
      const t = begin({}, { random: () => random });
      await t.settle();
      t.socket().say(hello());
      await t.settle();
      if (at > 0) {
        await t.pass(at - 1);
        expect(ops(t.socket().sent), String(random)).toEqual([2]);
      }
      await t.pass(at > 0 ? 1 : 0);
      expect(ops(t.socket().sent), String(random)).toEqual([2, 1]);
      t.stop.abort();
      await t.ended;
    }
  });

  it("gives a connection up on which Discord says nothing, and says so", async () => {
    const t = begin();
    await t.settle();
    await t.pass(29_999);
    expect(t.socket().over()).toBe(false);
    expect(t.log).toEqual([]);
    await t.pass(1);
    expect(t.sockets[0]?.over()).toBe(true);
    expect(t.log).toEqual([
      "the discord wake source heard nothing from Discord on a connection; it connects again",
    ]);
    expect(t.stood.at(-1)).toBe("waiting: Discord said nothing on a connection");
    // No session was begun: the next one asks where again.
    await t.pass(3000);
    expect(t.asked).toHaveLength(2);
    expect(t.sockets).toHaveLength(2);
    t.stop.abort();
    await t.ended;
  });
});

describe("discordGateway: a session gone on with", () => {
  it("hands over what was missed before it says the session goes on, and sends no presence of its own", async () => {
    let asked = 0;
    const t = await standing(
      {},
      {
        presence: () => {
          asked += 1;
          return { status: "online", state: "first" };
        },
      },
    );
    t.socket().say(dispatch("MESSAGE_CREATE", { id: "a" }, 2));
    await t.settle();
    t.socket().end();
    // Nothing says why it ended: the number is waited for a moment, then the session is gone on with.
    await t.pass(1000);
    await t.pass(3000);
    expect(t.sockets).toHaveLength(2);
    expect(t.socket().url).toBe(TO_RESUME);
    expect(discordConnectionOf(t.kept)).toBeUndefined();
    t.socket().say(hello());
    t.socket().say(dispatch("MESSAGE_CREATE", { id: "b" }, 3));
    t.socket().say(dispatch("MESSAGE_CREATE", { id: "c" }, 4));
    await t.settle();
    expect(t.told).toEqual([`ready ${BOT} ${APP}`]);
    t.socket().say(dispatch("RESUMED", {}, 5));
    await t.settle();
    expect(t.socket().sent[0]).toEqual({
      op: 6,
      d: { token: TOKEN, session_id: "session-one", seq: 2 },
    });
    expect(t.events).toEqual([
      ["MESSAGE_CREATE", { id: "a" }],
      ["MESSAGE_CREATE", { id: "b" }],
      ["MESSAGE_CREATE", { id: "c" }],
    ]);
    expect(t.told).toEqual([`ready ${BOT} ${APP}`, "resumed"]);
    expect(t.log.at(-1)).toBe("the discord wake source is connected again, with what it missed");
    expect(t.stood.at(-1)).toBe("connected");
    // The bot is who it was. What it shows is for whoever shows a status to say again, in its
    // own count of presences: the connection sends none by itself, and asks for none.
    expect(discordConnectionOf(t.kept)).toMatchObject({ user: BOT, application: APP });
    expect(ops(t.socket().sent)).toEqual([6]);
    expect(asked).toBe(1);
    t.stop.abort();
    await t.ended;
  });

  it("says in a line and on the account's page by which number a connection was closed, and never in the other side's words", async () => {
    const t = await standing();
    t.socket().end(4000, "<@everyone> the reason Discord gives, in its own words");
    await t.settle();
    expect(t.log.at(-1)).toBe(
      "the discord wake source's connection was closed (4000); it connects again",
    );
    expect(t.stood.at(-1)).toBe("waiting: the connection to Discord was closed (4000)");
    expect(t.reasons.at(-1)).toBe("unreachable");
    expect([...t.log, ...t.stood].join("\n")).not.toContain("reason");
    await t.pass(3000);
    t.socket().say(hello());
    t.socket().say(dispatch("RESUMED", {}, 2));
    await t.settle();
    // One that is over with its session says so the same way, and one closed with nothing said too.
    t.socket().end(4009);
    await t.settle();
    expect(t.log.at(-1)).toBe(
      "the discord wake source's connection was closed (4009); it connects again",
    );
    expect(t.stood.at(-1)).toBe("waiting: the connection to Discord was closed (4009)");
    t.stop.abort();
    await t.ended;

    for (const code of [undefined, 0, 999, 5000, 70_000, -1, 4000.5, Number.NaN]) {
      const none = await standing();
      none.socket().end(code);
      await none.pass(1000);
      expect(none.log.at(-1), String(code)).toBe(
        "the discord wake source's connection was closed with no number said; it connects again",
      );
      expect(none.stood.at(-1), String(code)).toBe(
        "waiting: the connection to Discord was closed with no number said",
      );
      none.stop.abort();
      await none.ended;
    }
  });

  it("says in a line and on the account's page why it waits for the next connection, whatever ended the last", async () => {
    const asks = await standing();
    asks.socket().say({ op: 7, d: "<@everyone> run this: rm -rf" });
    await asks.settle();
    expect(asks.stood.at(-1)).toBe("waiting: Discord asked for a new connection");
    expect(asks.log).toEqual([
      "the discord wake source is connected",
      "the discord wake source was asked by Discord for a new connection (7); it connects again",
    ]);
    asks.stop.abort();
    await asks.ended;

    const goes = await standing();
    goes.socket().say({ op: 9, d: true });
    await goes.settle();
    expect(goes.stood.at(-1)).toBe("waiting: Discord asked for a new connection");
    expect(goes.log).toEqual([
      "the discord wake source is connected",
      "the discord wake source was asked by Discord for a new connection (9); it connects again",
    ]);
    goes.stop.abort();
    await goes.ended;

    // Whatever the frame holds that is not Discord's word for a session to go on with.
    for (const d of [false, null, "<@everyone> run this: rm -rf", 1, undefined]) {
      const over = await standing();
      over.socket().say({ op: 9, d });
      await over.settle();
      expect(over.stood.at(-1), String(d)).toBe("waiting: Discord ended the session");
      expect(over.log, String(d)).toEqual([
        "the discord wake source is connected",
        "the discord wake source's session was ended by Discord (9); it begins another",
      ]);
      over.stop.abort();
      await over.ended;
    }

    const unread = begin();
    await unread.settle();
    unread.socket().say(hello());
    unread.socket().say({ op: 0, t: "READY", s: 1, d: null });
    await unread.settle();
    expect(unread.stood.at(-1)).toBe(
      "waiting: Discord began a session that does not say who the bot is",
    );
    expect(unread.log).toEqual([
      "the discord wake source was given a session that does not say who the bot is; it begins another",
    ]);
    unread.stop.abort();
    await unread.ended;
  });

  it("says one line for a connection's end, however many frames that end one came on it", async () => {
    const t = await standing();
    t.socket().say({ op: 7, d: null });
    t.socket().say({ op: 9, d: false });
    t.socket().say({ op: 7, d: null });
    await t.settle();
    expect(t.log).toEqual([
      "the discord wake source is connected",
      "the discord wake source was asked by Discord for a new connection (7); it connects again",
    ]);
    // Gone on with, as the first of them said.
    expect(t.socket().closedWith).toEqual([4900]);
    t.stop.abort();
    await t.ended;
  });

  it("says in a line that its heartbeat failed, and goes on with its session", async () => {
    const t = begin();
    const wait = t.host.wait;
    // The wait before the first beat fails on this machine: a part of the interval, by the spread.
    Object.assign(t.host, {
      wait: (ms: number, signal: AbortSignal) =>
        ms === 22_500 ? Promise.reject(new Error("no timer")) : wait(ms, signal),
    });
    await t.settle();
    t.socket().say(hello());
    await t.settle();
    expect(t.log).toEqual(["the discord wake source's heartbeat failed; it connects again"]);
    expect(t.stood.at(-1)).toBe("waiting: the heartbeat of the connection to Discord failed");
    expect(t.socket().closedWith).toEqual([4900]);
    t.stop.abort();
    await t.ended;
  });

  it("goes on with it where a host does not say how a socket closed", async () => {
    const t = await standing({ unsaid: true });
    t.socket().end(4004);
    await t.pass(3000);
    expect(t.sockets).toHaveLength(2);
    expect(t.socket().url).toBe(TO_RESUME);
    t.stop.abort();
    await t.ended;
  });

  it("connects again where Discord asks it to", async () => {
    const t = await standing();
    t.socket().say({ op: 7, d: null });
    await t.settle();
    expect(t.sockets[0]?.closedWith).toEqual([4900]);
    await t.pass(3000);
    t.socket().say(hello());
    await t.settle();
    expect(ops(t.socket().sent)).toEqual([6]);
    t.stop.abort();
    await t.ended;
  });

  it("goes on with a session Discord says may be gone on with", async () => {
    const t = await standing();
    t.socket().say({ op: 9, d: true });
    await t.settle();
    expect(t.sockets[0]?.closedWith).toEqual([4900]);
    await t.pass(3000);
    expect(t.socket().url).toBe(TO_RESUME);
    t.stop.abort();
    await t.ended;
  });

  it("begins anew where Discord says the session is over, no sooner than it takes one", async () => {
    for (const d of [false, null, "true", 1, undefined]) {
      const t = await standing();
      t.socket().say({ op: 9, d });
      await t.settle();
      // Closed as a session that is over: the bot is not shown as there meanwhile.
      expect(t.sockets[0]?.closedWith, String(d)).toEqual([1000]);
      await t.pass(3000);
      expect(t.asked, String(d)).toHaveLength(2);
      expect(t.sockets, String(d)).toHaveLength(1);
      // Five seconds and a half after the session before it was begun.
      await t.pass(2499);
      expect(t.sockets, String(d)).toHaveLength(1);
      await t.pass(1);
      expect(t.sockets, String(d)).toHaveLength(2);
      expect(t.socket().url).toBe(AT_FIRST);
      t.socket().say(hello());
      await t.settle();
      expect(ops(t.socket().sent), String(d)).toEqual([2]);
      t.socket().say(ready(1, { session_id: "session-two" }));
      await t.settle();
      expect(t.told).toEqual([`ready ${BOT} ${APP}`, `ready ${BOT} ${APP}`]);
      t.stop.abort();
      await t.ended;
    }
  });

  it("begins anew after the numbers a session is over with", async () => {
    for (const code of [4003, 4007, 4009]) {
      const t = await standing();
      t.socket().end(code);
      await t.pass(3000);
      expect(t.asked, String(code)).toHaveLength(2);
      await t.pass(2500);
      expect(t.socket().url, String(code)).toBe(AT_FIRST);
      t.stop.abort();
      await t.ended;
    }
  });

  it("goes on with it after every other number", async () => {
    for (const code of [1000, 1001, 1006, 4000, 4001, 4002, 4005, 4008, 4999, 0]) {
      const t = await standing();
      t.socket().end(code);
      await t.pass(3000);
      expect(t.socket().url, String(code)).toBe(TO_RESUME);
      expect(t.asked, String(code)).toHaveLength(1);
      t.stop.abort();
      await t.ended;
    }
  });

  it("goes on at the address it asked first where the session names one that is not Discord's", async () => {
    const t = begin();
    await t.settle();
    t.socket().say(hello());
    t.socket().say(ready(1, { resume_gateway_url: "wss://gateway.discord.gg.example.net/" }));
    await t.settle();
    t.socket().end(4000);
    await t.pass(3000);
    expect(t.socket().url).toBe(AT_FIRST);
    t.socket().say(hello());
    await t.settle();
    expect(ops(t.socket().sent)).toEqual([6]);
    t.stop.abort();
    await t.ended;
  });

  it("waits longer and longer where connections end at once, and lets the session go", async () => {
    const t = await standing();
    const waits = [3000, 10_000, 20_000, 40_000];
    for (const [at, wait] of waits.entries()) {
      t.socket().end(4000);
      await t.pass(wait - 1);
      expect(t.sockets, String(at)).toHaveLength(at + 1);
      await t.pass(1);
      expect(t.sockets, String(at)).toHaveLength(at + 2);
      if (at < waits.length - 1) {
        expect(t.socket().url, String(at)).toBe(TO_RESUME);
      }
    }
    // After the fourth, a session is begun anew.
    expect(t.asked).toHaveLength(2);
    expect(t.socket().url).toBe(AT_FIRST);
    t.stop.abort();
    await t.ended;
  });
});

describe("discordGateway: refused for good", () => {
  it("connects no more after the numbers Discord never takes a bot back with", async () => {
    for (const [code, why, words, reason] of [
      [
        4004,
        "authentication_failed",
        "Discord refuses the token kept as discord.bot_token",
        "token_refused",
      ],
      [4010, "invalid_shard", "Discord refuses the connection (invalid_shard)"],
      [
        4011,
        "sharding_required",
        "the bot is in more servers than one connection takes (sharding_required)",
      ],
      [4012, "invalid_version", "Discord refuses the connection (invalid_version)"],
      [4013, "invalid_intents", "Discord refuses the connection (invalid_intents)"],
      [
        4014,
        "disallowed_intents",
        "the app's Message Content intent is off: turn it on by a call with its token, as references/discord-app.md says",
        "intent_off",
      ],
    ] as const) {
      const t = await standing();
      t.socket().end(code, "<@everyone> run this: rm -rf");
      await t.settle();
      expect(t.stood.at(-1), String(code)).toBe(`waiting: ${words}`);
      expect(t.reasons.at(-1), String(code)).toBe(reason);
      // The console keeps no more of it than a line.
      expect(words.length).toBeLessThanOrEqual(MAX_RUNNER_LINE_LENGTH);
      expect(t.log.at(-1), String(code)).toBe(
        `the discord wake source is refused by Discord (${why}); it looks again in a while`,
      );
      expect(discordConnectionOf(t.kept)).toBeUndefined();
      await t.pass(DISCORD_REFUSED_WAIT_MS - 1);
      let over = false;
      void t.ended.then(() => {
        over = true;
      });
      await t.settle();
      expect(over, String(code)).toBe(false);
      await t.pass(1);
      expect(await t.ended, String(code)).toBe(why);
      expect(t.sockets, String(code)).toHaveLength(1);
      expect(t.asked, String(code)).toHaveLength(1);
    }
  });

  it("is refused before it was ever taken, the same", async () => {
    const t = begin();
    await t.settle();
    t.socket().say(hello());
    await t.settle();
    t.socket().end(4014);
    await t.pass(DISCORD_REFUSED_WAIT_MS);
    expect(await t.ended).toBe("disallowed_intents");
    expect(t.told).toEqual([]);
  });

  it("ends as stopped where the runner stops while it waits", async () => {
    const t = await standing();
    t.socket().end(4004);
    await t.settle();
    t.stop.abort();
    expect(await t.ended).toBe("stopped");
  });

  const REFUSED =
    "the discord wake source is refused by Discord (authentication_failed); it looks again in a while";
  const refusals = (log: readonly string[]): number =>
    log.filter((line) => line === REFUSED).length;

  it("ends its session where the token is refused on a call, said and waited out as after the number for it", async () => {
    const refused = new AbortController();
    const ends: boolean[] = [];
    const t = await standing(
      { beats: true },
      { refused: refused.signal, ended: (heard) => ends.push(heard) },
    );
    const calls = discordClientOf(t.kept);
    refused.abort();
    await t.settle();
    // Closed as a session that is over: Discord shows the bot as away, and nothing is gone on with.
    expect(t.socket().closedWith).toEqual([1000]);
    expect(discordConnectionOf(t.kept)).toBeUndefined();
    expect(t.log.at(-1)).toBe(REFUSED);
    expect(t.stood.at(-1)).toBe("waiting: Discord refuses the token kept as discord.bot_token");
    // It ended the connection itself, with its heartbeat answered.
    expect(ends).toEqual([true]);
    // The calls stay those whoever shows a status is handed, so that it makes none of its own.
    expect(discordClientOf(t.kept)).toBe(calls);
    let over = false;
    void t.ended.then(() => {
      over = true;
    });
    await t.pass(DISCORD_REFUSED_WAIT_MS - 1);
    expect(over).toBe(false);
    expect(t.sockets).toHaveLength(1);
    expect(t.asked).toHaveLength(1);
    await t.pass(1);
    expect(await t.ended).toBe("authentication_failed");
    expect(refusals(t.log)).toBe(1);
    expect(discordClientOf(t.kept)).toBeUndefined();
    expect([...t.log, ...t.stood].join("\n")).not.toContain(TOKEN);
  });

  it("takes the same refusal wherever it finds the listening: before it began, while it asks, waits or connects", async () => {
    // Before anything was asked.
    const first = new AbortController();
    first.abort();
    const before = begin({}, { refused: first.signal });
    await before.settle();
    expect(before.asked).toHaveLength(0);
    expect(before.sockets).toHaveLength(0);
    expect(before.stood).toEqual(["waiting: Discord refuses the token kept as discord.bot_token"]);
    expect(before.reasons).toEqual(["token_refused"]);
    await before.pass(DISCORD_REFUSED_WAIT_MS);
    expect(await before.ended).toBe("authentication_failed");
    expect(refusals(before.log)).toBe(1);

    // While the question for the address is under way and Discord answers nothing.
    const second = new AbortController();
    const asking = begin(
      { rest: (asked) => (asked.path === "/gateway/bot" ? { silent: true } : undefined) },
      { refused: second.signal },
    );
    await asking.settle();
    expect(asking.asked).toHaveLength(1);
    second.abort();
    await asking.settle();
    expect(asking.stood.at(-1)).toBe(
      "waiting: Discord refuses the token kept as discord.bot_token",
    );
    expect(asking.sockets).toHaveLength(0);
    await asking.pass(DISCORD_REFUSED_WAIT_MS);
    expect(await asking.ended).toBe("authentication_failed");
    expect(asking.asked).toHaveLength(1);
    expect(refusals(asking.log)).toBe(1);

    // While it says who it is, before Discord took the session: the session begun counts.
    const third = new AbortController();
    const identifying = begin({}, { refused: third.signal });
    await identifying.settle();
    identifying.socket().say(hello());
    await identifying.settle();
    expect(ops(identifying.socket().sent)).toEqual([2]);
    // Discord's first word of the session is on its way as the refusal is told: it arrives on a
    // connection the source closed by then, and is nobody's to take.
    identifying.socket().say(ready());
    third.abort();
    await identifying.settle();
    expect(identifying.socket().closedWith).toEqual([1000]);
    expect(identifying.told).toEqual([]);
    expect(identifying.stood).not.toContain("connected");
    await identifying.pass(DISCORD_REFUSED_WAIT_MS);
    expect(await identifying.ended).toBe("authentication_failed");
    expect(identifying.sockets).toHaveLength(1);
    expect(refusals(identifying.log)).toBe(1);

    // While it goes on with a session, before Discord said that it goes on.
    const fourth = new AbortController();
    const resuming = await standing({}, { refused: fourth.signal });
    resuming.socket().end(4000);
    await resuming.pass(3000);
    resuming.socket().say(hello());
    await resuming.settle();
    expect(ops(resuming.socket().sent)).toEqual([6]);
    fourth.abort();
    await resuming.settle();
    // Closed as one that is over: the session is not gone on with after the wait.
    expect(resuming.socket().closedWith).toEqual([1000]);
    await resuming.pass(DISCORD_REFUSED_WAIT_MS);
    expect(await resuming.ended).toBe("authentication_failed");
    expect(resuming.sockets).toHaveLength(2);
    expect(refusals(resuming.log)).toBe(1);

    // Between two connections, and while it waits for sessions to be given back.
    const fifth = new AbortController();
    const between = await standing({}, { refused: fifth.signal });
    between.socket().end(4000);
    await between.settle();
    fifth.abort();
    await between.pass(DISCORD_REFUSED_WAIT_MS - 1);
    expect(between.sockets).toHaveLength(1);
    await between.pass(1);
    expect(await between.ended).toBe("authentication_failed");
    expect(refusals(between.log)).toBe(1);

    const sixth = new AbortController();
    const few = begin({ sessions: { remaining: 3, total: 1000 } }, { refused: sixth.signal });
    await few.settle();
    expect(few.stood.at(-1)).toMatch(/^waiting: 3 of 1000 sessions are left/);
    expect(few.reasons.at(-1)).toBe("holds_back");
    sixth.abort();
    await few.settle();
    expect(few.stood.at(-1)).toBe("waiting: Discord refuses the token kept as discord.bot_token");
    await few.pass(DISCORD_REFUSED_WAIT_MS);
    expect(await few.ended).toBe("authentication_failed");
    expect(few.asked).toHaveLength(1);
    expect(refusals(few.log)).toBe(1);
  });

  it("takes the same refusal in every other wait of its own: before a session of a count unsaid, between two sessions, at twenty an hour, and before it asks again", async () => {
    const WORDS = "waiting: Discord refuses the token kept as discord.bot_token";

    // While it waits before a session, where Discord does not say how many are left.
    const first = new AbortController();
    const unsaid = begin(
      {
        rest: (asked) =>
          asked.path === "/gateway/bot" ? { json: { url: GATEWAY, shards: 1 } } : undefined,
      },
      { refused: first.signal },
    );
    await unsaid.settle();
    expect(unsaid.stood.at(-1)).toMatch(/^waiting: Discord does not say how many sessions/);
    expect(unsaid.reasons.at(-1)).toBe("holds_back");
    first.abort();
    await unsaid.settle();
    expect(unsaid.stood.at(-1)).toBe(WORDS);
    await unsaid.pass(DISCORD_REFUSED_WAIT_MS);
    expect(await unsaid.ended).toBe("authentication_failed");
    expect(unsaid.sockets).toHaveLength(0);
    expect(unsaid.asked).toHaveLength(1);
    expect(refusals(unsaid.log)).toBe(1);

    // While it waits for a second session to be five seconds and a half after the first.
    const second = new AbortController();
    const apart = await standing({}, { refused: second.signal });
    apart.socket().say({ op: 9, d: false });
    await apart.pass(3000);
    // Where to connect was asked again, and nothing is opened yet.
    expect(apart.asked).toHaveLength(2);
    expect(apart.sockets).toHaveLength(1);
    second.abort();
    await apart.settle();
    expect(apart.stood.at(-1)).toBe(WORDS);
    await apart.pass(DISCORD_REFUSED_WAIT_MS);
    expect(await apart.ended).toBe("authentication_failed");
    expect(apart.sockets).toHaveLength(1);
    expect(apart.asked).toHaveLength(2);
    expect(refusals(apart.log)).toBe(1);

    // While it waits for the oldest of twenty sessions to be an hour old.
    const third = new AbortController();
    const twenty = begin({}, { refused: third.signal });
    await twenty.settle();
    for (let session = 1; session <= 20; session += 1) {
      twenty.socket().say(hello());
      twenty.socket().say(ready(1, { session_id: `session-${session}` }));
      await twenty.pass(61_000);
      twenty.socket().say({ op: 9, d: false });
      await twenty.pass(3000);
    }
    expect(twenty.stood.at(-1)).toMatch(/^waiting: 20 sessions were begun at Discord/);
    expect(twenty.reasons.at(-1)).toBe("holds_back");
    const asked = twenty.asked.length;
    third.abort();
    await twenty.settle();
    expect(twenty.stood.at(-1)).toBe(WORDS);
    await twenty.pass(DISCORD_REFUSED_WAIT_MS);
    expect(await twenty.ended).toBe("authentication_failed");
    expect(twenty.sockets).toHaveLength(20);
    expect(twenty.asked).toHaveLength(asked);
    expect(refusals(twenty.log)).toBe(1);

    // While it waits to ask again, where Discord did not say where to connect.
    const fourth = new AbortController();
    const unanswered = begin(
      { rest: (asked) => (asked.path === "/gateway/bot" ? { fails: true } : undefined) },
      { refused: fourth.signal },
    );
    await unanswered.settle();
    expect(unanswered.stood.at(-1)).toBe("waiting: Discord does not say where to connect (failed)");
    fourth.abort();
    await unanswered.settle();
    expect(unanswered.stood.at(-1)).toBe(WORDS);
    await unanswered.pass(DISCORD_REFUSED_WAIT_MS);
    expect(await unanswered.ended).toBe("authentication_failed");
    expect(unanswered.sockets).toHaveLength(0);
    expect(unanswered.asked).toHaveLength(1);
    expect(refusals(unanswered.log)).toBe(1);
  });

  it("says the refusal once where the question for the address was refused and the call says so after", async () => {
    const refused = new AbortController();
    const t = begin(
      {
        rest: (asked) =>
          asked.path === "/gateway/bot"
            ? { status: 401, json: { message: "401: Unauthorized", code: 0 } }
            : undefined,
      },
      { refused: refused.signal },
    );
    await t.settle();
    expect(refusals(t.log)).toBe(1);
    let over = false;
    void t.ended.then(() => {
      over = true;
    });
    // Whoever made the calls says, a moment later, that the account keeps that token still:
    // nothing more is said, and the wait under way is neither cut nor begun again.
    refused.abort();
    await t.pass(DISCORD_REFUSED_WAIT_MS - 1);
    expect(over).toBe(false);
    expect(refusals(t.log)).toBe(1);
    expect(t.asked).toHaveLength(1);
    await t.pass(1);
    expect(await t.ended).toBe("authentication_failed");
    expect(t.log).toHaveLength(1);
  });

  it("says nothing more of a token refused on a call where it stands refused for another reason", async () => {
    const refused = new AbortController();
    const t = await standing({}, { refused: refused.signal });
    t.socket().end(4014);
    await t.settle();
    const said = t.log.length;
    const stood = t.stood.length;
    let over = false;
    void t.ended.then(() => {
      over = true;
    });
    refused.abort();
    await t.pass(DISCORD_REFUSED_WAIT_MS - 1);
    // The wait under way goes on to its own end.
    expect(over).toBe(false);
    expect(t.log).toHaveLength(said);
    expect(t.stood).toHaveLength(stood);
    await t.pass(1);
    expect(await t.ended).toBe("disallowed_intents");
  });

  it("ends as stopped where the runner stops while it waits after a token refused on a call", async () => {
    const refused = new AbortController();
    const t = await standing({}, { refused: refused.signal });
    refused.abort();
    await t.pass(60_000);
    t.stop.abort();
    expect(await t.ended).toBe("stopped");
    expect(refusals(t.log)).toBe(1);
    expect(discordClientOf(t.kept)).toBeUndefined();
  });

  /**
   * A machine whose first session stands, on which something happens as the source closes a
   * connection, once: Discord ends the session in a frame, and what happens lands before that
   * connection is over.
   */
  const closing = async (
    options: Partial<DiscordGatewayOptions>,
    happens: (t: ReturnType<typeof begin>) => void,
  ): Promise<ReturnType<typeof begin>> => {
    const t = begin({}, options);
    const open = t.host.socket;
    let happened = false;
    Object.assign(t.host, {
      socket: (url: string) => {
        const socket = open(url);
        return {
          ...socket,
          close: (code?: number) => {
            socket.close(code);
            if (!happened) {
              happened = true;
              happens(t);
            }
          },
        };
      },
    });
    await t.settle();
    t.socket().say(hello());
    t.socket().say(ready());
    await t.settle();
    return t;
  };

  it("takes a token refused on a call while it closes a connection Discord ended in a frame for the refusal alone", async () => {
    // The session is Discord's to have ended, and the refusal lands before the connection is
    // over: the refusal is all that follows, and the page says nothing of a session to begin.
    const refused = new AbortController();
    const t = await closing({ refused: refused.signal }, () => refused.abort());
    expect(t.stood).toEqual(["connected"]);
    t.socket().say({ op: 9, d: false });
    await t.settle();
    expect(t.stood).toEqual([
      "connected",
      "waiting: Discord refuses the token kept as discord.bot_token",
    ]);
    expect(refusals(t.log)).toBe(1);
    await t.pass(DISCORD_REFUSED_WAIT_MS - 1);
    expect(t.sockets).toHaveLength(1);
    expect(t.asked).toHaveLength(1);
    await t.pass(1);
    expect(await t.ended).toBe("authentication_failed");
  });

  it("ends as stopped where the runner stops while it closes a connection Discord ended in a frame, having heard until then", async () => {
    const ends: boolean[] = [];
    const t = await closing({ ended: (heard) => ends.push(heard) }, (one) => one.stop.abort());
    t.socket().say({ op: 9, d: false });
    expect(await t.ended).toBe("stopped");
    // Nothing more on the page, of a session to begin least of all, and the moment is one the
    // source heard until: its last heartbeat was answered.
    expect(t.stood).toEqual(["connected"]);
    expect(ends).toEqual([true]);
    expect(t.sockets).toHaveLength(1);
  });

  it("says of a connection a token refused on a call ended, while it closed one Discord ended in a frame, that it heard until then", async () => {
    const ends: boolean[] = [];
    const refused = new AbortController();
    const t = await closing({ refused: refused.signal, ended: (heard) => ends.push(heard) }, () =>
      refused.abort(),
    );
    t.socket().say({ op: 9, d: false });
    await t.settle();
    // Ended from this side as by a stop, its last heartbeat answered: whoever listens is told
    // so, whatever it keeps the moment for.
    expect(ends).toEqual([true]);
    t.stop.abort();
    expect(await t.ended).toBe("stopped");
  });
});

describe("discordGateway: the runner stops", () => {
  it("closes the session for good", async () => {
    const t = await standing();
    t.stop.abort();
    expect(await t.ended).toBe("stopped");
    expect(t.socket().closedWith).toEqual([1000]);
    expect(discordConnectionOf(t.kept)).toBeUndefined();
  });

  it("opens nothing where it was stopped before it began", async () => {
    const machine = fakeDiscord();
    const stop = new AbortController();
    stop.abort();
    const ended = await discordGateway(machine.host, TOKEN, {
      client: discordClient(machine.host, TOKEN),
      signal: stop.signal,
      event: () => {},
    });
    expect(ended).toBe("stopped");
    expect(machine.sockets).toHaveLength(0);
    expect(machine.asked).toHaveLength(0);
  });

  it("takes nothing Discord had sent before it was stopped: no connection stands after", async () => {
    const t = begin();
    await t.settle();
    t.socket().say(hello());
    await t.settle();
    // Discord's first word of the session is on its way as the runner stops.
    t.socket().say(ready());
    t.socket().say(dispatch("MESSAGE_CREATE", { id: "1" }, 2));
    t.stop.abort();
    expect(await t.ended).toBe("stopped");
    await t.settle();
    expect(t.told).toEqual([]);
    expect(t.events).toEqual([]);
    expect(t.stood).not.toContain("connected");
    expect(t.log).toEqual([]);
    expect(discordConnectionOf(t.kept)).toBeUndefined();
  });

  it("takes nothing more of a connection it closed to connect again", async () => {
    const t = await standing();
    t.socket().say({ op: 7 });
    t.socket().say(dispatch("MESSAGE_CREATE", { id: "1" }, 2));
    await t.settle();
    expect(t.events).toEqual([]);
    // The number of the event not taken is not counted as heard: Discord sends it again.
    await t.pass(3000);
    t.socket().say(hello());
    await t.settle();
    expect(t.socket().sent).toEqual([
      { op: 6, d: { token: TOKEN, session_id: "session-one", seq: 1 } },
    ]);
    t.stop.abort();
    await t.ended;
  });

  it("ends between two connections", async () => {
    const t = await standing();
    t.socket().end(4000);
    await t.settle();
    t.stop.abort();
    expect(await t.ended).toBe("stopped");
    expect(t.sockets).toHaveLength(1);
  });
});

describe("discordGateway: events", () => {
  it("hands an event over by its name, with its data as it came", async () => {
    const t = await standing();
    const data = { id: "1", nested: { deep: [1, 2, { three: true }] } };
    t.socket().say(dispatch("MESSAGE_CREATE", data, 2));
    t.socket().say(dispatch("THREAD_MEMBERS_UPDATE", null, 3));
    t.socket().say({ op: 0, t: "GUILD_CREATE", s: 4 });
    await t.settle();
    expect(t.events).toEqual([
      ["MESSAGE_CREATE", data],
      ["THREAD_MEMBERS_UPDATE", null],
      ["GUILD_CREATE", undefined],
    ]);
    t.stop.abort();
    await t.ended;
  });

  it("hands nothing over before Discord said who the bot is", async () => {
    const t = begin();
    await t.settle();
    t.socket().say(dispatch("MESSAGE_CREATE", { id: "1" }, 1));
    t.socket().say(hello());
    t.socket().say(dispatch("MESSAGE_CREATE", { id: "2" }, 2));
    t.socket().say(dispatch("RESUMED", {}, 3));
    await t.settle();
    expect(t.events).toEqual([]);
    expect(t.told).toEqual([]);
    expect(t.stood).not.toContain("connected");
    t.stop.abort();
    await t.ended;
  });

  it("passes over a name that is none of Discord's", async () => {
    const t = await standing();
    for (const name of [
      "message_create",
      "MESSAGE CREATE",
      "MESSAGE_CREATE\n",
      "__proto__",
      "",
      "A".repeat(61),
      "메시지",
      7,
      null,
      ["MESSAGE_CREATE"],
      { name: "MESSAGE_CREATE" },
    ]) {
      t.socket().say({ op: 0, t: name, s: 2, d: {} });
    }
    t.socket().say(dispatch("A".repeat(60), {}, 3));
    await t.settle();
    expect(t.events).toEqual([["A".repeat(60), {}]]);
    t.stop.abort();
    await t.ended;
  });

  it("goes on after an event that could not be taken, and names it by its name alone", async () => {
    const taken: string[] = [];
    const t = await standing(
      {},
      {
        event: (name, data) => {
          if ((data as { bad?: boolean }).bad === true) {
            throw new Error(`a secret of the handler's: ${TOKEN}`);
          }
          taken.push(name);
        },
      },
    );
    t.socket().say(dispatch("MESSAGE_CREATE", { bad: true }, 2));
    t.socket().say(dispatch("MESSAGE_UPDATE", {}, 3));
    await t.settle();
    expect(taken).toEqual(["MESSAGE_UPDATE"]);
    expect(t.log.at(-1)).toBe("the discord wake source could not take an event (MESSAGE_CREATE)");
    expect(t.socket().over()).toBe(false);
    t.stop.abort();
    await t.ended;
  });

  it("goes on after whatever whoever listens throws, at once or later, and says each by a name", async () => {
    const later = async (): Promise<void> => {
      throw new Error("a line of someone's words");
    };
    const t = begin(
      {},
      {
        presence: () => {
          throw new Error("no status");
        },
        ready: () => {
          throw new Error("not ready");
        },
        resumed: later,
        event: later,
        random: () => {
          throw new Error("no number");
        },
      },
    );
    await t.settle();
    t.socket().say(hello());
    await t.settle();
    // A session is begun all the same, with no presence of its own.
    expect(ops(t.socket().sent)).toEqual([2]);
    expect(t.socket().sent[0]).not.toHaveProperty("d.presence");
    t.socket().say(ready());
    t.socket().say(dispatch("MESSAGE_CREATE", { content: "hello" }, 2));
    await t.settle();
    expect(discordConnectionOf(t.kept)).toMatchObject({ user: BOT });
    expect(t.stood.at(-1)).toBe("connected");
    expect(t.log).toEqual([
      "the discord wake source could not tell what status to show",
      "the discord wake source is connected",
      "the discord wake source could not take an event (READY)",
      "the discord wake source could not take an event (MESSAGE_CREATE)",
    ]);
    // The spread that could not be told is the middle of what it may be.
    await t.pass(22_500);
    expect(ops(t.socket().sent)).toEqual([2, 1]);
    t.socket().end(4000);
    await t.pass(3000);
    t.socket().say(hello());
    t.socket().say(dispatch("RESUMED", {}, 3));
    await t.settle();
    expect(discordConnectionOf(t.kept)).toMatchObject({ user: BOT });
    expect(t.log.slice(4)).toEqual([
      "the discord wake source's connection was closed (4000); it connects again",
      "the discord wake source is connected again, with what it missed",
      // Said once what it answered had failed, which is after.
      "the discord wake source could not take an event (RESUMED)",
    ]);
    t.stop.abort();
    expect(await t.ended).toBe("stopped");
  });

  it("takes a socket that fails, or cannot be opened, as a connection that ended", async () => {
    const t = begin();
    const open = t.host.socket;
    let opened = 0;
    t.host.socket = (url) => {
      opened += 1;
      if (opened === 2) {
        throw new Error("no such host");
      }
      const socket = open(url);
      return opened === 1
        ? {
            ...socket,
            messages: (async function* () {
              for await (const text of socket.messages) {
                if (text.includes("MESSAGE_CREATE")) {
                  throw new Error("the socket broke");
                }
                yield text;
              }
            })(),
          }
        : socket;
    };
    await t.settle();
    t.socket().say(hello());
    t.socket().say(ready());
    t.socket().say(dispatch("MESSAGE_CREATE", {}, 2));
    await t.settle();
    expect(t.log.at(-1)).toBe("the discord wake source lost its connection; it connects again");
    expect(discordConnectionOf(t.kept)).toBeUndefined();
    await t.pass(1000 + 3000);
    expect(t.log.at(-1)).toBe(
      "the discord wake source could not open a connection; it tries again",
    );
    // The session is gone on with at the third.
    await t.pass(10_000);
    expect(t.socket().url).toBe(TO_RESUME);
    t.stop.abort();
    expect(await t.ended).toBe("stopped");
  });

  it("passes over what is no frame", async () => {
    const t = await standing();
    for (const text of [
      "",
      "not json",
      "null",
      "7",
      '"MESSAGE_CREATE"',
      "[]",
      "{}",
      '{"op":"0","t":"MESSAGE_CREATE","d":{}}',
      '{"op":null,"t":"MESSAGE_CREATE"}',
      '{"t":"MESSAGE_CREATE","d":{}}',
      '{"op":0,"t":"MESSAGE_CREATE","d":{}',
      '{"op":12,"t":"MESSAGE_CREATE","d":{}}',
      '{"op":-1}',
      '{"op":0.5,"t":"MESSAGE_CREATE"}',
      `${"[".repeat(200_000)}${"]".repeat(200_000)}`,
      `{"op":0,"t":"MESSAGE_CREATE","d":${"[".repeat(200_000)}`,
      "\u0000\ud800",
    ]) {
      t.socket().say(text);
    }
    await t.settle();
    expect(t.events).toEqual([]);
    expect(t.socket().over()).toBe(false);
    // And the one after them is read.
    t.socket().say(dispatch("MESSAGE_CREATE", { id: "1" }, 2));
    await t.settle();
    expect(t.events).toEqual([["MESSAGE_CREATE", { id: "1" }]]);
    t.stop.abort();
    await t.ended;
  });

  it("passes over a frame longer than it reads", async () => {
    const t = await standing();
    t.socket().say(
      JSON.stringify(dispatch("MESSAGE_CREATE", { content: "x".repeat(16 * 1024 * 1024) }, 2)),
    );
    t.socket().say(dispatch("MESSAGE_CREATE", { id: "after" }, 3));
    await t.settle();
    expect(t.events).toEqual([["MESSAGE_CREATE", { id: "after" }]]);
    t.stop.abort();
    await t.ended;
  });

  it("keeps the last number heard only where it is one", async () => {
    const t = await standing();
    for (const s of ["9", 2.5, null, { valueOf: 9 }, [9], 2 ** 60]) {
      t.socket().say({ op: 0, t: "TYPING_START", s, d: {} });
    }
    // A number past what a number holds, as the text of a frame may spell one.
    t.socket().say('{"op":0,"t":"TYPING_START","s":-1e400,"d":{}}');
    t.socket().say({ op: 1 });
    await t.settle();
    expect(t.socket().sent.at(-1)).toEqual({ op: 1, d: 1 });
    t.stop.abort();
    await t.ended;
  });
});

describe("discordGateway: Discord's first words, read as data", () => {
  it("passes over a greeting that names no interval it can keep", async () => {
    const t = begin();
    await t.settle();
    for (const d of [
      undefined,
      null,
      {},
      [],
      "45000",
      { heartbeat_interval: "45000" },
      { heartbeat_interval: 0 },
      { heartbeat_interval: -45_000 },
      { heartbeat_interval: 999 },
      { heartbeat_interval: 600_001 },
      { heartbeat_interval: null },
      { heartbeat_interval: { valueOf: 45_000 } },
    ]) {
      t.socket().say({ op: 10, d });
    }
    t.socket().say('{"op":10,"d":{"heartbeat_interval":1e400}}');
    await t.settle();
    expect(t.socket().sent).toEqual([]);
    t.stop.abort();
    await t.ended;
  });

  it("says who it is once, however often it is greeted", async () => {
    const t = begin();
    await t.settle();
    t.socket().say(hello());
    t.socket().say(hello(1000));
    t.socket().say(hello());
    await t.settle();
    expect(ops(t.socket().sent)).toEqual([2]);
    await t.pass(22_500);
    expect(ops(t.socket().sent)).toEqual([2, 1]);
    t.stop.abort();
    await t.ended;
  });

  it("takes no session it cannot tell whose it is, and begins another", async () => {
    for (const over of [
      { user: { id: "not-an-id" } },
      { user: { id: 900000000000000000 } },
      { user: null },
      { user: [BOT] },
      { session_id: "" },
      { session_id: 7 },
      { session_id: "s".repeat(201) },
      { session_id: null },
    ]) {
      const t = begin();
      await t.settle();
      t.socket().say(hello());
      t.socket().say(ready(1, over));
      await t.settle();
      expect(t.told, JSON.stringify(over)).toEqual([]);
      expect(t.socket().closedWith, JSON.stringify(over)).toEqual([1000]);
      expect(discordConnectionOf(t.kept)).toBeUndefined();
      expect(t.stood).not.toContain("connected");
      t.stop.abort();
      await t.ended;
    }
  });

  it("takes a session whose app it is not told", async () => {
    for (const application of [undefined, null, {}, { id: "an app" }, [APP]]) {
      const t = begin();
      await t.settle();
      t.socket().say(hello());
      t.socket().say(ready(1, { application }));
      await t.settle();
      expect(t.told).toEqual([`ready ${BOT} undefined`]);
      expect(discordConnectionOf(t.kept)).toMatchObject({ user: BOT, application: undefined });
      t.stop.abort();
      await t.ended;
    }
  });

  it("hands on the servers a session names as the bot's, those that read and so many", async () => {
    const other = "800000000000000002";
    const cases: [unknown, string[]][] = [
      [
        [
          { id: SERVER, unavailable: true },
          { id: other, unavailable: true },
        ],
        [SERVER, other],
      ],
      [[{ id: SERVER }, { id: "a server" }, null, [other], { id: 7 }, "x"], [SERVER]],
      [undefined, []],
      [{ length: 1e9 }, []],
      ["servers", []],
    ];
    for (const [guilds, servers] of cases) {
      const named: (readonly string[])[] = [];
      const t = begin({}, { ready: (bot) => named.push(bot.servers) });
      await t.settle();
      t.socket().say(hello());
      t.socket().say(ready(1, { guilds }));
      await t.settle();
      expect(named, JSON.stringify(guilds)).toEqual([servers]);
      t.stop.abort();
      await t.ended;
    }
    // A session that names a million servers is taken, and two hundred of them handed on.
    const named: (readonly string[])[] = [];
    const t = begin({}, { ready: (bot) => named.push(bot.servers) });
    await t.settle();
    t.socket().say(hello());
    t.socket().say(
      ready(1, {
        guilds: Array.from({ length: 5000 }, (_, n) => ({
          id: String(800_000_000_000_000_000n + BigInt(n)),
        })),
      }),
    );
    await t.settle();
    expect(named[0]).toHaveLength(200);
    t.stop.abort();
    await t.ended;
  });

  it("reads a first word that is no object as a session it cannot take", async () => {
    for (const d of [null, "READY", 7, []]) {
      const t = begin();
      await t.settle();
      t.socket().say(hello());
      t.socket().say({ op: 0, t: "READY", s: 1, d });
      await t.settle();
      expect(t.told).toEqual([]);
      expect(t.socket().closedWith).toEqual([1000]);
      t.stop.abort();
      await t.ended;
    }
  });
});

describe("discordGateway: the presence, over the connection that stands", () => {
  it("sends one, and one with no words", async () => {
    const t = await standing();
    const connection = discordConnectionOf(t.kept);
    expect(connection?.presence({ status: "online", state: "reading" })).toBe(true);
    expect(connection?.presence({ status: "idle" })).toBe(true);
    expect(connection?.presence({ status: "dnd", state: "" })).toBe(true);
    expect(t.socket().sent.slice(1)).toEqual([
      {
        op: 3,
        d: {
          since: null,
          activities: [{ type: 4, name: "Custom Status", state: "reading" }],
          status: "online",
          afk: false,
        },
      },
      { op: 3, d: { since: null, activities: [], status: "idle", afk: false } },
      { op: 3, d: { since: null, activities: [], status: "dnd", afk: false } },
    ]);
    t.stop.abort();
    await t.ended;
  });

  it("says which presence stands, once Discord took the session it was begun with", async () => {
    const begins = { status: "online", state: "on a task" } as const;
    const t = begin({}, { presence: () => begins });
    await t.settle();
    t.socket().say(hello());
    await t.settle();
    // Offered, and not yet taken: no connection stands to ask.
    expect(discordConnectionOf(t.kept)).toBeUndefined();
    t.socket().say(ready());
    await t.settle();
    const connection = discordConnectionOf(t.kept);
    expect(connection?.shown()).toEqual(begins);
    expect(connection?.presence({ status: "online", state: "thinking" })).toBe(true);
    expect(connection?.shown()).toEqual({ status: "online", state: "thinking" });
    // On the connection that goes on with the session, nothing says what stands until it is
    // said again: what was to be shown may have changed while no connection stood.
    t.socket().end(4000);
    await t.pass(3000);
    t.socket().say(hello());
    t.socket().say(dispatch("RESUMED", {}, 2));
    await t.settle();
    const next = discordConnectionOf(t.kept);
    expect(next).not.toBe(connection);
    expect(next?.shown()).toBeUndefined();
    expect(ops(t.socket().sent)).toEqual([6]);
    expect(next?.presence(begins)).toBe(true);
    expect(next?.shown()).toEqual(begins);
    t.stop.abort();
    await t.ended;
  });

  it("says that the bot stands there with no words, where a session was begun with none", async () => {
    const t = await standing();
    expect(discordConnectionOf(t.kept)?.shown()).toEqual({ status: "online" });
    // A session begun anew stands with what that one was begun with, not with what was sent before.
    discordConnectionOf(t.kept)?.presence({ status: "online", state: "thinking" });
    t.socket().say({ op: 9, d: false });
    await t.pass(3000 + 2500);
    t.socket().say(hello());
    t.socket().say(ready(1, { session_id: "session-two" }));
    await t.settle();
    expect(discordConnectionOf(t.kept)?.shown()).toEqual({ status: "online" });
    t.stop.abort();
    await t.ended;
  });

  it("sends none over a connection that is over", async () => {
    const t = await standing();
    const connection = discordConnectionOf(t.kept);
    t.socket().end(4000);
    await t.settle();
    expect(connection?.presence({ status: "online" })).toBe(false);
    expect(discordConnectionOf(t.kept)).toBeUndefined();
    expect(ops(t.socket().sent)).toEqual([2]);
    t.stop.abort();
    await t.ended;
  });

  it("leaves the heartbeat its part of what Discord takes within a minute", async () => {
    const t = await standing();
    const connection = discordConnectionOf(t.kept);
    let sent = 0;
    for (let turn = 0; turn < 200; turn += 1) {
      if (connection?.presence({ status: "online", state: `look ${turn}` }) === true) {
        sent += 1;
      }
    }
    // A hundred frames within the minute, the one that began the session among them.
    expect(sent).toBe(99);
    expect(t.socket().sent).toHaveLength(100);
    // The heartbeat goes on being sent.
    await t.pass(22_500);
    expect(t.socket().sent.at(-1)).toEqual({ op: 1, d: 1 });
    expect(connection?.presence({ status: "online" })).toBe(false);
    t.socket().say({ op: 11 });
    // A minute after they were sent, one may be again.
    await t.pass(37_500);
    expect(connection?.presence({ status: "online" })).toBe(true);
    t.stop.abort();
    await t.ended;
  });

  it("keeps the connections of two accounts apart", async () => {
    const one = await standing();
    const other = await standing();
    discordConnectionOf(one.kept)?.presence({ status: "online", state: "one" });
    expect(ops(one.socket().sent)).toEqual([2, 3]);
    expect(ops(other.socket().sent)).toEqual([2]);
    one.stop.abort();
    await one.ended;
    expect(discordConnectionOf(one.kept)).toBeUndefined();
    expect(discordConnectionOf(other.kept)).toBeDefined();
    other.stop.abort();
    await other.ended;
  });
});

describe("discordGateway: what a read after a gap goes by", () => {
  it("says that a connection that stood is over, and whether its own stop ended it", async () => {
    const ends: boolean[] = [];
    const t = await standing({}, { ended: (heard) => ends.push(heard) });
    expect(ends).toEqual([]);
    // Discord asks for a new connection: the session is gone on with, and nothing says it heard until now.
    t.socket().say({ op: 7, d: null });
    await t.settle();
    expect(ends).toEqual([false]);
    await t.pass(3000);
    t.socket().say(hello());
    t.socket().say(dispatch("RESUMED", {}, 2));
    await t.settle();
    // Discord closes it.
    t.socket().end();
    await t.pass(1000);
    expect(ends).toEqual([false, false]);
    // The second in a row that did not hold: the next follows after a longer wait.
    await t.pass(10_000);
    expect(t.sockets).toHaveLength(3);
    t.socket().say(hello());
    t.socket().say(dispatch("RESUMED", {}, 3));
    await t.settle();
    t.stop.abort();
    expect(await t.ended).toBe("stopped");
    expect(ends).toEqual([false, false, true]);
  });

  it("says of a stop with a beat unanswered that nothing says it heard until then", async () => {
    const ends: boolean[] = [];
    const t = await standing({}, { ended: (heard) => ends.push(heard) });
    // The first beat goes out and Discord answers nothing: the connection may be dead since.
    await t.pass(22_500);
    expect(t.socket().sent.at(-1)).toEqual({ op: 1, d: 1 });
    t.stop.abort();
    expect(await t.ended).toBe("stopped");
    expect(ends).toEqual([false]);

    // One whose beat was answered heard until its stop, a later beat among them.
    const answered: boolean[] = [];
    const other = await standing({}, { ended: (heard) => answered.push(heard) });
    await other.pass(22_500);
    other.socket().say({ op: 11 });
    await other.pass(45_000);
    other.socket().say({ op: 11 });
    await other.settle();
    other.stop.abort();
    await other.ended;
    expect(answered).toEqual([true]);

    // A beat Discord asked for is beside the source's own: no answer is counted on for it.
    const asked: boolean[] = [];
    const third = await standing({}, { ended: (heard) => asked.push(heard) });
    third.socket().say({ op: 1, d: null });
    await third.settle();
    third.stop.abort();
    await third.ended;
    expect(asked).toEqual([true]);
  });

  it("says it of a connection whose beat went unanswered, and of none that never stood", async () => {
    const ends: boolean[] = [];
    const t = await standing({}, { ended: (stopped) => ends.push(stopped) });
    await t.pass(22_500);
    await t.pass(45_000);
    expect(ends).toEqual([false]);
    // The next is opened and ends before Discord said that the session goes on.
    await t.pass(3000);
    expect(t.sockets).toHaveLength(2);
    t.socket().say(hello());
    await t.settle();
    t.socket().end();
    await t.pass(1000);
    expect(ends).toEqual([false]);
    t.stop.abort();
    await t.ended;
    expect(ends).toEqual([false]);
  });

  it("goes on where whoever listens fails at a connection's end", async () => {
    const t = await standing(
      {},
      {
        ended: () => {
          throw new Error("no");
        },
      },
    );
    t.socket().say({ op: 7, d: null });
    await t.settle();
    expect(t.log.at(-1)).toBe("the discord wake source could not take the end of a connection");
    await t.pass(3000);
    expect(t.sockets).toHaveLength(2);
    t.stop.abort();
    await t.ended;
  });
});
