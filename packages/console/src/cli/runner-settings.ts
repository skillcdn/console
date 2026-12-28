import { type AgentSettings, restAgentSettingsSchema } from "../agent-settings.js";
import { ApiError, type ConsoleClient } from "../client.js";
import { movedKeysOf, movedSettingsOf, type RunnerConfig } from "../runner/config.js";

// What a runner runs with of its account's settings (ADR-0385, docs/specs/runner/settings.md):
// the console keeps them, and the runner asks for them as it starts and whenever the console
// says they were said anew. A desk written before names some of them in its `runner.json`:
// the runner hands those over once, the console fills what it holds no word of, and from then
// on the file's are not read.

/**
 * The account's settings as a runner reads them, and what it says of the reading in its own
 * lines: from the `console`; those it last `kept`, where the console could not be asked; or
 * the desk's `file`, where it could not and none was ever read.
 */
export type SettingsRead =
  | {
      readonly from: "console" | "kept";
      readonly settings: AgentSettings;
      readonly revision: number;
      readonly said: readonly string[];
    }
  | { readonly from: "file"; readonly said: readonly string[] };

/** What a runner keeps of the settings it last read, beside its state: names, and never a secret. */
const keptOf = (
  text: string | undefined,
): { readonly settings: AgentSettings; readonly revision: number } | undefined => {
  if (text === undefined) {
    return undefined;
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return undefined;
  }
  const parsed = restAgentSettingsSchema.safeParse({
    moved: true,
    updatedAt: null,
    ...Object(json),
  });
  return parsed.success
    ? { settings: parsed.data.settings, revision: parsed.data.revision }
    : undefined;
};

/** Whether the console could not be asked at all: no answer, one that is none, or its own failure. */
const unasked = (error: unknown): boolean =>
  error instanceof ApiError &&
  (error.status === 0 || error.status >= 500 || error.code === "invalid_response");

const names = (keys: readonly string[]): string => keys.join(", ");

export async function readRunnerSettings(input: {
  readonly client: Pick<ConsoleClient, "agentSettings" | "moveAgentSettings">;
  /** The desk's `runner.json`, where there is one: its text, and what it says. */
  readonly file: { readonly text: string; readonly config: RunnerConfig } | undefined;
  /** What was last read, kept in a file beside the runner's state. */
  readonly kept: {
    load(): Promise<string | undefined>;
    save(text: string): Promise<void>;
  };
}): Promise<SettingsRead> {
  const inFile = input.file === undefined ? [] : movedKeysOf(input.file.text);
  const said: string[] = [];
  try {
    let answer = await input.client.agentSettings("me");
    if (!answer.moved) {
      // Once an account: what a desk written before said of them fills what the console holds
      // no word of, and a desk that names none is marked all the same, so that no file read
      // later, on another machine say, changes what the console keeps.
      answer = await input.client.moveAgentSettings({
        settings:
          input.file === undefined ? {} : movedSettingsOf(input.file.text, input.file.config),
      });
      if (inFile.length > 0) {
        said.push(
          `the console keeps the account's settings from now on: it took what runner.json said of ${names(inFile)} where it held no word of its own, and the file's are not read any more`,
        );
      }
    }
    if (inFile.length > 0) {
      said.push(
        `runner.json names ${names(inFile)}, which the console keeps as the account's settings since 0.9: the file's are not read, and console agent settings shows and changes them. They may be taken out of it`,
      );
    }
    if (answer.settings.runs === "hosted") {
      said.push(
        "the account's settings say it runs at the console's own runner (runs: hosted): this runner goes on all the same, on this machine",
      );
    }
    await input.kept
      .save(`${JSON.stringify({ revision: answer.revision, settings: answer.settings })}\n`)
      .catch(() => undefined);
    return { from: "console", settings: answer.settings, revision: answer.revision, said };
  } catch (error) {
    if (!unasked(error)) {
      throw error;
    }
    const last = keptOf(await input.kept.load().catch(() => undefined));
    return last === undefined
      ? {
          from: "file",
          said: [
            "the console could not be asked for the account's settings, and none was read before: the runner runs with what runner.json says until the console answers",
          ],
        }
      : {
          from: "kept",
          ...last,
          said: [
            "the console could not be asked for the account's settings: the runner runs with those it last read until the console answers",
          ],
        };
  }
}
