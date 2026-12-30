import { hostOfLogin, isLoginAt, type ProviderKey } from "@skillcdn/console/api";
import {
  FRONT_PAGES,
  type OperatorAct,
  type OperatorFigures,
  type OperatorInvitation,
  type OperatorInvitations,
  type OperatorMadeInvitation,
  type OperatorOneWorkspace,
  type OperatorRecord,
  type OperatorWorkspace,
  type OperatorWorkspaces,
  operatorAdministratorSchema,
  operatorHostSchema,
  operatorLimitsSchema,
  operatorNameSchema,
  operatorNewInvitationSchema,
  operatorNewWorkspaceSchema,
  operatorRemovalSchema,
  operatorStandingSchema,
} from "@skillcdn/console/front-door/api";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import * as z from "zod";
import { unofferedAt } from "../auth/offered.js";
import { hashToken, newToken } from "../auth/secrets.js";
import type { WorkspacesConfig } from "../config/config.js";
import { boundTyped, DEFAULT_LIMIT_SET, limitsOf } from "../config/limit-sets.js";
import { type ActRead, readOperatorActs } from "../db/control/audit.js";
import { type ControlDatabase, controlAs } from "../db/control/client.js";
import {
  type InvitationRead,
  isBegunByInvitation,
  listOpenInvitations,
  listPastInvitations,
  makeInvitation,
  revokeInvitation,
} from "../db/control/invitations.js";
import { readUnderWay } from "../db/control/making.js";
import {
  changeWorkspaceHost,
  changeWorkspaceName,
  findWorkspaceRow,
  listWorkspaceRows,
  type WorkspaceRow,
} from "../db/control/workspaces.js";
import { errorBody } from "../http/error-body.js";
import type { Problem } from "../http/problem.js";
import { askedOf, takes } from "../http/query.js";
import type { AppEnv } from "../http/request-context.js";
import type { Clock } from "../ports/clock.js";
import type { Quotas } from "../quotas.js";
import { type RefusalCode, statusOf } from "../refusals.js";
import { wordsToFinish } from "../tenancy/half-made.js";
import { frontDoorHostOf, workspaceHostOf, workspaceOriginOf } from "../tenancy/host.js";
import {
  changeWorkspaceLimits,
  type LimitsRefusal,
  limitsMark,
  untilTyped,
} from "../tenancy/limits.js";
import { nameProblem, nameSchema, noteSchema, slugSchema } from "../tenancy/names.js";
import { changeStanding } from "../tenancy/standing.js";
import type { OperatorPorts, WorkspaceFigures } from "./ports.js";
import type { OperatorSessions, SignedInOperator } from "./sessions.js";

// What an operator of the deployment reads and does at the front door (ADR-0367). Every request
// is an operator's, by the session their browser holds, or is answered as nobody's, whatever it
// asks: no token opens anything here, and neither does a session of a workspace, whose cookie
// is another host's. What is answered is what the registry has of a workspace, and its numbers,
// which are handed in (`ports.ts`): never a title, a name of a file, a member or a secret.

const MAX_BODY_BYTES = 16 * 1024;
const PAGE = 50;
const RECORD_PAGE = 50;
/** How many of the invitations that open no more are listed at a time; those that do are listed all. */
const INVITATIONS_PAGE = 50;
/** What an invitation's code begins with, so that one found somewhere is known for what it is (`INVITATION_CODE`). */
const INVITATION_PREFIX = "cns_w_";
const DAY_MS = 24 * 60 * 60_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

type OperatorEnv = AppEnv & { Variables: { operator: SignedInOperator } };
type Asked = Context<OperatorEnv>;

export interface OperatorRoutesOptions {
  readonly config: WorkspacesConfig;
  readonly control: ControlDatabase;
  readonly sessions: OperatorSessions;
  readonly ports: OperatorPorts;
  readonly clock: Clock;
  /** The newest migration of the board's schema this build has, which a workspace is current at. */
  readonly building: string | undefined;
  /** The providers people sign in through at this deployment. */
  readonly offered: readonly ProviderKey[];
}

/** What the list of workspaces is asked with: words of a name or an address, and where it goes on from. */
const workspacesQuery = z.object({
  q: z.string().max(100).default(""),
  offset: z.coerce.number().int().min(0).default(0),
});

/** What the record is asked with: the act it goes on from, and the one workspace it is of. */
const recordQuery = z.object({ before: z.uuid().optional(), workspace: slugSchema.optional() });
/** And the invitations: the one they go on from, among those that open no more. */
const invitationsQuery = z.object({ before: z.uuid().optional() });

/** The bounds that say a number: one without a bound is not said. */
const said = (quotas: Partial<Quotas>): Record<string, number> =>
  Object.fromEntries(
    Object.entries(quotas).filter(
      (entry): entry is [string, number] => entry[1] !== undefined && Number.isFinite(entry[1]),
    ),
  );

/** A value of the record's detail in a line. */
const lineOf = (value: unknown): string =>
  Array.isArray(value) ? value.map(String).join(", ") : String(value);

const actOf = (act: ActRead): OperatorAct => ({
  id: act.id,
  at: act.at.toISOString(),
  operator: act.operator,
  act: act.act,
  // One that was taken away is still said by the name the act was written with.
  workspace: act.workspace ?? (typeof act.detail.slug === "string" ? act.detail.slug : null),
  stands: act.workspace !== null,
  outcome: act.outcome,
  detail: Object.entries(act.detail)
    .filter(([name]) => name !== "slug")
    .map(([name, value]) => ({ name, value: lineOf(value) })),
});

/** Whether a workspace is being made or taken away, which one lock is held for. */
const isMoving = (row: WorkspaceRow): boolean => row.state === "making" || row.state === "deleting";

const figuresOf = (figures: WorkspaceFigures): OperatorFigures => ({
  readAt: figures.readAt.toISOString(),
  served: figures.served,
  held: figures.held === undefined ? null : { ...figures.held },
  runners: figures.runners.map(({ version, count, heard }) => ({ version, count, heard })),
  troubles: figures.troubles.map(({ kind, count }) => ({ kind, count })),
});

const LIMITS_REFUSED: Readonly<Record<LimitsRefusal, RefusalCode>> = {
  gone: "not_found",
  changed: "workspace.changed_meanwhile",
  no_sets: "workspace.set_unknown",
  unknown_set: "workspace.set_unknown",
  nothing_to_end: "workspace.end_of_nothing",
  past: "workspace.end_past",
};

export function operatorRoutes(options: OperatorRoutesOptions): Hono<OperatorEnv> {
  const { config, control, sessions, ports, clock, building, offered } = options;
  const { publicUrl } = config.auth;
  const front = frontDoorHostOf(publicUrl);

  const sets = [
    {
      name: DEFAULT_LIMIT_SET,
      bounds: said(config.limits.sets.get(DEFAULT_LIMIT_SET)?.quotas ?? {}),
    },
    ...[...config.limits.sets]
      .filter(([name]) => name !== DEFAULT_LIMIT_SET)
      .map(([name, set]) => ({ name, bounds: said(set.quotas) }))
      .sort((one, other) => one.name.localeCompare(other.name, "en")),
  ];

  /** A workspace's row as an operator reads it, with where its making stands where it is being made. */
  const workspaceOf = async (row: WorkspaceRow, underWay: boolean): Promise<OperatorWorkspace> => {
    const limits = limitsOf(config.limits.sets, row);
    const ended = row.limitsUntil !== null && row.limitsUntil.getTime() <= clock.now().getTime();
    // A console of its own that is taken in is half made too, and gone on with at the server alone.
    const isTakenIn = row.state === "making" && row.adoptedFrom !== null;
    const isMade = row.state === "making" && !isTakenIn;
    const stopped =
      (isMade && (row.makingStoppedAt !== null || !underWay)) ||
      (row.state === "deleting" && !underWay);
    const invited = isMade && stopped && (await isBegunByInvitation(control, row.id));
    const [last] = stopped
      ? await readOperatorActs(control, { workspaceId: row.id, limit: 1 })
      : [];
    const told = last?.outcome === "failed" ? last.detail.said : undefined;
    const why = typeof told === "string" ? told : null;
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      host: row.host,
      url: workspaceOriginOf(publicUrl, row.host),
      state: row.state,
      making: isMade ? { step: row.makingStep, stopped, why, invited } : null,
      takingIn: isTakenIn ? wordsToFinish(row) : null,
      removing: row.state === "deleting" ? { stopped, why } : null,
      limits: {
        mark: limitsMark(row),
        set: row.limitSet ?? DEFAULT_LIMIT_SET,
        known: limits.unknownSet === undefined,
        held: said({ ...limits.quotas, ...(ended ? {} : limits.own?.quotas) }),
        own:
          limits.own === undefined && limits.unread.length === 0
            ? null
            : {
                bounds: said(limits.own?.quotas ?? {}),
                until: row.limitsUntil?.toISOString() ?? null,
                ended,
                unread: [...limits.unread],
              },
      },
      schema: { version: row.schemaVersion, current: row.schemaVersion === building },
      createdAt: row.createdAt.toISOString(),
      lastActiveAt: row.lastActiveAt?.toISOString() ?? null,
    };
  };

  /** An invitation as an operator reads one: never its code, and never which account used it. */
  const invitationOf = ({ invitation: row, workspace }: InvitationRead): OperatorInvitation => {
    const set = row.limitSet ?? DEFAULT_LIMIT_SET;
    const standing =
      row.revokedAt !== null
        ? "revoked"
        : row.workspaceId !== null
          ? workspace?.state === "making"
            ? "begun"
            : "used"
          : row.expiresAt.getTime() <= clock.now().getTime()
            ? "over"
            : "open";
    const isInUse = standing === "open" || standing === "begun";
    return {
      id: row.id,
      set,
      known: sets.some(({ name }) => name === set),
      // Of one that is over by the clock alone the row keeps it until the worker's next look.
      login: standing === "open" ? row.forLogin : null,
      note: row.note,
      createdAt: row.createdAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
      standing,
      workspace: workspace?.slug ?? null,
      refused:
        isInUse && row.lastRefusedAt !== null && row.lastRefusedWhy !== null
          ? { at: row.lastRefusedAt.toISOString(), why: row.lastRefusedWhy }
          : null,
    };
  };

  const refuse = (c: Asked, code: RefusalCode, said: string | Problem): Response =>
    c.json(errorBody(code, said), statusOf(code));
  const nothing = (c: Asked): Response => refuse(c, "not_found", "There is nothing at this path.");
  const invalid = (c: Asked, said: string | Problem): Response =>
    refuse(c, "request.invalid", said);
  const changedMeanwhile = (c: Asked): Response =>
    refuse(c, "workspace.changed_meanwhile", "The workspace was changed meanwhile: read it again.");
  /** Why a login is nobody's who could sign in here: how it is written, or the provider it is at; nothing where somebody may. */
  const loginRefused = (c: Asked, login: string, invalidSaid: string): Response | undefined => {
    if (!isLoginAt(hostOfLogin(login), login)) {
      return refuse(c, "workspace.login_invalid", invalidSaid);
    }
    switch (unofferedAt(offered, login)) {
      case "google":
        return refuse(
          c,
          "workspace.login_git_host_only",
          "People sign in at the git host alone here: name a login there.",
        );
      case "gh":
        return refuse(
          c,
          "workspace.login_google_only",
          "People sign in with Google alone here: name an address there.",
        );
      default:
        return undefined;
    }
  };
  const anotherUnderWay = (c: Asked): Response =>
    refuse(
      c,
      "workspace.another_under_way",
      "Another workspace is being made or deleted: ask again in a minute or two.",
    );
  /** The control database in the hands of whoever asks: what is written in the record is theirs. */
  const theirs = (c: Asked): ControlDatabase => controlAs(control, c.get("operator").operator.id);
  const named = async (c: Asked): Promise<WorkspaceRow | undefined> => {
    const slug = slugSchema.safeParse(c.req.param("slug"));
    return slug.success ? findWorkspaceRow(control, { slug: slug.data }) : undefined;
  };
  const answerOne = async (c: Asked, slug: string): Promise<Response> => {
    const row = await findWorkspaceRow(control, { slug });
    if (row === undefined) {
      return nothing(c);
    }
    const underWay = isMoving(row) && (await readUnderWay(control))(row.id);
    return c.json({
      workspace: await workspaceOf(row, underWay),
      sets,
    } satisfies OperatorOneWorkspace);
  };
  const bodyOf = async (c: Asked): Promise<unknown> => {
    try {
      return await c.req.json();
    } catch {
      return undefined;
    }
  };
  /** A host as it was typed, read, or why it is none a workspace may have. */
  const hostOf = (
    c: Asked,
    typedHost: string,
  ): { readonly host: string } | { readonly refused: Response } => {
    const host = workspaceHostOf(typedHost.trim());
    if (host === undefined) {
      return {
        refused: refuse(
          c,
          "workspace.host_invalid",
          "A workspace's host is one name, as console.example.com: no port, no address in numbers.",
        ),
      };
    }
    return host === front
      ? {
          refused: refuse(
            c,
            "workspace.host_front",
            "That is the deployment's own host, where its front door answers.",
          ),
        }
      : { host };
  };

  const app = new Hono<OperatorEnv>();
  // Who asks comes before everything, and before whether there is anything at the path: nobody
  // learns here which routes or workspaces there are.
  app.use(async (c, next) => {
    c.header("cache-control", "no-store");
    const operator = await sessions.resolve(c.req.header("cookie"));
    if (operator === undefined) {
      return refuse(c, "operator.required", "Sign in as an operator of the deployment.");
    }
    if (c.req.method !== "GET" && c.req.header("origin") !== publicUrl) {
      return refuse(
        c,
        "auth.forbidden_origin",
        "This request must come from the console's own pages.",
      );
    }
    c.set("operator", operator);
    return next();
  });
  app.use(
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: (c) => c.json(errorBody("request.too_large", "The request body is too large."), 413),
    }),
  );

  app.post("/sign-out", async (c) => {
    c.header("set-cookie", await sessions.end(c.req.header("cookie")));
    return c.body(null, 204);
  });

  app.get("/workspaces", takes(workspacesQuery), async (c) => {
    const query = askedOf(c, workspacesQuery);
    if (!query.success) {
      return invalid(c, "The list is asked for with words, q, and where to go on from, offset.");
    }
    const words = query.data.q.trim().toLowerCase();
    const rows = (await listWorkspaceRows(control)).filter((row) =>
      [row.slug, row.name.toLowerCase(), row.host].some((one) => one.includes(words)),
    );
    const page = rows.slice(query.data.offset, query.data.offset + PAGE);
    const isUnderWay = page.some(isMoving) ? await readUnderWay(control) : () => false;
    const items: OperatorWorkspace[] = [];
    for (const row of page) {
      items.push(await workspaceOf(row, isUnderWay(row.id)));
    }
    return c.json({
      items,
      total: rows.length,
      sets,
      hostPattern: config.control.hostPattern ?? null,
    } satisfies OperatorWorkspaces);
  });

  app.post("/workspaces", async (c) => {
    const body = operatorNewWorkspaceSchema.safeParse(await bodyOf(c));
    if (!body.success) {
      return invalid(
        c,
        "A new workspace is a short name and the login of its first administrator.",
      );
    }
    const asked = body.data;
    const slug = slugSchema.safeParse(asked.slug.trim());
    if (!slug.success) {
      return refuse(
        c,
        "workspace.slug_invalid",
        "A short name is lowercase letters, digits and hyphens, forty at most, a letter or a digit first and last.",
      );
    }
    const name = nameSchema.safeParse(asked.name ?? slug.data);
    if (!name.success) {
      return invalid(c, nameProblem(name.error));
    }
    const administrator = asked.administrator.trim();
    const nobodys = loginRefused(
      c,
      administrator,
      "An administrator is a login at the git host, or an address at Google.",
    );
    if (nobodys !== undefined) {
      return nobodys;
    }
    const typedHost = asked.host ?? config.control.hostPattern?.replace("{label}", slug.data);
    if (typedHost === undefined) {
      return refuse(c, "workspace.host_needed", "A workspace needs a host of its own.");
    }
    const host = hostOf(c, typedHost);
    if ("refused" in host) {
      return host.refused;
    }
    const slugTaken = (): Response =>
      refuse(c, "workspace.slug_taken", "A workspace has that short name already.");
    const { goesOnWith } = asked;
    const called = await findWorkspaceRow(control, { slug: slug.data });
    if (goesOnWith === undefined) {
      if (called !== undefined) {
        return slugTaken();
      }
    } else if (called?.id !== goesOnWith || called.state !== "making") {
      return changedMeanwhile(c);
    }
    const there = await findWorkspaceRow(control, { host: host.host });
    if (there !== undefined && there.slug !== slug.data) {
      return refuse(c, "workspace.host_taken", "Another workspace answers at that host.");
    }
    const begun = await ports.make(c.get("operator").operator.id, {
      slug: slug.data,
      name: name.data,
      host: host.host,
      administrator,
      goesOnWith: goesOnWith ?? null,
    });
    if ("refused" in begun) {
      switch (begun.why) {
        case "slug_taken":
          return slugTaken();
        case "host_taken":
          return refuse(c, "workspace.host_taken", "Another workspace answers at that host.");
        case "changed":
          return changedMeanwhile(c);
        case "busy":
          return anotherUnderWay(c);
        default:
          return refuse(c, "workspace.not_made", begun.refused);
      }
    }
    return c.json(
      { workspace: await workspaceOf(begun.begun, true), sets } satisfies OperatorOneWorkspace,
      202,
    );
  });

  app.get("/workspaces/:slug", async (c) => {
    const row = await named(c);
    return row === undefined ? nothing(c) : answerOne(c, row.slug);
  });

  app.get("/workspaces/:slug/figures", async (c) => {
    const row = await named(c);
    return row === undefined || row.state === "making" || row.state === "deleting"
      ? nothing(c)
      : c.json(figuresOf(await ports.figures(row)));
  });

  app.put("/workspaces/:slug/limits", async (c) => {
    const row = await named(c);
    if (row === undefined) {
      return nothing(c);
    }
    const body = operatorLimitsSchema.safeParse(await bodyOf(c));
    if (!body.success) {
      return invalid(c, "Limits are a set, bounds of the workspace's own and their end.");
    }
    const bounds: Partial<Record<keyof Quotas, number>> = {};
    for (const [bound, value] of Object.entries(body.data.bounds)) {
      // The rule an operator's words are read by: the same names, the same most.
      const read = boundTyped(`${bound}=${value}`);
      if ("said" in read) {
        return refuse(c, "workspace.bound_invalid", read.said);
      }
      bounds[read.bound] = read.value;
    }
    const until = body.data.until === null ? null : untilTyped(body.data.until);
    if (until === undefined) {
      return invalid(c, "An end is a day, as 2027-03-31, or a moment as ISO 8601 writes one.");
    }
    if (row.id !== body.data.workspace) {
      return changedMeanwhile(c);
    }
    const none = Object.keys(bounds).length === 0;
    const changed = await changeWorkspaceLimits(
      { config, control: theirs(c), now: clock.now() },
      row,
      {
        from: body.data.from,
        // One it is in already stays, whether the deployment still names it or not.
        ...(body.data.set === (row.limitSet ?? DEFAULT_LIMIT_SET)
          ? {}
          : { set: body.data.set === DEFAULT_LIMIT_SET ? null : body.data.set }),
        clear: true,
        keepsUnread: true,
        ...(none ? {} : { bounds }),
        until,
      },
    );
    if ("refused" in changed) {
      return changed.refused === "gone"
        ? nothing(c)
        : refuse(c, LIMITS_REFUSED[changed.refused], changed.said);
    }
    return answerOne(c, row.slug);
  });

  app.put("/workspaces/:slug/name", async (c) => {
    const row = await named(c);
    if (row === undefined) {
      return nothing(c);
    }
    const body = operatorNameSchema.safeParse(await bodyOf(c));
    if (!body.success) {
      return invalid(c, "A new name comes with the workspace it is for and the name it has.");
    }
    const { workspace, from } = body.data;
    const name = nameSchema.safeParse(body.data.name);
    if (!name.success) {
      return invalid(c, nameProblem(name.error));
    }
    if (row.id !== workspace) {
      return changedMeanwhile(c);
    }
    if (
      name.data !== row.name &&
      !(await changeWorkspaceName(
        theirs(c),
        row.id,
        { from, to: name.data },
        {
          act: "workspace name",
          workspaceId: row.id,
          outcome: "done",
          detail: { slug: row.slug, before: from, after: name.data },
          now: clock.now(),
        },
      ))
    ) {
      return changedMeanwhile(c);
    }
    return answerOne(c, row.slug);
  });

  app.put("/workspaces/:slug/host", async (c) => {
    const row = await named(c);
    if (row === undefined) {
      return nothing(c);
    }
    const body = operatorHostSchema.safeParse(await bodyOf(c));
    if (!body.success) {
      return invalid(
        c,
        "A new host comes with the workspace it is for and the host it answers at.",
      );
    }
    const { workspace, from } = body.data;
    const host = hostOf(c, body.data.host);
    if ("refused" in host) {
      return host.refused;
    }
    if (row.id !== workspace) {
      return changedMeanwhile(c);
    }
    if (host.host !== row.host) {
      const outcome = await changeWorkspaceHost(
        theirs(c),
        row.id,
        { from, to: host.host },
        {
          act: "workspace host",
          workspaceId: row.id,
          outcome: "done",
          detail: { slug: row.slug, before: from, after: host.host },
          now: clock.now(),
        },
      );
      if (outcome === "host_taken") {
        return refuse(c, "workspace.host_taken", "Another workspace answers at that host.");
      }
      if (outcome === "moved") {
        return changedMeanwhile(c);
      }
    }
    return answerOne(c, row.slug);
  });

  app.put("/workspaces/:slug/standing", async (c) => {
    const row = await named(c);
    if (row === undefined) {
      return nothing(c);
    }
    const body = operatorStandingSchema.safeParse(await bodyOf(c));
    if (!body.success) {
      return invalid(c, "A workspace is active or suspended.");
    }
    if (row.id !== body.data.workspace) {
      return changedMeanwhile(c);
    }
    const { refused } = await changeStanding(
      { control: theirs(c), now: clock.now() },
      body.data.state === "suspended" ? "suspend" : "resume",
      row.slug,
      row.id,
    );
    return refused ? changedMeanwhile(c) : answerOne(c, row.slug);
  });

  // The one thing here that cannot be undone: asked for with the short name typed again, and
  // held to it here whatever a page did.
  app.post("/workspaces/:slug/removal", async (c) => {
    const row = await named(c);
    if (row === undefined) {
      return nothing(c);
    }
    const body = operatorRemovalSchema.safeParse(await bodyOf(c));
    if (!body.success) {
      return invalid(c, "A deletion names the workspace, how it stood, and its short name again.");
    }
    if (body.data.confirm !== row.slug) {
      return refuse(c, "workspace.not_confirmed", "Type the workspace's short name to delete it.");
    }
    const { workspace, from } = body.data;
    if (row.id !== workspace) {
      return changedMeanwhile(c);
    }
    // Compared once more where nothing can come between, under the lock of its taking away.
    const begun = await ports.remove(c.get("operator").operator.id, row.slug, {
      id: workspace,
      state: from,
    });
    if ("refused" in begun) {
      switch (begun.why) {
        case "changed":
          return changedMeanwhile(c);
        case "busy":
          return anotherUnderWay(c);
        default:
          return refuse(c, "workspace.not_deleted", begun.refused);
      }
    }
    // Nothing of it is answered: it may be gone already.
    return c.body(null, 204);
  });

  app.post("/workspaces/:slug/administrators", async (c) => {
    const row = await named(c);
    if (row === undefined) {
      return nothing(c);
    }
    const body = operatorAdministratorSchema.safeParse(await bodyOf(c));
    if (!body.success) {
      return invalid(c, "An administrator is named with the workspace they are for.");
    }
    const login = body.data.administrator.trim();
    const nobodys = loginRefused(
      c,
      login,
      "An administrator is a login at the git host, or an address at Google.",
    );
    if (nobodys !== undefined) {
      return nobodys;
    }
    if (row.id !== body.data.workspace) {
      return changedMeanwhile(c);
    }
    if (row.state !== "active") {
      return refuse(
        c,
        "workspace.not_served",
        "Nothing is changed in a workspace that is not served.",
      );
    }
    const done = await ports.nameAdministrator(c.get("operator").operator.id, row, login);
    return done
      ? c.body(null, 204)
      : refuse(
          c,
          "workspace.administrator_refused",
          "That login could not be made an administrator from here. Somebody who administers the workspace does it on its People page.",
        );
  });

  app.get("/invitations", takes(invitationsQuery), async (c) => {
    const query = askedOf(c, invitationsQuery);
    if (!query.success) {
      return invalid(c, "The invitations are asked for before one of them.");
    }
    const { before } = query.data;
    const now = clock.now();
    // One that leaked is taken back from here alone: none that opens is left for a later page.
    const open = before === undefined ? await listOpenInvitations(control, now) : [];
    const past = await listPastInvitations(control, { now, before, limit: INVITATIONS_PAGE + 1 });
    const page = past.slice(0, INVITATIONS_PAGE);
    return c.json({
      items: [...open, ...page].map(invitationOf),
      next: past.length > page.length ? (page.at(-1)?.invitation.id ?? null) : null,
      sets,
      possible: config.control.hostPattern !== undefined,
    } satisfies OperatorInvitations);
  });

  app.post("/invitations", async (c) => {
    const body = operatorNewInvitationSchema.safeParse(await bodyOf(c));
    if (!body.success) {
      return invalid(c, "An invitation is a set of limits, and the days it is open.");
    }
    if (config.control.hostPattern === undefined) {
      return refuse(
        c,
        "invitation.no_address",
        "Whoever is invited chooses a label, and the deployment makes the address of it: set WORKSPACE_HOST_PATTERN first.",
      );
    }
    const { set, days } = body.data;
    if (!sets.some(({ name }) => name === set)) {
      return refuse(c, "workspace.set_unknown", "The deployment names no such set of limits.");
    }
    const login = body.data.login?.trim();
    const nobodys =
      login === undefined
        ? undefined
        : loginRefused(
            c,
            login,
            "An invitation is for a login at the git host, or an address at Google.",
          );
    if (nobodys !== undefined) {
      return nobodys;
    }
    const note = noteSchema.safeParse(body.data.note ?? "");
    if (!note.success) {
      return invalid(c, nameProblem(note.error, "note"));
    }
    const now = clock.now();
    const code = newToken(INVITATION_PREFIX);
    const row = await makeInvitation(theirs(c), {
      codeHash: hashToken(code),
      limitSet: set === DEFAULT_LIMIT_SET ? null : set,
      meantFor: login === undefined ? undefined : { provider: hostOfLogin(login), login },
      note: note.data === "" ? undefined : note.data,
      expiresAt: new Date(now.getTime() + days * DAY_MS),
      now,
    });
    // Answered once and kept as its hash: whoever lost the link is made another.
    return c.json(
      {
        invitation: invitationOf({ invitation: row, workspace: null }),
        url: `${publicUrl}${FRONT_PAGES.invitation(code)}`,
      } satisfies OperatorMadeInvitation,
      201,
    );
  });

  app.delete("/invitations/:id", async (c) => {
    const id = c.req.param("id");
    switch (UUID.test(id) ? await revokeInvitation(theirs(c), id, clock.now()) : "unknown") {
      case "done":
        return c.body(null, 204);
      case "not_open":
        // Said by a word of its own: whoever takes one back that leaked has to know it was used.
        return refuse(
          c,
          "invitation.not_open",
          "The invitation was used or taken back already: the list says which.",
        );
      default:
        return nothing(c);
    }
  });

  app.get("/record", takes(recordQuery), async (c) => {
    const query = askedOf(c, recordQuery);
    if (!query.success) {
      return invalid(c, "The record is asked for before an act, and of a workspace.");
    }
    const { before, workspace: slug } = query.data;
    const row = slug === undefined ? undefined : await findWorkspaceRow(control, { slug });
    if (slug !== undefined && row === undefined) {
      return nothing(c);
    }
    const acts = await readOperatorActs(control, {
      limit: RECORD_PAGE + 1,
      before,
      workspaceId: row?.id,
    });
    const items = acts.slice(0, RECORD_PAGE);
    return c.json({
      items: items.map(actOf),
      next: acts.length > RECORD_PAGE ? (items.at(-1)?.id ?? null) : null,
    } satisfies OperatorRecord);
  });

  app.all("*", nothing);
  return app;
}
