import process from "node:process";
import {
  pluginPath,
  REST_ROUTES,
  restPluginDetailSchema,
  restWorkspaceUsageSchema,
} from "@skillcdn/console/api";
import { beforeAll, describe, expect, it } from "vitest";
import { apiOf, errorOf } from "../testing/api.js";
import { pluginApiOf, pluginsOn } from "../testing/plugin-console.js";
import { GATE_PLUGIN_DIR, VAULT_CONSENT, VAULT_PLUGIN_DIR } from "../testing/plugins.js";

// How many plugins a workspace has on at most, where its deployment says (ADR-0365): the one
// more turned on is refused, and nothing of a plugin that is on. Against a real database and a
// real host, with two fixtures. Needs PostgreSQL and the compiled plugin host.

let atMost = Number.POSITIVE_INFINITY;
const h = pluginsOn(
  process.env,
  { vault: VAULT_PLUGIN_DIR, gate: GATE_PLUGIN_DIR },
  // Read as each plugin is turned on, as a bound of the workspace's own that ends by the clock is.
  { plugins: () => ({ pluginsAtMost: () => atMost }) },
);
const { send, readAs, sendAs } = apiOf(h);
const { enable } = pluginApiOf(h);
let admin: string;

const GATE = { consent: ["endpoints", "files"], board: null, projects: "all" };
const turnedOn = async () =>
  (await readAs(restWorkspaceUsageSchema, admin, REST_ROUTES.workspaceUsage)).items.find(
    (item) => item.bound === "plugins",
  )?.used;
const off = (key: string) =>
  sendAs(restPluginDetailSchema, admin, "POST", pluginPath(key, "disable"), {}, 200);

beforeAll(async () => {
  admin = await h.signIn("alice");
}, 120_000);

describe("the plugins a workspace has on at most", () => {
  it("refuses one more turned on, by a code of its own, and keeps it as it was", async () => {
    atMost = 1;
    expect((await enable(admin, "vault", { consent: VAULT_CONSENT })).state).toBe("enabled");
    expect(await turnedOn()).toBe(1);
    const more = await send(admin, "POST", pluginPath("gate", "enable"), GATE);
    expect(more.status).toBe(409);
    expect(await errorOf(more)).toBe("workspace.too_many_plugins");
    expect((await readAs(restPluginDetailSchema, admin, pluginPath("gate"))).state).toBe(
      "installed",
    );
    expect(await turnedOn()).toBe(1);
  });

  it("refuses nothing of a plugin that is on: it is turned on again, with other settings", async () => {
    expect((await enable(admin, "vault", { consent: VAULT_CONSENT })).state).toBe("enabled");
    expect(await turnedOn()).toBe(1);
  });

  it("says what the request has wrong before the bound: consent that is not whole", async () => {
    const refused = await send(admin, "POST", pluginPath("gate", "enable"), {
      ...GATE,
      consent: [],
    });
    expect(refused.status).toBe(409);
    expect(await errorOf(refused)).toBe("plugin.needs_consent");
  });

  it("makes room when one is turned off, and holds again when the room is taken", async () => {
    expect((await off("vault")).state).toBe("disabled");
    expect(await turnedOn()).toBe(0);
    expect((await enable(admin, "gate", GATE)).state).toBe("enabled");
    const back = await send(admin, "POST", pluginPath("vault", "enable"), {
      consent: VAULT_CONSENT,
      board: null,
      projects: "all",
    });
    expect(back.status).toBe(409);
    expect(await errorOf(back)).toBe("workspace.too_many_plugins");
  });

  it("bounds nothing where the deployment sets no bound, and none on is a bound too", async () => {
    atMost = Number.POSITIVE_INFINITY;
    expect((await enable(admin, "vault", { consent: VAULT_CONSENT })).state).toBe("enabled");
    expect(await turnedOn()).toBe(2);
    // Narrowed under what is on: both stay on, and neither is turned off by the bound.
    atMost = 0;
    expect((await readAs(restPluginDetailSchema, admin, pluginPath("gate"))).state).toBe("enabled");
    expect((await off("gate")).state).toBe("disabled");
    const refused = await send(admin, "POST", pluginPath("gate", "enable"), GATE);
    expect(refused.status).toBe(409);
    expect(await errorOf(refused)).toBe("workspace.too_many_plugins");
  });
});
