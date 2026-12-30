import * as z from "zod/mini";
import { MAX_TOKEN_NAME_LENGTH } from "./limits.js";
import { restPersonSchema } from "./schemas.js";
import { takenTrimmed } from "./text.js";

// The environment an agent's product works in, away from every machine of a person's
// (docs/specs/runner/a-desk-away.md): the `console` command there is signed in as the account
// by a session made for that environment (ADR-0390), which a person who supervises the account
// makes on its page and puts there once. Here is what the console says of one, which is never
// the session's secret after it was made.

/** For how many days an environment's sign-in is good where nobody says, and at the most. */
export const DEFAULT_ENVIRONMENT_DAYS = 90;
export const MAX_ENVIRONMENT_DAYS = 365;

/** How many an account has at a time: one for each place its product works in, and not one for each run. */
export const MAX_ENVIRONMENTS = 20;

const instant = z.iso.datetime();

/**
 * How an environment's sign-in stands: it is good (`good`), or whoever made it does not supervise
 * the account any more, so that it lets nobody in (`left`).
 */
export const ENVIRONMENT_STANDINGS = ["good", "left"] as const;
export type EnvironmentStanding = (typeof ENVIRONMENT_STANDINGS)[number];

/** An environment the account's command is signed in at. */
export const restAgentEnvironmentSchema = z.object({
  id: z.uuid(),
  /** What the person called it; the runs the command there begins are marked with it. */
  name: z.string(),
  createdAt: instant,
  /** When its sign-in ends, whether or not it is used. */
  expiresAt: instant,
  /** When it was last used, to the hour; `null` where it never was. */
  lastUsedAt: z.nullable(instant),
  /** Whoever made it, and was shown its secret. */
  madeBy: restPersonSchema,
  /** One of `ENVIRONMENT_STANDINGS`; read as open words. */
  standing: z.string(),
});
export type RestAgentEnvironment = z.infer<typeof restAgentEnvironmentSchema>;

/** `GET /api/v1/agents/<handle>/environments`: those that were not ended and whose day has not passed, the newest first. */
export const restAgentEnvironmentsSchema = z.object({
  /** Whether the reader may make one and end one: a person who supervises the account, with their own hand. A token, a command and an agent account read alone. */
  changes: z.boolean(),
  items: z.array(restAgentEnvironmentSchema),
});
export type RestAgentEnvironments = z.infer<typeof restAgentEnvironmentsSchema>;

/** What `POST /api/v1/agents/<handle>/environments` is sent: what it is called, and for how many days it is good. */
export const restAgentEnvironmentInputSchema = z.object({
  name: z.string().check(
    // It stands beside what the account did, on pages and in what the command prints (ADR-0358).
    z.superRefine(takenTrimmed("line", MAX_TOKEN_NAME_LENGTH)),
    z.trim(),
    z.minLength(1),
    z.maxLength(MAX_TOKEN_NAME_LENGTH),
  ),
  /** Left out: `DEFAULT_ENVIRONMENT_DAYS`. */
  days: z.optional(z.int().check(z.gte(1), z.lte(MAX_ENVIRONMENT_DAYS))),
});
export type RestAgentEnvironmentInput = z.infer<typeof restAgentEnvironmentInputSchema>;

/** What it answers, this once: the environment, and the pair of variables the command there reads. */
export const restAgentEnvironmentMadeSchema = z.object({
  environment: restAgentEnvironmentSchema,
  /** `CONSOLE_URL`: the address of this console. */
  url: z.string(),
  /** `CONSOLE_TOKEN`: whoever holds it is the account. The server keeps its hash, and never shows it again. */
  secret: z.string(),
});
export type RestAgentEnvironmentMade = z.infer<typeof restAgentEnvironmentMadeSchema>;
