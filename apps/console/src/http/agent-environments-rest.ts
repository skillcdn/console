// The environments an agent account's command is signed in at (ADR-0390,
// docs/specs/runner/a-desk-away.md): made and ended by a person who supervises the account, on
// the console's own pages. A session made here is the account to whoever holds it, so no token
// makes one: a person's agent holds a token of theirs, and never another member's credential.

import {
  DEFAULT_ENVIRONMENT_DAYS,
  REST_ROUTES,
  type RestAgentEnvironment,
  type RestAgentEnvironmentMade,
  type RestAgentEnvironments,
  restAgentEnvironmentInputSchema,
} from "@skillcdn/console/api";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { hashToken, newToken } from "../auth/secrets.js";
import { COMMAND_SESSION_PREFIX } from "../auth/sessions.js";
import type { Database } from "../db/client.js";
import {
  EnvironmentError,
  type EnvironmentRecord,
  endEnvironment,
  listEnvironments,
  makeEnvironment,
} from "../db/queries/agent-environments.js";
import type { Logger } from "../logger.js";
import type { Clock } from "../ports/clock.js";
import { statusOf } from "../refusals.js";
import { createAgentGuards, ownHand } from "./agent-guards.js";
import { errorBody } from "./app.js";
import { type Access, sessionRequired } from "./auth.js";
import { problemOf } from "./problem.js";
import type { AppEnv } from "./request-context.js";
import { restPerson } from "./rest-shapes.js";

export interface AgentEnvironmentsRestDependencies {
  readonly database: Database;
  readonly access: Access;
  /** The console's own address, which the command in an environment is told; nothing where the deployment has no signing in. */
  readonly origin: string | undefined;
  readonly clock: Clock;
  readonly logger: Logger;
}

const DAY_MS = 86_400_000;
const MAX_BODY_BYTES = 4 * 1024;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const shown = (environment: EnvironmentRecord): RestAgentEnvironment => ({
  id: environment.id,
  name: environment.name,
  createdAt: environment.createdAt.toISOString(),
  expiresAt: environment.expiresAt.toISOString(),
  lastUsedAt: environment.lastUsedAt?.toISOString() ?? null,
  madeBy: restPerson(environment.madeBy),
  standing: environment.standing,
});

export function registerAgentEnvironmentsRest(
  app: Hono<AppEnv>,
  dependencies: AgentEnvironmentsRestDependencies,
): void {
  const { database, access, origin, clock, logger } = dependencies;
  const { reading, byHand } = createAgentGuards(database, access);
  const ALL = `${REST_ROUTES.agents}/:handle/environments`;
  const tooLarge = bodyLimit({
    maxSize: MAX_BODY_BYTES,
    onError: (c) => c.json(errorBody("request.too_large", "The request body is too large."), 413),
  });
  const refused = (c: Context<AppEnv>, error: unknown): Response => {
    if (error instanceof EnvironmentError) {
      return c.json(errorBody(error.code, error.message), statusOf(error.code));
    }
    throw error;
  };

  app.get(ALL, async (c) => {
    const found = await reading(c);
    if (found instanceof Response) {
      return found;
    }
    const body: RestAgentEnvironments = {
      changes: ownHand(found.caller),
      items: (await listEnvironments(database, found.agent.id, clock.now())).map(shown),
    };
    return c.json(body);
  });

  app.post(ALL, tooLarge, async (c) => {
    const found = await byHand(c);
    if (found instanceof Response) {
      return found;
    }
    const parsed = restAgentEnvironmentInputSchema.safeParse(
      await c.req.json().catch(() => undefined),
    );
    if (!parsed.success) {
      return c.json(errorBody("request.invalid", problemOf(parsed.error.issues)), 400);
    }
    if (origin === undefined) {
      return sessionRequired(c);
    }
    const { person, agent } = found;
    const now = clock.now();
    const secret = newToken(COMMAND_SESSION_PREFIX);
    let environment: EnvironmentRecord;
    try {
      environment = await makeEnvironment(database, {
        account: agent,
        name: parsed.data.name,
        tokenHash: hashToken(secret),
        expiresAt: new Date(
          now.getTime() + (parsed.data.days ?? DEFAULT_ENVIRONMENT_DAYS) * DAY_MS,
        ),
        by: person,
        now,
      });
    } catch (error) {
      return refused(c, error);
    }
    // Who made which account's; never the secret.
    logger.info(
      {
        person: person.id,
        agent: agent.id,
        environment: environment.id,
        requestId: c.get("requestId"),
      },
      "a sign-in of an agent account was made for an environment",
    );
    const body: RestAgentEnvironmentMade = { environment: shown(environment), url: origin, secret };
    c.header("cache-control", "no-store");
    return c.json(body, 201);
  });

  app.delete(`${ALL}/:id`, async (c) => {
    const found = await byHand(c);
    if (found instanceof Response) {
      return found;
    }
    const { person, agent } = found;
    const id = c.req.param("id");
    try {
      if (!UUID.test(id)) {
        throw new EnvironmentError("agent.environment_not_found");
      }
      await endEnvironment(database, { account: agent, id, by: person, now: clock.now() });
    } catch (error) {
      return refused(c, error);
    }
    logger.info(
      { person: person.id, agent: agent.id, environment: id, requestId: c.get("requestId") },
      "a sign-in of an agent account for an environment was ended",
    );
    return c.body(null, 204);
  });
}
