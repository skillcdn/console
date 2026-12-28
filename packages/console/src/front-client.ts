import { ApiError } from "./client.js";
import {
  FRONT_ROUTES,
  type FrontMe,
  frontMeSchema,
  OPERATOR_ROUTES,
  type OperatorFigures,
  type OperatorLimits,
  type OperatorNewWorkspace,
  type OperatorOneWorkspace,
  type OperatorPart,
  type OperatorRecord,
  type OperatorWorkspaces,
  operatorFiguresSchema,
  operatorOneWorkspaceSchema,
  operatorRecordSchema,
  operatorWorkspacePath,
  operatorWorkspacesSchema,
} from "./front-door.js";
import { restErrorSchema } from "./schemas.js";

// What the front door's own pages ask of it (ADR-0367). Apart from the console's client: these
// routes are another origin's, the deployment's, and no workspace has them.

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

export interface FrontClient {
  me(signal?: AbortSignal): Promise<FrontMe>;
  signOut(): Promise<void>;
  workspaces(
    asked: { readonly words?: string | undefined; readonly from?: number | undefined },
    signal?: AbortSignal,
  ): Promise<OperatorWorkspaces>;
  workspace(slug: string, signal?: AbortSignal): Promise<OperatorOneWorkspace>;
  figures(slug: string, signal?: AbortSignal): Promise<OperatorFigures>;
  make(input: OperatorNewWorkspace): Promise<OperatorOneWorkspace>;
  setLimits(slug: string, input: OperatorLimits): Promise<OperatorOneWorkspace>;
  setHost(slug: string, host: string): Promise<OperatorOneWorkspace>;
  nameAdministrator(slug: string, login: string): Promise<void>;
  record(
    asked: { readonly workspace?: string | undefined; readonly before?: string | undefined },
    signal?: AbortSignal,
  ): Promise<OperatorRecord>;
}

export function createFrontClient(options: FrontClientOptions = {}): FrontClient {
  const base = options.baseUrl ?? "";
  const send = options.fetch ?? ((input, init) => globalThis.fetch(input, init));

  const request = async <T>(
    method: "GET" | "POST" | "PUT",
    path: string,
    schema: Schema<T> | undefined,
    body?: unknown,
    signal?: AbortSignal,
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
    if (method !== "GET") {
      options.wrote?.(path);
    }
    if (response.status === 401) {
      options.refused?.();
    }
    if (!response.ok) {
      const said = restErrorSchema.safeParse(answer);
      throw said.success
        ? new ApiError(
            response.status,
            said.data.error.code,
            said.data.error.message,
            said.data.error.character,
          )
        : new ApiError(response.status, "invalid_response", "The answer could not be read.");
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
    setLimits: (slug, input) => change("PUT", slug, "limits", input),
    setHost: (slug, host) => change("PUT", slug, "host", { host }),
    nameAdministrator: (slug, login) =>
      request("POST", operatorWorkspacePath(slug, "administrators"), undefined, {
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
