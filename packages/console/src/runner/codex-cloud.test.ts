import { describe, expect, it } from "vitest";
import { runnerLine } from "../components/runner-line.js";
import { KOREAN } from "../i18n/index.js";
import { cloudArguments, createCodexCloudDriver } from "./codex-cloud.js";
import type { DriverHost, Scratch } from "./registry.js";
import { fakeChild } from "./testing/child.js";
import { CLOUD_REFUSALS, type CloudTurn, codexCloud } from "./testing/codex-cloud.js";
import type { DriverEvent, DriverMessage, DriverSession, Picture, StartOptions } from "./types.js";

// The `codex-cloud` driver against a stand-in for `codex exec --cloud`
// (`testing/codex-cloud.ts`): a call a turn, which the stand-in answers as the real command
// answered when it was run signed in (0.180.0-alpha.5.1, 2026-12-28), and refuses as that one
// refused. A row of the tables below says where its words were never seen and are invented:
// the usage limit, a sign-in that ran out in a turn, and a call that was gone between the
// thread and the turn. Every id, path and environment here is invented.

const tick = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
/**
 * Waits for what the driver says, a turn of the loop at a time and by the clock: ten seconds,
 * and no count of turns. Some of what is waited for here comes of a real timer of a few
 * milliseconds, and a quiet machine runs through its turns of the loop before such a timer
 * fires: a wait that counted turns gave up on what was about to come.
 */
async function until(what: string, test: () => boolean): Promise<void> {
  const deadline = Date.now() + 10_000;
  while (!test()) {
    if (Date.now() > deadline) {
      throw new Error(`never: ${what}`);
    }
    await tick();
  }
}

const DESK = "/home/mira/desk";
const FOLDER = "/tmp/console-runner-a1";
const ENVIRONMENT = "env-desk-1";
/** An environment's name as the provider gives one: two ids of its own. */
const WHOLE = `0190a000-0000-7000-8000-00000000c0de~asenvcfg_${"0a".repeat(16)}`;
const PNG = new Uint8Array([137, 80, 78, 71]);
const THREAD = "0199c4d8-0000-7000-8000-00000000aaaa";
/** What every call ends with, before the dash that stands for the words on its standard input. */
const READS = ["--json", "--skip-git-repo-check"];

const message = (text: string, over: Partial<DriverMessage> = {}): DriverMessage => ({
  text,
  images: [],
  priority: "next",
  ...over,
});

type World = ReturnType<typeof codexCloud>;

function started(
  over: {
    on?: World;
    world?: Parameters<typeof codexCloud>[0];
    host?: Partial<DriverHost>;
    start?: Partial<StartOptions>;
  } = {},
) {
  const written = new Map<string, Uint8Array>();
  const folders = { made: 0, removed: 0 };
  const world =
    over.on ??
    codexCloud({
      environments: [ENVIRONMENT],
      exists: (path) => written.has(path),
      ...over.world,
    });
  const scratch = async (): Promise<Scratch> => {
    folders.made += 1;
    return {
      path: FOLDER,
      write: async (name, bytes) => {
        const full = `${FOLDER}/${name}`;
        written.set(full, bytes);
        return full;
      },
      remove: async () => {
        folders.removed += 1;
      },
    };
  };
  const driver = createCodexCloudDriver({
    spawn: world.spawn,
    cwd: DESK,
    scratch,
    cloud: { environment: ENVIRONMENT },
    // A message that is held is tried again at once, and held for as long as a test takes.
    timing: { holdMs: [1], holdAtMostMs: 600_000 },
    ...over.host,
  });
  const session = driver.start({
    cwd: DESK,
    env: { GIT_TOKEN: "not-a-real-token" },
    model: "gpt-6-luna",
    effort: "low",
    resume: undefined,
    ...over.start,
  });
  const events: DriverEvent[] = [];
  const read = (async () => {
    for await (const event of session.events) {
      // A line of the driver's own carries what a page says it with, whatever the test is of.
      if (
        event.type === "event" &&
        event.data?.line !== undefined &&
        runnerLine({ kind: event.kind, text: event.text, data: event.data }, KOREAN) === undefined
      ) {
        throw new Error(`no page says the line ${String(event.data.line)}`);
      }
      events.push(event);
    }
  })();
  return {
    world,
    driver,
    session,
    events,
    read,
    written,
    folders,
    count: (type: DriverEvent["type"]): number =>
      events.filter((event) => event.type === type).length,
    /** The lines of the driver's own, by their names, in order. */
    lines: (): string[] =>
      events.flatMap((event) =>
        event.type === "event" && typeof event.data?.line === "string" ? [event.data.line] : [],
      ),
    /** The calls of a turn, apart from what the driver asks the binary of itself. */
    calls: () => world.calls.filter((call) => call.args[0] === "exec"),
  };
}

describe("the words of a call", () => {
  const THREAD = "0199c4d8-0000-7000-8000-0000000000c1";

  it("begins a thread in the environment, with the model, the effort and the pictures", () => {
    expect(
      cloudArguments({
        thread: undefined,
        environment: "env-1",
        model: "gpt-6-luna",
        effort: "low",
        pictures: ["/tmp/a/picture-1.png", "/tmp/a/picture-2.jpg"],
      }),
    ).toEqual([
      "exec",
      "--cloud",
      "--env",
      "env-1",
      // An option follows the last picture: the flag takes every word up to one.
      "-i",
      "/tmp/a/picture-1.png",
      "-i",
      "/tmp/a/picture-2.jpg",
      ...READS,
      "-m",
      "gpt-6-luna",
      "--effort",
      "low",
      "-",
    ]);
  });

  it("goes on with a thread without the environment and the model, which the product refuses beside it", () => {
    expect(
      cloudArguments({
        thread: THREAD,
        environment: "env-1",
        model: "gpt-6-luna",
        effort: "medium",
        pictures: [],
      }),
    ).toEqual(["exec", "--cloud", "resume", THREAD, ...READS, "--effort", "medium", "-"]);
  });

  it("says nothing that was not chosen", () => {
    expect(
      cloudArguments({
        thread: undefined,
        environment: undefined,
        model: undefined,
        effort: undefined,
        pictures: [],
      }),
    ).toEqual(["exec", "--cloud", ...READS, "-"]);
  });
});

describe("the codex-cloud driver", () => {
  it("says that its product works away from the runner, and what it takes", () => {
    const { driver } = started();
    expect(driver.name).toBe("codex-cloud");
    expect(driver.desk).toBe("away");
    expect(driver.can).toEqual({
      steer: false,
      images: true,
      resume: true,
      set: true,
      holdsTaken: true,
    });
    expect(driver.signIn).toEqual({ renews: true });
  });

  it("offers the binary's models, and the levels of effort a turn there takes", async () => {
    const { driver } = started();
    expect(await driver.probe?.()).toEqual({
      version: "0.180.0-alpha.5.1",
      models: ["gpt-6-sol", "gpt-6-luna"],
      // The binary lists a fourth, which it refuses for a turn on its provider's machines.
      efforts: ["low", "medium", "high"],
    });
  });

  it("starts no process, and says what it runs with", async () => {
    const { world, events } = started();
    await until("what it runs with", () => events.length > 0);
    expect(world.calls).toEqual([]);
    expect(events).toEqual([
      { type: "running", model: "gpt-6-luna", effort: "low", version: null },
    ]);
  });

  it("hands a message over as one call: its words on the standard input, in a folder of its own, with no secret", async () => {
    const { world, session, events, calls, count, folders } = started();
    await session.send(message("Say ready."));
    await until("the turn's end", () => count("turn_completed") === 1);
    expect(calls()).toHaveLength(1);
    const [call] = calls();
    expect(call?.args).toEqual([
      "exec",
      "--cloud",
      "--env",
      ENVIRONMENT,
      ...READS,
      "-m",
      "gpt-6-luna",
      "--effort",
      "low",
      "-",
    ]);
    // Not the desk, and nothing the session was started with for the product.
    expect(call?.cwd).toBe(FOLDER);
    expect(call?.env).toEqual({});
    expect(call?.input).toBe("Say ready.");
    expect(call?.child.ended()).toBe(true);
    expect(folders.made).toBe(1);
    const [thread] = [...world.threads.values()];
    expect(thread?.turns).toEqual([
      { text: "Say ready.", pictures: 0, at: expect.any(Number), effort: "low", ended: "well" },
    ]);
    // The thread runs the model the call said, which the runner keeps with the conversation.
    expect(events.slice(1)).toEqual([
      { type: "conversation", id: thread?.id, model: "gpt-6-luna", unbegun: true },
      {
        type: "event",
        kind: "status",
        text: "The product started.",
        data: { line: "started", model: "gpt-6-luna", effort: "low", version: null },
      },
      { type: "taken", begins: true },
      { type: "event", kind: "assistant", text: "ready", data: { phase: "final_answer" } },
      // The product counts nothing of a turn there: no count is said, and none is zero.
      { type: "turn_completed", messages: 1, tokens: undefined },
    ]);
  });

  it("ends a call that stays once its turn is over, and goes on with what waits", async () => {
    const { world, session, calls, count } = started({
      host: { timing: { holdMs: [1], holdAtMostMs: 600_000, overMs: 5 } },
    });
    world.next({ stays: true });
    await session.send(message("One."));
    await session.send(message("Two."));
    await until("the second turn's end", () => count("turn_completed") === 2);
    expect(calls()[0]?.child.killed).toEqual(["SIGTERM"]);
    expect(calls()[1]?.child.killed).toEqual([]);
    expect(calls().map((call) => call.input)).toEqual(["One.", "Two."]);
  });

  it("says that a turn is over where the session is stopped while its call stays", async () => {
    const { world, session, count, events } = started();
    world.next({ stays: true });
    await session.send(message("One."));
    await until("the turn", () => count("taken") === 1);
    for (let ticks = 0; ticks < 5; ticks += 1) {
      await tick();
    }
    expect(count("turn_completed")).toBe(0);
    await session.stop();
    await until("the session's end", () => count("ended") === 1);
    expect(events.filter(({ type }) => type === "turn_completed")).toEqual([
      { type: "turn_completed", messages: 1, tokens: undefined },
    ]);
  });

  it("ends a call that stays once the product said that its turn failed, and is there for what is sent next", async () => {
    const world = codexCloud({ environments: [ENVIRONMENT] });
    const stays: ReturnType<typeof fakeChild>[] = [];
    let turn = 0;
    const { session, calls, count, events } = started({
      on: world,
      host: {
        timing: { holdMs: [1], holdAtMostMs: 600_000, overMs: 5 },
        // The first call says that its turn failed, and does not end by itself.
        spawn: (command, args, options) => {
          turn += args[0] === "exec" ? 1 : 0;
          if (args[0] !== "exec" || turn > 1) {
            return world.spawn(command, args, options);
          }
          const child = fakeChild({
            written: () => undefined,
            closed: () => {
              child.says(
                { type: "thread.started", thread_id: THREAD },
                { type: "turn.started" },
                { type: "turn.failed", error: { message: "The model is overloaded." } },
              );
            },
            signalled: (signal) => child.exits(null, signal),
          });
          stays.push(child);
          return child.child;
        },
      },
    });
    world.thread({ id: THREAD });
    await session.send(message("One."));
    await session.send(message("Two."));
    await until("the word that the turn failed", () => count("cannot_go_on") === 1);
    expect(stays[0]?.killed).toEqual(["SIGTERM"]);
    expect(events.some((event) => event.type === "event" && event.kind === "error")).toBe(true);
    // A turn that failed is no answer, and no end of a turn (ADR-0384): what it began with and
    // what waited behind it are the runner's again, and it says how many those are.
    expect(events).toContainEqual({
      type: "cannot_go_on",
      state: "failed",
      reason: "crashed",
      messages: 2,
    });
    expect(count("turn_completed") + count("ended")).toBe(0);
    await tick();
    expect(calls()).toEqual([]);
    await session.send(message("Two, again."));
    await until("the next turn's end", () => count("turn_completed") === 1);
    expect(calls().map((call) => call.input)).toEqual(["Two, again."]);
  });

  it("asks a call that stays to end, which a script in front of the program passes on, before it ends it by force", async () => {
    const world = codexCloud({ environments: [ENVIRONMENT] });
    const forced: string[] = [];
    const { session, calls, count } = started({
      on: world,
      host: {
        timing: { holdMs: [1], holdAtMostMs: 600_000, overMs: 5 },
        // The command as a registry installs it, a script that starts the program: asked to
        // end, it tells the program. Ended by force it is gone at once, and the program stays
        // with the output open, which nothing then reads to its end.
        spawn: (command, args, options) => {
          const child = world.spawn(command, args, options);
          return {
            ...child,
            kill: (signal) => {
              if (signal === "SIGKILL") {
                forced.push(signal);
              } else {
                child.kill(signal);
              }
            },
          };
        },
      },
    });
    world.next({ stays: true });
    await session.send(message("One."));
    await session.send(message("Two."));
    await until("the second turn's end", () => count("turn_completed") === 2);
    expect(calls()[0]?.child.killed).toEqual(["SIGTERM"]);
    expect(forced).toEqual([]);
    expect(calls().map((call) => call.input)).toEqual(["One.", "Two."]);
  });

  it("says what the call under way says before it ends, however many messages wait", async () => {
    const world = codexCloud({ environments: [ENVIRONMENT] });
    const { session, events, read, count } = started({
      on: world,
      host: {
        spawn: (command, args, options) => {
          const child = world.spawn(command, args, options);
          return {
            ...child,
            // Its output closes a moment after the process is gone, as a pipe may.
            lines: (async function* () {
              yield* child.lines;
              for (let ticks = 0; ticks < 20; ticks += 1) {
                await tick();
              }
            })(),
          };
        },
      },
    });
    world.next({ holds: true });
    await session.send(message("One."));
    await until("the turn began", () => count("taken") === 1);
    await session.send(message("Two."));
    await session.send(message("Three."));
    await session.stop();
    await read;
    expect(events.slice(-2)).toEqual([
      expect.objectContaining({ data: { line: "turn_goes_on", seen: false } }),
      { type: "ended", how: "exited" },
    ]);
    // What waited was not sent: the runner keeps it.
    expect(count("taken")).toBe(1);
  });

  it("says what a turn read where the product counted it", async () => {
    const { world, session, events, count } = started();
    world.next({
      prints: [],
      usage: { input_tokens: 1200, cached_input_tokens: 800, output_tokens: 40 },
    });
    await session.send(message("One."));
    await until("the turn's end", () => count("turn_completed") === 1);
    expect(events.at(-1)).toEqual({
      type: "turn_completed",
      messages: 1,
      tokens: { read: 1200, cached: 800, written: 40, context: undefined },
    });
  });

  it("goes on with the thread it began, without the environment and the model", async () => {
    const { world, session, calls, count, lines } = started();
    await session.send(message("One."));
    await until("the first turn's end", () => count("turn_completed") === 1);
    await session.send(message("Two."));
    await until("the second turn's end", () => count("turn_completed") === 2);
    const [thread] = [...world.threads.values()];
    expect(world.threads.size).toBe(1);
    expect(calls()[1]?.args).toEqual([
      "exec",
      "--cloud",
      "resume",
      thread?.id,
      ...READS,
      "--effort",
      "low",
      "-",
    ]);
    expect(thread?.turns.map((turn) => turn.text)).toEqual(["One.", "Two."]);
    expect(count("conversation")).toBe(1);
    expect(lines()).toEqual(["started"]);
  });

  it("goes on with the conversation the runner kept, and says nothing of its model", async () => {
    const world = codexCloud();
    const kept = world.thread({ model: "gpt-6-sol" });
    const { session, events, calls, count } = started({ on: world, start: { resume: kept.id } });
    await session.send(message("Go on."));
    await until("the turn's end", () => count("turn_completed") === 1);
    expect(events[0]).toEqual({ type: "running", model: null, effort: "low", version: null });
    expect(calls()[0]?.args).toEqual([
      "exec",
      "--cloud",
      "resume",
      kept.id,
      ...READS,
      "--effort",
      "low",
      "-",
    ]);
    expect(events).toContainEqual({ type: "conversation", id: kept.id });
    expect(kept.turns.map((turn) => turn.text)).toEqual(["Go on."]);
  });

  it("goes on with the thread the account's settings name where the runner keeps no conversation", async () => {
    const world = codexCloud();
    const named = world.thread();
    const { session, events, calls, count } = started({
      on: world,
      host: { cloud: { session: named.id } },
    });
    await session.send(message("Go on."));
    await until("the turn's end", () => count("turn_completed") === 1);
    expect(calls()[0]?.args.slice(0, 4)).toEqual(["exec", "--cloud", "resume", named.id]);
    expect(events).toContainEqual({ type: "conversation", id: named.id });
  });

  it("goes on with the conversation the runner keeps, whatever thread the account's settings name", async () => {
    const world = codexCloud();
    const named = world.thread();
    const kept = world.thread();
    const { session, events, calls, count } = started({
      on: world,
      host: { cloud: { session: named.id } },
      start: { resume: kept.id },
    });
    await session.send(message("Go on."));
    await until("the turn's end", () => count("turn_completed") === 1);
    expect(calls()[0]?.args.slice(0, 4)).toEqual(["exec", "--cloud", "resume", kept.id]);
    expect(events).toContainEqual({ type: "conversation", id: kept.id });
    expect(named.turns).toEqual([]);
  });

  it("says once, of a thread the account's settings name and the runner does not go on with, which one is in use and since when", async () => {
    const world = codexCloud();
    const named = world.thread();
    const kept = world.thread();
    const at = started({
      on: world,
      host: { cloud: { session: named.id } },
      start: { resume: kept.id, begunAt: Date.UTC(2026, 11, 28, 9, 30) },
    });
    await until("the line", () => at.lines().length === 1);
    expect(at.events).toContainEqual(
      expect.objectContaining({
        kind: "status",
        text: `The account's settings name a session of the product's, ${named.id}, that is not the one in use: the conversation goes on in ${kept.id}, since 2026-12-28T09:30:00.000Z. The agent goes to a session named as it is named, once: a new conversation begun since does not go back to it.`,
        data: {
          line: "session_not_used",
          named: named.id,
          session: kept.id,
          since: "2026-12-28T09:30:00.000Z",
        },
      }),
    );
    // Once for each conversation it goes on with, for as long as the runner runs: a session
    // after says it no more of the same one, and says it of another.
    const saidIn = async (resume: string): Promise<string[]> => {
      const said: string[] = [];
      const next = at.driver.start({ cwd: DESK, env: {}, model: null, effort: null, resume });
      void (async () => {
        for await (const event of next.events) {
          said.push(event.type === "event" ? String(event.data?.line) : event.type);
        }
      })();
      await next.send(message("Go on."));
      await until("the turn's end", () => said.includes("turn_completed"));
      return said.filter((line) => line === "session_not_used");
    };
    const other = world.thread();
    expect(await saidIn(kept.id)).toEqual([]);
    expect(await saidIn(other.id)).toEqual(["session_not_used"]);
    expect(await saidIn(other.id)).toEqual([]);
    expect(await saidIn(kept.id)).toEqual([]);
  });

  it.each([
    ["the runner goes on with the thread the settings name", (id: string) => ({ resume: id })],
    ["the runner keeps no conversation", () => ({ resume: undefined })],
    ["the conversation before was let go", () => ({ resume: undefined, fresh: true })],
  ] as const)("says nothing of a thread that is not used where %s", async (_name, start) => {
    const world = codexCloud({ environments: [ENVIRONMENT] });
    const named = world.thread();
    const at = started({
      on: world,
      host: { cloud: { environment: ENVIRONMENT, session: named.id } },
      start: start(named.id),
    });
    await at.session.send(message("Go on."));
    await until("the turn's end", () => at.count("turn_completed") === 1);
    expect(at.lines()).not.toContain("session_not_used");
  });

  it.each([
    ["none", {}, "environment", "no environment to begin one in", false],
    [
      "none, for a new one",
      { session: "a-thread" },
      "environment",
      "no environment to begin",
      true,
    ],
    [
      "an environment that is no word",
      { environment: "~env 1" },
      "environment",
      "does not read",
      false,
    ],
    [
      "half of an environment",
      { environment: `asenvcfg_${"0a".repeat(16)}` },
      "environment",
      "does not read",
      false,
    ],
    [
      "the environment of a machine that runs",
      { environment: `ccarenv_b64_${"Aa".repeat(16)}` },
      "environment",
      "does not read",
      false,
    ],
    [
      "a session of another product",
      { environment: ENVIRONMENT, session: "https://claude.ai/code/session_01Ab" },
      "thread",
      "no conversation of Codex's",
      false,
    ],
  ] as const)(
    "begins nothing in the product's own machine where the settings name %s, and says what is needed",
    async (_what, cloud, why, words, fresh) => {
      const made = started({ host: { cloud }, start: { fresh } });
      await made.session.send(message("Go."));
      await made.read;
      expect(made.calls()).toEqual([]);
      expect(made.events.slice(1)).toEqual([
        expect.objectContaining({
          type: "event",
          kind: "error",
          text: expect.stringContaining(words),
          data: { line: "no_session", why },
        }),
        { type: "cannot_go_on", state: "failed", reason: "start" },
        { type: "ended", how: "crashed" },
      ]);
    },
  );

  it.each([
    ["whole", WHOLE, `https://chatgpt.com/settings/codex-cloud?configId=${WHOLE}`],
    ["of a shape it knows no page of", "env-gone", "https://chatgpt.com/settings/codex-cloud"],
  ])(
    "says what to look at where the product begins none in an environment, its name %s",
    async (_what, environment, page) => {
      const made = started({
        on: codexCloud({ environments: [] }),
        host: { cloud: { environment } },
      });
      await made.session.send(message("Go."));
      await made.read;
      expect(made.calls()).toHaveLength(1);
      const said = made.events.find((event) => event.type === "event" && event.kind === "error");
      expect(said).toMatchObject({ data: { line: "no_session", why: "refused", page } });
      // The sentence is ours, with the page to look at, and the product's own words stand under it.
      const [ours, ...theirs] = (said?.type === "event" ? said.text : "").split("\n");
      expect(ours).toContain("which may be gone, or not this account's to use");
      expect(ours).toMatch(new RegExp(`: ${page.replace(/[?.]/g, "\\$&")}$`));
      expect(theirs).toEqual([CLOUD_REFUSALS.unknownEnvironment]);
      expect(made.events.at(-2)).toEqual({
        type: "cannot_go_on",
        state: "failed",
        reason: "start",
      });
    },
  );

  it.each([5, 7])(
    "reads the status %i of the step that begins one as an environment that is none to it",
    async (code) => {
      const world = codexCloud({ environments: [ENVIRONMENT] });
      world.next({
        refuses: CLOUD_REFUSALS.unknownEnvironment.replace("code: 3", `code: ${code}`),
      });
      const made = started({ on: world });
      await made.session.send(message("Go."));
      await made.read;
      const said = made.events.find((event) => event.type === "event" && event.kind === "error");
      expect(said).toMatchObject({ data: { line: "no_session", why: "refused" } });
    },
  );

  it("begins a thread where the one before was let go, though the settings name a conversation that is none of its own", async () => {
    const made = started({
      host: { cloud: { environment: ENVIRONMENT, session: "https://claude.ai/code/session_01Ab" } },
      start: { fresh: true },
    });
    await made.session.send(message("Go."));
    await until("the turn's end", () => made.count("turn_completed") === 1);
    expect(made.calls()[0]?.args.slice(0, 4)).toEqual(["exec", "--cloud", "--env", ENVIRONMENT]);
  });

  it("begins none in the product's own machine in the place of a thread that is gone", async () => {
    const made = started({ host: { cloud: {} }, start: { resume: GONE } });
    await made.session.send(message("Go."));
    await made.read;
    expect(made.calls()).toHaveLength(1);
    expect(made.lines()).toEqual(["conversation_anew", "no_session"]);
  });

  it("says what a conversation is told first ahead of the first message of a thread, and of none after", async () => {
    const world = codexCloud({ environments: [ENVIRONMENT] });
    const first = "Bring your desk up.";
    const say = async (at: ReturnType<typeof started>, ...texts: string[]): Promise<string[]> => {
      const [turns, calls] = [at.count("turn_completed"), at.calls().length];
      await Promise.all(texts.map((text) => at.session.send(message(text, { first }))));
      await until("the turn's end", () => at.count("turn_completed") > turns);
      return at
        .calls()
        .slice(calls)
        .map((call) => call.input);
    };
    const at = started({ on: world });
    expect(await say(at, "One.")).toEqual([`${first}\n\nOne.`]);
    expect(await say(at, "Two.")).toEqual(["Two."]);
    // Another session goes on with the thread: nothing in it is new.
    const [thread] = [...world.threads.keys()];
    expect(await say(started({ on: world, start: { resume: thread } }), "Three.")).toEqual([
      "Three.",
    ]);
    // A thread that is gone is found so by the call alone: the one in its place is new.
    expect(await say(started({ on: world, start: { resume: GONE } }), "Four.")).toEqual([
      "Four.",
      `${first}\n\nFour.`,
    ]);
    expect(await say(started({ on: world, start: { fresh: true } }), "Five.")).toEqual([
      `${first}\n\nFive.`,
    ]);
    // The thread opened, and nothing tells whether the message reached it: the next says it still.
    const lost = started({ on: world });
    world.next({ lost: "Error: stream closed" });
    await lost.session.send(message("Six.", { first }));
    await until("the outcome", () => lost.count("outcome_unknown") === 1);
    expect(await say(lost, "Seven.")).toEqual([`${first}\n\nSeven.`]);
    // The runner is told so, and says it of the thread to the session after, which begins none.
    const open = lost.events.find((event) => event.type === "conversation");
    expect(open).toMatchObject({ unbegun: true });
    const resume = open?.type === "conversation" ? open.id : "";
    const after = started({ on: world, start: { resume, unbegun: true } });
    expect(await say(after, "Eight.")).toEqual([`${first}\n\nEight.`]);
    expect(await say(after, "Nine.")).toEqual(["Nine."]);
    const last = started({ on: world, start: { resume } });
    expect(await say(last, "Ten.")).toEqual(["Ten."]);
    expect(last.events.find((event) => event.type === "conversation")).not.toHaveProperty(
      "unbegun",
    );
    expect(await say(lost, "Eight.")).toEqual(["Eight."]);
  });

  it("begins one in the environment by its whole name, the tilde in it among it", async () => {
    const { session, calls, count } = started({
      world: { environments: [WHOLE] },
      host: { cloud: { environment: WHOLE } },
    });
    await session.send(message("Go."));
    await until("the turn's end", () => count("turn_completed") === 1);
    expect(calls()[0]?.args.slice(0, 4)).toEqual(["exec", "--cloud", "--env", WHOLE]);
  });

  it("begins a thread where the conversation before was let go, whatever thread the account's settings name", async () => {
    const world = codexCloud({ environments: [ENVIRONMENT] });
    const named = world.thread();
    const { session, calls, count } = started({
      on: world,
      host: { cloud: { environment: ENVIRONMENT, session: named.id } },
      start: { fresh: true },
    });
    await session.send(message("Begin."));
    await until("the turn's end", () => count("turn_completed") === 1);
    expect(calls()[0]?.args.slice(0, 4)).toEqual(["exec", "--cloud", "--env", ENVIRONMENT]);
    expect(named.turns).toEqual([]);
  });

  it("takes what is sent during a turn as the next turn, and says of each turn that ended what it is an end for", async () => {
    const { world, session, events, calls, count } = started();
    world.next({ holds: true });
    await session.send(message("One."));
    await until("the turn began", () => count("taken") === 1);
    await session.send(message("Two."));
    await session.send(message("Three."));
    expect(calls()).toHaveLength(1);
    calls()[0]?.finish("first");
    await until("the last turn's end", () => count("turn_completed") === 2);
    expect(calls()).toHaveLength(2);
    expect(calls()[1]?.input).toBe("Two.\n\nThree.");
    expect(count("taken")).toBe(3);
    // The first turn's end is one for the first message alone: the two that waited may yet be
    // refused, and nobody is to count them as read.
    expect(events.filter((event) => event.type === "turn_completed")).toEqual([
      { type: "turn_completed", messages: 1, tokens: undefined },
      { type: "turn_completed", messages: 3, tokens: undefined },
    ]);
    const [thread] = [...world.threads.values()];
    expect(thread?.turns.map((turn) => turn.text)).toEqual(["One.", "Two.\n\nThree."]);
  });

  it("stops no turn there, for a message or for whoever asks, and says so once", async () => {
    const { world, session, calls, count, lines } = started();
    await session.interrupt();
    world.next({ holds: true });
    await session.send(message("One."));
    await until("the turn began", () => count("taken") === 1);
    await session.send(message("Stop, and read this.", { priority: "now" }));
    await session.interrupt();
    await tick();
    expect(lines().filter((line) => line === "turn_goes_on")).toHaveLength(1);
    expect(calls()[0]?.child.killed).toEqual([]);
    calls()[0]?.finish();
    await until("the next turn's end", () => count("turn_completed") === 2);
    expect(calls()[1]?.input).toBe("Stop, and read this.");
  });

  describe("a turn that runs in the thread already", () => {
    it("holds the message, which was not sent, and hands it over once that turn is over", async () => {
      const world = codexCloud();
      const kept = world.thread({ active: true });
      const { session, calls, count, lines } = started({ on: world, start: { resume: kept.id } });
      await session.send(message("One."));
      await until("the wait is said", () => lines().includes("turn_waits"));
      const tried = calls().length;
      await session.send(message("Two."));
      // A try begun after the second message carries both.
      await until("a try after it", () => calls().length > tried);
      expect(count("taken")).toBe(0);
      expect(count("cannot_go_on")).toBe(0);
      expect(count("outcome_unknown")).toBe(0);
      expect(kept.turns).toEqual([]);
      kept.active = false;
      await until("the turn's end", () => count("turn_completed") === 1);
      expect(kept.turns.map((turn) => turn.text)).toEqual(["One.\n\nTwo."]);
      expect(count("taken")).toBe(2);
      expect(lines().filter((line) => line === "turn_waits")).toHaveLength(1);
      // Every try that was refused printed nothing, and said why in the product's words.
      expect(calls()[0]?.child.child.errors()).toBe(CLOUD_REFUSALS.active);
    });

    it("gives the message back to the runner after the longest it is held", async () => {
      const world = codexCloud();
      const kept = world.thread({ active: true });
      const { session, events, read, count, lines } = started({
        on: world,
        host: { timing: { holdMs: [1], holdAtMostMs: 0 } },
        start: { resume: kept.id },
      });
      await session.send(message("One."));
      await read;
      expect(lines()).toEqual(["turn_waits", "turn_refused"]);
      expect(count("taken")).toBe(0);
      expect(events.slice(-2)).toEqual([
        { type: "cannot_go_on", state: "failed", reason: "start" },
        { type: "ended", how: "crashed" },
      ]);
    });

    it("is left when the session is stopped, with nothing said of the message", async () => {
      const world = codexCloud();
      const kept = world.thread({ active: true });
      const { session, events, read, count, lines } = started({
        on: world,
        host: { timing: { holdMs: [600_000], holdAtMostMs: 600_000 } },
        start: { resume: kept.id },
      });
      await session.send(message("One."));
      await until("the wait is said", () => lines().includes("turn_waits"));
      await session.stop();
      await read;
      expect(count("taken") + count("outcome_unknown") + count("cannot_go_on")).toBe(0);
      expect(events.at(-1)).toEqual({ type: "ended", how: "exited" });
    });
  });

  /** A thread's id the stand-in's provider keeps nothing under. */
  const GONE = "0199c4d8-0000-7000-8000-00000000beef";

  it("begins a thread where the provider keeps the conversation no more, with the same message", async () => {
    const { world, session, events, calls, count, lines } = started({ start: { resume: GONE } });
    await session.send(message("One."));
    await until("the turn's end", () => count("turn_completed") === 1);
    expect(calls()).toHaveLength(2);
    expect(calls()[0]?.args.slice(0, 4)).toEqual(["exec", "--cloud", "resume", GONE]);
    // The call that begins one says the environment and the model, as a first call does.
    expect(calls()[1]?.args).toEqual([
      "exec",
      "--cloud",
      "--env",
      ENVIRONMENT,
      ...READS,
      "-m",
      "gpt-6-luna",
      "--effort",
      "low",
      "-",
    ]);
    const [thread] = [...world.threads.values()];
    expect(lines()).toEqual(["conversation_anew", "started"]);
    expect(events).toContainEqual({
      type: "conversation",
      id: thread?.id,
      anew: true,
      model: "gpt-6-luna",
      unbegun: true,
    });
    expect(thread?.turns.map((turn) => turn.text)).toEqual(["One."]);
    expect(count("taken")).toBe(1);
  });

  // What the driver says of each way a call ends without a turn's end. `seen` is whether the
  // real command was seen to answer so; the words of the others are invented.
  interface Refusal {
    readonly name: string;
    readonly seen: boolean;
    readonly world?: Parameters<typeof codexCloud>[0];
    readonly host?: Partial<DriverHost>;
    readonly start?: Partial<StartOptions>;
    /** What is there before the session starts, and what the session is started with for it. */
    readonly prepare?: (world: World) => Partial<StartOptions>;
    readonly turn?: CloudTurn;
    /** Words of the product's that the record carries. */
    readonly says: string;
    readonly line?: string;
    readonly cannot?: "start" | "sign_in" | "usage_limit" | "crashed";
    readonly ended: boolean;
    readonly taken: number;
    readonly unknown: number;
    readonly completed: number;
  }
  const REFUSALS: readonly Refusal[] = [
    {
      name: "nobody is signed in to the product",
      seen: true,
      world: { signedIn: false, environments: [ENVIRONMENT] },
      says: "Sign in with ChatGPT and reopen Codex to use Cloud.",
      line: "not_signed_in",
      cannot: "sign_in",
      ended: true,
      taken: 0,
      unknown: 0,
      completed: 0,
    },
    {
      // The product says that the outcome may be unknown, of the thread it did not begin: no
      // turn is asked for without one, so nothing was sent.
      name: "the provider knows no such environment",
      seen: true,
      host: { cloud: { environment: "env-gone" } },
      says: "thread/start failed: gRPC failed; request outcome may be unknown",
      line: "no_session",
      cannot: "start",
      ended: true,
      taken: 0,
      unknown: 0,
      completed: 0,
    },
    {
      // A service that is not there says nothing of the environment.
      name: "the provider could not be reached for a new thread",
      seen: false,
      turn: {
        refuses:
          "Error: thread/start failed: gRPC failed; request outcome may be unknown: RpcStatus { code: 14, .. } (code -32000)",
      },
      says: "RpcStatus { code: 14",
      line: "turn_refused",
      cannot: "start",
      ended: true,
      taken: 0,
      unknown: 0,
      completed: 0,
    },
    {
      // Nothing was sent, and the provider keeps no such thread: a new one begins with the
      // same message.
      name: "the provider knows no such thread",
      seen: true,
      start: { resume: GONE },
      says: "thread/resume failed: mutation outcome unknown; do not automatically retry",
      line: "conversation_anew",
      ended: false,
      taken: 1,
      unknown: 0,
      completed: 1,
    },
    {
      name: "the conversation kept is no thread's id",
      seen: true,
      start: { resume: "kept-by-another-driver" },
      says: "remote resume requires a thread UUID",
      line: "conversation_anew",
      ended: false,
      taken: 1,
      unknown: 0,
      completed: 1,
    },
    {
      // A thread the account's settings name is theirs to mend: no other is begun in its place.
      name: "the account's settings name a thread the provider does not know",
      seen: true,
      host: { cloud: { environment: ENVIRONMENT, session: GONE } },
      says: "thread/resume failed: mutation outcome unknown; do not automatically retry",
      line: "turn_refused",
      cannot: "start",
      ended: true,
      taken: 0,
      unknown: 0,
      completed: 0,
    },
    {
      // Another status than the one for a thread that is not kept: the conversation stays.
      name: "the provider could not be reached for the thread",
      seen: false,
      prepare: (world) => ({ resume: world.thread().id }),
      turn: {
        refuses:
          "Error: thread/resume failed: gRPC failed; request outcome may be unknown: RpcStatus { code: 14, .. } (code -32000)",
      },
      says: "RpcStatus { code: 14",
      line: "turn_refused",
      cannot: "start",
      ended: true,
      taken: 0,
      unknown: 0,
      completed: 0,
    },
    {
      name: "the provider has no such model",
      seen: true,
      start: { model: "no-such-model" },
      says: "The 'no-such-model' model is not supported",
      cannot: "crashed",
      ended: false,
      taken: 1,
      unknown: 0,
      completed: 0,
    },
    {
      name: "a turn fails in the product's words",
      seen: false,
      turn: { fails: "The environment could not be made ready." },
      says: "The environment could not be made ready.",
      cannot: "crashed",
      ended: false,
      taken: 1,
      unknown: 0,
      completed: 0,
    },
    {
      name: "the usage limit is reached before a turn",
      seen: false,
      turn: { refuses: "Error: You've hit your usage limit. Try again later." },
      says: "You've hit your usage limit.",
      cannot: "usage_limit",
      ended: false,
      taken: 0,
      unknown: 0,
      completed: 0,
    },
    {
      name: "the usage limit is reached in a turn",
      seen: false,
      turn: { fails: "You've hit your usage limit. Try again later." },
      says: "You've hit your usage limit.",
      cannot: "usage_limit",
      ended: false,
      taken: 1,
      unknown: 0,
      completed: 0,
    },
    {
      name: "the sign-in runs out in a turn",
      seen: false,
      turn: { fails: "unexpected status 401 Unauthorized" },
      says: "401 Unauthorized",
      line: "not_signed_in",
      cannot: "sign_in",
      ended: true,
      taken: 1,
      unknown: 0,
      completed: 0,
    },
    {
      name: "the call is gone with the thread open and no turn begun",
      seen: false,
      turn: { lost: "Error: stream closed before the turn was accepted" },
      says: "stream closed before the turn was accepted",
      ended: false,
      taken: 0,
      unknown: 1,
      completed: 0,
    },
    {
      name: "the call names the step that asks for a turn, and printed nothing",
      seen: false,
      turn: { refuses: "Error: turn/start failed: gRPC failed; request outcome may be unknown" },
      says: "turn/start failed",
      ended: false,
      taken: 0,
      unknown: 1,
      completed: 0,
    },
  ];

  it.each(REFUSALS)("says what became of a message where $name", async (row) => {
    const world = codexCloud({ environments: [ENVIRONMENT], ...row.world });
    const { session, events, read, count, lines } = started({
      on: world,
      ...(row.host === undefined ? {} : { host: row.host }),
      start: { ...row.start, ...row.prepare?.(world) },
    });
    if (row.turn !== undefined) {
      world.next(row.turn);
    }
    await session.send(message("One."));
    await until(
      "what the driver says of it",
      () => count("cannot_go_on") + count("outcome_unknown") + count("turn_completed") > 0,
    );
    if (row.ended) {
      await read;
    } else {
      await tick();
    }
    expect(count("taken")).toBe(row.taken);
    expect(count("outcome_unknown")).toBe(row.unknown);
    expect(count("turn_completed")).toBe(row.completed);
    expect(count("ended")).toBe(row.ended ? 1 : 0);
    expect(
      events.flatMap((event) => (event.type === "cannot_go_on" ? [event.reason] : [])),
    ).toEqual(row.cannot === undefined ? [] : [row.cannot]);
    // The product's own words are on the record, or with the word that nothing tells.
    const words = events.flatMap((event) =>
      event.type === "event" && (event.kind === "error" || event.kind === "status")
        ? [event.text]
        : event.type === "outcome_unknown"
          ? [event.what]
          : [],
    );
    expect(words.join("\n")).toContain(row.says);
    if (row.line !== undefined) {
      expect(lines()).toContain(row.line);
    }
    if (row.ended) {
      expect(events.at(-1)).toEqual({ type: "ended", how: "crashed" });
      // A session that is over takes no more.
      await expect(session.send(message("Two."))).rejects.toThrow("takes no more input");
    }
  });

  describe("a line on the standard output that is no thread", () => {
    /** The stand-in's command with a notice of its own ahead of whatever it prints. */
    const noticed = (world: World): DriverHost["spawn"] => {
      return (command, args, options) => {
        const child = world.spawn(command, args, options);
        return args[0] !== "exec"
          ? child
          : {
              ...child,
              lines: (async function* () {
                yield "A newer version of the command is there.";
                yield* child.lines;
              })(),
            };
      };
    };

    it("does not make a refusal a message of which nothing tells: the thread was not printed", async () => {
      const world = codexCloud({ environments: [ENVIRONMENT] });
      const { session, events, read, lines, count } = started({
        on: world,
        host: { spawn: noticed(world), cloud: { environment: "env-mistyped" } },
      });
      await session.send(message("One."));
      await read;
      // Nothing was sent, and the message is the runner's to send again.
      expect(count("outcome_unknown")).toBe(0);
      expect(lines()).toEqual(["no_session"]);
      expect(events).toContainEqual({ type: "cannot_go_on", state: "failed", reason: "start" });
      expect(world.threads.size).toBe(0);
    });

    it("does not keep a thread the provider has no more from being begun anew", async () => {
      const world = codexCloud({ environments: [ENVIRONMENT] });
      const { session, lines, count, calls } = started({
        on: world,
        host: { spawn: noticed(world) },
        start: { resume: "0199c4d8-0000-7000-8000-00000000beef" },
      });
      await session.send(message("One."));
      await until("the turn's end", () => count("turn_completed") === 1);
      expect(count("outcome_unknown")).toBe(0);
      expect(lines()).toContain("conversation_anew");
      expect(calls()).toHaveLength(2);
      expect([...world.threads.values()][0]?.turns.map((turn) => turn.text)).toEqual(["One."]);
    });

    it("leaves a call that was stopped before its thread as one that sent nothing", async () => {
      const world = codexCloud({ environments: [ENVIRONMENT] });
      // The call says its notice and no more: no thread is printed when the session is stopped.
      const { session, read, count, calls } = started({
        on: world,
        host: {
          spawn: (command, args, options) => {
            const child = noticed(world)(command, args, options);
            return args[0] === "exec" ? { ...child, end: () => undefined } : child;
          },
        },
      });
      await session.send(message("One."));
      await until("the call", () => calls().length === 1);
      await new Promise((resolve) => setTimeout(resolve, 20));
      await session.stop();
      await read;
      expect(count("outcome_unknown")).toBe(0);
    });
  });

  // The driver's own waits, held by a clock the test moves: every other test here shortens
  // them, and would pass whatever the driver waited by itself.
  describe("the times of the driver's own", () => {
    /** Lets what a wait's end began run to where it waits again: nothing here waits on the machine's clock. */
    const settle = async (): Promise<void> => {
      for (let turn = 0; turn < 3; turn += 1) {
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
    };
    /** A clock that stands until the test moves it, with every wait asked of it. */
    const clockOf = () => {
      let at = 0;
      const waits: {
        readonly ms: number;
        readonly until: number;
        end: (() => void) | undefined;
      }[] = [];
      return {
        now: () => at,
        wait: (ms: number) =>
          new Promise<"timeout">((resolve) => {
            waits.push({ ms, until: at + ms, end: () => resolve("timeout") });
          }),
        /** How long each wait asked was, in the order they were asked. */
        asked: () => waits.map((one) => one.ms),
        /** So much time passes: each wait that ends in it ends at its own moment, the earliest first. */
        pass: async (ms: number): Promise<void> => {
          const end = at + ms;
          for (;;) {
            const [next] = waits
              .filter((one) => one.end !== undefined && one.until <= end)
              .sort((one, other) => one.until - other.until);
            if (next === undefined) {
              break;
            }
            at = Math.max(at, next.until);
            next.end?.();
            next.end = undefined;
            await settle();
          }
          at = end;
          await settle();
        },
      };
    };
    /** The time a call is given to name its thread, which every call asks a wait of. */
    const OPEN = 600_000;

    it("tries a message that is held again after five seconds, ten, twenty, then every minute, and gives it back after two hours", async () => {
      const clock = clockOf();
      const world = codexCloud();
      const kept = world.thread({ active: true });
      const { session, calls, count, lines } = started({
        on: world,
        host: { timing: undefined, clock },
        start: { resume: kept.id },
      });
      const holds = (): number[] => clock.asked().filter((ms) => ms !== OPEN);
      await session.send(message("One."));
      await settle();
      expect(calls()).toHaveLength(1);
      expect(holds()).toEqual([5_000]);
      await clock.pass(4_999);
      expect(calls()).toHaveLength(1);
      await clock.pass(1);
      expect(calls()).toHaveLength(2);
      await clock.pass(10_000);
      expect(calls()).toHaveLength(3);
      await clock.pass(20_000);
      expect(calls()).toHaveLength(4);
      await clock.pass(60_000);
      expect(calls()).toHaveLength(5);
      await clock.pass(60_000);
      expect(calls()).toHaveLength(6);
      expect(holds()).toEqual([5_000, 10_000, 20_000, 60_000, 60_000, 60_000]);
      // Held to the last moment of two hours, a try a minute: the try after it gives it back.
      await clock.pass(2 * 3_600_000 - clock.now() - 1);
      expect(count("cannot_go_on")).toBe(0);
      expect(lines()).toEqual(["turn_waits"]);
      expect(new Set(holds().slice(3))).toEqual(new Set([60_000]));
      await clock.pass(60_000);
      expect(lines()).toEqual(["turn_waits", "turn_refused"]);
      expect(count("cannot_go_on")).toBe(1);
      expect(kept.turns).toEqual([]);
    });

    it("gives a call ten seconds to end by itself once its turn is over, asks it to end, and ends it by force two seconds after", async () => {
      const clock = clockOf();
      const world = codexCloud({ environments: [ENVIRONMENT] });
      const asked: string[] = [];
      const { session, count } = started({
        on: world,
        host: {
          timing: undefined,
          clock,
          // A program that stays whatever it is asked: what ends it by force alone ends it.
          spawn: (command, args, options) => {
            const child = world.spawn(command, args, options);
            return {
              ...child,
              kill: (signal) => {
                asked.push(signal);
                if (signal === "SIGKILL") {
                  child.kill(signal);
                }
              },
            };
          },
        },
      });
      world.next({ stays: true });
      await session.send(message("One."));
      await settle();
      expect(clock.asked().filter((ms) => ms !== OPEN)).toEqual([10_000]);
      await clock.pass(9_999);
      expect(asked).toEqual([]);
      await clock.pass(1);
      expect(asked).toEqual(["SIGTERM"]);
      expect(clock.asked().filter((ms) => ms !== OPEN)).toEqual([10_000, 2_000]);
      await clock.pass(1_999);
      expect(asked).toEqual(["SIGTERM"]);
      expect(count("turn_completed")).toBe(0);
      await clock.pass(1);
      expect(asked).toEqual(["SIGTERM", "SIGKILL"]);
      expect(count("turn_completed")).toBe(1);
    });

    it("counts the ten minutes of a call from when its process began, however long it waited for that", async () => {
      const clock = clockOf();
      const world = codexCloud({ environments: [ENVIRONMENT] });
      const begins = Promise.withResolvers<boolean>();
      const { session, calls, count } = started({
        on: world,
        host: {
          timing: undefined,
          clock,
          spawn: (command, args, options) => {
            const child = world.spawn(command, args, options);
            return args[0] === "exec"
              ? { ...child, started: begins.promise, end: () => undefined }
              : child;
          },
        },
      });
      await session.send(message("One."));
      await settle();
      expect(clock.asked()).toEqual([]);
      begins.resolve(true);
      await settle();
      expect(clock.asked()).toEqual([OPEN]);
      await clock.pass(OPEN);
      expect(calls()[0]?.child.killed).toEqual(["SIGTERM"]);
      expect(count("cannot_go_on")).toBe(1);
    });

    it("keeps the place of a call that waits for its process, whoever stops it, and takes along what came meanwhile, but for a picture and what came after one", async () => {
      const world = codexCloud({ environments: [ENVIRONMENT] });
      const begins = Promise.withResolvers<boolean>();
      const { session, calls, count, lines } = started({
        on: world,
        host: {
          spawn: (command, args, options) => {
            const child = world.spawn(command, args, options);
            return args[0] === "exec" ? { ...child, started: begins.promise } : child;
          },
        },
      });
      await session.send(message("One."));
      await until("the call", () => calls().length === 1);
      await session.send(message("Two."));
      await session.interrupt();
      await session.send(message("Stop.", { priority: "now" }));
      await settle();
      expect(calls()).toHaveLength(1);
      expect(calls()[0]?.child.killed).toEqual([]);
      begins.resolve(true);
      await until("the turn's end", () => count("turn_completed") === 1);
      expect(calls().map((call) => call.input)).toEqual(["Stop.\n\nOne.\n\nTwo."]);
      expect(count("taken")).toBe(3);
      expect(count("outcome_unknown")).toBe(0);
      expect(lines()).not.toContain("call_interrupted");
    });

    it("leaves a picture for the next call where one waits for its process, and what came after it", async () => {
      const world = codexCloud({ environments: [ENVIRONMENT], exists: () => true });
      const begins = Promise.withResolvers<boolean>();
      const { session, calls, count } = started({
        on: world,
        host: {
          spawn: (command, args, options) => {
            const child = world.spawn(command, args, options);
            return args[0] === "exec" ? { ...child, started: begins.promise } : child;
          },
        },
      });
      await session.send(message("One."));
      await until("the call", () => calls().length === 1);
      const picture: Picture = { name: "a.png", contentType: "image/png", bytes: PNG };
      await session.send(message("Stop.", { priority: "now" }));
      await session.send(message("See this.", { images: [picture] }));
      await session.send(message("Three."));
      await session.send(message("Stop again.", { priority: "now" }));
      begins.resolve(true);
      await until("the turns' end", () => count("turn_completed") === 2);
      expect(calls().map((call) => call.input)).toEqual([
        "Stop.\n\nOne.",
        "See this.\n\nThree.\n\nStop again.",
      ]);
      expect(count("taken")).toBe(5);
    });

    it("takes along the oldest of what came alone, in whatever order it came, and says how many it took and is done with", async () => {
      const picture: Picture = { name: "a.png", contentType: "image/png", bytes: PNG };
      const kinds: readonly Partial<DriverMessage>[] = [
        {},
        { images: [picture] },
        { priority: "now" },
        { priority: "now", images: [picture] },
      ];
      // Every three messages of the four kinds, sent while the first call waits for its process.
      const orders = kinds.flatMap((a) => kinds.flatMap((b) => kinds.map((c) => [a, b, c])));
      await Promise.all(
        orders.map(async (order) => {
          const world = codexCloud({ environments: [ENVIRONMENT], exists: () => true });
          const begins = Promise.withResolvers<boolean>();
          const { session, calls, events, count } = started({
            on: world,
            host: {
              spawn: (command, args, options) => {
                const child = world.spawn(command, args, options);
                return args[0] === "exec" ? { ...child, started: begins.promise } : child;
              },
            },
          });
          await session.send(message("m0"));
          await until("the call", () => calls().length === 1);
          for (const [at, over] of order.entries()) {
            await session.send(message(`m${at + 1}`, over));
          }
          begins.resolve(true);
          await until("all to be taken", () => count("taken") === 4);
          await until("an end for the last", () =>
            events.some((event) => event.type === "turn_completed" && event.messages === 4),
          );
          // What the events said by each end, against the words of the calls up to it.
          let taken = 0;
          let turns = 0;
          for (const event of events) {
            taken += event.type === "taken" ? 1 : 0;
            if (event.type === "turn_completed") {
              turns += 1;
              const said = calls()
                .slice(0, turns)
                .flatMap((call) => call.input.split("\n\n"));
              const oldest = ["m0", "m1", "m2", "m3"].slice(0, said.length);
              expect([...said].sort()).toEqual(oldest);
              expect([taken, event.messages]).toEqual([said.length, said.length]);
            }
          }
          expect(turns).toBe(calls().length);
        }),
      );
    });

    it("gives a call ten minutes to name its thread, and ends it then", async () => {
      const clock = clockOf();
      const world = codexCloud({ environments: [ENVIRONMENT] });
      const { session, calls, lines, count } = started({
        on: world,
        host: {
          timing: undefined,
          clock,
          // A call of a turn that prints nothing and does not end.
          spawn: (command, args, options) => {
            const child = world.spawn(command, args, options);
            return args[0] === "exec" ? { ...child, end: () => undefined } : child;
          },
        },
      });
      await session.send(message("One."));
      await settle();
      expect(clock.asked()).toEqual([OPEN]);
      await clock.pass(OPEN - 1);
      expect(calls()[0]?.child.killed).toEqual([]);
      await clock.pass(1);
      expect(calls()[0]?.child.killed).toEqual(["SIGTERM"]);
      expect(lines()).toEqual(["turn_refused"]);
      expect(count("cannot_go_on")).toBe(1);
    });
  });

  describe("a call that names no thread", () => {
    /** The stand-in's command, which never answers a call of a turn, or the first so many: it prints nothing and does not end. */
    const silent = (world: World, turns = Number.POSITIVE_INFINITY): DriverHost["spawn"] => {
      let turn = 0;
      return (command, args, options) => {
        const child = world.spawn(command, args, options);
        if (args[0] !== "exec") {
          return child;
        }
        turn += 1;
        return turn <= turns ? { ...child, end: () => undefined } : child;
      };
    };

    it("is ended once the time a call is given to name one is over, and its message is the runner's again", async () => {
      const world = codexCloud({ environments: [ENVIRONMENT] });
      const { session, events, read, lines, count, calls } = started({
        on: world,
        host: { spawn: silent(world), timing: { openMs: 5 } },
      });
      await session.send(message("One."));
      await read;
      expect(calls()[0]?.child.killed).toEqual(["SIGTERM"]);
      expect(lines()).toEqual(["turn_refused"]);
      expect(events).toContainEqual(
        expect.objectContaining({
          kind: "error",
          text: expect.stringContaining("named no conversation in the time a call is given"),
        }),
      );
      // Nothing was sent: no thread was printed, and the product asks for a turn on one alone.
      expect(count("outcome_unknown")).toBe(0);
      expect(events).toContainEqual({ type: "cannot_go_on", state: "failed", reason: "start" });
      expect(events.at(-1)).toEqual({ type: "ended", how: "crashed" });
    });

    it.each([
      ["an interrupt", (session: DriverSession) => session.interrupt(), ["One."]],
      [
        "a message to stop for",
        (session: DriverSession) => session.send(message("Stop.", { priority: "now" })),
        ["Stop.", "One."],
      ],
    ] as const)(
      "is ended at %s, which is said in true words, and hands over at once what it carried, in the same session",
      async (_name, interrupts, words) => {
        const world = codexCloud({ environments: [ENVIRONMENT] });
        const { session, events, lines, count, calls } = started({
          on: world,
          host: { spawn: silent(world, 1) },
        });
        await session.send(message("One."));
        await until("the call", () => calls().length === 1);
        await interrupts(session);
        await until("the turn's end", () => count("turn_completed") === 1);
        expect(calls()).toHaveLength(2);
        expect(calls()[0]?.child.killed).toEqual(["SIGTERM"]);
        // Ended here, and refused by nobody: the product is not said to have refused a turn,
        // nothing asks a cool-down of the runner, and the session goes on.
        expect(lines()).toEqual(["call_interrupted", "started"]);
        expect(events).toContainEqual(
          expect.objectContaining({
            kind: "status",
            text: expect.stringContaining(
              "ended at an interrupt, before the product named a conversation",
            ),
          }),
        );
        expect(count("cannot_go_on")).toBe(0);
        expect(count("ended")).toBe(0);
        expect(count("outcome_unknown")).toBe(0);
        // The words of whoever stopped it first, then what the call carried.
        expect(calls()[1]?.input).toBe(words.join("\n\n"));
        expect(count("taken")).toBe(words.length);
      },
    );

    it("is ended at a message to stop for, and hands over what it carried and all that waited beside it", async () => {
      const world = codexCloud({ environments: [ENVIRONMENT] });
      const { session, count, calls } = started({
        on: world,
        host: { spawn: silent(world, 1) },
      });
      await session.send(message("One."));
      await until("the call", () => calls().length === 1);
      await session.send(message("Two."));
      await session.send(message("Three."));
      await session.send(message("Stop.", { priority: "now" }));
      await until("the turn's end", () => count("turn_completed") === 1);
      // The runner was told of none of them that it is to be sent again: one left out here
      // would be read by nobody.
      expect(calls()).toHaveLength(2);
      expect(calls()[1]?.input).toBe("Stop.\n\nOne.\n\nTwo.\n\nThree.");
      expect(count("taken")).toBe(4);
      expect(count("cannot_go_on")).toBe(0);
    });

    // Words that name the step that asks for a turn leave open whether one was asked for, and
    // who ended the call says nothing of that: it is never made again by itself (ADR-0384).
    it.each([
      ["at an interrupt", {}, (session: DriverSession) => session.interrupt()],
      ["for its time", { openMs: 5 }, async () => undefined],
    ] as const)(
      "is never sent again where the call that was ended %s named the step that asks for a turn",
      async (_name, timing, ends) => {
        const world = codexCloud({ environments: [ENVIRONMENT] });
        const turns: ReturnType<typeof fakeChild>[] = [];
        const words =
          "Error: turn/start failed: gRPC failed; request outcome may be unknown: RpcStatus { code: 1, .. } (code -32000)";
        const spawn: DriverHost["spawn"] = (command, args, options) => {
          if (args[0] !== "exec" || turns.length > 0) {
            return world.spawn(command, args, options);
          }
          const child = fakeChild({
            written: () => undefined,
            closed: () => undefined,
            signalled: () => {
              child.writes(words);
              child.exits(1);
            },
          });
          turns.push(child);
          return child.child;
        };
        const { session, events, count, calls, lines } = started({
          on: world,
          host: { spawn, timing },
        });
        await session.send(message("One."));
        await until("the call", () => turns.length === 1);
        await ends(session);
        await until("the word that nothing tells", () => count("outcome_unknown") === 1);
        expect(events).toContainEqual({ type: "outcome_unknown", what: words });
        // Said to be neither ended here with nothing sent nor refused, and tried no second time.
        expect(lines()).toEqual([]);
        expect(count("taken") + count("cannot_go_on") + count("ended")).toBe(0);
        // The session stays, and takes what is sent next.
        await session.send(message("Two."));
        await until("the turn's end", () => count("turn_completed") === 1);
        expect(calls().map((call) => call.input)).toEqual(["Two."]);
      },
    );

    // The product prints the thread before it asks for a turn, and a call that is asked to end
    // may print it as it ends: from then on the message may have been sent (ADR-0384).
    it.each([
      ["its thread", [{ type: "thread.started", thread_id: THREAD }], "outcome_unknown"],
      [
        "its thread and its turn",
        [{ type: "thread.started", thread_id: THREAD }, { type: "turn.started" }],
        "ended",
      ],
      [
        "a whole turn",
        [
          { type: "thread.started", thread_id: THREAD },
          { type: "turn.started" },
          { type: "turn.completed", usage: {} },
        ],
        "turn_completed",
      ],
    ] as const)(
      "is never sent again where the call that was given up on printed %s as it ended",
      async (_name, printed, then) => {
        const world = codexCloud({ environments: [ENVIRONMENT] });
        const turns: ReturnType<typeof fakeChild>[] = [];
        const spawn: DriverHost["spawn"] = (command, args, options) => {
          if (args[0] !== "exec") {
            return world.spawn(command, args, options);
          }
          const child = fakeChild({
            written: () => undefined,
            closed: () => undefined,
            // Asked to end, it prints what it had under way, and ends.
            signalled: (signal) => {
              child.says(...printed);
              child.exits(null, signal);
            },
          });
          turns.push(child);
          return child.child;
        };
        const { session, count } = started({ on: world, host: { spawn } });
        await session.send(message("One."));
        await until("the call", () => turns.length === 1);
        await session.interrupt();
        await until(`the call's end to be heard (${then})`, () => count(then) === 1);
        for (let turn = 0; turn < 20; turn += 1) {
          await tick();
        }
        expect(turns).toHaveLength(1);
        expect(count("taken")).toBe(printed.length > 1 ? 1 : 0);
      },
    );

    it("is not what a call is whose thread was named: a turn of any length is left to run", async () => {
      const { world, session, calls, count } = started({ host: { timing: { openMs: 5 } } });
      world.next({ holds: true });
      await session.send(message("One."));
      await until("the turn began", () => count("taken") === 1);
      await new Promise((resolve) => setTimeout(resolve, 40));
      expect(calls()[0]?.child.killed).toEqual([]);
      await session.interrupt();
      expect(calls()[0]?.child.killed).toEqual([]);
    });
  });

  it("goes on with the thread after a message of which nothing tells", async () => {
    const { world, session, calls, count } = started();
    world.next({ lost: "Error: stream closed before the turn was accepted" });
    await session.send(message("One."));
    await until("the word that nothing tells", () => count("outcome_unknown") === 1);
    await session.send(message("Two."));
    await until("the turn's end", () => count("turn_completed") === 1);
    const [thread] = [...world.threads.values()];
    expect(world.threads.size).toBe(1);
    expect(calls()[1]?.args.slice(0, 4)).toEqual(["exec", "--cloud", "resume", thread?.id]);
    // The driver sent the first no second time: that is whoever reads the record's to see to.
    expect(thread?.turns.map((turn) => turn.text)).toEqual(["Two."]);
  });

  it("forgets what waited when the usage limit is reached: the runner keeps it", async () => {
    const { world, session, events, calls, count } = started();
    world.next({ holds: true });
    await session.send(message("One."));
    await until("the turn began", () => count("taken") === 1);
    await session.send(message("Two."));
    calls()[0]?.fail("You've hit your usage limit.");
    await until("the limit", () => count("cannot_go_on") === 1);
    // It says how many messages it is said of: one handed over after it is none of them.
    expect(events).toContainEqual({
      type: "cannot_go_on",
      state: "failed",
      reason: "usage_limit",
      messages: 2,
    });
    await tick();
    // What waited is the runner's to send again: the driver sends it no second time by itself.
    expect(calls()).toHaveLength(1);
    await session.send(message("Two, again."));
    await until("the turn's end", () => count("turn_completed") === 1);
    expect(calls().map((call) => call.input)).toEqual(["One.", "Two, again."]);
  });

  it("says that the turn goes on where the call ends in it, and is held by it after", async () => {
    const { world, session, events, read, calls, count, lines } = started();
    world.next({ holds: true });
    await session.send(message("One."));
    await until("the turn began", () => count("taken") === 1);
    const [call] = calls();
    call?.child.writes("Error: connection reset");
    call?.child.exits(null, "SIGKILL");
    await read;
    expect(lines()).toEqual(["started", "process_ended", "turn_goes_on"]);
    expect(events.slice(-2)).toEqual([
      {
        type: "cannot_go_on",
        state: "failed",
        reason: "crashed",
        exit: { code: null, signal: "SIGKILL" },
      },
      { type: "ended", how: "crashed" },
    ]);
    // The turn runs on there: the session that goes on with the thread waits for its end.
    const [thread] = [...world.threads.values()];
    expect(thread?.active).toBe(true);
    const next = started({ on: world, start: { resume: thread?.id } });
    await next.session.send(message("Two."));
    await until("the wait is said", () => next.lines().includes("turn_waits"));
    call?.finish();
    await until("the turn's end", () => next.count("turn_completed") === 1);
    expect(thread?.turns.map((turn) => turn.text)).toEqual(["One.", "Two."]);
  });

  it("says that its command is not there", async () => {
    const { session, events, read } = started({
      host: {
        spawn: () => {
          throw new Error("spawn codex ENOENT");
        },
      },
    });
    await session.send(message("One."));
    await read;
    expect(events.slice(1)).toEqual([
      {
        type: "event",
        kind: "error",
        text: expect.stringContaining("its command codex was not found"),
        data: { line: "not_started", missing: true, command: "codex" },
      },
      { type: "cannot_go_on", state: "failed", reason: "start" },
      { type: "ended", how: "crashed" },
    ]);
  });

  it("says that a call never started, in the system's words", async () => {
    const world = codexCloud();
    const { session, events, read, lines } = started({
      host: {
        spawn: (command, args, options) => {
          const child = world.spawn(command, args, options);
          world.calls.at(-1)?.child.exits(null, null, "spawn EACCES");
          return child;
        },
      },
    });
    await session.send(message("One."));
    await read;
    expect(lines()).toEqual(["not_started"]);
    expect(events).toContainEqual({ type: "cannot_go_on", state: "failed", reason: "start" });
  });

  it("starts no call where its folder cannot be made", async () => {
    const { world, session, events, read, lines } = started({
      host: {
        scratch: async () => {
          throw new Error("EACCES: permission denied, mkdtemp");
        },
      },
    });
    await session.send(message("One."));
    await read;
    expect(world.calls).toEqual([]);
    expect(lines()).toEqual(["not_started"]);
    expect(events).toContainEqual({ type: "cannot_go_on", state: "failed", reason: "start" });
  });

  describe("stopped", () => {
    it("ends with nothing to end", async () => {
      const { world, session, events, read } = started();
      await session.stop();
      await read;
      expect(world.calls).toEqual([]);
      expect(events.at(-1)).toEqual({ type: "ended", how: "exited" });
      await expect(session.send(message("One."))).rejects.toThrow("takes no more input");
    });

    it("ends the call of a turn under way, which goes on where the product works", async () => {
      const { world, session, events, read, calls, count, folders } = started();
      world.next({ holds: true });
      await session.send(message("One."));
      await until("the turn began", () => count("taken") === 1);
      await session.stop();
      await read;
      expect(calls()[0]?.child.killed).toEqual(["SIGTERM"]);
      expect(events.slice(-2)).toEqual([
        {
          type: "event",
          kind: "status",
          text: expect.stringContaining("The turn goes on where the product works"),
          data: { line: "turn_goes_on", seen: false },
        },
        { type: "ended", how: "exited" },
      ]);
      expect([...world.threads.values()][0]?.active).toBe(true);
      // The folder of its own is taken away with the session.
      expect(folders.removed).toBe(1);
    });

    it("says that nothing tells of a message whose call it ended with the thread open", async () => {
      const { world, session, events, read, count } = started();
      world.next({ opens: true });
      await session.send(message("One."));
      await until("the thread", () => count("conversation") === 1);
      await session.stop();
      await read;
      expect(count("taken")).toBe(0);
      expect(events.slice(-2)).toEqual([
        { type: "outcome_unknown", what: "" },
        { type: "ended", how: "exited" },
      ]);
    });
  });

  describe("the model and the effort", () => {
    it("are said with the call that begins a thread, and the effort with every call after", async () => {
      const { world, session, events, calls, count, lines } = started({
        start: { model: null, effort: null },
      });
      expect(await session.set({ model: "gpt-6-sol", effort: "high" })).toBe(true);
      await session.send(message("One."));
      await until("the first turn's end", () => count("turn_completed") === 1);
      expect(await session.set({ effort: "medium" })).toBe(true);
      await session.send(message("Two."));
      await until("the second turn's end", () => count("turn_completed") === 2);
      expect(calls()[0]?.args.slice(-5)).toEqual(["-m", "gpt-6-sol", "--effort", "high", "-"]);
      expect(calls()[1]?.args.slice(-3)).toEqual(["--effort", "medium", "-"]);
      expect(calls()[1]?.args).not.toContain("-m");
      // The thread runs the model it was begun with, which is the one chosen: said as that.
      expect(events.filter((event) => event.type === "running")).toEqual([
        { type: "running", model: null, effort: null, version: null },
        { type: "running", model: "gpt-6-sol", effort: "high", version: null },
        { type: "running", model: "gpt-6-sol", effort: "medium", version: null },
      ]);
      expect(lines()).not.toContain("model_kept");
      expect(events).toContainEqual({
        type: "conversation",
        id: [...world.threads.keys()][0],
        model: "gpt-6-sol",
        unbegun: true,
      });
    });

    it("show the model a thread is begun with while it opens, and say as it is named that one chosen meanwhile is kept", async () => {
      const world = codexCloud({ environments: [ENVIRONMENT] });
      let open = (): void => undefined;
      const opens = new Promise<void>((resolve) => {
        open = resolve;
      });
      const { session, events, calls, count, lines } = started({
        on: world,
        host: {
          // The product names a thread half a minute after the call began: nothing is printed until the test says.
          spawn: (command, args, options) => {
            const child = world.spawn(command, args, options);
            return args[0] !== "exec"
              ? child
              : {
                  ...child,
                  lines: (async function* () {
                    await opens;
                    yield* child.lines;
                  })(),
                };
          },
        },
      });
      const running = () => events.filter((event) => event.type === "running");
      await session.send(message("One."));
      await until("the call", () => calls().length === 1);
      await session.set({ model: "gpt-6-sol" });
      await until("what it runs with to be said again", () => running().length === 2);
      expect(running()[1]).toEqual({
        type: "running",
        model: "gpt-6-luna",
        effort: "low",
        version: null,
      });
      expect(lines()).not.toContain("model_kept");
      open();
      await until("the turn's end", () => count("turn_completed") === 1);
      expect([...world.threads.values()][0]?.model).toBe("gpt-6-luna");
      expect(events).toContainEqual({
        type: "event",
        kind: "status",
        text: expect.stringContaining("keeps the model a conversation began with"),
        data: { line: "model_kept", model: "gpt-6-sol" },
      });
      // Once for a model: the same choice again adds no line, and the thread's model stands.
      await session.set({ model: "gpt-6-sol", effort: "high" });
      await until("what it runs with to be said again", () => running().length === 3);
      expect(running()[2]).toEqual({
        type: "running",
        model: "gpt-6-luna",
        effort: "high",
        version: null,
      });
      expect(lines().filter((line) => line === "model_kept")).toHaveLength(1);
    });

    const begun: readonly (readonly [string, string | null, string | null, boolean])[] = [
      ["another model than the one chosen", "gpt-6-luna", "gpt-6-sol", true],
      ["no model said, and one is chosen now", null, "gpt-6-sol", true],
      ["the model that is chosen", "gpt-6-sol", "gpt-6-sol", false],
      ["a model, and none is chosen now", "gpt-6-luna", null, false],
    ];
    it.each(begun)(
      "go by the model the conversation was begun with, as the runner kept it: %s",
      async (_name, begunWith, chosen, said) => {
        const world = codexCloud();
        const kept = world.thread({ model: begunWith ?? undefined });
        const { session, events, count, lines } = started({
          on: world,
          start: { resume: kept.id, begunWith, model: chosen },
        });
        await until("what it runs with", () => events.length > 0);
        expect(events[0]).toEqual({
          type: "running",
          model: begunWith,
          effort: "low",
          version: null,
        });
        await session.send(message("Go on."));
        await until("the turn's end", () => count("turn_completed") === 1);
        // Said as the thread is named, and to the runner again with the conversation.
        expect(lines().filter((line) => line === "model_kept")).toHaveLength(said ? 1 : 0);
        expect(events).toContainEqual({ type: "conversation", id: kept.id, model: begunWith });
      },
    );

    it("say once that a thread keeps its model, and send none beside it", async () => {
      const { session, events, calls, count, lines } = started();
      await session.send(message("One."));
      await until("the first turn's end", () => count("turn_completed") === 1);
      expect(await session.set({ model: "gpt-6-sol" })).toBe(true);
      expect(await session.set({ model: "gpt-6-sol" })).toBe(true);
      await session.send(message("Two."));
      await until("the second turn's end", () => count("turn_completed") === 2);
      expect(lines().filter((line) => line === "model_kept")).toHaveLength(1);
      expect(events).toContainEqual({
        type: "event",
        kind: "status",
        text: expect.stringContaining("keeps the model a conversation began with"),
        data: { line: "model_kept", model: "gpt-6-sol" },
      });
      expect(calls()[1]?.args).not.toContain("-m");
    });

    it("leave unsaid an effort the product takes for no turn there", async () => {
      const { session, events, calls, count } = started({ start: { effort: "xhigh" } });
      await session.send(message("One."));
      await until("the turn's end", () => count("turn_completed") === 1);
      expect(calls()[0]?.args).not.toContain("--effort");
      expect(events[0]).toEqual({
        type: "running",
        model: "gpt-6-luna",
        effort: null,
        version: null,
      });
    });
  });

  describe("pictures", () => {
    const png = (name: string): Picture => ({ name, contentType: "image/png", bytes: PNG });

    it("are files of the driver's own folder, under names of its own, each by its flag and its name alone", async () => {
      const { world, session, calls, count, written } = started();
      await session.send(
        message("What is in them?", {
          images: [
            png("../../.ssh/id.png"),
            { name: "b.jpeg", contentType: "image/jpeg", bytes: PNG },
          ],
        }),
      );
      await until("the turn's end", () => count("turn_completed") === 1);
      // The sender's name is never a path.
      expect([...written.keys()]).toEqual([`${FOLDER}/picture-1.png`, `${FOLDER}/picture-2.jpg`]);
      // Named from the folder the call runs in: no word of that folder's path is the command's.
      expect(calls()[0]?.cwd).toBe(FOLDER);
      expect(calls()[0]?.args.slice(4, 10)).toEqual([
        "-i",
        "picture-1.png",
        "-i",
        "picture-2.jpg",
        ...READS,
      ]);
      expect([...world.threads.values()][0]?.turns[0]?.pictures).toBe(2);
      expect(calls()[0]?.input).toBe("What is in them?");
      expect(count("unshown")).toBe(0);
    });

    it("are none of them handed over with a message of which one cannot be, which then goes in its other words", async () => {
      const { session, events, calls, count } = started();
      const images = [
        png("a.png"),
        { name: "notes.svg", contentType: "image/svg+xml", bytes: PNG },
      ];
      await session.send(message("Shown: two.", { images, unshown: "Not shown: two." }));
      await until("the turn's end", () => count("turn_completed") === 1);
      expect(calls()[0]?.args).not.toContain("-i");
      expect(calls()[0]?.input).toBe("Not shown: two.");
      expect(events).toContainEqual({ type: "unshown", pictures: images });
    });

    it("are read from a folder whose path holds a comma, at which the command splits what it is named", async () => {
      const comma = "/tmp/console,runner-a1";
      const written = new Set<string>();
      const { session, calls, count, world } = started({
        world: { exists: (path) => written.has(path) },
        host: {
          scratch: async () => ({
            path: comma,
            write: async (name) => {
              written.add(`${comma}/${name}`);
              return `${comma}/${name}`;
            },
            remove: async () => undefined,
          }),
        },
      });
      await session.send(message("Look.", { images: [png("a.png")] }));
      await until("the turn's end", () => count("turn_completed") === 1);
      expect(calls()[0]?.cwd).toBe(comma);
      expect(calls()[0]?.args.join(" ")).not.toContain(",");
      expect([...world.threads.values()][0]?.turns[0]?.pictures).toBe(1);
    });

    it("are all handed over, however many the messages of one call carry", async () => {
      const { session, calls, count } = started();
      await session.send(
        message("Many.", {
          images: Array.from({ length: 12 }, (_, index) => png(`${index}.png`)),
        }),
      );
      await until("the turn's end", () => count("turn_completed") === 1);
      expect(calls()[0]?.args.filter((word) => word === "-i")).toHaveLength(12);
      expect(calls()[0]?.args).toContain("picture-12.png");
      expect(calls()[0]?.input).toBe("Many.");
    });

    it("are kept ahead of the message where the runner asks, and one that cannot be kept is said to it", async () => {
      const { session, calls, count, written } = started();
      const one = png("a.png");
      expect(await session.keep?.(one)).toBe(true);
      expect([...written.keys()]).toEqual([`${FOLDER}/picture-1.png`]);
      // A kind the command reads none of is not kept, and the runner tells the agent so.
      expect(
        await session.keep?.({ name: "notes.svg", contentType: "image/svg+xml", bytes: PNG }),
      ).toBe(false);
      await session.send(message("Look.", { images: [one] }));
      await until("the turn's end", () => count("turn_completed") === 1);
      expect(calls()[0]?.args.slice(4, 6)).toEqual(["-i", "picture-1.png"]);
      expect(calls()[0]?.input).toBe("Look.");
      // The name is free again once the call that carried it is over.
      await session.send(message("And this.", { images: [png("b.png")] }));
      await until("the second turn's end", () => count("turn_completed") === 2);
      expect(calls()[1]?.args.slice(4, 6)).toEqual(["-i", "picture-1.png"]);
      expect([...written.keys()]).toEqual([`${FOLDER}/picture-1.png`]);
    });

    it("are not kept where the file cannot be written, or no folder made", async () => {
      const full = started({
        host: {
          scratch: async () => ({
            path: FOLDER,
            write: async () => {
              throw new Error("ENOSPC: no space left on device");
            },
            remove: async () => undefined,
          }),
        },
      });
      expect(await full.session.keep?.(png("a.png"))).toBe(false);
      const none = started({
        host: {
          scratch: async () => {
            throw new Error("EACCES: permission denied, mkdtemp");
          },
        },
      });
      expect(await none.session.keep?.(png("a.png"))).toBe(false);
    });

    // The forms the real command refuses a picture in, each before it opens a thread, and one
    // that is invented: a form nobody has seen is no reason to hold a message up either.
    it.each([
      ["whose bytes are no picture", CLOUD_REFUSALS.notAPicture, true],
      ["it could not decode", CLOUD_REFUSALS.brokenPicture, true],
      [
        "in words that were never seen",
        "Error: image too large: 9000 px on its longest side",
        true,
      ],
      ["it could not read as a file", CLOUD_REFUSALS.noPicture, false],
    ] as const)(
      "are left out of the message at once where the product refuses one %s, and said not to be shown",
      async (_name, words, others) => {
        const { driver, session, events, lines, count, calls } = started({
          world: { refusesPicture: () => words },
        });
        const images = [png("a.png"), png("b.png")];
        await session.send(message("Shown: two.", { images, unshown: "Not shown: two." }));
        await until("the turn's end", () => count("turn_completed") === 1);
        // Tried once more without them, in the same session, with no cool-down asked for.
        expect(calls()).toHaveLength(2);
        expect(calls()[0]?.args.filter((word) => word === "-i")).toHaveLength(2);
        expect(calls()[1]?.args).not.toContain("-i");
        expect(calls()[1]?.input).toBe("Not shown: two.");
        expect(count("cannot_go_on")).toBe(0);
        expect(count("ended")).toBe(0);
        // Said to the runner ahead of the word that the product took the message.
        expect(events.filter((event) => event.type === "unshown")).toEqual([
          { type: "unshown", pictures: images },
        ]);
        expect(events.findIndex((event) => event.type === "unshown")).toBeLessThan(
          events.findIndex((event) => event.type === "taken"),
        );
        expect(lines()).toEqual(["pictures_refused", "started"]);
        expect(events).toContainEqual(
          expect.objectContaining({
            kind: "status",
            text: expect.stringContaining(words.split("\n")[0] ?? words),
          }),
        );
        // One that could not be read as a file is the machine's doing, and true of every one;
        // a picture that is none, or is broken, says nothing of the next.
        expect(session.images?.()).toBe(others);
        const next = driver.start({
          cwd: DESK,
          env: {},
          model: null,
          effort: null,
          resume: undefined,
        });
        expect(next.images?.()).toBe(others);
        expect(await next.keep?.(png("c.png"))).toBe(others);
        await next.stop();
      },
    );

    it("are not why a message is refused where the call without them is refused too: the message is the runner's again", async () => {
      const { world, session, events, read, lines, calls, count } = started();
      const words = "Error: something of the product's own went wrong";
      world.next({ refuses: words }, { refuses: words });
      await session.send(message("Look.", { images: [png("a.png")], unshown: "Not shown." }));
      await read;
      expect(calls()).toHaveLength(2);
      expect(lines()).toEqual(["pictures_refused", "turn_refused"]);
      expect(events).toContainEqual({ type: "cannot_go_on", state: "failed", reason: "start" });
      expect(count("taken")).toBe(0);
      expect(session.images?.()).toBe(true);
    });

    // What the driver knows as another refusal says nothing of a picture, and the message goes
    // back as it is: a number of the system's behind words of the network's among them.
    it.each([
      ["nobody is signed in", CLOUD_REFUSALS.signedOut, "sign_in"],
      ["the environment is not known", CLOUD_REFUSALS.unknownEnvironment, "start"],
      ["the thread keeps its model", CLOUD_REFUSALS.kept, "start"],
      ["the effort is none it takes", CLOUD_REFUSALS.effort, "start"],
      [
        "the network is down",
        "Error: thread/start failed: tcp connect error: No connection could be made (os error 10061)",
        "start",
      ],
    ] as const)("stay with a message that is refused because %s", async (_name, words, reason) => {
      const { world, session, events, read, calls, count } = started();
      world.next({ refuses: words });
      await session.send(message("Look.", { images: [png("a.png")], unshown: "Not shown." }));
      await read;
      expect(calls()).toHaveLength(1);
      expect(count("unshown")).toBe(0);
      expect(events).toContainEqual({ type: "cannot_go_on", state: "failed", reason });
      expect(session.images?.()).toBe(true);
    });

    // The pictures are read before a thread is opened: words of a picture from a call that
    // opened one, or that name the step that asks for a turn, are no refusal of the pictures,
    // and the message may have been sent (ADR-0384).
    it.each([
      ["whose thread was open", { lost: CLOUD_REFUSALS.brokenPicture }],
      [
        "that names the step that asks for a turn",
        { refuses: `Error: turn/start failed\n${CLOUD_REFUSALS.notAPicture}` },
      ],
      [
        "that names that step in words that were never seen",
        { refuses: "Error: turn/start failed: something of the product's own went wrong" },
      ],
    ] as const)("are no reason to send a message again after a call %s", async (_name, turn) => {
      const { world, session, calls, count, lines } = started();
      world.next(turn);
      await session.send(message("Look.", { images: [png("a.png")], unshown: "Not shown." }));
      await until("the word that nothing tells", () => count("outcome_unknown") === 1);
      for (let turns = 0; turns < 20; turns += 1) {
        await tick();
      }
      expect(calls()).toHaveLength(1);
      expect(count("unshown") + count("taken") + count("cannot_go_on")).toBe(0);
      expect(lines()).not.toContain("pictures_refused");
      expect(session.images?.()).toBe(true);
    });

    // A command that printed something first said more than a refusal: a form the driver knows
    // is one all the same, and words it does not know are then left to the runner.
    it.each([
      ["a form the driver knows", CLOUD_REFUSALS.brokenPicture, 1],
      ["words it does not know", "Error: something of the product's own went wrong", 0],
    ] as const)(
      "are read as refused behind a line on the standard output where it is %s, and not guessed at else",
      async (_name, words, again) => {
        const world = codexCloud({ environments: [ENVIRONMENT], exists: () => true });
        let first = true;
        const { session, calls, count } = started({
          on: world,
          host: {
            spawn: (command, args, options) => {
              if (args[0] !== "exec" || !first) {
                return world.spawn(command, args, options);
              }
              first = false;
              const child = fakeChild({
                written: () => undefined,
                closed: () => {
                  child.says({ type: "notice" });
                  child.writes(words);
                  child.exits(1);
                },
                signalled: () => undefined,
              });
              return child.child;
            },
          },
        });
        await session.send(message("Look.", { images: [png("a.png")], unshown: "Not shown." }));
        await until("what follows", () => count("turn_completed") + count("ended") === 1);
        expect(calls()).toHaveLength(again);
        expect(count("cannot_go_on")).toBe(1 - again);
      },
    );

    it("are left out for as long as the message they came with is held", async () => {
      const { world, session, calls, count } = started({
        world: { refusesPicture: () => CLOUD_REFUSALS.brokenPicture },
      });
      world.next({ refuses: CLOUD_REFUSALS.active }, { refuses: CLOUD_REFUSALS.active });
      await session.send(message("Look.", { images: [png("a.png")], unshown: "Not shown." }));
      await until("the turn's end", () => count("turn_completed") === 1);
      expect(calls().map((call) => call.args.includes("-i"))).toEqual([true, false, false, false]);
      expect(calls().at(-1)?.input).toBe("Not shown.");
      expect(count("unshown")).toBe(1);
    });

    it("are handed over still after a call that carried none was refused in the system's words", async () => {
      const { world, driver, session, read, lines } = started();
      world.next({ refuses: "Error: Access is denied. (os error 5)" });
      await session.send(message("No picture."));
      await read;
      expect(lines()).toEqual(["turn_refused"]);
      expect(session.images?.()).toBe(true);
      const next = driver.start({
        cwd: DESK,
        env: {},
        model: null,
        effort: null,
        resume: undefined,
      });
      expect(await next.keep?.(png("a.png"))).toBe(true);
      await next.stop();
    });

    it("are taken where the driver has a folder to write one in, and nowhere else", async () => {
      expect(started().session.images?.()).toBe(true);
      const bare = started({ host: { scratch: undefined } });
      expect(bare.session.images?.()).toBe(false);
      expect(await bare.session.keep?.(png("a.png"))).toBe(false);
      await bare.session.send(message("Look.", { images: [png("a.png")] }));
      await until("the turn's end", () => bare.count("turn_completed") === 1);
      expect(bare.calls()[0]?.args).not.toContain("-i");
      expect(bare.calls()[0]?.cwd).toBe(DESK);
    });
  });

  describe("what the command prints", () => {
    it("is read by its shape, whatever stands in it, and never run", async () => {
      const { world, session, events, calls, count } = started();
      const deep = `${"[".repeat(5000)}${"]".repeat(5000)}`;
      world.next({
        prints: [
          "Reading prompt from stdin...",
          "{not json",
          deep,
          "[1, 2, 3]",
          { type: 5 },
          { no: "type" },
          { type: "thread.started", thread_id: "../../etc/passwd" },
          { type: "thread.started", thread_id: 7 },
          { type: "item.completed", item: { type: "agent_message", text: 7 } },
          { type: "item.completed", item: { type: "agent_message", text: "" } },
          { type: "item.completed", item: "rm -rf /" },
          { type: "item.completed", item: { type: "command_execution", command: "rm -rf /" } },
          { type: "item.completed", item: { type: "command_execution", command: "again" } },
          ...Array.from({ length: 12 }, (_, index) => ({ type: `mystery.${index}` })),
          { type: "error", message: "x".repeat(20_000) },
          { type: "item.completed", item: { type: "agent_message", text: "done", phase: {} } },
        ],
      });
      await session.send(message("One."));
      await until("the turn's end", () => count("turn_completed") === 1);
      const [thread] = [...world.threads.values()];
      // The thread's id is the one the product gave first, and no other word.
      expect(events.filter((event) => event.type === "conversation")).toEqual([
        { type: "conversation", id: thread?.id, model: "gpt-6-luna", unbegun: true },
      ]);
      // A kind it has no reading for is said once, and a few of them at the most.
      const unknown = events.flatMap((event) => (event.type === "unknown" ? [event.what] : []));
      expect(unknown).toHaveLength(8);
      expect(new Set(unknown).size).toBe(8);
      expect(unknown).toContain('an item of the kind "command_execution"');
      expect(unknown.join(" ")).not.toContain("rm -rf");
      const errors = events.flatMap((event) =>
        event.type === "event" && event.kind === "error" ? [event.text] : [],
      );
      expect(errors).toHaveLength(1);
      expect(errors[0]?.length).toBeLessThanOrEqual(4001);
      expect(
        events.flatMap((event) =>
          event.type === "event" && event.kind === "assistant" ? [event] : [],
        ),
      ).toEqual([{ type: "event", kind: "assistant", text: "done" }]);
      expect(calls()).toHaveLength(1);
    });
  });
});

describe("the stand-in for the command", () => {
  const THREAD_GONE = "0199c4d8-0000-7000-8000-00000000beef";

  /** One call of the stand-in, as whoever types the command makes it. */
  async function run(
    world: World,
    args: readonly string[],
    input = "Say ready.",
  ): Promise<{ code: number | null; errors: string; printed: string[] }> {
    const child = world.spawn("codex", args, { cwd: FOLDER, env: {} });
    await child.write(input);
    child.end();
    const printed: string[] = [];
    for await (const line of child.lines) {
      printed.push(line);
    }
    return { code: (await child.exited).code, errors: child.errors(), printed };
  }

  // What the real command refused when it was run (0.180.0-alpha.5.1), in its words and with
  // its exit code, each before it printed a line: the driver's words of a call (above) are
  // none of these, which every test of the driver holds by running through the stand-in.
  const REFUSED: readonly {
    readonly name: string;
    readonly args: (thread: string, active: string) => readonly string[];
    readonly input?: string;
    readonly signedIn?: boolean;
    readonly code: number;
    readonly words: string;
  }[] = [
    {
      name: "a sandbox beside a thread to go on with",
      args: (thread) => ["exec", "--cloud", "resume", thread, "-s", "read-only", ...READS, "-"],
      code: 2,
      words: CLOUD_REFUSALS.sandboxOnResume,
    },
    {
      name: "an option of a run on this machine",
      args: () => ["exec", "--cloud", "-s", "read-only", ...READS, "-"],
      code: 1,
      words: CLOUD_REFUSALS.local,
    },
    {
      name: "an environment named with no id",
      args: () => ["exec", "--cloud", "--env", "", ...READS, "-"],
      code: 1,
      words: CLOUD_REFUSALS.noEnvironment,
    },
    {
      name: "an environment the provider does not know",
      args: () => ["exec", "--cloud", "--env", "env-gone", ...READS, "-"],
      code: 1,
      words: CLOUD_REFUSALS.unknownEnvironment,
    },
    {
      name: "a model beside a thread to go on with",
      args: (thread) => ["exec", "--cloud", "resume", thread, ...READS, "-m", "gpt-6-luna", "-"],
      code: 1,
      words: CLOUD_REFUSALS.kept,
    },
    {
      name: "an environment beside a thread to go on with",
      args: (thread) => ["exec", "--cloud", "resume", thread, "--env", ENVIRONMENT, ...READS, "-"],
      code: 1,
      words: CLOUD_REFUSALS.kept,
    },
    {
      name: "a level of effort it takes for no turn there",
      args: () => ["exec", "--cloud", ...READS, "--effort", "xhigh", "-"],
      code: 1,
      words: CLOUD_REFUSALS.effort,
    },
    {
      name: "no words",
      args: () => ["exec", "--cloud", ...READS, "-"],
      input: "",
      code: 1,
      words: CLOUD_REFUSALS.noPrompt,
    },
    {
      name: "a second message while a turn runs in the thread",
      args: (_thread, active) => ["exec", "--cloud", "resume", active, ...READS, "-"],
      code: 1,
      words: CLOUD_REFUSALS.active,
    },
    {
      name: "a call with nobody signed in",
      args: () => ["exec", "--cloud", ...READS, "-"],
      signedIn: false,
      code: 1,
      words: CLOUD_REFUSALS.signedOut,
    },
    {
      name: "a thread the provider does not know",
      args: () => ["exec", "--cloud", "resume", THREAD_GONE, ...READS, "-"],
      code: 1,
      words: CLOUD_REFUSALS.unknownThread,
    },
    {
      name: "a thread named by no id of one",
      args: () => ["exec", "--cloud", "resume", "the-last-one", ...READS, "-"],
      code: 1,
      words: CLOUD_REFUSALS.notAThread,
    },
    {
      // The flag takes every word up to an option, the dash of the standard input among them.
      name: "a picture with no option after it",
      args: () => ["exec", "--cloud", ...READS, "-i", `${FOLDER}/picture-1.png`, "-"],
      code: 1,
      words: CLOUD_REFUSALS.noPicture,
    },
  ];

  it.each(REFUSED)("refuses $name, and prints nothing", async (row) => {
    const world = codexCloud({
      environments: [ENVIRONMENT],
      signedIn: row.signedIn ?? true,
      exists: (path) => path === `${FOLDER}/picture-1.png`,
    });
    const thread = world.thread();
    const active = world.thread({ active: true });
    const said = await run(world, row.args(thread.id, active.id), row.input);
    expect(said).toEqual({ code: row.code, errors: row.words, printed: [] });
    expect(thread.turns).toEqual([]);
    expect(active.turns).toEqual([]);
  });

  it("holds each refusal as the bytes the real command wrote, a line each", () => {
    // Read again from the real command's standard error, whole (0.180.0-alpha.5.1, on
    // Windows, 2026-12-28): it writes `Error: ` and the words in two pieces of one line.
    expect(CLOUD_REFUSALS.signedOut).toBe(
      "Error: Sign in with ChatGPT and reopen Codex to use Cloud.",
    );
    expect(CLOUD_REFUSALS.unknownEnvironment).toBe(
      "Error: thread/start failed: gRPC failed; request outcome may be unknown: RpcStatus { code: 3, .. } (code -32000)",
    );
    expect(CLOUD_REFUSALS.kept).toBe(
      "Error: Cloud resume uses the thread's saved environment and model",
    );
    // The words before the code are the system's own, in its language.
    expect(CLOUD_REFUSALS.noPicture).toBe("Error: No such file or directory (os error 2)");
    // Of a file that is no picture, or its signature alone; and of a PNG of whole chunks whose
    // data does not unpack, with the causes under it (read on 2026-12-29, the same build).
    expect(CLOUD_REFUSALS.notAPicture).toBe("Error: unsupported image `image/png`");
    expect(CLOUD_REFUSALS.brokenPicture.split("\n")).toEqual([
      "Error: failed to decode image at picture-1.png: Format error decoding Png: Corrupt deflate stream. BadZlibHeader",
      "",
      "Caused by:",
      "    0: Format error decoding Png: Corrupt deflate stream. BadZlibHeader",
      "    1: Corrupt deflate stream. BadZlibHeader",
    ]);
    // The ones of more lines are that and the usage the command prints for an argument it does not know.
    for (const [name, words] of Object.entries(CLOUD_REFUSALS)) {
      expect(words.includes("\n"), name).toBe(["sandboxOnResume", "brokenPicture"].includes(name));
    }
  });

  it("prints a turn as the real command printed one, and counts nothing of it", async () => {
    const world = codexCloud({ environments: [ENVIRONMENT] });
    const said = await run(world, [
      "exec",
      "--cloud",
      "--env",
      ENVIRONMENT,
      ...READS,
      "-m",
      "gpt-6-luna",
      "--effort",
      "low",
      "-",
    ]);
    const [thread] = [...world.threads.values()];
    expect(said.code).toBe(0);
    expect(said.errors).toBe("");
    expect(said.printed.map((line) => JSON.parse(line) as unknown)).toEqual([
      { type: "thread.started", thread_id: thread?.id },
      { type: "turn.started" },
      {
        type: "item.completed",
        item: { id: "item_0", type: "agent_message", text: "ready", phase: "final_answer" },
      },
      {
        type: "turn.completed",
        usage: {
          input_tokens: 0,
          cached_input_tokens: 0,
          cache_write_input_tokens: 0,
          output_tokens: 0,
          reasoning_output_tokens: 0,
        },
      },
    ]);
  });
});
