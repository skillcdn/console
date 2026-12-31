import * as z from "zod/mini";
import { HOSTED_DRIVERS, type HostedDriver, namesPlace, worksInCloud } from "./agent-hosting.js";
import { type AgentSettings, cloudSessionAddress } from "./agent-settings.js";
import type { RestProductSignIn } from "./product-sign-in.js";
import { hasLogin, restPersonSchema } from "./schemas.js";
import { takenTrimmed } from "./text.js";

// An agent account moved between a machine and its product's cloud (ADR-0392,
// docs/specs/runner/at-the-console.md): which settings say it, all of them in one change, what is
// needed first, and how it stands with one that was asked for. The page, the command and the
// console's worker go by the same.

/** Where an account is moved to: its product's cloud, run by the console, or a machine. */
export const AGENT_MOVES = ["cloud", "machine"] as const;
export type AgentMoveTo = (typeof AGENT_MOVES)[number];

/**
 * What has to be there before an account moves. To the cloud: the role that runs it, a sign-in of
 * its product, a place for that to work in. To a machine: a login of its own, which the command
 * there signs in with and an account made for the cloud may have none of (ADR-0393), and one
 * whose runner stands by, which only the console can say (`GET .../move`).
 */
export const MOVE_NEEDS = ["hosting", "sign_in", "place", "login", "machine"] as const;
export type MoveNeed = (typeof MOVE_NEEDS)[number];

/**
 * What stays where an account leaves: at its machine, work that was not pushed (`work`), files
 * git leaves out (`ignored`), the product's memory outside the desk (`memory`), what was added
 * to the product there, its MCP servers, skills and settings (`product`), the jobs the runner
 * runs (`jobs`), what the browser is signed in at (`browser`), the other consoles its command is
 * signed in at, of which a runner that is away asks nothing (`consoles`, ADR-0394), and secrets
 * handed to a session as variables and files, which it reads itself in the cloud (`secrets`); in
 * the cloud, what was not pushed there (`work`), the environment with what its setup installed
 * and its session of the account (`environment`), and a turn at work (`turn`); and either way the
 * conversation.
 */
export const LEFT_BEHIND = {
  machine: [
    "work",
    "ignored",
    "memory",
    "product",
    "jobs",
    "browser",
    "consoles",
    "secrets",
    "conversation",
  ],
  cloud: ["work", "environment", "turn", "conversation"],
} as const;
export type LeftBehind = (typeof LEFT_BEHIND)[AgentMoveTo][number];

/**
 * What stays behind at one change of the settings, in the order it is said, by what of it
 * changes: where the product works, all that is there; the runner leaving a machine, its jobs;
 * and with another product the conversation. Nothing where the account works there already.
 */
export function staysBehind(
  settings: AgentSettings,
  change: { readonly runs: "hosted" | "machine"; readonly driver: string },
): readonly LeftBehind[] {
  const from = worksInCloud(settings.driver);
  const moves = from !== worksInCloud(change.driver);
  const leaves = settings.runs !== "hosted" && change.runs === "hosted";
  const others = change.driver !== (settings.driver ?? "claude");
  return (from ? (["jobs", ...LEFT_BEHIND.cloud] as const) : LEFT_BEHIND.machine).filter((what) =>
    what === "jobs" ? leaves : what === "conversation" ? others : moves,
  );
}

/** The driver of the same product at its provider, for one on a machine: the default driver where none is named. */
export const cloudDriverOf = (driver: string | undefined): HostedDriver | undefined =>
  worksInCloud(driver)
    ? driver
    : HOSTED_DRIVERS.find((name) => name === `${driver ?? "claude"}-cloud`);

/** And of the same product on a machine, for one at its provider. */
export const machineDriverOf = (driver: string | undefined): string =>
  driver === undefined ? "claude" : driver.replace(/-cloud$/, "");

type Cloud = NonNullable<AgentSettings["cloud"]>;

/**
 * The change that moves an account, all of its keys together: where its runner is, its driver,
 * and where the product works there. `cloud` is what is said of the place, beside what the
 * settings name already, but for a session, which is one product's: another's begins with none.
 * Nothing where no driver says it: the account runs a product of which the console has none at
 * its provider.
 */
export function moveChange(
  settings: AgentSettings,
  to: AgentMoveTo,
  said: { readonly driver?: string | undefined; readonly cloud?: Cloud | undefined } = {},
):
  | {
      readonly runs: "hosted" | "machine";
      readonly driver: string;
      readonly cloud?: Cloud | null | undefined;
    }
  | undefined {
  if (to === "machine") {
    // The place is kept: the account may come back to it, and no machine's driver reads it.
    return { runs: "machine", driver: said.driver ?? machineDriverOf(settings.driver) };
  }
  const driver = said.driver ?? cloudDriverOf(settings.driver);
  if (!worksInCloud(driver)) {
    return undefined;
  }
  const { session, ...named } = settings.cloud ?? {};
  // A session named for the product it moves to, before it goes there, is that product's by how it reads.
  const same =
    settings.driver === undefined ||
    cloudDriverOf(settings.driver) === driver ||
    (cloudSessionAddress(session) !== undefined && driver === "claude-cloud");
  const cloud = {
    ...named,
    ...(session === undefined || !same ? {} : { session }),
    ...said.cloud,
  };
  const says = Object.keys(cloud).length > 0;
  return {
    runs: "hosted",
    driver,
    // What the settings name is taken out where nothing of it is this product's.
    ...(says ? { cloud } : settings.cloud === undefined ? {} : { cloud: null }),
  };
}

/** One of the things a move needs, and whether it is there. */
export interface MoveNeeded {
  readonly need: MoveNeed;
  readonly ready: boolean;
}

/** What is there of what a move to a machine needs, for the login the account has. */
export const machineNeeds = (login: string): readonly MoveNeeded[] => [
  { need: "login", ready: hasLogin(login) },
];

/** What is there of what a move to the cloud needs, for the driver and the place it moves to. */
export function moveNeeds(
  to: { readonly driver: HostedDriver; readonly cloud?: Cloud | undefined },
  at: {
    readonly up: boolean;
    readonly signIns: { readonly items: readonly Pick<RestProductSignIn, "driver" | "standing">[] };
  },
): readonly MoveNeeded[] {
  return [
    { need: "hosting", ready: at.up },
    {
      need: "sign_in",
      ready: at.signIns.items.some((item) => item.driver === to.driver && item.standing === "good"),
    },
    { need: "place", ready: namesPlace(to.driver, to.cloud) },
  ];
}

// ---- A move that was asked for (ADR-0392): the account prepares it by itself, and the console
// makes the change once it said that it is ready and what it needs there is there.

/**
 * The keys of what the console tells an account of its move: what is asked of it, and called
 * off; and its first word where it works then, which no asking after it takes the place of. The
 * source of both is the console.
 */
export const MOVE_KEY = "move";
export const MOVED_KEY = "moved";
/** How many things an account says of its move, and how long each may be. */
export const MAX_MOVE_LINES = 20;
export const MAX_MOVE_LINE_LENGTH = 500;
/** How many more its command adds of what it brought and of what stays, by what it found itself. */
const MOVE_LINES_ADDED = 4;

/**
 * How a move that was asked for stands: the account prepares it (`preparing`), it needs a hand
 * with something (`help`), it is ready and goes as soon as its place is there (`ready`), or it
 * works there by now (`moved`).
 */
export const AGENT_MOVE_STANDS = ["preparing", "help", "ready", "moved"] as const;
export type AgentMoveStands = (typeof AGENT_MOVE_STANDS)[number];

const instant = z.iso.datetime();
const line = z
  .string()
  .check(
    z.superRefine(takenTrimmed("line", MAX_MOVE_LINE_LENGTH)),
    z.trim(),
    z.minLength(1),
    z.maxLength(MAX_MOVE_LINE_LENGTH),
  );
const needed = z.array(line).check(z.maxLength(MAX_MOVE_LINES));
const carried = z.array(line).check(z.maxLength(MAX_MOVE_LINES + MOVE_LINES_ADDED));
const driverName = z.string().check(z.regex(/^[a-z][a-z0-9-]{0,39}$/));

/** `PUT /api/v1/agents/<handle>/move`: a supervisor asks the account to get ready and to move; asked again it looks anew. */
export const restAgentMoveInputSchema = z.object({
  to: z.enum(AGENT_MOVES),
  /** The product's driver there; the same product's where left out. */
  driver: z.optional(driverName),
});
export type RestAgentMoveInput = z.infer<typeof restAgentMoveInputSchema>;

/**
 * `PUT /api/v1/agents/me/move/prepared`: what the account says of it, whole: what it brought and
 * where that lies, what stays behind, and what it needs a person for. With nothing needed it is
 * ready.
 */
export const restAgentMovePreparedInputSchema = z.object({
  brought: carried,
  stays: carried,
  needs: needed,
});
export type RestAgentMovePreparedInput = z.infer<typeof restAgentMovePreparedInputSchema>;

const wordsOfIt = z.array(z.string());
export const restAgentMoveSchema = z.object({
  /** One of `AGENT_MOVES`. */
  to: z.enum(AGENT_MOVES),
  driver: z.string(),
  askedBy: restPersonSchema,
  askedAt: instant,
  /** One of `AGENT_MOVE_STANDS`; read as open words. */
  stands: z.string(),
  /**
   * When the account last said how it stands with it; `null` where it has not yet. With
   * `preparing` it had said that it is ready, worked on, and looks once more before it goes.
   */
  saidAt: z.nullable(instant),
  /** In the account's own words, a line each. */
  brought: wordsOfIt,
  stays: wordsOfIt,
  needs: wordsOfIt,
  /** What is not there yet of what it needs where it goes, of `MOVE_NEEDS`; nothing once it moved. */
  waits: z.array(z.string()),
  movedAt: z.nullable(instant),
});
export type RestAgentMove = z.infer<typeof restAgentMoveSchema>;

/** `GET /api/v1/agents/<handle>/move`, and what every change of it answers: the last move asked for, `null` where none is. */
export const restAgentMoveReadSchema = z.object({ move: z.nullable(restAgentMoveSchema) });
export type RestAgentMoveRead = z.infer<typeof restAgentMoveReadSchema>;
