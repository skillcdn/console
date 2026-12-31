import { describe, expect } from "vitest";
import {
  heldClock,
  it,
  MIRA,
  type Over,
  ownClock,
  STARTED,
  sessionOf,
  sleep,
  TOKEN,
  until,
} from "./testing/runner.js";
import type { CommandEnd, RunCommand } from "./types.js";

// The runner and its machine: its load, the desk's autosave, the jobs of runner.json, and the
// times it did not run.

ownClock();

/** What a look at the machine measured. */
const LOAD = {
  at: "2031-03-03T09:00:00.000Z",
  account: { processes: 41, memory: 3 * 1024 ** 3, cpu: 134, lasting: null },
  machine: {
    cores: 8,
    cpu: 232,
    load: 2.31,
    memory: 16 * 1024 ** 3,
    free: 4 * 1024 ** 3,
    swap: 0,
  },
};

describe.concurrent("the runner", () => {
  it("says what keeps it with every heartbeat, as it was found when it started, and nothing where nothing was (ADR-0292)", async ({
    setup,
  }) => {
    const { console } = setup({ keeper: { by: "launchd", login: true } });
    await until("a second heartbeat", () => console.beats.length >= 2);
    expect(console.beats.map((beat) => beat.kept)).toEqual(
      console.beats.map(() => ({ by: "launchd", login: true })),
    );
    // A runner no service of the command's keeps says that too: a name of none.
    const byHand = setup({ keeper: { by: null, login: null } });
    await until("the first heartbeat", () => byHand.console.beats.length >= 1);
    expect(byHand.console.beats[0]?.kept).toEqual({ by: null, login: null });
    // One that could not tell sends no word of it.
    const mute = setup();
    await until("the first heartbeat", () => mute.console.beats.length >= 1);
    expect(mute.console.beats[0]).not.toHaveProperty("kept");
  });

  it("says what it measured of its machine with the heartbeats after a look, a few minutes apart, and nothing where it measures nothing (ADR-0293)", async ({
    setup,
  }) => {
    let looks = 0;
    const { console, log } = setup({
      loadFirstMs: 60,
      loadEveryMs: 60_000,
      load: async () => {
        looks += 1;
        return { load: LOAD, lasting: [] };
      },
    });
    // The heartbeat a runner starts with says none: the look is not in the way of it.
    await until("the first heartbeat", () => console.beats.length >= 1);
    expect(console.beats[0]).not.toHaveProperty("load");
    await until("a heartbeat with the load", () => console.beats.at(-1)?.load !== undefined);
    expect(console.beats.at(-1)?.load).toEqual(LOAD);
    // Said again with each heartbeat as it was measured, and measured once in its minutes.
    const said = console.beats.length;
    await until("two heartbeats more", () => console.beats.length >= said + 2);
    expect(console.beats.at(-1)?.load).toEqual(LOAD);
    expect(looks).toBe(1);
    expect(log.join("\n")).not.toContain("not measured");
    // A runner that is handed no look says nothing of its machine's load.
    const mute = setup();
    await until("a second heartbeat", () => mute.console.beats.length >= 2);
    expect(mute.console.beats.at(-1)).not.toHaveProperty("load");
  });

  it("goes on where a look at the machine fails, and says nothing of it but in its log (ADR-0293)", async ({
    setup,
  }) => {
    const { console, log } = setup({
      loadFirstMs: 0,
      loadEveryMs: 60_000,
      load: async () => {
        throw Object.assign(new Error("spawn ps ENOENT"), { code: "ENOENT" });
      },
    });
    await until("the look", () => log.some((line) => line.includes("was not measured")));
    const said = console.beats.length;
    await until("a heartbeat more", () => console.beats.length > said);
    expect(console.beats.at(-1)).not.toHaveProperty("load");
    // A figure out of the console's bounds is not said on: it would cost the heartbeat whole.
    const odd = setup({
      loadFirstMs: 0,
      loadEveryMs: 60_000,
      load: async () => ({
        load: {
          ...LOAD,
          account: { ...LOAD.account, memory: -1, cpu: Number.NaN },
        },
        lasting: [],
      }),
    });
    await until("the look", () => odd.log.some((line) => line.includes("out of bounds")));
    const heard = odd.console.beats.length;
    await until("a heartbeat more", () => odd.console.beats.length > heard);
    expect(odd.console.beats.at(-1)).not.toHaveProperty("load");
  });

  it("tells its agent once, with its next message, of a process of its account that passed a day, and keeps that it did (ADR-0293)", async ({
    setup,
  }) => {
    const started = Date.parse("2031-02-14T09:00:00.000Z");
    const lasting = [{ pid: 4242, started, name: "node", memory: 400 * 1024 ** 2, days: 17 }];
    const NOTE =
      "A process of your OS account has run for more than a day outside your session: node (400 MB, 17 days). End it where you no longer use it; console agent me says what your account holds on this machine.";
    const { console, product, saved, log, begun } = setup({
      loadFirstMs: 0,
      loadEveryMs: 60_000,
      load: async () => ({ load: LOAD, lasting }),
    });
    await until("a heartbeat with the load", () => console.beats.at(-1)?.load !== undefined);
    // Nobody is woken for it: it waits for a message.
    await sleep(120);
    expect(product.sessions).toHaveLength(0);
    const session = await begun();
    expect(session.sent[0]?.text).toContain(NOTE);
    await until("the list kept", () => saved.some((state) => state.lasting !== undefined));
    expect(saved.at(-1)?.lasting).toEqual([`4242:${started}`]);
    expect(log.join("\n")).toContain("the agent was told of 1 process of its OS account");
    // The next message says nothing of it again.
    session.emit(...STARTED, { type: "taken" });
    session.emit({ type: "turn_completed" });
    console.signal({ text: "And then." });
    await until("the second message", () => session.sent.length === 2);
    expect(session.sent[1]?.text).not.toContain("more than a day");
  });

  it("says nothing of such a process to an agent whose product works elsewhere, which can end none on this machine (ADR-0381)", async ({
    setup,
  }) => {
    const started = Date.parse("2031-02-14T09:00:00.000Z");
    const lasting = [{ pid: 4242, started, name: "node", memory: 400 * 1024 ** 2, days: 17 }];
    const { console, saved, begun } = setup({
      driver: { desk: "away" },
      loadFirstMs: 0,
      loadEveryMs: 60_000,
      load: async () => ({ load: LOAD, lasting }),
    });
    await until("a heartbeat with the load", () => console.beats.at(-1)?.load !== undefined);
    const session = await begun();
    expect(session.sent[0]?.text).not.toContain("more than a day");
    expect(session.sent[0]?.text).toContain("Begin.");
    session.emit(...STARTED, { type: "taken" }, { type: "turn_completed" });
    await console.turnOver();
    // Told of none, it is kept as told of none.
    expect(saved.some((state) => state.lasting !== undefined)).toBe(false);
  });

  it("says to an agent whose product works elsewhere that the machine that slept is its runner's, and not the one it works on (ADR-0381)", async ({
    setup,
  }) => {
    const time = heldClock();
    const { console, log, begun } = setup({ driver: { desk: "away" }, now: time.now });
    const session = await begun();
    session.emit(
      ...STARTED,
      { type: "event", kind: "assistant", text: "Begun." },
      { type: "turn_completed" },
    );
    await sleep(120);
    time.pass(3 * 60 * 60_000);
    await until("the runner's own line", () => log.some((line) => line.includes("did not run")));
    console.signal({ text: "Go on." });
    await until("the next message", () => session.sent.length === 2);
    expect(session.sent[1]?.text).toContain(
      "the machine it runs on, which is not the one you work on, was asleep",
    );
  });

  it("says nothing again of a process a runner before it told its agent of, and says one that came since (ADR-0293)", async ({
    setup,
  }) => {
    const started = Date.parse("2031-02-14T09:00:00.000Z");
    const old = {
      pid: 4242,
      started: started + 30_000,
      name: "node",
      memory: 400 * 1024 ** 2,
      days: 17,
    };
    const fresh = { pid: 5151, started, name: "python3", memory: 200 * 1024 ** 2, days: 2 };
    let seen = [old];
    let looks = 0;
    const { console, saved, begun } = setup({
      // Kept by the runner before this one: the same process, its start read half a minute apart.
      state: { delivered: 0, conversation: undefined, lasting: [`4242:${started}`] },
      loadFirstMs: 0,
      loadEveryMs: 80,
      load: async () => {
        looks += seen.length === 2 ? 1 : 0;
        return { load: LOAD, lasting: seen };
      },
    });
    await until("a heartbeat with the load", () => console.beats.at(-1)?.load !== undefined);
    const session = await begun();
    expect(session.sent[0]?.text).not.toContain("more than a day");
    // Another passes its day: it alone is said, with the message after the look that found it.
    seen = [old, fresh];
    await until("it to be looked at twice", () => looks === 2);
    session.emit(...STARTED, { type: "taken" });
    session.emit({ type: "turn_completed" });
    console.signal({ text: "And then." });
    await until("the second message", () => session.sent.length === 2);
    expect(session.sent[1]?.text).toContain(
      "A process of your OS account has run for more than a day outside your session: python3 (200 MB, 2 days).",
    );
    expect(session.sent[1]?.text).not.toContain("node (");
    await until("the list kept", () => saved.at(-1)?.lasting?.length === 2);
    expect(saved.at(-1)?.lasting).toEqual([`4242:${started}`, `5151:${started}`]);
  });

  // Staged, committed in the runner's own words where something changed, pushed; what the agent
  // committed itself is pushed where nothing did. A step that fails is said by how git ended.
  const ADDED = ["rev-parse --is-inside-work-tree", "add --all -- . :(exclude)work"];
  const COMMITTED = [
    ...ADDED,
    "diff --cached --quiet",
    "commit --quiet --message Autosave at the end of a session",
  ];
  const ends =
    (codes: Record<string, number>) =>
    ([step = ""]: readonly string[]): number =>
      codes[step] ?? 0;
  it.for<[string, Over, string[], string?]>([
    [
      "commits what changed, and pushes it",
      { git: ends({ diff: 1 }) },
      [...COMMITTED, "push --quiet"],
      "the desk was saved",
    ],
    [
      "commits nothing where nothing changed, and pushes",
      {},
      [...ADDED, "diff --cached --quiet", "push --quiet"],
      "the desk was saved",
    ],
    [
      "asks no more of a desk that is no repository",
      { git: ends({ "rev-parse": 128 }) },
      ["rev-parse --is-inside-work-tree"],
    ],
    ["asks nothing where runner.json says no", { config: { autosave: false } }, []],
    [
      "says that the push was refused",
      { git: ends({ diff: 1, push: 128 }) },
      [...COMMITTED, "push --quiet"],
      "the desk was committed and not pushed: git push ended in 128",
    ],
    [
      "says that the commit failed, and pushes nothing",
      { git: ends({ diff: 1, commit: 1 }) },
      COMMITTED,
      "the desk was not saved: git commit ended in 1",
    ],
  ])(
    "saves the desk at the end of a session (ADR-0088): %s",
    async ([, over, steps, line], { setup }) => {
      const { console, product, log, gitted, runner, done } = setup(over);
      console.signal({ text: "Write it down." });
      await sessionOf(product);
      console.signal({ kind: "stop" });
      await until("the session to end", () => log.some((one) => one.includes("ended: stopped")));
      runner.stop();
      await done;
      expect(gitted).toEqual(steps);
      expect(log.filter((one) => one.startsWith("the desk was "))).toEqual(
        line === undefined ? [] : [line],
      );
    },
  );

  it("hands the push of the desk the token the account's store keeps for its git host, and no other step", async ({
    setup,
  }) => {
    for (const token of [undefined, TOKEN]) {
      const { console, product, log, gitted, handedGit } = setup({
        git: ends({ diff: 1 }),
        before: (at) => {
          if (token !== undefined) {
            at.secrets.set("git.token", token);
          }
        },
      });
      console.signal({ text: "Write it down." });
      await sessionOf(product);
      console.signal({ kind: "stop" });
      await until("the desk to be saved", () => log.includes("the desk was saved"));
      expect(handedGit.get("push")).toMatchObject({ token });
      expect(handedGit.get("add")).toBeUndefined();
      expect(handedGit.get("commit")).toBeUndefined();
      expect(gitted.join("\n")).not.toContain(TOKEN);
    }
  });

  /** A git host that answers no push until a test says so, or until the push is ended: how each ended, in order. */
  const slowHost = () => {
    const answers: ((code: number) => void)[] = [];
    const git: NonNullable<Over["git"]> = (args, handed) =>
      args[0] !== "push"
        ? ends({ diff: 1 })(args)
        : new Promise<number | null>((resolve) => {
            answers.push(resolve);
            handed?.signal?.addEventListener("abort", () => resolve(null), { once: true });
            if (handed?.timeoutMs !== undefined) {
              setTimeout(() => resolve(null), handed.timeoutMs).unref();
            }
          });
    return { git, answers };
  };
  const ofTheDesk = (log: readonly string[]) =>
    log.filter((one) => one.startsWith("the desk was "));

  it("ends within its time where the git host answers no push, and says that the desk was not pushed", async ({
    setup,
  }) => {
    const { git, answers } = slowHost();
    const { console, product, log, runner, done } = setup({ git, pushEndMs: 50 });
    console.signal({ text: "Write it down." });
    await sessionOf(product);
    runner.stop();
    expect(await done).toBe("stopped");
    expect(answers).toHaveLength(1);
    expect(ofTheDesk(log)).toEqual([
      "the desk was committed and not pushed: the runner ended before git push did, and the next autosave pushes it",
    ]);
    expect(log.at(-1)).toBe("the runner stopped");
  });

  it("ends a push that began before the runner's end as it does one of its own, with no session open", async ({
    setup,
  }) => {
    const { git, answers } = slowHost();
    const { console, product, log, runner, done } = setup({ git, pushEndMs: 50 });
    console.signal({ text: "Write it down." });
    await sessionOf(product);
    console.signal({ kind: "stop" });
    await until("the push", () => answers.length === 1);
    await sleep(100);
    expect(ofTheDesk(log)).toEqual([]);
    runner.stop();
    await done;
    expect(ofTheDesk(log)).toEqual([expect.stringContaining("the runner ended before git push")]);
  });

  it("goes on with its agent and its heartbeat while a push does, and pushes once more what was saved meanwhile", async ({
    setup,
  }) => {
    const { git, answers } = slowHost();
    const { console, product, log, gitted } = setup({ git });
    const pushes = () => gitted.filter((step) => step.startsWith("push")).length;
    const commits = () => gitted.filter((step) => step.startsWith("commit")).length;
    /** A session that does what it was sent for, and is ended by a supervisor's word. */
    const works = async (index: number) => {
      console.signal({ text: "Write it down." });
      const session = await sessionOf(product, index);
      await until("the message", () => session.sent.length === 1);
      session.emit(...STARTED, { type: "taken" }, { type: "turn_completed" });
      await sleep(20);
      console.signal({ kind: "restart" });
      await until("the desk to be committed", () => commits() === index);
    };
    await works(1);
    await until("the push", () => answers.length === 1);
    const beats = console.beats.length;
    await until("the heartbeats to go on", () => console.beats.length > beats + 2);
    // Two more sessions end while the first push goes on: one push takes what both left.
    await works(2);
    await works(3);
    await sleep(50);
    expect(pushes()).toBe(1);
    answers[0]?.(0);
    await until("the push after", () => answers.length === 2);
    answers[1]?.(0);
    await until("both to be said", () => ofTheDesk(log).length === 2);
    await sleep(50);
    expect(pushes()).toBe(2);
    expect(ofTheDesk(log)).toEqual(["the desk was saved", "the desk was saved"]);
  });

  it("ends a push that never ends while the runner goes on, and pushes again at the next session's end", async ({
    setup,
  }) => {
    const { git, answers } = slowHost();
    const { console, product, log, handedGit } = setup({ git, pushMs: 50 });
    console.signal({ text: "Write it down." });
    await sessionOf(product);
    console.signal({ kind: "restart" });
    await until("the push to be given up", () => ofTheDesk(log).length === 1);
    expect(handedGit.get("push")?.timeoutMs).toBe(50);
    expect(ofTheDesk(log)).toEqual([
      "the desk was committed and not pushed: git push did not end by itself in the time it is given, and the next autosave pushes it",
    ]);
    console.signal({ text: "And that." });
    await sessionOf(product, 2);
    console.signal({ kind: "restart" });
    await until("the next push", () => answers.length === 2);
    answers[1]?.(0);
    await until("the desk to be saved", () => log.includes("the desk was saved"));
  });

  it("tells its agent with the next message from when to when it did not run, once, and begins no turn for it", async ({
    setup,
  }) => {
    // The clock the runner reads is the test's, which leaps as a machine's does over a sleep.
    const time = heldClock();
    const { console, log, runner, done, begun } = setup({ now: time.now });
    const session = await begun();
    session.emit(
      ...STARTED,
      { type: "event", kind: "assistant", text: "Begun." },
      { type: "turn_completed" },
    );
    // A runner that runs says nothing of the kind.
    await sleep(120);
    expect(log.filter((line) => line.includes("did not run"))).toEqual([]);
    // The machine sleeps for three hours: the runner's next timer finds the clock that far on.
    time.pass(3 * 60 * 60_000);
    await until("the runner's own line", () => log.some((line) => line.includes("did not run")));
    expect(log.filter((line) => line.includes("did not run"))).toEqual([
      expect.stringMatching(
        /^the runner did not run from \S+Z to \S+Z: the machine was asleep, most likely$/,
      ),
    ]);
    // No turn is begun for it: it waits for what the agent is handed next.
    await sleep(120);
    expect(session.sent).toHaveLength(1);
    console.signal({ text: "Go on." });
    await until("the next message", () => session.sent.length === 2);
    const text = session.sent[1]?.text ?? "";
    // Ahead of what woke the agent, under a header that carries the session's mark.
    expect(text).toMatch(
      /^\[console [a-z0-9]{6} · runner\]\nThe runner did not run from \S+Z to \S+Z, 3 hours: this machine was asleep, most likely, and nothing reached you meanwhile\. Say so to whom you report to, from when to when\.\n\n\[console [a-z0-9]{6} #2 · tell · Jane · 14:02\]\nGo on\.$/,
    );
    // Said once: the message after says nothing of it.
    session.emit({ type: "turn_completed" });
    console.signal({ text: "And on." });
    await until("the message after", () => session.sent.length === 3);
    expect(session.sent[2]?.text).not.toContain("did not run");
    expect(log.filter((line) => line.includes("did not run"))).toHaveLength(1);
    runner.stop();
    expect(await done).toBe("stopped");
  });

  it("says the stretches it did not run in together, where one followed another before a message", async ({
    setup,
  }) => {
    const time = heldClock();
    const { console, log, begun } = setup({ now: time.now });
    const stretches = () => log.filter((line) => line.includes("did not run")).length;
    await until("the stream to be asked for", () => console.streams.length === 1);
    // Asleep for three hours, awake for a moment, as a machine is that wakes to look at its
    // network, and asleep for two more: nothing was handed over in between.
    time.pass(3 * 60 * 60_000);
    await until("the first stretch", () => stretches() === 1);
    time.pass(2 * 60 * 60_000);
    await until("the second stretch", () => stretches() === 2);
    const session = await begun();
    // A session's first message says what a header is first, what every account holds to
    // (ADR-0158, ADR-0160) and what becomes of a turn's last words (ADR-0217), then this,
    // then what woke the agent.
    expect(session.sent[0]?.text).toMatch(
      /^\[console [a-z0-9]{6} · session\]\n[^\n]+\nYour supervisors are your manager, whoever is above them in the reporting line and the administrators[^\n]+\nWhat you say as a turn ends [^\n]+\n\n\[console [a-z0-9]{6} · runner\]\nThe runner did not run for 5 hours between \S+Z and \S+Z, in 2 stretches: [^\n]+\n\n\[console [a-z0-9]{6} #1 · tell · Jane · 14:02\]\nBegin\.$/,
    );
  });

  it("finds a stretch it did not run in when it hands a message over, before its timer fired", async ({
    setup,
  }) => {
    // A timer that counts no time the machine sleeps in fires a while after the machine woke:
    // here it does not fire at all, and what woke the agent is handed over first.
    const time = heldClock();
    const { console, log, begun } = setup({
      now: time.now,
      heartbeatMs: 60_000,
    });
    await until("the stream to be asked for", () => console.streams.length === 1);
    time.pass(8 * 60 * 60_000);
    const session = await begun();
    expect(session.sent[0]?.text).toContain("The runner did not run from ");
    expect(session.sent[0]?.text).toContain(", 8 hours: this machine was asleep");
    expect(log.filter((line) => line.includes("did not run"))).toHaveLength(1);
  });
});

describe.concurrent("the jobs a desk's runner.json names (ADR-0295)", () => {
  const PROBE = {
    name: "probe",
    run: ["probe", "--once"],
    every: 5,
    timeout: 60,
    wake: "failure" as const,
  };
  const SECRET = "s3cr3t-value-0123456789";
  /** What runs a command, as the test says each run ends. */
  const runs = (end: () => Partial<CommandEnd>) => {
    const calls: { command: string; args: readonly string[]; env: Record<string, string> }[] = [];
    const run: RunCommand = async (command, args, options) => {
      calls.push({ command, args, env: { ...options.env } });
      return {
        code: 0,
        signal: null,
        timedOut: false,
        output: "",
        cut: false,
        wrote: false,
        ...end(),
      };
    };
    return { calls, run };
  };

  it("runs a job by itself with what a session is handed in its environment, says it in the heartbeat, and wakes the agent as its own when it fails", async ({
    setup,
  }) => {
    const job = runs(() => ({ code: 7, output: `refused, with ${SECRET}\n` }));
    const { console, product, log } = setup({
      account: MIRA.id,
      config: {
        jobs: [PROBE],
        // A secret under the name of what the runner says of itself does not stand in its place.
        secrets: {
          env: { PROBE_TOKEN: "probe.token", CONSOLE_DEFAULT_URL: "probe.token" },
          files: {},
        },
      },
      sessionEnv: { CONSOLE_DEFAULT_URL: "https://console.test" },
      before: (at) => {
        at.secrets.set("probe.token", SECRET);
      },
      jobs: { run: job.run },
    });
    await until("the job's wake", () => console.ownWakes.length === 1);
    // Once, for the run that failed: a job due every five minutes runs once here.
    const env = { PROBE_TOKEN: SECRET, CONSOLE_DEFAULT_URL: "https://console.test" };
    expect(job.calls).toEqual([{ command: "probe", args: ["--once"], env }]);
    expect(console.ownWakes[0]?.key).toBe("job-probe");
    const text = console.ownWakes[0]?.text ?? "";
    expect(text).toContain("Your job probe, of this desk's runner.json, failed: exit code 7");
    expect(text).toContain("refused, with [withheld]");
    expect(text).not.toContain(SECRET);
    // The wake comes down the stream as any signal, and begins the turn: read as the account's own.
    const session = await sessionOf(product);
    expect(session.options.env).toEqual(env);
    session.emit(...STARTED);
    await until("the message", () => session.sent.length === 1);
    expect(session.sent[0]?.text).toContain("\u00b7 wake \u00b7 yourself \u00b7");
    expect(session.sent[0]?.text).toContain("Your job probe, of this desk's runner.json, failed");
    // And the console is told how the job stands, with nothing it wrote.
    await until(
      "a heartbeat with the run",
      () => console.beats.at(-1)?.jobs?.[0]?.ended === "failed",
    );
    expect(console.beats.at(-1)?.jobs).toEqual([
      {
        name: "probe",
        every: 5,
        command: "probe --once",
        wake: "failure",
        ranAt: expect.stringMatching(/^[0-9]{4}-/),
        ended: "failed",
        code: 7,
        since: expect.stringMatching(/^[0-9]{4}-/),
        skipped: 0,
      },
    ]);
    expect(JSON.stringify(console.beats)).not.toContain("refused");
    expect(log).toContain("the runner runs the jobs of runner.json by itself: probe every 5 min");
    expect(log.join("\n")).not.toContain(SECRET);
  });

  it("begins no session for a run that ends well, and says the job in the first heartbeat as a runner before kept it", async ({
    setup,
  }) => {
    const job = runs(() => ({}));
    const ran = Date.now() - 60_000;
    const { console, product } = setup({
      config: { jobs: [PROBE] },
      jobs: {
        run: job.run,
        kept: {
          load: async () => ({
            probe: {
              of: JSON.stringify([PROBE.run, PROBE.wake]),
              startedAt: ran,
              ranAt: ran,
              ended: "ok",
              code: 0,
              skipped: 3,
            },
          }),
          save: async () => undefined,
        },
      },
    });
    await until("heartbeats", () => console.beats.length >= 3);
    expect(console.beats[0]?.jobs).toEqual([
      {
        name: "probe",
        every: 5,
        command: "probe --once",
        wake: "failure",
        ranAt: new Date(ran).toISOString(),
        ended: "ok",
        code: 0,
        since: null,
        skipped: 3,
      },
    ]);
    // Not due for four minutes more, and nobody is woken for a job that is well.
    expect(job.calls).toEqual([]);
    expect(console.ownWakes).toEqual([]);
    expect(product.sessions).toHaveLength(0);
  });

  it("runs no job while a supervisor's stop stands, and runs it once the agent is restarted", async ({
    setup,
  }) => {
    const job = runs(() => ({}));
    const { console } = setup({
      config: { jobs: [PROBE] },
      before: (at) => {
        at.says.state = "stopped";
      },
      jobs: { run: job.run },
    });
    await until("heartbeats", () => console.beats.length >= 4);
    expect(console.beats.at(-1)).toMatchObject({ state: "stopped", reason: "stop" });
    expect(job.calls).toEqual([]);
    console.says.state = undefined;
    console.signal({ kind: "restart", text: "Go on." });
    await until("the job to run", () => job.calls.length === 1);
  });

  it("holds a job's wake while the console takes no more of the account's own within the hour, and raises it after", async ({
    setup,
  }) => {
    const job = runs(() => ({ code: 1 }));
    const { console, log } = setup({
      account: MIRA.id,
      config: { jobs: [PROBE] },
      before: (at) => {
        at.says.full.ownWakes = true;
      },
      jobs: { run: job.run },
    });
    const held =
      "the console takes no more wakes of the account's own within the hour (signal.too_many); what its jobs raise waits for a while";
    await until("the refusal to be said", () => log.includes(held));
    expect(console.ownWakes).toEqual([]);
    console.says.full.ownWakes = false;
    await until("the wake", () => console.ownWakes.length === 1);
    expect(log.filter((line) => line === held)).toHaveLength(1);
    expect(log).toContain("the console takes the wakes of the runner's jobs again");
  });

  it("raises a job's wake once more without what the run wrote where the console refuses it for a secret, and never again", async ({
    setup,
  }) => {
    const said = "login refused for app with what the store got a moment ago";
    const job = runs(() => ({ code: 1, output: `${said}\n` }));
    const { console, log } = setup({
      account: MIRA.id,
      config: { jobs: [PROBE] },
      before: (at) => {
        at.says.holdsBack = said;
      },
      jobs: { run: job.run },
    });
    await until("the wake", () => console.ownWakes.length === 1);
    expect(console.ownWakes[0]?.text).toMatch(
      /^Your job probe, .* failed: exit code 1 after \d+ s\.\n.*\nWhat it wrote is left out here: the console found a secret of yours in it\.$/,
    );
    const beats = console.beats.length;
    await until("heartbeats", () => console.beats.length >= beats + 4);
    expect(console.says.asked.ownWakes).toBe(2);
    expect(log.filter((line) => line.includes("it is raised again"))).toEqual([]);
  });

  it("says nothing of jobs, and runs none, where the desk names none or the machine has nothing to run one with", async ({
    setup,
  }) => {
    const job = runs(() => ({}));
    const none = setup({ jobs: { run: job.run } });
    const unable = setup({ config: { jobs: [PROBE] } });
    await until(
      "heartbeats",
      () => none.console.beats.length >= 2 && unable.console.beats.length >= 2,
    );
    expect(none.console.beats.every((beat) => !("jobs" in beat))).toBe(true);
    expect(unable.console.beats.every((beat) => !("jobs" in beat))).toBe(true);
    expect(job.calls).toEqual([]);
  });
});
