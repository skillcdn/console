import { AUTH_ROUTES, REST_ROUTES } from "@skillcdn/console/api";

// What a request costs of what a workspace's limits let through in a minute (ADR-0366), by the
// route that answers it. A route is a read or a write by its method, and those that cost a
// process far more, or read more of a body than a request of the API's own words does, are named
// here, in this one file. `every-route.int.test.ts` walks the routes as they are registered and
// fails for one that takes every method, takes a form or reads such a body and is not named
// here, and for a name here that no route has any more. What else a new route costs a process
// only whoever writes it knows: a read of everything of one kind is named here by them.

/** What a request is counted as. */
export type RouteClass = "probe" | "read" | "write" | "heavy";

/** The points of each: a probe is never counted. */
export const POINTS: Readonly<Record<RouteClass, number>> = {
  probe: 0,
  read: 1,
  write: 5,
  heavy: 20,
};

const READS = new Set(["GET", "HEAD"]);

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
  `POST ${REST_ROUTES.projects}/:key/icon`,
  `POST ${REST_ROUTES.projects}/:key/runs/:id/files`,
  // Everything of one kind at once: read out, archived or taken away.
  `GET ${REST_ROUTES.plugins}/:key/export`,
  `POST ${REST_ROUTES.plugins}/:key/purge`,
  `POST ${REST_ROUTES.people}/:id/erase`,
  `POST ${REST_ROUTES.outsiders}/erase`,
  `POST ${REST_ROUTES.projects}/:key/tasks/archive`,
];

/**
 * The routes that take their words as JSON, or with files as the parts of a form: heavy where a
 * form comes, since the same bytes cost the same wherever they are handed in, and a write where
 * none does.
 */
export const WITH_FILES: readonly string[] = [
  `POST ${REST_ROUTES.agents}/:handle/signals`,
  `POST ${REST_ROUTES.projects}/:key/decisions`,
  `POST ${REST_ROUTES.projects}/:key/tasks/:id/comments`,
];

/**
 * The routes that read more of a body than the rest of the API, a megabyte or two, and are a
 * write all the same: words kept in a row or a few, with no file to hash and store.
 */
export const LONG_TEXTS: readonly string[] = [
  `PUT ${REST_ROUTES.agents}/me/runner/left`,
  `POST ${REST_ROUTES.agents}/me/sessions/:id/events`,
  `PUT ${REST_ROUTES.projects}/:key/docs/:path`,
  `PUT ${REST_ROUTES.rules}`,
];

/**
 * A question asked again every few seconds until there is an answer, by the method of a write
 * since it carries a secret: a command that waits to be let in asks for a quarter of an hour, and
 * an office of them behind one address is counted together. The one that is answered writes a
 * row, once.
 */
export const ASKED_AGAIN: readonly string[] = [`POST ${REST_ROUTES.connect}/claim`];

/**
 * The files the pages are made of: a page asks for a dozen or more of them at once, each is
 * answered in a moment, and a page with one refused does not open. They are the same for anybody
 * and look for nobody, so they cost whoever asks their points, and the workspace nothing. They
 * are not counted in flight, but among the files on their way to whoever asks, of which ten times
 * as many may be.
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

/** Whether a path is one of a route, whose names stand for one step each. */
const isOf = (route: string, path: string): boolean =>
  new RegExp(`^${route.slice(route.indexOf(" ") + 1).replaceAll(/:[a-z]+/g, "[^/]+")}$`).test(path);

/**
 * Whether a request is a read that waits for somebody: one of {@link WAITING} that asks to wait,
 * by its address, before any route has seen it. A path is compared as the routes read one, its
 * escapes undone.
 */
export function waitsByDesign(method: string, url: string): boolean {
  if (!READS.has(method.toUpperCase()) || !url.includes("?")) {
    return false;
  }
  try {
    const asked = new URL(url);
    if (!(Number(asked.searchParams.get("wait")) > 0)) {
      return false;
    }
    const path = decodeURI(asked.pathname);
    return WAITING.some((route) => isOf(route, path));
  } catch {
    // An address that does not read is refused by whoever answers it.
    return false;
  }
}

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
  if (READS.has(route.method) || ASKED_AGAIN.includes(name)) {
    return "read";
  }
  return WRITES.has(route.method) ? "write" : undefined;
}

/** Whether a route that takes a form, or reads more of a body than a request of the API's own words does, is named here with what that costs. */
export const placedWhole = (route: RouteSaid): boolean =>
  [HEAVY, WITH_FILES, LONG_TEXTS, BY_THE_METHOD_ASKED].some((names) =>
    names.includes(routeName(route)),
  );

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
  /** A file of the pages, the same for anybody: nothing of it is the workspace's. */
  readonly forAnybody: boolean;
}

/**
 * What a request asks, by its method, the route that answers it and whether it carries a form;
 * nothing for a probe. Where no route answers, or one that takes every method, the method asked
 * says it: anything that is not a read costs as a write.
 */
export function askedOf(
  method: string,
  route: RouteSaid | undefined,
  carries: { readonly form: boolean } = { form: false },
): Asked | undefined {
  const counted =
    (route === undefined ? undefined : classOf(route)) ?? (READS.has(method) ? "read" : "write");
  if (counted === "probe") {
    return undefined;
  }
  const name = route === undefined ? undefined : routeName(route);
  const among = (names: readonly string[]): boolean => name !== undefined && names.includes(name);
  return {
    cost: POINTS[carries.form && among(WITH_FILES) ? "heavy" : counted],
    pointsOnly: among(WAITING) || among(FILES),
    byAddress: among(BEFORE_SIGN_IN),
    forAnybody: among(FILES),
  };
}
