import * as z from "zod/mini";

// An agent account that runs at the console (ADR-0380, docs/specs/runner/at-the-console.md): its
// runner is a role of the deployment's own, on no machine of anybody's, and its product works at
// its provider. Here are the words the console says of it.

/**
 * Why an account that is to run at the console does not, in one word: its product works on a
 * machine (`driver`); its runner on a machine still says that it runs (`machine`); no sign-in of
 * its product is linked, or the one that was is out (`sign_in`); its product works in a session
 * a person made, and its settings name none (`session`); the role has nowhere to keep the
 * product's command (`volume`), could not fetch it (`network`), runs on a system the product
 * ships no command for (`platform`), or holds one that is not what was fetched (`changed`); more
 * accounts are at work than the role runs at once (`room`); or it could not be begun, and is
 * tried again (`start`).
 */
export const HOSTED_WAITS = [
  "driver",
  "machine",
  "sign_in",
  "session",
  "volume",
  "network",
  "platform",
  "changed",
  "room",
  "start",
] as const;
export type HostedWait = (typeof HOSTED_WAITS)[number];

/** The drivers whose product works at its provider, which are those an account at the console runs with. */
export const HOSTED_DRIVERS = ["codex-cloud", "claude-cloud"] as const;
export type HostedDriver = (typeof HOSTED_DRIVERS)[number];

/** Whether a driver's product works in a session a person made at its page, so that nothing begins until the settings name one (`cloud.session`). */
export const needsCloudSession = (driver: string | undefined): boolean => driver === "claude-cloud";

/** Whether a driver's product works at its provider, and on no machine a runner is on. */
export const worksInCloud = (driver: string | undefined): driver is HostedDriver =>
  driver !== undefined && (HOSTED_DRIVERS as readonly string[]).includes(driver);

/**
 * What a runner at the console says in the place of a machine: a system no machine calls itself
 * by, so that whoever reads the heartbeat tells the two apart.
 */
export const HOSTED_MACHINE = { name: "console", os: "hosted", user: "runner" } as const;

/** Where an agent account works: on the machine its runner is on, or in its product's cloud. */
export const AGENT_WORKPLACES = ["machine", "cloud"] as const;
/** Where its runner is: on a machine somebody keeps, or at the console. */
export const AGENT_RUNNER_PLACES = ["machine", "console"] as const;

/**
 * Where an agent account works and where its runner is (ADR-0391), as its settings and what its
 * runner last said tell it; and the address of the conversation at its product's page, where
 * one is known: `null` where none is, which is no word that there is no conversation.
 */
export const restAgentPlaceSchema = z.object({
  works: z.enum(AGENT_WORKPLACES),
  runner: z.enum(AGENT_RUNNER_PLACES),
  session: z.nullable(z.string()),
});
export type RestAgentPlace = z.infer<typeof restAgentPlaceSchema>;

const moment = z.nullable(z.iso.datetime());

/**
 * `GET /api/v1/agents/<handle>/hosting`: whether the console runs accounts itself (`up`), and of
 * this one, whether it is to run there by its settings (`hosted`), why it does not where it does
 * not (`waits`, of `HOSTED_WAITS`), and since when it rests: let go of with nothing to do, and
 * begun again as soon as something waits for it.
 */
export const restAgentHostingSchema = z.object({
  up: z.boolean(),
  hosted: z.boolean(),
  waits: z.nullable(z.string()),
  restingAt: moment,
});
export type RestAgentHosting = z.infer<typeof restAgentHostingSchema>;

/**
 * `GET /api/v1/workspace/hosting`, for an administrator: whether the role that runs accounts at
 * the console is there, since when it has been without a gap (`null` where it is not, and where
 * that was not kept), when it last said so and at which version, how many accounts are to run
 * there, and how many of them wait for something.
 */
export const restHostingSchema = z.object({
  up: z.boolean(),
  since: z.optional(moment),
  heardAt: moment,
  version: z.nullable(z.string()),
  accounts: z.int().check(z.nonnegative()),
  waiting: z.int().check(z.nonnegative()),
});
export type RestHosting = z.infer<typeof restHostingSchema>;
