import type { Context, MiddlewareHandler } from "hono";
import type * as z from "zod";
import type { AppEnv } from "./request-context.js";

// What a route reads of its query is declared where the route is registered, `takes(schema)`,
// and read by that schema alone, `askedOf(c, schema)`. So the parameters of every route, with
// their words and their bounds, stand in the record of what a release keeps
// (`surface/routes.txt`, ADR-0340): a query passes no schema of the package, and the snapshot
// of those does not see it.

const DECLARED = new WeakMap<object, z.ZodObject>();

/** Declares what a route reads of its query: the first thing after its path. It refuses nothing by itself, since who asks is decided first. */
export function takes(schema: z.ZodObject): MiddlewareHandler<AppEnv> {
  const declared: MiddlewareHandler<AppEnv> = async (c, next) => {
    c.set("takes", schema);
    await next();
  };
  DECLARED.set(declared, schema);
  return declared;
}

/** The query of a request as the schema its route declared reads it. A schema it did not declare is a mistake of the route's, and no request's. */
export function askedOf<S extends z.ZodObject>(
  c: Pick<Context<AppEnv>, "get" | "req">,
  schema: S,
): z.ZodSafeParseResult<z.output<S>> {
  if (c.get("takes") !== schema) {
    throw new Error(`${c.req.method} ${c.req.path} reads a query its route does not declare`);
  }
  return schema.safeParse(c.req.query());
}

/** What a handler registered on a route declares of its query, for the record; nothing for one that declares none. */
export const declaredBy = (handler: object): z.ZodObject | undefined => DECLARED.get(handler);
