// What the console says of the accounts it runs itself (ADR-0380, docs/specs/runner/at-the-console.md):
// of one account, to its supervisors and to itself, and of all of them, in numbers alone, to
// whoever configures the workspace. Read here, and changed nowhere: where an account runs is a
// setting of it, and what the role does it writes itself.

import { REST_ROUTES, type RestAgentHosting, type RestHosting } from "@skillcdn/console/api";
import type { Hono } from "hono";
import { configuresWorkspace } from "../auth/policy.js";
import type { Database } from "../db/client.js";
import { settingsOf } from "../db/queries/agent-settings.js";
import { countHosted, hostedOf, roleOf } from "../db/queries/hosting.js";
import type { Clock } from "../ports/clock.js";
import { createAgentGuards } from "./agent-guards.js";
import { type Access, administratorRequired, signInRequired } from "./auth.js";
import type { AppEnv } from "./request-context.js";

export interface AgentHostingRestDependencies {
  readonly database: Database;
  readonly access: Access;
  readonly clock: Clock;
}

export function registerAgentHostingRest(
  app: Hono<AppEnv>,
  dependencies: AgentHostingRestDependencies,
): void {
  const { database, access, clock } = dependencies;
  const { reading } = createAgentGuards(database, access);

  app.get(`${REST_ROUTES.agents}/:handle/hosting`, async (c) => {
    const found = await reading(c);
    if (found instanceof Response) {
      return found;
    }
    const { agent } = found;
    const [role, kept, hosted] = await Promise.all([
      roleOf(database, agent.workspaceId, clock.now()),
      settingsOf(database, agent.id),
      hostedOf(database, agent.id),
    ]);
    const here = kept.settings.runs === "hosted";
    const body: RestAgentHosting = {
      up: role.up,
      hosted: here,
      waits: here ? (hosted.waits ?? null) : null,
      restingAt: here ? (hosted.restingAt?.toISOString() ?? null) : null,
    };
    return c.json(body);
  });

  app.get(REST_ROUTES.workspaceHosting, async (c) => {
    const caller = await access.caller(c);
    if (caller === undefined) {
      return signInRequired(c);
    }
    if (!configuresWorkspace(caller.person)) {
      return administratorRequired(c);
    }
    const [role, counted] = await Promise.all([
      roleOf(database, caller.person.workspaceId, clock.now()),
      countHosted(database),
    ]);
    const body: RestHosting = {
      up: role.up,
      since: role.since?.toISOString() ?? null,
      heardAt: role.heardAt?.toISOString() ?? null,
      version: role.version ?? null,
      ...counted,
    };
    return c.json(body);
  });
}
