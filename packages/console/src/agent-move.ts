import { HOSTED_DRIVERS, type HostedDriver, namesPlace, worksInCloud } from "./agent-hosting.js";
import type { AgentSettings } from "./agent-settings.js";
import type { RestProductSignIn } from "./product-sign-in.js";

// An agent account moved between a machine and its product's cloud (ADR-0392,
// docs/specs/runner/at-the-console.md): which settings say it, all of them in one change, what is
// needed first, and what stays behind. The page and the command go by the same lists.

/** Where an account is moved to: its product's cloud, run by the console, or a machine. */
export const AGENT_MOVES = ["cloud", "machine"] as const;
export type AgentMoveTo = (typeof AGENT_MOVES)[number];

/** What has to be there before an account moves to the cloud: the role that runs it, a sign-in of its product, a place for that to work in. */
export const MOVE_NEEDS = ["hosting", "sign_in", "place"] as const;
export type MoveNeed = (typeof MOVE_NEEDS)[number];

/**
 * What stays where an account leaves: at its machine, work that was not pushed (`work`), files
 * git leaves out (`ignored`), the product's memory outside the desk (`memory`), the jobs the
 * runner runs (`jobs`), what the browser is signed in at (`browser`), and secrets handed to a
 * session as variables and files, which it reads itself in the cloud (`secrets`); in the cloud, what was not
 * pushed there (`work`), the environment with what its setup installed and its session of the
 * account (`environment`), and a turn at work (`turn`); and either way the conversation.
 */
export const LEFT_BEHIND = {
  machine: ["work", "ignored", "memory", "jobs", "browser", "secrets", "conversation"],
  cloud: ["work", "environment", "turn", "conversation"],
} as const;
export type LeftBehind = (typeof LEFT_BEHIND)[AgentMoveTo][number];
/** What stays behind as an account moves there, in the order it is said. */
export const leftBehind = (to: AgentMoveTo): readonly LeftBehind[] =>
  LEFT_BEHIND[to === "cloud" ? "machine" : "cloud"];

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
 * settings name already. Nothing where no driver says it: the account runs a product of which
 * the console has none at its provider.
 */
export function moveChange(
  settings: AgentSettings,
  to: AgentMoveTo,
  said: { readonly driver?: string | undefined; readonly cloud?: Cloud | undefined } = {},
):
  | {
      readonly runs: "hosted" | "machine";
      readonly driver: string;
      readonly cloud?: Cloud | undefined;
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
  const cloud = { ...settings.cloud, ...said.cloud };
  return { runs: "hosted", driver, ...(Object.keys(cloud).length === 0 ? {} : { cloud }) };
}

/** What is there of what a move to the cloud needs, for the driver and the place it moves to. */
export function moveNeeds(
  to: { readonly driver: HostedDriver; readonly cloud?: Cloud | undefined },
  at: {
    readonly up: boolean;
    readonly signIns: { readonly items: readonly Pick<RestProductSignIn, "driver" | "standing">[] };
  },
): readonly { readonly need: MoveNeed; readonly ready: boolean }[] {
  return [
    { need: "hosting", ready: at.up },
    {
      need: "sign_in",
      ready: at.signIns.items.some((item) => item.driver === to.driver && item.standing === "good"),
    },
    { need: "place", ready: namesPlace(to.driver, to.cloud) },
  ];
}
