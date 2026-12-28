import { AUTH_ROUTES, REST_ROUTES } from "@skillcdn/console/api";

// What a request costs of what a workspace's limits let through in a minute (ADR-0366), by the
// route that answers it. A route is a read or a write by its method, and the few that cost a
// process far more are named here, in this one file: `every-route.int.test.ts` walks the routes
// as they are registered and fails for one this file does not place, and for a name here that
// no route has any more.

/** What a request is counted as. */
export type RouteClass = "probe" | "read" | "write" | "heavy";

/** The points of each: a probe is never counted. */
export const POINTS: Readonly<Record<RouteClass, number>> = {
  probe: 0,
  read: 1,
  write: 5,
  heavy: 20,
};

/** A route as it is registered: its method, `ALL` where it takes every one, and its path. */
export interface RouteSaid {
  readonly method: string;
  readonly path: string;
}

/** A route's name in the lists of this file and in the record of the routes: `ANY` for every method. */
export const routeName = ({ method, path }: RouteSaid): string =>
  `${method === "ALL" ? "ANY" : method} ${path}`;

/**
 * What stands before the routes and answers nothing of its own: what every request gets, what
 * every request of the API gets, and the directory's turn at the sign-in's return (ADR-0242).
 */
export const BEFORE_THE_ROUTES: readonly string[] = [
  "ANY /*",
  "ANY /api/*",
  `ANY ${AUTH_ROUTES.callback("google")}`,
];

/** What a platform asks to know that the image runs: a full workspace is not read as a dead process. */
export const PROBES: readonly string[] = ["GET /healthz", "GET /readyz"];

/** A plugin's own endpoint takes every method: counted by the method it is asked with. */
export const BY_THE_METHOD_ASKED: readonly string[] = [
  `ANY ${REST_ROUTES.plugins}/:key/x/:name`,
  `ANY ${REST_ROUTES.plugins}/:key/x/:name/*`,
];

/** The routes that cost a process far more than a row read or written. */
export const HEAVY: readonly string[] = [
  // Bytes handed in: a body of megabytes, read whole, hashed and stored.
  `POST ${REST_ROUTES.agents}/me/sessions/:id/files`,
  `POST ${REST_ROUTES.plugins}/:key/files`,
  `POST ${REST_ROUTES.projects}/:key/docs/:path/files`,
  `POST ${REST_ROUTES.projects}/:key/runs/:id/files`,
  // Everything of one kind at once: read out, archived or taken away.
  `GET ${REST_ROUTES.plugins}/:key/export`,
  `POST ${REST_ROUTES.plugins}/:key/purge`,
  `POST ${REST_ROUTES.people}/:id/erase`,
  `POST ${REST_ROUTES.outsiders}/erase`,
  `POST ${REST_ROUTES.projects}/:key/tasks/archive`,
];

/**
 * The files the pages are made of: a page asks for a dozen or more of them at once, each is
 * answered in a moment, and a page with one refused does not open. They cost their points and
 * are not counted in flight.
 */
export const FILES: readonly string[] = [
  "GET /*",
  "GET /api/v1/plugin-runtime/console.css",
  "GET /api/v1/plugin-runtime/fonts.css",
  "GET /api/v1/plugin-runtime/assets/:file",
  `GET ${REST_ROUTES.plugins}/:key/web/:version/*`,
];

/**
 * The reads that wait for somebody by design, up to most of a minute: a request held there is
 * neither in flight nor answering, and costs its points alone.
 */
export const WAITING: readonly string[] = [
  `GET ${REST_ROUTES.decisions}/:id`,
  `GET ${REST_ROUTES.projects}/:key/decisions/:id`,
];

/**
 * What is asked before anybody is signed in: counted by the address it comes from whatever is
 * presented with it, and never against the workspace, so that a flood there takes nothing from
 * its members. The ticket's route stands only behind a front door (ADR-0362).
 */
export const BEFORE_SIGN_IN: readonly string[] = [
  "GET /auth/:provider/login",
  "GET /auth/:provider/callback",
  `GET ${AUTH_ROUTES.ticket}`,
  `POST ${REST_ROUTES.connect}`,
  `POST ${REST_ROUTES.connect}/claim`,
  `GET ${REST_ROUTES.setup}/:code`,
];

const READS = new Set(["GET", "HEAD"]);
const WRITES = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/** What a route is counted as, by how it is registered; nothing for one this file does not place. */
export function classOf(route: RouteSaid): RouteClass | undefined {
  const name = routeName(route);
  if (PROBES.includes(name)) {
    return "probe";
  }
  if (HEAVY.includes(name)) {
    return "heavy";
  }
  if (READS.has(route.method)) {
    return "read";
  }
  return WRITES.has(route.method) ? "write" : undefined;
}

/** Whether this file places the route: before the routes, in a class, or counted by the method asked. */
export const placed = (route: RouteSaid): boolean =>
  BEFORE_THE_ROUTES.includes(routeName(route)) ||
  BY_THE_METHOD_ASKED.includes(routeName(route)) ||
  classOf(route) !== undefined;

/** The route that answers, of those a request matched: the first that does not stand before the routes. */
export const answering = (matched: readonly RouteSaid[]): RouteSaid | undefined =>
  matched.find((route) => !BEFORE_THE_ROUTES.includes(routeName(route)));

/** What a request asks of the limits: its points, and how it is counted. */
export interface Asked {
  readonly cost: number;
  /** A file of the pages, or a read that waits by design: neither in flight nor answering. */
  readonly pointsOnly: boolean;
  /** Counted by its address whatever it presents. */
  readonly byAddress: boolean;
}

/**
 * What a request asks, by its method and the route that answers it; nothing for a probe. Where
 * no route answers, or one that takes every method, the method asked says it: anything that is
 * not a read costs as a write.
 */
export function askedOf(method: string, route: RouteSaid | undefined): Asked | undefined {
  const counted =
    (route === undefined ? undefined : classOf(route)) ?? (READS.has(method) ? "read" : "write");
  if (counted === "probe") {
    return undefined;
  }
  const name = route === undefined ? undefined : routeName(route);
  return {
    cost: POINTS[counted],
    pointsOnly: name !== undefined && (WAITING.includes(name) || FILES.includes(name)),
    byAddress: name !== undefined && BEFORE_SIGN_IN.includes(name),
  };
}
