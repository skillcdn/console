import { randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { agentPath, type HostedDriver } from "@skillcdn/console/api";
import { and, eq } from "drizzle-orm";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createSecrets } from "../auth/secrets.js";
import { type Database, drizzleOf } from "../db/client.js";
import { boardTellingsOf } from "../db/queries/board-wakes.js";
import { listAllEventsAfter } from "../db/queries/events.js";
import { sayRole } from "../db/queries/hosting.js";
import { lookForNotices } from "../db/queries/own-notices.js";
import { type PersonRecord, toPerson } from "../db/queries/people.js";
import {
  keepRenewed,
  linkSignIn,
  openSignIn,
  signInsOf,
  unlinkSignIn,
} from "../db/queries/product-sign-ins.js";
import { agentHosted, agentProductSignIns, agentSettings, people } from "../db/schema.js";
import { apiOf, type Board, boardOf } from "../testing/api.js";
import { createFixtureProvider } from "../testing/fixture-provider.js";
import {
  fakeChild,
  type Handed,
  inventedSignIn,
  readingWhatIsHanded,
  whoseSignIn,
} from "../testing/hosted.js";
import { seeded } from "../testing/picture-pixels.js";
import { createPlaces } from "./places.js";
import { CALL_ENVIRONMENT, createSends, type SendAccount, type SignInKeeper } from "./sends.js";
import { HOMES } from "./sign-in-files.js";
import { createSignIns, type SignIns } from "./sign-ins.js";

// The sign-ins of the accounts at the console where they are kept (ADR-0386, ADR-0387): two
// workspaces, each its own database and its own secret, with four accounts in each. What is held
// here is that one person's sign-in is never used for an account that is another's: not beside
// other calls, not after a call or the process was cut at any step, not where a row was moved,
// and not once whoever linked it no longer answers for the account.

const OPTIONS = {
  providers: [createFixtureProvider("gh")],
  admins: ["alice"],
  listed: ["alice", "bob", "carol", "dave"],
};
const north = boardOf(process.env.TEST_DATABASE_URL, OPTIONS);
const south = boardOf(process.env.TEST_DATABASE_URL, OPTIONS);
const within = { timeout: 30_000, interval: 20 };
const clock = { now: () => new Date() };

interface Place {
  readonly board: Board;
  readonly secrets: ReturnType<typeof createSecrets>;
  readonly alice: string;
  readonly people: ReadonlyMap<string, PersonRecord>;
  readonly accounts: readonly SendAccount[];
}
const places = new Map<string, Place>();
const at = (workspace: string): Place => {
  const place = places.get(workspace);
  if (place === undefined) {
    throw new Error(`no such workspace: ${workspace}`);
  }
  return place;
};
const every = (): SendAccount[] => [...places.values()].flatMap((place) => [...place.accounts]);
const recordOf = (place: Place, id: string): PersonRecord => {
  const record = place.people.get(id);
  if (record === undefined) {
    throw new Error("no such person");
  }
  return record;
};
const byLogin = (place: Place, login: string): PersonRecord => {
  const record = [...place.people.values()].find((one) => one.login.toLowerCase() === login);
  if (record === undefined) {
    throw new Error(`nobody signs in as ${login}`);
  }
  return record;
};

const personOf = async (board: Board, id: string): Promise<PersonRecord> => {
  const [row] = await drizzleOf(board.database).select().from(people).where(eq(people.id, id));
  if (row === undefined) {
    throw new Error("no such person");
  }
  return toPerson(row);
};

/** Says that an account is a process's, as its run does. */
const holds = async (account: SendAccount, instance: string): Promise<void> => {
  const mine = { heldBy: instance, updatedAt: new Date() };
  await drizzleOf(at(account.workspace).board.database)
    .insert(agentHosted)
    .values({ personId: account.personId, ...mine })
    .onConflictDoUpdate({ target: agentHosted.personId, set: mine });
};
const link = async (account: SendAccount, writing = 1, login = "alice"): Promise<void> => {
  const place = at(account.workspace);
  await linkSignIn(place.board.database, place.secrets, {
    account: recordOf(place, account.personId),
    driver: account.driver,
    form: "page",
    files: inventedSignIn(account, writing),
    by: byLogin(place, login),
    now: new Date(),
  });
};
const rowOf = async (account: SendAccount) => {
  const [row] = await drizzleOf(at(account.workspace).board.database)
    .select()
    .from(agentProductSignIns)
    .where(
      and(
        eq(agentProductSignIns.personId, account.personId),
        eq(agentProductSignIns.driver, account.driver),
      ),
    );
  return row;
};
const opened = (account: SendAccount, instance: string, secrets = at(account.workspace).secrets) =>
  openSignIn(at(account.workspace).board.database, secrets, {
    personId: account.personId,
    driver: account.driver,
    instance,
  });
const first = (account: SendAccount): string => HOMES[account.driver].files[0];

const root = mkdtempSync(join(tmpdir(), "console-sign-ins-"));

beforeAll(async () => {
  for (const [workspace, board, letter] of [
    ["north", north, "n"],
    ["south", south, "s"],
  ] as const) {
    const api = apiOf(board);
    const alice = await board.signIn("alice");
    const bobId = await api.idOf(await board.signIn("bob"));
    const { workspaceId } = await personOf(board, bobId);
    const now = new Date();
    const until = new Date(now.getTime() + 3_600_000);
    await sayRole(board.database, {
      workspaceId,
      instance: randomUUID(),
      version: "0.9.0",
      now,
      until,
    });
    const accounts: SendAccount[] = [];
    for (const [handle, driver] of [
      ["ada", "codex-cloud"],
      ["cy", "claude-cloud"],
      ["dee", "codex-cloud"],
      ["ed", "claude-cloud"],
    ] as const satisfies readonly (readonly [string, HostedDriver])[]) {
      const personId = await api.makeAgent(alice, {
        login: `${workspace}-${handle}`,
        handle,
        name: handle,
        managerId: bobId,
      });
      accounts.push({ personId, workspace, driver });
      const settings = { runs: "hosted", driver };
      expect(
        (await api.send(alice, "PATCH", agentPath(handle, "settings"), { settings })).status,
      ).toBe(200);
    }
    const rows = await drizzleOf(board.database).select().from(people);
    places.set(workspace, {
      board,
      secrets: createSecrets(letter.repeat(40)),
      alice,
      people: new Map(rows.map((row) => [row.id, toPerson(row)])),
      accounts,
    });
  }
});
afterAll(() => {
  for (const name of existsSync(root) ? readdirSync(root) : []) {
    chmodSync(join(root, name), 0o700);
  }
  rmSync(root, { recursive: true, force: true });
});

/** A process of the role as far as sign-ins go: its calls over a volume, its keepers over the two databases. */
async function roleOver(
  dir: string,
  answers: (handed: Handed, child: Fake) => void,
  /** Fails where the keeper's own step is to: the database is away for that one. */
  fails: (step: "open" | "renewed") => boolean = () => false,
) {
  const instance = randomUUID();
  const lines: string[] = [];
  const logger = pino({ level: "info" }, { write: (line: string) => void lines.push(line) });
  const products = readingWhatIsHanded((handed) => {
    const child = fakeChild({
      closed: () => queueMicrotask(() => answers(handed, child)),
      signalled: (signal) => child.exits(null, signal),
    });
    return child.child;
  });
  const sends = createSends({
    dir,
    places: createPlaces({ atOnce: 3, aWorkspace: 2 }),
    spawn: products.spawn,
    logger,
    lookEveryMs: 5,
  });
  await sends.begin();
  const signIns = new Map(
    [...places].map(([workspace, place]) => [
      workspace,
      createSignIns({ database: place.board.database, secrets: place.secrets, instance, clock }),
    ]),
  );
  for (const account of every()) {
    await holds(account, instance);
  }
  const keeperOf = (workspace: string) => {
    const one = signIns.get(workspace);
    if (one === undefined) {
      throw new Error("no such workspace");
    }
    const { keeper } = one;
    const faulty: SignInKeeper = {
      open: (account) =>
        fails("open") ? Promise.reject(new Error("away: invented")) : keeper.open(account),
      renewed: (account, from) =>
        fails("renewed") ? Promise.reject(new Error("away")) : keeper.renewed(account, from),
    };
    return faulty;
  };
  const recover = async (): Promise<void> => {
    for (const workspace of places.keys()) {
      await sends.recover(workspace, (signIns.get(workspace) as SignIns).keeper);
    }
  };
  await recover();
  await sends.forget(() => false);
  return { sends, keeperOf, recover, calls: products.calls, lines, instance };
}
type Fake = ReturnType<typeof fakeChild>;

const WORDS: Readonly<Record<HostedDriver, readonly string[]>> = {
  "codex-cloud": ["exec", "--cloud", "--json", "-"],
  "claude-cloud": ["-p", "--cloud", "cse_x", "--output-format", "json"],
};

describe("the sign-ins of two workspaces with four accounts each", () => {
  it("are each handed to their own account's calls alone, however those end and whenever the process is cut", async () => {
    const next = seeded(11);
    const draw = (upTo: number): number => Math.floor(next() * upTo);
    for (const account of every()) {
      await link(account);
    }
    const dir = join(root, "mixed");
    /** How many writings of each account's sign-in there were, each numbered as it was written. */
    const written = new Map(every().map((account) => [account.personId, 1]));
    const answers = (handed: Handed, child: Fake): void => {
      const how = draw(8);
      const whose = JSON.parse(handed.files["whose.json"] ?? "{}") as SendAccount;
      if (how === 5) {
        // The command is not there to start, or the product emptied what it was handed.
        child.exits(null, null, "spawn /products/command ENOENT");
        return;
      }
      if (how === 6) {
        writeFileSync(join(handed.home, first(whose)), "{}");
      }
      if (how === 7) {
        // It prints what it was handed: nothing of that is anybody's to read.
        child.says(handed.files);
        child.writes(JSON.stringify(handed.files));
      }
      if (how < 2) {
        // The product renews its sign-in in the middle of a call.
        const writing = (written.get(whose.personId) ?? 1) + 1;
        written.set(whose.personId, writing);
        writeFileSync(
          join(handed.home, first(whose)),
          inventedSignIn(whose, writing)[first(whose)] ?? "",
        );
      }
      setTimeout(() => {
        if (how === 4) {
          child.exits(null, "SIGKILL");
        } else {
          child.says({ ok: true });
          child.exits(how === 3 ? 1 : 0);
        }
      }, draw(8));
    };
    const calls: Handed[] = [];
    const lines: string[] = [];
    const said: string[] = [];
    // Processes one after another, each cut at another moment of its calls, or left by its lock
    // with its calls under way while the next begins; and the database away now and then.
    for (let run = 0; run < 9; run += 1) {
      const one = await roleOver(run % 3 === 2 ? `${dir}-${run}` : dir, answers, (step) =>
        step === "open" ? draw(12) === 0 : draw(4) === 0,
      );
      const accounts = every();
      const under = Array.from({ length: 24 }, async (_, index) => {
        const account = accounts[draw(accounts.length)] as SendAccount;
        const child = one.sends.spawnFor(account, one.keeperOf(account.workspace))(
          "/products/command",
          WORDS[account.driver],
          { cwd: "/", env: {} },
        );
        if (index % 5 === 0) {
          setTimeout(() => child.kill("SIGTERM"), draw(40));
        }
        await child.write("hello").catch(() => undefined);
        child.end();
        for await (const line of child.lines) {
          said.push(line);
        }
        said.push(child.errors(), JSON.stringify(await child.exited));
      });
      if (run % 3 === 0) {
        await expect.poll(() => one.calls.length, within).toBeGreaterThan(draw(6));
        one.sends.cut();
      } else if (run % 3 === 1) {
        await Promise.all(under);
        await one.recover();
      } else {
        // Its lock is another's by now, and it does not know it yet: what it opens is nothing.
        await expect.poll(() => one.calls.length, within).toBeGreaterThan(draw(4));
        const taken = await roleOver(`${dir}-${run}-next`, answers);
        const before = one.calls.length;
        const late = one.sends.spawnFor(accounts[0] as SendAccount, one.keeperOf("north"))(
          "/products/command",
          WORDS["codex-cloud"],
          { cwd: "/", env: {} },
        );
        late.end();
        expect((await late.exited).code).toBeNull();
        expect(one.calls.length).toBeGreaterThanOrEqual(before);
        const ada = accounts[0] as SendAccount;
        const child = taken.sends.spawnFor(ada, taken.keeperOf("north"))(
          "/products/command",
          WORDS[ada.driver],
          { cwd: "/", env: {} },
        );
        child.end();
        await child.exited;
        await taken.sends.close();
        calls.push(...taken.calls);
        lines.push(...taken.lines);
      }
      await one.sends.close();
      await Promise.all(under);
      calls.push(...one.calls);
      lines.push(...one.lines);
    }
    // A call whose sign-in could not be kept as it ended leaves its folder to whoever has the
    // volume next: after one more look at each, nothing stands on any of them.
    for (const name of readdirSync(root).filter((one) => one.startsWith("mixed"))) {
      await (await roleOver(join(root, name), answers)).sends.close();
    }
    expect(calls.length).toBeGreaterThan(60);
    const worked = calls.map((handed) => JSON.parse(handed.files["whose.json"] ?? "{}").personId);
    expect(new Set(worked)).toEqual(new Set(every().map((account) => account.personId)));
    for (const handed of calls) {
      const whose = JSON.parse(handed.files["whose.json"] ?? "{}") as SendAccount;
      expect(whoseSignIn(handed, whose.driver)).toBe(whose.personId);
      const text = JSON.stringify([handed.files, handed.env, handed.args]);
      for (const other of every().filter((one) => one.personId !== whose.personId)) {
        expect(text).not.toContain(other.personId);
      }
      expect(CALL_ENVIRONMENT).toEqual(expect.arrayContaining(Object.keys(handed.env)));
      expect(existsSync(handed.folder)).toBe(false);
    }
    // What each account is left with opens, is its own, and is no older than what any of its
    // calls began with: a writing that was kept is never lost to one before it.
    const last = await roleOver(dir, () => undefined);
    const writingIn = (account: SendAccount, text: string | undefined): number =>
      Number(new RegExp(`invented-${account.personId}-([0-9]+)"`).exec(text ?? "")?.[1]);
    let renewed = 0;
    for (const account of every()) {
      const left = writingIn(
        account,
        (await opened(account, last.instance))?.files[first(account)],
      );
      const { folder } = HOMES[account.driver];
      const begunWith = calls
        .filter((handed) => whoseSignIn(handed, account.driver) === account.personId)
        .map((handed) => writingIn(account, handed.files[`home/${folder}/${first(account)}`]));
      expect(left).toBeGreaterThanOrEqual(Math.max(...begunWith));
      expect(left).toBeLessThanOrEqual(written.get(account.personId) ?? 0);
      renewed += left > 1 ? 1 : 0;
    }
    expect(renewed).toBeGreaterThan(0);
    await last.sends.close();
    // Of no sign-in is anything in the log, nor in what a call said to whoever reads the account.
    expect(lines.join("\n").replaceAll("away: invented", "")).not.toContain("invented");
    expect(said.join("\n")).toContain("[withheld]");
    expect(said.join("\n")).not.toContain("invented");
  });

  it("open for no other account and under no other secret, wherever a row is moved to", async () => {
    const instance = randomUUID();
    const [ada, cy] = at("north").accounts as readonly [SendAccount, SendAccount];
    const [bea] = at("south").accounts as readonly [SendAccount];
    // Beside her with the same product: nothing but whose it is keeps the two apart.
    const dee = at("north").accounts.find(
      (one) => one.personId !== ada.personId && one.driver === ada.driver,
    ) as SendAccount;
    expect(cy.driver).not.toBe(ada.driver);
    for (const account of [ada, cy, dee, bea]) {
      await holds(account, instance);
      await link(account);
    }
    const adas = (await rowOf(ada))?.sealed ?? "";
    expect(adas).not.toContain("invented");
    const move = (to: SendAccount, sealed: string) =>
      drizzleOf(at(to.workspace).board.database)
        .update(agentProductSignIns)
        .set({ sealed })
        .where(eq(agentProductSignIns.personId, to.personId));
    // Beside it in the same database, under the same key: another account, of the same product and of another.
    for (const other of [dee, cy]) {
      const its = (await rowOf(other))?.sealed ?? "";
      await move(other, adas);
      expect(await opened(other, instance)).toBeUndefined();
      await move(other, its);
      expect(await opened(other, instance)).toMatchObject({ files: inventedSignIn(other) });
    }
    // The same account, said to be of the other product.
    await drizzleOf(north.database)
      .insert(agentProductSignIns)
      .values({
        ...((await rowOf(ada)) as NonNullable<Awaited<ReturnType<typeof rowOf>>>),
        driver: "claude-cloud",
      });
    expect(await opened({ ...ada, driver: "claude-cloud" }, instance)).toBeUndefined();
    await drizzleOf(north.database)
      .delete(agentProductSignIns)
      .where(
        and(
          eq(agentProductSignIns.personId, ada.personId),
          eq(agentProductSignIns.driver, "claude-cloud"),
        ),
      );
    // In another workspace's database, which has another secret.
    await move(bea, adas);
    expect(await opened(bea, instance)).toBeUndefined();
    expect(await opened(ada, instance, at("south").secrets)).toBeUndefined();
    expect(await opened(ada, instance)).toMatchObject({ files: inventedSignIn(ada) });
  });

  it("are opened by the process that has the account, for an account that is in, and while whoever linked them supervises it", async () => {
    const instance = randomUUID();
    const [ada] = at("north").accounts as readonly [SendAccount];
    const { alice, board } = at("north");
    const { send, idOf } = apiOf(board);
    await link(ada, 1, "bob");
    await holds(ada, randomUUID());
    expect(await opened(ada, instance)).toBeUndefined();
    await holds(ada, instance);
    expect(await opened(ada, instance)).toBeDefined();
    const standing = async () =>
      (await signInsOf(board.database, ada.personId, new Date())).map((one) => one.standing);
    expect(await standing()).toEqual(["good"]);

    // Its manager is another by now: what bob linked does no work for an account that is
    // carol's, and does again once it is his.
    const carolId = await idOf(await board.signIn("carol"));
    const account = `/api/v1/people/${ada.personId}`;
    const managed = async (managerId: string) =>
      expect((await send(alice, "PATCH", account, { managerId })).status).toBe(200);
    await managed(carolId);
    expect(await opened(ada, instance)).toBeUndefined();
    expect(await standing()).toEqual(["left"]);
    await managed(byLogin(at("north"), "bob").id);
    expect(await opened(ada, instance)).toBeDefined();

    // An account that is out opens nothing, and neither does one whose linker is.
    const status = (id: string, to: "active" | "deactivated") =>
      drizzleOf(board.database)
        .update(people)
        .set({ status: to, deactivatedAt: to === "active" ? null : new Date() })
        .where(eq(people.id, id));
    for (const id of [ada.personId, byLogin(at("north"), "bob").id]) {
      await status(id, "deactivated");
      expect(await opened(ada, instance)).toBeUndefined();
      await status(id, "active");
      expect(await opened(ada, instance)).toBeDefined();
    }
  });
});

describe("a sign-in a product wrote anew", () => {
  it("is kept over the writing it was handed and over no other: not one linked or taken away meanwhile", async () => {
    const instance = randomUUID();
    const [ada] = at("north").accounts as readonly [SendAccount];
    const { board, secrets } = at("north");
    await link(ada);
    await holds(ada, instance);
    const before = await opened(ada, instance);
    const renewed = (version: number, writing: number) =>
      keepRenewed(board.database, secrets, {
        personId: ada.personId,
        driver: ada.driver,
        version,
        files: inventedSignIn(ada, writing),
      });
    const version = before?.version ?? 0;
    // Two that were handed the same writing: one is kept.
    const both = await Promise.all([renewed(version, 2), renewed(version, 3)]);
    expect(both.filter((one) => one !== undefined)).toHaveLength(1);
    const kept = (await opened(ada, instance))?.files;
    expect([inventedSignIn(ada, 2), inventedSignIn(ada, 3)]).toContainEqual(kept);
    // One linked meanwhile stands, and one taken away and linked again is not written over.
    const held = (await opened(ada, instance))?.version ?? 0;
    await link(ada, 9);
    expect(await renewed(held, 4)).toBeUndefined();
    expect((await opened(ada, instance))?.files).toEqual(inventedSignIn(ada, 9));
    const again = (await opened(ada, instance))?.version ?? 0;
    await unlinkSignIn(board.database, {
      account: recordOf(at("north"), ada.personId),
      driver: ada.driver,
      by: byLogin(at("north"), "alice"),
      now: new Date(),
    });
    expect(await renewed(again, 5)).toBeUndefined();
    expect(await opened(ada, instance)).toBeUndefined();
    await link(ada, 10);
    expect(await renewed(again, 5)).toBeUndefined();
    expect((await opened(ada, instance))?.files).toEqual(inventedSignIn(ada, 10));
  });
});

describe("the end of a sign-in", () => {
  const LOOKER = randomUUID();
  /** What the console tells of an account's sign-in as it looks (ADR-0404), to whom and by which words. */
  const lookedAt = async (database: Database, account: SendAccount, now: Date) => {
    const { workspaceId } = recordOf(at("south"), account.personId);
    const from = (await listAllEventsAfter(database, workspaceId, 0, 100_000)).at(-1)?.id ?? 0;
    // What runs accounts here is there at that moment: while it is not, that alone is said.
    const until = new Date(now.getTime() + 3_600_000);
    await sayRole(database, { workspaceId, instance: LOOKER, version: "0.9.0", now, until });
    const failed = (_: unknown, error: unknown) => {
      throw error;
    };
    await lookForNotices(database, { workspaceId, now, failed });
    const events = await listAllEventsAfter(database, workspaceId, from, 200);
    const tellings = await Promise.all(
      events
        .filter(
          ({ data }) => data.personId === account.personId && data.standing?.key === "sign_in",
        )
        .map((event) => boardTellingsOf(database, event, "2027-02-01")),
    );
    return tellings.flat().map((one) => `${one.person.login}: ${one.text}`);
  };

  it("is told to whoever linked it, seven, three and one days ahead and once it is there, each once", async () => {
    const instance = randomUUID();
    const [, cy] = at("south").accounts as readonly [SendAccount, SendAccount];
    const { board, secrets } = at("south");
    const { database } = board;
    await link(cy, 1, "bob");
    await holds(cy, instance);
    const began = new Date("2027-02-01T09:00:00.000Z");
    const day = 86_400_000;
    let now = began;
    const signIns = createSignIns({ database, secrets, instance, clock: { now: () => now } });
    const said = async () => {
      await signIns.lookAfter();
      const first = await lookedAt(database, cy, now);
      // Another worker's look at the same moment tells nothing again.
      expect(await lookedAt(database, cy, now)).toEqual([]);
      return first;
    };
    await said();
    const ends = new Date(began.getTime() + 10 * day);
    // What the product says before it was handed anything is of no writing.
    await signIns.ends(cy, ends);
    expect((await rowOf(cy))?.endsAt).toBeNull();
    await signIns.keeper.open(cy);
    await signIns.ends(cy, ends);
    expect((await rowOf(cy))?.endsAt).toEqual(ends);
    const counts: number[] = [];
    const words: string[] = [];
    for (const left of [8, 7, 6.5, 5, 3, 2, 1, 0.5]) {
      now = new Date(ends.getTime() - left * day);
      const told = await said();
      counts.push(told.length);
      words.push(...told);
    }
    expect(counts).toEqual([0, 1, 0, 0, 1, 0, 1, 0]);
    expect(new Set(words)).toEqual(
      new Set([
        `bob: @cy: the sign-in you linked for its product ends ${ends.toISOString().slice(0, 16)}Z. Link it again before then, and it works on without a pause. See how it stands: console agent cy`,
      ]),
    );
    // An end the product moved by a day or more is another: told of anew.
    const moved = new Date(ends.getTime() + 7 * day);
    await signIns.ends(cy, moved);
    now = new Date(moved.getTime() - 6 * day);
    expect(await said()).toHaveLength(1);
    // Once it is there the sign-in is out, by its day and before anything here marks it so:
    // said once, and opened for nothing more.
    now = new Date(moved.getTime() + 1000);
    expect((await signInsOf(database, cy.personId, now))[0]?.standing).toBe("out");
    expect(await said()).toEqual([
      expect.stringContaining("bob: @cy: the sign-in linked for its product ended."),
    ]);
    expect(await opened(cy, instance)).toBeUndefined();
    expect((await signInsOf(database, cy.personId, began))[0]?.standing).toBe("out");
    // Linked again it is good, with nothing said of an end yet.
    await link(cy, 2, "bob");
    expect((await signInsOf(database, cy.personId, now))[0]).toMatchObject({
      standing: "good",
      endsAt: undefined,
    });
  });

  it("is told to nobody of an account that runs elsewhere or is out, and to whoever answers for it where whoever linked it does not any more", async () => {
    const instance = randomUUID();
    const [, , dee] = at("south").accounts as readonly [SendAccount, SendAccount, SendAccount];
    const { alice, board, secrets } = at("south");
    const { database } = board;
    const api = apiOf(board);
    const day = 86_400_000;
    let ends = new Date("2027-03-10T09:00:00.000Z");
    let now = ends;
    const signIns = createSignIns({ database, secrets, instance, clock: { now: () => now } });
    /** Who is told as the console looks. */
    const said = async (): Promise<readonly string[]> => {
      await signIns.lookAfter();
      return (await lookedAt(database, dee, now)).map((one) => one.split(":")[0] ?? "");
    };
    const begun = async (): Promise<void> => {
      await link(dee, 1, "bob");
      await holds(dee, instance);
      await signIns.keeper.open(dee);
      await signIns.ends(dee, ends);
      await said();
    };
    const runs = async (where: "hosted" | null): Promise<void> => {
      await drizzleOf(database)
        .update(agentSettings)
        .set({ settings: { driver: dee.driver, ...(where === null ? {} : { runs: where }) } })
        .where(eq(agentSettings.personId, dee.personId));
    };
    const managed = async (login: string): Promise<void> => {
      const managerId = await api.idOf(await board.signIn(login));
      const path = `/api/v1/people/${dee.personId}`;
      expect((await api.send(alice, "PATCH", path, { managerId })).status).toBe(200);
    };
    const status = (to: "active" | "deactivated") =>
      drizzleOf(database)
        .update(people)
        .set({ status: to, deactivatedAt: to === "active" ? null : now })
        .where(eq(people.id, dee.personId));
    for (const [away, back, told] of [
      [() => runs(null), () => runs("hosted"), []],
      // Its manager by then, who links one of their own: the one there is good for nothing.
      [() => managed("carol"), () => managed("bob"), ["carol"]],
      [() => status("deactivated"), () => status("active"), []],
    ] as const) {
      ends = new Date(ends.getTime() + 30 * day);
      now = new Date(ends.getTime() - 5 * day);
      await begun();
      await away();
      expect(await said()).toEqual(told);
      // Once whoever linked it is to hear of it they do, an hour after they did, and are not passed over for what was not said.
      await back();
      expect(await said()).toEqual([]);
      now = new Date(now.getTime() + 3_600_000);
      expect(await said()).toEqual(["bob"]);
      // At its end it is out whoever is told, by its day and by the product's own word.
      await away();
      now = new Date(ends.getTime() + 1000);
      expect(await said()).toEqual(told);
      expect((await rowOf(dee))?.outAt).toEqual(now);
      await link(dee, 2, "bob");
      await back();
      await signIns.keeper.open(dee);
      await away();
      await signIns.out(dee);
      expect((await rowOf(dee))?.outAt).toEqual(now);
      now = new Date(now.getTime() + day);
      expect(await said()).toEqual(told);
      await link(dee, 3, "bob");
      await back();
      await said();
    }
  });

  it("is the product's word for the writing it was handed, and of none that was linked meanwhile", async () => {
    const instance = randomUUID();
    const [ada] = at("south").accounts as readonly [SendAccount];
    const { board, secrets } = at("south");
    await link(ada);
    await holds(ada, instance);
    const signIns = createSignIns({ database: board.database, secrets, instance, clock });
    await signIns.keeper.open(ada);
    await link(ada, 2);
    await signIns.out(ada);
    expect(await opened(ada, instance)).toBeDefined();
    await signIns.keeper.open(ada);
    await signIns.out(ada);
    expect(await opened(ada, instance)).toBeUndefined();
    const row = { person: { id: ada.personId }, driver: ada.driver };
    expect([...(await signIns.linked([row as never]))]).toEqual([]);
    await link(ada, 3);
    expect([...(await signIns.linked([row as never]))]).toEqual([ada.personId]);
    expect([...(await signIns.linked([{ ...row, driver: "claude-cloud" } as never]))]).toEqual([]);
  });
});
