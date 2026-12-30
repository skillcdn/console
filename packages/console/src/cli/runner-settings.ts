import { type AgentSettings, restAgentSettingsSchema } from "../agent-settings.js";
import type { ConsoleClient } from "../client.js";
import { movedKeysOf, movedSettingsOf, type RunnerConfig } from "../runner/config.js";
import { wasUnanswered } from "./retry-after.js";
import { lineToRun } from "./to-run.js";

// What a runner runs with of its account's settings (ADR-0385, docs/specs/runner/settings.md):
// the console keeps them, and the runner asks for them as it starts and whenever the console
// says they were said anew. A desk written before names some of them in its `runner.json`:
// the runner hands those over once, the console fills what it holds no word of, and from then
// on the file's are not read.

/** The settings as they stood at one count of how often they were said anew. */
interface SettingsAt {
  readonly settings: AgentSettings;
  readonly revision: number;
}

/**
 * The account's settings as a runner reads them, and what it says of the reading in its own
 * lines: from the `console`; those it last `kept`, where the console could not be asked; or
 * the desk's `file`, where it could not and none was ever read. Or `nothing`, where the console
 * answered with settings this command cannot run with: what the `problem` is, and what was
 * `last` read that it can, where anything was.
 */
export type SettingsRead =
  | ({ readonly from: "console" | "kept"; readonly said: readonly string[] } & SettingsAt)
  | { readonly from: "file"; readonly said: readonly string[] }
  | {
      readonly from: "nothing";
      readonly problem: string;
      /** How many times they had been said anew as the console answered so. */
      readonly revision: number;
      readonly last: SettingsAt | undefined;
      readonly said: readonly string[];
    };

/**
 * Whether the account runs at the console and at no machine (ADR-0380): a runner that is started
 * on one, or that runs there as the settings change, then hands its agent nothing. One runner
 * works for an account, and two would hand it everything twice.
 */
export const runsAtConsole = (read: SettingsRead): boolean =>
  (read.from === "console" || read.from === "kept") && read.settings.runs === "hosted";

/** How long a runner on a machine leaves between two looks at whether the account is its again. */
const LOOK_AGAIN_MS = 60_000;
/** And at whether the console's own let the account go, once it is. */
const HELD_AGAIN_MS = 3000;

/**
 * What a runner on a machine begins with, once the account runs at that machine: asked for again
 * every minute for as long as the settings say that it runs at the console, which is said once.
 * Ends without it where whoever started the runner asks it to stop.
 *
 * As the account goes to the console this runner `leave`s it what it keeps, and as it comes back
 * it `take`s what that one left (ADR-0392), asked every few seconds while that one has the
 * account still: one runner works for an account.
 */
export async function onceAtMachine<Read>(input: {
  readonly read: () => Promise<Read>;
  readonly atConsole: (read: Read) => boolean;
  readonly stopped: Promise<unknown>;
  readonly say: (line: string) => void;
  /** Whether it was settled: tried again with the next look where not. */
  readonly leave?: (() => Promise<boolean>) | undefined;
  readonly take?:
    | ((read: Read, pause: () => Promise<boolean>) => Promise<"held" | "ready">)
    | undefined;
  readonly lookAgainMs?: number | undefined;
  readonly heldAgainMs?: number | undefined;
}): Promise<{ readonly read: Read } | "stopped"> {
  let asked = false;
  const stopped = input.stopped.then(() => {
    asked = true;
  });
  /** Waits, and answers whether whoever started the runner asked it to stop meanwhile. */
  const waits = async (ms: number): Promise<boolean> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      stopped,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, ms);
      }),
    ]);
    clearTimeout(timer);
    return asked;
  };
  const heldAgainMs = input.heldAgainMs ?? HELD_AGAIN_MS;
  let said = false;
  let left = false;
  let held = false;
  /** Asked to stop while what was left was waited for. */
  let cut = false;
  for (;;) {
    const read = await input.read();
    if (!input.atConsole(read)) {
      if (
        input.take !== undefined &&
        (await input.take(read, async () => {
          cut = await waits(heldAgainMs);
          return cut;
        })) === "held"
      ) {
        if (!held) {
          held = true;
          input.say(
            "the console's own runner has the account still: this one begins once that one let it go, after the turn it is at",
          );
        }
        if (await waits(heldAgainMs)) {
          return "stopped";
        }
        continue;
      }
      if (cut) {
        return "stopped";
      }
      if (said) {
        input.say("the account's settings say it runs on a machine again: this runner goes on");
      }
      return { read };
    }
    if (!said) {
      said = true;
      input.say(
        "the account's settings say it runs at the console (runs: hosted): this runner hands its agent nothing and waits, until they say a machine again",
      );
    }
    if (!left && input.leave !== undefined) {
      left = await input.leave();
    }
    if (await waits(input.lookAgainMs ?? LOOK_AGAIN_MS)) {
      return "stopped";
    }
  }
}

/** What a runner keeps of the settings it last read, beside its state: names, and never a secret. */
const keptOf = (text: string | undefined): SettingsAt | undefined => {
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
  /**
   * Why this command cannot run with settings, in a few words, or nothing where it can: a
   * driver or a wake source it does not have, say. `notRead` names what was left out of them.
   */
  readonly problemOf: (settings: AgentSettings, notRead: readonly string[]) => string | undefined;
}): Promise<SettingsRead> {
  /** The same of settings that begin nothing here: a runner waits by those that name the console, whatever product they name. */
  const problemOf: typeof input.problemOf = (settings, notRead) =>
    settings.runs === "hosted" ? undefined : input.problemOf(settings, notRead);
  /** What was last read of the console and can be run with, for where that answers nothing to go by. */
  const lastRead = async (heldTo: typeof input.problemOf): Promise<SettingsAt | undefined> => {
    const last = keptOf(await input.kept.load().catch(() => undefined));
    return last === undefined || heldTo(last.settings, []) !== undefined ? undefined : last;
  };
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
      // One of them says something of the machine still: which product the file's own words on
      // a product are for.
      const { product, permissions } = input.file?.config ?? {};
      const stays =
        inFile.includes("driver") && (product !== undefined || permissions !== undefined)
          ? ", but for driver, which says which product the file's product and permissions are for and nothing more"
          : "";
      said.push(
        `runner.json names ${names(inFile)}, which the console keeps as the account's settings since 0.9: the file's are not read, and ${lineToRun("console agent settings")} shows and changes them. They may be taken out of it${stays}`,
      );
    }
    if (answer.notRead.length > 0) {
      said.push(
        `the account's settings hold what this release does not read, left out here: ${names(answer.notRead)}. The rest of them counts`,
      );
    }
    const problem = problemOf(answer.settings, answer.notRead);
    if (problem !== undefined) {
      // What was last read stays kept: it is what a runner begins with until these are mended.
      return {
        from: "nothing",
        problem,
        revision: answer.revision,
        last: await lastRead(input.problemOf),
        said,
      };
    }
    await input.kept
      .save(`${JSON.stringify({ revision: answer.revision, settings: answer.settings })}\n`)
      .catch(() => undefined);
    return { from: "console", settings: answer.settings, revision: answer.revision, said };
  } catch (error) {
    if (!wasUnanswered(error)) {
      throw error;
    }
    const last = await lastRead(problemOf);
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
