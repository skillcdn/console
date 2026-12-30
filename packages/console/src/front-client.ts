import { ApiError } from "./client.js";
import {
  answeredInPlaceSchema,
  FRONT_ROUTES,
  type FrontInvitation,
  type FrontMe,
  type FrontNewWorkspace,
  type FrontWorkspaces,
  frontInvitationSchema,
  frontMeSchema,
  frontWorkspacesSchema,
  OPERATOR_ROUTES,
  type OperatorFigures,
  type OperatorInvitations,
  type OperatorLimits,
  type OperatorMadeInvitation,
  type OperatorNewInvitation,
  type OperatorNewWorkspace,
  type OperatorOneWorkspace,
  type OperatorPart,
  type OperatorRecord,
  type OperatorStanding,
  type OperatorWorkspace,
  type OperatorWorkspaces,
  operatorFiguresSchema,
  operatorInvitationsSchema,
  operatorMadeInvitationSchema,
  operatorOneWorkspaceSchema,
  operatorRecordSchema,
  operatorWorkspacePath,
  operatorWorkspacesSchema,
} from "./front-door.js";
import { restErrorSchema } from "./schemas.js";

// What the front door's own pages ask of it (ADR-0367). Apart from the console's client: these
// routes are another origin's, the deployment's, and no workspace has them.

/** A refusal given in a workspace's place, at a host nobody answers at, with where one finds one's own. */
export class AnsweredInPlaceError extends ApiError {
  readonly workspacesUrl: string;

  constructor(refusal: ApiError, workspacesUrl: string) {
    super(refusal.status, refusal.code, refusal.message);
    this.workspacesUrl = workspacesUrl;
  }
}

interface Schema<T> {
  readonly safeParse: (data: unknown) => { success: true; data: T } | { success: false };
}

export interface FrontClientOptions {
  /** The browser's `fetch`, where left out. */
  readonly fetch?: typeof globalThis.fetch | undefined;
  /** The origin of the front door; the page's own, where left out. */
  readonly baseUrl?: string | undefined;
  /** Told of an answer that nobody is signed in: a session that ended meanwhile, or was taken away. */
  readonly refused?: (() => void) | undefined;
  /** Told of every change that was asked for, by its path, once it was answered. */
  readonly wrote?: ((path: string) => void) | undefined;
}

/** Of a workspace as a page showed it, what a change of it is sent with. */
type Shown<Part extends keyof OperatorWorkspace = never> = Pick<
  OperatorWorkspace,
  "id" | "slug" | Part
>;

export interface FrontClient {
  me(signal?: AbortSignal): Promise<FrontMe>;
  /** The workspaces of the account that is here (ADR-0368). */
  mine(signal?: AbortSignal): Promise<FrontWorkspaces>;
  /** What the code of an invitation opens; refused for one that opens nothing for the account that is here. */
  invitation(code: string, signal?: AbortSignal): Promise<FrontInvitation>;
  /** Begins the workspace an invitation makes, or goes on with one that stopped. */
  makeMine(input: FrontNewWorkspace): Promise<FrontInvitation>;
  /** Has the front door forget which account is here. */
  leave(): Promise<void>;
  /** The invitations: all that open, and of those that do not as many pages as are asked for. */
  invitations(pages?: number, signal?: AbortSignal): Promise<OperatorInvitations>;
  invite(input: OperatorNewInvitation): Promise<OperatorMadeInvitation>;
  takeBack(id: string): Promise<void>;
  signOut(): Promise<void>;
  workspaces(
    asked: { readonly words?: string | undefined; readonly from?: number | undefined },
    signal?: AbortSignal,
  ): Promise<OperatorWorkspaces>;
  workspace(slug: string, signal?: AbortSignal): Promise<OperatorOneWorkspace>;
  figures(slug: string, signal?: AbortSignal): Promise<OperatorFigures>;
  make(input: OperatorNewWorkspace): Promise<OperatorOneWorkspace>;
  /**
   * Each change is of the workspace as the page showed it, which is sent with it: one that is
   * another by then, or that somebody changed since, is refused with `workspace.changed_meanwhile`.
   */
  setLimits(of: Shown, limits: Omit<OperatorLimits, "workspace">): Promise<OperatorOneWorkspace>;
  setHost(of: Shown<"host">, host: string): Promise<OperatorOneWorkspace>;
  setName(of: Shown<"name">, name: string): Promise<OperatorOneWorkspace>;
  /** Suspends a workspace, or serves it again. */
  setStanding(of: Shown, state: OperatorStanding["state"]): Promise<OperatorOneWorkspace>;
  /** Begins to take a workspace away for good, or goes on with it. */
  remove(of: Shown<"state">, confirm: string): Promise<void>;
  nameAdministrator(of: Shown, login: string): Promise<void>;
  record(
    asked: { readonly workspace?: string | undefined; readonly before?: string | undefined },
    signal?: AbortSignal,
  ): Promise<OperatorRecord>;
}

export function createFrontClient(options: FrontClientOptions = {}): FrontClient {
  const base = options.baseUrl ?? "";
  const send = options.fetch ?? ((input, init) => globalThis.fetch(input, init));

  const request = async <T>(
    method: "GET" | "POST" | "PUT" | "DELETE",
    path: string,
    schema: Schema<T> | undefined,
    body?: unknown,
    signal?: AbortSignal,
    /** Whether it asks for a change; a read that sends its question in a body asks for none. */
    writes = method !== "GET",
  ): Promise<T> => {
    let response: Response;
    try {
      response = await send(`${base}${path}`, {
        method,
        credentials: "same-origin",
        headers: {
          accept: "application/json",
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        ...(signal === undefined ? {} : { signal }),
      });
    } catch (error) {
      if (signal?.aborted === true) {
        throw error;
      }
      throw new ApiError(0, "network", "The server could not be reached.");
    }
    const answer: unknown = await response.json().catch(() => undefined);
    if (writes) {
      options.wrote?.(path);
    }
    if (response.status === 401) {
      options.refused?.();
    }
    if (!response.ok) {
      const said = restErrorSchema.safeParse(answer);
      const refusal = said.success
        ? new ApiError(
            response.status,
            said.data.error.code,
            said.data.error.message,
            said.data.error.character,
          )
        : new ApiError(response.status, "invalid_response", "The answer could not be read.");
      const place = answeredInPlaceSchema.safeParse(answer);
      throw place.success ? new AnsweredInPlaceError(refusal, place.data.workspacesUrl) : refusal;
    }
    if (schema === undefined) {
      return undefined as T;
    }
    const parsed = schema.safeParse(answer);
    if (!parsed.success) {
      throw new ApiError(response.status, "invalid_response", "The answer could not be read.");
    }
    return parsed.data;
  };
  /** A path with what is asked of it: what is left out, or empty, is not asked. */
  const asking = (path: string, asked: Readonly<Record<string, string | undefined>>): string => {
    const query = new URLSearchParams();
    for (const [name, value] of Object.entries(asked)) {
      if (value !== undefined && value !== "") {
        query.set(name, value);
      }
    }
    return query.size === 0 ? path : `${path}?${query}`;
  };
  const change = (
    method: "POST" | "PUT",
    slug: string,
    part: OperatorPart,
    body: unknown,
  ): Promise<OperatorOneWorkspace> =>
    request(method, operatorWorkspacePath(slug, part), operatorOneWorkspaceSchema, body);

  return {
    me: (signal) => request("GET", FRONT_ROUTES.me, frontMeSchema, undefined, signal),
    mine: (signal) =>
      request("GET", FRONT_ROUTES.workspaces, frontWorkspacesSchema, undefined, signal),
    invitation: (code, signal) =>
      request("POST", FRONT_ROUTES.invitation, frontInvitationSchema, { code }, signal, false),
    makeMine: (input) =>
      request("POST", FRONT_ROUTES.invitedWorkspace, frontInvitationSchema, input),
    leave: () => request("POST", FRONT_ROUTES.signOut, undefined),
    async invitations(pages = 1, signal) {
      const page = (before?: string) =>
        request(
          "GET",
          asking(OPERATOR_ROUTES.invitations, { before }),
          operatorInvitationsSchema,
          undefined,
          signal,
        );
      const first = await page();
      let { next } = first;
      // All of them at every read: one that opened at the last may be among the others by now, and
      // one that ends between two pages is in both.
      const items = new Map(first.items.map((one) => [one.id, one]));
      for (let read = 1; read < pages && next !== null; read += 1) {
        const more = await page(next);
        for (const one of more.items) {
          items.set(one.id, one);
        }
        next = more.next;
      }
      return { ...first, items: [...items.values()], next };
    },
    invite: (input) =>
      request("POST", OPERATOR_ROUTES.invitations, operatorMadeInvitationSchema, input),
    takeBack: (id) =>
      request("DELETE", `${OPERATOR_ROUTES.invitations}/${encodeURIComponent(id)}`, undefined),
    signOut: () => request("POST", OPERATOR_ROUTES.signOut, undefined),
    workspaces: ({ words, from }, signal) =>
      request(
        "GET",
        asking(OPERATOR_ROUTES.workspaces, {
          q: words,
          offset: from === undefined || from === 0 ? undefined : String(from),
        }),
        operatorWorkspacesSchema,
        undefined,
        signal,
      ),
    workspace: (slug, signal) =>
      request("GET", operatorWorkspacePath(slug), operatorOneWorkspaceSchema, undefined, signal),
    figures: (slug, signal) =>
      request(
        "GET",
        operatorWorkspacePath(slug, "figures"),
        operatorFiguresSchema,
        undefined,
        signal,
      ),
    make: (input) => request("POST", OPERATOR_ROUTES.workspaces, operatorOneWorkspaceSchema, input),
    setLimits: ({ id, slug }, limits) =>
      change("PUT", slug, "limits", { workspace: id, ...limits }),
    setHost: ({ id, slug, host: from }, host) =>
      change("PUT", slug, "host", { workspace: id, from, host }),
    setName: ({ id, slug, name: from }, name) =>
      change("PUT", slug, "name", { workspace: id, from, name }),
    setStanding: ({ id, slug }, state) => change("PUT", slug, "standing", { workspace: id, state }),
    remove: ({ id, slug, state: from }, confirm) =>
      request("POST", operatorWorkspacePath(slug, "removal"), undefined, {
        workspace: id,
        from,
        confirm,
      }),
    nameAdministrator: ({ id, slug }, login) =>
      request("POST", operatorWorkspacePath(slug, "administrators"), undefined, {
        workspace: id,
        administrator: login,
      }),
    record: ({ workspace, before }, signal) =>
      request(
        "GET",
        asking(OPERATOR_ROUTES.record, { workspace, before }),
        operatorRecordSchema,
        undefined,
        signal,
      ),
  };
}
