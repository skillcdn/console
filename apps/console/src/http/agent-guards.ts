import { isHandle, RESERVED_HANDLES } from "@skillcdn/console/api";
import type { Context } from "hono";
import { personVisibleTo, supervises } from "../auth/policy.js";
import type { Database } from "../db/client.js";
import { findAgent } from "../db/queries/agents.js";
import type { PersonRecord } from "../db/queries/people.js";
import { readWorkspaceSettings } from "../db/queries/workspaces.js";
import { errorBody } from "./app.js";
import {
  type Access,
  type AccessCaller,
  foreignOrigin,
  sessionRequired,
  signInRequired,
} from "./auth.js";
import type { AppEnv } from "./request-context.js";

// Who may ask what of an agent account's runner, its signals and its transcript (ADR-0084,
// ADR-0085, ADR-0086), decided on every request and refused when it cannot be confirmed: the
// account's own runner, the account itself, a supervisor of it.

/** Who asks about an agent account, the account, and whether they supervise it. */
export interface Seen {
  readonly caller: AccessCaller;
  readonly agent: PersonRecord;
  readonly supervised: boolean;
}

export interface AgentGuards {
  /**
   * The account's own runner asking, or the refusal: an agent account, on the session of its
   * command signed in as itself (ADR-0084), which is the runner's one credential. Neither a
   * browser nor a token the account made stands in for it.
   */
  running(c: Context<AppEnv>): Promise<AccessCaller | Response>;
  /** The account itself asking for its own: on a session of its own, a browser's or its command's. */
  own(c: Context<AppEnv>): Promise<AccessCaller | Response>;
  /**
   * The agent account `:handle` names, asked about by a member who sees it, with a session or a
   * token, and whether they supervise it; or the refusal. One they may not see is none there is.
   */
  seeing(c: Context<AppEnv>, changes: boolean): Promise<Seen | Response>;
  /**
   * The same by a supervisor of it, or the refusal: with a session or a token, or `"in a
   * browser"` on a session alone. Where an account is signed in is seen and ended as a person's
   * own sessions are, never with a token, so that one which leaks reaches nobody's sessions.
   */
  supervising(
    c: Context<AppEnv>,
    changes: boolean,
    from?: "in a browser",
  ): Promise<Seen | Response>;
  /**
   * The agent account `:handle` names, by a person who supervises it at the console's own pages;
   * or the refusal. What is a person's alone to give an account, a sign-in of theirs or one of
   * the account itself for a place it works at, no token of theirs asks for, and no agent.
   */
  byHand(
    c: Context<AppEnv>,
  ): Promise<{ readonly person: PersonRecord; readonly agent: PersonRecord } | Response>;
  /**
   * The agent account `:handle` names, read by a supervisor of it or by the account itself, as
   * `me` or by its handle, on a session of its own; or the refusal. `handle` is given by
   * whoever asks again after the handler has returned, a stream asking whether its reader
   * still reads: the framework names a path's parameters to a handler while it runs, and to
   * nothing after it.
   */
  reading(
    c: Context<AppEnv>,
    handle?: string,
  ): Promise<{ readonly caller: AccessCaller; readonly agent: PersonRecord } | Response>;
}

/**
 * Whether a person asks with their own hand: on their own session at a browser, with no token
 * and no command, and no agent account. What only such a one may do is shown to no other.
 */
export const ownHand = (caller: AccessCaller): boolean =>
  caller.token === undefined && caller.command === undefined && caller.person.kind === "person";

export const noSuchAgent = (c: Context<AppEnv>): Response =>
  c.json(errorBody("agent.not_found", "The agent account was not found."), 404);

/** What only an agent account asks, for itself: a member of another console that is one at its own (ADR-0394) reads what its command lacks. */
const noAgentHere = (c: Context<AppEnv>): Response =>
  c.json(
    errorBody(
      "agent.not_found",
      "Only an agent account asks this, for itself, and here you are none. Where you are one at another console, say that one: --url <its address>.",
    ),
    404,
  );

/** What an account sent to run at a console that runs none is refused with: it would run nowhere. */
export const noHosting = (c: Context<AppEnv>): Response =>
  c.json(
    errorBody(
      "agent.no_hosting",
      "This console runs no agent account itself: its operator starts the role that does. The account runs on a machine.",
    ),
    409,
  );

export function createAgentGuards(database: Database, access: Access): AgentGuards {
  const ownCommand = (c: Context<AppEnv>, message: string): Response =>
    c.json(errorBody("agent.own_command", message), 403);
  const notSupervised = (c: Context<AppEnv>): Response =>
    c.json(errorBody("auth.forbidden", "Only a supervisor of the agent account may do this."), 403);

  const found = async (
    c: Context<AppEnv>,
    caller: AccessCaller,
    handle = c.req.param("handle") ?? "",
  ) => {
    if (!isHandle(handle) || RESERVED_HANDLES.includes(handle)) {
      return undefined;
    }
    const settings = await readWorkspaceSettings(database, caller.person.workspaceId);
    return findAgent(database, caller.person.workspaceId, handle, {
      visible: personVisibleTo(caller.person, settings),
      supervises: supervises(caller.person),
    });
  };

  const own: AgentGuards["own"] = async (c) => {
    const caller = await access.caller(c);
    if (caller === undefined) {
      return signInRequired(c);
    }
    if (caller.person.kind !== "agent") {
      return noAgentHere(c);
    }
    if (caller.token !== undefined) {
      return ownCommand(
        c,
        "This is the account's own: asked by the account itself, signed in, not with a token it made.",
      );
    }
    return caller;
  };

  const seeing: AgentGuards["seeing"] = async (c, changes) => {
    if (changes && !access.presentsToken(c) && !access.fromOwnPages(c)) {
      return foreignOrigin(c);
    }
    const caller = await access.caller(c);
    if (caller === undefined) {
      return signInRequired(c);
    }
    const agent = await found(c, caller);
    return agent === undefined
      ? noSuchAgent(c)
      : { caller, agent: agent.person, supervised: agent.supervised };
  };

  const supervising: AgentGuards["supervising"] = async (c, changes, from) => {
    if (from === "in a browser" && access.presentsToken(c)) {
      return sessionRequired(c);
    }
    const seen = await seeing(c, changes);
    return seen instanceof Response || seen.supervised ? seen : notSupervised(c);
  };

  return {
    own,
    seeing,
    supervising,

    async byHand(c) {
      const asked = await supervising(c, true);
      if (asked instanceof Response) {
        return asked;
      }
      const { caller, agent } = asked;
      if (caller.token !== undefined || caller.command !== undefined || !access.fromOwnPages(c)) {
        return sessionRequired(c);
      }
      return caller.person.kind === "person"
        ? { person: caller.person, agent }
        : c.json(
            errorBody("auth.forbidden", "Only a person who supervises the account may do this."),
            403,
          );
    },

    async running(c) {
      const caller = await access.caller(c);
      if (caller === undefined) {
        return signInRequired(c);
      }
      if (caller.person.kind !== "agent") {
        return noSuchAgent(c);
      }
      if (caller.command === undefined) {
        return ownCommand(
          c,
          "This is the runner's: asked by the command signed in as the account itself.",
        );
      }
      return caller;
    },

    async reading(c, handle = c.req.param("handle")) {
      if (handle === "me") {
        const caller = await own(c);
        return caller instanceof Response ? caller : { caller, agent: caller.person };
      }
      const caller = await access.caller(c);
      if (caller === undefined) {
        return signInRequired(c);
      }
      const agent = await found(c, caller, handle);
      if (agent === undefined) {
        return noSuchAgent(c);
      }
      // The account reads its own by its handle too, signed in as itself.
      const itself = agent.person.id === caller.person.id && caller.token === undefined;
      return agent.supervised || itself ? { caller, agent: agent.person } : notSupervised(c);
    },
  };
}
