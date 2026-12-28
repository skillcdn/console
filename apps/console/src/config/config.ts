import { readFileSync } from "node:fs";
import { MAX_TOKEN_DAYS, takenText } from "@skillcdn/console/api";
import { type Address, MAX_ADDRESS_LENGTH, parseAddress } from "@skillcdn/core";
import * as z from "zod";
import { type Cidr, parseCidr } from "../http/client-address.js";
import { type PlaceHeaders, PROXY_HEADER_PRESETS } from "../http/client-place.js";
import type { QuotasSaid } from "../quotas.js";
import { DEFAULT_LIMIT_SET, type LimitSets, type Protect, parseLimitSets } from "./limit-sets.js";

// The only module that reads the environment. Contract: .env.example and deploy/README.md.

/** Variables that may arrive as `NAME_FILE`, so that container secret mounts work. */
const SECRET_NAMES = [
  "DATABASE_URL",
  "CONTROL_DATABASE_URL",
  "DATABASE_CA",
  "GITHUB_CLIENT_SECRET",
  "GITHUB_APP_PRIVATE_KEY",
  "GOOGLE_CLIENT_SECRET",
  "AUTH_SECRET",
  "AUTH_SECRET_PREVIOUS",
  "S3_SECRET_ACCESS_KEY",
  "S3_SESSION_TOKEN",
  "ADOPT_DATABASE_URL",
  "ADOPT_AUTH_SECRET",
] as const;
/** What signing in needs of itself, whichever providers there are. */
const SIGN_IN_NAMES = ["PUBLIC_URL", "AUTH_SECRET"] as const;
/** What each provider needs: both, or neither. */
const PROVIDER_NAMES = {
  gh: ["GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET"],
  google: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
} as const;
/** What reading the organization at the git host needs (ADR-0022): all three, or none. */
const ORGANIZATION_NAMES = ["GITHUB_APP_ID", "GITHUB_APP_PRIVATE_KEY", "GITHUB_ORG"] as const;
/** What a bucket needs: both, or neither. */
const BUCKET_NAMES = ["S3_ENDPOINT", "S3_BUCKET"] as const;
/** The pair of keys, where the credentials are keys: both, or neither. */
const KEY_NAMES = ["S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"] as const;
/** What is read only with a bucket configured. */
const BUCKET_EXTRAS = [
  "S3_CREDENTIALS",
  "S3_REGION",
  "S3_SESSION_TOKEN",
  "S3_KEY_PREFIX",
  "S3_PATH_STYLE",
] as const;
/**
 * Where the platform says it hands the container its credentials (ADR-0018): the variables are
 * the platform's own, read only with `S3_CREDENTIALS=platform`, the relative one at the
 * platform's fixed address.
 */
const PLATFORM_URI_NAMES = [
  "AWS_CONTAINER_CREDENTIALS_RELATIVE_URI",
  "AWS_CONTAINER_CREDENTIALS_FULL_URI",
] as const;
const PLATFORM_CREDENTIALS_ORIGIN = "http://169.254.170.2";
/** Shorter than this, a secret is guessable enough to be a mistake. */
const MIN_SECRET_LENGTH = 32;
/**
 * What is not read where the deployment holds several workspaces (ADR-0363), each a mistake
 * there and not a setting: who is in a workspace is listed in it, so nothing of the deployment
 * lets anyone into all of them.
 */
const NOT_WITH_WORKSPACES = [
  "ADMINS",
  "GITHUB_APP_ID",
  "GITHUB_APP_PRIVATE_KEY",
  "GITHUB_ORG",
  "GOOGLE_WORKSPACE_DOMAIN",
] as const;
/**
 * What says something of the one console there is, and is read by nothing where there are several,
 * each with what says it of a workspace there: refused, so that nobody waits for what it says.
 */
const OF_ONE_CONSOLE = {
  DATABASE_POOL_MAX:
    "WORKSPACE_POOL_MAX says how many connections a process keeps for each workspace",
  WORKSPACE_NAME:
    "each workspace has a name of its own, given as it is made (admin workspace new --name)",
} as const;
/** What is read only where it does. */
const WORKSPACES_NAMES = [
  "WORKSPACE_HOST_PATTERN",
  "WORKSPACE_CONNECTION_LIMIT",
  "WORKSPACE_POOL_MAX",
  "WORKSPACE_IDLE_SECONDS",
  "WORKSPACES_AWAKE_AT_MOST",
  "ADOPT_DATABASE_URL",
  "ADOPT_AUTH_SECRET",
  "WORKSPACES_PLUGIN_HOSTS_AT_MOST",
] as const;
/**
 * How many connections a workspace's role may hold at once, unless the deployment says: what two
 * `api`, a `worker` with plugins, a `migrate` and a `runner` hold at their defaults, while a
 * rollout has the new processes up before the old ones end.
 */
const WORKSPACE_CONNECTION_LIMIT = 50;
/** How many of them a process serving a workspace keeps for it, unless the deployment says. */
const WORKSPACE_POOL_MAX = 4;
/** How many a process that does the worker's work holds for a workspace whose jobs it runs. */
export const WORKER_POOL_MAX = 4;
/**
 * The `runner` role at the database of a workspace whose accounts it runs: what it writes of them
 * itself, and the API it asks in its own process, which has one more that listens (ADR-0380).
 * Together no more than the least limit a deployment may set.
 */
export const RUNNER_POOL_MAX = 1;
export const RUNNER_API_POOL_MAX = 2;
/** How long a workspace nobody asks anything of stays built in a process, unless it says. */
const WORKSPACE_IDLE_SECONDS = 300;
/** How many workspaces a process keeps built at once, unless it says. */
const WORKSPACES_AWAKE_AT_MOST = 100;
/** How many plugin hosts a process has up at once, every workspace's together, unless it says. */
const WORKSPACES_PLUGIN_HOSTS_AT_MOST = 8;

const integer = (fallback: number, min: number, max: number) =>
  z.coerce.number().int().min(min).max(max).default(fallback);

const flag = (fallback: boolean) =>
  z
    .enum(["true", "false"])
    .default(fallback ? "true" : "false")
    .transform((value) => value === "true");

const headerName = (fallback: string) =>
  z
    .string()
    .regex(/^[A-Za-z0-9-]{1,64}$/, "must be a header name")
    .default(fallback)
    .transform((value) => value.toLowerCase());

/** A header named by the operator, or none. */
const optionalHeaderName = z
  .string()
  .regex(/^[A-Za-z0-9-]{1,64}$/, "must be a header name")
  .transform((value) => value.toLowerCase())
  .optional();

const origin = z
  .url({ protocol: /^https?$/ })
  .refine((value) => {
    // Checks run even when an earlier one failed. What is not a URL was reported already.
    if (!URL.canParse(value)) {
      return true;
    }
    const url = new URL(value);
    return url.pathname === "/" && url.search === "" && url.hash === "" && url.username === "";
  }, "must be an origin such as https://console.example.com, without a path")
  .transform((value) => new URL(value).origin);

/** A domain name, as a Workspace is known by: lowercase, without a dot at either end. */
const domainName = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/,
    "must be a domain such as example.com",
  );

/** A comma-separated list of networks in CIDR notation; a bare address means just that address. */
const cidrList = z
  .string()
  .default("")
  .transform((value, context) => {
    const networks: Cidr[] = [];
    for (const entry of value.split(",").filter((part) => part.trim().length > 0)) {
      const parsed = parseCidr(entry);
      if (parsed === undefined) {
        context.addIssue({
          code: "custom",
          message: "must be a list of addresses or CIDR networks",
        });
        return z.NEVER;
      }
      networks.push(parsed);
    }
    return networks;
  });

/** A comma-separated list of logins at the git host, or of addresses at Google, as each spells one (ADMINS, given up: ADR-0244). */
const loginList = z
  .string()
  .default("")
  .transform((value, context) => {
    const logins: string[] = [];
    for (const entry of value.split(",").map((part) => part.trim())) {
      if (entry.length === 0) {
        continue;
      }
      if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$|^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(entry)) {
        context.addIssue({
          code: "custom",
          message: "must be a list of logins or email addresses",
        });
        return z.NEVER;
      }
      logins.push(entry);
    }
    return logins;
  });

/** What an address may say of where and as whom, which only its part before the `?` may. */
const ADDRESS_PARAMETERS_REFUSED = [
  "host",
  "hostaddr",
  "port",
  "user",
  "password",
  "dbname",
  "service",
] as const;

/**
 * Whether the address of a workspace's database can be made from this one (ADR-0364), by putting
 * the workspace's database, role and password in place of its own: one host, a user and a
 * password before it, a database after it, and nothing among its parameters that the driver
 * would read over them. A socket's path, several hosts, or a user among the parameters are read
 * by the driver and not by whatever rewrites the address, which would then sign in to a
 * workspace's database as somebody else, or fail halfway through a making.
 */
function rewritableAddress(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  const database = url.pathname.slice(1);
  return (
    url.hostname !== "" &&
    !url.hostname.includes(",") &&
    url.username !== "" &&
    url.password !== "" &&
    database !== "" &&
    !database.includes("/") &&
    ADDRESS_PARAMETERS_REFUSED.every((name) => !url.searchParams.has(name))
  );
}

const environmentSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("production"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),

  HOST: z.string().min(1).default("0.0.0.0"),
  PORT: integer(11199, 1, 65_535),
  SHUTDOWN_GRACE_SECONDS: integer(20, 1, 600),
  HTTP_KEEP_ALIVE_SECONDS: integer(65, 1, 3600),
  HTTP_REQUEST_TIMEOUT_SECONDS: integer(60, 1, 3600),
  ACCESS_LOG: flag(true),

  TRUSTED_PROXIES: cidrList,
  CLIENT_IP_HEADER: optionalHeaderName,
  CLIENT_COUNTRY_HEADER: optionalHeaderName,
  CLIENT_REGION_HEADER: optionalHeaderName,
  CLIENT_CITY_HEADER: optionalHeaderName,
  PROXY_HEADERS: z
    .enum(Object.keys(PROXY_HEADER_PRESETS) as [keyof typeof PROXY_HEADER_PRESETS])
    .optional(),
  REQUEST_ID_HEADER: headerName("x-request-id"),

  DATABASE_URL: z
    .string()
    .regex(/^postgres(ql)?:\/\//, "must be a postgres:// connection string")
    .optional(),
  /** The control database of a deployment that holds several workspaces (ADR-0363), in place of DATABASE_URL. */
  CONTROL_DATABASE_URL: z
    .string()
    .regex(/^postgres(ql)?:\/\//, "must be a postgres:// connection string")
    .refine(
      (value) => !/^postgres(ql)?:\/\//.test(value) || rewritableAddress(value),
      "must name one host, with a user and a password before it and a database after it, as postgres://user:password@host:5432/database, and none of them among its parameters: the address of each workspace's database is made from it",
    )
    .optional(),
  WORKSPACE_HOST_PATTERN: z
    .string()
    .trim()
    .toLowerCase()
    .regex(
      /^(?=.{1,200}$)\{label\}(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/,
      "must be {label} and a domain after it, such as {label}.console.example.com",
    )
    .optional(),
  WORKSPACE_CONNECTION_LIMIT: z.coerce.number().int().min(4).max(10_000).optional(),
  WORKSPACE_POOL_MAX: z.coerce.number().int().min(1).max(200).optional(),
  WORKSPACE_IDLE_SECONDS: z.coerce.number().int().min(1).max(86_400).optional(),
  WORKSPACES_AWAKE_AT_MOST: z.coerce.number().int().min(1).max(10_000).optional(),
  /** What `admin workspace adopt` is handed of the single console it takes in (ADR-0370), for that one run. */
  ADOPT_DATABASE_URL: z
    .string()
    .regex(/^postgres(ql)?:\/\//, "must be a postgres:// connection string")
    .refine(
      (value) => URL.canParse(value),
      "must be an address, with what is no letter or digit in its password written as %XX",
    )
    .optional(),
  ADOPT_AUTH_SECRET: z
    .string()
    .min(MIN_SECRET_LENGTH, `must be at least ${MIN_SECRET_LENGTH} characters`)
    .optional(),
  // Two at least: a plugin that calls another has both up at once.
  WORKSPACES_PLUGIN_HOSTS_AT_MOST: z.coerce.number().int().min(2).max(1_000).optional(),
  DATABASE_POOL_MAX: integer(10, 1, 200),
  DATABASE_CA: z
    .string()
    .regex(
      /^(?:-----BEGIN CERTIFICATE-----\r?\n[A-Za-z0-9+/=\r\n]+-----END CERTIFICATE-----\s*)+$/,
      "must be one or more certificates in PEM",
    )
    .optional(),

  WORKSPACE_NAME: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .superRefine(takenText("line"))
    .default("Console"),
  WORKER_IN_PROCESS: flag(false),
  TASK_ARCHIVE_AFTER_DAYS: integer(30, 0, 3650),
  RUN_ENDED_AFTER_HOURS: integer(12, 0, 8760),
  // Never sooner than the thirty days an administrator reads a transcript through the console
  // (ADR-0230): what is put away is read there no more.
  TRANSCRIPT_PUT_AWAY_AFTER_DAYS: integer(30, 0, 3650).refine(
    (days) => days === 0 || days >= 30,
    "must be 0, which puts no month away, or 30 or more",
  ),
  PROJECT_FILE_BYTES_AT_MOST: z.coerce
    .number()
    .int()
    .min(1)
    .max(Number.MAX_SAFE_INTEGER)
    .optional(),
  /** The named sets of bounds (ADR-0365), a JSON document read by `parseLimitSets`. */
  WORKSPACE_LIMIT_SETS: z.string().optional(),

  PUBLIC_URL: origin.optional(),
  GITHUB_WEB_URL: origin.default("https://github.com"),
  GITHUB_API_URL: z
    .url({ protocol: /^https?$/ })
    .transform((value) => value.replace(/\/+$/, ""))
    .default("https://api.github.com"),
  GITHUB_CLIENT_ID: z
    .string()
    .regex(/^[A-Za-z0-9._-]{1,64}$/, "must be the app's client id")
    .optional(),
  GITHUB_CLIENT_SECRET: z.string().min(1).optional(),
  GITHUB_APP_ID: z
    .string()
    .regex(/^[A-Za-z0-9._-]{1,64}$/, "must be the app's id, or its client id")
    .optional(),
  GITHUB_APP_PRIVATE_KEY: z
    .string()
    .regex(
      /^-----BEGIN (?:RSA )?PRIVATE KEY-----\r?\n[A-Za-z0-9+/=\r\n]+-----END (?:RSA )?PRIVATE KEY-----\s*$/,
      "must be the app's private key in PEM",
    )
    .optional(),
  GITHUB_ORG: z
    .string()
    .regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/, "must be the organization's login at the host")
    .optional(),
  GOOGLE_CLIENT_ID: z
    .string()
    .regex(/^[A-Za-z0-9._-]{1,128}$/, "must be the client id")
    .optional(),
  GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
  GOOGLE_WORKSPACE_DOMAIN: domainName.optional(),
  AUTH_SECRET: z
    .string()
    .min(MIN_SECRET_LENGTH, `must be at least ${MIN_SECRET_LENGTH} characters`)
    .optional(),
  /** The secret the deployment had before, read beside the current one while a rotation lasts (ADR-0127). */
  AUTH_SECRET_PREVIOUS: z
    .string()
    .min(MIN_SECRET_LENGTH, `must be at least ${MIN_SECRET_LENGTH} characters`)
    .optional(),
  ADMINS: loginList,
  SESSION_TTL_DAYS: integer(30, 1, 365),
  SESSION_HISTORY_DAYS: integer(90, 0, 3650),
  TOKEN_DAYS_AT_MOST: z.coerce.number().int().min(1).max(MAX_TOKEN_DAYS).optional(),

  WEB_ROOT: z.string().min(1).optional(),

  SKILLCDN_URL: origin.default("https://skillcdn.ai"),
  SKILLS_ADDRESS: z.string().trim().min(1).max(MAX_ADDRESS_LENGTH).optional(),
  SKILLS_DIR: z.string().min(1).optional(),
  /** The plugins the image installed (docs/specs/plugins.md); unset, there are none. */
  PLUGINS_DIR: z.string().min(1).optional(),
  PLUGIN_MEMORY_MB_AT_MOST: integer(256, 64, 8192),
  PLUGIN_FILE_BYTES_AT_MOST: z.coerce.number().int().positive().optional(),

  RUNNER_DATA_DIR: z.string().min(1).optional(),
  RUNNER_REGISTRY_URL: z
    .url({ protocol: /^https?$/ })
    .transform((value) => value.replace(/\/+$/, ""))
    .default("https://registry.npmjs.org"),
  RUNNER_CALLS_AT_ONCE: integer(8, 1, 1000),
  RUNNER_CALLS_A_WORKSPACE: integer(4, 1, 1000),

  S3_ENDPOINT: origin.optional(),
  S3_BUCKET: z
    .string()
    .regex(
      /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/,
      "must be a bucket name: lowercase letters, digits, dots and hyphens",
    )
    .optional(),
  S3_REGION: z
    .string()
    .regex(/^[a-z0-9-]{1,64}$/, "must be a region name such as us-east-1")
    .optional(),
  S3_ACCESS_KEY_ID: z
    .string()
    .regex(/^\S{1,128}$/, "must be an access key id")
    .optional(),
  S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
  S3_SESSION_TOKEN: z.string().min(1).optional(),
  S3_KEY_PREFIX: z
    .string()
    .regex(
      /^(?:[A-Za-z0-9._-]+\/)*(?:[A-Za-z0-9._-]+)?$/,
      "must be folders such as console/, of letters, digits, dots, hyphens and underscores",
    )
    .transform((value) => (value.length === 0 || value.endsWith("/") ? value : `${value}/`))
    .optional(),
  S3_PATH_STYLE: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
  S3_CREDENTIALS: z.enum(["keys", "platform"]).optional(),
  // The platform's own, checked only when they are read: a platform sets them for its own
  // reasons, and a console on keys must not mind their shape.
  AWS_CONTAINER_CREDENTIALS_RELATIVE_URI: z.string().optional(),
  AWS_CONTAINER_CREDENTIALS_FULL_URI: z.string().optional(),
  AWS_CONTAINER_AUTHORIZATION_TOKEN: z.string().optional(),
  AWS_CONTAINER_AUTHORIZATION_TOKEN_FILE: z.string().optional(),
});

export interface AuthConfig {
  /** The origin people use: where a provider sends them back, and what requests that change something come from. */
  readonly publicUrl: string;
  /** The app the operator registered at the git host; nothing when people do not sign in there. */
  readonly github:
    | {
        readonly clientId: string;
        readonly clientSecret: string;
        /** Where people use the host in a browser. */
        readonly webUrl: string;
        /** Where the host's API is. */
        readonly apiUrl: string;
        /**
         * The organization at the host whose members are in, read through the app installed on
         * it (ADR-0022); nothing when none is named, and then only the listings and the
         * administrators named let people in at the host.
         */
        readonly organization:
          | {
              readonly name: string;
              /** The app's id, or its client id: what signs for the app. */
              readonly appId: string;
              /** The app's private key, as PEM. */
              readonly privateKey: string;
            }
          | undefined;
      }
    | undefined;
  /** The client the operator registered at Google; nothing when people do not sign in there. */
  readonly google:
    | {
        readonly clientId: string;
        readonly clientSecret: string;
        /** The Workspace domain offered at the account picker, and whose accounts are members. */
        readonly domain: string | undefined;
      }
    | undefined;
  /** What travels through a browser between two requests is sealed with, and everything the console keeps sealed. */
  readonly secret: string;
  /**
   * The secret the deployment had before (ADR-0127): what it sealed is still opened, nothing is
   * sealed with it, and the `migrate` role's `reseal` seals what is left under it again. Unset
   * but while a rotation lasts.
   */
  readonly previousSecret?: string | undefined;
  /**
   * The logins `ADMINS` still names, a setting given up (ADR-0244): those nobody has signed in
   * with are listed as administrators once, as `admin grant` lists them, and the setting is
   * otherwise read for a warning alone. Administrators are the database's, made with
   * `admin grant` and on the People page.
   */
  readonly formerAdmins?: readonly string[] | undefined;
  /** The Workspace domains whose accounts are members, as their provider vouches for them. */
  readonly domains: readonly string[];
  /** How long a browser stays signed in without being used. */
  readonly sessionTtlMs: number;
  /** How long a session that ended is kept as a past sign-in (ADR-0256); 0 keeps none. */
  readonly sessionHistoryMs: number;
  /** The most days a token may be good for, when the organization requires an expiry. */
  readonly tokenDaysAtMost?: number | undefined;
}

/**
 * What requests to the bucket are signed with: the pair from configuration, or the credentials
 * the platform hands the container at an endpoint of its own, renewed by it (ADR-0018).
 */
export type BucketCredentialsConfig =
  | {
      readonly kind: "keys";
      readonly accessKeyId: string;
      readonly secretAccessKey: string;
      /** With temporary credentials, the token that comes with them. */
      readonly sessionToken: string | undefined;
    }
  | {
      readonly kind: "platform";
      /** Where the platform answers. */
      readonly url: string;
      /** What the request carries as `Authorization`, where the platform wants one; or the file it is read from each time. */
      readonly authorization: string | undefined;
      readonly authorizationFile: string | undefined;
    };

/** The bucket files are kept in, through the S3 API (ADR-0016). */
export interface BucketConfig {
  /** The origin of the store, such as `https://s3.us-east-1.amazonaws.com`. */
  readonly endpoint: string;
  readonly bucket: string;
  /** The region the signature names; `us-east-1` where the store has none. */
  readonly region: string;
  readonly credentials: BucketCredentialsConfig;
  /** What every key begins with: empty, or folders ending with a slash. */
  readonly keyPrefix: string;
  /** The bucket in the path (`endpoint/bucket/key`), or in the host (`bucket.endpoint/key`). */
  readonly pathStyle: boolean;
}

export interface Config {
  readonly environment: "development" | "test" | "production";
  readonly logLevel: string;
  readonly http: {
    readonly host: string;
    readonly port: number;
    readonly shutdownGraceMs: number;
    /** How long an idle connection is kept open. Must outlast the idle timeout of a proxy in front. */
    readonly keepAliveMs: number;
    /** How long a client may take to send one complete request. */
    readonly requestTimeoutMs: number;
    readonly accessLog: boolean;
    /** Peers whose forwarding headers are believed. Empty: nobody's are. */
    readonly trustedProxies: readonly Cidr[];
    /** Lowercase name of the header in which a trusted proxy passes the client address. */
    readonly clientIpHeader: string;
    /** The lowercase names of the headers in which a trusted proxy names the client's place (ADR-0241). */
    readonly clientPlaceHeaders: PlaceHeaders;
    /** Lowercase name of the header in which a trusted proxy passes its request id. */
    readonly requestIdHeader: string;
  };
  readonly database: {
    readonly url: string;
    readonly poolMax: number;
    /**
     * The authority the server's certificate is checked against, as PEM, where the platform's is
     * its own; the host name is checked as well, as `sslmode=verify-full` does. Unset: the URL's
     * own parameters decide.
     */
    readonly ca: string | undefined;
  };
  readonly workspace: {
    /** What the board is called, on its pages. */
    readonly name: string;
  };
  readonly worker: {
    /** Whether the `api` role runs the worker's loop as well, for a single-container install. */
    readonly inProcess: boolean;
    /** How many days after a task was done or dropped the console puts it away (ADR-0029); 0 never. */
    readonly archiveAfterDays: number;
    /** How many hours a run goes unheard, and not waiting for an answer, before the console ends it (ADR-0041); 0 never. */
    readonly endRunsAfterHours: number;
    /** How many days after a month's last session ended the console puts the month of the transcript away (ADR-0230); 0 never. */
    readonly transcriptAwayAfterDays: number;
    /** How many days the sweep keeps a session that ended, as a past sign-in (ADR-0256); 0 keeps none. */
    readonly sessionHistoryDays: number;
  };
  /** The bounds the deployment sets beyond the package's own; each nothing where it set none. */
  readonly quotas: QuotasSaid & {
    /** How many bytes the files of one project may hold together: handed in, put in comments and on decisions, and attached to pages. */
    readonly fileBytesPerProject: number | undefined;
  };
  /**
   * The named sets of bounds the deployment wrote (ADR-0365), none where it wrote none;
   * what one workspace's row says of its own beyond its set, until a moment or without end, which
   * a console over its one database never has; and what the set in force lets the console take of
   * one process in a minute, nothing where it says nothing. `quotas` above already carries the
   * bounds of the set in force: `default` for a console over its one database.
   */
  readonly limits: {
    readonly sets: LimitSets;
    readonly own: { readonly quotas: QuotasSaid; readonly until: Date | undefined } | undefined;
    readonly protect: Protect | undefined;
  };
  /** Signing in through identity providers. Unset: nobody signs in, and the board is nobody's. */
  readonly auth: AuthConfig | undefined;
  readonly web: {
    /** Directory of a build of the default UI to serve. Unset: there is no UI, API only. */
    readonly root: string | undefined;
  };
  /**
   * The organization's skills: the SkillCDN deployment they are read through, their address
   * there, or none; and the directory the packs of `local` addresses are read from, laid out as
   * `<owner>/<name>`, or none (ADR-0031).
   */
  readonly skills: {
    readonly source: string;
    readonly address: Address | undefined;
    readonly directory: string | undefined;
  };
  /**
   * The plugins (ADR-0049, docs/specs/plugins.md): the directory the image installed them into, or
   * none; the memory one plugin's thread may hold; the bytes its files may hold together, or no
   * bound; and the environment the plugin host gets, which is nothing but what Node needs on this
   * platform, never the console's own.
   */
  readonly plugins: {
    readonly dir: string | undefined;
    readonly memoryMb: number;
    readonly fileBytesAtMost: number | undefined;
    readonly hostEnv: Readonly<Record<string, string>>;
  };
  readonly blobs: {
    /** Where the bytes of files go. Unset: the rows of the database. */
    readonly bucket: BucketConfig | undefined;
  };
  /** The role that runs agent accounts at the console (ADR-0380), read by it alone. */
  readonly runner: {
    /** The folder of its volume: the products' commands, and the folders their calls work in. Unset: it runs no account. */
    readonly dataDir: string | undefined;
    /** The registry of packages the products' commands are fetched from. */
    readonly registry: string;
    /** How many calls of the products run at once, and how many of them for one workspace. */
    readonly callsAtOnce: number;
    readonly callsAWorkspace: number;
  };
}

/** The control database of a deployment that holds several workspaces (ADR-0363). */
export interface ControlConfig {
  /** Its address: the registry of the workspaces, and no board. */
  readonly url: string;
  /**
   * The host a new workspace is given where none is said, `{label}` standing for its short name;
   * unset, each is made with a host of its own. A workspace keeps the host it was given.
   */
  readonly hostPattern: string | undefined;
  /** How many connections a workspace's role may hold at the database at once, every process together. */
  readonly connectionLimit: number;
  /** How many of them one process serving a workspace keeps for it (ADR-0360). */
  readonly poolMax: number;
  /** How long a workspace with no request and no open stream stays built in a process. */
  readonly idleMs: number;
  /** How many workspaces a process keeps built at once: past it, the longest unused is closed. */
  readonly awakeAtMost: number;
  /**
   * The single console `admin workspace adopt` takes in (ADR-0370): the address of its database,
   * signed in as whoever owns it, and the secret its values are sealed under. Set for that run
   * alone, and read by nothing else.
   */
  readonly adopt: { readonly databaseUrl: string | undefined; readonly secret: string | undefined };
  /**
   * How many plugin hosts a process has up at once, every workspace's together (ADR-0372): past
   * it, the one nobody has called for longest is ended for the next.
   */
  readonly pluginHostsAtMost: number;
}

/**
 * The configuration of a deployment that holds several workspaces (ADR-0363): a console's, but
 * for the address of its one database, which every workspace has of its own, kept in the control
 * database. Signing in is always configured there: its secret seals what the control database
 * keeps.
 */
export interface WorkspacesConfig extends Omit<Config, "database" | "auth"> {
  readonly database: Omit<Config["database"], "url">;
  readonly auth: AuthConfig;
  readonly control: ControlConfig;
}

/** Whether a deployment's configuration names a control database, and so several workspaces. */
export function holdsWorkspaces(config: Config | WorkspacesConfig): config is WorkspacesConfig {
  return "control" in config;
}

export class ConfigError extends Error {
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(`invalid configuration:\n${problems.map((problem) => `  - ${problem}`).join("\n")}`);
    this.name = "ConfigError";
    this.problems = problems;
  }
}

export type Environment = Readonly<Record<string, string | undefined>>;

/** A variable the image reads, as its schema says it. */
export interface EnvironmentName {
  readonly name: string;
  /** Whether it may arrive as `NAME_FILE`. */
  readonly file: boolean;
  /** What it may be: a closed list of words, the bounds of a number, a pattern. */
  readonly said: z.core.JSONSchema.BaseSchema;
}

/**
 * The variables the image reads, as the schema above names them. For the record of what a
 * release keeps (`surface/image.txt`, docs/specs/stability.md), and for nothing that runs. What
 * one variable asks of another is read below, not in the schema: with which of them the image
 * starts, the record tries.
 */
export function environmentNames(): readonly EnvironmentName[] {
  return Object.entries(environmentSchema.shape).map(([name, schema]) => ({
    name,
    file: (SECRET_NAMES as readonly string[]).includes(name),
    said: z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }),
  }));
}

/** Resolves `NAME_FILE` into `NAME` so that container secret mounts work. */
function withSecretFiles(
  environment: Environment,
  readFile: (path: string) => string,
  problems: string[],
): Environment {
  const resolved: Record<string, string | undefined> = { ...environment };
  for (const name of SECRET_NAMES) {
    const file = environment[`${name}_FILE`];
    if (file === undefined || file.length === 0) {
      continue;
    }
    if (environment[name] !== undefined && environment[name] !== "") {
      problems.push(`${name} and ${name}_FILE are both set; use one`);
      continue;
    }
    try {
      resolved[name] = readFile(file).trim();
    } catch {
      // The path is operator input and safe to echo; the content never is.
      problems.push(`${name}_FILE: cannot read ${file}`);
    }
  }
  return resolved;
}

/**
 * What signing in is configured with, or `undefined` when it is not. It takes an origin that
 * does not change with the request (the providers send people back to it, and the pages' own
 * requests come from it), the secret, and at least one provider with its client id and secret.
 * Half of any of that is a mistake, not a setting.
 */
function authOf(
  env: z.infer<typeof environmentSchema>,
  problems: string[],
): AuthConfig | undefined {
  const given = {
    PUBLIC_URL: env.PUBLIC_URL,
    AUTH_SECRET: env.AUTH_SECRET,
    GITHUB_CLIENT_ID: env.GITHUB_CLIENT_ID,
    GITHUB_CLIENT_SECRET: env.GITHUB_CLIENT_SECRET,
    GITHUB_APP_ID: env.GITHUB_APP_ID,
    GITHUB_APP_PRIVATE_KEY: env.GITHUB_APP_PRIVATE_KEY,
    GITHUB_ORG: env.GITHUB_ORG,
    GOOGLE_CLIENT_ID: env.GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET: env.GOOGLE_CLIENT_SECRET,
    GOOGLE_WORKSPACE_DOMAIN: env.GOOGLE_WORKSPACE_DOMAIN,
  };
  // The secret before is no setting of signing in: it opens what was sealed, beside the current
  // one, and means nothing without it or equal to it.
  if (env.AUTH_SECRET_PREVIOUS !== undefined) {
    if (env.AUTH_SECRET === undefined) {
      problems.push("AUTH_SECRET_PREVIOUS: read only beside AUTH_SECRET");
    } else if (env.AUTH_SECRET_PREVIOUS === env.AUTH_SECRET) {
      problems.push("AUTH_SECRET_PREVIOUS: must differ from AUTH_SECRET");
    }
  }
  if (Object.values(given).every((value) => value === undefined)) {
    return undefined;
  }
  const before = problems.length;
  const missing = SIGN_IN_NAMES.filter((name) => given[name] === undefined);
  if (missing.length > 0) {
    problems.push(`${missing.join(", ")}: required once signing in is configured`);
  }
  for (const names of Object.values(PROVIDER_NAMES)) {
    if (names.filter((name) => given[name] !== undefined).length === 1) {
      problems.push(`${names.join(", ")}: set both or neither`);
    }
  }
  const named = ORGANIZATION_NAMES.filter((name) => env[name] !== undefined);
  if (named.length > 0 && named.length < ORGANIZATION_NAMES.length) {
    problems.push(`${ORGANIZATION_NAMES.join(", ")}: set all three or none`);
  }
  const organization =
    env.GITHUB_APP_ID !== undefined &&
    env.GITHUB_APP_PRIVATE_KEY !== undefined &&
    env.GITHUB_ORG !== undefined
      ? { name: env.GITHUB_ORG, appId: env.GITHUB_APP_ID, privateKey: env.GITHUB_APP_PRIVATE_KEY }
      : undefined;
  const github =
    env.GITHUB_CLIENT_ID !== undefined && env.GITHUB_CLIENT_SECRET !== undefined
      ? {
          clientId: env.GITHUB_CLIENT_ID,
          clientSecret: env.GITHUB_CLIENT_SECRET,
          webUrl: env.GITHUB_WEB_URL,
          apiUrl: env.GITHUB_API_URL,
          organization,
        }
      : undefined;
  if (named.length > 0 && github === undefined) {
    problems.push(
      `${ORGANIZATION_NAMES.join(", ")}: need GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET`,
    );
  }
  const google =
    env.GOOGLE_CLIENT_ID !== undefined && env.GOOGLE_CLIENT_SECRET !== undefined
      ? {
          clientId: env.GOOGLE_CLIENT_ID,
          clientSecret: env.GOOGLE_CLIENT_SECRET,
          domain: env.GOOGLE_WORKSPACE_DOMAIN,
        }
      : undefined;
  if (env.GOOGLE_WORKSPACE_DOMAIN !== undefined && google === undefined) {
    problems.push("GOOGLE_WORKSPACE_DOMAIN: needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET");
  }
  if (github === undefined && google === undefined && problems.length === before) {
    problems.push("GITHUB_CLIENT_ID or GOOGLE_CLIENT_ID: signing in needs a provider");
  }
  if (problems.length > before || env.PUBLIC_URL === undefined || env.AUTH_SECRET === undefined) {
    return undefined;
  }
  const domains = env.GOOGLE_WORKSPACE_DOMAIN === undefined ? [] : [env.GOOGLE_WORKSPACE_DOMAIN];
  return {
    publicUrl: env.PUBLIC_URL,
    github,
    google,
    secret: env.AUTH_SECRET,
    previousSecret: env.AUTH_SECRET_PREVIOUS,
    formerAdmins: env.ADMINS,
    domains,
    sessionTtlMs: env.SESSION_TTL_DAYS * 86_400_000,
    sessionHistoryMs: env.SESSION_HISTORY_DAYS * 86_400_000,
    tokenDaysAtMost: env.TOKEN_DAYS_AT_MOST,
  };
}

/**
 * The authority the database's certificate is checked against, or none. The driver reads `ssl`
 * parameters out of the URL and lets them override what it is handed, so the two cannot both say:
 * with the authority given here, the URL carries none of them.
 */
function databaseCaOf(
  env: z.infer<typeof environmentSchema>,
  problems: string[],
): string | undefined {
  if (env.DATABASE_CA === undefined) {
    return undefined;
  }
  // One of the two addresses is set by here, and the authority is that server's either way.
  const name = env.DATABASE_URL === undefined ? "CONTROL_DATABASE_URL" : "DATABASE_URL";
  const conflicting = [...(env[name] ?? "").matchAll(/[?&](ssl[a-z]*)=/g)].map((match) => match[1]);
  if (conflicting.length > 0) {
    problems.push(
      `${name}: ${conflicting.join(", ")} cannot be set together with DATABASE_CA; remove them from the URL`,
    );
    return undefined;
  }
  return env.DATABASE_CA;
}

/** The address of the organization's skills, as the standard reads one, or none. */
function skillsAddressOf(value: string | undefined, problems: string[]): Address | undefined {
  if (value === undefined) {
    return undefined;
  }
  const parsed = parseAddress(value);
  if (!parsed.ok) {
    problems.push(`SKILLS_ADDRESS: ${parsed.error.message}`);
    return undefined;
  }
  return parsed.value;
}

/**
 * Where the platform hands the container its credentials, from the platform's own variables:
 * the relative address at the platform's fixed origin, else the full one, which is `https`, or
 * `http` to the loopback or the platform's own link-local addresses and nowhere else.
 */
function platformEndpointOf(
  env: z.infer<typeof environmentSchema>,
  problems: string[],
): string | undefined {
  const relative = env.AWS_CONTAINER_CREDENTIALS_RELATIVE_URI;
  if (relative !== undefined) {
    if (!/^\/\S*$/.test(relative)) {
      problems.push("AWS_CONTAINER_CREDENTIALS_RELATIVE_URI: must be a path");
      return undefined;
    }
    return `${PLATFORM_CREDENTIALS_ORIGIN}${relative}`;
  }
  const full = env.AWS_CONTAINER_CREDENTIALS_FULL_URI;
  if (full === undefined) {
    problems.push(
      `S3_CREDENTIALS: the platform hands this container no credentials (neither ${PLATFORM_URI_NAMES.join(" nor ")} is set); run it with a role, or set the keys`,
    );
    return undefined;
  }
  const url = URL.canParse(full) ? new URL(full) : undefined;
  const local =
    url !== undefined &&
    (url.hostname === "localhost" ||
      /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(url.hostname) ||
      ["[::1]", "169.254.170.2", "169.254.170.23", "[fd00:ec2::23]"].includes(url.hostname));
  if (url === undefined || !(url.protocol === "https:" || (url.protocol === "http:" && local))) {
    problems.push(
      "AWS_CONTAINER_CREDENTIALS_FULL_URI: must be an https URL, or http to the loopback or the platform's own address",
    );
    return undefined;
  }
  return url.href;
}

/**
 * The bucket files are kept in, or none for the rows of the database. The endpoint and the
 * bucket come together, with the pair of keys unless the credentials are the platform's, and
 * the rest is read only with them: some of it is a mistake, not a setting.
 */
function bucketOf(
  env: z.infer<typeof environmentSchema>,
  problems: string[],
): BucketConfig | undefined {
  const missing = BUCKET_NAMES.filter((name) => env[name] === undefined);
  const keys = KEY_NAMES.filter((name) => env[name] !== undefined);
  if (missing.length === BUCKET_NAMES.length && keys.length === 0) {
    const extras = BUCKET_EXTRAS.filter((name) => env[name] !== undefined);
    if (extras.length > 0) {
      problems.push(`${extras.join(", ")}: read only with ${BUCKET_NAMES.join(", ")} set`);
    }
    return undefined;
  }
  const kind = env.S3_CREDENTIALS ?? "keys";
  let credentials: BucketCredentialsConfig | undefined;
  if (kind === "keys") {
    const missingKeys = KEY_NAMES.filter((name) => env[name] === undefined);
    if (missingKeys.length > 0) {
      problems.push(
        `${[...missing, ...missingKeys].join(", ")}: required once a bucket is configured`,
      );
      return undefined;
    }
    if (env.S3_ACCESS_KEY_ID !== undefined && env.S3_SECRET_ACCESS_KEY !== undefined) {
      credentials = {
        kind,
        accessKeyId: env.S3_ACCESS_KEY_ID,
        secretAccessKey: env.S3_SECRET_ACCESS_KEY,
        sessionToken: env.S3_SESSION_TOKEN,
      };
    }
  } else {
    const given = [...keys, ...(env.S3_SESSION_TOKEN === undefined ? [] : ["S3_SESSION_TOKEN"])];
    if (given.length > 0) {
      problems.push(
        `${given.join(", ")}: not read with S3_CREDENTIALS=platform; the keys or the platform, not both`,
      );
    }
    if (
      env.AWS_CONTAINER_AUTHORIZATION_TOKEN !== undefined &&
      env.AWS_CONTAINER_AUTHORIZATION_TOKEN_FILE !== undefined
    ) {
      problems.push(
        "AWS_CONTAINER_AUTHORIZATION_TOKEN and AWS_CONTAINER_AUTHORIZATION_TOKEN_FILE are both set; use one",
      );
    }
    const url = platformEndpointOf(env, problems);
    if (url !== undefined) {
      credentials = {
        kind,
        url,
        authorization: env.AWS_CONTAINER_AUTHORIZATION_TOKEN,
        authorizationFile: env.AWS_CONTAINER_AUTHORIZATION_TOKEN_FILE,
      };
    }
  }
  if (missing.length > 0) {
    problems.push(`${missing.join(", ")}: required once a bucket is configured`);
  }
  if (env.S3_ENDPOINT === undefined || env.S3_BUCKET === undefined || credentials === undefined) {
    return undefined;
  }
  const prefix = env.S3_KEY_PREFIX ?? "";
  return {
    endpoint: env.S3_ENDPOINT,
    bucket: env.S3_BUCKET,
    region: env.S3_REGION ?? "us-east-1",
    credentials,
    keyPrefix: prefix,
    pathStyle: env.S3_PATH_STYLE ?? true,
  };
}

/** What Node itself needs of the environment on Windows, and nothing else; on other platforms, nothing. */
const HOST_ENVIRONMENT_NAMES = ["SYSTEMROOT", "SystemRoot", "TEMP", "TMP"] as const;

/**
 * The environment the plugin host is spawned with (docs/specs/plugins/host-and-lifecycle.md, "The
 * host"): nothing of the console's, no secret, no connection string; only what Node needs to start
 * on this platform.
 */
export function hostEnvironmentOf(environment: Environment): Record<string, string> {
  const kept: Record<string, string> = {};
  if (process.platform === "win32") {
    for (const name of HOST_ENVIRONMENT_NAMES) {
      const value = environment[name];
      if (value !== undefined && value !== "") {
        kept[name] = value;
      }
    }
  }
  return kept;
}

/**
 * The control database of a deployment that holds several workspaces, or none. It stands in
 * place of the one database, never beside it, and with it signing in is configured, whose secret
 * seals what the control database keeps; what would let anyone into every workspace at once is
 * refused, and so is what is read only with it where it is not there.
 */
function controlOf(
  env: z.infer<typeof environmentSchema>,
  /** The variables as they were set, before what is left out was given its default. */
  present: Environment,
  /** Whether signing in is configured, or was refused with its own reasons. */
  signInRead: boolean,
  problems: string[],
): ControlConfig | undefined {
  const given = (names: readonly (keyof typeof env)[]) =>
    names.filter((name) => env[name] !== undefined && String(env[name]) !== "");
  if (env.CONTROL_DATABASE_URL === undefined) {
    const extras = given(WORKSPACES_NAMES);
    if (extras.length > 0) {
      problems.push(`${extras.join(", ")}: read only with CONTROL_DATABASE_URL set`);
    }
    return undefined;
  }
  const before = problems.length;
  if (env.DATABASE_URL !== undefined) {
    problems.push(
      "DATABASE_URL, CONTROL_DATABASE_URL: set one of them: the database of one console, or the control database of several workspaces",
    );
  }
  if (!signInRead) {
    problems.push(`${SIGN_IN_NAMES.join(", ")}: required with CONTROL_DATABASE_URL`);
  }
  const refused = given(NOT_WITH_WORKSPACES);
  if (refused.length > 0) {
    problems.push(
      `${refused.join(", ")}: not read with CONTROL_DATABASE_URL, where who is in a workspace is listed in it`,
    );
  }
  for (const [name, instead] of Object.entries(OF_ONE_CONSOLE)) {
    if (present[name] !== undefined) {
      problems.push(`${name}: not read with CONTROL_DATABASE_URL: ${instead}`);
    }
  }
  const connectionLimit = env.WORKSPACE_CONNECTION_LIMIT ?? WORKSPACE_CONNECTION_LIMIT;
  const poolMax = env.WORKSPACE_POOL_MAX ?? WORKSPACE_POOL_MAX;
  // The plugins of a quiet workspace have a pass of their own, beside the one of its other jobs
  // and beside its jobs where it wakes meanwhile (ADR-0372).
  const jobs = env.PLUGINS_DIR === undefined ? WORKER_POOL_MAX : 2 * WORKER_POOL_MAX;
  const held = poolMax + 1 + (env.WORKER_IN_PROCESS ? jobs : 0);
  if (held > connectionLimit) {
    // A process alone would be refused its own connections by the workspace's role. What several
    // hold together is the operator's to add up: a process knows of no other.
    const parts = env.WORKER_IN_PROCESS
      ? `${poolMax} of its pool, 1 that listens and ${jobs} for the worker's work`
      : `${poolMax} of its pool and 1 that listens`;
    problems.push(
      `WORKSPACE_POOL_MAX: one process would hold ${held} connections to a workspace's database (${parts}), and WORKSPACE_CONNECTION_LIMIT lets its user hold ${connectionLimit}`,
    );
  }
  if (problems.length > before) {
    return undefined;
  }
  return {
    url: env.CONTROL_DATABASE_URL,
    hostPattern: env.WORKSPACE_HOST_PATTERN,
    connectionLimit,
    poolMax,
    idleMs: (env.WORKSPACE_IDLE_SECONDS ?? WORKSPACE_IDLE_SECONDS) * 1000,
    awakeAtMost: env.WORKSPACES_AWAKE_AT_MOST ?? WORKSPACES_AWAKE_AT_MOST,
    adopt: { databaseUrl: env.ADOPT_DATABASE_URL, secret: env.ADOPT_AUTH_SECRET },
    pluginHostsAtMost: env.WORKSPACES_PLUGIN_HOSTS_AT_MOST ?? WORKSPACES_PLUGIN_HOSTS_AT_MOST,
  };
}

/**
 * The configuration of a console over its one database: `loadDeployment`, held to a deployment
 * of one. One that names a control database is read by `loadDeployment` alone.
 */
export function loadConfig(
  environment: Environment = process.env,
  readFile: (path: string) => string = (path) => readFileSync(path, "utf8"),
): Config {
  const loaded = loadDeployment(environment, readFile);
  if (holdsWorkspaces(loaded)) {
    throw new ConfigError([
      "CONTROL_DATABASE_URL: names the control database of several workspaces, where the configuration of one console was asked for",
    ]);
  }
  return loaded;
}

/**
 * Parses and validates the environment once, at boot: the configuration of a console over its
 * one database, or, where a control database is named in its place, of a deployment that holds
 * several workspaces (ADR-0363). Problems name the variable and the rule, never the value: a
 * connection string or a secret must not end up in a log.
 */
export function loadDeployment(
  environment: Environment = process.env,
  readFile: (path: string) => string = (path) => readFileSync(path, "utf8"),
): Config | WorkspacesConfig {
  const problems: string[] = [];
  const resolved = withSecretFiles(environment, readFile, problems);
  // An empty variable means "not set": compose files and shells produce those easily.
  const present = Object.fromEntries(
    Object.entries(resolved).filter(([, value]) => value !== undefined && value !== ""),
  );
  const parsed = environmentSchema.safeParse(present);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const name = issue.path.join(".");
      problems.push(
        issue.code === "invalid_type" ? `${name}: required` : `${name}: ${issue.message}`,
      );
    }
  }
  // One address is required: the one database's, unless a control database is named in its place.
  if (present.DATABASE_URL === undefined && present.CONTROL_DATABASE_URL === undefined) {
    problems.push("DATABASE_URL: required");
  }
  if (!parsed.success || problems.length > 0) {
    throw new ConfigError(problems);
  }
  const env = parsed.data;
  const auth = authOf(env, problems);
  // Nothing was amiss before signing in was read: what is now is its own, and said already.
  const signInAmiss = problems.length > 0;
  const address = skillsAddressOf(env.SKILLS_ADDRESS, problems);
  const bucket = bucketOf(env, problems);
  const ca = databaseCaOf(env, problems);
  const control = controlOf(env, present, auth !== undefined || signInAmiss, problems);
  const limitSets = parseLimitSets(env.WORKSPACE_LIMIT_SETS);
  if ("problems" in limitSets) {
    problems.push(...limitSets.problems.map((problem) => `WORKSPACE_LIMIT_SETS: ${problem}`));
  }
  if (problems.length > 0 || "problems" in limitSets) {
    throw new ConfigError(problems);
  }
  // A console over its one database is held to the set called `default`, as a workspace that
  // names no set is; what a set says of a project's files wins over the older setting of it.
  const standing = limitSets.sets.get(DEFAULT_LIMIT_SET);
  const preset =
    env.PROXY_HEADERS === undefined ? undefined : PROXY_HEADER_PRESETS[env.PROXY_HEADERS];
  const said = {
    environment: env.NODE_ENV,
    logLevel: env.LOG_LEVEL,
    http: {
      host: env.HOST,
      port: env.PORT,
      shutdownGraceMs: env.SHUTDOWN_GRACE_SECONDS * 1000,
      keepAliveMs: env.HTTP_KEEP_ALIVE_SECONDS * 1000,
      requestTimeoutMs: env.HTTP_REQUEST_TIMEOUT_SECONDS * 1000,
      accessLog: env.ACCESS_LOG,
      trustedProxies: env.TRUSTED_PROXIES,
      // A setting named on its own wins over the proxy's set of headers (ADR-0241).
      clientIpHeader: env.CLIENT_IP_HEADER ?? preset?.address ?? "x-forwarded-for",
      clientPlaceHeaders: {
        country: env.CLIENT_COUNTRY_HEADER ?? preset?.country,
        region: env.CLIENT_REGION_HEADER ?? preset?.region,
        city: env.CLIENT_CITY_HEADER ?? preset?.city,
      },
      requestIdHeader: env.REQUEST_ID_HEADER,
    },
    workspace: { name: env.WORKSPACE_NAME },
    worker: {
      inProcess: env.WORKER_IN_PROCESS,
      archiveAfterDays: env.TASK_ARCHIVE_AFTER_DAYS,
      endRunsAfterHours: env.RUN_ENDED_AFTER_HOURS,
      transcriptAwayAfterDays: env.TRANSCRIPT_PUT_AWAY_AFTER_DAYS,
      sessionHistoryDays: env.SESSION_HISTORY_DAYS,
    },
    quotas: { fileBytesPerProject: env.PROJECT_FILE_BYTES_AT_MOST, ...standing?.quotas },
    limits: { sets: limitSets.sets, own: undefined, protect: standing?.protect },
    auth,
    web: { root: env.WEB_ROOT },
    skills: { source: env.SKILLCDN_URL, address, directory: env.SKILLS_DIR },
    plugins: {
      dir: env.PLUGINS_DIR,
      memoryMb: env.PLUGIN_MEMORY_MB_AT_MOST,
      fileBytesAtMost: env.PLUGIN_FILE_BYTES_AT_MOST,
      hostEnv: hostEnvironmentOf(environment),
    },
    blobs: { bucket },
    runner: {
      dataDir: env.RUNNER_DATA_DIR,
      registry: env.RUNNER_REGISTRY_URL,
      callsAtOnce: env.RUNNER_CALLS_AT_ONCE,
      callsAWorkspace: env.RUNNER_CALLS_A_WORKSPACE,
    },
  };
  const database = { poolMax: env.DATABASE_POOL_MAX, ca };
  if (control !== undefined && auth !== undefined) {
    return { ...said, auth, database, control };
  }
  if (env.DATABASE_URL === undefined) {
    // Unreachable: no address at all, or a control database with something amiss, was refused above.
    throw new ConfigError(["DATABASE_URL: required"]);
  }
  return { ...said, database: { url: env.DATABASE_URL, ...database } };
}
