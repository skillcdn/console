import type { RestAgentEnvironments } from "../agent-environment.js";
import { type AgentMoveTo, type LeftBehind, leftBehind } from "../agent-move.js";
import type { AgentSettings } from "../agent-settings.js";
import { shownState } from "../agent-state.js";
import type { RestAgent } from "../schemas.js";
import type { SetupMachine } from "./setup-machine.js";
import { lineForAnother, lineToRun } from "./to-run.js";

// What `console agent move` says of what stays behind (ADR-0392, docs/specs/cli/agent-accounts.md):
// looked for where the command stands, which is the desk of the account that asks, and said as
// not looked at anywhere else. Files are counted and named, and none is read.

/** How one thing stands: there is some, there is none, or nobody looked from here. */
export type Looked = "found" | "none" | "not_looked_at";
export interface Left {
  readonly what: LeftBehind;
  readonly looked: Looked;
  /** What was found, in a few words. */
  readonly found?: string | undefined;
}

/** The most names said of one thing. */
const NAMED = 5;
const named = (names: readonly string[]): string =>
  `${names.slice(0, NAMED).join(", ")}${names.length > NAMED ? " and more" : ""}`;
const counted = (count: number, one: string, more: string): string | undefined =>
  count === 0 ? undefined : `${count} ${count === 1 ? one : more}`;

/** As much of a program's words as the command keeps, which is their end: the first line of so many is cut. */
const MOST_KEPT = 16 * 1024;

/** The runner's own files under `work/`, which are of its machine and go with nothing. */
const RUNNERS_OWN = /^work\/(?:runner[-.]|inbox\/|downloads\/|update-|logs?\/)/;

interface Desk {
  readonly machine: Pick<SetupMachine, "run" | "read" | "holds" | "path" | "home">;
  /** The folder the command stands in, whole. */
  readonly cwd: string;
}

/** What the desk this command stands in holds that is not at the repository's host. */
async function deskLooks(
  { machine: desk, cwd }: Desk,
  settings: AgentSettings,
): Promise<ReadonlyMap<LeftBehind, Omit<Left, "what">>> {
  const at = new Map<LeftBehind, Omit<Left, "what">>();
  const git = async (...args: readonly string[]): Promise<readonly string[] | undefined> => {
    const ran = await desk
      // No program of a checkout's own configuration is run for a look at it.
      .run("git", ["-c", "core.fsmonitor=false", ...args], {
        env: { GIT_OPTIONAL_LOCKS: "0", LC_ALL: "C" },
      })
      .catch(() => undefined);
    return ran === undefined || ran.code !== 0
      ? undefined
      : ran.out
          .split("\n")
          .slice(ran.out.length >= MOST_KEPT ? 1 : 0)
          .filter((line) => line.trim().length > 0);
  };
  /** What one checkout holds that is at no remote of its, in a few words; nothing where git answers nothing of it. */
  const notPushed = async (...at: readonly string[]): Promise<string | undefined> => {
    const changed = await git(...at, "status", "--porcelain");
    const unpushed = await git(
      ...at,
      "log",
      "--branches",
      "HEAD",
      "--not",
      "--remotes",
      "--format=%h",
    );
    const stashes = await git(...at, "stash", "list", "--format=%h");
    return changed === undefined || unpushed === undefined
      ? undefined
      : [
          counted(changed.length, "file not committed", "files not committed"),
          counted(unpushed.length, "commit not pushed", "commits not pushed"),
          counted(stashes?.length ?? 0, "stash", "stashes"),
        ]
          .filter((one): one is string => one !== undefined)
          .join(", ");
  };
  const ignored = await git(
    "ls-files",
    "--others",
    "--ignored",
    "--exclude-standard",
    "--directory",
  );
  // A folder git leaves out whole is one line, `work/` among them: that one is looked into. A
  // checkout under it, a project the account works on, is one line there too.
  const inWork =
    ignored?.includes("work/") === true
      ? ((await git("ls-files", "--others", "--ignored", "--exclude-standard", "work")) ?? [])
      : [];
  const checkouts = inWork.filter((name) => name.endsWith("/"));
  const own = await notPushed();
  if (own !== undefined) {
    const found = own === "" ? [] : [own];
    for (const checkout of checkouts) {
      const there = await notPushed("-C", checkout);
      if (there !== undefined && there !== "") {
        found.push(`${checkout}: ${there}`);
      }
    }
    at.set(
      "work",
      found.length === 0 ? { looked: "none" } : { looked: "found", found: found.join("; ") },
    );
  }
  if (ignored !== undefined) {
    const files = [
      ...ignored.filter((name) => name !== "work/"),
      ...inWork.filter((name) => !name.endsWith("/") && !RUNNERS_OWN.test(name)),
    ];
    at.set(
      "ignored",
      files.length === 0 ? { looked: "none" } : { looked: "found", found: named(files) },
    );
  }
  // Where the two products keep what they remember by themselves, outside every desk.
  const memories = [
    `.claude/projects/${cwd.replace(/[^A-Za-z0-9]/g, "-")}/memory`,
    ".codex/memories",
  ];
  const kept: string[] = [];
  for (const folder of memories) {
    if (await desk.holds(desk.path(desk.home, folder)).catch(() => false)) {
      kept.push(`~/${folder}`);
    }
  }
  at.set(
    "memory",
    kept.length === 0 ? { looked: "none" } : { looked: "found", found: kept.join(", ") },
  );
  const jobs = jobsNamed(await desk.read("runner.json").catch(() => undefined));
  if (jobs !== undefined) {
    at.set(
      "jobs",
      jobs.length === 0 ? { looked: "none" } : { looked: "found", found: named(jobs) },
    );
  }
  const handed = [
    ...Object.keys(settings.secrets?.env ?? {}),
    ...Object.keys(settings.secrets?.files ?? {}),
  ];
  at.set(
    "secrets",
    handed.length === 0 ? { looked: "none" } : { looked: "found", found: named(handed) },
  );
  return at;
}

/** The names of the jobs a desk's `runner.json` has its runner run; nothing where it does not read. */
function jobsNamed(text: string | undefined): readonly string[] | undefined {
  if (text === undefined) {
    return [];
  }
  try {
    const said: unknown = JSON.parse(text);
    const jobs = (said as { readonly jobs?: unknown } | null)?.jobs;
    return Array.isArray(jobs)
      ? jobs.flatMap((job: unknown) => {
          const name = (job as { readonly name?: unknown } | null)?.name;
          return typeof name === "string" && /^[a-z0-9][a-z0-9-]{0,39}$/.test(name) ? [name] : [];
        })
      : [];
  } catch {
    return undefined;
  }
}

/**
 * What stays behind as the account moves, a line of facts each. `desk` is where the command
 * stands where that is the account's own desk, and left out anywhere else.
 */
export async function lookBehind(input: {
  readonly to: AgentMoveTo;
  readonly settings: AgentSettings;
  readonly agent: Pick<RestAgent, "state" | "work">;
  readonly environments: RestAgentEnvironments | undefined;
  readonly desk?: Desk | undefined;
}): Promise<readonly Left[]> {
  const looks = new Map<LeftBehind, Omit<Left, "what">>();
  // The conversation is the product's own at the place left: there is always one to leave.
  looks.set("conversation", { looked: "found" });
  if (input.to === "cloud") {
    const { secrets } = input.settings;
    const handed = [...Object.keys(secrets?.env ?? {}), ...Object.keys(secrets?.files ?? {})];
    looks.set(
      "secrets",
      handed.length === 0 ? { looked: "none" } : { looked: "found", found: named(handed) },
    );
    if (input.desk !== undefined) {
      for (const [what, look] of await deskLooks(input.desk, input.settings)) {
        looks.set(what, look);
      }
    }
  } else {
    const open = input.environments?.items;
    if (open !== undefined) {
      looks.set(
        "environment",
        open.length === 0
          ? { looked: "none" }
          : { looked: "found", found: named(open.map(({ name }) => name)) },
      );
    }
    // Of one that is not heard of nobody knows it: a turn at the product's goes on by itself.
    const state = shownState(input.agent)?.state;
    if (state === "at_work") {
      looks.set("turn", { looked: "found" });
    } else if (state === "free" || state === "stopped") {
      looks.set("turn", { looked: "none" });
    }
  }
  return leftBehind(input.to).map((what) => ({
    what,
    ...(looks.get(what) ?? { looked: "not_looked_at" as const }),
  }));
}

/** What each thing that stays is, and what is done about it, for the command's lines. */
export const leftWords = (): Readonly<
  Record<AgentMoveTo, Partial<Record<LeftBehind, { readonly is: string; readonly do: string }>>>
> => ({
  cloud: {
    work: {
      is: "work that is not at the repository's host",
      do: "Commit and push it, and what is of use of a stash: in the cloud the desk is checked out from there.",
    },
    ignored: {
      is: "files git leaves out",
      do: `Commit what the work needs and is no secret. A secret goes into the account's store: ${lineToRun("console secret <name> --set")}.`,
    },
    memory: {
      is: "what the product remembers outside the desk",
      do: "Write what should last into a file of the desk, and push it.",
    },
    jobs: {
      is: "jobs its runner runs by itself",
      do: `No runner runs them at the console: a schedule at the repository's host may, and wake the account with ${lineForAnother("console agent wake")}.`,
    },
    browser: {
      is: "what the browser of the machine is signed in at",
      do: "The account signs in again where its product works, with a service's token from its store where there is one.",
    },
    secrets: {
      is: "secrets handed to a session as variables or files",
      do: `They stay in the account's store. In the cloud the agent reads each itself: ${lineToRun("console secret <name>")}.`,
    },
    conversation: {
      is: "the conversation",
      do: "It begins anew there, or in the session named. What should last of it is written into the desk before.",
    },
  },
  machine: {
    work: {
      is: "work its product's machine holds and did not push",
      do: `Tell the account to commit and push before it moves: ${lineToRun("console agent tell")}.`,
    },
    environment: {
      is: "the environment at the product's page, and its sign-in as the account",
      do: "End the sign-in on the account's page, under Settings, once nothing works there any more.",
    },
    turn: {
      is: "a turn at work",
      do: "The account moves once it is over. To move at once, stop the account first: the turn itself goes on at the product's.",
    },
    conversation: {
      is: "the conversation",
      do: "It begins anew on the machine. What should last of it is written into the desk before.",
    },
  },
});
