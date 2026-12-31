import { readdir, readFile } from "node:fs/promises";
import process from "node:process";
import { fileURLToPath } from "node:url";
import {
  AUTH_ROUTES,
  MAX_FILE_BYTES,
  PERSON_HEADER,
  PROVIDER_KEYS,
  pluginPath,
  projectPath,
  REST_ROUTES,
} from "@skillcdn/console/api";
import { beforeAll, describe, expect, it } from "vitest";
import * as z from "zod";
import { formDeclaredBy } from "./http/form.js";
import {
  ASKED_AGAIN,
  BEFORE_SIGN_IN,
  BY_THE_METHOD_ASKED,
  FILES,
  HEAVY,
  LONG_TEXTS,
  placed,
  placedWhole,
  routeName,
  PROBES as UNCOUNTED,
  WAITING,
  WITH_FILES,
} from "./http/points.js";
import { declaredBy } from "./http/query.js";
import { eventsDeclaredBy } from "./http/stream.js";
import { apiOf, errorOf, fromPages } from "./testing/api.js";
import { pluginsOn } from "./testing/plugin-console.js";
import { VAULT_PLUGIN_DIR } from "./testing/plugins.js";
import { expectRecorded, limitsOf } from "./testing/surface.js";

// What holds on every route of the API that changes something, asked of the routes as they are
// registered: a body larger than the route can hold is refused before it is read, and a request
// that carries a session comes from the console's own pages. A new route is held to both without
// a line here, or is named here with why it is not. Needs PostgreSQL and the compiled plugin host.

const h = pluginsOn(process.env, { vault: VAULT_PLUGIN_DIR });
const { send, makeAgent, idOf } = apiOf(h);
const IN = projectPath("web");
let alice: string;
/** An agent account, signed in on the pages. */
let mira: string;

beforeAll(async () => {
  alice = await h.signIn("alice");
  await h.project(alice, { key: "web", name: "The web app", visibility: "workspace" });
  await makeAgent(alice, { login: "carol", handle: "mira", name: "Mira" });
  mira = await h.signIn("carol");
}, 120_000);

/** What no session is asked for: a command that asks to be connected and claims it, and a token given up by itself. */
const BY_NO_SESSION = [
  `DELETE ${REST_ROUTES.me}/token: 400 request.invalid`,
  `POST ${REST_ROUTES.connect}: 400 request.invalid`,
  `POST ${REST_ROUTES.connect}/claim: 400 request.invalid`,
];
/** What the runner of an agent account says, with its token: a session is refused there from any page. And a read that is asked with a body. */
const BY_A_RUNNER = [
  `PUT ${REST_ROUTES.agents}/me/runner: 403 agent.own_command`,
  `POST ${REST_ROUTES.agents}/me/signals: 403 agent.own_command`,
  `POST ${REST_ROUTES.agents}/me/writers: 400 request.invalid`,
  `POST ${REST_ROUTES.agents}/me/settings/moved: 403 agent.own_command`,
  `PUT ${REST_ROUTES.agents}/me/runner/left: 403 agent.own_command`,
  `PUT ${REST_ROUTES.agents}/me/move/prepared: 403 agent.own_command`,
  `POST ${REST_ROUTES.agents}/me/sessions: 403 agent.own_command`,
  `POST ${REST_ROUTES.agents}/me/sessions/:id/events: 403 agent.own_command`,
  `POST ${REST_ROUTES.agents}/me/sessions/:id/files: 403 agent.own_command`,
  `POST ${REST_ROUTES.agents}/me/sessions/:id/end: 403 agent.own_command`,
];
/** The most a request of the API's own words is read: what reads more says what that costs. */
const MAX_WORDS_BYTES = 256 * 1024;
/** The writes that say everything by their path. */
const READ_NO_BODY = [
  `POST ${AUTH_ROUTES.logout}`,
  `POST ${REST_ROUTES.connect}/:code/deny`,
  `POST ${REST_ROUTES.projects}/:key/archive`,
  `POST ${REST_ROUTES.projects}/:key/restore`,
  `POST ${REST_ROUTES.projects}/:key/tasks/:id/archive`,
  `POST ${REST_ROUTES.projects}/:key/tasks/:id/restore`,
  `POST ${REST_ROUTES.projects}/:key/pack-token/connect`,
  `POST ${REST_ROUTES.projects}/:key/pack-token/connect/claim`,
  `POST ${REST_ROUTES.projects}/:key/docs/:path/archive`,
  `POST ${REST_ROUTES.projects}/:key/docs/:path/restore`,
  `POST ${REST_ROUTES.workspaceDirectory}/read`,
  `POST ${REST_ROUTES.workspacePackToken}/connect`,
  `POST ${REST_ROUTES.workspacePackToken}/connect/claim`,
  `POST ${REST_ROUTES.rules}/archive`,
  `POST ${REST_ROUTES.agents}/:handle/invitation`,
  `POST ${REST_ROUTES.plugins}/:key/disable`,
];

/** What is answered to whoever asks, with nothing of anybody's in it: a session given with it is not looked at. */
const OF_NOBODY = [
  `POST ${REST_ROUTES.connect}`,
  `POST ${REST_ROUTES.connect}/claim`,
  "GET /api/v1/setup/:code",
  `GET ${REST_ROUTES.plugins}/:key/frame`,
  `GET ${REST_ROUTES.plugins}/:key/web/:version/*`,
  "GET /api/v1/plugin-runtime/console.css",
  "GET /api/v1/plugin-runtime/fonts.css",
  "GET /api/v1/plugin-runtime/assets/:file",
];

/** What a platform asks to know whether the image runs and whether it is ready. */
const PROBES = ["/healthz", "/readyz"];

/** The routes that change something, by method and path, each once. */
const writes = (): readonly { readonly method: string; readonly path: string }[] => {
  const found = new Map(
    h.app.routes
      .filter(({ method }) => ["POST", "PUT", "PATCH", "DELETE"].includes(method))
      .map(({ method, path }) => [`${method} ${path}`, { method, path }]),
  );
  // Fewer, and the routes are not read as they are registered.
  expect(found.size).toBeGreaterThan(100);
  return [...found.values()];
};
/** A path of the route's: the project and the plugin there are, and for the rest a name nothing has. */
const pathOf = (path: string) =>
  path
    .replace(`${REST_ROUTES.projects}/:key`, IN)
    .replace(`${REST_ROUTES.plugins}/:key`, pluginPath("vault"))
    .replace(/:\w+(?:\{[^}]*\})?/g, "none");

/** How often each module of the API's (`src/http`) uses what a pattern finds, those that do. */
const usesOf = async (pattern: RegExp): Promise<Record<string, number>> => {
  const folder = fileURLToPath(new URL("./http/", import.meta.url));
  const uses: Record<string, number> = {};
  for (const name of (await readdir(folder, { recursive: true })).sort()) {
    if (name.endsWith(".ts") && !name.endsWith(".test.ts")) {
      const found = [...(await readFile(`${folder}${name}`, "utf8")).matchAll(pattern)].length;
      if (found > 0) {
        uses[name] = found;
      }
    }
  }
  return uses;
};

describe("the surface of the API", () => {
  it("reads of a query what the route declares, and nothing beside it", async () => {
    // Read with the names a route declares (`http/query.ts`), which the record prints; a schema
    // the route did not declare is refused when it is read. What reads one past that: signing
    // in, with where to lead back to and what a provider sends a person back with, in both of
    // its places; a plugin's own endpoint, which is handed the query whole; and whether a decision
    // is waited for, which the front door of several workspaces asks before a route has the request.
    expect(await usesOf(/\.req\.quer(?:y|ies)\(|searchParams/g)).toEqual({
      "auth.ts": 4,
      "directory-rest.ts": 1,
      "plugins-rest.ts": 1,
      "points.ts": 1,
      "query.ts": 1,
    });
  });

  it("reads the parts of a form and tells the events of a stream as the route declares them", async () => {
    // By the names a route declares (`http/form.ts`, `http/stream.ts`), which the record prints:
    // what reads a form or writes a stream past those two is in no record. What tells one by its
    // type, where an answer is counted until it is gone, writes none.
    expect(await usesOf(/\.formData\(|\.parseBody\(/g)).toEqual({ "form.ts": 1 });
    expect(await usesOf(/\bstreamSSE\(|\.writeSSE\(|text\/event-stream/g)).toEqual({
      "outgoing.ts": 1,
      "stream.ts": 2,
    });
  });

  it("answers at the routes that are recorded, by method and path", async () => {
    // What a program and the image's keeper go by: the API, and the two probes. What stands
    // before the routes (`*`, `/api/*`) is none of them; a route for every method is a
    // plugin's endpoint, said as ANY.
    const routes = new Set<string>();
    const parameters = new Set<string>();
    for (const { method, path, handler } of h.app.routes) {
      if (!path.startsWith("/api/v1/") && !PROBES.includes(path)) {
        continue;
      }
      const route = `${method === "ALL" ? "ANY" : method} ${path}`;
      routes.add(route);
      const declared = declaredBy(handler);
      for (const [name, schema] of Object.entries(declared?.shape ?? {})) {
        const parameter = `${route} ?${name}`;
        parameters.add(schema.safeParse(undefined).success ? parameter : `${parameter} (required)`);
        const said = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" });
        for (const line of limitsOf(parameter, said)) {
          parameters.add(line);
        }
      }
      for (const [part, how] of Object.entries(formDeclaredBy(handler) ?? {})) {
        parameters.add(`${route} form`);
        parameters.add(
          `${route} form.${part}${{ needed: " (required)", may: "", several: "[]" }[how]}`,
        );
      }
      for (const event of eventsDeclaredBy(handler) ?? []) {
        parameters.add(`${route} tells ${event}`);
      }
    }
    // Where a provider sends a person back to, which an operator registered there.
    for (const provider of PROVIDER_KEYS) {
      const back = AUTH_ROUTES.callback(provider);
      const registered = back.replace(`/${provider}/`, "/:provider/");
      if (h.app.routes.some(({ method, path }) => method === "GET" && path === registered)) {
        routes.add(`GET ${back}`);
      }
    }
    // Fewer, and the routes are not read as they are registered.
    expect(routes.size).toBeGreaterThan(200);
    expect(parameters.size).toBeGreaterThan(150);
    await expectRecorded(
      "routes",
      [
        "The routes of the REST API, the image's two probes and the addresses an operator",
        "registers at the provider people sign in with, as the app registers them (src/http):",
        "each by its method and its path, a segment that stands for a name behind a colon, and",
        "what it reads of its query behind a question mark, with the words and the bounds of",
        "each. The parts a route reads of a form stand under `form`, one that comes any number",
        "of times with [], and the events a stream tells behind `tells`. What a route takes as",
        "JSON and what it answers is held by the snapshot of the schemas",
        "(scripts/rest-schemas.snapshot.json), and is not written here a second time.",
      ],
      [...routes, ...parameters].sort(),
    );
  });
});

/** A write whose body says it is this long, by nobody: refused before it is asked who asks. */
const claiming = (method: string, path: string, type: string, bytes: number) =>
  h.request(path, {
    method,
    headers: { "content-type": type, "content-length": String(bytes) },
    body: "{}",
  });

describe("what a request costs of what a workspace's limits let through (ADR-0366)", () => {
  it("is said of every route: a read or a write by its method, or a place in the one file that names the rest", () => {
    // A route that takes every method, or one that stands before the routes, is in no class by
    // its method: it is named in `http/points.ts`, or this fails.
    expect(h.app.routes.length).toBeGreaterThan(200);
    expect(h.app.routes.filter((route) => !placed(route)).map(routeName)).toEqual([]);
  });

  it("is said in that file of every route that takes a form, or reads more of a body than the API's own words", async () => {
    // By its method alone such a route is a write like any other, and what it costs this process
    // is more: whoever adds one says there what it costs, or this fails.
    const forms = h.app.routes.filter(({ handler }) => formDeclaredBy(handler) !== undefined);
    expect(forms.length).toBeGreaterThan(5);
    const long: { readonly method: string; readonly path: string }[] = [];
    for (const { method, path } of writes()) {
      if (method === "DELETE" || READ_NO_BODY.includes(`${method} ${path}`)) {
        continue;
      }
      const answer = await claiming(method, pathOf(path), "application/json", MAX_WORDS_BYTES + 1);
      if (answer.status !== 413) {
        long.push({ method, path });
      }
    }
    expect(long.length).toBeGreaterThan(2);
    const unplaced = [...forms, ...long].filter((route) => !placedWhole(route)).map(routeName);
    expect([...new Set(unplaced)]).toEqual([]);
    // And none is named there for a body it no longer reads.
    const whole = new Set([...forms, ...long].map(routeName));
    expect([...WITH_FILES, ...LONG_TEXTS].filter((name) => !whole.has(name))).toEqual([]);
  });

  it("names only routes there are, in the lists of that file", () => {
    const registered = new Set(h.app.routes.map(routeName));
    const named = [
      ...UNCOUNTED,
      ...BY_THE_METHOD_ASKED,
      ...HEAVY,
      ...WITH_FILES,
      ...LONG_TEXTS,
      ...FILES,
      ...WAITING,
      ...BEFORE_SIGN_IN,
    ];
    expect(named.length).toBeGreaterThan(20);
    // The ticket's route stands only behind a front door (ADR-0362), and the files of the pages
    // only where a build of them is served: this console has neither.
    const elsewhere = ["GET /*", `GET ${AUTH_ROUTES.ticket}`];
    expect(named.filter((name) => !registered.has(name))).toEqual(elsewhere);
    expect(ASKED_AGAIN.filter((name) => !registered.has(name))).toEqual([]);
    // No name twice: a route is counted one way.
    expect(new Set(named).size).toBe(named.length);
  });
});

describe("a request that carries a session", () => {
  it("changes nothing unless it comes from the console's own pages, on any route", async () => {
    // Asked by an administrator, and by an agent account of the routes that are its own.
    const taken = async (cookie: string, of: (path: string) => boolean) => {
      const passed: string[] = [];
      for (const { method, path } of writes().filter((one) => of(one.path))) {
        const from = { cookie, origin: "https://elsewhere.example" };
        // With nothing a route could read as its own: it asks from where before what it was sent.
        const answer = await send(from, method, pathOf(path), {});
        const said = `${answer.status} ${await errorOf(answer)}`;
        if (said !== "403 auth.forbidden_origin") {
          passed.push(`${method} ${path}: ${said}`);
        }
      }
      return passed;
    };
    const ofAgents = (path: string) => path.startsWith(`${REST_ROUTES.agents}/me/`);
    expect(await taken(alice, (path) => !ofAgents(path))).toEqual(BY_NO_SESSION);
    expect(await taken(mira, ofAgents)).toEqual(BY_A_RUNNER);
  });
});

describe("a request made for one person on another's session (ADR-0334)", () => {
  it("is answered and done nothing on any route, a read and a write alike", async () => {
    const bob = await h.signIn("bob");
    const from = { ...fromPages(alice), [PERSON_HEADER]: await idOf(bob) };
    const taken = new Set<string>();
    let asked = 0;
    for (const { method, path } of h.app.routes) {
      // What is the API's, and the sign-out: the pages themselves are everyone's.
      if (method === "ALL" || !(path.startsWith("/api/v1/") || path === AUTH_ROUTES.logout)) {
        continue;
      }
      asked += 1;
      const answer = await send(from, method, pathOf(path), method === "GET" ? undefined : {});
      if (answer.status !== 401 || !(await answer.text()).includes('"auth.another_person"')) {
        taken.add(`${method} ${path}`);
      }
    }
    expect(asked).toBeGreaterThan(200);
    expect([...taken]).toEqual(OF_NOBODY);
    // Alice is signed in yet, and is answered where the page is hers.
    const own = { ...fromPages(alice), [PERSON_HEADER]: await idOf(alice) };
    expect((await send(own, "GET", REST_ROUTES.projects)).status).toBe(200);
    expect((await send(alice, "GET", REST_ROUTES.projects)).status).toBe(200);
  });
});

describe("how large a body a route reads", () => {
  it("is bounded, on every route that reads one", async () => {
    const unbounded: string[] = [];
    for (const { method, path } of writes()) {
      const answer = await claiming(method, pathOf(path), "application/json", 2 * MAX_FILE_BYTES);
      if (answer.status !== 413 && method !== "DELETE") {
        unbounded.push(`${method} ${path}`);
      }
    }
    expect(unbounded.toSorted()).toEqual(READ_NO_BODY.toSorted());
  });

  it("is nothing, on a route that takes something away or is named as reading none", async () => {
    const read: string[] = [];
    for (const { method, path } of writes()) {
      if (method !== "DELETE" && !READ_NO_BODY.includes(`${method} ${path}`)) {
        continue;
      }
      const body = new ReadableStream<Uint8Array>(
        {
          pull: (controller) => {
            read.push(`${method} ${path}`);
            controller.close();
          },
        },
        { highWaterMark: 0 },
      );
      const request = { method, headers: fromPages(alice), body, duplex: "half" as const };
      expect((await h.request(pathOf(path), request)).status).toBeLessThan(500);
    }
    expect(read).toEqual([]);
  });

  it.each([
    ["a task", "POST", `${IN}/tasks`],
    ["a comment", "POST", `${IN}/tasks/1/comments`],
    ["a decision", "POST", `${IN}/decisions`],
    ["a report", "POST", `${IN}/runs/1/reports`],
    ["an agent account", "POST", REST_ROUTES.agents],
    ["a plugin's command", "POST", pluginPath("vault", "invoke")],
    ["a plugin's settings", "PATCH", pluginPath("vault", "settings")],
  ])("is a few fields and a text for %s, not a file's worth", async (_, method, path) => {
    const over = await claiming(method, path, "application/json", MAX_WORDS_BYTES + 1);
    expect(over.status).toBe(413);
    expect(await errorOf(over)).toBe("request.too_large");
  });

  it.each([
    ["a comment", `${IN}/tasks/1/comments`],
    ["a decision", `${IN}/decisions`],
    ["a run", `${IN}/runs/1/files`],
    ["a page", `${IN}/docs/guide/files`],
    ["a plugin's command", pluginPath("vault", "files")],
  ])("is one file's, and the form around it, for the files of %s", async (_, path) => {
    const form = "multipart/form-data; boundary=x";
    const over = await claiming("POST", path, form, MAX_FILE_BYTES + 64 * 1024 + 1);
    expect(over.status).toBe(413);
    expect(await errorOf(over)).toBe("request.too_large");
    expect((await claiming("POST", path, form, MAX_FILE_BYTES)).status).not.toBe(413);
  });
});
