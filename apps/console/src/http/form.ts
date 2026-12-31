import type { Context, MiddlewareHandler } from "hono";
import type { AppEnv } from "./request-context.js";

// The parts a route reads of a form are declared where the route is registered,
// `takesForm({ ... })`, and read by those names alone. So they stand in the record of what a
// release keeps (`surface/routes.txt`, ADR-0340), as what it reads of its query does
// (`query.ts`): what sends a file names its parts, and the snapshot of the schemas has none of
// those names.

/** How a form carries a part: it must, it may, or any number of times. */
export type PartKind = "needed" | "may" | "several";
export type FormParts = Readonly<Record<string, PartKind>>;

/** What a route takes as a form: `declared` goes ahead of its handler, which reads with `read`. */
export interface TakenForm<Name extends string> {
  /** The first thing after the route's path. It refuses nothing by itself, since who asks is decided first. */
  readonly declared: MiddlewareHandler<AppEnv>;
  /** The form of a request, or nothing where its body is none. A route that did not declare it is a mistake of the route's, and no request's. */
  readonly read: (c: Context<AppEnv>) => Promise<SentForm<Name> | undefined>;
}

/** A form that came, read by the names declared for it: a name beside them does not compile. */
export interface SentForm<Name extends string> {
  readonly get: (name: Name) => ReturnType<FormData["get"]>;
  readonly getAll: (name: Name) => ReturnType<FormData["getAll"]>;
}

const DECLARED = new WeakMap<object, FormParts>();

export function takesForm<const Parts extends FormParts>(
  parts: Parts,
): TakenForm<keyof Parts & string> {
  const declared: MiddlewareHandler<AppEnv> = async (c, next) => {
    c.set("form", parts);
    await next();
  };
  DECLARED.set(declared, parts);
  return {
    declared,
    read: async (c) => {
      if (c.get("form") !== parts) {
        throw new Error(`${c.req.method} ${c.req.path} reads a form its route does not declare`);
      }
      return await c.req.formData().catch(() => undefined);
    },
  };
}

/** What a part of a form that is JSON may weigh, in characters: as much as a body that is JSON. */
export const MAX_JSON_PART = 256 * 1024;

/**
 * What a part of a form that is JSON says. It throws where it says nothing: it is none, or is
 * longer than any route takes. Read by this alone, so that what looks a form through for a
 * secret (`words-held.ts`) reads a part as its route does.
 */
export function jsonOfPart(part: ReturnType<FormData["get"]>, most = MAX_JSON_PART): unknown {
  if (typeof part !== "string" || part.length > most) {
    throw new SyntaxError("The part is no JSON a route takes.");
  }
  return JSON.parse(part);
}

/** Whether a request says its body is a form of parts, by its content type. */
export const carriesForm = (contentType: string | undefined): boolean =>
  (contentType ?? "").toLowerCase().startsWith("multipart/form-data");

/** What a handler registered on a route declares of a form, for the record; nothing for one that declares none. */
export const formDeclaredBy = (handler: object): FormParts | undefined => DECLARED.get(handler);
