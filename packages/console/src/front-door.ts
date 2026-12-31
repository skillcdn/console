import * as z from "zod/mini";
import { MAX_LOGIN_LENGTH } from "./limits.js";
import { AUTH_ROUTES } from "./routes.js";
import { PROVIDER_KEYS, type ProviderKey } from "./vocabulary.js";

export { isUnheard } from "./agent-state.js";
export { type NoticeInLanguages, noticeInLanguages } from "./notice-languages.js";
export { noticeOfAccount } from "./own-notices.js";

// What the pages of a deployment that holds several workspaces ask of its front door (ADR-0367):
// the origin of PUBLIC_URL, which is no workspace's. These routes are the deployment's own
// pages' and change with them: nothing else calls them, no token opens them, and they are no
// part of the REST API a release keeps (docs/specs/stability.md). A console installed by itself
// has none of them. What a carrier is handed of a notice is here as well (ADR-0404): it too is
// between this package and the console's own server, and loads every pack.

/** What the front door answers whoever is there. */
export const FRONT_ROUTES = {
  /** Who is signed in at the front door, and through which providers one signs in. */
  me: "/front/v1/me",
  /** The workspaces of the account the provider said is here (ADR-0368). */
  workspaces: "/front/v1/workspaces",
  /** What a code opens, asked with the code in the body. */
  invitation: "/front/v1/invitation",
  /** Begins the workspace an invitation makes, or goes on with one that stopped. */
  invitedWorkspace: "/front/v1/invitation/workspace",
  signOut: "/front/v1/sign-out",
} as const;

/** What an operator of the deployment asks and does (ADR-0367); under each, a workspace by its short name. */
export const OPERATOR_ROUTES = {
  signOut: "/operator/v1/sign-out",
  workspaces: "/operator/v1/workspaces",
  record: "/operator/v1/record",
  invitations: "/operator/v1/invitations",
} as const;

/** The parts of one workspace an operator reads or changes, under its path. */
export type OperatorPart = "figures" | "limits" | "name" | "standing" | "host" | "administrators";

/** The path of one workspace for its operator, and of a part of it. */
export function operatorWorkspacePath(slug: string, part?: OperatorPart): string {
  const base = `${OPERATOR_ROUTES.workspaces}/${encodeURIComponent(slug)}`;
  return part === undefined ? base : `${base}/${part}`;
}

/** The query parameter that says what a sign-in at the front door is for, where it is for no workspace. */
export const FRONT_SIGN_IN_PARAM = "for";
export const FRONT_SIGN_INS = ["operator", "workspaces", "invitation"] as const;
export type FrontSignIn = (typeof FRONT_SIGN_INS)[number];

/** What an invitation's code looks like; anything else is no code, and is asked of nobody. */
export const INVITATION_CODE = /^cns_w_[A-Za-z0-9_-]{20,64}$/;
/** The query parameter a code is followed with, at the front door's page and on the way to the provider. */
export const INVITATION_PARAM = "code";

/** Where a browser leaves the front door's own pages for the provider; with an invitation, to come back to it. */
export function frontLoginPath(provider: ProviderKey, reason: FrontSignIn, code?: string): string {
  const query = new URLSearchParams({
    [FRONT_SIGN_IN_PARAM]: reason,
    ...(code === undefined ? {} : { [INVITATION_PARAM]: code }),
  });
  return `${AUTH_ROUTES.login(provider)}?${query}`;
}

/** The pages of the front door, each a path of its origin. */
export const FRONT_PAGES = {
  root: "/",
  /** The workspaces of whoever is there, each a link to its own sign-in. */
  workspaces: "/workspaces",
  /** Where an invitation leads. */
  new: "/new",
  invitation: (code: string): string => `/new?${INVITATION_PARAM}=${encodeURIComponent(code)}`,
  operator: "/operator",
  operatorNew: "/operator/new",
  operatorInvitations: "/operator/invitations",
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
  /** The account the provider said is here a short while ago, which is signed in to nothing; nobody otherwise. */
  visitor: z.nullable(z.object({ login: z.string() })),
});
export type FrontMe = z.infer<typeof frontMeSchema>;

/**
 * What a refusal given in a workspace's place says beside the refusal (ADR-0368): where the front
 * door lists the workspaces of whoever asks there. The same of every host nobody answers at.
 */
export const answeredInPlaceSchema = z.object({ workspacesUrl: z.url({ protocol: /^https?$/ }) });
export type AnsweredInPlace = z.infer<typeof answeredInPlaceSchema>;

/** The workspaces an account signs in to: what each is called, where its own sign-in is, and how it stands. */
export const frontWorkspacesSchema = z.object({
  workspaces: z.array(
    z.object({
      name: z.string(),
      host: z.string(),
      url: z.string(),
      state: z.enum(["active", "suspended", "closed"]),
    }),
  ),
});
export type FrontWorkspaces = z.infer<typeof frontWorkspacesSchema>;

const code = z.string().check(z.maxLength(100));
export const frontCodeSchema = z.object({ code });
/** What a person names their workspace, and the label its address is made of; neither where one half made is gone on with. */
export const frontNewWorkspaceSchema = z.object({
  code,
  name: z.optional(z.string().check(z.maxLength(300))),
  label: z.optional(z.string().check(z.maxLength(300))),
});
export type FrontNewWorkspace = z.infer<typeof frontNewWorkspaceSchema>;

/** How a workspace stands, as its registry has it. */
export const WORKSPACE_STANDINGS = ["making", "active", "suspended", "closed", "deleting"] as const;
export type WorkspaceStanding = (typeof WORKSPACE_STANDINGS)[number];

/** The words that delete one for good, at the server: no page and no route does. */
export const deletionWords = (slug: string): string =>
  `admin workspace delete ${slug} --confirm ${slug}`;

/** What an invitation opens for whoever holds it. */
export const frontInvitationSchema = z.object({
  /** What an address is made of, with `{label}` in it for the label they choose. */
  hostPattern: z.string(),
  /** The workspace it is making or has made; null while there is none. */
  workspace: z.nullable(
    z.object({
      name: z.string(),
      host: z.string(),
      url: z.string(),
      state: z.enum(WORKSPACE_STANDINGS),
      making: z.nullable(z.object({ step: z.nullable(z.string()), stopped: z.boolean() })),
    }),
  ),
});
export type FrontInvitation = z.infer<typeof frontInvitationSchema>;

/** The steps of a making that its watcher is told, in their order. */
export const MAKING_STEPS = ["role", "database", "schema", "administrator", "separation"] as const;
export type MakingStep = (typeof MAKING_STEPS)[number];

/** A workspace as its operator reads one: what the registry has of it, and nothing it holds. */
export const operatorWorkspaceSchema = z.object({
  /** Which one it is: its short name is another's once it is gone, and a change says which it means by this. */
  id: z.uuid(),
  slug: z.string(),
  name: z.string(),
  host: z.string(),
  url: z.string(),
  state: z.enum(WORKSPACE_STANDINGS),
  /**
   * Where its making stands, while it is being made: the step, whether it stopped, and why, in the
   * server's words; and of one that stopped, whether whoever was invited began it, who goes on
   * with it from their own link.
   */
  making: z.nullable(
    z.object({
      step: z.nullable(z.string()),
      stopped: z.boolean(),
      why: z.nullable(z.string()),
      invited: z.boolean(),
    }),
  ),
  /**
   * The words that go on with it at the server, while a console of its own is being taken in as
   * this workspace (ADR-0370): no page does. It is `making` then, with no making of these pages.
   */
  takingIn: z.nullable(z.string()),
  /**
   * Since when it is closed, from when it may be deleted for good at the server, and whether that
   * is by now; null while it is not closed.
   */
  closed: z.nullable(z.object({ since: instant, deletableAt: instant, deletable: z.boolean() })),
  /** Where the taking away of it stands, while it is being deleted: whether it stopped, and why. */
  removing: z.nullable(z.object({ stopped: z.boolean(), why: z.nullable(z.string()) })),
  limits: z.object({
    /** What they are, in a mark of their own: a change says by it which it was made from. */
    mark: z.string(),
    /** The set it is in, by the name the deployment gave it, and whether the deployment still has it. */
    set: z.string(),
    known: z.boolean(),
    /** What holds now, the set's bounds and its own over them. */
    held: bounds,
    /**
     * Bounds of its own, with their end where they have one, and whether that is past; and by
     * name those a later version wrote, which this one does not read and leaves as they are.
     */
    own: z.nullable(
      z.object({
        bounds,
        until: z.nullable(instant),
        ended: z.boolean(),
        unread: z.array(z.string()),
      }),
    ),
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

/** Where an invitation stands: open, being used, used, past its end, or taken back. */
export const INVITATION_STANDINGS = ["open", "begun", "used", "over", "revoked"] as const;
export type InvitationStanding = (typeof INVITATION_STANDINGS)[number];

/** The most characters of what an operator notes on an invitation, to know it by. */
export const INVITATION_NOTE_AT_MOST = 100;

/** Why whoever used an invitation was sent away: the server has too few connections left for another workspace, or refused to make one. */
export const INVITATION_REFUSALS = ["no_room", "server"] as const;
export type InvitationRefusal = (typeof INVITATION_REFUSALS)[number];

/** An invitation as an operator reads one: never its code, and never who used it. */
export const operatorInvitationSchema = z.object({
  id: z.uuid(),
  /** The set of limits its workspace is made with, and whether the deployment still has it. */
  set: z.string(),
  known: z.boolean(),
  /** The one login it is for, while it is open; null for whoever has the link, and once it is not. */
  login: z.nullable(z.string()),
  /** What whoever made it noted, to know it by; null where they noted nothing. */
  note: z.nullable(z.string()),
  createdAt: instant,
  expiresAt: instant,
  standing: z.enum(INVITATION_STANDINGS),
  /** The short name of the workspace it made, while there is one. */
  workspace: z.nullable(z.string()),
  /** When somebody with the link was last sent away, and why, while it is open or being used; null where nobody was. */
  refused: z.nullable(z.object({ at: instant, why: z.enum(INVITATION_REFUSALS) })),
});
export type OperatorInvitation = z.infer<typeof operatorInvitationSchema>;

export const operatorInvitationsSchema = z.object({
  /** Every one that is open, on the first page, and then those that are not, a page at a time; each part the newest first. */
  items: z.array(operatorInvitationSchema),
  /** What the page after this one is asked with; null where this is the last. */
  next: z.nullable(z.uuid()),
  sets: limitSets,
  /** Whether the deployment makes a workspace's address itself, without which nobody is invited to make one. */
  possible: z.boolean(),
});
export type OperatorInvitations = z.infer<typeof operatorInvitationsSchema>;

/** The link of an invitation, said once. */
export const operatorMadeInvitationSchema = z.object({
  invitation: operatorInvitationSchema,
  url: z.string(),
});
export type OperatorMadeInvitation = z.infer<typeof operatorMadeInvitationSchema>;

/** One act of the operator's record. */
export const operatorActSchema = z.object({
  id: z.uuid(),
  at: instant,
  /** The operator's login; null for an act run from the image. */
  operator: z.nullable(z.string()),
  act: z.string(),
  /** The workspace's short name, where the act was about one. */
  workspace: z.nullable(z.string()),
  /**
   * Whether that workspace is there still, and has a page. One that was taken away since, and one
   * that never came to be, shares its name with whichever is called so by now.
   */
  stands: z.boolean(),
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

/**
 * Which workspace a change is meant for, as the page that asks for it showed one: the server
 * changes that one or none, since its short name may be another's by then.
 */
const shown = { workspace: z.uuid() };

export const operatorNewWorkspaceSchema = z.object({
  /** The half-made workspace it goes on with, as the page showed it; left out, it makes a new one and goes on with none. */
  goesOnWith: z.optional(z.uuid()),
  slug: typed,
  name: z.optional(typed),
  /** Left out, the host the deployment's pattern makes of the short name. */
  host: z.optional(typed),
  administrator: login,
});
export type OperatorNewWorkspace = z.infer<typeof operatorNewWorkspaceSchema>;

/** The most days an invitation may be open, and how many it is unless said. */
export const WORKSPACE_INVITATION_DAYS_AT_MOST = 90;
export const WORKSPACE_INVITATION_DAYS = 7;

export const operatorNewInvitationSchema = z.object({
  set: typed,
  login: z.optional(login),
  note: z.optional(z.string().check(z.maxLength(TYPED_AT_MOST))),
  days: z.int().check(z.minimum(1), z.maximum(WORKSPACE_INVITATION_DAYS_AT_MOST)),
});
export type OperatorNewInvitation = z.infer<typeof operatorNewInvitationSchema>;

/**
 * What a workspace is held to, said whole: the set, its own bounds, none where empty, and their
 * end; and the mark of the limits this was made from, so that what somebody else changed since
 * is not written over.
 */
export const operatorLimitsSchema = z.object({
  ...shown,
  from: typed,
  set: typed,
  bounds: z.record(z.string().check(z.maxLength(60)), count),
  until: z.nullable(z.string().check(z.maxLength(40))),
});
export type OperatorLimits = z.infer<typeof operatorLimitsSchema>;

/** How a workspace stands from now on, and how it stood on the page that asks: one that was closed since by somebody else is not opened by a page that shows it suspended. */
export const operatorStandingSchema = z.object({
  ...shown,
  from: z.enum(WORKSPACE_STANDINGS),
  state: z.enum(["active", "suspended", "closed"]),
});
export type OperatorStanding = z.infer<typeof operatorStandingSchema>;
/** Another host or another name, with the one the page showed: what somebody else changed since is not written over. */
export const operatorHostSchema = z.object({ ...shown, from: typed, host: typed });
export const operatorNameSchema = z.object({ ...shown, from: typed, name: typed });
export const operatorAdministratorSchema = z.object({ ...shown, administrator: login });
