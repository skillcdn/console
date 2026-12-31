// What the console says of the accounts it runs itself (ADR-0380, docs/specs/runner/at-the-console.md):
// of one account, to its supervisors and to itself, and of all of them, in numbers alone, to
// whoever configures the workspace. Where an account runs is a setting of it, and what the role
// does it writes itself: what is written here is what the runner of a machine leaves to the
// console's own as the account moves there (ADR-0392), by the account's own command alone.

import {
  REST_ROUTES,
  type RestAgentHosting,
  type RestHosting,
  type RestRunnerLeave,
  type RestRunnerLeft,
  restRunnerLeftInputSchema,
  runnerLeftStateOf,
} from "@skillcdn/console/api";
import { keptBySourceOf, runnerStateOf, withLeftBehind } from "@skillcdn/console/runner";
import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { configuresWorkspace } from "../auth/policy.js";
import type { Database } from "../db/client.js";
import { settingsOf } from "../db/queries/agent-settings.js";
import {
  countHosted,
  hostedOf,
  roleOf,
  runnerLeft,
  takeRunnerLeft,
} from "../db/queries/hosting.js";
import type { Clock } from "../ports/clock.js";
import { createAgentGuards } from "./agent-guards.js";
import { errorBody } from "./app.js";
import { type Access, administratorRequired, signInRequired } from "./auth.js";
import type { AppEnv } from "./request-context.js";

export interface AgentHostingRestDependencies {
  readonly database: Database;
  readonly access: Access;
  readonly clock: Clock;
}

/** The most of what a runner leaves: its numbers are few, and what a wake source keeps of a messenger's is bounded by names. */
const MAX_LEFT_BYTES = 2 * 1024 * 1024;

export function registerAgentHostingRest(
  app: Hono<AppEnv>,
  dependencies: AgentHostingRestDependencies,
): void {
  const { database, access, clock } = dependencies;
  const { reading, running } = createAgentGuards(database, access);
  const LEFT = `${REST_ROUTES.agents}/me/runner/left`;

  app.get(LEFT, async (c) => {
    const caller = await running(c);
    if (caller instanceof Response) {
      return caller;
    }
    const { held, state, kept, behind } = await runnerLeft(database, {
      personId: caller.person.id,
      workspaceId: caller.person.workspaceId,
      now: clock.now(),
    });
    // What a machine left beside it that the console's own did not come to take is part of it.
    const whole =
      behind?.left === undefined
        ? state
        : withLeftBehind(
            runnerStateOf(state === undefined ? undefined : JSON.stringify(state)),
            behind.left,
            behind.after,
          );
    const body: RestRunnerLeft = {
      held,
      state: runnerLeftStateOf(whole === undefined ? null : JSON.parse(JSON.stringify(whole))),
      // As a machine's file of it is read: no more names of a source than one keeps.
      kept: Object.fromEntries(
        Object.entries(kept).map(([source, pairs]) => [
          source,
          (keptBySourceOf(JSON.stringify(pairs)) ?? []).map(([name, value]): [string, string] => [
            name,
            value,
          ]),
        ]),
      ),
      behind:
        behind === undefined || behind.left !== undefined
          ? null
          : { machine: behind.machine, after: behind.after },
    };
    return c.json(body);
  });

  app.put(
    LEFT,
    bodyLimit({
      maxSize: MAX_LEFT_BYTES,
      onError: (c) => c.json(errorBody("request.too_large", "The request body is too large."), 413),
    }),
    async (c) => {
      const caller = await running(c);
      if (caller instanceof Response) {
        return caller;
      }
      let json: unknown;
      try {
        json = await c.req.json();
      } catch {
        return c.json(errorBody("request.invalid", "The request body is not readable JSON."), 400);
      }
      const parsed = restRunnerLeftInputSchema.safeParse(json);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        return c.json(
          errorBody(
            "request.invalid",
            `${issue?.path?.join(".") || "the body"}: ${issue?.message ?? "does not read"}`,
          ),
          400,
        );
      }
      const body: RestRunnerLeave = {
        taken: await takeRunnerLeft(database, {
          ...parsed.data,
          personId: caller.person.id,
          now: clock.now(),
        }),
      };
      return c.json(body);
    },
  );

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
      // What a role that is gone wrote says nothing of now.
      queuedAt: here && role.up ? (hosted.queuedAt?.toISOString() ?? null) : null,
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
