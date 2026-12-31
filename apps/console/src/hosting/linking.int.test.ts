import { randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import {
  agentPath,
  type HostedDriver,
  REST_ROUTES,
  type RestProductSignIns,
  restAgentSettingsSchema,
  restProductSignInsSchema,
} from "@skillcdn/console/api";
import type { Spawn } from "@skillcdn/console/runner";
import { eq, sql } from "drizzle-orm";
import { pino } from "pino";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  claudeSignIn,
  codexSignIn,
} from "../../../../packages/console/src/runner/testing/product-sign-in.js";
import { createSecrets } from "../auth/secrets.js";
import { drizzleOf } from "../db/client.js";
import { sayRole } from "../db/queries/hosting.js";
import { toPerson } from "../db/queries/people.js";
import {
  answerLinking,
  finishLink,
  linksUnderWay,
  openSignIn,
  sayLink,
  takeAnswer,
  takeLink,
} from "../db/queries/product-sign-ins.js";
import { agentHosted, agentProductLinks, agentProductSignIns, people } from "../db/schema.js";
import { Janitor } from "../jobs/janitor.js";
import { type As, apiOf, bearer, boardOf, errorOf } from "../testing/api.js";
import { createFixtureProvider } from "../testing/fixture-provider.js";
import { fakeChild } from "../testing/hosted.js";
import { holdSignIns, linkIn } from "./linking.js";
import { createPlaces, createRoom, type Room } from "./places.js";
import type { ProductFound } from "./products.js";
import { createSends } from "./sends.js";

// Linking a product's sign-in from the account's page (ADR-0387): the page's routes on one
// side, the product's own command of signing in on the other, a stand-in that prints what the
// real one printed, and the role between the two. Who may begin one, who reads its link, what
// becomes of it whichever way it goes, and that nothing of it is left behind.

const SECRET = "l".repeat(40);
const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider("gh")],
  admins: ["alice"],
  listed: ["alice", "bob"],
  secret: SECRET,
});
const { send, readAs, sendAs, makeAgent, commandOf, idOf, tokenOf } = apiOf(h);
const secrets = createSecrets(SECRET);
const within = { timeout: 30_000, interval: 20 };
const root = mkdtempSync(join(tmpdir(), "console-linking-"));
const handed: string[] = [];
const lines: string[] = [];
let alice: string;
let bob: string;
let mira: string;
let open: { close(): Promise<void> }[] = [];
let volumes = 0;

const signInsPath = agentPath("mira", "product-sign-ins");
const read = (as: As = alice) => readAs(restProductSignInsSchema, as, signInsPath);
const begin = (driver: HostedDriver, as = alice) =>
  sendAs(restProductSignInsSchema, as, "POST", `${signInsPath}/linking`, { driver });
const linking = async (as: As = alice) => (await read(as)).linking;
const inside = (dir: string): string[] => {
  chmodSync(dir, 0o700);
  return readdirSync(dir);
};
const filesOf = async (driver: HostedDriver) => {
  const instance = randomUUID();
  await drizzleOf(h.database)
    .insert(agentHosted)
    .values({ personId: mira, heldBy: instance, updatedAt: new Date() })
    .onConflictDoUpdate({ target: agentHosted.personId, set: { heldBy: instance } });
  return (await openSignIn(h.database, secrets, { personId: mira, driver, instance }))?.files;
};

const linkRow = async () => {
  const [row] = await drizzleOf(h.database)
    .select()
    .from(agentProductLinks)
    .where(eq(agentProductLinks.personId, mira));
  if (row === undefined) {
    throw new Error("nothing was begun");
  }
  return row;
};
/** Says that what was begun is another process's, whose link stands. */
const heldBy = async (instance: string): Promise<void> => {
  await drizzleOf(h.database)
    .update(agentProductLinks)
    .set({ heldBy: instance, state: "shown", link: "https://auth.openai.com/codex/device" })
    .where(eq(agentProductLinks.personId, mira));
};
const personOf = async (id: string) => {
  const [row] = await drizzleOf(h.database).select().from(people).where(eq(people.id, id));
  if (row === undefined) {
    throw new Error("no such person");
  }
  return toPerson(row);
};

/** A process of the role that looks after what is begun, over the product's stand-in. */
async function role(
  spawn: Spawn,
  over: {
    found?: ProductFound | Promise<ProductFound>;
    now?: () => Date;
    dir?: string;
    room?: Room;
    linkWithinMs?: number;
  } = {},
) {
  volumes += 1;
  const dir = over.dir ?? join(root, `volume-${volumes}`);
  const logger = pino({ level: "info" }, { write: (line: string) => void lines.push(line) });
  const sends = createSends({
    dir,
    places: createPlaces({ atOnce: 8, aWorkspace: 4 }),
    spawn: (command, args, options) => {
      handed.push(JSON.stringify([command, args, Object.keys(options.env).sort()]));
      return spawn(command, args, options);
    },
    logger,
  });
  await sends.begin();
  let linked = 0;
  const instance = randomUUID();
  const signIns = holdSignIns({
    workspace: "north",
    database: h.database,
    config: { auth: { secret: SECRET, previousSecret: undefined } },
    host: {
      instance,
      linkRoom: over.room ?? createRoom({ atOnce: 8, aWorkspace: 4 }),
      clock: { now: over.now ?? (() => new Date()) },
      products: {
        find: async () => over.found ?? { ok: true, command: "/products/one", version: "1" },
        still: async () => true,
        close: () => undefined,
      },
      sends,
    },
    logger,
    linked: () => {
      linked += 1;
    },
    lookEveryMs: 20,
    linkWithinMs: over.linkWithinMs,
  });
  const one = {
    instance,
    signIns,
    sends,
    dir,
    linked: () => linked,
    async close() {
      open = open.filter((other) => other !== one);
      await signIns.close();
      await sends.close();
    },
  };
  open.push(one);
  return one;
}

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  mira = await makeAgent(alice, {
    login: "carol",
    handle: "mira",
    name: "Mira",
    managerId: await idOf(bob),
  });
  const [row] = await drizzleOf(h.database).select().from(people).where(eq(people.id, mira));
  const said = {
    workspaceId: row?.workspaceId ?? "",
    instance: randomUUID(),
    version: "0.9.0",
    now: new Date(),
    until: new Date(Date.now() + 3_600_000),
  };
  await sayRole(h.database, said);
  await sendAs(restAgentSettingsSchema, alice, "PATCH", agentPath("mira", "settings"), {
    settings: { runs: "hosted", driver: "codex-cloud" },
  });
});
afterEach(async () => {
  for (const one of [...open]) {
    await one.close();
  }
  await send(alice, "DELETE", `${signInsPath}/linking`);
  for (const { driver } of (await read()).items) {
    await send(alice, "DELETE", `${signInsPath}/${driver}`);
  }
});
afterAll(() => {
  for (const name of readdirSync(root)) {
    chmodSync(join(root, name), 0o700);
  }
  rmSync(root, { recursive: true, force: true });
});

describe("a sign-in at the product's own page", () => {
  it("shows its link and its code to whoever began it, and is the account's once they signed in", async () => {
    const product = codexSignIn();
    const one = await role(product.spawn);
    // The role looks every few milliseconds: on a busy machine the answer finds the link shown.
    const begun = (await begin("codex-cloud")).linking;
    expect(begun).toMatchObject({ yours: true });
    expect(["asked", "shown"]).toContain(begun?.state);
    await expect.poll(async () => (await linking())?.state, within).toBe("shown");
    expect(await linking()).toMatchObject({
      driver: "codex-cloud",
      link: "https://auth.openai.com/codex/device",
      code: "QK7M-2XW9P",
      takesCode: false,
      problem: null,
      startedBy: { login: "Alice" },
    });
    // Whoever else supervises the account reads that somebody is at it, and neither of the two:
    // to sign in there with the code would sign the account in as them.
    expect(await linking(bob)).toMatchObject({
      state: "shown",
      yours: false,
      link: null,
      code: null,
    });
    // Nor does what works for whoever began it, an agent with a token of theirs: it would sign in
    // there before them, with an account of its choosing.
    const secret = await tokenOf(alice, "an agent");
    for (const as of [bearer(secret), { ...bearer(secret), cookie: alice, origin: h.origin }]) {
      expect(await linking(as)).toMatchObject({
        state: "shown",
        startedBy: { login: "Alice" },
        yours: false,
        link: null,
        code: null,
      });
    }
    const account = await h.signIn("carol");
    expect(await linking(account)).toMatchObject({ yours: false, link: null, code: null });
    // Whether the reader may change them is said beside them: a token and the account may not.
    for (const [as, may] of [
      [bearer(secret), false],
      [{ ...bearer(secret), cookie: alice, origin: h.origin }, false],
      [account, false],
      [alice, true],
    ] as const) {
      expect((await read(as)).changes).toBe(may);
    }
    expect(one.signIns.waits()).toBe(true);
    expect((await read()).items).toEqual([]);

    const [run] = product.runs;
    // The command is in a folder of its own, with nobody signed in and the few names of a call's.
    expect(run?.cwd.startsWith(one.dir)).toBe(true);
    run?.signs("alices");
    await expect.poll(async () => (await read()).items.length, within).toBe(1);
    expect(await read()).toMatchObject({
      items: [{ driver: "codex-cloud", form: "page", standing: "good", endsAt: null }],
      linking: null,
    });
    await expect.poll(() => one.linked(), within).toBe(1);
    expect((await filesOf("codex-cloud"))?.["auth.json"]).toContain("invented-access-alices");
    await expect.poll(() => inside(one.dir), within).toEqual([]);
    await expect.poll(() => one.signIns.waits(), within).toBe(false);
  });

  it("is linked by an agent account that supervises, shown to it alone, and used while it does", async () => {
    await makeAgent(alice, { login: "eli", handle: "lead", name: "Lead" });
    const lead = await h.signIn("eli");
    const under = async (managerId: string) =>
      send(alice, "PATCH", `${REST_ROUTES.people}/${mira}`, { managerId });
    expect(
      await errorOf(await send(lead, "POST", `${signInsPath}/linking`, { driver: "codex-cloud" })),
    ).toBe("auth.forbidden");
    expect((await under(await idOf(lead))).status).toBe(200);
    for (const secret of [await tokenOf(lead, "its agent"), await commandOf(lead)]) {
      const asked = send(bearer(secret), "POST", `${signInsPath}/linking`, {
        driver: "codex-cloud",
      });
      expect(await errorOf(await asked)).toBe("auth.session_required");
    }
    const product = codexSignIn();
    const one = await role(product.spawn);
    await send(lead, "POST", `${signInsPath}/linking`, { driver: "codex-cloud" });
    await expect.poll(async () => (await linking(lead))?.state, within).toBe("shown");
    expect(await linking(lead)).toMatchObject({ yours: true, code: "QK7M-2XW9P" });
    expect(await linking(bearer(await commandOf(lead)))).toMatchObject({
      yours: false,
      code: null,
    });
    expect(await linking()).toMatchObject({
      startedBy: { login: "eli" },
      yours: false,
      code: null,
    });
    product.runs[0]?.signs("leads");
    await expect.poll(async () => (await read()).items.length, within).toBe(1);
    expect((await read()).items[0]).toMatchObject({ linkedBy: { login: "eli" }, standing: "good" });
    await expect.poll(() => one.linked(), within).toBe(1);
    expect((await under(await idOf(bob))).status).toBe(200);
    expect((await read()).items[0]).toMatchObject({ standing: "left" });
  });

  it("takes the code its page gives, says of one cut short that it was none, and waits for another", async () => {
    const product = claudeSignIn();
    const one = await role(product.spawn);
    await begin("claude-cloud");
    await expect.poll(async () => (await linking())?.state, within).toBe("shown");
    expect(await linking()).toMatchObject({ takesCode: true, code: null });
    expect((await linking())?.link).toMatch(/^https:\/\/claude\.ai\/oauth\/authorize\?/);
    const answer = (code: string, as = alice) =>
      send(as, "POST", `${signInsPath}/linking/code`, { code });
    // Another who supervises it hands nothing over for whoever began it.
    const others = await answer("the-first#the-second", bob);
    expect([others.status, await errorOf(others)]).toEqual([409, "agent.sign_in_not_begun"]);
    expect((await answer("two words")).status).toBe(400);
    expect((await answer("half-of-it")).status).toBe(200);
    await expect.poll(async () => (await linking())?.problem, within).toBe("code");
    expect(await linking()).toMatchObject({ state: "shown", takesCode: true });
    expect((await answer("the-first#the-second")).status).toBe(200);
    await expect.poll(async () => (await read()).items.length, within).toBe(1);
    const files = await filesOf("claude-cloud");
    expect(files?.[".credentials.json"]).toContain("invented-access-the-first#the-second");
    // The code went to the command by its input: no argument and no line of the log held it.
    expect(handed.join("\n")).not.toContain("the-first");
    expect(lines.join("\n")).not.toMatch(/the-first|half-of-it|invented/);
    await one.close();
    expect(inside(one.dir)).toEqual([]);
  });

  it("comes to nothing where the product gives no link of its own, ends, or cannot be had, and says why", async () => {
    const failed = async (spawn: Spawn, over: Parameters<typeof role>[1] = {}) => {
      const one = await role(spawn, over);
      await begin("codex-cloud");
      await expect.poll(async () => (await linking())?.state, within).toBe("failed");
      const said = await linking();
      expect(said).toMatchObject({ link: null, code: null });
      await one.close();
      expect(inside(one.dir)).toEqual([]);
      return said?.problem;
    };
    const elsewhere = codexSignIn({ link: "https://auth.openai.com.sign-in.example/codex/device" });
    const watching: Spawn = (...as) => {
      const child = elsewhere.spawn(...as);
      // The command goes on waiting: the role ends it, since nothing it printed is a link.
      setTimeout(() => elsewhere.runs.at(-1)?.child.exits(1), 50);
      return child;
    };
    expect(await failed(watching)).toBe("link");
    const gone: Spawn = () => {
      const child = fakeChild();
      queueMicrotask(() => child.exits(127));
      return child.child;
    };
    expect(await failed(gone)).toBe("link");
    for (const why of ["volume", "network", "platform", "changed"] as const) {
      expect(await failed(gone, { found: { ok: false, why } })).toBe(why);
    }
    // The person turned it down at the product's page: the command ends with no sign-in.
    const refused = codexSignIn();
    const one = await role(refused.spawn);
    await begin("codex-cloud");
    await expect.poll(async () => (await linking())?.state, within).toBe("shown");
    refused.runs[0]?.child.exits(1);
    await expect.poll(async () => (await linking())?.problem, within).toBe("refused");
    await one.close();
    // And Claude Code ends where a code is whole and is none of its page's.
    const another = await role(claudeSignIn({ takes: false }).spawn);
    await begin("claude-cloud");
    await expect.poll(async () => (await linking())?.state, within).toBe("shown");
    await send(alice, "POST", `${signInsPath}/linking/code`, { code: "not-its#page" });
    await expect.poll(async () => (await linking())?.problem, within).toBe("refused");
    await another.close();
    expect((await read()).items).toEqual([]);
  });

  it("is over with its time, with whoever began it, and as it is let go of", async () => {
    const product = codexSignIn();
    let ahead = 0;
    const one = await role(product.spawn, { now: () => new Date(Date.now() + ahead) });
    const shown = async (as = alice): Promise<RestProductSignIns["linking"]> => {
      await begin("codex-cloud", as);
      await expect.poll(async () => (await linking(as))?.state, within).toBe("shown");
      return linking(as);
    };
    await shown();
    await sendAs(restProductSignInsSchema, alice, "DELETE", `${signInsPath}/linking`);
    await expect.poll(() => one.signIns.waits(), within).toBe(false);
    // Signed in after it was let go of: nothing is linked by it.
    product.runs[0]?.signs("too-late");
    expect(await read()).toEqual({ changes: true, items: [], linking: null });

    // Begun anew, by whoever: the one before is let go of.
    await shown();
    await shown(bob);
    expect(product.runs).toHaveLength(3);
    expect(await linking(alice)).toMatchObject({ yours: false, link: null });

    // Whoever began it does not supervise the account any more.
    const managed = async (managerId: string) =>
      expect((await send(alice, "PATCH", `/api/v1/people/${mira}`, { managerId })).status).toBe(
        200,
      );
    await managed(await idOf(alice));
    await expect.poll(async () => (await linking())?.problem, within).toBe("left");
    product.runs[2]?.signs("bobs");
    expect((await read()).items).toEqual([]);
    await managed(await idOf(bob));

    await shown();
    ahead = 16 * 60_000;
    await expect.poll(async () => (await linking())?.problem, within).toBe("expired");
    // The row says so first; the command is ended behind it.
    await expect.poll(() => one.signIns.waits(), within).toBe(false);
  });

  it("is said to be cut where its process ended, whichever step it was at, and leaves nothing of a sign-in", async () => {
    const product = codexSignIn();
    const dir = join(root, "cut");
    for (const step of ["asked", "shown", "signed"] as const) {
      const one = await role(product.spawn, { dir });
      await begin("codex-cloud");
      if (step !== "asked") {
        await expect.poll(async () => (await linking())?.state, within).toBe("shown");
      }
      const work = one.close();
      if (step === "signed") {
        product.runs.at(-1)?.signs("late");
      }
      await work;
      const next = await role(product.spawn, { dir });
      const { items, linking: after } = await read();
      if (step === "signed" && items.length > 0) {
        // They were signed in before it was ended, as the next test holds.
        expect(after).toBeNull();
        await send(alice, "DELETE", `${signInsPath}/codex-cloud`);
      } else if (after?.state === "failed") {
        expect(after.problem).toBe("cut");
      } else {
        // Nobody had taken it yet: the next process does.
        await expect.poll(async () => (await linking())?.state, within).toBe("shown");
      }
      expect((await read()).items).toEqual([]);
      await next.close();
      expect(inside(dir)).toEqual([]);
    }
    // A process that did not end by itself says nothing: the next one finds what it held.
    await begin("codex-cloud");
    await heldBy(randomUUID());
    await role(product.spawn);
    await expect.poll(async () => (await linking())?.problem, within).toBe("cut");
    expect(existsSync(dir)).toBe(true);
  });

  it("is linked where its person signed in before the process that is closed ended it", async () => {
    const product = codexSignIn();
    const one = await role(product.spawn);
    await begin("codex-cloud");
    await expect.poll(async () => (await linking())?.state, within).toBe("shown");
    let work: Promise<void> | undefined;
    await drizzleOf(h.database).transaction(async (tx) => {
      const waiting = async () => {
        const { rows } = await tx.execute<{ waiting: number }>(
          sql`select count(*)::int as waiting from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`,
        );
        return rows[0]?.waiting;
      };
      await tx.execute(sql`lock table agent_product_links in access exclusive mode`);
      // It looks at what was begun as it is closed, and ends nothing before it has looked.
      await expect.poll(waiting, within).toBe(1);
      work = one.close();
      product.runs[0]?.signs("in-time");
      await expect.poll(waiting, within).toBe(2);
    });
    await work;
    expect(await read()).toMatchObject({ items: [{ driver: "codex-cloud" }], linking: null });
    expect(one.linked()).toBe(1);
  });

  it("is taken by one process, however many ask for it at a time", async () => {
    await begin("codex-cloud");
    const [link] = await linksUnderWay(h.database);
    const instances = Array.from({ length: 6 }, () => randomUUID());
    const taken = await Promise.all(
      instances.map((instance) => takeLink(h.database, link?.id ?? "", instance)),
    );
    expect(taken.filter(Boolean)).toHaveLength(1);
    // And by nobody after: it is with whoever took it, and is asked for still.
    const [held] = await linksUnderWay(h.database);
    expect(held).toMatchObject({ state: "asked", heldBy: instances[taken.indexOf(true)] });
    expect(await takeLink(h.database, link?.id ?? "", randomUUID())).toBe(false);
  });

  it("is written by the process that has it alone: one that lost its place links nothing and says nothing", async () => {
    // Codex, whose person signed in, and Claude Code, whose code was handed over: each after
    // another process has the row, of which the one before knows nothing yet.
    const codex = codexSignIn();
    const one = await role(codex.spawn);
    await begin("codex-cloud");
    await expect.poll(async () => (await linking())?.state, within).toBe("shown");
    await heldBy(randomUUID());
    codex.runs[0]?.signs("too-late");
    await expect.poll(() => one.signIns.waits(), within).toBe(false);
    expect((await read()).items).toEqual([]);
    expect(one.linked()).toBe(0);
    await one.close();
    // It is said to be cut by whoever looks after the workspace now, and by nobody before.
    expect((await linking())?.problem ?? "cut").toBe("cut");

    const claude = claudeSignIn();
    const other = await role(claude.spawn);
    await begin("claude-cloud");
    await expect.poll(async () => (await linking())?.state, within).toBe("shown");
    const now = new Date();
    const said = { state: "failed", problem: "refused" } as const;
    const row = await linkRow();
    const stranger = { id: row.id, personId: mira, heldBy: randomUUID() };
    expect(await sayLink(h.database, stranger, said)).toBe(false);
    expect(await finishLink(h.database, secrets, { link: stranger, files: {}, now })).toBe(false);
    await answerLinking(h.database, secrets, {
      account: await personOf(mira),
      by: await personOf(await idOf(alice)),
      code: "the-first#the-second",
      now,
    });
    expect(await takeAnswer(h.database, secrets, stranger)).toBeUndefined();
    // The one that has it takes it, once.
    await expect.poll(async () => (await read()).items.length, within).toBe(1);
    const mine = { ...stranger, heldBy: other.instance };
    expect(await finishLink(h.database, secrets, { link: mine, files: {}, now })).toBe(false);
  });

  it("stands for its fifteen minutes from when its link was shown, however many codes were none", async () => {
    let ahead = 0;
    const one = await role(claudeSignIn().spawn, { now: () => new Date(Date.now() + ahead) });
    await begin("claude-cloud");
    await expect.poll(async () => (await linking())?.state, within).toBe("shown");
    const until = (await linking())?.endsAt;
    ahead = 5 * 60_000;
    await send(alice, "POST", `${signInsPath}/linking/code`, { code: "half-of-it" });
    await expect.poll(async () => (await linking())?.problem, within).toBe("code");
    expect((await linking())?.endsAt).toBe(until);
    await one.close();
  });

  it("is refused where as many wait as there is room for, in the process or of the workspace, and begins once one ended", async () => {
    const product = codexSignIn();
    const room = createRoom({ atOnce: 2, aWorkspace: 1 });
    const one = await role(product.spawn, { room });
    const leave = room.take("north");
    await begin("codex-cloud");
    await expect.poll(async () => (await linking())?.problem, within).toBe("room");
    expect(product.runs).toEqual([]);
    leave?.();
    // Two other workspaces have all of it.
    const others = [room.take("south"), room.take("east")];
    await begin("codex-cloud");
    await expect.poll(async () => (await linking())?.problem, within).toBe("room");
    others[0]?.();
    await begin("codex-cloud");
    await expect.poll(async () => (await linking())?.state, within).toBe("shown");
    expect(room.take("north")).toBeUndefined();
    // Let go of, it gives up what it took.
    await send(alice, "DELETE", `${signInsPath}/linking`);
    await expect.poll(() => one.signIns.waits(), within).toBe(false);
    expect(room.take("north")).toBeDefined();
  });

  it("comes to nothing where the command says nothing in the time it is given for its link, and gives its room back", async () => {
    const silent = fakeChild({ signalled: (signal) => silent.exits(null, signal) });
    const room = createRoom({ atOnce: 2, aWorkspace: 1 });
    const one = await role(() => silent.child, { linkWithinMs: 60, room });
    await begin("codex-cloud");
    await expect.poll(async () => (await linking())?.problem, within).toBe("link");
    expect(silent.killed).toContain("SIGKILL");
    await expect.poll(() => one.signIns.waits(), within).toBe(false);
    expect(inside(one.dir)).toEqual([]);
    expect(room.take("north")).toBeDefined();
  });

  it("gives back the room it took for one that is another process's by the time it asks", async () => {
    const all = createRoom({ atOnce: 2, aWorkspace: 1 });
    let took = (): void => undefined;
    const tookSome = new Promise<void>((resolve) => {
      took = resolve;
    });
    const room: Room = {
      take: (workspace) => {
        const leave = all.take(workspace);
        took();
        return leave;
      },
    };
    await begin("codex-cloud");
    const { id } = await linkRow();
    let one: Awaited<ReturnType<typeof role>> | undefined;
    // The row is held while the process reads it as nobody's, and is another's once it is let go.
    await drizzleOf(h.database).transaction(async (tx) => {
      await tx
        .update(agentProductLinks)
        .set({ heldBy: randomUUID() })
        .where(eq(agentProductLinks.id, id));
      one = await role(codexSignIn().spawn, { room });
      await tookSome;
    });
    await expect.poll(async () => (await linking())?.problem, within).toBe("cut");
    expect(one?.signIns.waits()).toBe(false);
    expect(all.take("north")).toBeDefined();
  });

  it("is no account's that is out by the time its person signed in", async () => {
    await begin("codex-cloud");
    const instance = randomUUID();
    await heldBy(instance);
    const row = await linkRow();
    const status = (to: "active" | "deactivated") =>
      drizzleOf(h.database)
        .update(people)
        .set({ status: to, deactivatedAt: to === "active" ? null : new Date() })
        .where(eq(people.id, mira));
    const finish = () =>
      finishLink(h.database, secrets, {
        link: { id: row.id, personId: mira, heldBy: instance },
        files: { "auth.json": "{}" },
        now: new Date(),
      });
    await status("deactivated");
    try {
      expect(await finish()).toBe(false);
      expect(
        await drizzleOf(h.database)
          .select({ driver: agentProductSignIns.driver })
          .from(agentProductSignIns)
          .where(eq(agentProductSignIns.personId, mira)),
      ).toEqual([]);
    } finally {
      await status("active");
    }
    // It was that alone: with the account in, the same is linked.
    expect(await finish()).toBe(true);
  });

  it("is let go of by the worker where the role went away while it waited: its link, its code and what was brought back", async () => {
    let ahead = 0;
    const janitor = new Janitor({
      database: h.database,
      clock: { now: () => new Date(Date.now() + ahead) },
      logger: pino({ level: "silent" }),
      sessionHistoryDays: 90,
    });
    await begin("claude-cloud");
    await heldBy(randomUUID());
    await drizzleOf(h.database)
      .update(agentProductLinks)
      .set({ code: "QK7M-2XW9P", answer: "sealed" })
      .where(eq(agentProductLinks.personId, mira));
    await janitor.sweep();
    // Its time is not over: whoever began it is at it still.
    expect(await linkRow()).toMatchObject({ state: "shown", code: "QK7M-2XW9P" });
    expect(await linking()).toMatchObject({ state: "shown", code: "QK7M-2XW9P" });
    // Over, and let go of by nobody yet: it is shown to nobody from that moment on.
    await drizzleOf(h.database)
      .update(agentProductLinks)
      .set({ endsAt: new Date(Date.now() - 1000) })
      .where(eq(agentProductLinks.personId, mira));
    expect(await linkRow()).toMatchObject({ state: "shown", code: "QK7M-2XW9P" });
    expect(await linking()).toMatchObject({
      state: "failed",
      problem: "expired",
      link: null,
      code: null,
    });
    await janitor.sweep();
    expect(await linkRow()).toMatchObject({
      state: "failed",
      problem: "expired",
      link: null,
      code: null,
      answer: null,
    });
    // And of the row itself a day later, which says who began it.
    ahead = 86_400_000;
    await janitor.sweep();
    expect(await linking()).toBeNull();
  });

  it("gives back its room where the database fails as it is begun, and is begun at the next look", async () => {
    const told = () => lines.filter((line) => line.includes("could not be looked at")).length;
    const before = told();
    await drizzleOf(h.database).execute(
      sql`alter table agent_product_links add constraint held_by_nobody check (held_by is null)`,
    );
    try {
      await role(codexSignIn().spawn, { room: createRoom({ atOnce: 1, aWorkspace: 1 }) });
      await begin("codex-cloud");
      await expect.poll(told, within).toBeGreaterThan(before);
    } finally {
      await drizzleOf(h.database).execute(
        sql`alter table agent_product_links drop constraint held_by_nobody`,
      );
    }
    await expect.poll(async () => (await linking())?.state, within).toBe("shown");
  });

  it("is forgotten a day after it came to nothing", async () => {
    let ahead = 0;
    const one = await role(codexSignIn().spawn, {
      found: { ok: false, why: "network" },
      now: () => new Date(Date.now() + ahead),
    });
    await begin("codex-cloud");
    await expect.poll(async () => (await linking())?.problem, within).toBe("network");
    ahead = 86_400_000;
    await one.signIns.lookAfter();
    expect(await linking()).not.toBeNull();
    ahead += 16 * 60_000;
    await one.signIns.lookAfter();
    expect(await linking()).toBeNull();
  });
});

describe("a link a product printed", () => {
  it("is cut without waiting for the product's command, where it is still fetched as the process ends", async () => {
    const product = codexSignIn();
    let arrives = (_found: ProductFound): void => undefined;
    const one = await role(product.spawn, {
      found: new Promise((resolve) => {
        arrives = resolve;
      }),
    });
    await begin("codex-cloud");
    await expect.poll(() => one.signIns.waits(), within).toBe(true);
    await one.close();
    expect(await linking()).toMatchObject({ state: "failed", problem: "cut" });
    arrives({ ok: true, command: "/products/one", version: "1" });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(product.runs).toEqual([]);
    expect(await linking()).toMatchObject({ state: "failed", problem: "cut" });
  });

  it("is shown where it is on one of the product's own hosts, and else is none", () => {
    const hosts = ["claude.ai"];
    expect(linkIn("  https://claude.ai/oauth/authorize?a=b  ", hosts)).toBe(
      "https://claude.ai/oauth/authorize?a=b",
    );
    for (const line of [
      "http://claude.ai/oauth",
      "https://claude.ai.example/oauth",
      "https://evil.example/https://claude.ai/",
      "https://claude.ai@evil.example/",
      "https://user:word@claude.ai/",
      "https://claude.ai:8443/",
      "javascript:alert(1)//https:",
      `https://claude.ai/${"a".repeat(2100)}`,
      "nothing at all",
    ]) {
      expect(linkIn(line, hosts), line).toBeUndefined();
    }
  });
});
