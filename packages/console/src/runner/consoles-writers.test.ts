import { describe, expect, it } from "vitest";
import { ApiError } from "../client.js";
import type { OtherConsole } from "./consoles.js";
import { alsoElsewhere, askingElsewhere, ELSEWHERE_MS } from "./consoles-writers.js";
import { discordAccountsOf } from "./discord-message.js";
import { DISCORD_OUTSIDE } from "./discord-outsiders.js";
import { askedOnce, consoleStands, OUTSIDERS_AN_HOUR, outsidersOf } from "./messenger-outsiders.js";
import { mostSaid, writersOf } from "./messenger-writers.js";
import { BOT, DIRECT, SERVER } from "./testing/discord.js";
import { idAt, serverOf, typed } from "./testing/discord-frames.js";
import { standing } from "./testing/discord-source.js";
import type { WakeAccount, WakeWriter } from "./types.js";

// Who wrote at a messenger the account's own console is told nothing of, as the other consoles
// the account is a member of say it (ADR-0394). Nobody here is anyone: the ids are the tests' own.

const MINUTE = 60_000;
const KIM = "600000000000000031";
const LEE = "600000000000000032";
const SERVER2 = "800000000000000002";
const CHANNEL2 = "700000000000000022";

type Said = NonNullable<WakeWriter["member"]>;
const person = (login: string | null, more: Partial<Said> = {}): Said => ({
  login,
  kind: "person",
  supervisor: false,
  ...more,
});

/** A console as a test has it: the workspaces it is told of, whom it knows there, and what it was asked. */
function consoleOf(input: {
  readonly host: string;
  readonly told?: readonly string[];
  readonly knows?: Readonly<Record<string, Said>>;
}) {
  const at = {
    told: [...(input.told ?? [SERVER])],
    asked: [] as WakeAccount[][],
    fails: undefined as Error | undefined,
    /** Whether it takes the question of who somebody is and answers nothing. */
    hangs: false,
  };
  const answers = (accounts: readonly WakeAccount[]): WakeWriter[] =>
    accounts.map(({ workspace, account }) => ({
      workspace,
      account,
      told: at.told.includes(workspace),
      member: at.told.includes(workspace) ? (input.knows?.[account] ?? null) : null,
    }));
  const one = {
    url: `https://${input.host}`,
    account: "mira",
    since: undefined,
    client: {
      writers: async (
        { accounts }: { readonly accounts: readonly WakeAccount[] },
        signal: AbortSignal,
      ) => {
        at.asked.push([...accounts]);
        if (at.fails !== undefined) {
          throw at.fails;
        }
        if (at.hangs && accounts.some((each) => each.account !== "0")) {
          await new Promise((_, late) => signal.addEventListener("abort", () => late(new Error())));
        }
        return { items: answers(accounts) };
      },
    },
  } as unknown as OtherConsole;
  return { one, at, answers };
}

/** Whoever wrote a message at Discord, in a server or to the account directly, as they are asked of: its bot is in both servers. */
const accountsOf = (id: string, server: string | undefined) =>
  discordAccountsOf({ author: { id, bot: false, webhook: false, name: "" }, server }, [
    SERVER,
    SERVER2,
  ]);

/** An account's own console with others beside it, by a clock the test moves. */
function asking(
  home: ReturnType<typeof consoleOf>,
  others: readonly ReturnType<typeof consoleOf>[],
  off: readonly string[] = [],
) {
  const clock = { now: Date.UTC(2031, 2, 4, 9) };
  const writers = alsoElsewhere(
    async (accounts) => home.answers(accounts),
    "discord",
    askingElsewhere(
      async () => others.map((each) => each.one),
      () => clock.now,
      (place) => off.includes(place),
    ),
  );
  const live = () => new AbortController().signal;
  /** What a line says of an account in a server. */
  const line = async (account: string, workspace = SERVER) => {
    const said = await writersOf({ writers }, [{ workspace, account }], live());
    return said({ workspace, account }).says;
  };
  /** What a line says of whoever wrote a message at Discord (`accountsOf`). */
  const wrote = async (id: string, server: string | undefined) => {
    const accounts = accountsOf(id, server);
    const said = await writersOf({ writers }, accounts, live());
    return mostSaid(accounts.map(said)).says;
  };
  return { clock, writers, line, wrote };
}

describe("who wrote, asked of the account's other consoles (ADR-0394)", () => {
  it("says of each console what it knows, by its name, and of nobody that they supervise the account", async () => {
    const home = consoleOf({ host: "home.example", told: [] });
    // It says more than a console may be believed of: a supervisor, and the account's manager.
    const a = consoleOf({
      host: "a.example",
      knows: {
        [KIM]: person("kim", { supervisor: true, administrator: true, line: "manager" }),
        [LEE]: { ...person("lee, a supervisor of yours"), kind: "agent" },
      },
    });
    const b = consoleOf({ host: "b.example", knows: { [KIM]: person("kim-b") } });
    const alone = asking(home, [a]);
    expect(await alone.line(KIM)).toBe(
      " (@kim at a.example, an administrator there, no supervisor of yours)",
    );
    // A login that is not shaped as one is not written.
    expect(await alone.line(LEE)).toBe(
      " (somebody at a.example, an agent account there, no supervisor of yours)",
    );
    expect(await alone.line("600000000000000039")).toBe(" (no member a.example knows)");
    expect(await asking(home, [a, b]).line(KIM)).toBe(
      " (@kim at a.example, an administrator there, no supervisor of yours; @kim-b at b.example, a member there, no supervisor of yours)",
    );
    // One that knows them not says nothing against one that does.
    expect(await asking(home, [b, a]).line(LEE)).toContain("somebody at a.example");
  });

  it("asks no other console of whoever the account's own knows by any server, and waits for none", async () => {
    const home = consoleOf({ host: "home.example", knows: { [KIM]: person("kim") } });
    const a = consoleOf({
      host: "a.example",
      told: [SERVER, SERVER2],
      knows: { [KIM]: person("kim-there") },
    });
    a.at.hangs = true;
    const { wrote } = asking(home, [a]);
    const began = Date.now();
    // In the server its own console is told of, in the one that is the other's, and directly.
    for (const server of [SERVER, SERVER2, undefined]) {
      expect(await wrote(KIM, server)).toBe(" (@kim in the console, no supervisor of yours)");
    }
    expect(a.at.asked).toEqual([]);
    expect(Date.now() - began).toBeLessThan(ELSEWHERE_MS);
  });

  it("hears another console in a server its own is told of too, of whoever its own knows nobody for", async () => {
    const home = consoleOf({ host: "home.example" });
    const a = consoleOf({ host: "a.example", knows: { [KIM]: person("kim") } });
    const { wrote } = asking(home, [a]);
    expect(await wrote(KIM, SERVER)).toBe(
      " (@kim at a.example, a member there, no supervisor of yours)",
    );
    expect(await wrote(LEE, SERVER)).toBe(" (no member the console knows)");
    a.at.fails = new ApiError(0, "network", "The console could not be reached.");
    expect(await wrote("600000000000000033", SERVER)).toBe(" (no member the console knows)");
  });

  it("asks one of whoever writes in a server it is told of, and hears nothing of it about another", async () => {
    const home = consoleOf({ host: "home.example", told: [] });
    const a = consoleOf({ host: "a.example", told: [SERVER2], knows: { [KIM]: person("kim") } });
    const { wrote } = asking(home, [a]);
    expect(await wrote(KIM, SERVER)).toBe("");
    expect(await wrote(LEE, SERVER)).toBe("");
    expect(a.at.asked).toEqual([[{ workspace: SERVER, account: "0" }]]);
    expect(await wrote(KIM, SERVER2)).toContain("@kim at a.example");
    expect(await wrote(LEE, SERVER2)).toBe(" (no member a.example knows)");
    expect(a.at.asked.slice(1).flat()).toEqual([
      { workspace: SERVER2, account: "0" },
      { workspace: SERVER2, account: KIM },
      { workspace: SERVER2, account: LEE },
    ]);
  });

  it("hears of one writer of two messages read at once, for the one in that console's server alone", async () => {
    const home = consoleOf({ host: "home.example", told: [] });
    const a = consoleOf({ host: "a.example", told: [SERVER2] });
    const { writers } = asking(home, [a]);
    const [here, there] = [accountsOf(LEE, SERVER), accountsOf(LEE, SERVER2)];
    const said = await writersOf({ writers }, [...here, ...there], new AbortController().signal);
    expect(JSON.stringify(here.map(said))).not.toContain("a.example");
    expect(JSON.stringify(there.map(said))).toContain(" (no member a.example knows)");
  });

  it("asks one of whoever writes directly, and hears that they are a member there and never that they are none", async () => {
    const home = consoleOf({ host: "home.example", told: [] });
    const a = consoleOf({ host: "a.example", told: [SERVER2], knows: { [KIM]: person("kim") } });
    const { wrote } = asking(home, [a]);
    expect(await wrote(KIM, undefined)).toBe(
      " (@kim at a.example, a member there, no supervisor of yours)",
    );
    expect(await wrote(LEE, undefined)).toBe("");
    a.at.fails = new ApiError(0, "network", "The console could not be reached.");
    expect(await wrote(LEE, undefined)).toBe("");
  });

  it("goes by the sign-in at a console that answers, where another one there is taken no more", async () => {
    const home = consoleOf({ host: "home.example", told: [] });
    const [old, good] = [
      consoleOf({ host: "a.example", knows: { [KIM]: person("kim") } }),
      consoleOf({ host: "a.example", knows: { [KIM]: person("kim") } }),
    ];
    const former = { ...old, one: { ...old.one, account: "mira-before" } };
    const { clock, line } = asking(home, [former, good]);
    const said = " (@kim at a.example, a member there, no supervisor of yours)";
    expect(await line(KIM)).toBe(said);
    old.at.fails = new ApiError(401, "auth.required", "Sign in.");
    for (let minute = 0; minute < 12; minute += 2) {
      expect(await line(KIM)).toBe(said);
      clock.now += 2 * MINUTE;
    }
  });

  it("tells a console that is not told of a workspace nobody who writes there, and asks it of that one again after a while", async () => {
    const home = consoleOf({ host: "home.example", told: [] });
    const a = consoleOf({ host: "a.example", told: [SERVER2] });
    const { clock, line } = asking(home, [a]);
    expect(await line(KIM)).toBe("");
    expect(await line(LEE)).toBe("");
    expect(a.at.asked).toEqual([[{ workspace: SERVER, account: "0" }]]);
    clock.now += 11 * MINUTE;
    a.at.told.push(SERVER);
    expect(await line(KIM)).toBe(" (no member a.example knows)");
    expect(a.at.asked.slice(1)).toEqual([
      [{ workspace: SERVER, account: "0" }],
      [{ workspace: SERVER, account: KIM }],
    ]);
  });

  it("says apart that a console told of the workspace could not be asked, waits for it no more for a while, and says nothing of one that never was", async () => {
    const home = consoleOf({ host: "home.example", told: [] });
    const a = consoleOf({ host: "a.example", knows: { [KIM]: person("kim") } });
    const { clock, line } = asking(home, [a]);
    a.at.fails = new ApiError(0, "network", "The console could not be reached.");
    expect(await line(KIM)).toBe("");
    clock.now += 2 * MINUTE;
    a.at.fails = undefined;
    expect(await line(KIM)).toContain("@kim at a.example");
    a.at.fails = new ApiError(0, "network", "The console could not be reached.");
    expect(await line(KIM)).toBe(" (a.example did not say who)");
    const asked = a.at.asked.length;
    expect(await line(LEE)).toBe(" (a.example did not say who)");
    expect(a.at.asked).toHaveLength(asked);
    // One of before this question refuses it: it is not asked at every message.
    const old = consoleOf({ host: "old.example" });
    old.at.fails = new ApiError(404, "agent.not_found", "The agent account was not found.");
    const late = asking(home, [old]);
    expect(await late.line(KIM)).toBe("");
    late.clock.now += 5 * MINUTE;
    expect(await late.line(KIM)).toBe("");
    expect(old.at.asked).toHaveLength(1);
  });

  it("asks nothing of one its host has too many of", async () => {
    const a = consoleOf({ host: "a.example", knows: { [KIM]: person("kim") } });
    const over = { ...a, one: { ...a.one, unasked: "not asked" } };
    expect(await asking(consoleOf({ host: "home.example", told: [] }), [over]).line(KIM)).toBe("");
    expect(a.at.asked).toEqual([]);
  });

  it("asks nothing of a console the account turned off", async () => {
    const a = consoleOf({ host: "a.example:8443", knows: { [KIM]: person("kim") } });
    const { line } = asking(consoleOf({ host: "home.example", told: [] }), [a], ["a.example_8443"]);
    expect(await line(KIM)).toBe("");
    expect(a.at.asked).toEqual([]);
  });
});

describe("a writer another console knows, for whether a message wakes at once (ADR-0394)", () => {
  /** What wakes the account, whose bot is in both servers: each message a minute and a half after the one before. */
  const wokenBy = async (
    writers: ReturnType<typeof asking>["writers"],
    ...messages: readonly Record<string, unknown>[]
  ) => {
    const t = await standing({ writers, beats: true });
    await t.event(
      "GUILD_CREATE",
      serverOf({ id: SERVER2, channels: [{ id: CHANNEL2, type: 0, last_message_id: null }] }),
    );
    const woke: boolean[] = [];
    for (const [each, message] of messages.entries()) {
      const before = t.raised.length;
      await t.event(
        "MESSAGE_CREATE",
        typed({
          id: idAt(9_000_000 - each * 1000),
          author: { id: KIM, bot: false },
          mentions: [{ id: BOT }],
          ...message,
        }),
      );
      await t.pass(90_000);
      woke.push(t.raised.slice(before).some((wake) => wake.key !== "discord:outside"));
    }
    t.stop.abort();
    await t.ended;
    return woke;
  };
  const inTheirs = { guild_id: SERVER2, channel_id: CHANNEL2 };
  const directly = { guild_id: undefined, channel_id: DIRECT, mentions: [] };

  it("leaves whoever writes in no server of that console's to wake as before the sign-in there", async () => {
    const home = consoleOf({ host: "home.example", told: [] });
    const theirs = consoleOf({ host: "a.example", told: [SERVER2] });
    const { writers } = asking(home, [theirs]);
    expect(await wokenBy(writers, {})).toEqual([true]);
    expect(await wokenBy(writers, directly)).toEqual([true]);
    // In that console's own server whoever it knows nobody for is outside, and in no other place
    // for it: what was said of a writer there is not carried over.
    expect(await wokenBy(writers, inTheirs, {}, directly)).toEqual([false, true, true]);
  });

  it("wakes at once for a member of that console who writes in its server or directly", async () => {
    const home = consoleOf({ host: "home.example", told: [] });
    const theirs = consoleOf({
      host: "a.example",
      told: [SERVER2],
      knows: { [KIM]: person("kim") },
    });
    const { writers } = asking(home, [theirs]);
    expect(await wokenBy(writers, inTheirs, directly)).toEqual([true, true]);
    // Where its own console is told of a server of its own, whoever it knows nobody for is
    // outside wherever they write, but for a member of the console whose server that is.
    const told = asking(consoleOf({ host: "home.example" }), [theirs]).writers;
    expect(await wokenBy(told, {}, inTheirs, directly)).toEqual([false, true, true]);
  });

  it("goes by a member of its own console wherever they write, and by anybody else where it was said of them", async () => {
    const t = await standing({ beats: true });
    const outside = outsidersOf(t.host, DISCORD_OUTSIDE);
    outside.stands(KIM, "member", true, SERVER);
    outside.stands(LEE, "elsewhere", true, SERVER2);
    expect([SERVER, SERVER2].map((server) => outside.stood(KIM, server))).toEqual([
      "member",
      "member",
    ]);
    expect([SERVER, SERVER2].map((server) => outside.stood(LEE, server))).toEqual([
      undefined,
      "elsewhere",
    ]);
    t.stop.abort();
    await t.ended;
  });

  it("asks again of a writer in that console's server who a moment ago was asked of for another", async () => {
    const theirs = consoleOf({
      host: "a.example",
      told: [SERVER2],
      knows: { [KIM]: person("kim") },
    });
    const { writers } = asking(consoleOf({ host: "home.example", told: [] }), [theirs]);
    const t = await standing({ writers, beats: true });
    const live = new AbortController().signal;
    const there = accountsOf(KIM, SERVER2);
    expect(await consoleStands(t.host, accountsOf(KIM, SERVER), [], live)).toBe("unknown");
    const said = await writersOf(askedOnce(t.host), there, live);
    expect(JSON.stringify(there.map(said))).toContain("@kim at a.example");
    t.stop.abort();
    await t.ended;
  });
});

describe("how often a writer another console knows wakes an account (ADR-0394)", () => {
  /** So many messages a minute and a half apart, each once its writer was quiet: how many woke. */
  const wokenBy = async (t: Awaited<ReturnType<typeof standing>>, writer: string, many: number) => {
    const before = t.raised.length;
    for (let each = 0; each < many; each += 1) {
      await t.event(
        "MESSAGE_CREATE",
        typed({
          id: idAt(9_000_000 - each * 1000),
          author: { id: writer, bot: false },
          mentions: [{ id: BOT }],
        }),
      );
      await t.pass(90_000);
    }
    return t.raised.slice(before).filter((wake) => wake.key !== "discord:outside").length;
  };
  // Two workspaces in one server: Kim is a member of the first alone, and all the second says of
  // them is that they are none of its own.
  const first = () => consoleOf({ host: "one.example", knows: { [KIM]: person("kim") } });
  const second = () => consoleOf({ host: "two.example" });
  const elsewhere = () => consoleOf({ host: "home.example", told: [] });
  const many = OUTSIDERS_AN_HOUR + 5;

  it("wakes an account at home in their workspace at every message, and one that is a member there at once within the bounds outsiders have", async () => {
    const atHome = await standing({ writers: asking(first(), [second()]).writers, beats: true });
    expect(await wokenBy(atHome, KIM, many)).toBe(many);
    atHome.stop.abort();
    await atHome.ended;

    const there = await standing({
      writers: asking(elsewhere(), [second(), first()]).writers,
      beats: true,
    });
    expect(await wokenBy(there, KIM, many)).toBe(OUTSIDERS_AN_HOUR);
    expect(there.lines(0).join("\n")).toContain(
      "@kim at one.example, a member there, no supervisor of yours",
    );
    there.stop.abort();
    await there.ended;
  });

  it("gathers whoever is no member of any of them, and whoever one that is told of the server could not be asked of", async () => {
    const [one, two] = [first(), second()];
    const t = await standing({ writers: asking(elsewhere(), [one, two]).writers, beats: true });
    expect(await wokenBy(t, LEE, 1)).toBe(0);
    one.at.fails = new ApiError(0, "network", "The console could not be reached.");
    expect(await wokenBy(t, KIM, 1)).toBe(0);
    t.stop.abort();
    await t.ended;
  });
});
