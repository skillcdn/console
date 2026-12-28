import * as z from "zod/mini";

// An agent account that runs at the console (ADR-0380, docs/specs/runner/at-the-console.md): its
// runner is a role of the deployment's own, on no machine of anybody's, and its product works at
// its provider. Here are the words the console says of it.

/**
 * Why an account that is to run at the console does not, in one word: its product works on a
 * machine (`driver`); its runner on a machine still says that it runs (`machine`); no sign-in of
 * its product is linked, or the one that was is out (`sign_in`); the role has nowhere to keep the
 * product's command (`volume`), could not fetch it (`network`), runs on a system the product
 * ships no command for (`platform`), or holds one that is not what was fetched (`changed`); more
 * accounts are at work than the role runs at once (`room`); or it could not be begun, and is
 * tried again (`start`).
 */
export const HOSTED_WAITS = [
  "driver",
  "machine",
  "sign_in",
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

/**
 * What a runner at the console says in the place of a machine: a system no machine calls itself
 * by, so that whoever reads the heartbeat tells the two apart.
 */
export const HOSTED_MACHINE = { name: "console", os: "hosted", user: "runner" } as const;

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
 * `GET /api/v1/workspace/hosting`, for an administrator: whether the role that runs accounts at the console
 * is there, when it last said so and at which version, how many accounts are to run there, and
 * how many of them wait for something.
 */
export const restHostingSchema = z.object({
  up: z.boolean(),
  heardAt: moment,
  version: z.nullable(z.string()),
  accounts: z.int().check(z.nonnegative()),
  waiting: z.int().check(z.nonnegative()),
});
export type RestHosting = z.infer<typeof restHostingSchema>;
