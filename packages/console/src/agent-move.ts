import { HOSTED_DRIVERS, type HostedDriver, namesPlace, worksInCloud } from "./agent-hosting.js";
import type { AgentSettings } from "./agent-settings.js";
import type { RestProductSignIn } from "./product-sign-in.js";
import { hasLogin } from "./schemas.js";

// An agent account moved between a machine and its product's cloud (ADR-0392,
// docs/specs/runner/at-the-console.md): which settings say it, all of them in one change, what is
// needed first, and what stays behind. The page and the command go by the same lists.

/** Where an account is moved to: its product's cloud, run by the console, or a machine. */
export const AGENT_MOVES = ["cloud", "machine"] as const;
export type AgentMoveTo = (typeof AGENT_MOVES)[number];

/**
 * What has to be there before an account moves. To the cloud: the role that runs it, a sign-in of
 * its product, a place for that to work in. To a machine: a login of its own, which the command
 * there signs in with and an account made for the cloud may have none of (ADR-0393).
 */
export const MOVE_NEEDS = ["hosting", "sign_in", "place", "login"] as const;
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
  const same = settings.driver === undefined || cloudDriverOf(settings.driver) === driver;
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
