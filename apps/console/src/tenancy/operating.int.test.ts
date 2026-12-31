import { type AddressInfo, createServer, type Socket } from "node:net";
import process from "node:process";
import {
  REST_ROUTES,
  restAgentEnvironmentMadeSchema,
  restErasedSchema,
  restMeSchema,
} from "@skillcdn/console/api";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { systemClock } from "../adapters/system-clock.js";
import { createControlDatabase } from "../db/control/client.js";
import { grantOperator, revokeOperator } from "../db/control/operators.js";
import type { WorkspaceRow } from "../db/control/workspaces.js";
import type { OperatesDeployment } from "../ports/operators.js";
import { accountOf, operatorAt, type SignedIn, signedInTo } from "../testing/workspace-people.js";
import { deploymentOf } from "../testing/workspaces.js";
import { type Answered, type Serving, serveWorkspaces } from "../testing/workspaces-api.js";
import { operatesThrough } from "./operating.js";

// Who has a member's erasure begin at once in a workspace of several (ADR-0406): an administrator
// of it who operates the deployment too, which the control database says. A deployment served as
// the image serves it, and real databases.

const deployment = deploymentOf(process.env.TEST_DATABASE_URL);
const WAIT = { timeout: 20_000, interval: 50 };
let serving: Serving;
let north: WorkspaceRow;

beforeAll(async () => {
  north = await deployment.make("north");
  serving = await serveWorkspaces(deployment.config);
  await vi.waitFor(
    async () => expect((await serving.ask("probe", "/readyz")).status).toBe(200),
    WAIT,
  );
}, 120_000);

afterAll(async () => {
  await serving?.stop();
});

const HOST = "north.console.example.com";

/** Asks north's API as a member's browser does, or, by a token, as an agent of theirs does. */
const ask = (who: SignedIn, method: string, path: string, body?: unknown, byToken = false) =>
  serving.ask(HOST, path, {
    method,
    headers: {
      ...(byToken ? { authorization: `Bearer ${who.token}` } : { cookie: who.cookie }),
      ...(method === "GET" ? {} : { origin: `https://${HOST}` }),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

const erasePath = (id: string): string => `${REST_ROUTES.people}/${id}/erase`;
const codeOf = (answer: Answered) => (answer.json() as { error?: { code?: string } }).error?.code;
const saidOf = async (who: SignedIn) =>
  restMeSchema.parse((await ask(who, "GET", REST_ROUTES.me)).json()).erasesAtOnce;
const grant = (login: string) =>
  grantOperator(deployment.control, { provider: "gh", login, now: new Date() });

/** A member of north who was taken out, by their id. */
async function outOf(ada: SignedIn, login: string): Promise<string> {
  const { id } = await signedInTo(deployment, north, login);
  const out = await ask(ada, "PATCH", `${REST_ROUTES.people}/${id}`, { status: "deactivated" });
  expect(out.status).toBe(200);
  return id;
}

/** What is answered to whoever may not: the refusal, and a member who is there as before. */
async function isRefused(who: SignedIn, id: string): Promise<void> {
  const refused = await ask(who, "POST", erasePath(id), { now: true });
  expect([refused.status, codeOf(refused)]).toEqual([403, "person.erase_now_forbidden"]);
  // It says who may, and that it can be asked for as ever.
  expect(refused.text).toContain("runs the whole console");
  expect(refused.text).toContain("begins in seven days");
  expect(await saidOf(who)).toBeUndefined();
}

describe("an erasure that is to begin at once, in a workspace of several", () => {
  it("is refused to an administrator who operates nothing, and waits its days where they ask for it so", async () => {
    const ada = await signedInTo(deployment, north);
    const id = await outOf(ada, "gus");
    await isRefused(ada, id);
    const byToken = await ask(ada, "POST", erasePath(id), { now: true }, true);
    expect([byToken.status, codeOf(byToken)]).toEqual([403, "person.erase_now_forbidden"]);

    const asked = await ask(ada, "POST", erasePath(id), {});
    expect(restErasedSchema.parse(asked.json())).toMatchObject({ stands: "waiting" });
    // One that waits is not hurried by them either, and is called off by them as before.
    await isRefused(ada, id);
    expect((await ask(ada, "DELETE", erasePath(id))).status).toBe(200);
  }, 60_000);

  it("begins for an administrator who operates the deployment, once the grant is bound to their account, and no longer once it is taken back", async () => {
    const ada = await signedInTo(deployment, north);
    const [first, second] = [await outOf(ada, "hana"), await outOf(ada, "ines")];
    expect(await grant("ada")).toBe("granted");
    // Granted to a login that never signed in at the operator's pages: whose it is, nobody knows yet.
    await isRefused(ada, first);

    await operatorAt(deployment, "ada");
    expect(await saidOf(ada)).toBe(true);
    const erased = await ask(ada, "POST", erasePath(first), { now: true });
    expect(erased.status).toBe(200);
    expect(restErasedSchema.parse(erased.json()).erasedAt).not.toBeNull();

    // An administrator beside them is what they were.
    const bea = await signedInTo(deployment, north, "bea");
    const role = await ask(ada, "PATCH", `${REST_ROUTES.people}/${bea.id}`, { role: "admin" });
    expect(role.status).toBe(200);
    await isRefused(bea, second);

    await revokeOperator(deployment.control, { provider: "gh", login: "ada", now: new Date() });
    await isRefused(ada, second);
    // Whoever is erased already is answered as they stand, by whoever asks.
    const again = await ask(ada, "POST", erasePath(first), { now: true });
    expect([again.status, restErasedSchema.parse(again.json()).stands]).toEqual([200, "gone"]);
  }, 60_000);

  it("gives an operator who does not administer the workspace nothing in it", async () => {
    const ada = await signedInTo(deployment, north);
    const id = await outOf(ada, "jon");
    const olga = await signedInTo(deployment, north, "olga");
    await grant("olga");
    await operatorAt(deployment, "olga");
    const refused = await ask(olga, "POST", erasePath(id), { now: true });
    expect([refused.status, codeOf(refused)]).toEqual([403, "auth.forbidden"]);
    expect(await saidOf(olga)).toBeUndefined();
  }, 60_000);

  it("is an agent account's as it is a person's: one that administers and operates", async () => {
    const ada = await signedInTo(deployment, north);
    const id = await outOf(ada, "kim");
    const made = await ask(ada, "POST", REST_ROUTES.agents, {
      host: "gh",
      login: "acme-mira",
      handle: "mira",
      name: "Mira",
      avatarParts: { set: 1, palette: 3, ground: 0, form: 1, material: 0, accent: 0, vein: 7 },
    });
    expect(made.status).toBe(201);
    const mira = await signedInTo(deployment, north, "acme-mira");
    expect(made.json()).toMatchObject({ person: { id: mira.id, kind: "agent" } });
    const role = await ask(ada, "PATCH", `${REST_ROUTES.people}/${mira.id}`, { role: "admin" });
    expect(role.status).toBe(200);
    await isRefused(mira, id);

    await grant("acme-mira");
    await operatorAt(deployment, "acme-mira");
    expect((await ask(mira, "POST", erasePath(id), { now: true })).status).toBe(200);
  }, 60_000);
});

describe("an operator's account in a workspace, in the hands of who administers it", () => {
  it("erases nobody at once by a sign-in that was made for it, and by its own does", async () => {
    const ada = await signedInTo(deployment, north);
    const id = await outOf(ada, "nils");
    const olga = await signedInTo(deployment, north, "otto");
    await grant("otto");
    await operatorAt(deployment, "otto");
    // Ada operates nothing. She makes Otto, a member, an agent account and an administrator, and
    // a sign-in for an environment of it: four requests an administrator may make.
    const made = await ask(ada, "POST", REST_ROUTES.agents, {
      host: "gh",
      login: "otto",
      handle: "otto",
      name: "Otto",
      avatarParts: { set: 1, palette: 3, ground: 0, form: 1, material: 0, accent: 0, vein: 7 },
      convert: true,
    });
    expect([made.status, made.json()]).toMatchObject([201, { person: { id: olga.id } }]);
    const role = await ask(ada, "PATCH", `${REST_ROUTES.people}/${olga.id}`, { role: "admin" });
    expect(role.status).toBe(200);
    const environment = await ask(ada, "POST", `${REST_ROUTES.agents}/otto/environments`, {
      name: "Cloud",
    });
    expect(environment.status).toBe(201);
    const { secret } = restAgentEnvironmentMadeSchema.parse(environment.json());

    // It acts as the account, an administrator's, and is told nothing of at once.
    const asIt: SignedIn = { ...olga, token: secret };
    const me = restMeSchema.parse((await ask(asIt, "GET", REST_ROUTES.me, undefined, true)).json());
    expect(me).toMatchObject({ person: { id: olga.id, role: "admin" } });
    expect(me.erasesAtOnce).toBeUndefined();
    const refused = await ask(asIt, "POST", erasePath(id), { now: true }, true);
    expect([refused.status, codeOf(refused)]).toEqual([403, "person.erase_now_forbidden"]);
    const asked = await ask(asIt, "POST", erasePath(id), {}, true);
    expect(restErasedSchema.parse(asked.json())).toMatchObject({ stands: "waiting" });

    // Signed in themselves, by the browser or a token made there, they are an operator still.
    expect(await saidOf(olga)).toBe(true);
    expect((await ask(olga, "POST", erasePath(id), { now: true }, true)).status).toBe(200);
  }, 60_000);
});

/** A control database that takes a connection and never says a word on it, and how often it was asked. */
async function silentDatabase() {
  const held = new Set<Socket>();
  let came = 0;
  const server = createServer((socket) => {
    came += 1;
    held.add(socket);
    socket.on("error", () => undefined);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const control = createControlDatabase({
    connectionString: `postgres://nobody:none@127.0.0.1:${port}/none`,
    maxConnections: 20,
    connectTimeoutMs: 60_000,
  });
  return {
    control,
    came: () => came,
    end: async () => {
      for (const socket of held) {
        socket.destroy();
      }
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await control.close();
    },
  };
}

describe("whether an account operates the deployment, as a workspace is answered", () => {
  const quiet = pino({ level: "silent" });

  it("goes by the account at its provider, never by a login or an account's id alone", async () => {
    await grant("lea");
    await operatorAt(deployment, "lea");
    const operates = operatesThrough(deployment.control, quiet, systemClock);
    const { accountId } = accountOf("lea");
    expect(await operates({ provider: "gh", accountId })).toBe(true);
    // The same id at another provider, and another account that took the login since.
    expect(await operates({ provider: "google", accountId })).toBe(false);
    expect(await operates({ provider: "gh", accountId: "another-account" })).toBe(false);
  });

  it("is no where the control database cannot be reached, or does not answer in time, and is said in the log", async () => {
    const lines: Record<string, unknown>[] = [];
    const logger = pino(
      { level: "warn" },
      { write: (line: string) => void lines.push(JSON.parse(line) as Record<string, unknown>) },
    );
    const lea = { provider: "gh", accountId: accountOf("lea").accountId } as const;
    const silent = await silentDatabase();
    // A port of this machine nobody listens on.
    const away = createControlDatabase({
      connectionString: "postgres://nobody:none@127.0.0.1:1/none",
      connectTimeoutMs: 5_000,
    });
    try {
      const asked: readonly OperatesDeployment[] = [
        operatesThrough(away, logger, systemClock),
        operatesThrough(silent.control, logger, systemClock, 50),
      ];
      for (const [at, operates] of asked.entries()) {
        expect(await operates(lea)).toBe(false);
        expect(lines).toHaveLength(at + 1);
      }
    } finally {
      await away.close();
      await silent.end();
    }
  });

  it("holds no page up by a control database that is silent, nor asks it again for a page for a while, and asks anew for what is done by it", async () => {
    let at = 1_000_000;
    const silent = await silentDatabase();
    try {
      const operates = operatesThrough(silent.control, quiet, { now: () => new Date(at) }, 1_500);
      const { accountId } = accountOf("lea");
      const lea = { provider: "gh", accountId } as const;
      const took = async (briefly?: true) => {
        const from = performance.now();
        expect(await operates(lea, briefly)).toBe(false);
        return performance.now() - from;
      };
      // A fifth of a second, with room for a slow machine: less than the act may take, by far.
      expect(await took(true)).toBeLessThan(900);
      await vi.waitFor(() => expect(silent.came()).toBe(1), WAIT);
      at += 10_000;
      await took(true);
      expect(silent.came()).toBe(1);
      // An erasure asks, and waits as long as it may.
      expect(await took()).toBeGreaterThan(1_400);
      await vi.waitFor(() => expect(silent.came()).toBe(2), WAIT);
      at += 16_000;
      await took(true);
      await vi.waitFor(() => expect(silent.came()).toBe(3), WAIT);
    } finally {
      await silent.end();
    }
  });
});
