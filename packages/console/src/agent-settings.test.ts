import { describe, expect, it } from "vitest";
import type * as z from "zod/mini";
import {
  AGENT_SETTING_KEYS,
  type AgentSettings,
  agentSettingsSchema,
  changedSettings,
  cloudSessionOf,
  filledSettings,
  isLaidOnWhatStands,
  MAX_COST_MEMBERS,
  MAX_OUTSIDERS_A_DAY,
  MAX_SETTING_ENTRIES,
  MOVED_SETTING_KEYS,
  maySetSetting,
  membersSaid,
  OWN_SETTING_KEYS,
  readAgentSettings,
  restAgentSettingsInputSchema,
  restAgentSettingsMovedInputSchema,
  restAgentSettingsSchema,
  SUPERVISED_SETTING_KEYS,
  settingAt,
  settingSaidOf,
  settingsLaid,
  settingsSaid,
  settingWith,
  supervisedChangeOf,
  supervisedChanges,
  withMemberIds,
} from "./agent-settings.js";
import { idOf } from "./testing/fixtures.js";

// An agent account's settings (ADR-0385): what they take, whose word each is, and how a change
// and a desk's file are taken into them.

const FULL: AgentSettings = {
  runs: "machine",
  driver: "codex",
  cloud: {
    environment: `0190a000-0000-7000-8000-00000000c0de~asenvcfg_${"0a".repeat(16)}`,
    session: "s-1",
    repository: "acme/web",
  },
  wake: ["console", "slack"],
  conversation: "daily",
  gather: { every: 30, outsiders: { every: 15, hour: 0, day: 40 } },
  status: { after: 10, thinking: { emoji: ":hourglass:", text: "Thinking" } },
  secrets: { env: { GH_TOKEN: "github.token" }, files: { "keys/deploy.json": "deploy.key" } },
};

/** A schema by what it holds: an object of words, names somebody gives, or one of several. */
type Shape = { readonly def: Record<string, unknown> & { readonly type: string } };
/**
 * Every group the settings have, by its path, with the words it takes, or none for one whose
 * names are somebody's own. Read from the schema: one that is added is one that is tried.
 */
function groupsOf(schema: unknown, path = ""): (readonly [path: string, words?: string[]])[] {
  const { def } = (schema as { _zod: Shape })._zod;
  const inner = (def.innerType === undefined ? def.options : [def.innerType]) as
    | readonly z.core.$ZodType[]
    | undefined;
  if (def.type === "object") {
    const shape = def.shape as Readonly<Record<string, unknown>>;
    return [
      ...(path === "" ? [] : [[path, Object.keys(shape)] as const]),
      ...Object.entries(shape).flatMap(([name, under]) =>
        groupsOf(under, path === "" ? name : `${path}.${name}`),
      ),
    ];
  }
  return def.type === "record" ? [[path]] : (inner ?? []).flatMap((one) => groupsOf(one, path));
}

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
    // What a desk's file held before is every key but where the account runs and who decides
    // what costs money, which no file said.
    expect([...MOVED_SETTING_KEYS].sort()).toEqual(
      AGENT_SETTING_KEYS.filter((key) => key !== "runs" && key !== "costs").sort(),
    );
  });

  it("take for what costs money the account itself, or the members its supervisors name, and no other word (ADR-0374)", () => {
    const [one, other] = [1, 2].map((end) => `00000000-0000-7000-8000-00000000000${end}`);
    for (const costs of ["itself", [one], [one, other]]) {
      expect(agentSettingsSchema.parse({ costs })).toEqual({ costs });
      // Kept, and read again where it stands.
      expect(readAgentSettings({ costs })).toEqual({ settings: { costs }, notRead: [] });
    }
    for (const costs of ["anyone", "", [], ["kim"], [one, "itself"], Array(10).fill(one), true]) {
      expect(agentSettingsSchema.safeParse({ costs }).success, JSON.stringify(costs)).toBe(false);
      // One this release does not take is left out whole: its supervisors decide, as at its default.
      expect(readAgentSettings({ costs })).toEqual({ settings: {}, notRead: ["costs"] });
    }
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
    ["a cloud word that is a path of a home", { cloud: { environment: "~acme" } }],
    ["a cloud word longer than any is", { cloud: { environment: "a".repeat(201) } }],
    ["a session with a tilde in it", { cloud: { session: "a~b" } }],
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
    // The bounds are read of what is kept as well: words past them are left out by themselves and
    // named, and cost nothing else of the status nor of the account.
    for (const text of ["", "x".repeat(101), " ready", "one\ntwo"]) {
      const past = { ...answer, settings: { ...kept, status: { after: 45, working: { text } } } };
      const { settings, notRead } = restAgentSettingsSchema.parse(past);
      expect({ settings, notRead }, JSON.stringify(text)).toEqual({
        settings: { ...kept, status: { after: 45 } },
        notRead: ["status.working.text"],
      });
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
    expect(read.notRead).toEqual(["gather.quiet", "cloud.region", "tone"]);
    // What is no answer of settings at all is refused still.
    for (const body of [null, "driver", { settings: ["driver"] }, { settings: {}, revision: 1 }]) {
      expect(restAgentSettingsSchema.safeParse(body).success, JSON.stringify(body)).toBe(false);
    }
  });

  it("leave out a word alone where its value is one nobody knows here, and name it beside what the console did not read", () => {
    const read = restAgentSettingsSchema.parse({
      settings: {
        driver: "codex",
        conversation: "monthly",
        runs: "elsewhere",
        status: { after: 45, thinking: { emoji: "⏳" } },
        secrets: { env: { GH_TOKEN: "github.token" } },
      },
      revision: 4,
      moved: true,
      updatedAt: null,
      notRead: ["tone", "runs"],
    });
    expect(read.settings).toEqual({
      driver: "codex",
      status: { after: 45 },
      secrets: { env: { GH_TOKEN: "github.token" } },
    });
    expect(read.notRead).toEqual(["tone", "runs", "conversation", "status.thinking.emoji"]);
    // One that reads whole names nothing, and a console that says nothing of it said none.
    expect(
      restAgentSettingsSchema.parse({ settings: FULL, revision: 1, moved: true, updatedAt: null }),
    ).toEqual({
      settings: FULL,
      costMembers: [],
      revision: 1,
      moved: true,
      updatedAt: null,
      notRead: [],
    });
    // Of what is shown too, whatever type a later release gave a word there: a word costs itself.
    const working = { text: "Working" };
    for (const [status, read, notRead] of [
      [{ after: 9999, working }, { working }, ["status.after"]],
      [{ after: "1m", working }, { working }, ["status.after"]],
      [{ emoji: { name: "x" }, working }, { working }, ["status.emoji"]],
      [{ working: { ...working, emoji: [1] } }, { working }, ["status.working.emoji"]],
      [
        { limited: { text: 7, back: 5 }, working },
        { working },
        ["status.limited.text", "status.limited.back"],
      ],
      [false, false, []],
      ["hidden", undefined, ["status"]],
    ] as const) {
      expect(readAgentSettings({ driver: "codex", status }), JSON.stringify(status)).toEqual({
        settings: { driver: "codex", ...(read === undefined ? {} : { status: read }) },
        notRead,
      });
    }
    // What is no document reads as none, whatever it is; and no word of an object's own is a key.
    for (const document of [null, undefined, "driver", 7, ["driver"]]) {
      expect(readAgentSettings(document)).toEqual({ settings: {}, notRead: [] });
    }
    expect(readAgentSettings({ toString: "x", constructor: {} })).toEqual({
      settings: {},
      notRead: ["toString", "constructor"],
    });
  });

  it("take a change onto the document as it is kept, with what is not read of it left standing", () => {
    const kept = {
      driver: "codex",
      tone: "calm",
      conversation: "monthly",
      gather: { every: 30, quiet: true, outsiders: { day: 40, alone: 1 } },
      cloud: { session: "s-1", region: "somewhere" },
    };
    // Beside them, under the same key and deeper in it, and in place of a word that is not read.
    const changed = changedSettings(kept, {
      driver: "claude",
      gather: { every: 60, outsiders: { day: 0 } },
      conversation: "daily",
    });
    expect(changed.keys).toEqual(["driver", "conversation", "gather"]);
    expect(changed.settings).toEqual({
      driver: "claude",
      tone: "calm",
      conversation: "daily",
      gather: { every: 60, quiet: true, outsiders: { day: 0, alone: 1 } },
      cloud: { session: "s-1", region: "somewhere" },
    });
    // The words that are read said again as they are is no change of what is not.
    expect(
      changedSettings(kept, {
        gather: { outsiders: { day: 40 }, every: 30 },
        cloud: { session: "s-1" },
      }).keys,
    ).toEqual([]);
    // Put back to its default a key goes whole, also where nothing of it was read.
    expect(changedSettings(kept, { gather: null, conversation: null }).settings).toEqual({
      driver: "codex",
      tone: "calm",
      cloud: { session: "s-1", region: "somewhere" },
    });
    // What has another shape than it had is what it is now.
    expect(
      changedSettings({ status: { after: 45, paused: 1 } }, { status: false }).settings,
    ).toEqual({ status: false });
    // A desk's file fills nothing the console holds a word of, read here or not.
    expect(
      filledSettings(kept, { conversation: "weekly", gather: { every: 20 }, wake: ["slack"] }).keys,
    ).toEqual(["wake"]);
  });

  it("read a group without the word in it whose value they do not take, and keep that under a change", () => {
    // A later release's bound, another form of a name, one variable of many: each costs itself.
    const kept = {
      gather: { every: 20, outsiders: { hour: 5, day: 2 * MAX_OUTSIDERS_A_DAY } },
      cloud: { environment: "env_1", session: "north/s-1" },
      secrets: { env: { TOKEN: "a.token", "later-name": "b.token" } },
      wake: ["slack", { source: "pager" }],
    };
    const read = readAgentSettings(kept);
    expect(read.settings).toEqual({
      gather: { every: 20, outsiders: { hour: 5 } },
      cloud: { environment: "env_1" },
      secrets: { env: { TOKEN: "a.token" } },
    });
    expect([...read.notRead].sort()).toEqual([
      "cloud.session",
      "gather.outsiders.day",
      "secrets.env.later-name",
      "wake",
    ]);
    const { settings } = changedSettings(kept, {
      gather: { every: 45 },
      cloud: {},
      secrets: { env: { OTHER: "c.token" } },
    });
    expect(settings).toEqual({
      gather: { every: 45, outsiders: { day: 2 * MAX_OUTSIDERS_A_DAY } },
      cloud: { session: "north/s-1" },
      secrets: { env: { OTHER: "c.token", "later-name": "b.token" } },
      wake: kept.wake,
    });
    // One said anew is a word of this release's own, in place of the one it did not take.
    expect(changedSettings(kept, { gather: { outsiders: { day: 7 } } }).settings).toEqual({
      ...kept,
      gather: { outsiders: { day: 7 } },
    });
  });

  it("empty a group of what is read of it alone: it goes when nothing is left in it, at any depth", () => {
    const kept = {
      gather: { every: 20, burst: 9, outsiders: { day: 40, alone: 1 } },
      cloud: { session: "s-1", region: "somewhere" },
    };
    const { gather, cloud } = kept;
    // The last word read of a group within one, left out with the group or without it.
    for (const said of [{ every: 20 }, { every: 20, outsiders: {} }]) {
      expect(changedSettings(kept, { gather: said }).settings).toEqual({
        gather: { every: 20, burst: 9, outsiders: { alone: 1 } },
        cloud,
      });
    }
    // All that is read of a key: what is not stays, and a reader finds nothing said and names it.
    const emptied = changedSettings(kept, { gather: { outsiders: {} }, cloud: {} });
    expect(emptied.keys).toEqual(["cloud", "gather"]);
    expect(emptied.settings).toEqual({
      gather: { burst: 9, outsiders: { alone: 1 } },
      cloud: { region: "somewhere" },
    });
    expect(readAgentSettings(emptied.settings)).toEqual({
      settings: {},
      notRead: ["gather.burst", "gather.outsiders.alone", "cloud.region"],
    });
    // Emptied again it is as it was, and a word said anew stands beside them.
    expect(changedSettings(emptied.settings, { gather: {}, cloud: {} }).keys).toEqual([]);
    expect(
      changedSettings(emptied.settings, { gather: { outsiders: { hour: 3 } } }).settings,
    ).toEqual({
      gather: { burst: 9, outsiders: { hour: 3, alone: 1 } },
      cloud: { region: "somewhere" },
    });
    // The default is another word: it takes the whole.
    expect(changedSettings(kept, { cloud: null }).settings).toEqual({ gather });
    // A name taken away is gone, also one that every object has a word of its own for.
    expect(
      changedSettings(
        { secrets: { env: { toString: "a.b", TOKEN: "c.d" }, vault: "x" } },
        { secrets: { env: { TOKEN: "c.d" } } },
      ).settings,
    ).toEqual({ secrets: { env: { TOKEN: "c.d" }, vault: "x" } });
  });

  it("clear any word there is, and any group, and leave what a later release wrote beside it", () => {
    const look = { emoji: ":hourglass:", text: "At it" };
    const every: AgentSettings = {
      ...FULL,
      status: {
        after: 10,
        thinking: { ...look },
        working: { ...look },
        limited: { ...look, back: "back {time}" },
      },
    };
    const groups = groupsOf(agentSettingsSchema);
    expect(groups.map(([path]) => path).sort()).toEqual([
      "cloud",
      "gather",
      "gather.outsiders",
      "secrets",
      "secrets.env",
      "secrets.files",
      "status",
      "status.limited",
      "status.thinking",
      "status.working",
    ]);
    // Every word every group takes is said here, and in every group one that nobody knows here.
    const kept = structuredClone(every);
    for (const [path, words] of groups) {
      const said = settingAt(every, path) as object;
      expect(Object.keys(said).sort(), path).toEqual([...(words ?? Object.keys(said))].sort());
      Object.assign(settingAt(kept, path) as object, { later: 1 });
    }
    const later = groups.map(([path]) => `${path}.later`).sort();
    const read = readAgentSettings(kept);
    expect(read.settings).toEqual(every);
    expect([...read.notRead].sort()).toEqual(later);

    const isGroup = (path: string) => groups.some(([one]) => one === path);
    const words = groups.flatMap(([path]) =>
      Object.keys(settingAt(every, path) as object)
        .map((name) => `${path}.${name}`)
        .filter((one) => !isGroup(one)),
    );
    expect(words).toHaveLength(17);
    /** What is to stand once a word, or all that is read of a group, is taken from `document`. */
    const cleared = (document: AgentSettings, path: string): AgentSettings => {
      const next = structuredClone(document);
      for (const one of words.filter((word) => word === path || word.startsWith(`${path}.`))) {
        const group = groups.map(([at]) => at).filter((at) => one.startsWith(`${at}.`));
        const under = group.sort((a, b) => b.length - a.length)[0] ?? "";
        Reflect.deleteProperty(settingAt(next, under) as object, one.slice(under.length + 1));
      }
      return next;
    };
    /** The same as whoever changes settings says it: the key whole, made of what was read of it. */
    const changed = (document: AgentSettings, path: string): AgentSettings => {
      const from = readAgentSettings(document).settings;
      const said = path.includes(".")
        ? settingWith(from, path, undefined)
        : { key: path, whole: {} };
      const { settings } = restAgentSettingsInputSchema.parse({
        settings: { [said?.key ?? ""]: said?.whole },
      });
      return changedSettings(document, settings).settings;
    };
    for (const path of [...words, ...groups.map(([one]) => one)]) {
      expect(changed(kept, path), path).toEqual(cleared(kept, path));
    }
    // One after another, from either end, until the later release's are all there is.
    for (const order of [words, [...words].reverse()]) {
      let stands = kept;
      for (const path of order) {
        const next = cleared(stands, path);
        stands = changed(stands, path);
        expect(stands, path).toEqual(next);
      }
      const { settings, notRead } = readAgentSettings(stands);
      expect(Object.keys(settings).sort()).toEqual(["conversation", "driver", "runs", "wake"]);
      expect([...notRead].sort()).toEqual(later);
    }

    // A page left open while its console went on, or one built on an older package, reads less
    // than the console it says a change to: what it was answered and did not read stands too,
    // each word and each group there is, whichever other word beside it is cleared.
    const all = [...words, ...groups.map(([one]) => one).filter((one) => one.includes("."))];
    const under = (path: string, group: string) => path === group || path.startsWith(`${group}.`);
    let pairs = 0;
    for (const unknown of all) {
      const known = structuredClone(kept);
      const [name, ...above] = unknown.startsWith("secrets.files.")
        ? ["keys/deploy.json", "files", "secrets"]
        : unknown.split(".").reverse();
      const holder = settingAt(known, above.reverse().join(".")) as object;
      expect(Reflect.deleteProperty(holder, name ?? ""), unknown).toBe(true);
      const answered = restAgentSettingsSchema.parse({
        settings: readAgentSettings(known).settings,
        revision: 4,
        moved: true,
        updatedAt: null,
        notRead: [...later, unknown],
      });
      for (const path of all.filter((one) => !under(one, unknown) && !under(unknown, one))) {
        const said = settingWith(answered.settings, path, undefined);
        const input = restAgentSettingsInputSchema.parse(
          settingsSaid(answered, { [said?.key ?? ""]: said?.whole }),
        );
        expect(input.revision).toBe(4);
        expect(
          changedSettings(kept, input.settings, input.notRead).settings,
          `${path} beside ${unknown}`,
        ).toEqual(cleared(kept, path));
        pairs += 1;
      }
    }
    expect(pairs).toBeGreaterThan(200);
  });

  it("take a key whole all the same, whatever whoever says so did not read of it", () => {
    const kept = { runs: "hosted", gather: { every: 20, outsiders: { day: 40 } } } as const;
    const notRead = ["runs", "gather.outsiders"];
    expect(changedSettings(kept, { runs: "machine", gather: null }, notRead).settings).toEqual({
      runs: "machine",
    });
    // Nor does a name of nothing that is there, or of no place at all, keep or add a thing.
    for (const none of ["gather.quiet", "gather.every.day", "tone", "", ".", "__proto__.x"]) {
      expect(changedSettings(kept, { gather: { every: 30 } }, [none]).settings, none).toEqual({
        runs: "hosted",
        gather: { every: 30 },
      });
    }
    // One who read all there is says so by naming nothing.
    const answered = { revision: 2, notRead: [] };
    expect(settingsSaid(answered, { wake: null })).toEqual({
      settings: { wake: null },
      revision: 2,
    });
  });

  it("say whose word each key is: the account's as its supervisors may, but for what is one's alone", () => {
    expect(OWN_SETTING_KEYS).toEqual(["secrets"]);
    expect(SUPERVISED_SETTING_KEYS).toEqual(["costs", "gather", "runs"]);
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
      "costs",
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
    // Nor the same with its words in another order, at any depth: a store has an order of its own.
    const turned = (value: unknown): unknown =>
      value !== null && typeof value === "object" && !Array.isArray(value)
        ? Object.fromEntries(
            Object.entries(value)
              .reverse()
              .map(([key, inner]) => [key, turned(inner)]),
          )
        : value;
    const other = turned(FULL) as AgentSettings;
    expect(JSON.stringify(other)).not.toBe(JSON.stringify(FULL));
    expect(changedSettings(FULL, other).keys).toEqual([]);
    // A list says its order, and one word more or less is a change.
    expect(changedSettings(FULL, { wake: ["slack", "console"] }).keys).toEqual(["wake"]);
    expect(changedSettings(FULL, { gather: { every: 30, outsiders: { every: 15 } } }).keys).toEqual(
      ["gather"],
    );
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
    // The last word under a key taken away is the key emptied, and not put back to its default.
    for (const [gather, path] of [
      [{ every: 30 }, "gather.every"],
      [{ outsiders: { hour: 5 } }, "gather.outsiders.hour"],
      [{ outsiders: { hour: 5 } }, "gather.outsiders"],
    ] as const) {
      expect(settingWith({ gather }, path, undefined)).toEqual({ key: "gather", whole: {} });
    }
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

describe("a change said word by word (ADR-0385)", () => {
  const [A, B, C] = [idOf("a1"), idOf("b2"), idOf("c3")];
  const laid = (settings: AgentSettings, words: readonly string[], notRead: string[] = []) =>
    settingsLaid(
      { settings, notRead },
      words.map((word) => settingSaidOf(word) ?? { path: word, value: undefined }),
    );
  const changeOf = (settings: AgentSettings, ...words: string[]) => {
    const answered = laid(settings, words);
    return "refused" in answered ? answered.why : answered.change;
  };

  it("names a setting and what it is to be, and is nothing where it does either not", () => {
    expect(settingSaidOf(" gather.every = 30 ")).toEqual({ path: "gather.every", value: "30" });
    expect(settingSaidOf("secrets.env.A=b=c")).toEqual({ path: "secrets.env.A", value: "b=c" });
    for (const word of ["driver", "=codex", "driver=", "model=opus", "gather..every=30", ""]) {
      expect(settingSaidOf(word), word).toBeUndefined();
    }
  });

  it("puts one on a list and takes one off, and leaves the rest as it stands", () => {
    const costs = [A, B];
    expect(changeOf({ costs }, `costs=+${C}`)).toEqual({ costs: [A, B, C] });
    expect(changeOf({ costs }, `costs=-${A}`)).toEqual({ costs: [B] });
    expect(changeOf({ costs }, `costs=+${C},-${B}`)).toEqual({ costs: [A, C] });
    // One that is on it already, and one that is not, change nothing.
    expect(changeOf({ costs }, `costs=+${A}`)).toEqual({ costs });
    expect(changeOf({ costs }, `costs=-${C}`)).toEqual({ costs });
    // Said whole it is that and no more, and one said twice is one.
    expect(changeOf({ costs }, `costs=${C}, ${C}`)).toEqual({ costs: [C] });
    // The first one on it and the last one off: nobody named is the default.
    expect(changeOf({}, `costs=+${A}`)).toEqual({ costs: [A] });
    expect(changeOf({ costs: [A] }, `costs=-${A}`)).toEqual({ costs: null });
    // The same shape for the other list, which begins at the console.
    expect(changeOf({}, "wake=+slack")).toEqual({ wake: ["console", "slack"] });
    expect(changeOf({ wake: ["console", "slack"] }, "wake=+discord")).toEqual({
      wake: ["console", "slack", "discord"],
    });
    expect(changeOf({ wake: ["console", "slack"] }, "wake=-slack")).toEqual({ wake: null });
    // Several words of one line stand on each other, a list put back among them.
    expect(changeOf({ costs }, "costs", `costs=+${C}`, "runs=hosted")).toEqual({
      costs: [C],
      runs: "hosted",
    });
  });

  it("reads a list whose commas a shell made spaces of", () => {
    // PowerShell takes the comma between two words for its own, and hands them on with a space.
    expect(changeOf({ costs: [A, B] }, `costs=+${C} -${A}`)).toEqual({ costs: [B, C] });
    expect(changeOf({}, "wake=console discord")).toEqual({ wake: ["console", "discord"] });
    const said = { path: "costs", value: "+minsu -@lee" };
    expect(membersSaid(said)).toEqual(["minsu", "@lee"]);
    expect(withMemberIds(said, (named) => (named === "minsu" ? A : B)).value).toBe(`+${A},-${B}`);
  });

  it("is refused, with the word and why, where it is no change of what stands", () => {
    const mixed = "is said whole, as a,b, or one by one, as +a,-b";
    for (const word of [`costs=${A},+${B}`, "costs=+", `costs=+${A},`, "wake=slack,,discord"]) {
      expect(changeOf({}, word), word).toBe(mixed);
    }
    // The account itself is no list: what it is to be is said whole.
    expect(changeOf({ costs: "itself" }, `costs=+${A}`)).toBe(
      "is itself now, and no list to put one on or to take one off: say all of it",
    );
    expect(changeOf({ costs: "itself" }, `costs=${A}`)).toEqual({ costs: [A] });
    expect(changeOf({ costs: [A] }, "costs=itself")).toEqual({ costs: "itself" });
    // Nor is what a later version wrote in its place, which would be written over.
    const later = laid({}, [`costs=+${A}`], ["costs"]);
    expect("why" in later && later.why).toContain("was written by a later version");
    expect(laid({}, [`costs=${A}`], ["costs"])).toMatchObject({ change: { costs: [A] } });
    // What a setting does not take, by the schema of the settings and its words.
    const full = Array.from({ length: MAX_COST_MEMBERS }, (_, at) => idOf(at + 100));
    expect("refused" in laid({ costs: full }, [`costs=+${A}`])).toBe(true);
    expect("refused" in laid({}, ["costs=+minsu"])).toBe(true);
    expect(laid({}, ["runs=hosted", "gather.every=5"])).toEqual({
      refused: { path: "gather.every", value: "5" },
      why: "is 15 minutes at the least",
    });
  });

  it("names members by what whoever says it calls them, each read to an id with its sign kept", () => {
    const said = { path: "costs", value: "+minsu, -@lee" };
    expect(membersSaid(said)).toEqual(["minsu", "@lee"]);
    const ids: Readonly<Record<string, string>> = { minsu: A, "@lee": B };
    expect(withMemberIds(said, (named) => ids[named] ?? named).value).toBe(`+${A},-${B}`);
    expect(membersSaid({ path: "costs", value: "minsu,lee" })).toEqual(["minsu", "lee"]);
    // The account itself is no member, and neither is a place it wakes from.
    for (const other of ["costs=itself", "wake=+slack", "costs"]) {
      const word = settingSaidOf(other) ?? { path: other, value: undefined };
      expect(membersSaid(word)).toEqual([]);
      expect(withMemberIds(word, () => A)).toEqual(word);
    }
  });

  it("is laid on what stands, whatever that is by then, only where it is said one by one", () => {
    const on = (word: string) =>
      isLaidOnWhatStands(settingSaidOf(word) ?? { path: word, value: undefined });
    expect(["costs=+a", "costs=-a,+b", "wake=+slack"].map(on)).toEqual([true, true, true]);
    expect(["costs=a", "costs=itself", "costs", "runs=hosted", "gather.every=30"].some(on)).toBe(
      false,
    );
  });
});

describe("what a supervisor is asked to change (ADR-0418)", () => {
  const [A, B, C] = [idOf("a1"), idOf("b2"), idOf("c3")];

  it("is what would hold otherwise, and no default said in so many words", () => {
    const said: AgentSettings = {
      runs: "machine",
      gather: { every: 60, outsiders: { every: 30, hour: 20, day: 100 } },
    };
    expect(supervisedChanges({}, said)).toEqual([]);
    expect(supervisedChanges(said, {})).toEqual([]);
    expect(supervisedChanges({ costs: [A, B] }, { costs: [B, A] })).toEqual([]);
    // What is the account's own is none of it.
    expect(supervisedChanges({}, { driver: "codex", wake: ["slack"] })).toEqual([]);
    expect(
      supervisedChanges(
        { costs: [A, B] },
        { runs: "hosted", gather: { every: 60, outsiders: { hour: 5 } }, costs: [C, B] },
      ),
    ).toEqual([
      { path: "runs", from: "machine", to: "hosted" },
      { path: "gather.outsiders.hour", from: 20, to: 5 },
      { path: "costs", from: [A, B], to: [B, C] },
    ]);
    expect(supervisedChanges({ costs: [A] }, { costs: "itself" })).toEqual([
      { path: "costs", from: [A], to: "itself" },
    ]);
  });

  it("is sent as that and nothing beside it, a word taken away alone", () => {
    const sent = (before: AgentSettings, after: AgentSettings) =>
      supervisedChangeOf(before, supervisedChanges(before, after));
    // The default beside it was said too, and nobody was shown it.
    expect(sent({}, { gather: { every: 60, outsiders: { hour: 5 } } })).toEqual({
      gather: { outsiders: { hour: 5 } },
    });
    // Put back to its default: emptied, which leaves what a later release wrote there, and never
    // `null`, which takes that with it.
    expect(sent({ gather: { every: 30, outsiders: { day: 5 } } }, {})).toEqual({ gather: {} });
    expect(
      sent({ gather: { every: 30, outsiders: { day: 5 } } }, { gather: { every: 30 } }),
    ).toEqual({ gather: { every: 30, outsiders: {} } });
    expect(sent({ costs: [A], runs: "hosted" }, {})).toEqual({ costs: null, runs: null });
    expect(sent({ costs: "itself" }, { costs: [B] })).toEqual({ costs: [B] });
  });
});
