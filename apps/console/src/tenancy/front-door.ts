import { randomBytes, randomUUID } from "node:crypto";
import {
  AUTH_ROUTES,
  isProviderKey,
  PROVIDER_KEYS,
  type SignInFailure,
  signInPath,
} from "@skillcdn/console/api";
import {
  FRONT_PAGES,
  FRONT_ROUTES,
  FRONT_SIGN_IN_PARAM,
  FRONT_SIGN_INS,
  type FrontMe,
  type FrontSignIn,
  INVITATION_CODE,
  INVITATION_PARAM,
  OPERATOR_ROUTES,
} from "@skillcdn/console/front-door/api";
import type { WebRoot } from "@skillcdn/console/web";
import { type Context, Hono } from "hono";
import * as z from "zod";
import { identityProvidersOf } from "../adapters/identity-providers.js";
import { systemClock } from "../adapters/system-clock.js";
import { LOGIN_TTL_MS } from "../auth/login.js";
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
import type { OperatorSessions } from "../operator/sessions.js";
import type { Clock } from "../ports/clock.js";
import {
  type IdentityProvider,
  type ProviderAccount,
  ProviderError,
} from "../ports/identity-provider.js";
import type { ApiUnit } from "../roles/api.js";
import { APP_NAME, APP_VERSION } from "../version.js";
import { attemptCookies } from "./attempts.js";
import { workspaceOriginOf } from "./host.js";
import type { WorkspaceRegistry } from "./registry.js";
import { openSignInTicket, sealSignInTicket } from "./tickets.js";
import type { Visitors } from "./visitors.js";

// The front door of a deployment that holds several workspaces (ADR-0362): the origin of
// PUBLIC_URL, which is the one address an identity provider knows to send people back to. A
// workspace sends a browser here to sign in; the front door runs the provider's flow, asks the
// provider who the person is, drops the provider's credential, and sends the browser back to
// that workspace with a ticket that says who it was. It remembers nobody and decides nothing:
// who is in a workspace is the workspace's to say, once it has read the ticket.
//
// Signing in to a workspace asks no database here. A request costs it one look in the process's
// memory at most, for a workspace named as one is, and what a stranger sends is refused by its
// shape or by its seal before anything is asked: only for an answer whose state this browser's
// own cookie holds is the workspace's unit entered and the provider asked, and a ticket's row is
// written there only once the provider said who signed in.
//
// The deployment's own pages are here too (ADR-0367): whoever operates it signs in by the same
// flow to a session of this origin, which is no workspace's and opens none. And whoever asks
// which workspaces are theirs, or makes one by an invitation, is asked the same way who they are
// and signed in to nothing (ADR-0368).

/** What a route and those beside it stand under. */
const prefixOf = (route: string): string => route.slice(0, route.lastIndexOf("/"));

const WORKSPACE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const attemptSchema = {
  provider: z.enum(PROVIDER_KEYS),
  state: z.string().min(1),
  verifier: z.string().min(1),
};
const pendingSchema = z.object({
  ...attemptSchema,
  /** The workspace the sign-in is for, by its id, and the challenge its browser was sent with. */
  workspace: z.string().regex(WORKSPACE_ID),
  challenge: z.string().regex(CHALLENGE_SHAPE),
});
/** A sign-in begun on the front door's own pages, for whoever operates the deployment. */
const operatorPendingSchema = z.object(attemptSchema);
/** One begun by a visitor, with the code of the invitation they came with, where they did. */
const visitorPendingSchema = z.object({
  ...attemptSchema,
  code: z.string().regex(INVITATION_CODE).optional(),
});
/** What the browser remembers of any sign-in while it is away. */
type Attempt = z.infer<typeof operatorPendingSchema>;

/** What stands at the front door for the deployment's operators (ADR-0367). */
export interface OperatorDoor {
  readonly sessions: OperatorSessions;
  /** Registers what answers under `/operator/v1`, which asks who is there itself (`operatorRoutes`). */
  readonly mount: (app: Hono<AppEnv>, prefix: string) => void;
}

/** A workspace's unit as a sign-in holds it: to have a ticket's row written there, and for nothing else. */
export interface HeldWorkspace {
  readonly unit: Pick<ApiUnit, "issueSignInTicket">;
  leave(): void;
}

/** What stands at the front door for whoever is signed in to nothing (ADR-0368). */
export interface VisitorDoor {
  readonly visitors: Visitors;
  /** Registers what answers under `/front/v1`, which asks who is there itself (`frontRoutes`). */
  readonly mount: (app: Hono<AppEnv>, prefix: string) => void;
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
  /** The front door for the deployment's operators; left out, nobody operates it through its pages. */
  readonly operators?: OperatorDoor | undefined;
  /** The front door for its visitors; left out, nobody's workspaces are listed and nobody makes one there. */
  readonly visitors?: VisitorDoor | undefined;
  /**
   * The front door's own pages; left out, it answers its API and a sign-in alone, and says a
   * sign-in that led nowhere without a page.
   */
  readonly web?: WebRoot | undefined;
  /** The identity providers, in place of the ones the configuration names; for tests. */
  readonly providers?: readonly IdentityProvider[] | undefined;
  readonly clock?: Clock | undefined;
}

export interface FrontDoor {
  /** Answers a request that came to the front door's origin. */
  readonly fetch: Hono<AppEnv>["fetch"];
  /** Where its pages list the workspaces of whoever asks there; nothing where it has none. */
  readonly workspacesPage: string | undefined;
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
  const attempts = attemptCookies(origin.startsWith("https://"));
  const { operators, visitors, web } = options;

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
   * is let in is the workspace's to say, as ever: a suspended one takes nobody new. One that is
   * closed is opened by nobody, whoever they are (ADR-0370). A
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

  /** Sends the browser to the provider, and has it remember what it left for. */
  const leave = (
    c: Context<AppEnv>,
    provider: IdentityProvider,
    sealed: (attempt: Attempt, until: Date) => string,
  ): Response => {
    const state = randomBytes(24).toString("base64url");
    const verifier = randomBytes(32).toString("base64url");
    const value = sealed(
      { provider: provider.key, state, verifier },
      new Date(clock.now().getTime() + LOGIN_TTL_MS),
    );
    const seconds = Math.floor(LOGIN_TTL_MS / 1000);
    for (const kept of attempts.keep(c.req.header("cookie"), state, value, seconds)) {
      c.header("set-cookie", kept, { append: true });
    }
    unkept(c);
    return c.redirect(
      provider.authorizationUrl({
        state,
        redirectUri: redirectUri(provider),
        codeChallenge: pkceChallenge(verifier),
      }),
      302,
    );
  };
  /** Why a sign-in led nowhere, said on a page of the front door, or in an answer where it has none. */
  const nowhere = (c: Context<AppEnv>, page: string, failure: SignInFailure): Response =>
    web === undefined
      ? c.json(
          errorBody(
            "sign_in.expired",
            "This sign-in is over. Go back to your workspace and sign in again.",
          ),
          400,
        )
      : c.redirect(signInPath(page, failure), 302);

  /**
   * What a person is answered under the sign-in's paths where there is nothing: a workspace
   * nobody serves, a provider the deployment has not. A browser is there by a link that is old
   * or wrong, so it is told on a page; without one, as any path with nothing at it.
   */
  const lost = (c: Context<AppEnv>): Response | Promise<Response> => {
    if (web === undefined) {
      return c.notFound();
    }
    unkept(c);
    return nowhere(c, FRONT_PAGES.root, "failed");
  };

  /** The page a sign-in begun on the front door's own pages comes back to. */
  const pageOf = (reason: FrontSignIn, code: string | undefined): string =>
    reason === "operator"
      ? FRONT_PAGES.operator
      : reason === "workspaces"
        ? FRONT_PAGES.workspaces
        : code === undefined
          ? FRONT_PAGES.new
          : FRONT_PAGES.invitation(code);

  // A sign-in arriving. A workspace's comes by a redirect from another origin, so nothing a
  // browser says of where a navigation began can be asked of it; that a person pressed the
  // button is the workspace's to check before it sends them. What is asked here is answered only
  // in the browser that holds what the challenge is the hash of. One begun on the front door's
  // own pages says so, and is asked for that: following a link elsewhere signs nobody in.
  app.get("/auth/:provider/login", (c) => {
    const provider = providerOf(c);
    if (provider === undefined) {
      return lost(c);
    }
    const reason = FRONT_SIGN_INS.find((one) => one === c.req.query(FRONT_SIGN_IN_PARAM));
    if (reason !== undefined && (reason === "operator" ? operators : visitors) !== undefined) {
      const typed = c.req.query(INVITATION_PARAM);
      const code =
        reason === "invitation" && typed !== undefined && INVITATION_CODE.test(typed)
          ? typed
          : undefined;
      const site = c.req.header("sec-fetch-site");
      if (site !== undefined && site !== "same-origin") {
        unkept(c);
        return c.redirect(pageOf(reason, code), 302);
      }
      return leave(c, provider, (attempt, until) =>
        reason === "operator"
          ? sealJson(secrets, "operator-login", attempt, until)
          : sealJson(secrets, "visitor-login", { ...attempt, code }, until),
      );
    }
    const workspace = servedOf(c.req.query(WORKSPACE_PARAM));
    const challenge = c.req.query(CHALLENGE_PARAM);
    if (workspace === undefined || challenge === undefined || !CHALLENGE_SHAPE.test(challenge)) {
      return lost(c);
    }
    return leave(c, provider, (attempt, until) =>
      sealJson(
        secrets,
        "front-door-login",
        { ...attempt, workspace: workspace.id, challenge },
        until,
      ),
    );
  });

  /**
   * Who the provider says signed in, for the code it sent the browser back with, or nothing
   * where it does not say. The code becomes a credential, the credential says who the person
   * is, and then it is dropped: nothing of the provider's is kept, here or in a ticket.
   */
  const accountOf = async (
    provider: IdentityProvider,
    code: string,
    verifier: string,
  ): Promise<ProviderAccount | undefined> => {
    try {
      const issued = await provider.exchangeCode({
        code,
        redirectUri: redirectUri(provider),
        codeVerifier: verifier,
      });
      return await provider.getAccount(issued.accessToken);
    } catch (failure) {
      if (!(failure instanceof ProviderError)) {
        throw failure;
      }
      logger.warn(
        { err: failure, kind: failure.kind, provider: provider.key },
        "a sign-in did not complete",
      );
      return undefined;
    }
  };

  /** The end of an operator's sign-in: a session of this origin where a grant is theirs. */
  const operatorSignIn = async (
    c: Context<AppEnv>,
    door: OperatorDoor,
    provider: IdentityProvider,
    verifier: string,
  ): Promise<Response> => {
    const { code, error } = c.req.query();
    const over = (failure: SignInFailure): Response => nowhere(c, FRONT_PAGES.operator, failure);
    if (code === undefined) {
      return over(error === "access_denied" ? "denied" : "failed");
    }
    const account = await accountOf(provider, code, verifier);
    if (account === undefined) {
      return over("failed");
    }
    const cookie = await door.sessions.start({
      provider: provider.key,
      accountId: account.accountId,
      login: account.login,
    });
    if (cookie === undefined) {
      logger.warn({ provider: provider.key }, "an account that operates nothing asked to");
      return over("refused");
    }
    c.header("set-cookie", cookie, { append: true });
    return c.redirect(FRONT_PAGES.operator, 302);
  };

  /** The end of a visitor's sign-in: who the provider said they are, kept in their own browser alone. */
  const visitorSignIn = async (
    c: Context<AppEnv>,
    door: VisitorDoor,
    provider: IdentityProvider,
    pending: z.infer<typeof visitorPendingSchema>,
  ): Promise<Response> => {
    const page = pageOf(pending.code === undefined ? "workspaces" : "invitation", pending.code);
    const { code, error } = c.req.query();
    if (code === undefined) {
      return nowhere(c, page, error === "access_denied" ? "denied" : "failed");
    }
    const account = await accountOf(provider, code, pending.verifier);
    if (account === undefined) {
      return nowhere(c, page, "failed");
    }
    c.header(
      "set-cookie",
      door.visitors.begin({
        provider: provider.key,
        accountId: account.accountId,
        login: account.login,
      }),
      { append: true },
    );
    return c.redirect(page, 302);
  };

  // The provider's answer. Whatever it is, the browser goes back to where it came from, with a
  // ticket or a session, or with the word that there is none, and what remembered the attempt
  // here is forgotten. The attempt is found by the state the provider hands back, so the answer
  // is to a question this very browser asked, or it is to none.
  app.get("/auth/:provider/callback", async (c) => {
    const provider = providerOf(c);
    if (provider === undefined) {
      return lost(c);
    }
    unkept(c);
    const taken = attempts.take(c.req.header("cookie"), c.req.query("state"));
    if (taken !== undefined) {
      c.header("set-cookie", taken.forget, { append: true });
    }
    const opened = (purpose: "front-door-login" | "operator-login" | "visitor-login"): unknown =>
      taken === undefined ? undefined : openJson(secrets, purpose, taken.value, clock.now());
    /** Whether an attempt is the one the provider answers: its own state, and the provider it was begun at. */
    const isAnswered = (attempt: { readonly provider: string; readonly state: string }): boolean =>
      attempt.provider === provider.key && sameSecret(c.req.query("state") ?? "", attempt.state);

    const asOperator = operatorPendingSchema.safeParse(opened("operator-login"));
    if (asOperator.success && operators !== undefined) {
      return isAnswered(asOperator.data)
        ? operatorSignIn(c, operators, provider, asOperator.data.verifier)
        : nowhere(c, FRONT_PAGES.operator, "failed");
    }
    const asVisitor = visitorPendingSchema.safeParse(opened("visitor-login"));
    if (asVisitor.success && visitors !== undefined) {
      const { code } = asVisitor.data;
      return isAnswered(asVisitor.data)
        ? visitorSignIn(c, visitors, provider, asVisitor.data)
        : nowhere(c, pageOf(code === undefined ? "workspaces" : "invitation", code), "failed");
    }
    const attempt = pendingSchema.safeParse(opened("front-door-login"));
    const pending = attempt.success ? attempt.data : undefined;
    const workspace = servedOf(pending?.workspace);
    if (pending === undefined || workspace === undefined) {
      // Nothing says which workspace this browser came for any more, so there is nowhere to
      // send it: it is told so, and signs in again where it began.
      return nowhere(c, FRONT_PAGES.root, "expired");
    }
    const back = (name: string, value: string): Response => {
      const to = new URL(`${originOf(workspace)}${AUTH_ROUTES.ticket}`);
      to.searchParams.set(name, value);
      return c.redirect(to.href, 302);
    };
    const { code, error } = c.req.query();
    // The answer has to be to the question this browser asked, at the provider it asked it of,
    // or someone else's sign-in could be finished in it.
    if (!isAnswered(pending)) {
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
      const account = await accountOf(provider, code, pending.verifier);
      if (account === undefined) {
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

  app.get("/auth/*", lost);

  // What the front door's own pages ask first: the ways in, and who is there already.
  app.get(FRONT_ROUTES.me, async (c) => {
    c.header("cache-control", "no-store");
    const signedIn = await operators?.sessions.resolve(c.req.header("cookie"));
    const visitor = visitors?.visitors.resolve(c.req.header("cookie"));
    return c.json({
      signIn: offered,
      operator:
        signedIn === undefined
          ? null
          : { login: signedIn.operator.login, endsAt: signedIn.expiresAt.toISOString() },
      visitor: visitor === undefined ? null : { login: visitor.login },
    } satisfies FrontMe);
  });
  if (visitors !== undefined) {
    visitors.mount(app, prefixOf(FRONT_ROUTES.workspaces));
  }
  if (operators !== undefined) {
    operators.mount(app, prefixOf(OPERATOR_ROUTES.workspaces));
  }
  if (web !== undefined) {
    app.on(["GET", "HEAD"], "*", async (c) => (await web.respond(c.req.raw)) ?? c.notFound());
  }

  app.notFound((c) => c.json(errorBody("not_found", "There is nothing at this path."), 404));
  app.onError((error, c) => {
    logger.error({ err: error, requestId: c.get("requestId") }, "unhandled request error");
    // A sign-in is a person's browser on its way: it ends on a page, not on an answer for programs.
    if (web !== undefined && c.req.method === "GET" && c.req.path.startsWith("/auth/")) {
      return lost(c);
    }
    return c.json(errorBody("internal", "The request could not be served."), 500);
  });

  const workspacesPage =
    web === undefined || visitors === undefined ? undefined : `${origin}${FRONT_PAGES.workspaces}`;
  return {
    fetch: app.fetch,
    workspacesPage,
    signInFor: (workspace) => ({
      origin,
      workspace,
      providers: offered,
      workspacesPage,
      openTicket: (sealed, now) => openSignInTicket(secrets, workspace, sealed, now),
    }),
  };
}
