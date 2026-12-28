import { randomBytes, randomUUID } from "node:crypto";
import { AUTH_ROUTES, isProviderKey, PROVIDER_KEYS } from "@skillcdn/console/api";
import { type Context, Hono } from "hono";
import * as z from "zod";
import { identityProvidersOf } from "../adapters/identity-providers.js";
import { systemClock } from "../adapters/system-clock.js";
import { readCookie } from "../auth/cookies.js";
import { LOGIN_TTL_MS, pendingCookie } from "../auth/login.js";
import { createSecrets, openJson, pkceChallenge, sameSecret, sealJson } from "../auth/secrets.js";
import {
  CHALLENGE_PARAM,
  CHALLENGE_SHAPE,
  type FrontDoorSignIn,
  TICKET_ERROR_PARAM,
  TICKET_PARAM,
  WORKSPACE_PARAM,
} from "../auth/ticket-login.js";
import type { WorkspacesConfig } from "../config/config.js";
import type { WorkspaceRow } from "../db/control/workspaces.js";
import { createClientAddressResolver } from "../http/client-address.js";
import { errorBody } from "../http/error-body.js";
import { Protection, protecting } from "../http/protection.js";
import { type AppEnv, requestContext } from "../http/request-context.js";
import type { Logger } from "../logger.js";
import type { Clock } from "../ports/clock.js";
import {
  type IdentityProvider,
  type ProviderAccount,
  ProviderError,
} from "../ports/identity-provider.js";
import type { ApiUnit } from "../roles/api.js";
import { APP_NAME, APP_VERSION } from "../version.js";
import { workspaceOriginOf } from "./host.js";
import type { WorkspaceRegistry } from "./registry.js";
import { openSignInTicket, sealSignInTicket } from "./tickets.js";

// The front door of a deployment that holds several workspaces (ADR-0362): the origin of
// PUBLIC_URL, which is the one address an identity provider knows to send people back to. A
// workspace sends a browser here to sign in; the front door runs the provider's flow, asks the
// provider who the person is, drops the provider's credential, and sends the browser back to
// that workspace with a ticket that says who it was. It remembers nobody and decides nothing:
// who is in a workspace is the workspace's to say, once it has read the ticket.
//
// It holds no database. A request costs it one look in the process's memory at most, for a
// workspace named as one is, and what a stranger sends is refused by its shape or by its seal
// before anything is asked: only for an answer whose state this browser's own cookie holds is
// the workspace's unit entered and the provider asked, and a ticket's row is written there only
// once the provider said who signed in.

const WORKSPACE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const pendingSchema = z.object({
  provider: z.enum(PROVIDER_KEYS),
  state: z.string().min(1),
  verifier: z.string().min(1),
  /** The workspace the sign-in is for, by its id, and the challenge its browser was sent with. */
  workspace: z.string().regex(WORKSPACE_ID),
  challenge: z.string().regex(CHALLENGE_SHAPE),
});

/** A workspace's unit as a sign-in holds it: to have a ticket's row written there, and for nothing else. */
export interface HeldWorkspace {
  readonly unit: Pick<ApiUnit, "issueSignInTicket">;
  leave(): void;
}

export interface FrontDoorOptions {
  readonly config: WorkspacesConfig;
  /** The workspaces, as the process has them in memory: a sign-in waits on no database. */
  readonly registry: Pick<WorkspaceRegistry, "byId">;
  /**
   * Lets a sign-in into the unit of the workspace it is for, as that workspace's own requests
   * are let in: the front door holds no database of its own, and has a ticket's row written by
   * whoever holds the workspace's. A ticket is good by that row and not by its seal, so that the
   * deployment's secret alone signs nobody in. Asked for once an answer is this browser's own and
   * before the provider is asked anything, and left once the browser is answered: a process told
   * to stop in between lets nothing more in, and finishes what it holds. Where it rejects, the
   * provider is not asked and no ticket is handed out.
   */
  readonly enter: (workspace: string) => Promise<HeldWorkspace>;
  readonly logger: Logger;
  /** The identity providers, in place of the ones the configuration names; for tests. */
  readonly providers?: readonly IdentityProvider[] | undefined;
  readonly clock?: Clock | undefined;
}

export interface FrontDoor {
  /** Answers a request that came to the front door's origin. */
  readonly fetch: Hono<AppEnv>["fetch"];
  /**
   * What the unit of one workspace signs people in with: where the front door is, the providers
   * it has, and the reading of the tickets sealed for that workspace and for no other.
   */
  signInFor(workspace: string): FrontDoorSignIn;
}

export function createFrontDoor(options: FrontDoorOptions): FrontDoor {
  const { config, registry, logger } = options;
  const clock = options.clock ?? systemClock;
  const origin = config.auth.publicUrl;
  /** Where a workspace answers: what its own unit takes for its origin, read by the same words. */
  const originOf = (workspace: WorkspaceRow): string => workspaceOriginOf(origin, workspace.host);
  // The deployment's own sealer: what a workspace's unit is handed of it is the reading of its
  // own tickets, and no more.
  const secrets = createSecrets(config.auth.secret, config.auth.previousSecret);
  const providers = new Map(
    (options.providers ?? identityProvidersOf(config.auth, `${APP_NAME}/${APP_VERSION}`)).map(
      (provider) => [provider.key, provider],
    ),
  );
  const offered = [...providers.values()].map(({ key, label }) => ({ key, label }));
  const cookie = pendingCookie(origin.startsWith("https://"));

  const app = new Hono<AppEnv>();
  app.use(
    requestContext({
      logger,
      addresses: createClientAddressResolver({
        trustedProxies: config.http.trustedProxies,
        header: config.http.clientIpHeader,
      }),
      requestIdHeader: config.http.requestIdHeader,
      placeHeaders: config.http.clientPlaceHeaders,
      accessLog: config.http.accessLog,
      newRequestId: randomUUID,
      now: () => performance.now(),
    }),
  );
  // Everybody here is still a stranger, and counted by the address they ask from where the
  // deployment's `default` set names `protect` (ADR-0366): the front door is no workspace's, so
  // no workspace's own set says what is let through at it.
  const { protect } = config.limits;
  if (protect !== undefined) {
    app.use(protecting(new Protection({ protect, clock, logger }), undefined));
  }

  const providerOf = (c: Context<AppEnv>): IdentityProvider | undefined => {
    const key = c.req.param("provider");
    return key !== undefined && isProviderKey(key) ? providers.get(key) : undefined;
  };
  const redirectUri = (provider: IdentityProvider): string =>
    `${origin}${AUTH_ROUTES.callback(provider.key)}`;
  /**
   * A workspace people may sign in to now: one the registry has as `active`, or as `suspended`.
   * A suspended workspace is read and taken away by its people and takes no change (ADR-0361);
   * a session ends, so one nobody could sign in to would keep its board from them. Who of them
   * is let in is the workspace's to say, as ever: a suspended one takes nobody new. A
   * workspace's host is never the deployment's own, and one that names it is sent nobody: what
   * answers there is the front door, which reads no ticket.
   */
  const servedOf = (id: string | undefined): WorkspaceRow | undefined => {
    const workspace = id !== undefined && WORKSPACE_ID.test(id) ? registry.byId(id) : undefined;
    return workspace !== undefined &&
      (workspace.state === "active" || workspace.state === "suspended") &&
      originOf(workspace) !== origin
      ? workspace
      : undefined;
  };
  /** Nothing of a sign-in is kept by a browser or a proxy, nor told to the page that follows. */
  const unkept = (c: Context<AppEnv>): void => {
    c.header("cache-control", "no-store");
    c.header("referrer-policy", "no-referrer");
  };

  // A workspace's sign-in arriving. It comes by a redirect from another origin, so nothing a
  // browser says of where a navigation began can be asked of it; that a person pressed the
  // button is the workspace's to check before it sends them. What is asked here is answered only
  // in the browser that holds what the challenge is the hash of.
  app.get("/auth/:provider/login", (c) => {
    const provider = providerOf(c);
    const workspace = servedOf(c.req.query(WORKSPACE_PARAM));
    const challenge = c.req.query(CHALLENGE_PARAM);
    if (
      provider === undefined ||
      workspace === undefined ||
      challenge === undefined ||
      !CHALLENGE_SHAPE.test(challenge)
    ) {
      return c.notFound();
    }
    const state = randomBytes(24).toString("base64url");
    const verifier = randomBytes(32).toString("base64url");
    const pending = sealJson(
      secrets,
      "front-door-login",
      { provider: provider.key, state, verifier, workspace: workspace.id, challenge },
      new Date(clock.now().getTime() + LOGIN_TTL_MS),
    );
    c.header("set-cookie", cookie.write(pending, Math.floor(LOGIN_TTL_MS / 1000)));
    unkept(c);
    return c.redirect(
      provider.authorizationUrl({
        state,
        redirectUri: redirectUri(provider),
        codeChallenge: pkceChallenge(verifier),
      }),
      302,
    );
  });

  // The provider's answer. Whatever it is, the browser goes back to the workspace it came for,
  // with a ticket or with the word that there is none, and what remembered the attempt here is
  // forgotten.
  app.get("/auth/:provider/callback", async (c) => {
    const provider = providerOf(c);
    if (provider === undefined) {
      return c.notFound();
    }
    unkept(c);
    c.header("set-cookie", cookie.write("", 0));
    const sealed = readCookie(c.req.header("cookie"), cookie.name);
    const attempt =
      sealed === undefined
        ? undefined
        : pendingSchema.safeParse(openJson(secrets, "front-door-login", sealed, clock.now()));
    const pending = attempt?.success === true ? attempt.data : undefined;
    const workspace = servedOf(pending?.workspace);
    if (pending === undefined || workspace === undefined) {
      // Nothing says which workspace this browser came for any more, so there is nowhere to
      // send it: it is told so, and signs in again where it began.
      return c.json(
        errorBody(
          "sign_in.expired",
          "This sign-in is over. Go back to your workspace and sign in again.",
        ),
        400,
      );
    }
    const back = (name: string, value: string): Response => {
      const to = new URL(`${originOf(workspace)}${AUTH_ROUTES.ticket}`);
      to.searchParams.set(name, value);
      return c.redirect(to.href, 302);
    };
    const { code, state, error } = c.req.query();
    // The answer has to be to the question this browser asked, at the provider it asked it of,
    // or someone else's sign-in could be finished in it.
    if (
      pending.provider !== provider.key ||
      state === undefined ||
      !sameSecret(state, pending.state)
    ) {
      return back(TICKET_ERROR_PARAM, "failed");
    }
    if (code === undefined) {
      return back(TICKET_ERROR_PARAM, error === "access_denied" ? "denied" : "failed");
    }
    // The workspace is held from here until the browser is answered, whatever happens between:
    // the provider's two answers, each waited for no longer than its adapter does, and the row.
    let held: HeldWorkspace;
    try {
      held = await options.enter(workspace.id);
    } catch (failure) {
      logger.warn(
        { err: failure, provider: provider.key, workspace: workspace.id },
        "a sign-in did not complete: its workspace could not be entered",
      );
      return back(TICKET_ERROR_PARAM, "failed");
    }
    try {
      // The code becomes a credential, the credential says who the person is, and then it is
      // dropped: nothing of the provider's is kept, here or in the ticket.
      let account: ProviderAccount;
      try {
        const issued = await provider.exchangeCode({
          code,
          redirectUri: redirectUri(provider),
          codeVerifier: pending.verifier,
        });
        account = await provider.getAccount(issued.accessToken);
      } catch (failure) {
        if (!(failure instanceof ProviderError)) {
          throw failure;
        }
        logger.warn(
          { err: failure, kind: failure.kind, provider: provider.key },
          "a sign-in did not complete",
        );
        return back(TICKET_ERROR_PARAM, "failed");
      }
      const ticket = sealSignInTicket(
        secrets,
        { workspace: workspace.id, provider: provider.key, account, challenge: pending.challenge },
        clock.now(),
      );
      // Issued before it is handed out: the row at the workspace is what makes the ticket good,
      // and it is written here alone, after a provider said who signed in. Whoever seals a
      // ticket without coming this way has no row for it.
      try {
        await held.unit.issueSignInTicket({ id: ticket.id, expiresAt: ticket.expiresAt });
      } catch (failure) {
        logger.warn(
          { err: failure, provider: provider.key, workspace: workspace.id },
          "a sign-in did not complete: its workspace could not be handed the ticket",
        );
        return back(TICKET_ERROR_PARAM, "failed");
      }
      logger.info(
        { provider: provider.key, workspace: workspace.id },
        "a sign-in at the front door was handed to its workspace",
      );
      return back(TICKET_PARAM, ticket.sealed);
    } finally {
      held.leave();
    }
  });

  app.notFound((c) => c.json(errorBody("not_found", "There is nothing at this path."), 404));
  app.onError((error, c) => {
    logger.error({ err: error, requestId: c.get("requestId") }, "unhandled request error");
    return c.json(errorBody("internal", "The request could not be served."), 500);
  });

  return {
    fetch: app.fetch,
    signInFor: (workspace) => ({
      origin,
      workspace,
      providers: offered,
      openTicket: (sealed, now) => openSignInTicket(secrets, workspace, sealed, now),
    }),
  };
}
