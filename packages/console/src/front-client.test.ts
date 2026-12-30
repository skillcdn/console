import { describe, expect, it } from "vitest";
import { ApiError } from "./client.js";
import { AnsweredInPlaceError, createFrontClient } from "./front-client.js";

// What the front door's pages ask with (ADR-0367): the paths, what a refusal becomes, and who is
// told that a session ended or that something was changed.

const NOW = "2031-05-01T08:00:00.000Z";
const workspace = {
  slug: "acme",
  name: "Acme",
  host: "acme.console.example.com",
  url: "https://acme.console.example.com",
  state: "active",
  making: null,
  takingIn: null,
  removing: null,
  limits: { set: "default", known: true, held: {}, own: null },
  schema: { version: null, current: false },
  createdAt: NOW,
  lastActiveAt: null,
};

function asking(answers: (path: string) => { status?: number; body?: unknown }) {
  const asked: { method: string; path: string; body: unknown }[] = [];
  const told: string[] = [];
  const client = createFrontClient({
    fetch: async (input, init) => {
      const path = String(input);
      asked.push({
        method: init?.method ?? "GET",
        path,
        body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
      });
      const { status = 200, body } = answers(path);
      return new Response(body === undefined ? null : JSON.stringify(body), { status });
    },
    refused: () => void told.push("refused"),
    wrote: (path) => void told.push(`wrote ${path}`),
  });
  return { client, asked, told };
}

describe("the front door's client", () => {
  it("reads where one's workspaces are from what is answered in a workspace's place, and follows no other kind of address", async () => {
    const error = { code: "not_found", message: "There is nothing at this path." };
    const failedWith = (body: unknown) =>
      asking(() => ({ status: 404, body }))
        .client.me()
        .then(
          () => undefined,
          (failed: unknown) => failed,
        );
    const workspacesUrl = "https://console.example.com/workspaces";
    const away = await failedWith({ error, workspacesUrl });
    expect(away).toBeInstanceOf(AnsweredInPlaceError);
    expect(away).toMatchObject({ status: 404, code: "not_found", workspacesUrl });
    for (const body of [{ error }, { error, workspacesUrl: "javascript:alert(1)" }]) {
      const refused = await failedWith(body);
      expect(refused).toBeInstanceOf(ApiError);
      expect(refused).not.toBeInstanceOf(AnsweredInPlaceError);
    }
  });

  it("asks for a workspace by its short name, and sends a change whole", async () => {
    const { client, asked, told } = asking(() => ({ body: { workspace, sets: [] } }));
    await client.workspace("acme");
    const limits = { set: "large", bounds: { people: 80 }, until: null };
    await client.setLimits("acme", limits);
    await client.setHost("acme", "team.example.org");
    expect(asked).toEqual([
      { method: "GET", path: "/operator/v1/workspaces/acme", body: undefined },
      { method: "PUT", path: "/operator/v1/workspaces/acme/limits", body: limits },
      {
        method: "PUT",
        path: "/operator/v1/workspaces/acme/host",
        body: { host: "team.example.org" },
      },
    ]);
    // A read changes nothing, so nothing is read again after it.
    expect(told).toEqual([
      "wrote /operator/v1/workspaces/acme/limits",
      "wrote /operator/v1/workspaces/acme/host",
    ]);
  });

  it("names a workspace by a request of its own", async () => {
    const { client, asked } = asking(() => ({ body: { workspace, sets: [] } }));
    await client.setName("acme", "Acme Orchards");
    expect(asked).toEqual([
      {
        method: "PUT",
        path: "/operator/v1/workspaces/acme/name",
        body: { name: "Acme Orchards" },
      },
    ]);
  });

  it("suspends a workspace and takes it away by requests of their own", async () => {
    const { client, asked } = asking(() => ({ body: { workspace, sets: [] } }));
    await client.setStanding("acme", "suspended");
    await client.remove("acme", "acme");
    expect(asked).toEqual([
      {
        method: "PUT",
        path: "/operator/v1/workspaces/acme/standing",
        body: { state: "suspended" },
      },
      {
        method: "POST",
        path: "/operator/v1/workspaces/acme/removal",
        body: { confirm: "acme" },
      },
    ]);
  });

  it("asks for no more of a list than was asked of it", async () => {
    const { client, asked } = asking(() => ({
      body: { items: [], total: 0, sets: [], hostPattern: null },
    }));
    await client.workspaces({ words: "", from: 0 });
    await client.workspaces({ words: "a b&c", from: 50 });
    expect(asked.map((one) => one.path)).toEqual([
      "/operator/v1/workspaces",
      "/operator/v1/workspaces?q=a+b%26c&offset=50",
    ]);
  });

  it("says a refusal by its code, and tells the pages once nobody is signed in", async () => {
    const { client, told } = asking((path) =>
      path.endsWith("/figures")
        ? { status: 401, body: { error: { code: "operator.required", message: "Sign in." } } }
        : { status: 502 },
    );
    const refused = await client.figures("acme").catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(ApiError);
    expect(refused).toMatchObject({ status: 401, code: "operator.required" });
    expect(told).toEqual(["refused"]);
    await expect(client.me()).rejects.toMatchObject({ status: 502, code: "invalid_response" });
  });

  it("takes no answer of another shape than the contract's", async () => {
    const { client } = asking(() => ({ body: { workspace: { slug: "acme" }, sets: [] } }));
    await expect(client.workspace("acme")).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("sends an invitation's code in the body alone, and says no read of one as a change", async () => {
    const opened = { hostPattern: "{label}.console.example.com", workspace: null };
    const { client, asked, told } = asking(() => ({ body: opened }));
    await client.invitation("cns_w_made-up");
    expect(told).toEqual([]);
    await client.makeMine({ code: "cns_w_made-up", name: "North", label: "north" });
    expect(asked).toEqual([
      { method: "POST", path: "/front/v1/invitation", body: { code: "cns_w_made-up" } },
      {
        method: "POST",
        path: "/front/v1/invitation/workspace",
        body: { code: "cns_w_made-up", name: "North", label: "north" },
      },
    ]);
    expect(told).toEqual(["wrote /front/v1/invitation/workspace"]);
  });

  it("takes an invitation back by its id, and forgets whoever is there", async () => {
    const { client, asked, told } = asking(() => ({ status: 204 }));
    await client.takeBack("0193f2a0-0000-7000-8000-000000000001");
    await client.leave();
    expect(asked.map(({ method, path }) => `${method} ${path}`)).toEqual([
      "DELETE /operator/v1/invitations/0193f2a0-0000-7000-8000-000000000001",
      "POST /front/v1/sign-out",
    ]);
    expect(told).toHaveLength(2);
  });
});
