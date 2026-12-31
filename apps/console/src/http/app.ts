import type { ClientPolicy } from "@skillcdn/console/api";
import type { WebRoot } from "@skillcdn/console/web";
import { Hono } from "hono";
import { erasesWithoutWaiting } from "../auth/policy.js";
import { type Database, tookTooLong } from "../db/client.js";
import { getSchemaStatus } from "../db/migrate.js";
import type { PersonRecord } from "../db/queries/people.js";
import type { NameElsewhere, WorkspaceRecord } from "../db/queries/workspaces.js";
import { MemberOutError, ProjectArchivedError } from "../errors.js";
import type { Logger } from "../logger.js";
import type { Plugins } from "../plugins/registry.js";
import type { BlobStore } from "../ports/blob-store.js";
import type { Clock } from "../ports/clock.js";
import type { OperatesDeployment } from "../ports/operators.js";
import type { PackConnector } from "../ports/skill-source.js";
import type { Previews } from "../previews/previews.js";
import type { Quotas } from "../quotas.js";
import { statusOf } from "../refusals.js";
import type { FileRoom } from "../room-for-bytes.js";
import type { Skills } from "../skills.js";
import { registerAgentEnvironmentsRest } from "./agent-environments-rest.js";
import { registerAgentHostingRest } from "./agent-hosting-rest.js";
import { registerAgentInvitationsRest } from "./agent-invitations-rest.js";
import { registerAgentMoveRest } from "./agent-move-rest.js";
import { registerAgentRunnerRest } from "./agent-runner-rest.js";
import { registerAgentSecretsRest } from "./agent-secrets-rest.js";
import { registerAgentSettingsRest } from "./agent-settings-rest.js";
import { registerAgentTranscriptRest } from "./agent-transcript-rest.js";
import { registerAgentsRest } from "./agents-rest.js";
import { type AppAuth, createAccess, registerAuth } from "./auth.js";
import type { ClientAddressResolver } from "./client-address.js";
import type { PlaceHeaders } from "./client-place.js";
import { clientVersionGate, versionFactsOf } from "./client-version.js";
import { type MemberReadings, registerDirectoryRest } from "./directory-rest.js";
import { errorBody } from "./error-body.js";
import type { LiveFeed } from "./live-feed.js";
import { registerPackNotesRest } from "./pack-notes-rest.js";
import type { PictureCache } from "./pictures.js";
import { registerPluginsRest } from "./plugins-rest.js";
import { registerProductSignInsRest } from "./product-sign-ins-rest.js";
import { notingMember, type Protection, protecting } from "./protection.js";
import { type AppEnv, requestContext } from "./request-context.js";
import { registerRest } from "./rest.js";
import { lookingThrough, notingAsker, WordsHeldError } from "./words-held.js";

// What a refusal is answered with, where every route here has long taken it from.
export { errorBody } from "./error-body.js";

export interface AppDependencies {
  readonly database: Database;
  /**
   * The workspace this deployment runs, found when first needed and kept: the row is made by
   * whichever role boots first, and a request that comes before the database is reachable
   * fails on its own instead of taking the process down.
   */
  readonly workspace: () => Promise<WorkspaceRecord>;
  /** The workspace's name where a deployment of several keeps it, in the control database: changed there too. */
  readonly nameElsewhere?: NameElsewhere | undefined;
  /**
   * Whether an account operates the deployment this workspace is one of several of (ADR-0367).
   * Left out, the console is one workspace's, and its administrators are who runs it.
   */
  readonly operates?: OperatesDeployment | undefined;
  /** Signing in and what stands on it. Left out, nobody signs in and every request is nobody's. */
  readonly auth: AppAuth | undefined;
  /** How who is in is read, where a directory is named for it (ADR-0242). Left out, none is offered. */
  readonly readings?: MemberReadings | undefined;
  /** Whoever listens in this process for what changes. */
  readonly feed: LiveFeed;
  /** How much of the board a workspace, a project, a task or a person holds at once. */
  readonly quotas: Quotas;
  /** How long the request that erases a member goes on with it before the worker does (ADR-0352). */
  readonly erasingMs: () => number;
  /** How much of this process the workspace may take (ADR-0366), where its set names `protect`. Left out, nothing is counted. */
  readonly protection?: Protection | undefined;
  /** The pictures from elsewhere the pages show, fetched by the console and kept a while (ADR-0048). */
  readonly pictures: PictureCache;
  /** Where the bytes of files handed in are kept. */
  readonly blobs: BlobStore;
  /** Whether there is room for them (ADR-0365): asked by everything of the process that keeps any. */
  readonly room: FileRoom;
  /** The previews of the pictures among them, drawn in a thread of their own (ADR-0287). */
  readonly previews: Previews;
  /** The organization's skills, read by address. */
  readonly skills: Skills;
  /** The plugins (docs/specs/plugins.md), and what each person may do with them. */
  readonly plugins: Plugins;
  /** Connecting a project's pack with a code at the deployment (ADR-0036). */
  readonly packConnector: PackConnector;
  /** A build of the default UI to serve. Left out, the server is API only. */
  readonly web: WebRoot | undefined;
  /** The console's version: the package's, which the command is held to (ADR-0025). */
  readonly version: string;
  /** The commands it takes beyond the line's rule (ADR-0038); the package's policy when left out. */
  readonly clientPolicy?: ClientPolicy | undefined;
  readonly clock: Clock;
  readonly logger: Logger;
  readonly requests: {
    readonly addresses: ClientAddressResolver;
    readonly requestIdHeader: string;
    readonly placeHeaders?: PlaceHeaders | undefined;
    readonly accessLog: boolean;
    readonly newRequestId: () => string;
    readonly now: () => number;
  };
  /** True once shutdown has begun: readiness fails so that the platform stops sending traffic. */
  readonly isShuttingDown: () => boolean;
  readonly agents: {
    /** How long a read of a decision may wait for its answer before answering that it still waits. */
    readonly waitMs: number;
  };
}

/**
 * The HTTP surface of the `api` role: what every request gets (an id, a client address, an
 * access-log line), the probes a platform watches, signing in and who is signed in, the REST
 * API of the board with its live feed, which people's pages and agents' commands both work
 * through, and what answers when nothing else does. The UI's files register on top.
 */
export function createApp(dependencies: AppDependencies): Hono<AppEnv> {
  const { database, logger, isShuttingDown, auth, workspace, feed, blobs, skills, clock, web } =
    dependencies;
  const app = new Hono<AppEnv>();
  app.use(requestContext({ logger, ...dependencies.requests }));

  // A probe is never counted (ADR-0366). It comes every few seconds whoever else does, and so has
  // the log say what a flood that ended left unsaid.
  app.get("/healthz", (c) => {
    dependencies.protection?.look();
    return c.json({ status: "ok" });
  });

  app.get("/readyz", async (c) => {
    dependencies.protection?.look();
    c.header("cache-control", "no-store");
    if (isShuttingDown()) {
      return c.json({ status: "shutting_down" }, 503);
    }
    if (!(await database.ping())) {
      return c.json({ status: "database_unreachable" }, 503);
    }
    const schema = await getSchemaStatus(database);
    if (!schema.current) {
      return c.json({ status: "schema_behind", expected: schema.expected }, 503);
    }
    try {
      await workspace();
    } catch (error) {
      logger.warn({ err: error }, "the workspace could not be found");
      return c.json({ status: "workspace_unavailable" }, 503);
    }
    return c.json({ status: "ready" });
  });

  // The command is held to the versions the console takes before anything else is asked of its
  // request, and every answer of the API says the version and the range (ADR-0025).
  const version = versionFactsOf(dependencies.version, dependencies.clientPolicy);
  app.use("/api/*", clientVersionGate(version));

  // Nothing under /api is cached, unless the handler said how long: it is one person's, or it
  // changes, except what is read by its hash.
  app.use("/api/*", async (c, next) => {
    await next();
    if (!c.res.headers.has("cache-control")) {
      c.header("cache-control", "no-store");
    }
    // A browser in use keeps its cookie as long as its session (ADR-0241). Not by an answer that
    // is kept, which would say it again to whoever reads it later, nor by one that writes a
    // cookie of its own, as where the session ends.
    const renewed = c.get("renewedCookie");
    if (
      renewed !== undefined &&
      !c.res.headers.has("set-cookie") &&
      /\bno-store\b/.test(c.res.headers.get("cache-control") ?? "")
    ) {
      c.header("set-cookie", renewed);
    }
  });

  // Where the workspace's set names `protect`, every request but a probe is counted before its
  // route does anything (ADR-0366), and one too many is answered `429 request.limited`: by the
  // member who asks, whom the access leaves on the request once a route found them.
  const { protection } = dependencies;
  if (protection !== undefined) {
    app.use(
      protecting(
        protection,
        auth === undefined ? undefined : (cookie) => auth.sessions.presented(cookie),
      ),
    );
  }
  const access = notingAsker(
    protection === undefined ? createAccess(auth) : notingMember(createAccess(auth)),
  );
  // What an agent writes is looked through for a secret before any route does something with it
  // (ADR-0398): where nobody signs in, no agent does either.
  if (auth !== undefined) {
    app.use("/api/*", lookingThrough({ database, secrets: auth.secrets, access, clock, logger }));
  }
  // Before the sign-in's routes: connecting the Workspace's directory comes back to the address
  // registered for signing in (ADR-0242).
  if (auth !== undefined && dependencies.readings !== undefined) {
    registerDirectoryRest(app, {
      database,
      access,
      workspace,
      readings: dependencies.readings,
      organization: auth.organization,
    });
  }
  // Who has a member's erasure begin at once (ADR-0406): whoever runs the whole console, and
  // administers this workspace.
  const erasesAtOnce = (person: PersonRecord): Promise<boolean> =>
    erasesWithoutWaiting(person, dependencies.operates);
  registerAuth(app, {
    auth,
    access,
    workspace,
    nameElsewhere: dependencies.nameElsewhere,
    erasesAtOnce,
    skills,
    database,
    clock,
    logger,
    console: { version: version.version, clientRange: version.clientRange },
  });
  registerRest(app, {
    version: version.version,
    database,
    workspace,
    access,
    tokens: auth?.tokens,
    sessions: auth?.sessions,
    connections: auth?.connections,
    feed,
    quotas: dependencies.quotas,
    erasingMs: dependencies.erasingMs,
    erasesAtOnce,
    pictures: dependencies.pictures,
    blobs,
    room: dependencies.room,
    previews: dependencies.previews,
    skills,
    plugins: dependencies.plugins,
    packConnector: dependencies.packConnector,
    secrets: auth?.secrets,
    clock,
    logger,
    agents: dependencies.agents,
    signIn: auth?.providers.map((provider) => provider.key) ?? [],
    organization:
      auth?.organization === undefined
        ? undefined
        : { host: auth.organization.host, name: auth.organization.name },
    origin: auth?.origin,
  });

  registerAgentRunnerRest(app, {
    database,
    access,
    secrets: auth?.secrets,
    blobs,
    room: dependencies.room,
    previews: dependencies.previews,
    feed,
    quotas: dependencies.quotas,
    clock,
    logger,
    plugins: dependencies.plugins,
  });

  registerAgentSettingsRest(app, { database, access, clock });
  registerAgentHostingRest(app, { database, access, clock });
  registerAgentMoveRest(app, { database, access, clock });
  registerProductSignInsRest(app, { database, access, clock, secrets: auth?.secrets });
  registerAgentEnvironmentsRest(app, {
    database,
    access,
    clock,
    logger,
    origin: auth?.origin,
  });

  registerAgentTranscriptRest(app, {
    database,
    access,
    blobs,
    room: dependencies.room,
    previews: dependencies.previews,
    feed,
    quotas: dependencies.quotas,
    clock,
    logger,
  });

  registerAgentSecretsRest(app, {
    database,
    access,
    secrets: auth?.secrets,
    clock,
    logger,
  });

  registerPackNotesRest(app, { database, access, skills, clock, logger });

  // An invitation leads to an account's own sign-in: where nobody signs in, there is none.
  if (auth !== undefined) {
    registerAgentInvitationsRest(app, {
      database,
      access,
      workspace,
      origin: auth.origin,
      clock,
      logger,
    });
  }

  registerAgentsRest(app, {
    database,
    access,
    quotas: dependencies.quotas,
    sessions: auth?.sessions,
    clock,
    logger,
    signIn: auth?.providers.map((provider) => provider.key) ?? [],
    organization: auth?.organization,
  });

  registerPluginsRest(app, {
    plugins: dependencies.plugins,
    access,
    clock,
    logger,
    pictures: dependencies.pictures,
    ownOrigin: auth?.origin,
    web,
  });

  // After the API: a file of the build, or the page for every other path, which routes in the
  // browser. The API's own paths answer their own not-found.
  if (web !== undefined) {
    app.on(["GET", "HEAD"], "*", async (c) => (await web.respond(c.req.raw)) ?? c.notFound());
  }

  app.notFound((c) => c.json(errorBody("not_found", "There is nothing at this path."), 404));
  app.onError((error, c) => {
    // A write in an archived project (ADR-0193) is refused where the board is told of it, so it
    // can come up from any route: every one answers it by its code, never as a failure of the
    // server's.
    if (error instanceof ProjectArchivedError) {
      return c.json(
        errorBody(
          "project.archived",
          "The project is archived, and nothing is written in it until an administrator restores it.",
        ),
        409,
      );
    }
    if (error instanceof WordsHeldError) {
      return c.json(errorBody(error.code, error.message), statusOf(error.code));
    }
    // A writer that asked again in its own transaction and found its member out (ADR-0352): the
    // caller was let go, or erased, after they were decided. Answered as their next request is.
    // Of an account the caller wrote to, that request finds none; the caller is in, and stays so.
    if (error instanceof MemberOutError) {
      const askedBy = c.get("askedBy");
      if (error.erased && askedBy !== undefined && askedBy !== error.personId) {
        return c.json(errorBody("agent.not_found", "The agent account was not found."), 404);
      }
      return error.erased
        ? c.json(errorBody("auth.required", "Sign in to continue."), 401)
        : c.json(
            errorBody(
              "auth.deactivated",
              "The person this token acts as is deactivated. The token is kept, and works again when they are taken back in.",
            ),
            403,
          );
    }
    // A read that ran into its time is no fault of the console's: it is told so, and what to ask
    // instead (ADR-0233). Of a write nobody can say as much, which may have done a part before.
    if ((c.req.method === "GET" || c.req.method === "HEAD") && tookTooLong(error)) {
      logger.warn({ err: error, requestId: c.get("requestId") }, "a read took too long");
      return c.json(
        errorBody(
          "request.too_slow",
          "The console could not read this in the time a request has. Ask for less at once, a shorter stretch of time or fewer at a time, or ask again in a moment.",
        ),
        503,
      );
    }
    logger.error({ err: error, requestId: c.get("requestId") }, "unhandled request error");
    return c.json(errorBody("internal", "The request could not be served."), 500);
  });

  return app;
}
