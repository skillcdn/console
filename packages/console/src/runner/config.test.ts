import { describe, expect, it } from "vitest";
import {
  cloudSessionOf,
  MACHINE_CONFIG_KEYS,
  movedKeysOf,
  movedSettingsOf,
  parseRunnerConfig,
  type RunnerConfig,
  runnerConfigOf,
} from "./config.js";

// What a desk's runner.json says, read as data: whatever does not read is refused whole, in words.

describe("runner.json", () => {
  it("runs with the defaults where it says nothing", () => {
    expect(parseRunnerConfig("{}")).toEqual({
      ok: true,
      config: {
        driver: "claude",
        wake: ["console"],
        conversation: "continuous",
        secrets: { env: {}, files: {} },
        autosave: true,
        // A file that names no browser means the one with no window (ADR-0151).
        browser: "headless",
      },
    });
  });

  it("says how the agent's status is shown, each state with an emoji and words of the desk's own, or that none is (ADR-0170)", () => {
    expect(parseRunnerConfig(JSON.stringify({ status: false }))).toMatchObject({
      ok: true,
      config: { status: false },
    });
    const own = {
      after: 45,
      thinking: { emoji: ":hourglass_flowing_sand:", text: "Reading" },
      working: { text: "Heads down · back soon" },
      limited: { emoji: ":zzz:", text: "Resting", back: "until {time}" },
    };
    expect(parseRunnerConfig(JSON.stringify({ status: own }))).toEqual({
      ok: true,
      config: expect.objectContaining({ status: own }),
    });
    // What the desk leaves out is the source's own, and the half minute: said by leaving it out.
    expect(parseRunnerConfig(JSON.stringify({ status: { working: {} } }))).toEqual({
      ok: true,
      config: expect.objectContaining({ status: { working: {} } }),
    });
    expect(parseRunnerConfig(JSON.stringify({ status: {} }))).toMatchObject({ ok: true });
    // The least and the most a turn is given before the agent is said to be at work.
    for (const after of [5, 600]) {
      expect(parseRunnerConfig(JSON.stringify({ status: { after } })).ok, String(after)).toBe(true);
    }
    // The longest words a status holds, and an emoji as a messenger names one.
    expect(
      parseRunnerConfig(
        JSON.stringify({ status: { thinking: { emoji: ":+1:", text: "x".repeat(100) } } }),
      ).ok,
    ).toBe(true);
  });

  it("refuses a status that does not read, in the words of what is wrong with it: an emoji that is no name, words too long or of more than a line, a wait out of bounds", () => {
    const control = String.fromCodePoint(0x1b);
    const hidden = String.fromCodePoint(0x202e);
    const line = String.fromCodePoint(0x0a);
    for (const [status, word] of [
      [true, "status: is false, or what is shown: after, thinking, working, limited"],
      ["off", "status: is false, or what is shown"],
      [[], "status: is false, or what is shown"],
      [{ after: 4 }, "status.after: is 5 seconds at the least"],
      [{ after: 601 }, "status.after: is 600 seconds at the most"],
      [{ after: 30.5 }, "status.after: is a whole number of seconds"],
      [{ after: "30" }, "status.after: is a whole number of seconds"],
      [{ after: -1 }, "status.after"],
      // An emoji is named between colons, as a messenger spells one: never the character, a
      // name with a space in it, two of them, or anything a messenger would read as words.
      [{ thinking: { emoji: "hourglass" } }, "status.thinking.emoji: is an emoji by its name"],
      [{ thinking: { emoji: ":thought balloon:" } }, "status.thinking.emoji"],
      [{ thinking: { emoji: String.fromCodePoint(0x1f4ad) } }, "status.thinking.emoji"],
      [{ working: { emoji: ":a::b:" } }, "status.working.emoji"],
      [{ working: { emoji: `:a${control}b:` } }, "status.working.emoji"],
      [{ working: { emoji: ":A:" } }, "status.working.emoji"],
      [{ limited: { emoji: `:${"a".repeat(65)}:` } }, "status.limited.emoji"],
      [{ limited: { emoji: `:a:${line}:b:` } }, "status.limited.emoji"],
      [{ thinking: { emoji: 1 } }, "status.thinking.emoji"],
      // The words are one line of plain words, within what a messenger shows of a status.
      [
        { thinking: { text: "x".repeat(101) } },
        "status.thinking.text: is one line of plain words, 100 characters at the most",
      ],
      [{ thinking: { text: "" } }, "status.thinking.text"],
      [{ thinking: { text: " Thinking" } }, "status.thinking.text"],
      [{ working: { text: `one${line}two` } }, "status.working.text: is one line of plain words"],
      [{ working: { text: `at work${control}[2J` } }, "status.working.text"],
      [
        { working: { text: `at work${hidden}` } },
        "status.working.text: holds a character that does not show, U+202E, at character 8",
      ],
      [
        { limited: { back: `${hidden}at {time}` } },
        "status.limited.back: holds a character that does not show, U+202E, at character 1",
      ],
      [{ working: { text: ["at work"] } }, "status.working.text"],
      // The words of the usage limit leave room for the moment the agent is back, which
      // `back` names once.
      [
        { limited: { text: "x".repeat(61) } },
        "status.limited.text: is one line of plain words, 60 characters at the most",
      ],
      [
        { limited: { back: "back soon" } },
        "status.limited.back: is a few plain words with {time} in them once",
      ],
      [{ limited: { back: "{time} or {time}" } }, "status.limited.back"],
      [{ limited: { back: `${"x".repeat(20)}{time}` } }, "status.limited.back"],
      [{ limited: { back: `back${line}at {time}` } }, "status.limited.back"],
      // A key the runner does not know is a word spelled wrong, said and not passed over.
      [{ thinking: { emoji: ":a:", colour: "red" } }, "status.thinking"],
      [{ away: { text: "Out" } }, "status"],
      [{ thinking: false }, "status.thinking"],
    ] as const) {
      const config = JSON.stringify({ status });
      const read = parseRunnerConfig(config);
      expect(read.ok, config.slice(0, 80)).toBe(false);
      expect(read.ok ? "" : read.problem, config.slice(0, 80)).toContain(word);
    }
  });

  it("names the driver, the wake sources, the conversation and the secrets a session is handed", () => {
    const read = parseRunnerConfig(
      JSON.stringify({
        driver: "claude",
        wake: ["console", "slack"],
        conversation: "daily",
        secrets: {
          env: { GIT_TOKEN: "git.token" },
          files: { ".netrc": "netrc", "ssh/id": "ssh.key" },
        },
        autosave: false,
      }),
    );
    // The permission mode is a word of the product's, for the driver to know or not.
    expect(parseRunnerConfig(JSON.stringify({ permissions: "dontAsk" }))).toMatchObject({
      ok: true,
      config: { permissions: "dontAsk" },
    });
    // The channels the agent listens to are named by the messenger's ids for them.
    expect(parseRunnerConfig(JSON.stringify({ channels: ["C0OPS", "G0PLAN"] }))).toMatchObject({
      ok: true,
      config: { channels: ["C0OPS", "G0PLAN"] },
    });
    // The browser is a name of a short list (ADR-0151): a Chrome with no window, the
    // product's own tool in one with a window, as a desk of before names it, or none, which
    // is said and never meant by saying nothing. Anything else is no browser, and never words
    // for a product's command line.
    for (const browser of ["headless", "chrome", "none"]) {
      expect(parseRunnerConfig(JSON.stringify({ browser }))).toMatchObject({
        ok: true,
        config: { browser },
      });
    }
    expect(parseRunnerConfig(JSON.stringify({ browser: "--chrome" })).ok).toBe(false);
    expect(parseRunnerConfig(JSON.stringify({ browser: "firefox" })).ok).toBe(false);
    // The same browser with its window is a name of the list, which an agent writes itself.
    expect(parseRunnerConfig(JSON.stringify({ browser: "window" }))).toMatchObject({
      ok: true,
      config: { browser: "window" },
    });
    expect(read).toMatchObject({
      ok: true,
      config: {
        wake: ["console", "slack"],
        conversation: "daily",
        secrets: {
          env: { GIT_TOKEN: "git.token" },
          files: { ".netrc": "netrc", "ssh/id": "ssh.key" },
        },
        autosave: false,
      },
    });
  });

  it("is refused whole when it does not read: a path out of work/, a name that is none, too much", () => {
    for (const [config, word] of [
      ["{", "not readable JSON"],
      ['"claude"', "runner.json"],
      [JSON.stringify({ driver: "../claude" }), "driver"],
      [JSON.stringify({ driver: "Claude" }), "driver"],
      [JSON.stringify({ conversation: "hourly" }), "conversation"],
      [JSON.stringify({ secrets: { files: { "../.ssh/id": "ssh.key" } } }), "secrets.files"],
      [JSON.stringify({ secrets: { files: { "/etc/passwd": "ssh.key" } } }), "secrets.files"],
      [JSON.stringify({ secrets: { files: { "a/../../b": "ssh.key" } } }), "secrets.files"],
      [JSON.stringify({ secrets: { files: { "C:\\\\x": "ssh.key" } } }), "secrets.files"],
      [JSON.stringify({ secrets: { env: { "PATH=x; rm": "git.token" } } }), "secrets.env"],
      [JSON.stringify({ secrets: { env: { GIT_TOKEN: "Not A Name" } } }), "secrets.env"],
      [
        JSON.stringify({
          secrets: {
            env: Object.fromEntries(Array.from({ length: 51 }, (_, index) => [`V${index}`, "a.b"])),
          },
        }),
        "secrets.env",
      ],
      [JSON.stringify({ wake: Array.from({ length: 11 }, () => "console") }), "wake"],
      [JSON.stringify({ permissions: "--dangerously-skip-permissions" }), "permissions"],
      [JSON.stringify({ permissions: "auto --settings x.json" }), "permissions"],
      [JSON.stringify({ permissions: ["auto"] }), "permissions"],
      [JSON.stringify({ channels: "C0OPS" }), "channels"],
      [JSON.stringify({ channels: ["#ops"] }), "channels"],
      // A channel's name, or an id written small, is listened to by nobody: refused, and said.
      [JSON.stringify({ channels: ["ops"] }), "never its name"],
      [JSON.stringify({ channels: ["c0ops"] }), "channels"],
      [JSON.stringify({ channels: ["C0OPS\nC0ELSE"] }), "channels"],
      [JSON.stringify({ channels: Array.from({ length: 51 }, () => "C0OPS") }), "channels"],
      [`{"driver":"claude","pad":"${"x".repeat(70_000)}"}`, "larger"],
    ] as const) {
      const read = parseRunnerConfig(config);
      expect(read.ok, config.slice(0, 60)).toBe(false);
      expect(read.ok ? "" : read.problem, config.slice(0, 60)).toContain(word);
    }
  });
});

describe("what a runner.json says of what people outside the console cost (ADR-0354)", () => {
  const read = (gather: unknown) => parseRunnerConfig(JSON.stringify({ gather }));

  it("reads the interval and the two bounds, each left out for the source's own", () => {
    for (const outsiders of [
      {},
      { every: 15 },
      { every: 1440, hour: 0, day: 0 },
      { hour: 600, day: 10_000 },
      { every: 30, hour: 20, day: 100 },
    ]) {
      expect(read({ outsiders }), JSON.stringify(outsiders)).toEqual({
        ok: true,
        config: expect.objectContaining({ gather: { outsiders } }),
      });
    }
    // Beside the interval of what wakes nobody, which it leaves as it was.
    expect(read({ every: 60, outsiders: { every: 30 } })).toMatchObject({
      ok: true,
      config: { gather: { every: 60, outsiders: { every: 30 } } },
    });
  });

  it("refuses what does not read, and says which key and why", () => {
    for (const [outsiders, word] of [
      // Never more often than the floor of every gathering, which keeps it from a wake a message.
      [{ every: 14 }, "gather.outsiders.every: is 15 minutes at the least"],
      [{ every: 0 }, "gather.outsiders.every"],
      [{ every: -30 }, "gather.outsiders.every"],
      [{ every: 1441 }, "gather.outsiders.every: is 1440 minutes at the most"],
      [{ every: 30.5 }, "gather.outsiders.every: is a whole number of minutes"],
      [{ every: "30" }, "gather.outsiders.every"],
      [{ every: null }, "gather.outsiders.every"],
      [{ every: 9_007_199_254_740_991 }, "gather.outsiders.every"],
      [{ hour: -1 }, "gather.outsiders.hour: is 0 at the least"],
      [{ hour: 601 }, "gather.outsiders.hour: is 600 at the most"],
      [{ hour: 2.5 }, "gather.outsiders.hour: is a whole number of wakes"],
      [{ hour: "many" }, "gather.outsiders.hour"],
      [{ hour: [20] }, "gather.outsiders.hour"],
      [{ day: -1 }, "gather.outsiders.day: is 0 at the least"],
      [{ day: 10_001 }, "gather.outsiders.day: is 10000 at the most"],
      [{ day: { most: 100 } }, "gather.outsiders.day"],
      [{ day: true }, "gather.outsiders.day"],
      // A key the runner does not know is a word spelled wrong, said and not passed over: whom
      // the account takes how is its own to say, and no setting of the desk.
      [{ daily: 100 }, "gather.outsiders"],
      [{ writers: { U0GUEST: "now" } }, "gather.outsiders"],
      [{ live: 120 }, "gather.outsiders"],
      [{ __proto__: null, constructor: { prototype: { day: 1 } } }, "gather.outsiders"],
    ] as const) {
      const answer = read({ outsiders });
      const said = JSON.stringify(outsiders);
      expect(answer.ok, said).toBe(false);
      expect(answer.ok ? "" : answer.problem, said).toContain(word);
    }
    for (const outsiders of [30, "every 30", [], null, true]) {
      const answer = read({ outsiders });
      expect(answer.ok, JSON.stringify(outsiders)).toBe(false);
      expect(answer.ok ? "" : answer.problem).toContain("gather.outsiders");
    }
  });
});

describe("the jobs a runner.json names", () => {
  const PROBE = {
    name: "probe",
    run: ["probe", "--once", "https://service.example/health"],
    every: 5,
  };
  const read = (jobs: unknown) => parseRunnerConfig(JSON.stringify({ jobs }));

  it("reads a job with what it leaves out: a minute for a run, and a wake for a failure", () => {
    expect(read([PROBE])).toEqual({
      ok: true,
      config: expect.objectContaining({
        jobs: [{ ...PROBE, timeout: 60, wake: "failure" }],
      }),
    });
    // A desk that names none has none, and its file is as it was.
    const none = parseRunnerConfig("{}");
    expect(none.ok && none.config.jobs).toBeUndefined();
  });

  it("refuses the file for a job that does not read, and says which and why", () => {
    const problem = (jobs: unknown): string => {
      const result = read(jobs);
      return result.ok ? "" : result.problem;
    };
    expect(problem([{ ...PROBE, every: 0 }])).toBe(
      "runner.json: jobs.0.every: is 1 minute at the least",
    );
    expect(problem([{ ...PROBE, every: 1441 }])).toBe(
      "runner.json: jobs.0.every: is 1440 minutes at the most",
    );
    expect(problem([{ ...PROBE, every: 2.5 }])).toBe(
      "runner.json: jobs.0.every: is a whole number of minutes",
    );
    expect(problem([{ ...PROBE, timeout: 601 }])).toBe(
      "runner.json: jobs.0.timeout: is 600 seconds at the most",
    );
    expect(problem([{ ...PROBE, again: 5 }])).toBe(
      "runner.json: jobs.0.again: is 15 minutes at the least",
    );
    expect(problem([{ ...PROBE, wake: "always" }])).toBe(
      "runner.json: jobs.0.wake: is failure, output or either",
    );
    expect(problem([{ ...PROBE, name: "Probe one" }])).toBe(
      "runner.json: jobs.0.name: is a short name of lowercase letters, digits and hyphens, as probe",
    );
    expect(problem([{ ...PROBE, run: [] }])).toBe(
      "runner.json: jobs.0.run: names the program first, then its words",
    );
    expect(problem([{ ...PROBE, run: [" ", "x"] }])).toBe(
      "runner.json: jobs.0.run: names the program first",
    );
    expect(problem([{ ...PROBE, run: ["probe", "a\nb"] }])).toBe(
      "runner.json: jobs.0.run.1: is one word of the command, 400 characters at the most, with no control character",
    );
    // A command in one string is no list of words: no shell reads it. Said with the shape it has.
    expect(problem([{ ...PROBE, run: "probe --once" }])).toBe(
      'runner.json: jobs.0.run: is a list, the program first and then its words, as ["node", "probe.mjs"]',
    );
    expect(problem([{ ...PROBE, run: ["probe", 3] }])).toBe(
      "runner.json: jobs.0.run.1: is one word of the command, 400 characters at the most, with no control character",
    );
    expect(problem([{ name: "probe", every: 5 }])).toBe(
      'runner.json: jobs.0.run: is a list, the program first and then its words, as ["node", "probe.mjs"]',
    );
    expect(problem([{ run: ["probe"], every: 5 }])).toBe(
      "runner.json: jobs.0.name: is a short name of lowercase letters, digits and hyphens, as probe",
    );
    expect(problem([{ name: "probe", run: ["probe"] }])).toBe(
      "runner.json: jobs.0.every: is a whole number of minutes",
    );
    expect(problem([PROBE, { ...PROBE }])).toBe("runner.json: jobs: names each job once");
    expect(
      problem(Array.from({ length: 11 }, (_, index) => ({ ...PROBE, name: `p${index}` }))),
    ).toBe("runner.json: jobs: holds 10 jobs at the most");
    // A key the runner does not know is told, and never passed over: with the keys a job has,
    // and with no word of the file's own.
    expect(problem([{ ...PROBE, shell: true }])).toBe(
      "runner.json: jobs.0: is a job of the keys name, run, every, timeout, wake and again, and no other",
    );
    expect(problem(["probe --once"])).toBe(
      "runner.json: jobs.0: is a job of the keys name, run, every, timeout, wake and again, and no other",
    );
  });
});

describe("where a runner.json says a product works that works on a machine the runner cannot reach", () => {
  it("names an environment, a session and a repository there, each a name and no more", () => {
    const cloud = {
      environment: "env_6a1f.desk-1",
      session: "0199c4d8-0000-7000-8000-0000000000c1",
      repository: "mira/desk",
    };
    expect(parseRunnerConfig(JSON.stringify({ driver: "codex-cloud", cloud }))).toMatchObject({
      ok: true,
      config: { driver: "codex-cloud", cloud },
    });
    expect(parseRunnerConfig(JSON.stringify({ cloud: {} }))).toMatchObject({
      ok: true,
      config: { cloud: {} },
    });
    // Left out, as in every desk written before: nothing is said of it.
    const bare = parseRunnerConfig("{}");
    expect(bare.ok && "cloud" in bare.config).toBe(false);
    // A session by its address at the product's page, as a person copies one (ADR-0383).
    for (const session of [
      "cse_01ABCDEFGHJKLMNPQRSTUVW1",
      "https://claude.ai/code/cse_01ABCDEFGHJKLMNPQRSTUVW1",
      "https://claude.ai/code/session_01ABCDEFGHJKLMNPQRSTUVW1?from=mail",
    ]) {
      expect(
        parseRunnerConfig(JSON.stringify({ driver: "claude-cloud", cloud: { session } })),
      ).toMatchObject({ ok: true, config: { driver: "claude-cloud", cloud: { session } } });
    }
    expect(cloudSessionOf("https://claude.ai/code/cse_01ABCDEFGHJKLMNPQRSTUVW1?from=mail")).toBe(
      "cse_01ABCDEFGHJKLMNPQRSTUVW1",
    );
    expect(cloudSessionOf("0199c4d8-0000-7000-8000-0000000000c1")).toBe(
      "0199c4d8-0000-7000-8000-0000000000c1",
    );
    expect(cloudSessionOf(undefined)).toBeUndefined();
  });

  it("refuses what a command line would read as an option or as more than a word, and a key it does not know", () => {
    const line = String.fromCodePoint(0x0a);
    for (const [cloud, word] of [
      [{ environment: "" }, "cloud.environment: is one name of letters, digits"],
      [{ environment: "--help" }, "cloud.environment"],
      [{ environment: "env 1" }, "cloud.environment"],
      [{ environment: `env${line}1` }, "cloud.environment"],
      [{ environment: "x".repeat(101) }, "cloud.environment"],
      [{ environment: 7 }, "cloud.environment"],
      [{ environment: ["env-1"] }, "cloud.environment"],
      [{ session: "-s" }, "cloud.session: is one name of letters, digits"],
      [{ session: "a;b" }, "cloud.session"],
      [{ session: "$(id)" }, "cloud.session"],
      [{ session: "https://example.com/code/cse_01ABCDEFGHJKLMNPQRSTUVW1" }, "cloud.session"],
      [{ session: "http://claude.ai/code/cse_01ABCDEFGHJKLMNPQRSTUVW1" }, "cloud.session"],
      [{ session: "https://claude.ai/code/cse_01ABCDEFGHJKLMNPQRSTUVW1/../x" }, "cloud.session"],
      [{ session: "https://claude.ai/code/cse_01ABCDEFGHJKLMNPQRSTUVW1 --help" }, "cloud.session"],
      [{ session: "https://claude.ai/code/--help" }, "cloud.session"],
      [{ repository: "desk" }, "cloud.repository: is a repository as owner/name"],
      [{ repository: "mira/desk/extra" }, "cloud.repository"],
      [{ repository: "../desk" }, "cloud.repository"],
      [{ repository: "https://example.com/mira/desk" }, "cloud.repository"],
      [{ token: "not-a-real-token" }, "cloud"],
      ["env-1", "cloud"],
      [["env-1"], "cloud"],
    ] as const) {
      const config = JSON.stringify({ cloud });
      const read = parseRunnerConfig(config);
      expect(read.ok, config.slice(0, 80)).toBe(false);
      expect(read.ok ? "" : read.problem, config.slice(0, 80)).toContain(word);
    }
  });
});

describe("what the console keeps of a desk's file (ADR-0385)", () => {
  const read = (json: unknown) => {
    const text = JSON.stringify(json);
    const parsed = parseRunnerConfig(text);
    if (!parsed.ok) {
      throw new Error(parsed.problem);
    }
    return { text, config: parsed.config };
  };

  it("names the keys of a file that are the console's to keep, as the text says them", () => {
    expect(
      movedKeysOf(
        JSON.stringify({ gather: { every: 30 }, autosave: true, driver: "codex", jobs: [] }),
      ),
    ).toEqual(["driver", "gather"]);
    expect(movedKeysOf("{}")).toEqual([]);
    // What is of the machine is none of them, and a text that is no object names none.
    expect(MACHINE_CONFIG_KEYS).toEqual(["product", "permissions", "browser", "autosave", "jobs"]);
    expect(movedKeysOf(JSON.stringify({ product: { command: "x" }, browser: "window" }))).toEqual(
      [],
    );
    for (const text of ["", "not json", "[]", "null", '"driver"']) {
      expect(movedKeysOf(text), text).toEqual([]);
    }
  });

  it("hands over what the file said of them, and no default the file never said", () => {
    const { text, config } = read({
      driver: "codex",
      secrets: { env: { GH_TOKEN: "github.token" } },
      status: false,
      cloud: { environment: "env_1" },
      browser: "window",
    });
    expect(movedSettingsOf(text, config)).toEqual({
      driver: "codex",
      // A key the file names is handed over as the file read, with what it left out under it.
      secrets: { env: { GH_TOKEN: "github.token" }, files: {} },
      status: false,
      cloud: { environment: "env_1" },
    });
    const bare = read({ autosave: false });
    expect(movedSettingsOf(bare.text, bare.config)).toEqual({});
  });

  it("runs with the machine's keys of the file and the console's settings for the rest", () => {
    const { config } = read({
      driver: "codex",
      wake: ["console", "slack"],
      conversation: "weekly",
      secrets: { env: { A: "a.b" } },
      gather: { every: 20 },
      cloud: { session: "of-the-file" },
      product: { command: "/opt/product", args: [] },
      permissions: "bypass",
      browser: "window",
      autosave: false,
      jobs: [],
    });
    // Nothing of the file's that the console keeps is read: the settings say, or the default does.
    expect(runnerConfigOf(config, {})).toEqual({
      driver: "claude",
      wake: ["console"],
      conversation: "continuous",
      secrets: { env: {}, files: {} },
      browser: "window",
      autosave: false,
      jobs: [],
    });
    expect(
      runnerConfigOf(config, {
        driver: "acp",
        wake: ["console", "discord"],
        conversation: "daily",
        secrets: { files: { "k.json": "deploy.key" } },
        status: false,
        gather: { outsiders: { day: 5 } },
        cloud: { environment: "env_1" },
        runs: "hosted",
        costs: "itself",
      }),
    ).toEqual({
      driver: "acp",
      wake: ["console", "discord"],
      conversation: "daily",
      secrets: { env: {}, files: { "k.json": "deploy.key" } },
      status: false,
      gather: { outsiders: { day: 5 } },
      cloud: { environment: "env_1" },
      costs: "itself",
      browser: "window",
      autosave: false,
      jobs: [],
    });
  });

  it("holds a file's product and permissions to the product they were written for (ADR-0385)", () => {
    const words = { product: { command: "/opt/product" }, permissions: "bypass" };
    const read = (file: unknown): RunnerConfig => {
      const parsed = parseRunnerConfig(JSON.stringify(file));
      if (!parsed.ok) {
        throw new Error(parsed.problem);
      }
      return parsed.config;
    };
    const held = { product: { command: "/opt/product", args: [] }, permissions: "bypass" };
    // The file's own driver says which product that is, and one that names none is of Claude Code.
    for (const [file, driver, counts] of [
      [words, undefined, true],
      [words, "claude", true],
      [words, "codex", false],
      [{ ...words, driver: "codex" }, "codex", true],
      [{ ...words, driver: "codex" }, undefined, false],
      [{ ...words, driver: "claude" }, "claude-cloud", false],
    ] as const) {
      const config = runnerConfigOf(read(file), driver === undefined ? {} : { driver });
      expect(config.driver).toBe(driver ?? "claude");
      expect(
        { product: config.product, permissions: config.permissions },
        `${JSON.stringify(file)} under ${driver}`,
      ).toEqual(counts ? held : { product: undefined, permissions: undefined });
    }
  });
});
