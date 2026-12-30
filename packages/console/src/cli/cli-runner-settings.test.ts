import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeChild } from "../runner/testing/child.js";
import { EXIT } from "./cli.js";
import type { RunnerHost } from "./runner-host.js";
import { ME, PERSON, WHEN } from "./testing/board.js";
import { type Answer, fakeConsole, MISSING, NO_LISTENS, refusalOf } from "./testing/cli.js";

// The whole `console runner` over a console whose answers change (ADR-0385): what it runs with,
// beat by beat, where the account's settings are read, are not, or hold what this command does
// not know.

const MIRA = {
  ...ME,
  person: { ...PERSON, login: "acme-mira", name: "Mira", kind: "agent", handle: "mira" },
  agent: null,
  session: { kind: "command", name: "console on mac-mini" },
};
const SETTINGS = "GET /api/v1/agents/me/settings";
const BEAT = "PUT /api/v1/agents/me/runner";
const LEFT = "GET /api/v1/agents/me/runner/left";
const KEPT = "work/runner-settings.json";

/** What each product of this machine answers when asked for its version; nothing for one that is not on it. */
type Products = Readonly<Record<string, string>>;
const CLAUDE = { claude: "2.1.300 (Claude Code)" };
const BOTH = { ...CLAUDE, codex: "codex-cli 0.180.0" };

/**
 * The runner of the command, going: a machine with the products and the files a test names, a
 * console that answers as it says and may change its answers, and a clock that goes a heartbeat
 * at a time.
 */
async function going(start: {
  readonly settings: Answer;
  /** How many times the settings were said anew, as the heartbeat's answer has it. */
  readonly revision?: number;
  readonly products?: Products;
  readonly files?: Readonly<Record<string, string>>;
  readonly version?: string;
}) {
  const files = new Map(Object.entries(start.files ?? {}));
  let products: Products = start.products ?? BOTH;
  let clock = Date.parse(WHEN);
  const table: Record<string, Answer | Answer[]> = {
    "GET /api/v1/me": { body: MIRA },
    [SETTINGS]: start.settings,
    "GET /api/v1/agents/me/secrets": { body: { items: [] } },
    // Nothing was left by the console's own, and what this one leaves is taken (ADR-0392).
    [LEFT]: { body: { held: false, state: null, kept: {}, behind: null } },
    "PUT /api/v1/agents/me/runner/left": { body: { taken: true } },
    "GET /api/v1/agents/me/listens": NO_LISTENS,
    "GET /api/v1/agents/me/signals/stream?after=4": MISSING,
    "GET /api/v1/agents/me/signals/stream?after=2": MISSING,
  };
  const says = (revision: number, elsewhere = false): void => {
    const body = {
      latest: 4,
      delivered: 4,
      settings: { model: null, effort: null },
      state: "running",
      listens: 0,
      settingsRevision: revision,
    };
    table[BEAT] = elsewhere ? [{ body: { ...body, elsewhere: true } }, { body }] : { body };
  };
  says(start.revision ?? 1);
  const { calls, cli } = fakeConsole(table);
  const asked: string[] = [];
  const host: RunnerHost = {
    cwd: "/home/mira/desk",
    os: "Darwin 24.1.0",
    user: "mira",
    // A product that is on the machine says its version, and one that is not does not start.
    spawn: (command, args) => {
      asked.push([command, ...args].join(" "));
      const child = fakeChild();
      const version = products[command];
      if (version === undefined) {
        child.exits(null, null, "ENOENT");
      } else {
        if (args[0] === "--version") {
          child.says(version);
        }
        child.exits(0);
      }
      return child.child;
    },
    readText: async (path) => files.get(path.replaceAll("\\", "/")),
    writePrivate: async () => undefined,
    replacePrivate: async (path, text) => {
      files.set(path.replaceAll("\\", "/"), text);
    },
    remove: async () => undefined,
    socket: () => {
      throw new Error("no socket is opened here");
    },
    untilStopped: () => stop.promise,
    random: () => 0.5,
  };
  const stop = Promise.withResolvers<void>();
  const lines: string[] = [];
  const ended = cli("runner", {
    hostname: "mac-mini",
    version: start.version ?? "0.9.0",
    now: () => clock,
    stdout: (text) => {
      lines.push(text);
    },
    runner: host,
  });
  const beats = () => calls.filter((call) => call.key === BEAT);
  const heard = async (more: number): Promise<void> => {
    await expect.poll(() => beats().length, { timeout: 15_000 }).toBeGreaterThanOrEqual(more);
  };
  await heard(1);
  return {
    files,
    lines: () => lines.join(""),
    /** How many of the runner's lines hold `words`. */
    said: (words: string) => lines.filter((line) => line.includes(words)).length,
    /** How often the console was asked for the settings. */
    reads: () => calls.filter((call) => call.key === SETTINGS).length,
    /** How often it was asked for what the console's own runner left (ADR-0392). */
    lefts: () => calls.filter((call) => call.key === LEFT).length,
    /** Answers that once, and the next heartbeat with the account being another runner's. */
    leaves: (state: Record<string, unknown>, revision: number) => {
      const nothing = { held: false, state: null, kept: {}, behind: null };
      table[LEFT] = [{ body: { ...nothing, state } }, { body: nothing }];
      says(revision, true);
    },
    /** The programs that were started, each with its words. */
    asked,
    /** The driver each heartbeat said, in order. */
    drivers: () =>
      beats().map((call) => (call.body as { product: { driver: string } }).product.driver),
    /** How many runners began: each says so once. */
    runners: () => lines.filter((line) => line.includes("the runner is there: ")).length,
    answers: (settings: Answer | Answer[], revision: number) => {
      table[SETTINGS] = settings;
      says(revision);
    },
    has: (now: Products) => {
      products = now;
    },
    /** Lets `count` heartbeats go by, each half a minute after the one before. */
    beat: async (count = 1): Promise<void> => {
      for (let gone = 0; gone < count; gone += 1) {
        const before = beats().length;
        clock += 30_000;
        await vi.advanceTimersByTimeAsync(30_000);
        await heard(before + 1);
      }
      // What the last of them had the runner do is through.
      for (let turn = 0; turn < 50; turn += 1) {
        await new Promise((resolve) => setImmediate(resolve));
      }
    },
    stop: async (): Promise<void> => {
      stop.resolve();
      await ended;
    },
  };
}

const said = (settings: unknown, revision = 1, more: Record<string, unknown> = {}): Answer => ({
  body: { settings, revision, moved: true, updatedAt: null, ...more },
});
const AWAY = refusalOf(500, "internal", "Something went wrong.");

describe("a runner over the account's settings as they change (ADR-0385)", () => {
  beforeEach(() => {
    // The runner's own beats alone: whatever waits for an answer goes by the machine's clock.
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("goes on by the desk's file while the settings cannot be read and none were kept, and takes them once they are", async () => {
    const runner = await going({
      settings: AWAY,
      files: { "runner.json": JSON.stringify({ driver: "claude" }) },
    });
    await runner.beat(4);
    // Nothing was read, so nothing changed: one runner, which says once why.
    expect(runner.runners()).toBe(1);
    expect(runner.said("changed since the runner started")).toBe(0);
    expect(runner.said("the runner runs with what runner.json says until")).toBe(1);
    expect(new Set(runner.drivers())).toEqual(new Set(["claude"]));
    runner.answers(said({ driver: "codex" }), 1);
    await runner.beat(2);
    expect(runner.runners()).toBe(2);
    expect(runner.drivers().at(-1)).toBe("codex");
    await runner.stop();
  });

  it("leaves out a key alone whose word it does not know, with none kept, and names it once", async () => {
    const runner = await going({
      settings: said({ driver: "codex", conversation: "monthly", tone: "calm" }),
    });
    await runner.beat(4);
    expect(runner.runners()).toBe(1);
    expect(new Set(runner.drivers())).toEqual(new Set(["codex"]));
    expect(
      runner.said(
        "the account's settings hold what this release does not read, left out here: conversation, tone. The rest of them counts",
      ),
    ).toBe(1);
    expect(runner.said("could not be asked")).toBe(0);
    expect(runner.lines()).not.toContain("monthly");
    await runner.stop();
  });

  it("takes the rest of a change beside a word it does not know, with a copy kept", async () => {
    const runner = await going({
      settings: said({ driver: "claude" }, 5),
      revision: 5,
      files: { [KEPT]: JSON.stringify({ revision: 5, settings: { driver: "claude" } }) },
    });
    runner.answers(said({ driver: "codex", conversation: "monthly" }, 6), 6);
    await runner.beat(4);
    expect(runner.runners()).toBe(2);
    expect(runner.drivers().at(-1)).toBe("codex");
    expect(runner.said("left out here: conversation.")).toBe(1);
    expect(runner.said("could not be asked")).toBe(0);
    expect(JSON.parse(runner.files.get(KEPT) ?? "")).toEqual({
      revision: 6,
      settings: { driver: "codex" },
    });
    await runner.stop();
  });

  it("takes a change it found with nothing asked again between the two runners, whatever the console then answers", async () => {
    const runner = await going({ settings: said({ driver: "claude" }) });
    // Read once by the look, and refused from then on.
    runner.answers(
      [said({ driver: "codex" }, 2), refusalOf(429, "request.too_many", "Too many.")],
      2,
    );
    await runner.beat(3);
    expect(runner.runners()).toBe(2);
    expect(runner.drivers().at(-1)).toBe("codex");
    await runner.stop();
  });

  it("goes on through refusals of a change it was told of, says each once, asks once a heartbeat, and takes it once it is answered", async () => {
    const runner = await going({ settings: said({ driver: "claude" }) });
    const before = runner.reads();
    runner.answers(refusalOf(403, "agent.not_yours", "Not yours."), 2);
    await runner.beat(5);
    runner.answers(refusalOf(429, "request.too_many", "Too many."), 2);
    await runner.beat(5);
    expect(runner.runners()).toBe(1);
    expect(runner.reads() - before).toBe(10);
    for (const code of ["agent.not_yours", "request.too_many"]) {
      expect(
        runner.said(
          `the console did not answer the account's settings (${code}): the runner goes on with those it runs with`,
        ),
      ).toBe(1);
    }
    runner.answers(said({ driver: "codex" }, 2), 2);
    await runner.beat(1);
    expect(runner.runners()).toBe(2);
    expect(runner.drivers().at(-1)).toBe("codex");
    await runner.stop();
  });

  it("holds to a change it found where the console cannot be asked meanwhile, and lets go of one taken back", async () => {
    const runner = await going({ settings: AWAY, revision: 3 });
    // Said to have changed and not to be read: nothing is taken for a change.
    await runner.beat(2);
    expect(runner.runners()).toBe(1);
    // Read now, and what the runner has already: another count, and one runner more.
    runner.answers(said({}, 3), 3);
    await runner.beat(1);
    expect(runner.runners()).toBe(2);
    // The same count says the same, whatever the route would answer.
    runner.answers(AWAY, 3);
    await runner.beat(3);
    expect(runner.runners()).toBe(2);
    expect(runner.said("could not be asked")).toBe(1);
    await runner.stop();
  });

  it("starts by what it last read where the settings name a driver it does not have, and by nothing where it never read any", async () => {
    // Nothing kept: no product is guessed, and the version that may have it is said.
    for (const [settings, word] of [
      [
        { driver: "lathe" },
        "the account's settings name the driver lathe, which this command does not have",
      ],
      [
        { driver: { name: "lathe" } },
        "the account's settings name the driver in a word this command does not read",
      ],
    ] as const) {
      const at = fakeConsole(
        { "GET /api/v1/me": { body: MIRA }, [SETTINGS]: said(settings) },
        { version: "0.9.4" },
      );
      const asked: string[] = [];
      const refused = await at.cli("runner", {
        version: "0.9.0",
        exit: EXIT.failed,
        runner: {
          cwd: "/home/mira/desk",
          os: "Darwin 24.1.0",
          user: "mira",
          spawn: (command) => {
            asked.push(command);
            return fakeChild().child;
          },
          readText: async () => undefined,
          writePrivate: async () => undefined,
          replacePrivate: async () => {
            throw new Error("settings that cannot be run with are not kept");
          },
          remove: async () => undefined,
          socket: () => {
            throw new Error("no socket is opened here");
          },
          untilStopped: () => new Promise(() => undefined),
          random: () => 0.5,
        },
      });
      expect(refused.err()).toContain(word);
      expect(refused.err()).toContain(
        "Nothing was started: the console is 0.9.4 and this command 0.9.0, so install that version, which may have it (npm install -g @skillcdn/console@0.9.4), or put them right with console agent settings",
      );
      expect(asked).toEqual([]);
    }
    // With a copy kept there is a runner, which says what is wrong and takes the next good word.
    const kept = JSON.stringify({ revision: 5, settings: { driver: "codex" } });
    const runner = await going({
      settings: said({ driver: "lathe" }, 6),
      revision: 6,
      files: { [KEPT]: kept },
    });
    expect(
      runner.said("does not have. It has: ") &&
        runner.said("the runner starts with the settings it last read"),
    ).toBe(1);
    await runner.beat(3);
    expect(runner.runners()).toBe(1);
    expect(new Set(runner.drivers())).toEqual(new Set(["codex"]));
    expect(runner.files.get(KEPT)).toBe(kept);
    // Asked for at the start and at the first look, and not with every beat they stand so.
    expect(runner.reads()).toBe(2);
    // Said anew once more and not to be read just then: what is wrong is not taken for put right.
    for (const answer of [AWAY, refusalOf(429, "request.too_many", "Too many.")]) {
      runner.answers(answer, 7);
      await runner.beat(2);
    }
    expect(runner.said("as the runner was started with them again")).toBe(0);
    expect(runner.runners()).toBe(1);
    runner.answers(said({ driver: "claude" }, 7), 7);
    await runner.beat(2);
    expect(runner.drivers().at(-1)).toBe("claude");
    await runner.stop();
  });

  it("takes no change to a product that does not answer on this machine, says so once, and takes it once it does", async () => {
    const runner = await going({ settings: said({ driver: "claude" }), products: CLAUDE });
    runner.answers(said({ driver: "codex" }, 2), 2);
    await runner.beat(4);
    expect(runner.runners()).toBe(1);
    expect(new Set(runner.drivers())).toEqual(new Set(["claude"]));
    expect(
      runner.said(
        "the account's settings name the driver codex, and Codex did not say its version on this machine: it is not installed where the runner looks for programs, or does not start there: the runner goes on with the settings it was started with",
      ),
    ).toBe(1);
    // Asked once for the change, and not with every beat, the product and the console alike.
    expect(runner.asked.filter((line) => line === "codex --version")).toHaveLength(1);
    expect(runner.reads()).toBe(2);
    // Another change that is good is taken at once.
    runner.answers(said({ driver: "claude", conversation: "daily" }, 3), 3);
    await runner.beat(2);
    expect(runner.runners()).toBe(2);
    expect(runner.drivers().at(-1)).toBe("claude");
    // Installed meanwhile, the product is found by a later look, with nothing said anew.
    runner.answers(said({ driver: "codex" }, 4), 4);
    await runner.beat(2);
    expect(runner.runners()).toBe(2);
    runner.has(BOTH);
    await runner.beat(10);
    expect(runner.runners()).toBe(3);
    expect(runner.drivers().at(-1)).toBe("codex");
    await runner.stop();
  });

  it.each([
    [
      "acp",
      { driver: "acp" },
      "which lacks the command of its product, which this machine's runner.json names",
    ],
    ["claude-cloud", { driver: "claude-cloud" }, "which lacks the session it works in"],
  ])(
    "takes no change to %s without what it needs to begin, and says what that is",
    async (_name, settings, words) => {
      const runner = await going({ settings: said({ driver: "claude" }) });
      runner.answers(said(settings, 2), 2);
      await runner.beat(3);
      expect(runner.runners()).toBe(1);
      expect(runner.said(words)).toBe(1);
      await runner.stop();
    },
  );

  it("asks what the console's own left before every runner it begins, the settings a machine's before and after (ADR-0392)", async () => {
    const runner = await going({ settings: said({ driver: "codex" }) });
    expect(runner.lefts()).toBe(1);
    // To the console and back while the machine slept: the count alone tells of it.
    runner.answers(said({ driver: "codex" }, 3), 3);
    await runner.beat(1);
    expect(runner.runners()).toBe(2);
    expect(runner.lefts()).toBe(2);
    // Or its word alone does, the count being the one it knows.
    runner.leaves({ delivered: 4, driver: "codex", kept: [3] }, 3);
    await runner.beat(2);
    expect(runner.runners()).toBe(3);
    expect(runner.lefts()).toBe(3);
    expect(runner.said("the account is another runner's by now")).toBe(1);
    expect(JSON.parse(runner.files.get("work/runner-state.json") ?? "")).toMatchObject({
      kept: [[3, 3]],
    });
    await runner.stop();
  });

  it("ends where the settings put the account at the console, waits without a word to it, and goes on once it is a machine's again (ADR-0380)", async () => {
    vi.useFakeTimers({
      toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"],
    });
    const waits = "this runner hands its agent nothing and waits";
    const runner = await going({ settings: said({ driver: "codex" }) });
    // A product that is not on this machine, and need not be: it is the console's to run.
    runner.answers(said({ runs: "hosted", driver: "codex-cloud" }, 2), 2);
    await runner.beat();
    await expect.poll(() => runner.said(waits), { timeout: 15_000 }).toBe(1);
    const beats = runner.drivers().length;
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(runner.drivers()).toHaveLength(beats);
    expect(runner.reads()).toBeGreaterThan(5);
    expect(runner.said(waits)).toBe(1);
    expect(runner.runners()).toBe(1);
    runner.answers(said({ driver: "claude" }, 3), 3);
    await vi.advanceTimersByTimeAsync(60_000);
    await expect.poll(() => runner.runners(), { timeout: 15_000 }).toBe(2);
    await expect.poll(() => runner.drivers().at(-1), { timeout: 15_000 }).toBe("claude");
    await runner.stop();
  });

  it("starts another product than the file's by its ordinary command, and says whose words the file's are", async () => {
    const file = {
      product: { command: "C:\\apps\\claude.exe" },
      permissions: "bypassPermissions",
    };
    const runner = await going({
      settings: said({ driver: "codex" }),
      products: { ...BOTH, "C:\\apps\\claude.exe": "2.1.300 (Claude Code)" },
      files: { "runner.json": JSON.stringify(file) },
    });
    expect(runner.asked).toContain("codex --version");
    expect(runner.asked.filter((line) => line.startsWith("C:"))).toEqual([]);
    expect(
      runner.said(
        'product and permissions in runner.json are for the driver claude, since the file names none, and the account\'s settings name codex: its product is started by its ordinary command, in the permission mode of its driver. For words of this machine on that product, the file names "driver": "codex" beside them',
      ),
    ).toBe(1);
    // Back to the product the file is for: its words count again.
    runner.answers(said({ driver: "claude" }, 2), 2);
    await runner.beat(2);
    expect(runner.asked).toContain("C:\\apps\\claude.exe --version");
    await runner.stop();
  });
});
