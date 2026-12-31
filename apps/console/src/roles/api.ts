import { randomUUID } from "node:crypto";
import { stat } from "node:fs/promises";
import { type ClientPolicy, MAX_FILE_BYTES, MAX_TOKENS_PER_PERSON } from "@skillcdn/console/api";
import { loadWebRoot, type WebPage, type WebRoot, WebRootError } from "@skillcdn/console/web";
import type { Hono } from "hono";
import { createBucketStore } from "../adapters/bucket.js";
import { createDirectorySource } from "../adapters/directory-packs.js";
import { createGitHubOrganization } from "../adapters/github-organization.js";
import { createHttpsPictures } from "../adapters/https-pictures.js";
import { identityProvidersOf } from "../adapters/identity-providers.js";
import { createPgBlobStore } from "../adapters/pg-blob-store.js";
import { createSkillCdnConnector, createSkillCdnSource } from "../adapters/skillcdn.js";
import { systemClock } from "../adapters/system-clock.js";
import { sayHowAdministratorsStand } from "../auth/administrators.js";
import { Connections } from "../auth/connect.js";
import { Login } from "../auth/login.js";
import { Membership } from "../auth/membership.js";
import { createSecrets } from "../auth/secrets.js";
import { Sessions } from "../auth/sessions.js";
import { type FrontDoorSignIn, TicketLogin } from "../auth/ticket-login.js";
import { Tokens } from "../auth/tokens.js";
import { type AuthConfig, type Config, ConfigError } from "../config/config.js";
import { createDatabase, type Database, SERVING_CONNECT_MS } from "../db/client.js";
import { startEventListener } from "../db/listener.js";
import { issueSignInTicket } from "../db/queries/sign-in-tickets.js";
import {
  ensureWorkspace,
  type NameElsewhere,
  type WorkspaceRecord,
  type WorkspaceRenames,
} from "../db/queries/workspaces.js";
import { createApp } from "../http/app.js";
import { type AppAuth, createAccess } from "../http/auth.js";
import { createClientAddressResolver } from "../http/client-address.js";
import { LiveFeed } from "../http/live-feed.js";
import { PictureCache } from "../http/pictures.js";
import { Protection } from "../http/protection.js";
import type { AppEnv } from "../http/request-context.js";
import { startServer } from "../http/server.js";
import { Archivist } from "../jobs/archivist.js";
import { BoardWakes } from "../jobs/board-wakes.js";
import { DIRECTORY_SYNC_INTERVAL_MS } from "../jobs/directory-sync.js";
import { ERASER_INTERVAL_MS, Eraser } from "../jobs/eraser.js";
import { Janitor } from "../jobs/janitor.js";
import { RunCloser } from "../jobs/run-closer.js";
import { RunnerWatch } from "../jobs/runner-watch.js";
import { TranscriptArchivist } from "../jobs/transcript-archivist.js";
import type { Logger } from "../logger.js";
import { type PluginImage, readPluginImage, type SharedPlugins } from "../plugins/catalogue.js";
import { contextCallsAtOnceFor } from "../plugins/context-gate.js";
import { PluginDispatcher } from "../plugins/dispatcher.js";
import { PluginHost } from "../plugins/host.js";
import type { Came } from "../plugins/host-share.js";
import { NOTICES_AFTER_START_MS, NOTICES_INTERVAL_MS, PluginNotices } from "../plugins/notices.js";
import { Outbound } from "../plugins/outbound.js";
import { HOST_ENTRY } from "../plugins/paths.js";
import { RecordStore } from "../plugins/records.js";
import { Plugins } from "../plugins/registry.js";
import { PluginRetention } from "../plugins/retention.js";
import { PluginScheduler } from "../plugins/scheduler.js";
import { PluginSqlService } from "../plugins/sql.js";
import { type BlobStore, BlobStoreError } from "../ports/blob-store.js";
import type { Clock } from "../ports/clock.js";
import type { IdentityProvider } from "../ports/identity-provider.js";
import type { OperatesDeployment } from "../ports/operators.js";
import type { OrganizationDirectory } from "../ports/organization.js";
import type { PictureSource } from "../ports/picture-source.js";
import type { PackConnector, PackSource } from "../ports/skill-source.js";
import type { WorkspaceDirectory } from "../ports/workspace-directory.js";
import { PREVIEW_WORKER, Previews } from "../previews/previews.js";
import type { PreviewThread } from "../previews/thread.js";
import { type QuotasSaid, quotasOf } from "../quotas.js";
import { createFileRoom, type FileRoom } from "../room-for-bytes.js";
import { organizationPackOf, Skills, type SkillsConfig } from "../skills.js";
import { type Signalled, type Stop, shutdownSignal, untilStopped, withinGrace } from "../stop.js";
import { APP_NAME, APP_VERSION } from "../version.js";
import {
  type MemberReadingJobs,
  memberReadingsOf,
  workspaceDirectoryOf,
} from "./member-readings.js";

/** How often what time has ended is removed, when this process does the worker's work. */
const JANITOR_INTERVAL_MS = 15 * 60_000;
/** How often what was done or dropped long enough ago is put away (ADR-0029), the same way. */
const ARCHIVE_INTERVAL_MS = 60 * 60_000;
/** How often a run not heard from for long enough is ended (ADR-0041), the same way. */
const RUN_CLOSE_INTERVAL_MS = 15 * 60_000;
/** How often the organization is read, when this process does the worker's work. */
export const ORGANIZATION_SYNC_INTERVAL_MS = 10 * 60_000;
/** How long a stream goes in silence before it says that it is there: under what proxies allow idle. */
const FEED_HEARTBEAT_MS = 25_000;
/** How long whoever waits for something of an agent account goes without looking, nudge or no nudge: a missed nudge costs this much. */
const FEED_POLL_MS = 15_000;
/**
 * How long the nudges of the board are gathered before it is looked at for the windows' streams
 * of names, and how soon after a look the next is taken (ADR-0316): short enough that a change
 * shows at once to a person, and under a second's work a second however much is written.
 */
const FEED_GATHER_MS = 200;
const FEED_REST_MS = 1_000;
/** How long a read of a decision may hold its request for the answer: under what proxies allow. */
const DECISION_WAIT_MS = 50_000;
/** How long the request that erases a member goes on with it; the worker takes the rest (ADR-0352). */
const ERASING_MS = 3_000;
/**
 * The pictures from elsewhere kept in memory (ADR-0048): how much room they have, how long one
 * is served before the origin is asked again, how long it is still served when the origin is
 * away, and how long a refusal holds.
 */
const PICTURE_CACHE_BYTES = 64 * 1024 * 1024;
const PICTURE_FRESH_MS = 60 * 60_000;
const PICTURE_STALE_MS = 24 * 60 * 60_000;
const PICTURE_REFUSED_MS = 5 * 60_000;

export interface ApiPorts {
  readonly database: Database;
  /** The identity providers people sign in through. Needed, with `auth` configured, for anyone to. */
  readonly providers?: readonly IdentityProvider[] | undefined;
  /**
   * The front door people sign in at, where the deployment holds several workspaces (ADR-0362).
   * Given, this console asks no provider who a person is: `providers` is not read, and a
   * sign-in goes to the front door and comes back with a ticket.
   */
  readonly frontDoor?: FrontDoorSignIn | undefined;
  /** The organization at the git host whose members are in (ADR-0022). Left out, none vouches. */
  readonly organization?: OrganizationDirectory | undefined;
  /** The Workspace's directory at Google, read where a Workspace domain is named (ADR-0242). Left out, it is not offered. */
  readonly workspaceDirectory?: WorkspaceDirectory | undefined;
  readonly clock: Clock;
  readonly logger: Logger;
  readonly isShuttingDown: () => boolean;
  /** A loaded build of the default UI. Left out, the server is API only. */
  readonly web?: WebRoot | undefined;
  /** Where the bytes of files handed in are kept. Left out, in the database. */
  readonly blobs?: BlobStore | undefined;
  /**
   * The room for files (ADR-0365), one for everything of the process that keeps any: the
   * plugins are given the same. Left out, one of the api's own.
   */
  readonly room?: FileRoom | undefined;
  /** Where a picture from elsewhere is fetched (ADR-0048). Left out, over HTTPS from the public address it names. */
  readonly pictures?: PictureSource | undefined;
  /** The deployment's side of the packs, where the addresses of a git host are read. Left out, read over HTTPS from the configured deployment. */
  readonly skillSource?: PackSource | undefined;
  /** Where packs served from this machine are read (ADR-0031). Left out, the directory the configuration names; without one, a `local` address is asked of the deployment. */
  readonly packDirectory?: PackSource | undefined;
  /** The deployment's side of connecting a pack with a code (ADR-0036). Left out, the configured deployment's, over HTTPS. */
  readonly packConnector?: PackConnector | undefined;
  /** The console's version, which the command is held to (ADR-0025). The package's when left out; for tests. */
  readonly version?: string | undefined;
  /** The commands it takes beyond the line's rule (ADR-0038); the package's policy when left out. */
  readonly clientPolicy?: ClientPolicy | undefined;
  /** The plugins, read from PLUGINS_DIR and running in their host. Left out, the console has none. */
  readonly plugins?: Plugins | undefined;
  /** The previews of pictures (ADR-0287), shared with the plugins. Left out, the API's own, drawn by the compiled thread. */
  readonly previews?: Previews | undefined;
  /**
   * Whether people sign in somewhere else and arrive here signed in (ADR-0361): with `auth`
   * configured, sessions, tokens and sealed values are kept with no provider to ask, and nothing
   * is said at the start of what an operator of one console does. Left out, they sign in here,
   * unless a `frontDoor` is given, which says the same and is the way in for a browser: this
   * alone leaves a console that is reached with a token and by nothing else.
   */
  readonly signInElsewhere?: boolean | undefined;
  /**
   * Whether this is a workspace that is suspended (ADR-0361): what asks for a change is refused
   * before it reaches here, and a sign-in through the front door, which is let through, writes
   * the session of somebody written down and nothing else. Left out, it is not.
   */
  readonly suspended?: boolean | undefined;
  /**
   * The workspace's name where a deployment of several keeps it, in the control database: for
   * this workspace alone. Left out, the name is this database's own.
   */
  readonly nameElsewhere?: NameElsewhere | undefined;
  /**
   * Whether an account operates the deployment this workspace is one of several of (ADR-0367).
   * Left out, the console is one workspace's, and its administrators are who runs it.
   */
  readonly operates?: OperatesDeployment | undefined;
  /** False for a role the contract gives no name to: it calls its workspace by none, ever. */
  readonly renames?: false | undefined;
  /** How many bytes of pictures from elsewhere are kept in memory. Left out, a console's own share. */
  readonly pictureCacheBytes?: number | undefined;
}

/** The times of the live feed; for the tests, which shorten them. */
export interface FeedTiming {
  readonly gatherMs?: number | undefined;
  readonly restMs?: number | undefined;
  readonly heartbeatMs?: number | undefined;
  readonly pollMs?: number | undefined;
}

export type ApiConfig = Pick<Config, "workspace"> & {
  /** Left out, nobody signs in. What it needs of the providers arrives through the ports. */
  readonly auth?: Omit<AuthConfig, "github" | "google"> | undefined;
  /** Left out, no proxy is trusted and every request is logged. */
  readonly http?: Pick<
    Config["http"],
    "trustedProxies" | "clientIpHeader" | "requestIdHeader" | "accessLog"
  > &
    Partial<Pick<Config["http"], "clientPlaceHeaders">>;
  /** The timing of the live feed; the built-in values when left out. For tests. */
  readonly feed?: FeedTiming | undefined;
  /** How long a read of a decision may wait for its answer; the built-in value when left out. For tests. */
  readonly agents?: { readonly waitMs?: number } | undefined;
  /** How much of the board a workspace, a project, a task or a person holds at once; the package's bounds where left out. For tests. */
  readonly quotas?: QuotasSaid | undefined;
  /** What one workspace's row says beyond its set, and what its set lets it take of a process (ADR-0365); nothing where left out. */
  readonly limits?: Partial<Pick<Config["limits"], "own" | "protect">> | undefined;
  /** How long the request that erases a member goes on with it, asked at each; the built-in value when left out or where it says none. For tests. */
  readonly erasingMs?: (() => number | undefined) | undefined;
  /** The organization's skills, and the directory packs served from this machine are read from. Left out: no address, the public deployment, no directory. */
  readonly skills?: (SkillsConfig & { readonly directory?: string | undefined }) | undefined;
};

/**
 * The workspace of this deployment, found once and kept. A failure is not kept: the next
 * request asks again. `rename` says whether it is called by `name` as it is found: false for a
 * role the contract gives no name to.
 */
export function workspaceResolver(
  database: Database,
  clock: Clock,
  name: string,
  rename: WorkspaceRenames = true,
): () => Promise<WorkspaceRecord> {
  let found: Promise<WorkspaceRecord> | undefined;
  return () => {
    if (found === undefined) {
      found = ensureWorkspace(database, { name, now: clock.now(), rename }).catch(
        (error: unknown) => {
          found = undefined;
          throw error;
        },
      );
    }
    return found;
  };
}

/** Wires the services of the `api` role to their ports. Tests call this with their own ports. */
export function createApi(
  config: ApiConfig,
  ports: ApiPorts,
): {
  readonly app: Hono<AppEnv>;
  readonly auth: AppAuth | undefined;
  readonly feed: LiveFeed;
  readonly readings: MemberReadingJobs;
} {
  const { database, clock, logger } = ports;
  const suspended = ports.suspended === true;
  const workspace = workspaceResolver(
    database,
    clock,
    config.workspace.name,
    // One that is suspended is read as it stands, and is not called by another name meanwhile.
    suspended ? false : (ports.renames ?? ports.nameElsewhere?.standing ?? true),
  );
  // What the workspace may hold (ADR-0365): the package's bounds, the set in force, and what a
  // workspace's own row says for as long as it says, read by the clock as each is asked.
  const quotas = quotasOf(config.quotas, config.limits?.own, clock);

  // People sign in only where the deployment is configured for it and a provider can be asked
  // who they are. Everything that follows from it hangs off this one value: without it there
  // are no sessions, and the board is nobody's.
  let auth: AppAuth | undefined;
  const { frontDoor } = ports;
  // Where people sign in elsewhere no provider is asked here, whatever was handed over; a front
  // door is such an elsewhere, and the one a browser can come in through.
  const signInElsewhere = ports.signInElsewhere === true || frontDoor !== undefined;
  const providers = signInElsewhere ? [] : (ports.providers ?? []);
  if (config.auth !== undefined && (providers.length > 0 || signInElsewhere)) {
    const origin = config.auth.publicUrl;
    const secure = origin.startsWith("https://");
    const membership = new Membership({
      domains: config.auth.domains,
      organization: ports.organization,
      logger,
    });
    if (membership.empty && !signInElsewhere) {
      // People are let in on the People page, and the first administrator by the operator. Not
      // said where the deployment holds several workspaces: nothing is ever named there, and
      // the first administrator is made with the workspace.
      logger.info(
        "no organization or Workspace domain is named: people are let in on the People page, and the first administrator with admin grant <login>",
      );
    }
    const sessions = new Sessions({
      database,
      clock,
      logger,
      ttlMs: config.auth.sessionTtlMs,
      historyMs: config.auth.sessionHistoryMs,
      secure,
      suspended,
    });
    const secrets = createSecrets(config.auth.secret, config.auth.previousSecret);
    if (config.auth.previousSecret !== undefined && !signInElsewhere) {
      // A rotation under way (ADR-0127): said at every start, so that the secret before does
      // not stay read for good once what it sealed is sealed again.
      logger.warn(
        "a previous secret is read beside the current one: run migrate reseal, then take AUTH_SECRET_PREVIOUS out",
      );
    }
    const tokens = new Tokens({
      database,
      clock,
      logger,
      limit: MAX_TOKENS_PER_PERSON,
      daysAtMost: config.auth.tokenDaysAtMost,
      suspended,
    });
    // Read here: the narrowing of `config.auth` above does not reach into a callback.
    const domains = [...config.auth.domains];
    auth = {
      origin,
      sessions,
      tokens,
      secrets,
      connections: new Connections({
        database,
        clock,
        logger,
        tokens,
        sessions,
        workspaceId: async () => (await workspace()).id,
        // The page of the default UI for a code (ADR-0010); a custom console serves it where it likes.
        pageFor: (code) => `${origin}/connect/${code}`,
      }),
      membership,
      organization: ports.organization,
      logins: new Map(
        providers.map((provider) => [
          provider.key,
          new Login({
            database,
            workspaceId: async () => (await workspace()).id,
            provider,
            membership,
            sessions,
            secrets,
            clock,
            logger,
            origin,
            secure,
            atMost: () => ({ people: quotas.people, agentAccounts: quotas.agentAccounts }),
          }),
        ]),
      ),
      throughFrontDoor:
        frontDoor === undefined
          ? undefined
          : new TicketLogin({
              database,
              workspaceId: async () => (await workspace()).id,
              frontDoor,
              membership,
              sessions,
              secrets,
              clock,
              logger,
              origin,
              secure,
              suspended,
              atMost: () => ({ people: quotas.people, agentAccounts: quotas.agentAccounts }),
            }),
      // The sign-in page says under each button who gets in through it: the organization at the
      // git host, the Workspace domains, or only the logins an administrator listed.
      providers: (frontDoor?.providers ?? providers).map((provider) => ({
        key: provider.key,
        label: provider.label,
        admits: {
          organization:
            provider.key === "gh" && ports.organization !== undefined
              ? ports.organization.name
              : null,
          domains: provider.key === "google" ? domains : [],
        },
      })),
    };
  }

  // How who is in is read (ADR-0022, ADR-0242): the passes, run here at an administrator's word
  // and on a timer where this process carries the worker's work, and connecting the Workspace's
  // directory where people sign in with Google.
  const readings = memberReadingsOf({
    database,
    workspaceId: async () => (await workspace()).id,
    organization: ports.organization,
    directory: providers.some((provider) => provider.key === "google")
      ? ports.workspaceDirectory
      : undefined,
    domain: config.auth?.domains[0],
    secrets: auth?.secrets,
    signIn:
      auth === undefined
        ? undefined
        : { origin: auth.origin, secure: auth.origin.startsWith("https://") },
    clock,
    logger,
  });

  const skillsConfig = config.skills ?? { source: "https://skillcdn.ai", address: undefined };
  const skills = new Skills({
    config: skillsConfig,
    deployment:
      ports.skillSource ??
      createSkillCdnSource({
        baseUrl: skillsConfig.source,
        userAgent: `${APP_NAME}/${APP_VERSION}`,
        logger,
      }),
    directory:
      ports.packDirectory ??
      (config.skills?.directory === undefined
        ? undefined
        : createDirectorySource({ root: config.skills.directory, clock, logger })),
    clock,
    logger,
  });

  const plugins = ports.plugins ?? Plugins.none(database, workspace, clock, logger);

  const access = createAccess(auth);
  const feed = new LiveFeed({
    database,
    workspace,
    standing: (held) => access.standing(held),
    readersOf: (plugin, members) => plugins.readersOf(plugin, members),
    clock,
    logger,
    gatherMs: config.feed?.gatherMs ?? FEED_GATHER_MS,
    restMs: config.feed?.restMs ?? FEED_REST_MS,
    heartbeatMs: config.feed?.heartbeatMs ?? FEED_HEARTBEAT_MS,
    pollMs: config.feed?.pollMs ?? FEED_POLL_MS,
  });
  const app = createApp({
    database,
    workspace,
    nameElsewhere: ports.nameElsewhere,
    operates: ports.operates,
    auth,
    readings,
    feed,
    plugins,
    quotas,
    erasingMs: () => config.erasingMs?.() ?? ERASING_MS,
    // A counter only where the workspace's set names `protect` (ADR-0366): none otherwise.
    protection:
      config.limits?.protect === undefined
        ? undefined
        : new Protection({ protect: config.limits.protect, clock, logger }),
    pictures: new PictureCache({
      source:
        ports.pictures ??
        createHttpsPictures({ userAgent: `${APP_NAME}/${APP_VERSION}`, maxBytes: MAX_FILE_BYTES }),
      clock,
      maxBytes: ports.pictureCacheBytes ?? PICTURE_CACHE_BYTES,
      maxEntryBytes: MAX_FILE_BYTES,
      freshMs: PICTURE_FRESH_MS,
      staleMs: PICTURE_STALE_MS,
      refusedMs: PICTURE_REFUSED_MS,
    }),
    blobs: ports.blobs ?? createPgBlobStore(database),
    room: ports.room ?? createFileRoom({ database, quotas }),
    previews: ports.previews ?? new Previews({ worker: PREVIEW_WORKER, logger }),
    skills,
    packConnector:
      ports.packConnector ??
      createSkillCdnConnector({
        baseUrl: skillsConfig.source,
        userAgent: `${APP_NAME}/${APP_VERSION}`,
        logger,
      }),
    web: ports.web,
    version: ports.version ?? APP_VERSION,
    clientPolicy: ports.clientPolicy,
    clock,
    logger,
    isShuttingDown: ports.isShuttingDown,
    agents: { waitMs: config.agents?.waitMs ?? DECISION_WAIT_MS },
    requests: {
      addresses: createClientAddressResolver({
        trustedProxies: config.http?.trustedProxies ?? [],
        header: config.http?.clientIpHeader ?? "x-forwarded-for",
      }),
      requestIdHeader: config.http?.requestIdHeader ?? "x-request-id",
      placeHeaders: config.http?.clientPlaceHeaders,
      accessLog: config.http?.accessLog ?? true,
      newRequestId: randomUUID,
      now: () => performance.now(),
    },
  });
  return { app, auth, feed, readings };
}

/**
 * Where the bytes of files go: the bucket when one is configured, with the rows of the database
 * behind it for what was kept there before; else the rows. A bucket that is not there, or is
 * served from elsewhere, is a setting to fix before anything else runs; one that does not
 * answer is reported, and tried again with the first file.
 */
export async function blobStoreOf(
  config: Config,
  database: Database,
  logger: Logger,
  userAgent: string,
): Promise<BlobStore> {
  const rows = createPgBlobStore(database);
  const bucket = config.blobs.bucket;
  if (bucket === undefined) {
    return rows;
  }
  const store = createBucketStore(bucket, { logger, userAgent, before: rows });
  try {
    await store.probe();
    logger.info(
      { bucket: bucket.bucket, endpoint: bucket.endpoint, credentials: bucket.credentials.kind },
      "files go to the bucket",
    );
  } catch (error) {
    if (
      error instanceof BlobStoreError &&
      (error.kind === "bucket_not_found" || error.kind === "misplaced")
    ) {
      throw new ConfigError([`S3_BUCKET: ${error.message}`]);
    }
    logger.warn(
      { err: error, bucket: bucket.bucket },
      "the bucket did not answer at start; files go to it once it does",
    );
  }
  return store;
}

/**
 * The files' store of a unit, which keeps nothing more once the unit has ended. A request that is
 * still being read when its unit is closed is not cut off, and what it hands in would be written
 * for a workspace that is taken away already: a file no row names and nobody finds (ADR-0370).
 * Where `stands` is given it is asked right before each file is written, so that none is begun
 * once the workspace's database is gone, whether or not this process has heard of that: whoever
 * takes the workspace away drops the database first, and looks for files again once whatever was
 * begun before must have ended.
 */
function storeUntilClosed(
  store: BlobStore,
  stands: (() => Promise<boolean>) | undefined,
): BlobStore & { close(): void } {
  let closed = false;
  return {
    async put(bytes, now, shelf) {
      if (closed || (stands !== undefined && !(await stands()))) {
        throw new BlobStoreError("unavailable", "the workspace was closed while the file came in");
      }
      return store.put(bytes, now, shelf);
    },
    get: (sha256, shelf) => store.get(sha256, shelf),
    remove: (sha256, shelf) => store.remove(sha256, shelf),
    letGo: (sha256, before) => store.letGo(sha256, before),
    close() {
      closed = true;
    },
  };
}

/**
 * What a process makes once and hands each unit it builds (ADR-0360), so that a unit reads no
 * disk and starts no thread another has already.
 */
export interface ApiUnitShared {
  /** A loaded build of the default UI. Left out, the unit is API only. */
  readonly web?: WebRoot | undefined;
  /**
   * The front door people sign in to this unit at, where the deployment holds several workspaces
   * (ADR-0362): the one thing here made for a unit and not once, since it reads the tickets of
   * its own workspace alone. Given, the unit asks no provider who a person is, whatever
   * providers its configuration names.
   */
  readonly frontDoor?: FrontDoorSignIn | undefined;
  /**
   * The thread previews of pictures are drawn in (ADR-0287), which takes the units that draw
   * with it in turn. Left out, the unit has one of its own and ends it as it closes; one given
   * is its maker's to close, after them. What is kept, what failed and what waits is the unit's.
   */
  readonly previewThread?: PreviewThread | undefined;
  /** How many bytes of previews the unit keeps in memory. Left out, a console's own share. */
  readonly previewCacheBytes?: number | undefined;
  /**
   * Whether people sign in somewhere else and arrive at the unit signed in (ADR-0361), as in a
   * deployment that holds several workspaces: the unit keeps sessions and tokens and asks no
   * provider, and says nothing at its start of what an operator of one console does. A
   * `frontDoor` says the same; this is what holds where none was handed over.
   */
  readonly signInElsewhere?: boolean | undefined;
  /**
   * Whether the unit's workspace is suspended (ADR-0361): a sign-in in it writes the session of
   * somebody written down and nothing else. Left out, it is not.
   */
  readonly suspended?: boolean | undefined;
  /**
   * The workspace's name where a deployment of several keeps it, in the control database: for
   * this workspace alone. Left out, the name is this database's own.
   */
  readonly nameElsewhere?: NameElsewhere | undefined;
  /**
   * Whether an account operates the deployment this workspace is one of several of (ADR-0367).
   * Left out, the console is one workspace's, and its administrators are who runs it.
   */
  readonly operates?: OperatesDeployment | undefined;
  /** False for a role the contract gives no name to: it calls its workspace by none, ever. */
  readonly renames?: false | undefined;
  /** How many bytes of pictures from elsewhere the unit keeps in memory. Left out, a console's own share. */
  readonly pictureCacheBytes?: number | undefined;
  /**
   * What the process read of the plugins once, with what is the workspace's own of them
   * (ADR-0372): the unit's plugins then start a host as it is called, in a place every workspace's
   * share. Left out, the unit reads the directory its configuration names and keeps a host up for
   * each plugin.
   */
  readonly plugins?: SharedPlugins | undefined;
  /**
   * What its maker reads over the unit's own pool before anything is wired on it. One that
   * throws leaves the unit unbuilt, with nothing open.
   */
  readonly before?: ((database: Database) => Promise<void>) | undefined;
  /** When what still runs over the unit's pool is cut off, where its process is told to stop (`stop.ts`). */
  readonly over?: Stop["over"] | undefined;
}

/**
 * One workspace served in this process (ADR-0360): everything the `api` role builds over a
 * database but the HTTP server. It holds what it opened in itself and nothing in a module's
 * scope, so that a process may hold several, each over a database of its own, and close one while
 * the others serve.
 */
export interface ApiUnit {
  /** Answers a request, with what the server hands over beside it: the connection it came on. */
  readonly fetch: Hono<AppEnv>["fetch"];
  /** The providers people sign in through here, by key. */
  readonly signIn: readonly string[];
  /**
   * Begins its end: readiness fails from here on, the feed lets its streams go, and the jobs it
   * carries begin no other sweep. Whoever holds the server hands it no new request, and lets
   * those in flight finish.
   */
  drain(): void;
  /**
   * Writes down, in this unit's database, that the front door issued a sign-in ticket for its
   * workspace (ADR-0362): the row without which no ticket signs anyone in here, whatever sealed
   * it. For the front door's maker alone; no request of the unit's own reaches it.
   */
  issueSignInTicket(ticket: { readonly id: string; readonly expiresAt: Date }): Promise<void>;
  /**
   * Releases everything the unit opened, in the order the role always closed them, and takes no
   * file from a request that outlived it: the listener's connection, the jobs all at once, the
   * plugins and their host, a thread of previews of its own, and the pool last. Called after
   * `drain`, once the requests in flight have finished.
   */
  close(): Promise<void>;
}

/**
 * Builds the unit of one database (ADR-0360): the pool, the files' store, the plugins where the
 * image carries some, the app with its feed, the listener on the database's channel, and the
 * worker's jobs where this process carries them. What differs between two units is in `config`:
 * the database's address and its pool, the secret, the origin, the workspace's name and the
 * bucket's prefix; and, where people sign in at a front door, in the reading of its own tickets
 * (`shared.frontDoor`). One that cannot be built leaves nothing open.
 */
export async function buildApiUnit(
  config: Config,
  logger: Logger,
  shared: ApiUnitShared = {},
): Promise<ApiUnit> {
  const database = createDatabase({
    connectionString: config.database.url,
    ca: config.database.ca,
    maxConnections: config.database.poolMax,
    connectTimeoutMs: SERVING_CONNECT_MS,
    applicationName: `${APP_NAME}-api`,
    over: shared.over,
  });
  // The previews for the pages and the plugins (ADR-0287), drawn in one thread that the first
  // picture starts: the process's where it shares one among its units, else this unit's own.
  const previews = new Previews({
    ...(shared.previewThread === undefined
      ? { worker: PREVIEW_WORKER }
      : { thread: shared.previewThread }),
    logger,
    cacheBytes: shared.previewCacheBytes,
  });
  try {
    await shared.before?.(database);
    return await wireApiUnit(config, logger, shared, database, previews);
  } catch (error) {
    // A unit that is not built holds nothing: the process goes on to build another without a
    // pool or a thread that nobody closes.
    await previews.close();
    await database.close();
    throw error;
  }
}

/** The unit over a pool that is open: every step of it in the order the role always took them. */
async function wireApiUnit(
  config: Config,
  logger: Logger,
  shared: ApiUnitShared,
  database: Database,
  previews: Previews,
): Promise<ApiUnit> {
  const userAgent = `${APP_NAME}/${APP_VERSION}`;
  const { frontDoor } = shared;
  // A unit people sign in to somewhere else, at the front door (ADR-0362), asks no provider who
  // they are, and so holds no provider's credentials.
  const signInElsewhere = shared.signInElsewhere === true || frontDoor !== undefined;
  const providers = signInElsewhere ? [] : identityProvidersOf(config.auth, userAgent);
  const organization = organizationOf(config, userAgent);
  const blobs = storeUntilClosed(
    await blobStoreOf(config, database, logger, userAgent),
    // One console's database is dropped by nothing the console runs.
    signInElsewhere ? () => database.ping() : undefined,
  );
  const quotas = quotasOf(config.quotas, config.limits.own, systemClock);
  const room = createFileRoom({ database, quotas });
  const plugins =
    config.plugins.dir === undefined
      ? undefined
      : await pluginsOf(config, database, blobs, logger, {
          previews,
          room,
          shared: shared.plugins,
          over: shared.over,
        });
  let shuttingDown = false;
  const { app, feed, readings } = createApi(config, {
    database,
    providers,
    frontDoor,
    organization,
    workspaceDirectory: workspaceDirectoryOf(config, userAgent),
    clock: systemClock,
    logger,
    isShuttingDown: () => shuttingDown,
    web: shared.web,
    blobs,
    room,
    plugins,
    previews,
    signInElsewhere,
    suspended: shared.suspended,
    nameElsewhere: shared.nameElsewhere,
    operates: shared.operates,
    renames: shared.renames,
    pictureCacheBytes: shared.pictureCacheBytes,
  });
  // What any process changes reaches this one's subscribers through the database's own channel.
  const listener = startEventListener({
    connectionString: config.database.url,
    ca: config.database.ca,
    logger,
    onNudge: (payload) => feed.nudge(payload),
    onMissed: () => feed.missed(),
    onAgentNudge: (accountId) => feed.agents.nudge(accountId),
    over: shared.over,
  });
  // A single-container install has no worker; the flag makes this process carry its work.
  const janitor = config.worker.inProcess
    ? new Janitor({
        database,
        clock: systemClock,
        logger,
        sessionHistoryDays: config.worker.sessionHistoryDays,
      })
    : undefined;
  janitor?.start(JANITOR_INTERVAL_MS);
  const eraser = config.worker.inProcess
    ? new Eraser({ database, clock: systemClock, logger, blobs: () => Promise.resolve(blobs) })
    : undefined;
  eraser?.start(ERASER_INTERVAL_MS);
  // The plugins' hooks and jobs run here when this process carries the worker (WORKER_IN_PROCESS).
  const streams =
    config.worker.inProcess && plugins !== undefined
      ? startPluginStreams(plugins, database, logger)
      : undefined;
  const archivist =
    config.worker.inProcess && config.worker.archiveAfterDays > 0
      ? new Archivist({
          database,
          clock: systemClock,
          logger,
          afterDays: config.worker.archiveAfterDays,
        })
      : undefined;
  archivist?.start(ARCHIVE_INTERVAL_MS);
  const transcriptArchivist =
    config.worker.inProcess && config.worker.transcriptAwayAfterDays > 0
      ? new TranscriptArchivist({
          database,
          clock: systemClock,
          logger,
          afterDays: config.worker.transcriptAwayAfterDays,
        })
      : undefined;
  transcriptArchivist?.start(ARCHIVE_INTERVAL_MS);
  const runCloser =
    config.worker.inProcess && config.worker.endRunsAfterHours > 0
      ? new RunCloser({
          database,
          clock: systemClock,
          logger,
          afterHours: config.worker.endRunsAfterHours,
        })
      : undefined;
  runCloser?.start(RUN_CLOSE_INTERVAL_MS);
  const runnerWatch = config.worker.inProcess
    ? new RunnerWatch({ database, clock: systemClock, logger })
    : undefined;
  runnerWatch?.start();
  const workspace = workspaceResolver(database, systemClock, config.workspace.name);
  if (config.auth !== undefined && !signInElsewhere) {
    void sayHowAdministratorsStand({
      database,
      workspaceId: async () => (await workspace()).id,
      formerAdmins: config.auth.formerAdmins ?? [],
      clock: systemClock,
      logger,
    });
  }
  const boardWakes = config.worker.inProcess
    ? new BoardWakes({
        database,
        workspaceId: async () => (await workspace()).id,
        clock: systemClock,
        logger,
        organizationPack: organizationPackOf(config.skills),
      })
    : undefined;
  boardWakes?.start();
  const sync = config.worker.inProcess ? readings.organization : undefined;
  if (sync !== undefined) {
    void sync.sync();
    sync.start(ORGANIZATION_SYNC_INTERVAL_MS);
  }
  // The Workspace's directory, where one is named (ADR-0242), the same way.
  const directorySync = config.worker.inProcess ? readings.directory : undefined;
  if (directorySync !== undefined) {
    void directorySync.sync();
    directorySync.start(DIRECTORY_SYNC_INTERVAL_MS);
  }

  let jobsEnded: Promise<unknown> | undefined;
  /** All at once: none begins a sweep by its timer while another's is waited for. */
  const endJobs = (): Promise<unknown> => {
    jobsEnded ??= Promise.all([
      eraser?.close(),
      janitor?.close(),
      archivist?.close(),
      transcriptArchivist?.close(),
      runCloser?.close(),
      runnerWatch?.close(),
      boardWakes?.close(),
      sync?.close(),
      directorySync?.close(),
      streams?.close(),
    ]);
    return jobsEnded;
  };

  return {
    fetch: app.fetch,
    signIn: (frontDoor?.providers ?? providers).map((provider) => provider.key),
    drain() {
      shuttingDown = true;
      feed.close();
      // Beside the requests, which may take the whole grace to finish, a connection nobody asks
      // anything on among them. How it went is `close`'s to say.
      endJobs().catch(() => undefined);
    },
    issueSignInTicket: (ticket) =>
      issueSignInTicket(database, { ...ticket, now: systemClock.now() }),
    async close() {
      blobs.close();
      await listener.close();
      await endJobs();
      await plugins?.stop();
      await previews.close();
      await database.close();
    },
  };
}

/** The build of the default UI the configuration names, read once for the process; none where it names none. */
export async function webRootOf(
  config: Pick<Config, "web">,
  logger: Logger,
  page?: WebPage,
): Promise<WebRoot | undefined> {
  if (config.web.root === undefined) {
    return undefined;
  }
  let web: WebRoot;
  try {
    web = await loadWebRoot(config.web.root, page);
  } catch (error) {
    if (error instanceof WebRootError) {
      // A setting that points at the wrong place, not a failure of the process.
      throw new ConfigError([`WEB_ROOT: ${error.message}`]);
    }
    throw error;
  }
  logger.info({ files: web.files }, "serving the UI");
  return web;
}

/** Holds the directory the packs served from this machine are read from to being one, where one is named. */
export async function checkSkillsDirectory(
  config: Pick<Config, "skills">,
  logger: Logger,
): Promise<void> {
  if (config.skills.directory === undefined) {
    return;
  }
  // A setting that points at the wrong place, not a failure of the process; a pack that is
  // not there is found out when it is read.
  const info = await stat(config.skills.directory).catch(() => undefined);
  if (info === undefined || !info.isDirectory()) {
    throw new ConfigError([
      `SKILLS_DIR: not a directory that can be read: ${config.skills.directory}`,
    ]);
  }
  logger.info(
    { directory: config.skills.directory },
    "packs served from this machine are read from the directory",
  );
}

/**
 * The composition root of the `api` role: reads what the process holds once, builds the unit of
 * its one database, serves HTTP, and owns shutdown. Resolves when the process has shut down,
 * within its grace (`withinGrace`).
 */
export function runApi(
  config: Config,
  logger: Logger,
  stopped: Promise<Signalled> = shutdownSignal(),
): Promise<void> {
  return withinGrace({ stopped, graceMs: config.http.shutdownGraceMs, logger }, (stop) =>
    serveUntil(stop, config, logger),
  );
}

async function serveUntil(stop: Stop, config: Config, logger: Logger): Promise<void> {
  // What the entry point listened for before this module was loaded (stop.ts): a signal that
  // comes while the role still starts ends it once it has started.
  const web = await webRootOf(config, logger);
  await checkSkillsDirectory(config, logger);
  const unit = await buildApiUnit(config, logger, { web, over: stop.over });
  let server: Awaited<ReturnType<typeof startServer>>;
  try {
    server = await startServer({
      fetch: unit.fetch,
      host: config.http.host,
      port: config.http.port,
      keepAliveMs: config.http.keepAliveMs,
      requestTimeoutMs: config.http.requestTimeoutMs,
      logger,
    });
  } catch (error) {
    // The port could not be taken. What the unit holds open would keep a process that serves
    // nobody, and whatever runs it would never see it end.
    stop.failed(error);
    unit.drain();
    await unit.close();
    throw error;
  }
  logger.info(
    {
      host: config.http.host,
      port: server.port,
      worker: config.worker.inProcess,
      signIn: unit.signIn,
    },
    "api listening",
  );

  const signal = await untilStopped(stop.told);
  logger.info({ signal }, "shutting down");
  // Readiness fails from here on; the feed lets its streams go, the listener stops accepting,
  // requests in flight finish.
  unit.drain();
  await server.close(stop.over);
  await unit.close();
  logger.info("shutdown complete");
}

/** How often the plugins' hooks are dispatched, and their jobs looked at. */
export const PLUGIN_DISPATCH_INTERVAL_MS = 5_000;
export const PLUGIN_SCHEDULE_INTERVAL_MS = 60_000;
/** How often the records past their collection's retention are removed. */
export const PLUGIN_RETENTION_INTERVAL_MS = 60 * 60_000;

/** What works for the plugins by the clock and from the feed, none of it started. */
function pluginStreamsOf(plugins: Plugins, database: Database, logger: Logger) {
  const workspace = () => plugins.workspace();
  const clock = systemClock;
  return {
    dispatcher: new PluginDispatcher({ database, workspace, plugins, clock, logger }),
    scheduler: new PluginScheduler({ database, workspace, plugins, clock, logger }),
    retention: new PluginRetention({ plugins, clock, logger }),
    notices: new PluginNotices({ plugins, clock, logger }),
  };
}

/**
 * One pass of the plugins' hooks, jobs and retention, and of their notices where `tellsNotices`:
 * what a workspace that is quiet gets in place of the timers below (ADR-0372). One that fails is
 * its own line in the log, and the next pass's work.
 */
export async function passPluginStreams(
  plugins: Plugins,
  database: Database,
  logger: Logger,
  tellsNotices: boolean,
): Promise<void> {
  const streams = pluginStreamsOf(plugins, database, logger);
  await Promise.all([
    streams.dispatcher.dispatch(),
    streams.scheduler.tick(),
    streams.retention.sweep(),
    tellsNotices ? streams.notices.sweep() : undefined,
  ]);
}

/**
 * The plugins' hooks and jobs (docs/specs/plugins/events-hooks-and-jobs.md, "Events, hooks and
 * jobs"): the dispatcher and the scheduler on their timers, in whichever role carries the worker's
 * work.
 */
export function startPluginStreams(
  plugins: Plugins,
  database: Database,
  logger: Logger,
  scheduleEveryMs: number = PLUGIN_SCHEDULE_INTERVAL_MS,
): { close(): Promise<void> } {
  const { dispatcher, scheduler, retention, notices } = pluginStreamsOf(plugins, database, logger);
  dispatcher.start(PLUGIN_DISPATCH_INTERVAL_MS);
  scheduler.start(scheduleEveryMs);
  retention.start(PLUGIN_RETENTION_INTERVAL_MS);
  void retention.sweep();
  notices.start(NOTICES_INTERVAL_MS, NOTICES_AFTER_START_MS);
  return {
    async close() {
      await Promise.all([
        dispatcher.close(),
        scheduler.close(),
        retention.close(),
        notices.close(),
      ]);
    },
  };
}

/**
 * The plugins of this deployment (docs/specs/plugins.md): read from the directory the image installed
 * them into, loaded into a host of their own under Node's permission model, and taken stock of. A
 * directory that is not there is a setting to fix; a plugin that does not read or load is failed with
 * its reasons, and the console boots on.
 */
export async function pluginsOf(
  config: Config,
  database: Database,
  blobs: BlobStore,
  logger: Logger,
  options: Pick<BuildPluginsOptions, "previews" | "room" | "shared"> & {
    /** Said by every role that is told to stop, or that it has no such end. */
    readonly over: Stop["over"] | undefined;
  },
): Promise<Plugins> {
  const { plugins, host, image } = await buildPlugins(config, database, blobs, logger, options);
  try {
    await host.start();
  } catch (error) {
    logger.error(
      { err: error },
      "the plugin host could not be started; every plugin is unavailable",
    );
  }
  try {
    await plugins.start();
  } catch (error) {
    // Whoever builds this goes on without it, and maybe with another workspace's: no host stays.
    await plugins.stop();
    throw error;
  }
  if (options.shared === undefined) {
    logger.info(
      {
        plugins: image.discovery.plugins.map((plugin) => plugin.key),
        failed: image.discovery.failed.map((plugin) => plugin.key),
        directory: image.dir,
      },
      "plugins read",
    );
  }
  return plugins;
}

export interface BuildPluginsOptions {
  /** The compiled host; another where the console runs from its sources, as its tests do. */
  readonly hostEntry?: string | undefined;
  /**
   * Whether the role calls the workspace by its configured name, as it does where left out. The
   * `api` and the `worker` are given the name (deploy/README.md); `migrate` is not, and a board
   * renamed to the image's default until the api has started is what it must not leave.
   */
  readonly renames?: boolean | undefined;
  /** The previews of pictures, for a plugin that reads a file's; none is drawn where left out, as in `migrate`. */
  readonly previews?: Previews | undefined;
  /** The room for the workspace's files, which a file uploaded for a plugin asks for as every other does (ADR-0365); none is asked where left out, as in the roles nobody uploads to. */
  readonly room?: FileRoom | undefined;
  /** How long the plugins' migrations wait for the migrations' lock, where the role has longer than one that serves. */
  readonly lockWaitMs?: number | undefined;
  /** How long a session of a plugin's role waits to be let in, where the role has longer than one that serves. */
  readonly connectTimeoutMs?: number | undefined;
  /** What the process read once for every workspace it serves (ADR-0372), in place of the directory. */
  readonly shared?: SharedPlugins | undefined;
  /**
   * The end of the time the process has once it is told to stop: the plugins' sessions at the
   * database are cut off then. None where left out, as in `migrate`, which ends with its work.
   */
  readonly over?: Stop["over"] | undefined;
}

/**
 * The plugins with their host, read and wired and not yet started: what the api and worker
 * roles start and take stock of, and what the migrate role runs the upgrades in, so that an
 * upgrade asks of `ctx` what a job asks of it.
 */
export async function buildPlugins(
  config: Config,
  database: Database,
  blobs: BlobStore,
  logger: Logger,
  options: BuildPluginsOptions = {},
): Promise<{ plugins: Plugins; host: PluginHost; image: PluginImage }> {
  const { previews, shared } = options;
  const image = shared?.catalogue.image ?? (await readPluginImage(config.plugins.dir));
  const { discovery } = image;
  const holder: { current: Plugins | undefined } = { current: undefined };
  const host = new PluginHost({
    entry: options.hostEntry ?? shared?.catalogue.entry ?? HOST_ENTRY,
    allowRead: image.allowRead,
    env: config.plugins.hostEnv,
    logger,
    startMs: shared?.catalogue.startMs,
    // The plugins' calls on ctx hold half the role's pool at most (ADR-0239): the pool as it is,
    // where a process keeps a smaller one for each of several workspaces.
    contextCallsAtOnce: contextCallsAtOnceFor(
      shared === undefined ? config.database.poolMax : database.maxConnections,
    ),
    onDemand:
      shared === undefined
        ? undefined
        : {
            room: shared.catalogue.room,
            holder: shared.holder,
            described: shared.catalogue.described,
            waitMs: shared.placeWaitMs,
          },
    onThreadEnded: (...end) => holder.current?.threadEnded(...end),
    onContext: (call) =>
      holder.current === undefined
        ? Promise.reject(new Error("the plugins are not started"))
        : holder.current.contextHandler(call),
  });
  // What is read for a plugin counts against its host's share, where it has one.
  const came = (plugin: string, what: Came) => host.came(plugin, what);
  const plugins = new Plugins({
    database,
    workspace: workspaceResolver(
      database,
      systemClock,
      config.workspace.name,
      // Among several workspaces, what serves one or does its jobs has called it by its name.
      (options.renames ?? true) && shared === undefined,
    ),
    host,
    suspended: shared?.suspended,
    discovery,
    memoryMb: config.plugins.memoryMb,
    secrets:
      config.auth === undefined
        ? undefined
        : createSecrets(config.auth.secret, config.auth.previousSecret),
    records: new RecordStore({
      database,
      blobs,
      clock: systemClock,
      fileBytesAtMost: config.plugins.fileBytesAtMost,
      room: options.room,
    }),
    // How many plugins the workspace has on at most (ADR-0365), read as one is turned on.
    pluginsAtMost: () => quotasOf(config.quotas, config.limits.own, systemClock).plugins,
    blobs,
    previews,
    sql:
      shared !== undefined && shared.roles === undefined
        ? undefined
        : new PluginSqlService({
            database,
            connectionString: config.database.url,
            ca: config.database.ca,
            logger,
            lockWaitMs: options.lockWaitMs,
            connectTimeoutMs: options.connectTimeoutMs,
            roles: shared?.roles,
            keepsFit: shared?.keepsFit,
            over: options.over,
            came,
          }),
    clock: systemClock,
    logger,
    outbound: new Outbound({ clock: systemClock, logger, came, ...shared?.outbound }),
    publicUrl: config.auth?.publicUrl,
    failedForMs: shared?.catalogue.failedForMs,
    told:
      shared === undefined
        ? undefined
        : { by: shared.catalogue.told, as: (key) => `${shared.holder} ${key}` },
  });
  holder.current = plugins;
  return { plugins, host, image };
}

/** The organization at the git host, read through the app the configuration names, or none. */
export function organizationOf(
  config: Config,
  userAgent: string,
): OrganizationDirectory | undefined {
  const github = config.auth?.github;
  if (github?.organization === undefined) {
    return undefined;
  }
  return createGitHubOrganization({
    apiUrl: github.apiUrl,
    organization: github.organization.name,
    appId: github.organization.appId,
    privateKey: github.organization.privateKey,
    userAgent,
    clock: systemClock,
  });
}
