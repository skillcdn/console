import { describe, expect, it } from "vitest";
import {
  AGENT_SETTING_KEYS,
  type AgentSettings,
  agentSettingsSchema,
  changedSettings,
  cloudSessionOf,
  filledSettings,
  MAX_SETTING_ENTRIES,
  MOVED_SETTING_KEYS,
  maySetSetting,
  OWN_SETTING_KEYS,
  restAgentSettingsInputSchema,
  restAgentSettingsMovedInputSchema,
  restAgentSettingsSchema,
  SUPERVISED_SETTING_KEYS,
  settingAt,
  settingWith,
} from "./agent-settings.js";

// An agent account's settings (ADR-0385): what they take, whose word each is, and how a change
// and a desk's file are taken into them.

const FULL: AgentSettings = {
  runs: "machine",
  driver: "codex",
  cloud: { environment: "env_1", session: "s-1", repository: "acme/web" },
  wake: ["console", "slack"],
  conversation: "daily",
  gather: { every: 30, outsiders: { every: 15, hour: 0, day: 40 } },
  status: { after: 10, thinking: { emoji: ":hourglass:", text: "Thinking" } },
  secrets: { env: { GH_TOKEN: "github.token" }, files: { "keys/deploy.json": "deploy.key" } },
};

describe("an agent account's settings (ADR-0385)", () => {
  it("take every key, each left out being the default, and say every key once", () => {
    expect(agentSettingsSchema.parse({})).toEqual({});
    expect(agentSettingsSchema.parse(FULL)).toEqual(FULL);
    expect(agentSettingsSchema.parse({ status: false })).toEqual({ status: false });
    // A conversation on a provider's machines by its name, or by its address at the product's
    // page as a person copies it (ADR-0383): a driver is handed the name alone.
    const address = "https://claude.ai/code/cse_01ABCDEFGHJKLMNPQRSTUVW1?from=mail";
    expect(agentSettingsSchema.parse({ cloud: { session: address } })).toEqual({
      cloud: { session: address },
    });
    expect(cloudSessionOf(address)).toBe("cse_01ABCDEFGHJKLMNPQRSTUVW1");
    expect(cloudSessionOf("s-1")).toBe("s-1");
    expect(cloudSessionOf(undefined)).toBeUndefined();
    expect([...AGENT_SETTING_KEYS].sort()).toEqual(Object.keys(agentSettingsSchema.shape).sort());
    // What a desk's file held before is every key but where the account runs, which no file said.
    expect([...MOVED_SETTING_KEYS].sort()).toEqual(
      AGENT_SETTING_KEYS.filter((key) => key !== "runs").sort(),
    );
  });

  it.each<[name: string, settings: unknown]>([
    ["a key nobody knows", { model: "opus" }],
    ["a key of the machine's file", { product: { command: "codex" } }],
    ["a word nobody knows under a key", { gather: { often: 30 } }],
    ["a word nobody knows under secrets", { secrets: { value: "hunter2" } }],
    ["a driver that is no module's name", { driver: "../evil" }],
    ["a driver with an option's dashes", { driver: "--version" }],
    ["a wake source that is no name", { wake: ["console", "Slack!"] }],
    ["more wake sources than may be", { wake: new Array(11).fill("slack") }],
    ["a conversation nobody keeps", { conversation: "hourly" }],
    ["a gathering more often than may be", { gather: { every: 14 } }],
    ["a gathering that is no whole number", { gather: { every: 30.5 } }],
    ["a count of wakes below none", { gather: { outsiders: { hour: -1 } } }],
    ["a count of wakes past the most", { gather: { outsiders: { day: 10_001 } } }],
    ["a variable that is no name", { secrets: { env: { "NODE OPTIONS": "a.b" } } }],
    ["a secret that is no name of one", { secrets: { env: { GH_TOKEN: "hunter2 hunter2" } } }],
    ["a file out of work/", { secrets: { files: { "../outside": "a.b" } } }],
    ["a file by an absolute path", { secrets: { files: { "/etc/passwd": "a.b" } } }],
    [
      "more names than a list holds",
      {
        secrets: {
          env: Object.fromEntries(
            new Array(MAX_SETTING_ENTRIES + 1).fill(0).map((_, at) => [`V${at}`, "a.b"]),
          ),
        },
      },
    ],
    ["a status that is true", { status: true }],
    ["an emoji that is a character", { status: { thinking: { emoji: "⏳" } } }],
    ["a status of two lines", { status: { working: { text: "one\ntwo" } } }],
    ["a status with a hidden mark", { status: { working: { text: "at\u202Ework" } } }],
    ["a wait below the least", { status: { after: 1 } }],
    ["a cloud word that is an option", { cloud: { environment: "--help" } }],
    ["a cloud word of two words", { cloud: { session: "one two" } }],
    [
      "a session at another host",
      { cloud: { session: "https://example.com/code/cse_01ABCDEFGHJKLMNPQRSTUVW1" } },
    ],
    [
      "a session whose address goes on with an option",
      { cloud: { session: "https://claude.ai/code/cse_01ABCDEFGHJKLMNPQRSTUVW1 --help" } },
    ],
    ["a session whose name is an option", { cloud: { session: "https://claude.ai/code/--help" } }],
    ["a repository that is an address", { cloud: { repository: "https://example.com/a/b" } }],
    ["a key nobody knows under cloud", { cloud: { token: "x" } }],
    ["a place to run that is none", { runs: "cloud" }],
    ["a list in place of the settings", ["driver"]],
    ["a word in place of the settings", "driver"],
  ])("refuse %s, whole", (_name, settings) => {
    expect(agentSettingsSchema.safeParse(settings).success).toBe(false);
    expect(restAgentSettingsInputSchema.safeParse({ settings }).success).toBe(false);
  });

  it("are refused for a character that hides in the words of a status by its name and its place, and read with it where they were kept (ADR-0358)", () => {
    const status = {
      thinking: { text: "\u2713\uFE0E ready" },
      limited: { text: "out\u061C", back: "at \u00AD{time}" },
    };
    const kept = { driver: "codex", wake: ["slack"], secrets: { env: { A: "a.b" } }, status };
    const answer = { settings: kept, revision: 3, moved: true, updatedAt: null };
    expect(restAgentSettingsSchema.parse(answer).settings).toEqual(kept);
    const said = restAgentSettingsInputSchema.safeParse({ settings: { status } });
    const problems = JSON.stringify(said.error?.issues);
    for (const words of [
      "U+FE0E, at character 1",
      "U+061C, at character 4",
      "U+00AD, at character 4",
    ]) {
      expect(problems).toContain(`holds a character that does not show, ${words}`);
    }
    // The bounds are read of what is kept as well.
    for (const text of ["", "x".repeat(101), " ready", "one\ntwo"]) {
      const past = { ...answer, settings: { status: { working: { text } } } };
      expect(restAgentSettingsSchema.safeParse(past).success, JSON.stringify(text)).toBe(false);
    }
  });

  it("are changed by keys, null putting one back, and nothing else is taken of a change", () => {
    const input = restAgentSettingsInputSchema.parse({
      settings: { driver: null, gather: { every: 20 } },
      revision: 2,
    });
    expect(input).toEqual({ settings: { driver: null, gather: { every: 20 } }, revision: 2 });
    for (const body of [
      {},
      { settings: {}, by: "mira" },
      { settings: {}, revision: -1 },
      { settings: {}, revision: 1.5 },
      { settings: { driver: undefined, moved: true } },
    ]) {
      expect(restAgentSettingsInputSchema.safeParse(body).success, JSON.stringify(body)).toBe(
        false,
      );
    }
    // A desk's file hands over what it held, and never where the account runs.
    expect(
      restAgentSettingsMovedInputSchema.safeParse({ settings: { driver: "codex" } }).success,
    ).toBe(true);
    expect(
      restAgentSettingsMovedInputSchema.safeParse({ settings: { runs: "hosted" } }).success,
    ).toBe(false);
    expect(
      restAgentSettingsMovedInputSchema.safeParse({ settings: { driver: null } }).success,
    ).toBe(false);
  });

  it("are read by a command older than the console: a word it does not know is passed over", () => {
    const read = restAgentSettingsSchema.parse({
      settings: {
        driver: "codex",
        gather: { every: 30, quiet: true },
        cloud: { environment: "env_1", region: "somewhere" },
        tone: "calm",
      },
      revision: 4,
      moved: true,
      updatedAt: "2026-12-01T00:00:00.000Z",
      by: "mira",
    });
    expect(read.settings).toEqual({
      driver: "codex",
      gather: { every: 30 },
      cloud: { environment: "env_1" },
    });
  });

  it("say whose word each key is: the account's as its supervisors may, but for what is one's alone", () => {
    expect(OWN_SETTING_KEYS).toEqual(["secrets"]);
    expect(SUPERVISED_SETTING_KEYS).toEqual(["gather", "runs"]);
    expect(AGENT_SETTING_KEYS.filter((key) => maySetSetting("account", key))).toEqual([
      "driver",
      "cloud",
      "wake",
      "conversation",
      "status",
      "secrets",
    ]);
    expect(AGENT_SETTING_KEYS.filter((key) => maySetSetting("supervisor", key))).toEqual([
      "runs",
      "driver",
      "cloud",
      "wake",
      "conversation",
      "gather",
      "status",
    ]);
  });

  it("take a change key by key, and say which keys are another than they were", () => {
    const changed = changedSettings(FULL, {
      driver: "claude",
      conversation: "daily",
      wake: null,
      gather: { every: 30 },
    });
    expect(changed.keys).toEqual(["driver", "wake", "gather"]);
    expect(changed.settings).toEqual({
      ...FULL,
      driver: "claude",
      wake: undefined,
      gather: { every: 30 },
    });
    expect(Object.hasOwn(changed.settings, "wake")).toBe(false);
    // The same again changes nothing, and neither does putting back what was never said.
    expect(changedSettings(FULL, FULL).keys).toEqual([]);
    expect(changedSettings({}, { driver: null, secrets: null }).keys).toEqual([]);
    // A key with nothing under it is none: the default again, written as left out.
    const emptied = changedSettings(FULL, {
      secrets: { env: {}, files: {} },
      gather: { outsiders: {} },
      cloud: {},
    });
    expect(emptied.keys).toEqual(["cloud", "gather", "secrets"]);
    expect(emptied.settings).toEqual({
      runs: "machine",
      driver: "codex",
      wake: ["console", "slack"],
      conversation: "daily",
      status: FULL.status,
    });
    // What is empty under a key that holds something is not written.
    expect(changedSettings({}, { secrets: { env: { A: "a.b" }, files: {} } }).settings).toEqual({
      secrets: { env: { A: "a.b" } },
    });
    // false is a word of its own, and no emptiness.
    expect(changedSettings({}, { status: false }).settings).toEqual({ status: false });
  });

  it("are filled from a desk's file only where the console holds no word", () => {
    const filled = filledSettings(
      { driver: "claude", gather: { every: 45 } },
      { driver: "codex", gather: { every: 20 }, wake: ["slack"], conversation: "weekly" },
    );
    expect(filled.keys).toEqual(["wake", "conversation"]);
    expect(filled.settings).toEqual({
      driver: "claude",
      gather: { every: 45 },
      wake: ["slack"],
      conversation: "weekly",
    });
    expect(filledSettings({}, {}).keys).toEqual([]);
    // Where the account runs is no word of a file: it is never filled from one.
    expect(
      filledSettings({}, { runs: "hosted" } as unknown as Parameters<typeof filledSettings>[1])
        .settings,
    ).toEqual({});
  });

  it("are read and changed a word at a time by a path with dots", () => {
    expect(settingAt(FULL, "driver")).toBe("codex");
    expect(settingAt(FULL, "gather.outsiders.day")).toBe(40);
    expect(settingAt(FULL, "secrets.env.GH_TOKEN")).toBe("github.token");
    // A file's name has dots of its own: what follows secrets.files is one name.
    expect(settingAt(FULL, "secrets.files.keys/deploy.json")).toBe("deploy.key");
    expect(settingAt(FULL, "gather.often")).toBeUndefined();
    expect(settingAt(FULL, "driver.name")).toBeUndefined();
    expect(settingAt({}, "status.thinking.emoji")).toBeUndefined();

    expect(settingWith(FULL, "driver", "claude")).toEqual({ key: "driver", whole: "claude" });
    expect(settingWith(FULL, "driver", undefined)).toEqual({ key: "driver", whole: null });
    expect(settingWith(FULL, "gather.outsiders.hour", 5)).toEqual({
      key: "gather",
      whole: { every: 30, outsiders: { every: 15, hour: 5, day: 40 } },
    });
    expect(settingWith(FULL, "secrets.files.notes.v2.txt", "notes.key")).toEqual({
      key: "secrets",
      whole: {
        env: { GH_TOKEN: "github.token" },
        files: { "keys/deploy.json": "deploy.key", "notes.v2.txt": "notes.key" },
      },
    });
    // The last word under a key taken away is the key put back.
    expect(settingWith({ gather: { every: 30 } }, "gather.every", undefined)).toEqual({
      key: "gather",
      whole: null,
    });
    expect(settingWith({ status: false }, "status.after", 20)).toEqual({
      key: "status",
      whole: { after: 20 },
    });
    // What names no setting is nothing, and what it names wrongly the schema says.
    expect(settingWith(FULL, "model", "opus")).toBeUndefined();
    expect(settingWith(FULL, "gather..every", 30)).toBeUndefined();
    expect(settingWith(FULL, "", 1)).toBeUndefined();
    expect(settingWith(FULL, "__proto__.polluted", 1)).toBeUndefined();
  });
});
