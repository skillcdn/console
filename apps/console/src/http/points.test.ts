import { describe, expect, it } from "vitest";
import { answering, askedOf, classOf, POINTS, placed } from "./points.js";

// What a request costs by the route that answers it (ADR-0366). That every route the app
// registers is placed, and that every name in the lists is a route there is, is held where the
// routes are walked: `every-route.int.test.ts`.

const BEFORE = [
  { method: "ALL", path: "/*" },
  { method: "ALL", path: "/api/*" },
];

describe("what a request costs", () => {
  it("is nothing for a probe, one for a read, five for a write and twenty for a heavy route", () => {
    expect(POINTS).toEqual({ probe: 0, read: 1, write: 5, heavy: 20 });
    expect(askedOf("GET", { method: "GET", path: "/healthz" })).toBeUndefined();
    expect(askedOf("GET", { method: "GET", path: "/readyz" })).toBeUndefined();
    expect(askedOf("GET", { method: "GET", path: "/api/v1/projects" })).toEqual({
      cost: 1,
      pointsOnly: false,
      byAddress: false,
    });
    expect(askedOf("HEAD", { method: "GET", path: "/api/v1/projects" })?.cost).toBe(1);
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      expect(askedOf(method, { method, path: "/api/v1/projects/:key" })?.cost, method).toBe(5);
    }
    expect(
      askedOf("POST", { method: "POST", path: "/api/v1/projects/:key/runs/:id/files" })?.cost,
    ).toBe(20);
    expect(askedOf("GET", { method: "GET", path: "/api/v1/plugins/:key/export" })?.cost).toBe(20);
  });

  it("is that of the bytes, whichever route a file is handed in by", () => {
    for (const path of [
      "/api/v1/projects/:key/runs/:id/files",
      "/api/v1/projects/:key/docs/:path/files",
      "/api/v1/projects/:key/icon",
      "/api/v1/projects/:key/tasks/:id/comments",
      "/api/v1/projects/:key/decisions",
      "/api/v1/agents/:handle/signals",
      "/api/v1/agents/me/sessions/:id/files",
      "/api/v1/plugins/:key/files",
    ]) {
      expect(askedOf("POST", { method: "POST", path }, { form: true })?.cost, path).toBe(20);
    }
    // Words alone are a write, where a route takes them with files or without.
    for (const path of [
      "/api/v1/projects/:key/tasks/:id/comments",
      "/api/v1/agents/:handle/signals",
    ]) {
      expect(askedOf("POST", { method: "POST", path })?.cost, path).toBe(5);
    }
    // And a form sent where none is taken costs what the route does.
    expect(
      askedOf("POST", { method: "POST", path: "/api/v1/projects" }, { form: true })?.cost,
    ).toBe(5);
  });

  it("is said by the method asked where a route takes every one, or none answers", () => {
    const endpoint = { method: "ALL", path: "/api/v1/plugins/:key/x/:name" };
    expect(classOf(endpoint)).toBeUndefined();
    expect(placed(endpoint)).toBe(true);
    expect(askedOf("GET", endpoint)?.cost).toBe(1);
    expect(askedOf("POST", endpoint)?.cost).toBe(5);
    expect(askedOf("GET", undefined)?.cost).toBe(1);
    // A method nobody registered a route for is no read.
    expect(askedOf("PROPFIND", undefined)?.cost).toBe(5);
  });

  it("knows a read that waits by design, and what is asked before sign-in", () => {
    expect(askedOf("GET", { method: "GET", path: "/api/v1/decisions/:id" })).toEqual({
      cost: 1,
      pointsOnly: true,
      byAddress: false,
    });
    expect(askedOf("POST", { method: "POST", path: "/api/v1/connect/claim" })).toEqual({
      cost: 5,
      pointsOnly: false,
      byAddress: true,
    });
    expect(askedOf("GET", { method: "GET", path: "/auth/:provider/login" })?.byAddress).toBe(true);
    expect(askedOf("GET", { method: "GET", path: "/api/v1/setup/:code" })?.byAddress).toBe(true);
  });

  it("takes the points alone of a file of the pages, which asks for a dozen at once", () => {
    for (const path of ["/*", "/api/v1/plugins/:key/web/:version/*"]) {
      expect(askedOf("GET", { method: "GET", path }), path).toEqual({
        cost: 1,
        pointsOnly: true,
        byAddress: false,
      });
    }
  });

  it("places no route it was not told of that takes every method", () => {
    expect(placed({ method: "ALL", path: "/api/v1/new" })).toBe(false);
    expect(placed({ method: "OPTIONS", path: "/api/v1/new" })).toBe(false);
    expect(placed({ method: "GET", path: "/api/v1/new" })).toBe(true);
  });
});

describe("the route that answers", () => {
  it("is the first a request matched that does not stand before the routes", () => {
    const route = { method: "POST", path: "/api/v1/projects" };
    const fallback = { method: "GET", path: "/*" };
    expect(answering([...BEFORE, route, route, fallback])).toBe(route);
    expect(answering([...BEFORE, fallback])).toBe(fallback);
    expect(answering(BEFORE)).toBeUndefined();
    // The directory's turn at the sign-in's return stands before the route of the return.
    const back = { method: "GET", path: "/auth/:provider/callback" };
    expect(answering([...BEFORE, { method: "ALL", path: "/auth/google/callback" }, back])).toBe(
      back,
    );
  });
});
