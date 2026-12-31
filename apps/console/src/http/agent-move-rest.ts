// The move of an agent account between a machine and its product's cloud (ADR-0392,
// docs/specs/rest/agent-runner.md): asked for and called off by a supervisor, read by them and
// by the account, and prepared by the account, which says how it stands with it. The move itself
// is a change of the account's settings, made by the worker once all is there, or at once by
// whoever supervises the account, as any change of them is.

import {
  REST_ROUTES,
  type RestAgentMoveRead,
  restAgentMoveInputSchema,
  restAgentMovePreparedInputSchema,
} from "@skillcdn/console/api";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { Database } from "../db/client.js";
import { askMove, callOffMove, moveLacks, moveOf, sayPrepared } from "../db/queries/agent-moves.js";
import { settingsOf } from "../db/queries/agent-settings.js";
import { roleOf } from "../db/queries/hosting.js";
import type { PersonRecord } from "../db/queries/people.js";
import type { Clock } from "../ports/clock.js";
import { createAgentGuards, noHosting } from "./agent-guards.js";
import { errorBody } from "./app.js";
import type { Access } from "./auth.js";
import { problemOf } from "./problem.js";
import type { AppEnv } from "./request-context.js";
import { restPerson } from "./rest-shapes.js";

export interface AgentMoveRestDependencies {
  readonly database: Database;
  readonly access: Access;
  readonly clock: Clock;
}

const MAX_BODY_BYTES = 64 * 1024;

export function registerAgentMoveRest(
  app: Hono<AppEnv>,
  dependencies: AgentMoveRestDependencies,
): void {
  const { database, access, clock } = dependencies;
  const { reading, supervising, running } = createAgentGuards(database, access);
  const ONE = `${REST_ROUTES.agents}/:handle/move`;

  const tooLarge = bodyLimit({
    maxSize: MAX_BODY_BYTES,
    onError: (c) => c.json(errorBody("request.too_large", "The request body is too large."), 413),
  });
  /** What was sent, by its schema; or the refusal. */
  const bodyOf = async <T>(
    c: Context<AppEnv>,
    schema: {
      safeParse(
        json: unknown,
      ):
        | { success: true; data: T }
        | { success: false; error: { issues: Parameters<typeof problemOf>[0] } };
    },
  ): Promise<{ readonly data: T } | Response> => {
    let json: unknown;
    try {
      json = await c.req.json();
    } catch {
      return c.json(errorBody("request.invalid", "The request body is not readable JSON."), 400);
    }
    const parsed = schema.safeParse(json);
    return parsed.success
      ? { data: parsed.data }
      : c.json(errorBody("request.invalid", problemOf(parsed.error.issues)), 400);
  };
  const answered = async (c: Context<AppEnv>, account: PersonRecord): Promise<Response> => {
    const move = await moveOf(database, account.id);
    if (move === undefined) {
      return c.json({ move: null } satisfies RestAgentMoveRead);
    }
    const waits =
      move.movedAt !== undefined
        ? []
        : await moveLacks(database, {
            account,
            move,
            settings: (await settingsOf(database, account.id)).settings,
            now: clock.now(),
          });
    const body: RestAgentMoveRead = {
      move: {
        to: move.to,
        driver: move.driver,
        askedBy: restPerson(move.askedBy),
        askedAt: move.askedAt.toISOString(),
        stands: move.stands,
        saidAt: move.saidAt?.toISOString() ?? null,
        ...move.said,
        waits: [...waits],
        movedAt: move.movedAt?.toISOString() ?? null,
      },
    };
    return c.json(body);
  };

  app.get(ONE, async (c) => {
    const found = await reading(c);
    return found instanceof Response ? found : answered(c, found.agent);
  });

  app.put(ONE, tooLarge, async (c) => {
    const found = await supervising(c, true);
    if (found instanceof Response) {
      return found;
    }
    const read = await bodyOf(c, restAgentMoveInputSchema);
    if (read instanceof Response) {
      return read;
    }
    const { agent, caller } = found;
    const now = clock.now();
    const asked = await askMove(database, {
      account: agent,
      by: caller.person,
      agent: caller.token?.name,
      to: read.data.to,
      driver: read.data.driver,
      hosts: (await roleOf(database, agent.workspaceId, now)).up,
      now,
    });
    if (asked === "no_hosting") {
      return noHosting(c);
    }
    return asked === "asked"
      ? answered(c, agent)
      : c.json(
          errorBody(
            "request.invalid",
            asked === "there_already"
              ? "to: the account runs there already, by its settings."
              : "driver: this product works on a machine alone. Say one that works in its provider's cloud.",
          ),
          400,
        );
  });

  app.delete(ONE, async (c) => {
    const found = await supervising(c, true);
    if (found instanceof Response) {
      return found;
    }
    const { agent, caller } = found;
    await callOffMove(database, {
      account: agent,
      by: { person: caller.person, agent: caller.token?.name },
      now: clock.now(),
    });
    return answered(c, agent);
  });

  // The account's own word, by its own command.
  app.put(`${REST_ROUTES.agents}/me/move/prepared`, tooLarge, async (c) => {
    const caller = await running(c);
    if (caller instanceof Response) {
      return caller;
    }
    const read = await bodyOf(c, restAgentMovePreparedInputSchema);
    if (read instanceof Response) {
      return read;
    }
    const account = caller.person;
    const move = await moveOf(database, account.id);
    const now = clock.now();
    const kept = await settingsOf(database, account.id);
    const taken =
      move !== undefined &&
      move.movedAt === undefined &&
      (await sayPrepared(database, {
        account,
        said: read.data,
        lacks:
          (await moveLacks(database, { account, move, settings: kept.settings, now })).length > 0,
        now,
      }));
    return taken
      ? answered(c, account)
      : c.json(
          errorBody("agent.no_move", "Nobody asks the account to move now, or it moved already."),
          404,
        );
  });
}
