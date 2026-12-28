import * as z from "zod/mini";
import { MAX_LOGIN_LENGTH } from "./limits.js";
import { AUTH_ROUTES } from "./routes.js";
import { PROVIDER_KEYS, type ProviderKey } from "./vocabulary.js";

// What the pages of a deployment that holds several workspaces ask of its front door (ADR-0367):
// the origin of PUBLIC_URL, which is no workspace's. These routes are the deployment's own
// pages' and change with them: nothing else calls them, no token opens them, and they are no
// part of the REST API a release keeps (docs/specs/stability.md). A console installed by itself
// has none of them.

/** What the front door answers whoever is there. */
export const FRONT_ROUTES = {
  /** Who is signed in at the front door, and through which providers one signs in. */
  me: "/front/v1/me",
} as const;

/** What an operator of the deployment asks and does (ADR-0367); under each, a workspace by its short name. */
export const OPERATOR_ROUTES = {
  signOut: "/operator/v1/sign-out",
  workspaces: "/operator/v1/workspaces",
  record: "/operator/v1/record",
} as const;

/** The parts of one workspace an operator reads or changes, under its path. */
export type OperatorPart = "figures" | "limits" | "standing" | "host" | "administrators";

/** The path of one workspace for its operator, and of a part of it. */
export function operatorWorkspacePath(slug: string, part?: OperatorPart): string {
  const base = `${OPERATOR_ROUTES.workspaces}/${encodeURIComponent(slug)}`;
  return part === undefined ? base : `${base}/${part}`;
}

/** The query parameter that says what a sign-in at the front door is for, where it is for no workspace. */
export const FRONT_SIGN_IN_PARAM = "for";
export const FRONT_SIGN_INS = ["operator"] as const;
export type FrontSignIn = (typeof FRONT_SIGN_INS)[number];

/** Where a browser leaves the front door's own pages for the provider. */
export function frontLoginPath(provider: ProviderKey, reason: FrontSignIn): string {
  return `${AUTH_ROUTES.login(provider)}?${FRONT_SIGN_IN_PARAM}=${reason}`;
}

/** The pages of the front door, each a path of its origin. */
export const FRONT_PAGES = {
  root: "/",
  operator: "/operator",
  operatorNew: "/operator/new",
  operatorRecord: "/operator/record",
  operatorWorkspace: (slug: string): string => `/operator/w/${encodeURIComponent(slug)}`,
} as const;

const instant = z.iso.datetime();
const count = z.int().check(z.nonnegative());
/** Some bounds by their names; a name this version does not know is shown as it is. */
const bounds = z.record(z.string(), count);

export const frontMeSchema = z.object({
  signIn: z.array(z.object({ key: z.enum(PROVIDER_KEYS), label: z.string() })),
  /** The operator signed in here, and until when; nobody otherwise. */
  operator: z.nullable(z.object({ login: z.string(), endsAt: instant })),
});
export type FrontMe = z.infer<typeof frontMeSchema>;

/** How a workspace stands, as its registry has it. */
export const WORKSPACE_STANDINGS = ["making", "active", "suspended", "deleting"] as const;
export type WorkspaceStanding = (typeof WORKSPACE_STANDINGS)[number];

/** The steps of a making that its watcher is told, in their order. */
export const MAKING_STEPS = ["role", "database", "schema", "administrator", "separation"] as const;
export type MakingStep = (typeof MAKING_STEPS)[number];

/** A workspace as its operator reads one: what the registry has of it, and nothing it holds. */
export const operatorWorkspaceSchema = z.object({
  slug: z.string(),
  name: z.string(),
  host: z.string(),
  url: z.string(),
  state: z.enum(WORKSPACE_STANDINGS),
  /** Where its making stands, while it is being made: the step, whether it stopped, and why, in the server's words. */
  making: z.nullable(
    z.object({
      step: z.nullable(z.string()),
      stopped: z.boolean(),
      why: z.nullable(z.string()),
    }),
  ),
  limits: z.object({
    /** The set it is in, by the name the deployment gave it, and whether the deployment still has it. */
    set: z.string(),
    known: z.boolean(),
    /** What holds now, the set's bounds and its own over them. */
    held: bounds,
    /** Bounds of its own, with their end where they have one, and whether that is past. */
    own: z.nullable(z.object({ bounds, until: z.nullable(instant), ended: z.boolean() })),
  }),
  /** The newest migration of its database, and whether that is this build's. */
  schema: z.object({ version: z.nullable(z.string()), current: z.boolean() }),
  createdAt: instant,
  lastActiveAt: z.nullable(instant),
});
export type OperatorWorkspace = z.infer<typeof operatorWorkspaceSchema>;

/** The sets of limits a deployment names, each with its bounds, `default` first. */
const limitSets = z.array(z.object({ name: z.string(), bounds }));

/** One workspace, answered to the read of it and to every change of it. */
export const operatorOneWorkspaceSchema = z.object({
  workspace: operatorWorkspaceSchema,
  sets: limitSets,
});
export type OperatorOneWorkspace = z.infer<typeof operatorOneWorkspaceSchema>;

export const operatorWorkspacesSchema = z.object({
  items: z.array(operatorWorkspaceSchema),
  total: count,
  sets: limitSets,
  /** What a new workspace's host is made of, with `{label}` in it; null where each is typed. */
  hostPattern: z.nullable(z.string()),
});
export type OperatorWorkspaces = z.infer<typeof operatorWorkspacesSchema>;

/** Whether a workspace is served, and what stops it where it is not (ADR-0364). */
export const WORKSPACE_SERVED = ["served", "keys", "unreachable", "separation", "schema"] as const;
export type WorkspaceServed = (typeof WORKSPACE_SERVED)[number];

/** What goes wrong in a workspace, by kind: a kind this version does not know is shown as it is. */
export const WORKSPACE_TROUBLES = [
  "runs_failed",
  "runs_abandoned",
  "agents_model_refused",
  "agents_sign_in",
  "agents_start",
  "agents_crashed",
  "agents_usage_limit",
  "agents_cut_again",
  "agents_no_heartbeat",
  "plugin_jobs",
] as const;
export type WorkspaceTrouble = (typeof WORKSPACE_TROUBLES)[number];

/** How far back the runs counted among the troubles ended, in days. */
export const TROUBLE_DAYS = 7;

/** The numbers of a workspace (ADR-0367): counts and versions, and no word anybody wrote in it. */
export const operatorFiguresSchema = z.object({
  readAt: instant,
  served: z.enum(WORKSPACE_SERVED),
  /** What it holds, by the names of its bounds; null where it could not be read. */
  held: z.nullable(bounds),
  /** Its agent accounts' runners by the version each runs from, and how many of them were heard from lately. */
  runners: z.array(z.object({ version: z.string(), count, heard: count })),
  troubles: z.array(z.object({ kind: z.string(), count })),
});
export type OperatorFigures = z.infer<typeof operatorFiguresSchema>;

/** One act of the operator's record. */
export const operatorActSchema = z.object({
  id: z.uuid(),
  at: instant,
  /** The operator's login; null for an act run from the image. */
  operator: z.nullable(z.string()),
  act: z.string(),
  /** The workspace's short name, where the act was about one. */
  workspace: z.nullable(z.string()),
  outcome: z.enum(["done", "refused", "failed"]),
  detail: z.array(z.object({ name: z.string(), value: z.string() })),
});
export type OperatorAct = z.infer<typeof operatorActSchema>;

export const operatorRecordSchema = z.object({
  items: z.array(operatorActSchema),
  /** What the page after this one is asked with; null where this is the last. */
  next: z.nullable(z.uuid()),
});
export type OperatorRecord = z.infer<typeof operatorRecordSchema>;

/** The most characters of what an operator types into a field of these. */
const TYPED_AT_MOST = 300;
const typed = z.string().check(z.minLength(1), z.maxLength(TYPED_AT_MOST));
const login = z.string().check(z.minLength(1), z.maxLength(MAX_LOGIN_LENGTH));

export const operatorNewWorkspaceSchema = z.object({
  slug: typed,
  name: z.optional(typed),
  /** Left out, the host the deployment's pattern makes of the short name. */
  host: z.optional(typed),
  administrator: login,
});
export type OperatorNewWorkspace = z.infer<typeof operatorNewWorkspaceSchema>;

/** What a workspace is held to, said whole: the set, its own bounds, none where empty, and their end. */
export const operatorLimitsSchema = z.object({
  set: typed,
  bounds: z.record(z.string().check(z.maxLength(60)), count),
  until: z.nullable(z.string().check(z.maxLength(40))),
});
export type OperatorLimits = z.infer<typeof operatorLimitsSchema>;

export const operatorStandingSchema = z.object({ state: z.enum(["active", "suspended"]) });
export const operatorHostSchema = z.object({ host: typed });
export const operatorAdministratorSchema = z.object({ administrator: login });
