import { describe, expect, it } from "vitest";
import { ApiError } from "../client.js";
import type { OtherConsole } from "./consoles.js";
import { alsoElsewhere, askingElsewhere } from "./consoles-writers.js";
import { OUTSIDERS_AN_HOUR } from "./messenger-outsiders.js";
import { mostSaid, writersOf } from "./messenger-writers.js";
import { BOT, SERVER } from "./testing/discord.js";
import { idAt, typed } from "./testing/discord-frames.js";
import { standing } from "./testing/discord-source.js";
import type { WakeAccount, WakeWriter } from "./types.js";

// Who wrote at a messenger the account's own console is told nothing of, as the other consoles
// the account is a member of say it (ADR-0394). Nobody here is anyone: the ids are the tests' own.

const MINUTE = 60_000;
const KIM = "600000000000000031";
const LEE = "600000000000000032";
const SERVER2 = "800000000000000002";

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
      writers: async ({ accounts }: { readonly accounts: readonly WakeAccount[] }) => {
        at.asked.push([...accounts]);
        if (at.fails !== undefined) {
          throw at.fails;
        }
        return { items: answers(accounts) };
      },
    },
  } as unknown as OtherConsole;
  return { one, at, answers };
}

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
    return said({ workspace, account });
  };
  return { clock, writers, line };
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

  it("asks nobody else where the account's own console is told of the workspace, and stands behind it of one in several", async () => {
    const home = consoleOf({ host: "home.example", knows: { [KIM]: person("kim") } });
    const a = consoleOf({
      host: "a.example",
      told: [SERVER, SERVER2],
      knows: { [KIM]: person("kim-there") },
    });
    const { line, writers } = asking(home, [a]);
    expect(await line(KIM)).toBe(" (@kim in the console, no supervisor of yours)");
    expect(await line(LEE)).toBe(" (no member the console knows)");
    expect(a.at.asked).toEqual([]);
    const both = [SERVER2, SERVER].map((workspace) => ({ workspace, account: KIM }));
    const said = await writersOf({ writers }, both, new AbortController().signal);
    expect(mostSaid(both.map(said))).toBe(" (@kim in the console, no supervisor of yours)");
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

  it("asks nothing of a console the account turned off", async () => {
    const a = consoleOf({ host: "a.example:8443", knows: { [KIM]: person("kim") } });
    const { line } = asking(consoleOf({ host: "home.example", told: [] }), [a], ["a.example_8443"]);
    expect(await line(KIM)).toBe("");
    expect(a.at.asked).toEqual([]);
  });
});

describe("a writer another console knows, for whether a message wakes at once (ADR-0394)", () => {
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
