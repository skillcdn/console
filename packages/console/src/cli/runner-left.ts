import { type RestRunnerLeftInput, sourceLeftOf } from "../agent-hosting.js";
import { ApiError, type ConsoleClient } from "../client.js";
import { leftOf, onceLeft, takenOver, unreadOf, withLeftBehind } from "../runner/left.js";
import { rangesNamed } from "../runner/ranges.js";
import type { KeptBySource, RunnerState } from "../runner/runner.js";
import { notReadIn, runnerStateOf } from "./runner-files.js";
import { lineToRun } from "./to-run.js";

// An account that moves between a machine and the console (ADR-0392,
// docs/specs/runner/at-the-console.md): the runner that stands back leaves what it keeps, and
// the next one takes it, so that nothing is handed over twice and nothing the agent has not read
// is lost. At the machine that is its own files, under the desk's `work/`.

/** What a runner on a machine keeps in files, as this command reads and writes them. */
export interface RunnerFiles {
  readonly state: {
    load(): Promise<RunnerState | undefined>;
    /** The file as it stands, for what of it `load` does not read. */
    text(): Promise<string | undefined>;
    save(state: RunnerState): Promise<void>;
  };
  /** What each wake source keeps, by the names of the sources this command has. */
  readonly sources: readonly string[];
  readonly kept: {
    load(source: string): Promise<KeptBySource | undefined>;
    save(source: string, kept: KeptBySource): Promise<void>;
  };
}

const codeOf = (error: unknown): string =>
  error instanceof ApiError ? error.code : error instanceof Error ? error.message : "it failed";

/** Whether the console has no such route, being of a release that moves no account. */
const unknownThere = (error: unknown): boolean => error instanceof ApiError && error.status === 404;

/** Whether the console is away for now, restarting say, or busy: it answers what it was asked once it is back. */
const awayNow = (error: unknown): boolean =>
  !(error instanceof ApiError) || error.status === 0 || error.status === 429 || error.status >= 500;

/**
 * Leaves what the runner of this machine keeps to the console's own, once that one is to run
 * the account. What was taken is this machine's to read its agent no more, and is let go of
 * here; what was not, another runner having had the account since, is said by its signals.
 * Answers whether that is settled: not where the console could not be asked, and it is tried
 * again with the next look.
 */
export async function leaveToConsole(input: {
  readonly client: Pick<ConsoleClient, "leaveRunner">;
  readonly files: RunnerFiles;
  readonly machine: RestRunnerLeftInput["machine"];
  readonly say: (line: string) => void;
}): Promise<boolean> {
  const { files } = input;
  try {
    const state = await files.state.load();
    const unread = notReadIn(await files.state.text());
    const kept: Record<string, [string, string][]> = {};
    for (const source of files.sources) {
      const pairs = sourceLeftOf((await files.kept.load(source)) ?? []);
      if (pairs.length > 0) {
        kept[source] = pairs;
      }
    }
    const { taken } = await input.client.leaveRunner({
      machine: input.machine,
      state: leftOf(state),
      kept,
    });
    const signals = unreadOf(state);
    if (taken) {
      input.say(
        "what this runner keeps, how far the account is in its signals and which its agent has not read, was left to the console's own: it goes on from there",
      );
      if (unread.length > 0) {
        input.say(
          `what this command does not read of that was not left, and stands in this runner's file alone (work/runner-state.json): ${unread.join(", ")}`,
        );
      } else if (state !== undefined && signals.length > 0) {
        await files.state.save(onceLeft(state)).catch(() => undefined);
      }
    } else if (signals.length > 0) {
      input.say(
        `what this runner had put by was not taken, another one having had the account since: ${rangesNamed(signals)}, which nobody is known to have read the agent. What they say: ${lineToRun("console agent signals me")}`,
      );
    }
    return true;
  } catch (error) {
    if (unknownThere(error)) {
      return true;
    }
    input.say(
      `what this runner keeps could not be left to the console's own (${codeOf(error)}): it is tried again within a minute`,
    );
    return false;
  }
}

/** How often a runner that begins asks for what was left where what the console answers does not read, before it begins with its own. */
const TRIES = 5;

/**
 * Has the runner of this machine begin where the console's own left off: `held` while that one
 * has the account still, for whoever asks to wait and ask again; `ready` once what it left
 * stands in this machine's files, or there is nothing newer than they hold. A console that is
 * away is asked for as long as it is: begun with files of before, the runner would be the last
 * one heard of, and what was left, signals nobody read among it, never taken by anyone.
 */
export async function takeFromConsole(input: {
  readonly client: Pick<ConsoleClient, "runnerLeft">;
  readonly files: RunnerFiles;
  readonly machine: RestRunnerLeftInput["machine"];
  readonly say: (line: string) => void;
  /** Waits before the console is asked again; answers whether the runner was asked to stop meanwhile. */
  readonly pause: () => Promise<boolean>;
}): Promise<"held" | "ready"> {
  const { files, machine } = input;
  let tries = 0;
  let said = false;
  for (;;) {
    try {
      const left = await input.client.runnerLeft();
      if (left.held) {
        return "held";
      }
      // Read as a file of this machine is: what the console answers is data here too.
      const written = left.state === null ? undefined : JSON.stringify(left.state);
      const state = runnerStateOf(written);
      const unread = notReadIn(written);
      if (unread.length > 0) {
        input.say(
          `what the console's own runner left was not read whole here, a word of a later release say: ${unread.join(", ")}`,
        );
      }
      if (state === undefined) {
        return "ready";
      }
      for (const source of files.sources) {
        const pairs = left.kept[source];
        if (pairs !== undefined) {
          await files.kept.save(source, pairs);
        }
      }
      // The state last: a runner cut before it stands takes all of it once more.
      const own = await files.state.load();
      const { behind } = left;
      // What this machine's runner had put by as it went away, and never left (ADR-0392).
      const mine =
        behind !== null &&
        behind.machine.name === machine.name &&
        behind.machine.os === machine.os &&
        behind.machine.user === machine.user
          ? withLeftBehind(state, leftOf(own) ?? undefined, behind.after)
          : state;
      await files.state.save(takenOver(mine, own));
      input.say("this runner goes on from where the console's own left off");
      return "ready";
    } catch (error) {
      if (unknownThere(error)) {
        return "ready";
      }
      if (awayNow(error)) {
        if (!said) {
          said = true;
          input.say(
            `the console did not say what its own runner left, and is asked for again (${codeOf(error)}): this one begins once it did`,
          );
        }
      } else {
        tries += 1;
      }
      if (tries === TRIES) {
        input.say(
          `what the console's own runner left could not be read (${codeOf(error)}): this one goes on from its own files and the console's record`,
        );
        return "ready";
      }
      if (await input.pause()) {
        return "ready";
      }
    }
  }
}
