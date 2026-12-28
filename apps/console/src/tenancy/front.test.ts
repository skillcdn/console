import { AUTH_ROUTES } from "@skillcdn/console/api";
import { describe, expect, it } from "vitest";
import type { WorkspaceRow } from "../db/control/workspaces.js";
import { createClientAddressResolver, parseCidr } from "../http/client-address.js";
import type { ApiUnit } from "../roles/api.js";
import { createFront, hostOfRequest, refusedWhileSuspended } from "./front.js";
import { type Units, WorkspaceUnserved } from "./units.js";

// Routing by host (ADR-0361), without a database: which header names the host, what a suspended
// workspace refuses, and what each kind of name is answered.

const request = (headers: Record<string, string>, url = "https://sent.example.com/x"): Request =>
  new Request(url, { headers });

describe("the host a request is for", () => {
  it("is the one its Host header names, as the registry keeps one", () => {
    expect(hostOfRequest(request({ host: "Acme.Console.Example.com:443" }), false)).toBe(
      "acme.console.example.com",
    );
    expect(hostOfRequest(request({ host: "acme.console.example.com." }), false)).toBe(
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
      expect(hostOfRequest(request({ host }), false), host).toBeUndefined();
    }
  });

  it("is read from the address the request was sent to where it carries no header", () => {
    expect(hostOfRequest(request({}, "https://acme.console.example.com/x"), false)).toBe(
      "acme.console.example.com",
    );
    expect(hostOfRequest(request({}, "http://0.0.0.0:8080/x"), false)).toBeUndefined();
  });

  it("takes a forwarded name from a proxy the deployment trusts, and from nobody else", () => {
    const both = request({
      host: "acme.console.example.com",
      "x-forwarded-host": "globex.console.example.com",
    });
    expect(hostOfRequest(both, false)).toBe("acme.console.example.com");
    expect(hostOfRequest(both, true)).toBe("globex.console.example.com");
    // A proxy that forwards none leaves the name it was sent.
    expect(hostOfRequest(request({ host: "acme.console.example.com" }), true)).toBe(
      "acme.console.example.com",
    );
  });

  it("never falls back to Host where the proxy's own header names nothing", () => {
    for (const forwarded of [
      "globex.console.example.com, acme.console.example.com",
      "10.0.0.7",
      "",
      "globex.console.example.com:port",
    ]) {
      expect(
        hostOfRequest(
          request({ host: "acme.console.example.com", "x-forwarded-host": forwarded }),
          true,
        ),
        forwarded,
      ).toBeUndefined();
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
  schemaVersion: null,
  migratedAt: null,
  createdAt: new Date(0),
  lastActiveAt: null,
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
  } = {},
) {
  const entered: string[] = [];
  const left: string[] = [];
  const streams: string[] = [];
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
    addresses: createClientAddressResolver({
      trustedProxies: [parseCidr("10.0.0.0/8")].filter((one) => one !== undefined),
      header: "x-forwarded-for",
    }),
    ready: async () =>
      over.ready === false ? { ready: false, status: "control_unreachable" } : { ready: true },
    frontDoor: over.frontDoor,
  });
  const ask = (
    host: string,
    path = "/api/v1/me",
    init: RequestInit & { peer?: string; forwarded?: string } = {},
  ) =>
    front.fetch(
      new Request(`https://sent.example.com${path}`, {
        ...init,
        headers: {
          host,
          ...(init.forwarded === undefined ? {} : { "x-forwarded-host": init.forwarded }),
        },
      }),
      init.peer === undefined ? undefined : { incoming: { socket: { remoteAddress: init.peer } } },
    );
  return { front, ask, entered, left, streams };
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

  it("answers a workspace being made or taken away as a name that is nobody's", async () => {
    for (const state of ["making", "deleting"] as const) {
      const { ask, entered } = frontOf([row({ state })]);
      const answered = await ask("acme.console.example.com");
      expect(answered.status).toBe(404);
      expect(await answered.json()).toEqual(NOTHING);
      expect(entered).toEqual([]);
    }
  });

  it("believes a forwarded host from the deployment's proxy alone", async () => {
    const { ask, entered } = frontOf([acme, globex]);
    const stranger = await ask("acme.console.example.com", "/api/v1/me", {
      peer: "203.0.113.9",
      forwarded: "globex.console.example.com",
    });
    expect(await stranger.text()).toBe("board of acme");
    const proxy = await ask("acme.console.example.com", "/api/v1/me", {
      peer: "10.1.2.3",
      forwarded: "globex.console.example.com",
    });
    expect(await proxy.text()).toBe("board of globex");
    const garbled = await ask("acme.console.example.com", "/api/v1/me", {
      peer: "10.1.2.3",
      forwarded: "globex.console.example.com, acme.console.example.com",
    });
    expect(garbled.status).toBe(404);
    expect(entered).toEqual([acme.id, globex.id]);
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
        leave: () => void left.push(found.id),
      }),
    });
    await expect(ask("acme.console.example.com")).rejects.toThrow("the unit failed");
    expect(left.length).toBeGreaterThan(0);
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
