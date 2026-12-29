import process from "node:process";
import { REST_ROUTES } from "@skillcdn/console/api";
import { expect, it, vi } from "vitest";
import { type Gateway, gatewayOf } from "../testing/gateway.js";
import { workspacesOf } from "../testing/workspaces.js";
import { type Serving, serveWorkspaces } from "../testing/workspaces-api.js";

// A process that serves several workspaces, while the server their databases are at says nothing
// any more: the connections stay, and what is asked on one is answered by nobody. What was asked
// ends all the same, and so does the process.

const deployment = workspacesOf(process.env.TEST_DATABASE_URL, ["acme", "globex"]);
const WAIT = { timeout: 30_000, interval: 100 };

const hostOf = (slug: string): string => `${slug}.console.example.com`;

/** The sockets this process holds, the gateway's own ends left out. */
const socketsBeside = (gateway: Gateway): number =>
  process.getActiveResourcesInfo().filter((kind) => kind === "TCPSocketWrap").length -
  gateway.open();

/** A process whose every connection to a database goes through the gateway, ready to serve. */
async function servingThrough(gateway: Gateway, graceSeconds: number): Promise<Serving> {
  const through = new URL(gateway.connectionString);
  const control = new URL(deployment.config.control.url);
  control.host = through.host;
  const serving = await serveWorkspaces(
    deployment.configWith({
      CONTROL_DATABASE_URL: control.href,
      SHUTDOWN_GRACE_SECONDS: String(graceSeconds),
    }),
  );
  await vi.waitFor(
    async () => expect((await serving.ask("probe", "/readyz")).status).toBe(200),
    WAIT,
  );
  return serving;
}

/** How long something took to end, in milliseconds, and what it answered. */
async function timed<T>(work: Promise<T>): Promise<{ readonly took: number; readonly came: T }> {
  const began = performance.now();
  const came = await work;
  return { took: performance.now() - began, came };
}

it("answers what was asked of a workspace, built or being built, once the bound of a question has passed", () =>
  gatewayOf(deployment.config.control.url, async (gateway) => {
    const serving = await servingThrough(gateway, 1);
    try {
      expect((await serving.ask(hostOf("acme"), REST_ROUTES.me)).status).toBe(200);
      gateway.silence();
      const [built, building] = await Promise.all([
        timed(serving.ask(hostOf("acme"), REST_ROUTES.me)),
        timed(serving.ask(hostOf("globex"), REST_ROUTES.me)),
      ]);
      // A question is bounded at twenty seconds, a connection being made at five.
      expect(built.came.status).toBeGreaterThanOrEqual(500);
      expect(built.took).toBeLessThan(40_000);
      expect(building.came.status).toBe(503);
      expect(building.came.json()).toMatchObject({ error: { code: "workspace.unavailable" } });
      expect(building.took).toBeLessThan(40_000);
      // The process itself goes on: its probes need no database.
      expect((await serving.ask("probe", "/healthz")).status).toBe(200);
    } finally {
      await serving.stop();
    }
  }));

it("ends once its grace is over, with a question waiting and a unit half built, and keeps no connection", () =>
  gatewayOf(deployment.config.control.url, async (gateway) => {
    const before = socketsBeside(gateway);
    const serving = await servingThrough(gateway, 2);
    expect((await serving.ask(hostOf("acme"), REST_ROUTES.me)).status).toBe(200);
    gateway.silence();
    const made = gateway.made();
    // Each would have its answer in twenty seconds and more; the process has two.
    const cut = Promise.allSettled([
      serving.ask(hostOf("acme"), REST_ROUTES.me),
      serving.ask(hostOf("globex"), REST_ROUTES.me),
    ]);
    // Both are with the process before the signal is.
    await vi.waitFor(() => expect(gateway.made()).toBeGreaterThan(made), WAIT);
    const { took } = await timed(serving.stop());
    expect(took).toBeGreaterThanOrEqual(1_900);
    expect(took).toBeLessThan(12_000);
    await cut;
    // The role is over half a second after its grace, whatever it is at: it says its last after.
    await vi.waitFor(
      () => expect(serving.lines.at(-1)).toMatchObject({ msg: "shutdown complete" }),
      WAIT,
    );
    // Nothing is left that would keep a process: it ends by itself.
    await vi.waitFor(() => expect(socketsBeside(gateway)).toBeLessThanOrEqual(before), WAIT);
  }));
