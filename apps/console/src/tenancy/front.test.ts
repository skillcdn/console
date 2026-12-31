import { EventEmitter } from "node:events";
import { AUTH_ROUTES } from "@skillcdn/console/api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkspaceRow } from "../db/control/workspaces.js";
import type { ApiUnit } from "../roles/api.js";
import { createFront, hostOfRequest, refusedWhileSuspended } from "./front.js";
import { type Units, WorkspaceUnserved } from "./units.js";

// Routing by host (ADR-0361), without a database: which header names the host, what a suspended
// workspace refuses, and what each kind of name is answered.

const request = (headers: Record<string, string>, url = "https://sent.example.com/x"): Request =>
  new Request(url, { headers });

describe("the host a request is for", () => {
  it("is the one its Host header names, as the registry keeps one", () => {
    expect(hostOfRequest(request({ host: "Acme.Console.Example.com:443" }))).toBe(
      "acme.console.example.com",
    );
    expect(hostOfRequest(request({ host: "acme.console.example.com." }))).toBe(
      "acme.console.example.com",
    );
  });

  it("is none where the header is not one name", () => {
    for (const host of [
      "acme.console.example.com, globex.console.example.com",
      "127.0.0.1",
      "127.0.0.1:8080",
      "[::1]:8080",
      "acme.console.example.com:port",
      "acme..console.example.com",
      "acme console.example.com",
      "acme.console.example.com/evil",
      "user@acme.console.example.com",
      "",
    ]) {
      expect(hostOfRequest(request({ host })), host).toBeUndefined();
    }
  });

  it("is read from the address the request was sent to where it carries no header", () => {
    expect(hostOfRequest(request({}, "https://acme.console.example.com/x"))).toBe(
      "acme.console.example.com",
    );
    expect(hostOfRequest(request({}, "http://0.0.0.0:8080/x"))).toBeUndefined();
  });

  it("is read from no other header, whatever one says", () => {
    for (const [name, value] of [
      ["x-forwarded-host", "globex.console.example.com"],
      ["x-forwarded-host", ""],
      ["forwarded", "host=globex.console.example.com"],
      ["x-original-host", "globex.console.example.com"],
      ["x-host", "globex.console.example.com"],
    ] as const) {
      const sent = request({ host: "acme.console.example.com", [name]: value });
      expect(hostOfRequest(sent), name).toBe("acme.console.example.com");
      expect(hostOfRequest(request({ host: "", [name]: value })), name).toBeUndefined();
    }
  });
});

describe("a suspended workspace", () => {
  it("is read, and signed out of", () => {
    for (const [method, path] of [
      ["GET", "/"],
      ["GET", "/api/v1/tasks"],
      ["HEAD", "/api/v1/me"],
      ["OPTIONS", "/api/v1/tasks"],
      ["GET", "/api/v1/agents/me/signals"],
      ["GET", "/api/v1/agents/flora/signals"],
      ["GET", "/api/v1/agents/me/secrets"],
      ["GET", "/api/v1/agents/flora/secrets"],
      ["GET", "/api/v1/events/stream"],
      ["POST", "/auth/logout"],
      ["get", "/api/v1/tasks"],
    ] as const) {
      expect(refusedWhileSuspended(method, path), `${method} ${path}`).toBe(false);
    }
  });

  it("lets its people in: the steps of a sign-in are read, and none of them takes a change", () => {
    for (const path of [AUTH_ROUTES.login("gh"), AUTH_ROUTES.login("google"), AUTH_ROUTES.ticket]) {
      expect(refusedWhileSuspended("GET", path), `GET ${path}`).toBe(false);
      expect(refusedWhileSuspended("POST", path), `POST ${path}`).toBe(true);
    }
  });

  it("takes no change", () => {
    for (const [method, path] of [
      ["POST", "/api/v1/tasks"],
      ["PUT", "/api/v1/settings"],
      ["PATCH", "/api/v1/tasks/1"],
      ["DELETE", "/api/v1/tokens/1"],
      ["POST", "/mcp"],
      ["POST", "/auth/logout/"],
      ["POST", "/auth/logout%2f"],
      ["delete", "/api/v1/tasks/1"],
      ["PROPFIND", "/"],
    ] as const) {
      expect(refusedWhileSuspended(method, path), `${method} ${path}`).toBe(true);
    }
  });

  it("hands no agent a secret of its own, however the path is written", () => {
    for (const path of [
      "/api/v1/agents/me/secrets/registry",
      "/api/v1/agents/me/secrets/regi%73try",
      "/api/v1/agents/me/secret%73/registry",
      "/api/v1/agents/m%65/secrets/a.b_c-d",
    ]) {
      expect(refusedWhileSuspended("GET", path), path).toBe(true);
      expect(refusedWhileSuspended("HEAD", path), path).toBe(true);
    }
  });

  it("wakes no agent: a runner is not handed its signals, however the path is written", () => {
    for (const path of [
      "/api/v1/agents/me/signals/stream",
      "/api/v1/agents/me/signals/strea%6d",
      "/api/v1/agents/m%65/signals/stream",
      "/api/v1/agents/me/signals/stream%",
      "/api/v1/%zz",
    ]) {
      expect(refusedWhileSuspended("GET", path), path).toBe(true);
      expect(refusedWhileSuspended("HEAD", path), path).toBe(true);
    }
  });
});

const row = (over: Partial<WorkspaceRow>): WorkspaceRow => ({
  id: "0193f2a0-0000-7000-8000-000000000001",
  slug: "acme",
  name: "Acme",
  host: "acme.console.example.com",
  databaseName: "cw_0000000000000001",
  databasePasswordSealed: "sealed",
  databaseUrlSealed: null,
  secretSealed: "sealed",
  secretPreviousSealed: null,
  blobPrefix: "w/1/",
  adoptedFrom: null,
  state: "active",
  closedAt: null,
  stillSince: null,
  schemaVersion: null,
  migratedAt: null,
  createdAt: new Date(0),
  lastActiveAt: null,
  limitSet: null,
  limits: null,
  limitsUntil: null,
  makingStep: null,
  makingAt: null,
  makingStoppedAt: null,
  ...over,
});

/** A front over rows in memory and units that answer with the id of the workspace asked for. */
function frontOf(
  rows: readonly WorkspaceRow[],
  over: {
    readonly enter?: Units["enter"];
    readonly ready?: boolean;
    readonly frontDoor?: (request: Request) => Response;
    readonly unread?: boolean;
    readonly unit?: ApiUnit["fetch"];
    readonly pages?: Parameters<typeof createFront>[0]["pages"];
    readonly workspacesUrl?: string;
  } = {},
) {
  const entered: string[] = [];
  const left: string[] = [];
  const streams: string[] = [];
  const stood: string[] = [];
  const units: Units = {
    enter:
      over.enter ??
      (async (found) => {
        entered.push(found.id);
        const unit: ApiUnit = {
          fetch: over.unit ?? (() => new Response(`board of ${found.slug}`)),
          signIn: [],
          drain: () => undefined,
          issueSignInTicket: async () => undefined,
          close: async () => undefined,
        };
        return {
          unit,
          streams: () => void streams.push(found.id),
          still: () => void stood.push(found.id),
          leave: () => void left.push(found.id),
        };
      }),
    changed: () => undefined,
    sweep: async () => undefined,
    awake: () => [],
    drain: () => undefined,
    close: async () => undefined,
  };
  const front = createFront({
    host: "console.example.com",
    workspaceOf: async (host) => {
      if (over.unread === true) {
        throw new WorkspaceUnserved("unread", 2);
      }
      return rows.find((one) => one.host === host);
    },
    units,
    ready: async () =>
      over.ready === false ? { ready: false, status: "control_unreachable" } : { ready: true },
    frontDoor: over.frontDoor,
    pages: over.pages,
    workspacesUrl: over.workspacesUrl,
  });
  const ask = (
    host: string,
    path = "/api/v1/me",
    { accept, ...init }: RequestInit & { accept?: string } = {},
  ) =>
    front.fetch(
      new Request(`https://sent.example.com${path}`, {
        ...init,
        headers: { host, ...(accept === undefined ? {} : { accept }) },
      }),
    );
  return { front, ask, entered, left, streams, stood };
}

const NOTHING = { error: { code: "not_found", message: "There is nothing at this path." } };

describe("routing by host", () => {
  const acme = row({});
  const globex = row({
    id: "0193f2a0-0000-7000-8000-000000000002",
    slug: "globex",
    host: "globex.console.example.com",
    databaseName: "cw_0000000000000002",
  });

  it("hands a request to the unit of the workspace its host names, and to no other", async () => {
    const { ask, entered, left } = frontOf([acme, globex]);
    expect(await (await ask("acme.console.example.com")).text()).toBe("board of acme");
    expect(await (await ask("GLOBEX.console.example.com:443")).text()).toBe("board of globex");
    expect(entered).toEqual([acme.id, globex.id]);
    // With no connection to wait on, a request has left once its answer is made.
    expect(left).toEqual([acme.id, globex.id]);
  });

  it("answers any other name with nothing of any workspace in it", async () => {
    const { ask, entered } = frontOf([acme, globex]);
    for (const host of [
      "initech.console.example.com",
      "example.com",
      "127.0.0.1:8080",
      "acme.console.example.com, globex.console.example.com",
      "acme.console.example.com.evil.example",
    ]) {
      const answered = await ask(host);
      expect(answered.status, host).toBe(404);
      expect(await answered.json()).toEqual(NOTHING);
      expect(answered.headers.get("cache-control")).toBe("no-store");
    }
    expect(entered).toEqual([]);
  });

  it("says where the front door's list of workspaces is with what it answers in a workspace's place, whatever the name", async () => {
    const workspacesUrl = "https://console.example.com/workspaces";
    const said = async (over: Parameters<typeof frontOf>[1], host: string, method = "GET") => {
      const answered = await frontOf(
        [acme, row({ id: "s", host: "still.console.example.com", state: "suspended" })],
        { workspacesUrl, ...over },
      ).ask(host, "/api/v1/tasks", { method });
      return (await answered.json()) as unknown;
    };
    expect(await said({}, "initech.console.example.com")).toEqual({ ...NOTHING, workspacesUrl });
    const gone = {
      enter: async () => {
        throw new WorkspaceUnserved("keys", 7);
      },
    };
    for (const over of [gone, { unread: true }]) {
      expect(await said(over, "acme.console.example.com")).toEqual({
        error: { code: "workspace.unavailable", message: expect.any(String) },
        workspacesUrl,
      });
    }
    // One that is suspended answers for itself, and a name that is no host is nobody's reader.
    expect(await said({}, "still.console.example.com", "POST")).not.toHaveProperty("workspacesUrl");
    expect(await said({}, "127.0.0.1")).toEqual(NOTHING);
  });

  it("answers a workspace being made or taken away as a name that is nobody's", async () => {
    for (const state of ["making", "deleting"] as const) {
      const { ask, entered } = frontOf([row({ state })]);
      const answered = await ask("acme.console.example.com");
      expect(answered.status).toBe(404);
      expect(await answered.json()).toEqual(NOTHING);
      expect(entered).toEqual([]);
    }
  });

  it("has the front door answer at the deployment's own origin, and nothing where there is none", async () => {
    const without = frontOf([acme]);
    expect((await without.ask("console.example.com", "/")).status).toBe(404);
    const withOne = frontOf([acme], { frontDoor: () => new Response("the front door") });
    expect(await (await withOne.ask("console.example.com", "/")).text()).toBe("the front door");
    expect(await (await withOne.ask("acme.console.example.com", "/")).text()).toBe("board of acme");
    expect(withOne.entered).toEqual([acme.id]);
  });

  it("refuses every change in a suspended workspace, and lets it be read", async () => {
    const { ask, entered } = frontOf([row({ state: "suspended" })]);
    const read = await ask("acme.console.example.com", "/api/v1/tasks");
    expect(await read.text()).toBe("board of acme");
    for (const [method, path] of [
      ["POST", "/api/v1/tasks"],
      ["DELETE", "/api/v1/tasks/1"],
      ["GET", "/api/v1/agents/me/signals/stream"],
    ] as const) {
      const refused = await ask("acme.console.example.com", path, { method });
      expect(refused.status, `${method} ${path}`).toBe(403);
      expect(await refused.json()).toEqual({
        error: {
          code: "workspace.suspended",
          message: "This workspace is suspended: it can be read, and nothing in it can be changed.",
        },
      });
    }
    const out = await ask("acme.console.example.com", "/auth/logout", { method: "POST" });
    expect(await out.text()).toBe("board of acme");
    // What was refused never reached the unit.
    expect(entered).toHaveLength(2);
  });

  it("says that a closed workspace is, whatever is asked of it, and asks nothing of it", async () => {
    const workspacesUrl = "https://console.example.com/workspaces";
    const { ask, entered } = frontOf([row({ state: "closed", closedAt: new Date(0) })], {
      workspacesUrl,
    });
    for (const [method, path] of [
      ["GET", "/api/v1/tasks"],
      ["GET", "/api/v1/agents/me/signals/stream"],
      ["GET", "/"],
      ["POST", "/api/v1/tasks"],
      ["POST", "/auth/logout"],
      ["GET", "/auth/login/gh"],
    ] as const) {
      const refused = await ask("acme.console.example.com", path, { method });
      expect(refused.status, `${method} ${path}`).toBe(403);
      expect(refused.headers.get("cache-control")).toBe("no-store");
      expect(await refused.json()).toEqual({
        error: {
          code: "workspace.closed",
          message:
            "This workspace is closed: nobody can open it until whoever runs the console opens it again.",
        },
        workspacesUrl,
      });
    }
    expect(entered).toEqual([]);
  });

  it("says a workspace that cannot be served is unavailable, when to ask again, and nothing of why", async () => {
    for (const reason of ["keys", "separation", "schema", "unreachable", "failed"] as const) {
      const { ask } = frontOf([acme], {
        enter: async () => {
          throw new WorkspaceUnserved(reason, 7);
        },
      });
      const answered = await ask("acme.console.example.com");
      expect(answered.status).toBe(503);
      expect(answered.headers.get("retry-after")).toBe("7");
      expect(await answered.json()).toEqual({
        error: {
          code: "workspace.unavailable",
          message: "This workspace cannot be reached for now. Try again shortly.",
        },
      });
    }
  });

  it("says the same of every name while the registry is not read, and of none that it is no workspace's", async () => {
    const { ask } = frontOf([acme], { unread: true });
    for (const host of ["acme.console.example.com", "initech.console.example.com"]) {
      const answered = await ask(host);
      expect(answered.status).toBe(503);
      expect(answered.headers.get("retry-after")).toBe("2");
    }
    // A name that is no name at all is nobody's, read or not.
    expect((await ask("127.0.0.1")).status).toBe(404);
  });

  it("says which requests are answered by a stream, and says it before they have left", async () => {
    const asked = frontOf([acme], {
      unit: (request) =>
        new Response("", {
          headers: {
            "content-type": request.url.endsWith("/stream")
              ? "text/event-stream; charset=utf-8"
              : "application/json",
          },
        }),
    });
    await asked.ask("acme.console.example.com", "/api/v1/me");
    expect([asked.streams, asked.left]).toEqual([[], [acme.id]]);
    await asked.ask("acme.console.example.com", "/api/v1/events/stream");
    expect([asked.streams, asked.left]).toEqual([[acme.id], [acme.id, acme.id]]);
  });

  it("has a request leave once its connection has closed, and at once where that is gone already", async () => {
    const { front, left } = frontOf([acme]);
    const ask = (outgoing: EventEmitter & { readonly closed: boolean }) =>
      front.fetch(
        new Request("https://sent.example.com/api/v1/me", { headers: { host: acme.host } }),
        { outgoing },
      );
    const open = Object.assign(new EventEmitter(), { closed: false });
    await ask(open);
    expect(left).toEqual([]);
    open.emit("close");
    expect(left).toEqual([acme.id]);
    // Whoever asked went away while the unit was built: nothing will say so any more, and a
    // unit that waited for it would be held for as long as the process runs.
    await ask(Object.assign(new EventEmitter(), { closed: true }));
    expect(left).toEqual([acme.id, acme.id]);
  });

  describe("an answer nobody takes", () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    /** A connection as Node tells of one, with what went over it said by the test. */
    const connection = () => ({
      bytesRead: 0,
      _handle: { bytesWritten: 0, writeQueueSize: 0 },
    });
    /** An answer as Node hands one over: with no socket while the connection is another answer's. */
    const answering = (socket: object | null) =>
      Object.assign(new EventEmitter(), { closed: false, socket });
    const asking =
      (front: ReturnType<typeof frontOf>["front"]) =>
      async (outgoing: ReturnType<typeof answering>, url = "https://sent.example.com/x") => {
        await front.fetch(new Request(url, { headers: { host: acme.host } }), { outgoing });
        return outgoing;
      };

    it("stands still within a minute of the last byte that went over its connection, either way", async () => {
      const { front, stood } = frontOf([acme]);
      const at = connection();
      await asking(front)(answering(at));
      // A file in one write, of which the system takes a little every fifty seconds.
      at._handle = { bytesWritten: 9_000_000, writeQueueSize: 8_000_000 };
      for (let taken = 1; taken <= 5; taken += 1) {
        vi.advanceTimersByTime(50_000);
        at._handle = { bytesWritten: 9_000_000, writeQueueSize: 8_000_000 - taken };
      }
      vi.advanceTimersByTime(50_000);
      at.bytesRead = 1;
      vi.advanceTimersByTime(50_000);
      expect(stood).toEqual([]);
      vi.advanceTimersByTime(10_000);
      expect(stood).toEqual([acme.id]);
      // Said once, and nothing goes on looking.
      expect(vi.getTimerCount()).toBe(0);
    });

    it("is not held to be taken by what is written and only waits", async () => {
      const { front, stood } = frontOf([acme]);
      const at = connection();
      await asking(front)(answering(at));
      for (let written = 1; written <= 6; written += 1) {
        vi.advanceTimersByTime(10_000);
        at._handle = { bytesWritten: written, writeQueueSize: written };
      }
      expect(stood).toEqual([acme.id]);
    });

    it("has its own minute behind another on its connection, and a new one from its turn on", async () => {
      const { front, stood } = frontOf([acme]);
      const ask = asking(front);
      await ask(answering(null));
      vi.advanceTimersByTime(50_000);
      expect(stood).toEqual([]);
      vi.advanceTimersByTime(10_000);
      expect(stood).toEqual([acme.id]);

      const taken = await ask(answering(null));
      vi.advanceTimersByTime(50_000);
      taken.socket = connection();
      vi.advanceTimersByTime(50_000);
      expect(stood).toEqual([acme.id]);
      vi.advanceTimersByTime(10_000);
      expect(stood).toEqual([acme.id, acme.id]);
    });

    it("is looked at no more once it is gone, nor where it is a stream", async () => {
      const { front, stood } = frontOf([acme], {
        unit: (request: Request) =>
          new Response("x", {
            headers: request.url.endsWith("/changes")
              ? { "content-type": "text/event-stream" }
              : {},
          }),
      });
      const ask = asking(front);
      const gone = await ask(answering(connection()));
      expect(vi.getTimerCount()).toBe(1);
      gone.emit("close");
      expect(vi.getTimerCount()).toBe(0);
      await ask(answering(connection()), "https://sent.example.com/changes");
      expect(vi.getTimerCount()).toBe(0);
      expect(stood).toEqual([]);
    });
  });

  it("says of a read that waits for a person's answer that it listens, before it is answered (ADR-0360)", async () => {
    const answers: ((response: Response) => void)[] = [];
    const { ask, streams, left } = frontOf([acme], {
      unit: () => new Promise<Response>((resolve) => void answers.push(resolve)),
    });
    const waiting = ask(acme.host, "/api/v1/projects/web/decisions/d1?wait=50");
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    expect(streams).toEqual([acme.id]);
    expect(left).toEqual([]);
    answers[0]?.(new Response("{}"));
    await waiting;
    expect(left).toEqual([acme.id]);
    // The same read that does not wait is a request like any other.
    const plain = ask(acme.host, "/api/v1/projects/web/decisions/d1");
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[1]?.(new Response("{}"));
    await plain;
    expect(streams).toEqual([acme.id]);
  });

  it("lets what a unit throws through, having let the request go", async () => {
    const left: string[] = [];
    const { ask } = frontOf([acme], {
      enter: async (found) => ({
        unit: {
          fetch: () => {
            throw new Error("the unit failed");
          },
          signIn: [],
          drain: () => undefined,
          issueSignInTicket: async () => undefined,
          close: async () => undefined,
        },
        streams: () => undefined,
        still: () => undefined,
        leave: () => void left.push(found.id),
      }),
    });
    await expect(ask("acme.console.example.com")).rejects.toThrow("the unit failed");
    expect(left.length).toBeGreaterThan(0);
  });
});

describe("a browser where no workspace answers it (ADR-0368)", () => {
  /** A build of one page and one file of it, as a console's is answered. */
  const pages = {
    respond: (asked: Request) => {
      const { pathname } = new URL(asked.url);
      return Promise.resolve(
        pathname === "/assets/front.js"
          ? new Response("the page's own", { headers: { "content-type": "text/javascript" } })
          : pathname.startsWith("/auth/")
            ? undefined
            : new Response("<!doctype html>", {
                headers: { "content-type": "text/html; charset=utf-8", etag: '"one"' },
              }),
      );
    },
  };
  const browser = "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8";
  const unserved = async () => {
    throw new WorkspaceUnserved("unreachable", 7);
  };

  it("is shown the front door's page, with the answer's own status and never kept", async () => {
    const { ask } = frontOf([row({})], { pages, enter: unserved });
    for (const [host, status] of [
      ["acme.console.example.com", 503],
      ["nobody.console.example.com", 404],
    ] as const) {
      // A step of a sign-in that comes back while the workspace is away is a page too.
      for (const path of ["/", "/p/web/tasks/7", "/auth/ticket?ticket=v1.made-up"]) {
        const answered = await ask(host, path, { accept: browser });
        expect(answered.status, `${host}${path}`).toBe(status);
        expect(answered.headers.get("content-type")).toMatch(/^text\/html/);
        expect(answered.headers.get("cache-control")).toBe("no-store");
        expect(answered.headers.get("etag")).toBeNull();
        expect(answered.headers.get("retry-after")).toBe(status === 503 ? "7" : null);
        expect(await answered.text()).toBe("<!doctype html>");
      }
      // The files the page is made of, and no page in place of one that is none of them.
      expect(await (await ask(host, "/assets/front.js", { accept: "*/*" })).text()).toBe(
        "the page's own",
      );
      expect((await ask(host, "/assets/none.js", { accept: "*/*" })).status).toBe(status);
    }
  });

  it("alone is shown one: whoever asks for anything else is answered as before", async () => {
    const plain = frontOf([row({})], { enter: unserved });
    const { ask } = frontOf([row({})], { pages, enter: unserved });
    for (const host of ["acme.console.example.com", "nobody.console.example.com"]) {
      for (const init of [
        {},
        { accept: "*/*" },
        { accept: "application/json" },
        { accept: browser, method: "POST" },
      ]) {
        const [answered, before] = [
          await ask(host, "/api/v1/me", init),
          await plain.ask(host, "/api/v1/me", init),
        ];
        expect(answered.status).toBe(before.status);
        expect([...answered.headers]).toEqual([...before.headers]);
        expect(await answered.text()).toBe(await before.text());
      }
    }
  });
});

describe("the probes of the process", () => {
  it("are answered at every name, and ask nothing of a workspace", async () => {
    const { ask, entered } = frontOf([row({})]);
    for (const host of ["acme.console.example.com", "10.0.0.5:8080", "console.example.com"]) {
      const health = await ask(host, "/healthz");
      expect(health.status).toBe(200);
      expect(await health.json()).toEqual({ status: "ok" });
      const ready = await ask(host, "/readyz");
      expect(ready.status).toBe(200);
      expect(await ready.json()).toEqual({ status: "ready" });
    }
    expect(entered).toEqual([]);
  });

  it("say the process is not ready until the registry is read, and once it is shutting down", async () => {
    const waiting = frontOf([], { ready: false });
    const unready = await waiting.ask("10.0.0.5:8080", "/readyz");
    expect(unready.status).toBe(503);
    expect(await unready.json()).toEqual({ status: "control_unreachable" });
    expect((await waiting.ask("10.0.0.5:8080", "/healthz")).status).toBe(200);

    const { front, ask } = frontOf([]);
    front.drain();
    const ending = await ask("10.0.0.5:8080", "/readyz");
    expect(ending.status).toBe(503);
    expect(await ending.json()).toEqual({ status: "shutting_down" });
  });
});
