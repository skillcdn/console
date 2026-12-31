// An agent account's settings (ADR-0385, docs/specs/rest/agent-runner.md): read by the account,
// its runner and its supervisors; changed by the account itself and by a supervisor, each for
// the keys that are theirs to say; and filled once from a desk's `runner.json` by the account's
// runner. Whoever asks and what they may change is decided on every request, and refused where
// it cannot be confirmed. What is sent is parsed by the package's schema and kept as names.

import {
  AGENT_SETTING_KEYS,
  type AgentSettingKey,
  maySetSetting,
  REST_ROUTES,
  type RestAgentSettings,
  restAgentSettingsInputSchema,
  restAgentSettingsMovedInputSchema,
} from "@skillcdn/console/api";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { personVisibleTo } from "../auth/policy.js";
import type { Database } from "../db/client.js";
import {
  changeSettings,
  namedForCostsOf,
  SettingsChangedError,
  type SettingsRecord,
  SettingsTooLargeError,
  settingsOf,
  takeMovedSettings,
} from "../db/queries/agent-settings.js";
import type { Actor } from "../db/queries/events.js";
import { roleOf } from "../db/queries/hosting.js";
import { nameableForCosts } from "../db/queries/who-answers.js";
import { readWorkspaceSettings } from "../db/queries/workspaces.js";
import type { Clock } from "../ports/clock.js";
import { createAgentGuards, noHosting } from "./agent-guards.js";
import { errorBody } from "./app.js";
import { type Access, type AccessCaller, foreignOrigin } from "./auth.js";
import { type Problem, problemOf } from "./problem.js";
import type { AppEnv } from "./request-context.js";
import { restPersonFound } from "./rest-shapes.js";

export interface AgentSettingsRestDependencies {
  readonly database: Database;
  readonly access: Access;
  readonly clock: Clock;
}

/** The most a request's body is: the settings are bounded far under it. */
const MAX_BODY_BYTES = 64 * 1024;

/** An account's settings as the API answers them, with who the members are that they name. */
const restSettings = async (
  database: Database,
  account: string,
  kept: SettingsRecord,
): Promise<RestAgentSettings> => ({
  settings: kept.settings,
  costMembers: (
    await namedForCostsOf(
      database,
      account,
      Array.isArray(kept.settings.costs) ? kept.settings.costs : [],
    )
  ).map(({ person, answers }) => ({ ...restPersonFound(person), answers })),
  revision: kept.revision,
  moved: kept.moved,
  updatedAt: kept.updatedAt === null ? null : kept.updatedAt.toISOString(),
  notRead: [...kept.notRead],
});

/** Who changes them: the member, and the agent they act as when with a token. */
const actorOf = (caller: AccessCaller): Actor =>
  caller.token === undefined
    ? { id: caller.person.id }
    : { id: caller.person.id, agent: caller.token.name };

export function registerAgentSettingsRest(
  app: Hono<AppEnv>,
  dependencies: AgentSettingsRestDependencies,
): void {
  const { database, access, clock } = dependencies;
  const { running, reading } = createAgentGuards(database, access);
  const ONE = `${REST_ROUTES.agents}/:handle/settings`;

  const tooLarge = bodyLimit({
    maxSize: MAX_BODY_BYTES,
    onError: (c) => c.json(errorBody("request.too_large", "The request body is too large."), 413),
  });
  const invalid = (c: Context<AppEnv>, said: string | Problem): Response =>
    c.json(errorBody("request.invalid", said), 400);
  const refused = (c: Context<AppEnv>, error: unknown): Response => {
    if (error instanceof SettingsChangedError) {
      return c.json(
        errorBody(
          "agent.settings_changed",
          "The settings were changed since they were read. Read them again, and say the change anew.",
        ),
        409,
      );
    }
    if (error instanceof SettingsTooLargeError) {
      return c.json(
        errorBody(
          "agent.settings_too_large",
          "An account's settings name a few things: these are more than they may be.",
        ),
        413,
      );
    }
    throw error;
  };

  // Read by the account, as `me` or by its handle, its runner among it, and by its supervisors.
  app.get(ONE, async (c) => {
    const found = await reading(c);
    return found instanceof Response
      ? found
      : c.json(
          await restSettings(database, found.agent.id, await settingsOf(database, found.agent.id)),
        );
  });

  // Changed by the account itself, on a session of its own, and by a supervisor of it, on a
  // session from the console's own pages or with a token. Whose word a key is (ADR-0385) is
  // decided here: which secrets a session is handed is the account's alone, what bounds cost
  // and where the account runs its supervisors' alone, and a request that names one key it may
  // not change is refused whole.
  app.patch(ONE, tooLarge, async (c) => {
    if (!access.presentsToken(c) && !access.fromOwnPages(c)) {
      return foreignOrigin(c);
    }
    const found = await reading(c);
    if (found instanceof Response) {
      return found;
    }
    let json: unknown;
    try {
      json = await c.req.json();
    } catch {
      return invalid(c, "The request body is not readable JSON.");
    }
    const parsed = restAgentSettingsInputSchema.safeParse(json);
    if (!parsed.success) {
      return invalid(c, problemOf(parsed.error.issues));
    }
    const who = found.agent.id === found.caller.person.id ? "account" : "supervisor";
    const named = AGENT_SETTING_KEYS.filter(
      (key: AgentSettingKey) => parsed.data.settings[key] !== undefined,
    );
    const notTheirs = named.filter((key) => !maySetSetting(who, key));
    if (notTheirs.length > 0) {
      return who === "account"
        ? c.json(
            errorBody(
              "agent.setting_supervised",
              `What bounds cost and where the account runs (${notTheirs.join(", ")}) is for a supervisor of the account to say.`,
            ),
            403,
          )
        : c.json(
            errorBody(
              "agent.setting_own",
              `Which secrets a session is handed (${notTheirs.join(", ")}) is the account's own to say.`,
            ),
            403,
          );
    }
    // Members who are in and whom whoever names them sees, since the answer says who each is, and
    // never the account itself nor whoever reports to it, whom it tells what to do: it decides
    // nothing of its own that way. One named before of whom that is not so any more is no reason
    // to refuse who is named beside them, and counts for nothing.
    const { costs } = parsed.data.settings;
    if (Array.isArray(costs)) {
      const before = (await settingsOf(database, found.agent.id)).settings.costs;
      const added = costs.filter((id) => before?.includes(id) !== true);
      const { person } = found.caller;
      const visible = personVisibleTo(
        person,
        await readWorkspaceSettings(database, person.workspaceId),
      );
      const may = await nameableForCosts(database, found.agent, added, visible);
      if (added.some((id) => !may.has(id))) {
        return invalid(
          c,
          "costs: names members of the workspace who are in and whom you see, other than the account and whoever reports to it",
        );
      }
    }
    // Offered nowhere where the deployment runs no account itself, and refused here: an account
    // sent there would run nowhere. One that is there stays, whatever else is said of it.
    if (
      parsed.data.settings.runs === "hosted" &&
      !(await roleOf(database, found.agent.workspaceId, clock.now())).up &&
      (await settingsOf(database, found.agent.id)).settings.runs !== "hosted"
    ) {
      return noHosting(c);
    }
    try {
      const kept = await changeSettings(database, {
        account: found.agent,
        actor: actorOf(found.caller),
        change: parsed.data.settings,
        revision: parsed.data.revision,
        notRead: parsed.data.notRead,
        now: clock.now(),
      });
      return c.json(await restSettings(database, found.agent.id, kept));
    } catch (error) {
      return refused(c, error);
    }
  });

  // What a desk's `runner.json` said of them, handed over by the account's runner once: it
  // fills what the console holds no word of, and from then on no desk's file is taken.
  app.post(`${REST_ROUTES.agents}/me/settings/moved`, tooLarge, async (c) => {
    const caller = await running(c);
    if (caller instanceof Response) {
      return caller;
    }
    let json: unknown;
    try {
      json = await c.req.json();
    } catch {
      return invalid(c, "The request body is not readable JSON.");
    }
    const parsed = restAgentSettingsMovedInputSchema.safeParse(json);
    if (!parsed.success) {
      return invalid(c, problemOf(parsed.error.issues));
    }
    try {
      const kept = await takeMovedSettings(database, {
        account: caller.person,
        file: parsed.data.settings,
        now: clock.now(),
      });
      return c.json(await restSettings(database, caller.person.id, kept));
    } catch (error) {
      return refused(c, error);
    }
  });
}
