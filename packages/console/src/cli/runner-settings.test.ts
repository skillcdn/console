import { describe, expect, it } from "vitest";
import type {
  AgentSettings,
  RestAgentSettings,
  RestAgentSettingsMovedInput,
} from "../agent-settings.js";
import { ApiError } from "../client.js";
import { runnerConfigSchema } from "../runner/config.js";
import {
  onceAtMachine,
  readRunnerSettings as readSettingsOf,
  runsAtConsole,
} from "./runner-settings.js";

// What a runner runs with of its account's settings (ADR-0385): the console's, the file's once
// and never again, the ones it last read where the console cannot be asked.

/** The reading of a command that can run with whatever the settings name, but where a test says otherwise. */
const readRunnerSettings = (
  input: Omit<Parameters<typeof readSettingsOf>[0], "problemOf"> &
    Partial<Pick<Parameters<typeof readSettingsOf>[0], "problemOf">>,
) => readSettingsOf({ problemOf: () => undefined, ...input });

const fileOf = (json: Record<string, unknown>) => {
  const text = JSON.stringify(json);
  return { text, config: runnerConfigSchema.parse(json) };
};

/** A console that keeps `settings`, takes a file's once as the real one does, and counts what it was asked. */
function consoleOf(first: Partial<RestAgentSettings> = {}) {
  let kept: RestAgentSettings = {
    settings: {},
    costMembers: [],
    revision: 0,
    moved: false,
    updatedAt: null,
    notRead: [],
    ...first,
  };
  const asked: string[] = [];
  const moves: RestAgentSettingsMovedInput[] = [];
  return {
    asked,
    moves,
    client: {
      async agentSettings(handle: string) {
        asked.push(`read ${handle}`);
        return kept;
      },
      async moveAgentSettings(input: RestAgentSettingsMovedInput) {
        asked.push("moved");
        moves.push(input);
        if (!kept.moved) {
          const filled = { ...input.settings, ...kept.settings };
          kept = {
            ...kept,
            settings: filled,
            moved: true,
            revision:
              kept.revision + (JSON.stringify(filled) === JSON.stringify(kept.settings) ? 0 : 1),
          };
        }
        return kept;
      },
    },
  };
}

/** The file beside the runner's state. */
function keptFile(text?: string) {
  let held = text;
  return {
    text: () => held,
    load: async () => held,
    save: async (next: string) => {
      held = next;
    },
  };
}

const refusing = (error: unknown) => ({
  async agentSettings(): Promise<never> {
    throw error;
  },
  async moveAgentSettings(): Promise<never> {
    throw new Error("nothing is handed to a console that did not answer");
  },
});

describe("what a runner runs with of its account's settings (ADR-0385)", () => {
  it("reads the console's, keeps them beside its state, and says nothing where the file names none", async () => {
    const at = consoleOf({ settings: { driver: "codex" }, revision: 2, moved: true });
    const kept = keptFile();
    const read = await readRunnerSettings({
      client: at.client,
      file: fileOf({ autosave: true }),
      kept,
    });
    expect(read).toEqual({
      from: "console",
      settings: { driver: "codex" },
      revision: 2,
      said: [],
    });
    expect(at.asked).toEqual(["read me"]);
    expect(JSON.parse(kept.text() ?? "")).toEqual({ revision: 2, settings: { driver: "codex" } });
  });

  it("hands a desk's file over once: what the file's text names, as the file read, and never a default", async () => {
    const at = consoleOf({ settings: { driver: "claude" } });
    const file = fileOf({
      driver: "codex",
      wake: ["slack"],
      gather: { every: 30 },
      autosave: false,
      jobs: [],
    });
    const first = await readRunnerSettings({ client: at.client, file, kept: keptFile() });
    // Only the keys the file names are handed over: conversation, secrets and status it never said.
    expect(at.moves).toEqual([
      { settings: { driver: "codex", wake: ["slack"], gather: { every: 30 } } },
    ]);
    // The console's own word stays, and what it held none of is the file's.
    expect(first).toMatchObject({
      from: "console",
      settings: { driver: "claude", wake: ["slack"], gather: { every: 30 } },
      revision: 1,
    });
    expect(first.said).toEqual([
      "the console keeps the account's settings from now on: it took what runner.json said of driver, wake, gather where it held no word of its own, and the file's are not read any more",
      expect.stringContaining(
        "runner.json names driver, wake, gather, which the console keeps as the account's settings since 0.9: the file's are not read",
      ),
    ]);
    // The second runner, another desk's say, hands nothing over: the console's stand.
    const second = await readRunnerSettings({
      client: at.client,
      file: fileOf({ driver: "acp", conversation: "weekly" }),
      kept: keptFile(),
    });
    expect(at.moves).toHaveLength(1);
    expect(second).toMatchObject({
      from: "console",
      settings: { driver: "claude", wake: ["slack"], gather: { every: 30 } },
    });
    // It is told which of its file's keys no longer count, in one line.
    expect(second.said).toEqual([
      expect.stringMatching(
        /^runner\.json names driver, conversation, which the console keeps .* They may be taken out of it$/,
      ),
    ]);
  });

  it("says of a file's driver that it goes on naming whose its product and permissions are", async () => {
    const at = consoleOf({ settings: { driver: "codex" }, moved: true });
    const said = async (json: Record<string, unknown>) =>
      (await readRunnerSettings({ client: at.client, file: fileOf(json), kept: keptFile() })).said;
    const stays =
      ", but for driver, which says which product the file's product and permissions are for and nothing more";
    for (const words of [{ product: { command: "codex" } }, { permissions: "auto" }]) {
      expect(await said({ driver: "codex", wake: ["slack"], ...words })).toEqual([
        expect.stringContaining(`They may be taken out of it${stays}`),
      ]);
    }
    // With no such word beside it, or no driver named, there is nothing it is kept for.
    expect(await said({ driver: "codex" })).toEqual([
      expect.stringMatching(/They may be taken out of it$/),
    ]);
    expect(await said({ wake: ["slack"], permissions: "auto" })).toEqual([
      expect.stringMatching(/They may be taken out of it$/),
    ]);
  });

  it("names what the settings hold and nobody reads here, and runs by the rest of them", async () => {
    const at = consoleOf({
      settings: { driver: "codex" },
      revision: 2,
      moved: true,
      notRead: ["conversation", "gather.quiet"],
    });
    const read = await readRunnerSettings({ client: at.client, file: undefined, kept: keptFile() });
    expect(read).toEqual({
      from: "console",
      settings: { driver: "codex" },
      revision: 2,
      said: [
        "the account's settings hold what this release does not read, left out here: conversation, gather.quiet. The rest of them counts",
      ],
    });
  });

  it("answers what is wrong with settings the command cannot run with, and what it last read that it can", async () => {
    const at = consoleOf({ settings: { driver: "lathe" }, revision: 6, moved: true });
    const problemOf = (settings: { readonly driver?: string | undefined }) =>
      settings.driver === "lathe" ? "no lathe here" : undefined;
    const good = '{"revision":5,"settings":{"driver":"codex"}}';
    for (const [text, last] of [
      [good, { revision: 5, settings: { driver: "codex" } }],
      ['{"revision":5,"settings":{"driver":"lathe"}}', undefined],
      [undefined, undefined],
    ] as const) {
      const kept = keptFile(text);
      expect(
        await readRunnerSettings({ client: at.client, file: undefined, kept, problemOf }),
      ).toEqual({ from: "nothing", problem: "no lathe here", revision: 6, last, said: [] });
      // What can be run with stays kept, and what cannot is not put in its place.
      expect(kept.text()).toBe(text);
    }
    // Kept or not, it is not run by where the console cannot be asked either.
    const read = await readRunnerSettings({
      client: refusing(new ApiError(0, "network", "fetch failed")),
      file: undefined,
      kept: keptFile('{"revision":5,"settings":{"driver":"lathe"}}'),
      problemOf,
    });
    expect(read.from).toBe("file");
  });

  it("marks an account whose desk names none, or that has no file, so that no file read later counts", async () => {
    for (const file of [fileOf({ autosave: true }), undefined]) {
      const at = consoleOf();
      const read = await readRunnerSettings({ client: at.client, file, kept: keptFile() });
      expect(at.moves).toEqual([{ settings: {} }]);
      expect(read).toEqual({ from: "console", settings: {}, revision: 0, said: [] });
    }
  });

  it("knows an account that runs at the console, by the console's word and by the one last read", async () => {
    const at = consoleOf({ settings: { runs: "hosted" }, moved: true });
    const kept = keptFile();
    const read = await readRunnerSettings({ client: at.client, file: undefined, kept });
    expect(read.said).toEqual([]);
    expect(runsAtConsole(read)).toBe(true);
    // The console away: still not this machine's to run, or two runners would be at it.
    const away = refusing(new ApiError(0, "network", "fetch failed"));
    expect(runsAtConsole(await readRunnerSettings({ client: away, file: undefined, kept }))).toBe(
      true,
    );
    expect(
      runsAtConsole(await readRunnerSettings({ client: away, file: undefined, kept: keptFile() })),
    ).toBe(false);
  });

  it("waits by settings that name the console whatever product they name, and begins none by them", async () => {
    const problemOf = (settings: AgentSettings) =>
      settings.driver === "lathe" ? "no lathe here" : undefined;
    const settings: AgentSettings = { runs: "hosted", driver: "lathe" };
    const kept = keptFile();
    const at = consoleOf({ settings, moved: true, revision: 4 });
    const input = { file: undefined, kept, problemOf };
    expect(runsAtConsole(await readRunnerSettings({ ...input, client: at.client }))).toBe(true);
    const away = refusing(new ApiError(0, "network", "fetch failed"));
    expect(runsAtConsole(await readRunnerSettings({ ...input, client: away }))).toBe(true);
    // Back on a machine that has no such product: what was last read is nothing to begin with.
    const back = consoleOf({ settings: { driver: "lathe" }, moved: true, revision: 5 });
    expect(await readRunnerSettings({ ...input, client: back.client })).toMatchObject({
      from: "nothing",
      problem: "no lathe here",
      last: undefined,
    });
  });

  it("waits while the account runs at the console, and says so once", async () => {
    const lines: string[] = [];
    const answers = ["console", "console", "console", "machine"];
    let asked = 0;
    const input = {
      read: async () => answers[asked++] ?? "console",
      atConsole: (read: string) => read === "console",
      say: (line: string) => lines.push(line),
      lookAgainMs: 1,
    };
    expect(await onceAtMachine({ ...input, stopped: new Promise(() => undefined) })).toEqual({
      read: "machine",
    });
    expect(asked).toBe(4);
    expect(lines).toEqual([
      expect.stringContaining("this runner hands its agent nothing and waits"),
      expect.stringContaining("this runner goes on"),
    ]);
    // Asked to stop while it waits: at once, and not at its next look.
    expect(await onceAtMachine({ ...input, lookAgainMs: 60_000, stopped: Promise.resolve() })).toBe(
      "stopped",
    );
  });

  it.each<[name: string, error: unknown]>([
    ["no answer", new ApiError(0, "network", "fetch failed")],
    ["its own failure", new ApiError(503, "unavailable", "Try again.")],
    ["an answer that is none", new ApiError(200, "invalid_response", "Not the console's.")],
  ])("runs by what it last read where the console gives %s, and says so", async (_name, error) => {
    const read = await readRunnerSettings({
      client: refusing(error),
      file: fileOf({ driver: "codex" }),
      kept: keptFile('{"revision":3,"settings":{"driver":"acp","tone":"calm"}}'),
    });
    expect(read).toEqual({
      from: "kept",
      settings: { driver: "acp" },
      revision: 3,
      said: [
        "the console could not be asked for the account's settings: the runner runs with those it last read until the console answers",
      ],
    });
  });

  it("runs by the file where the console cannot be asked and nothing was read before, or what was kept does not read", async () => {
    for (const text of [undefined, "", "not json", '{"revision":"3"}', '{"settings":[]}']) {
      const read = await readRunnerSettings({
        client: refusing(new ApiError(0, "network", "fetch failed")),
        file: fileOf({ driver: "codex" }),
        kept: keptFile(text),
      });
      expect(read, String(text)).toEqual({
        from: "file",
        said: [
          "the console could not be asked for the account's settings, and none was read before: the runner runs with what runner.json says until the console answers",
        ],
      });
    }
  });

  it("runs by what it last read where asking was one request too many just then", async () => {
    const read = await readRunnerSettings({
      client: refusing(new ApiError(429, "request.limited", "Too many requests.", undefined, 45)),
      file: fileOf({ driver: "codex" }),
      kept: keptFile('{"revision":3,"settings":{"driver":"acp"}}'),
    });
    expect(read).toMatchObject({ from: "kept" });
  });

  it("does not go on where the console refuses: a refusal is no reason to run by a file", async () => {
    for (const error of [
      new ApiError(401, "auth.required", "Sign in."),
      new ApiError(403, "auth.forbidden", "Not yours."),
      new ApiError(404, "agent.not_found", "No such account."),
      new ApiError(404, "not_found", "Nothing here."),
    ]) {
      await expect(
        readRunnerSettings({
          client: refusing(error),
          file: fileOf({ driver: "codex" }),
          kept: keptFile('{"revision":3,"settings":{"driver":"acp"}}'),
        }),
      ).rejects.toBe(error);
    }
  });

  it("goes on where what it read cannot be kept", async () => {
    const at = consoleOf({ settings: { driver: "codex" }, moved: true });
    const read = await readRunnerSettings({
      client: at.client,
      file: undefined,
      kept: {
        load: async () => undefined,
        save: async () => {
          throw new Error("the disk is full");
        },
      },
    });
    expect(read).toMatchObject({ from: "console", settings: { driver: "codex" } });
  });
});
