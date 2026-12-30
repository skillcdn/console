import { describe, expect, it } from "vitest";
import type { RestRunnerLeft, RestRunnerLeftInput } from "../agent-hosting.js";
import { ApiError } from "../client.js";
import type { KeptBySource, RunnerState } from "../runner/runner.js";
import { leaveToConsole, type RunnerFiles, takeFromConsole } from "./runner-left.js";
import { onceAtMachine } from "./runner-settings.js";

// An account that moves between a machine and the console (ADR-0392), at the machine: what the
// runner there leaves as it stands back, what it takes as it begins again, and what it does
// where the console does not answer, or its own runner has the account still.

const MACHINE = { name: "mac-mini", os: "Darwin", user: "mira" };
const files = (state?: RunnerState, slack?: KeptBySource, beside: object = {}) => {
  const at = { state, beside, kept: new Map(slack === undefined ? [] : [["slack", slack]]) };
  const written: string[] = [];
  const read: RunnerFiles = {
    state: {
      load: async () => at.state,
      text: async () =>
        at.state === undefined ? undefined : JSON.stringify({ ...at.state, ...at.beside }),
      save: async (next) => {
        written.push("state");
        at.state = next;
      },
    },
    sources: ["slack", "discord"],
    kept: {
      load: async (source) => at.kept.get(source),
      save: async (source, next) => {
        written.push(source);
        at.kept.set(source, next);
      },
    },
  };
  return { at, files: read, written };
};
const gone = new ApiError(503, "unavailable", "Try again.");
const unknown = new ApiError(404, "not_found", "Nothing here.");

describe("a runner that stands back", () => {
  it("leaves its state and what each source keeps, with the machine it is on", async () => {
    const turns = [{ signals: [[5, 5] as const], says: { said: [[5, 5] as const], named: [] } }];
    const own = { delivered: 7, conversation: undefined, driver: "claude" };
    const mine = files({ ...own, kept: [6], turns }, [
      ["carried:C0OPS:1", "said"],
      // Nothing the console could keep: left out, and the rest is left all the same.
      ["carried:\u0000", "said"],
      ["", "said"],
    ]);
    const sent: RestRunnerLeftInput[] = [];
    const said: string[] = [];
    const settled = await leaveToConsole({
      client: {
        leaveRunner: async (input) => {
          sent.push(input);
          return { taken: true };
        },
      },
      files: mine.files,
      machine: MACHINE,
      say: (line) => said.push(line),
    });
    expect(settled).toBe(true);
    expect(sent).toEqual([
      {
        machine: MACHINE,
        state: { delivered: 7, driver: "claude", kept: [6], turns },
        kept: { slack: [["carried:C0OPS:1", "said"]] },
      },
    ]);
    expect(said).toEqual([expect.stringContaining("was left to the console's own")]);
    // It is the console's to read the agent from here on, and stands here no more.
    expect(mine.at.state).toEqual(own);
  });

  it("says which signals nobody is known to have read where another machine had the account since, and nothing where there are none", async () => {
    const said: string[] = [];
    const leave = (state: RunnerState) => {
      const mine = files(state);
      return leaveToConsole({
        client: { leaveRunner: async () => ({ taken: false }) },
        files: mine.files,
        machine: MACHINE,
        say: (line) => said.push(line),
      }).then((settled) => ({ settled, state: mine.at.state }));
    };
    const plain: RunnerState = { delivered: 9, conversation: "local-1", driver: "claude" };
    expect(await leave(plain)).toEqual({ settled: true, state: plain });
    expect(said).toEqual([]);
    const work = { since: 1_798_000_200_000, turn: true, signals: [8], session: "0193-s" };
    const owed: RunnerState = {
      ...plain,
      kept: [3, [4, 4]],
      unsure: [[6, 6]],
      // Of a turn that may be at work still: one signal of it is the agent's to hear no more.
      told: { done: [[12, 12]] },
      turns: [{ signals: [[11, 12]], says: { said: [[11, 12]], named: [] } }],
      atWork: { ...work, seen: 1_798_000_300_000 },
      cut: { ...work, at: 1_798_000_300_000, by: "stopped", times: 1, signals: [1] },
    };
    // They stay here: another try of a machine that is the last after all finds them.
    expect(await leave(owed)).toEqual({ settled: true, state: owed });
    expect(said).toEqual([
      "what this runner had put by was not taken, another one having had the account since: #1, #3, #4, #6, #8, #11, which nobody is known to have read the agent. What they say: console agent signals me",
    ]);
  });

  it("says which words of its file it does not read, and so did not leave", async () => {
    const leave = async (beside: object) => {
      const said: string[] = [];
      const mine = files({ delivered: 7, conversation: undefined, unsure: [[3, 3]] }, [], beside);
      await leaveToConsole({
        client: { leaveRunner: async () => ({ taken: true }) },
        files: mine.files,
        machine: MACHINE,
        say: (line) => said.push(line),
      });
      // The file is written anew only where all of it was left: what was not stands there alone.
      expect(mine.written).toEqual(said.length > 1 ? [] : ["state"]);
      return said.slice(1);
    };
    expect(await leave({ kept: [4, [5, 6]], told: { done: [[7, 7]] } })).toEqual([]);
    expect(await leave({ kept: { from: 4 }, cut: { at: "now" }, later: 1 })).toEqual([
      expect.stringMatching(/ \(work\/runner-state\.json\): kept, cut, later$/),
    ]);
  });

  it("says that it let go where it kept nothing, tries again where the console does not answer, and not where it moves no account", async () => {
    const answers: (Error | { taken: boolean })[] = [gone, { taken: false }, unknown];
    const sent: RestRunnerLeftInput[] = [];
    const leave = () =>
      leaveToConsole({
        client: {
          leaveRunner: async (input) => {
            sent.push(input);
            const next = answers.shift();
            if (next === undefined || next instanceof Error) {
              throw next;
            }
            return next;
          },
        },
        files: files().files,
        machine: MACHINE,
        say: () => undefined,
      });
    expect(await leave()).toBe(false);
    expect(await leave()).toBe(true);
    expect(await leave()).toBe(true);
    expect(sent[0]).toEqual({ machine: MACHINE, state: null, kept: {} });
  });
});

describe("a runner that is to begin on a machine", () => {
  const take = (answers: (Error | RestRunnerLeft)[], mine = files()) => {
    const said: string[] = [];
    let paused = 0;
    return {
      mine,
      said,
      paused: () => paused,
      done: takeFromConsole({
        client: {
          runnerLeft: async () => {
            const next = answers.shift();
            if (next === undefined || next instanceof Error) {
              throw next ?? new Error("asked once more than was answered");
            }
            return next;
          },
        },
        files: mine.files,
        machine: MACHINE,
        say: (line) => said.push(line),
        pause: async () => {
          paused += 1;
          return false;
        },
      }),
    };
  };

  it("takes what the console's own left over its own files, the state last", async () => {
    const mine = files(
      {
        delivered: 7,
        conversation: "old",
        driver: "claude",
        product: { started: "2.1.0" },
      },
      [["carried:C0OPS:1", "said"]],
    );
    const at = take(
      [
        {
          held: false,
          state: { delivered: 30, driver: "codex-cloud", conversation: "0193", kept: [29] },
          kept: { slack: [["carried:C0OPS:2", "said"]], other: [["x", "y"]] },
          behind: null,
        },
      ],
      mine,
    );
    expect(await at.done).toBe("ready");
    expect(mine.written).toEqual(["slack", "state"]);
    expect(mine.at.state).toMatchObject({
      delivered: 30,
      driver: "codex-cloud",
      conversation: "0193",
      kept: [[29, 29]],
      product: { started: "2.1.0" },
    });
    expect(mine.at.kept.get("slack")).toEqual([["carried:C0OPS:2", "said"]]);
  });

  it("takes what it reads of a state a later release left, and says what it does not", async () => {
    const at = take([
      {
        held: false,
        state: { delivered: 30, kept: [[28, 29]], unsure: "#4", later: true },
        kept: {},
        behind: null,
      },
    ]);
    expect(await at.done).toBe("ready");
    expect(at.mine.at.state).toMatchObject({ delivered: 30, kept: [[28, 29]] });
    expect(at.said).toEqual([
      expect.stringMatching(/ was not read whole here, .*: unsure, later$/),
      expect.stringContaining("goes on from where the console's own left off"),
    ]);
  });

  it("begins with its own where nothing newer was left, and waits while the console's own has the account", async () => {
    const none = take([{ held: false, state: null, kept: {}, behind: null }]);
    expect(await none.done).toBe("ready");
    expect(none.mine.written).toEqual([]);
    const held = take([{ held: true, state: { delivered: 3 }, kept: {}, behind: null }]);
    expect(await held.done).toBe("held");
    expect(held.mine.written).toEqual([]);
  });

  it("puts back what it had put by itself and never left, and nothing of another machine's", async () => {
    const own = (): RunnerState => ({
      delivered: 12,
      conversation: "local-1",
      driver: "claude",
      kept: [8, 12],
    });
    const back = (name: string) =>
      take(
        [
          {
            held: false,
            state: { delivered: 30, driver: "codex-cloud", kept: [29] },
            kept: {},
            behind: { machine: { ...MACHINE, name }, after: 10 },
          },
        ],
        files(own()),
      );
    const here = back(MACHINE.name);
    expect(await here.done).toBe("ready");
    expect(here.mine.at.state?.kept).toEqual([
      [8, 8],
      [29, 29],
    ]);
    const other = back("old-mini");
    expect(await other.done).toBe("ready");
    expect(other.mine.at.state?.kept).toEqual([[29, 29]]);
  });

  it("asks for as long as the console is away, however long, and goes on with its own where the answer does not read", async () => {
    const away = [
      gone,
      new ApiError(0, "network", "The server could not be reached."),
      new ApiError(429, "too_many_requests", "Later."),
      ...Array.from({ length: 40 }, () => gone),
    ];
    const again = take([
      ...away,
      { held: false, state: { delivered: 9, kept: [4] }, kept: {}, behind: null },
    ]);
    expect(await again.done).toBe("ready");
    expect(again.paused()).toBe(away.length);
    expect(again.mine.at.state).toMatchObject({ delivered: 9, kept: [[4, 4]] });
    // Said once, and not at every try.
    expect(again.said).toEqual([
      expect.stringContaining("is asked for again (unavailable)"),
      expect.stringContaining("goes on from where the console's own left off"),
    ]);
    const odd = new ApiError(200, "invalid_response", "The answer could not be read.");
    const never = take([odd, odd, odd, odd, odd]);
    expect(await never.done).toBe("ready");
    expect(never.said).toEqual([expect.stringContaining("could not be read (invalid_response)")]);
    const older = take([unknown]);
    expect(await older.done).toBe("ready");
    expect(older.said).toEqual([]);
  });
});

describe("a runner on a machine whose account goes away and comes back", () => {
  it("leaves once, with another try where that failed, and begins once the console's own let the account go", async () => {
    const reads = ["console", "console", "console", "machine", "machine", "machine"];
    const left: boolean[] = [];
    const taken: string[] = [];
    const said: string[] = [];
    const back = await onceAtMachine({
      read: async () => reads.shift() ?? "machine",
      atConsole: (read) => read === "console",
      stopped: new Promise(() => undefined),
      say: (line) => said.push(line),
      leave: async () => {
        left.push(left.length > 0);
        return left.length > 1;
      },
      take: async () => {
        taken.push("asked");
        return taken.length < 3 ? "held" : "ready";
      },
      lookAgainMs: 1,
      heldAgainMs: 1,
    });
    expect(back).toEqual({ read: "machine" });
    expect(left).toEqual([false, true]);
    expect(taken).toHaveLength(3);
    expect(said).toEqual([
      expect.stringContaining("this runner hands its agent nothing and waits"),
      expect.stringContaining("the console's own runner has the account still"),
      expect.stringContaining("this runner goes on"),
    ]);
  });

  it("ends where it is asked to stop while the console's own has the account", async () => {
    let stop: () => void = () => undefined;
    const stopped = new Promise<void>((resolve) => {
      stop = resolve;
    });
    const over = onceAtMachine({
      read: async () => "machine",
      atConsole: () => false,
      stopped,
      say: () => undefined,
      take: async () => "held",
      heldAgainMs: 60_000,
    });
    stop();
    expect(await over).toBe("stopped");
  });
});
