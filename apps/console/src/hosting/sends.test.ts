import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import type { HostedDriver } from "@skillcdn/console/api";
import type { Child, Spawn } from "@skillcdn/console/runner";
import { pino } from "pino";
import { afterAll, describe, expect, it } from "vitest";
import {
  createClaudeCloudDriver,
  createCodexCloudDriver,
  fakeChild,
  type Handed,
  inventedSignIn,
  readingWhatIsHanded,
  signInsInMemory,
  whoseSignIn,
} from "../testing/hosted.js";
import { seeded } from "../testing/picture-pixels.js";
import { createPlaces } from "./places.js";
import { CALL_ENVIRONMENT, createSends, type SendAccount } from "./sends.js";
import { HOMES } from "./sign-in-files.js";

// The calls of the products at the console (ADR-0386): each is handed its own account's sign-in
// and nothing of another's, in a folder that is gone after it, with an environment of a few
// names. What a call was handed is read as a product would read it, on a real disk.

const root = mkdtempSync(join(tmpdir(), "console-sends-"));
/** What stands in a folder the calls' folders are made in, which cannot be listed while it is at work. */
const inside = (dir: string): string[] => {
  chmodSync(dir, 0o700);
  return readdirSync(dir);
};
afterAll(() => {
  for (const name of readdirSync(root)) {
    chmodSync(join(root, name), 0o700);
  }
  rmSync(root, { recursive: true, force: true });
});
let made = 0;
const folderOf = (): string => {
  made += 1;
  return join(root, `sends-${made}`);
};

/** Two accounts in each of two workspaces, one of each product in each. */
const ACCOUNTS: readonly SendAccount[] = [
  { personId: "ada-1", workspace: "north", driver: "codex-cloud" },
  { personId: "ada-2", workspace: "north", driver: "claude-cloud" },
  { personId: "bea-1", workspace: "south", driver: "codex-cloud" },
  { personId: "bea-2", workspace: "south", driver: "claude-cloud" },
];
const [ONE] = ACCOUNTS as readonly [SendAccount];
/** The words each product is started with for a message. */
const WORDS: Readonly<Record<HostedDriver, readonly string[]>> = {
  "codex-cloud": ["exec", "--cloud", "--json", "-"],
  "claude-cloud": ["-p", "--cloud", "cse_x", "--output-format", "json"],
};

type Answers = (handed: Handed, child: ReturnType<typeof fakeChild>) => void;

function sendsAt(
  dir: string,
  answers: Answers,
  over: {
    atOnce?: number;
    aWorkspace?: number;
    lookEveryMs?: number;
    waitSaidAfterMs?: number;
    /** Whether a call that is told to end goes on all the same. */
    stays?: boolean;
  } = {},
) {
  const signIns = signInsInMemory();
  const products = readingWhatIsHanded((handed) => {
    const child = fakeChild({
      closed: () => queueMicrotask(() => answers(handed, child)),
      signalled: (signal) => (over.stays === true ? undefined : child.exits(null, signal)),
    });
    return child.child;
  });
  const lines: string[] = [];
  const sends = createSends({
    dir,
    places: createPlaces({ atOnce: over.atOnce ?? 8, aWorkspace: over.aWorkspace ?? 4 }),
    spawn: products.spawn,
    logger: pino({ level: "info" }, { write: (line: string) => void lines.push(line) }),
    lookEveryMs: over.lookEveryMs ?? 5,
    waitSaidAfterMs: over.waitSaidAfterMs,
  });
  return { sends, signIns, calls: products.calls, lines };
}

/** Starts a call and hands it a message; answers how it ended, with what it wrote. */
async function send(spawn: Spawn, of: SendAccount, message = "hello") {
  const child = spawn("/products/command", WORDS[of.driver], { cwd: "/", env: {} });
  return { child, ...(await endOf(child, message)) };
}
async function endOf(child: Child, message = "hello") {
  await child.write(message).catch(() => undefined);
  child.end();
  const lines: string[] = [];
  for await (const line of child.lines) {
    lines.push(line);
  }
  return { lines, end: await child.exited };
}

describe("a call at the console", () => {
  it("is handed its own account's sign-in and nothing of another's, whatever goes on beside it and however it ends", async () => {
    const dir = folderOf();
    const next = seeded(7);
    const draw = (upTo: number): number => Math.floor(next() * upTo);
    const at = sendsAt(
      dir,
      (_handed, child) => {
        // Every way a call ends, at another moment each time.
        const how = draw(4);
        setTimeout(() => {
          if (how === 0) {
            child.says({ ok: true });
            child.exits(0);
          } else if (how === 1) {
            child.writes("Error: it went wrong");
            child.exits(1);
          } else if (how === 2) {
            child.exits(null, "SIGKILL");
          } else {
            child.says("half a li");
            child.exits(0);
          }
        }, draw(6));
      },
      { atOnce: 3, aWorkspace: 2 },
    );
    await at.sends.begin();
    for (const account of ACCOUNTS) {
      at.signIns.link(account);
    }
    const asked = Array.from({ length: 48 }, () => ACCOUNTS[draw(4)] as SendAccount);
    await Promise.all(
      asked.map(async (account, index) => {
        const spawn = at.sends.spawnFor(account, at.signIns.keeper);
        const under = spawn("/products/command", WORDS[account.driver], { cwd: "/", env: {} });
        if (index % 9 === 0) {
          // Given up at some moment of it: before its place, before its folder, or while it runs.
          setTimeout(() => under.kill("SIGTERM"), draw(12));
        }
        await endOf(under, `message ${index}`);
      }),
    );
    // Nothing of a call is left once its process ended and it was put away.
    await at.sends.close();
    expect(at.calls.length).toBeGreaterThan(36);
    const worked = at.calls.map(
      (handed) => JSON.parse(handed.files["whose.json"] ?? "{}").personId,
    );
    expect(new Set(worked)).toEqual(new Set(ACCOUNTS.map((account) => account.personId)));
    for (const handed of at.calls) {
      const driver = "CODEX_HOME" in handed.env ? "codex-cloud" : "claude-cloud";
      const whose = JSON.parse(handed.files["whose.json"] ?? "{}") as SendAccount;
      // Its own account's, by the invented word in it, and of no other account anything at all.
      expect(whoseSignIn(handed, driver)).toBe(whose.personId);
      const text = JSON.stringify([handed.files, handed.env, handed.args]);
      for (const other of ACCOUNTS.filter((one) => one.personId !== whose.personId)) {
        expect(text).not.toContain(other.personId);
      }
      // Its environment names a few things, each in its own folder but for where programs are.
      expect(CALL_ENVIRONMENT).toEqual(expect.arrayContaining(Object.keys(handed.env)));
      for (const name of ["HOME", "TMPDIR", HOMES[driver].variable]) {
        expect(handed.env[name]?.startsWith(handed.folder), name).toBe(true);
      }
      // Only the calls under way have a folder, and this one's is gone.
      expect(existsSync(handed.folder)).toBe(false);
    }
    // Each account in its turn: no two calls of one held its sign-in at once.
    expect(inside(dir)).toEqual([]);
    expect(ACCOUNTS.some((account) => at.sends.busy(account))).toBe(false);
    // No line of the log says anything of a sign-in.
    expect(at.lines.join("\n")).not.toContain("invented");
  });

  it("leaves no folder of a call to be found by another, and with one place stands alone", async () => {
    const dir = folderOf();
    const beside: number[] = [];
    const at = sendsAt(
      dir,
      (_handed, child) => {
        beside.push(inside(dir).length);
        child.exits(0);
      },
      { atOnce: 1, aWorkspace: 1 },
    );
    await at.sends.begin();
    if (process.platform !== "win32" && process.getuid?.() !== 0) {
      expect(() => readdirSync(dir)).toThrow("EACCES");
    }
    for (const account of ACCOUNTS) {
      at.signIns.link(account);
    }
    await Promise.all(
      [...ACCOUNTS, ...ACCOUNTS].map((account) =>
        send(at.sends.spawnFor(account, at.signIns.keeper), account),
      ),
    );
    expect(beside).toEqual(Array.from({ length: 8 }, () => 1));
  });

  it("is an account's one at a time, though one that waited its turn was given up", async () => {
    const under: ReturnType<typeof fakeChild>[] = [];
    const at = sendsAt(folderOf(), (_handed, child) => void under.push(child));
    await at.sends.begin();
    at.signIns.link(ONE);
    const spawn = at.sends.spawnFor(ONE, at.signIns.keeper);
    const begin = (): Child => spawn("/products/command", WORDS[ONE.driver], { cwd: "/", env: {} });
    const first = endOf(begin());
    await expect.poll(() => under.length).toBe(1);
    const given = begin();
    given.kill("SIGTERM");
    expect((await endOf(given)).end.code).toBeNull();
    const third = endOf(begin());
    // Time enough for it to be started beside the first, were nothing in its way.
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(under.length).toBe(1);
    under[0]?.exits(0);
    await first;
    await expect.poll(() => under.length).toBe(2);
    under[1]?.exits(0);
    await third;
    await expect.poll(() => at.sends.busy(ONE)).toBe(false);
  });

  it("waits for no account of the same id in another workspace, whose own calls are none of its own", async () => {
    // A console taken in as a workspace brings its rows as they were: one id stands in two.
    const there: SendAccount = { ...ONE, workspace: "south" };
    const under: ReturnType<typeof fakeChild>[] = [];
    const at = sendsAt(folderOf(), (_handed, child) => void under.push(child));
    await at.sends.begin();
    const begin = (account: SendAccount) => {
      at.signIns.link(account);
      return send(at.sends.spawnFor(account, at.signIns.keeper), account);
    };
    const first = begin(ONE);
    await expect.poll(() => under.length).toBe(1);
    expect([ONE, there].map((account) => at.sends.busy(account))).toEqual([true, false]);
    const second = begin(there);
    // A turn of the first lasts as long as it likes: the other's is started beside it.
    await expect.poll(() => under.length).toBe(2);
    under[1]?.exits(0);
    await second;
    await expect.poll(() => at.sends.busy(there)).toBe(false);
    expect(at.sends.busy(ONE)).toBe(true);
    under[0]?.exits(0);
    await first;
    await expect.poll(() => at.sends.busy(ONE)).toBe(false);
  });

  it("starts nothing for an account with no sign-in, or whose sign-in is another's to open by now", async () => {
    const at = sendsAt(folderOf(), (_handed, child) => child.exits(0));
    await at.sends.begin();
    const { end } = await send(at.sends.spawnFor(ONE, at.signIns.keeper), ONE);
    expect(end).toMatchObject({ code: null, error: expect.stringContaining("no sign-in") });
    expect(at.calls).toEqual([]);
    // One that cannot be read from where it is kept starts nothing either. Why is the log's to
    // say: what a database answers names what was asked of it, and the end is read on a page.
    const fault = new Error("Failed query: select, params: of the row");
    const failing = { ...at.signIns.keeper, open: () => Promise.reject(fault) };
    expect((await send(at.sends.spawnFor(ONE, failing), ONE)).end).toMatchObject({
      code: null,
      error: "the account's sign-in could not be read",
    });
    expect(at.lines.join("\n")).toContain("Failed query");
    expect(at.calls).toEqual([]);
    expect(at.sends.busy(ONE)).toBe(false);
  });

  it("gives its place up where its folder cannot be made, and says nothing of where that is", async () => {
    const dir = folderOf();
    const at = sendsAt(dir, (_handed, child) => child.exits(0), { atOnce: 1, aWorkspace: 1 });
    await at.sends.begin();
    at.signIns.link(ONE);
    const spawn = at.sends.spawnFor(ONE, at.signIns.keeper);
    chmodSync(dir, 0o700);
    rmSync(dir, { recursive: true });
    const { end } = await send(spawn, ONE);
    expect(end).toMatchObject({ code: null, error: "the folder of the call could not be made" });
    expect(at.calls).toEqual([]);
    expect(at.sends.busy(ONE)).toBe(false);
    mkdirSync(dir);
    expect((await send(spawn, ONE)).end.code).toBe(0);
    await at.sends.close();
    expect(inside(dir)).toEqual([]);
  });

  it("says nothing of its sign-in, though its product prints it, as it was handed or as it wrote it anew", async () => {
    const renewed = inventedSignIn(ONE, 2)["auth.json"] ?? "";
    const word = (writing: number): string => `invented-${ONE.personId}-${writing}`;
    const at = sendsAt(folderOf(), (handed, child) => {
      const auth = handed.files["home/.codex/auth.json"] ?? "";
      child.says("before", auth, { of: Buffer.from(`a ${word(1)} b`).toString("base64") });
      writeFileSync(join(handed.home, "auth.json"), renewed);
      void expect
        .poll(() => at.signIns.kept.length)
        .toBe(1)
        .then(() => {
          child.says(renewed, "after");
          // What it wrote last, whose beginning was let go of in the middle of a word.
          child.writes(`\u2026${word(1).slice(4)} and ${"a word ".repeat(40)} ${word(2)}`);
          child.exits(1);
        });
    });
    await at.sends.begin();
    at.signIns.link(ONE);
    const { child, lines } = await send(at.sends.spawnFor(ONE, at.signIns.keeper), ONE);
    expect(lines.at(0)).toBe("before");
    expect(lines.at(-1)).toBe("after");
    const said = [...lines, child.errors()].join("\n");
    expect(said).toContain("[withheld]");
    expect(child.errors()).toContain("a word a word");
    expect(said).not.toMatch(/nted-|${ONE.personId}/);
    expect(said).not.toContain(Buffer.from(word(1)).toString("base64").slice(4, 16));
  });

  it("says nothing of a sign-in written anew in the very line after, nor of one it is to keep no more", async () => {
    const word = (writing: number): string => `invented-${ONE.personId}-${writing}`;
    const at = sendsAt(
      folderOf(),
      (handed, child) => {
        const writes = (writing: number): void =>
          writeFileSync(
            join(handed.home, "auth.json"),
            inventedSignIn(ONE, writing)["auth.json"] ?? "",
          );
        writes(2);
        child.says(`refused: ${word(2)}`);
        void expect
          .poll(() => at.signIns.kept.length)
          .toBe(1)
          .then(async () => {
            // Another is linked meanwhile: what this call's product writes is kept no more.
            at.signIns.link(ONE, 9);
            writes(3);
            child.says(`refused: ${word(3)}`);
            await expect.poll(() => at.lines.join("")).toContain("another stands since");
            writes(4);
            child.says(`refused: ${word(4)}`);
            child.exits(1);
          });
      },
      // No look but those a line asks for.
      { lookEveryMs: 600_000 },
    );
    await at.sends.begin();
    at.signIns.link(ONE);
    const { lines } = await send(at.sends.spawnFor(ONE, at.signIns.keeper), ONE);
    expect(lines).toEqual(Array.from({ length: 3 }, () => "refused: [withheld]"));
    expect(at.signIns.of(ONE)?.files).toEqual(inventedSignIn(ONE, 9));
    // Said once, however often the product writes from then on.
    expect(at.lines.filter((line) => line.includes("another stands since"))).toHaveLength(1);
  });

  it("says nothing of a sign-in written anew on its standard error, though the call is given up and does not end", async () => {
    const word = `invented-${ONE.personId}-2`;
    const under: ReturnType<typeof fakeChild>[] = [];
    const at = sendsAt(
      folderOf(),
      (handed, child) => {
        writeFileSync(join(handed.home, "auth.json"), inventedSignIn(ONE, 2)["auth.json"] ?? "");
        child.writes(`refused: ${word}`);
        under.push(child);
      },
      // No look but those the call's own end asks for.
      { lookEveryMs: 600_000, stays: true },
    );
    await at.sends.begin();
    at.signIns.link(ONE);
    const child = at.sends.spawnFor(ONE, at.signIns.keeper)(
      "/products/command",
      WORDS[ONE.driver],
      {
        cwd: "/",
        env: {},
      },
    );
    child.end();
    await expect.poll(() => under.length).toBe(1);
    expect(child.errors()).not.toContain(word);
    child.kill("SIGKILL");
    await expect.poll(() => child.errors()).toBe("refused: [withheld]");
    under[0]?.exits(null);
    await child.exited;
    await at.sends.close();
    expect(child.errors()).toBe("refused: [withheld]");
  });

  it("asks a product when an account's sign-in ends with that account's own", async () => {
    const at = sendsAt(folderOf(), (_handed, child) => child.exits(0));
    await at.sends.begin();
    const claudes = ACCOUNTS.filter(({ driver }) => driver === "claude-cloud");
    for (const account of claudes) {
      at.signIns.link(account);
      const child = at.sends.spawnFor(account, at.signIns.keeper)(
        "/products/claude",
        ["auth", "status", "--json"],
        { cwd: "/", env: {} },
      );
      await endOf(child);
    }
    expect(at.calls.map((handed) => whoseSignIn(handed, "claude-cloud"))).toEqual(
      claudes.map(({ personId }) => personId),
    );
  });

  it("asks a product of itself once, with nobody signed in", async () => {
    const at = sendsAt(folderOf(), (_handed, child) => {
      child.says("codex-cli 0.180.0");
      child.exits(0);
    });
    await at.sends.begin();
    for (const account of ACCOUNTS) {
      at.signIns.link(account);
    }
    const versions = await Promise.all(
      ACCOUNTS.map((account) =>
        endOf(
          at.sends.spawnFor(account, at.signIns.keeper)(
            `/products/${account.driver}`,
            ["--version"],
            { cwd: "/", env: {} },
          ),
        ),
      ),
    );
    expect(versions.map(({ lines, end }) => [lines, end.code])).toEqual(
      ACCOUNTS.map(() => [["codex-cli 0.180.0"], 0]),
    );
    expect(at.calls).toHaveLength(2);
    expect(at.signIns.opened).toEqual([]);
    expect(JSON.stringify(at.calls)).not.toContain("invented");
  });
});

describe("a message whose call waits for its place", () => {
  const SESSION = "cse_01ABCDEFGHJKLMNPQRSTUVW2";
  const WAITS: SendAccount = { personId: "ada-3", workspace: "north", driver: "claude-cloud" };
  const FIFTH: SendAccount = { ...WAITS, driver: "codex-cloud" };

  /** The product's own driver of an account, over the calls, beside a turn that holds the workspace's one place until `frees`. */
  async function behindATurn(of: SendAccount, timing: Readonly<Record<string, number>>) {
    const at = sendsAt(
      folderOf(),
      (handed, child) => {
        // The turn is ended by the test; the message that waits is taken as its product takes one.
        if (whoseSignIn(handed, of.driver) !== of.personId) {
          return;
        }
        if (of.driver === "claude-cloud") {
          child.says({ ok: true, session_id: SESSION });
        } else {
          child.says(
            { type: "thread.started", thread_id: "th_invented" },
            { type: "turn.started" },
          );
          child.says({ type: "turn.completed", usage: { input_tokens: 1, output_tokens: 1 } });
        }
        child.exits(0);
      },
      { aWorkspace: 1 },
    );
    await at.sends.begin();
    at.signIns.link(ONE);
    at.signIns.link(of);
    const turn = at.sends.spawnFor(ONE, at.signIns.keeper)("/products/command", WORDS[ONE.driver], {
      cwd: "/",
      env: {},
    });
    const ended = endOf(turn);
    await expect.poll(() => at.calls.length).toBe(1);
    const make = of.driver === "claude-cloud" ? createClaudeCloudDriver : createCodexCloudDriver;
    const driver = make({
      spawn: at.sends.spawnFor(of, at.signIns.keeper),
      cwd: "/",
      scratch: at.sends.scratch,
      cloud: {
        session: of.driver === "claude-cloud" ? SESSION : undefined,
        environment: "reviews",
      },
      timing: { reportMs: [600_000, 600_000], ...timing },
    });
    const session = driver.start({
      cwd: "/",
      env: {},
      model: null,
      effort: null,
      resume: undefined,
    });
    const events: { readonly type: string }[] = [];
    void (async () => {
      for await (const event of session.events) {
        events.push(event);
      }
    })();
    await session.send({ text: "Go on.", images: [], priority: "next" });
    return {
      ...at,
      driver,
      session,
      said: () => events.map(({ type }) => type),
      frees: async () => {
        turn.kill("SIGTERM");
        await ended;
      },
    };
  }
  /** Longer than the times the calls below are given. */
  const longer = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 300));

  it.each([
    [WAITS, { callMs: 60 }],
    [FIFTH, { openMs: 60 }],
  ] as const)("is handed over once there is one, however long that was: %j", async (of, timing) => {
    const at = await behindATurn(of, timing);
    await longer();
    expect(at.calls).toHaveLength(1);
    // In no doubt, and its product refused nothing: it was not asked.
    expect(at.said()).not.toContain("outcome_unknown");
    expect(at.said()).not.toContain("cannot_go_on");
    await at.frees();
    await expect.poll(at.said).toContain("taken");
    expect(at.said()).not.toContain("outcome_unknown");
    expect(at.calls).toHaveLength(2);
    await at.session.stop();
    await at.sends.close();
  });

  it("has nothing of its account's before it but what is still wanted: a question of the sign-in's end that is let go of leaves the line", async () => {
    const at = await behindATurn(WAITS, {});
    const letGo = new AbortController();
    const asked = at.driver.signIn?.ends?.({}, letGo.signal);
    await longer();
    letGo.abort();
    expect(await asked).toBe("unasked");
    await at.frees();
    await expect.poll(at.said).toContain("taken");
    // The account's next call comes behind the message, and the question was none.
    const next = at.sends.spawnFor(WAITS, at.signIns.keeper);
    await endOf(next("/products/claude", ["auth", "status", "--json"], { cwd: "/", env: {} }));
    expect(at.calls).toHaveLength(3);
    await at.session.stop();
    await at.sends.close();
  });

  it("is said to wait since it asked for its place, once that is longer than a moment, and to wait no more however it ended", async () => {
    const at = sendsAt(folderOf(), () => undefined, { aWorkspace: 1, waitSaidAfterMs: 40 });
    await at.sends.begin();
    at.signIns.link(ONE);
    at.signIns.link(WAITS);
    const said: (Date | undefined)[] = [];
    const turn = (since: Date | undefined): void => void said.push(since);
    const begun = (of: SendAccount, words: readonly string[] = WORDS[of.driver]) =>
      at.sends.spawnFor(of, at.signIns.keeper, { turn })("/products/command", words, {
        cwd: "/",
        env: {},
      });
    // One that has its place at once is no wait.
    const first = begun(ONE);
    const firstOver = endOf(first);
    await expect.poll(() => at.calls.length).toBe(1);
    await longer();
    expect(said).toEqual([]);

    const from = Date.now();
    const second = begun(WAITS);
    const secondOver = endOf(second);
    await expect.poll(() => said.length).toBe(1);
    expect(said[0]?.getTime()).toBeGreaterThanOrEqual(from - 5);
    expect(said[0]?.getTime()).toBeLessThan(from + 40);
    first.kill("SIGTERM");
    await firstOver;
    await expect.poll(() => at.calls.length).toBe(2);
    expect(said).toEqual([expect.any(Date), undefined]);

    // Given up while it waited, it waits no more; and a question of the sign-in's end is nobody's message.
    const third = begun(ONE);
    const thirdOver = endOf(third);
    await expect.poll(() => said.length).toBe(3);
    third.kill("SIGTERM");
    await thirdOver;
    expect(said).toHaveLength(4);
    expect(said[3]).toBeUndefined();
    const asks = begun({ ...ONE, driver: "claude-cloud" }, ["auth", "status", "--json"]);
    const asked = endOf(asks);
    await longer();
    expect(said).toHaveLength(4);
    asks.kill("SIGTERM");
    second.kill("SIGTERM");
    await Promise.all([asked, secondOver]);
    await at.sends.close();
  });

  it.each([WAITS, FIFTH])(
    "was sent to nobody where its session is stopped before: %j",
    async (of) => {
      const at = await behindATurn(of, {});
      await longer();
      await at.session.stop();
      expect(at.calls).toHaveLength(1);
      expect(at.said()).not.toContain("outcome_unknown");
      expect(at.said()).not.toContain("taken");
      await at.frees();
      await at.sends.close();
      expect(at.calls).toHaveLength(1);
    },
  );
});

describe("a sign-in a product writes anew", () => {
  const renews = (writing: number, of: SendAccount) => (handed: Handed) => {
    const [[name, text]] = Object.entries(inventedSignIn(of, writing)) as [[string, string]];
    writeFileSync(join(handed.home, name), text);
  };

  it("is kept while the call goes on, and the next call is handed it", async () => {
    let calls = 0;
    const at = sendsAt(folderOf(), (handed, child) => {
      calls += 1;
      if (calls === 1) {
        renews(2, ONE)(handed);
        // Kept before the call ends: a process that is cut here has lost nothing.
        void expect
          .poll(() => at.signIns.kept.length)
          .toBe(1)
          .then(() => child.exits(0));
      } else {
        child.exits(0);
      }
    });
    await at.sends.begin();
    at.signIns.link(ONE);
    const spawn = at.sends.spawnFor(ONE, at.signIns.keeper);
    // The second waits for the first, whose sign-in it would else be handed as it was before.
    await Promise.all([send(spawn, ONE, "one"), send(spawn, ONE, "two")]);
    expect(at.calls[1]?.files["home/.codex/auth.json"]).toBe(inventedSignIn(ONE, 2)["auth.json"]);
    expect(at.signIns.of(ONE)).toEqual({
      version: 2,
      files: { "auth.json": inventedSignIn(ONE, 2)["auth.json"] },
    });
  });

  it("is not kept over one that was linked meanwhile, nor where it reads as no sign-in", async () => {
    const at = sendsAt(folderOf(), (handed, child) => {
      at.signIns.link(ONE, 9);
      renews(2, ONE)(handed);
      child.exits(0);
    });
    await at.sends.begin();
    at.signIns.link(ONE);
    await send(at.sends.spawnFor(ONE, at.signIns.keeper), ONE);
    expect(at.signIns.kept).toEqual([]);
    expect(at.signIns.of(ONE)?.files).toEqual(inventedSignIn(ONE, 9));

    const half = sendsAt(folderOf(), (handed, child) => {
      writeFileSync(join(handed.home, "auth.json"), '{"tokens":');
      child.exits(0);
    });
    await half.sends.begin();
    half.signIns.link(ONE);
    await send(half.sends.spawnFor(ONE, half.signIns.keeper), ONE);
    expect(half.signIns.kept).toEqual([]);
  });

  it("is none where the product emptied the file, or left another thing there: the one before stands", async () => {
    const left = [
      "{}",
      "null",
      "[]",
      '{"OPENAI_API_KEY":"a key"}',
      '{"tokens":{"access_token":"a"}}',
    ];
    const at = sendsAt(folderOf(), (handed, child) => {
      writeFileSync(join(handed.home, "auth.json"), left.shift() ?? "");
      child.exits(0);
    });
    await at.sends.begin();
    at.signIns.link(ONE);
    while (left.length > 0) {
      await send(at.sends.spawnFor(ONE, at.signIns.keeper), ONE);
    }
    expect(at.signIns.kept).toEqual([]);
    expect(at.signIns.of(ONE)?.files).toEqual(inventedSignIn(ONE));
  });

  it("is kept though the process is cut after a second one, each over the one before it", async () => {
    const dir = folderOf();
    const at = sendsAt(
      dir,
      (handed) => {
        renews(2, ONE)(handed);
        void expect
          .poll(() => at.signIns.kept.length)
          .toBe(1)
          .then(() => renews(3, ONE)(handed));
      },
      { lookEveryMs: 5 },
    );
    await at.sends.begin();
    at.signIns.link(ONE);
    // Kept once, and then away: what the product writes after is in the folder alone.
    const keeper = {
      open: at.signIns.keeper.open,
      renewed: (...as: Parameters<typeof at.signIns.keeper.renewed>) =>
        at.signIns.kept.length === 0
          ? at.signIns.keeper.renewed(...as)
          : Promise.reject(new Error("away")),
    };
    void send(at.sends.spawnFor(ONE, keeper), ONE);
    await expect.poll(() => at.lines.join("")).toContain("a sign-in could not be kept");
    // The process is gone with the call under way: another begins over the same folder.
    const next = sendsAt(dir, () => undefined);
    await next.sends.begin();
    await next.sends.recover("north", at.signIns.keeper);
    expect(at.signIns.of(ONE)).toEqual({ version: 3, files: inventedSignIn(ONE, 3) });
    at.sends.cut();
    await at.sends.close();
  });

  it("is kept before the call is said to be over, so that what is said of it then is said of that one", async () => {
    const at = sendsAt(
      folderOf(),
      (handed, child) => {
        renews(2, ONE)(handed);
        child.exits(1);
      },
      { lookEveryMs: 60_000 },
    );
    await at.sends.begin();
    at.signIns.link(ONE);
    const slow = {
      ...at.signIns.keeper,
      renewed: async (...as: Parameters<typeof at.signIns.keeper.renewed>) => {
        await new Promise((resolve) => setTimeout(resolve, 50));
        return at.signIns.keeper.renewed(...as);
      },
    };
    await send(at.sends.spawnFor(ONE, slow), ONE);
    expect(at.signIns.kept).toHaveLength(1);
  });

  it("is not lost where it cannot be kept as the call ends: the next call is handed it, or the next look keeps it", async () => {
    const dir = folderOf();
    let away = false;
    const at = sendsAt(
      dir,
      (handed, child) => {
        if (at.calls.length === 1 || at.calls.length === 3) {
          renews(at.calls.length + 1, ONE)(handed);
          away = true;
        }
        child.exits(0);
      },
      { lookEveryMs: 60_000 },
    );
    await at.sends.begin();
    at.signIns.link(ONE);
    const keeper = {
      open: (account: SendAccount) =>
        away ? Promise.reject(new Error("away")) : at.signIns.keeper.open(account),
      renewed: (...as: Parameters<typeof at.signIns.keeper.renewed>) =>
        away ? Promise.reject(new Error("away")) : at.signIns.keeper.renewed(...as),
    };
    const spawn = at.sends.spawnFor(ONE, keeper);
    await send(spawn, ONE);
    expect(at.signIns.of(ONE)?.files).toEqual(inventedSignIn(ONE, 1));
    expect(inside(dir)).toHaveLength(1);
    // Where it is kept is away still: nothing is started with the one before.
    expect((await send(spawn, ONE)).end.error).toBe("the account's sign-in could not be read");
    expect(inside(dir)).toHaveLength(1);
    away = false;
    await send(spawn, ONE);
    expect(at.calls[1]?.files["home/.codex/auth.json"]).toBe(inventedSignIn(ONE, 2)["auth.json"]);
    await expect.poll(() => inside(dir), { timeout: 20_000 }).toEqual([]);
    // Or it is kept at the next look at the workspace, whether another call comes or not.
    await send(spawn, ONE);
    expect(inside(dir)).toHaveLength(1);
    // It holds back nobody else's call meanwhile, though what it left cannot be kept now.
    const [, TWO] = ACCOUNTS as readonly [SendAccount, SendAccount];
    at.signIns.link(TWO);
    const beside = { ...keeper, open: at.signIns.keeper.open };
    expect((await send(at.sends.spawnFor(TWO, beside), TWO)).end.error).toBeUndefined();
    await expect.poll(() => inside(dir), { timeout: 20_000 }).toHaveLength(1);
    await expect(at.sends.recover("north", keeper)).rejects.toThrow("away");
    await at.sends.forget((workspace) => workspace === "north");
    expect(inside(dir)).toHaveLength(1);
    away = false;
    await at.sends.recover("north", keeper);
    expect(at.signIns.of(ONE)?.files).toEqual(inventedSignIn(ONE, 4));
    expect(inside(dir)).toEqual([]);
  });

  it("is kept by its own workspace alone where the account of another has the same id", async () => {
    const dir = folderOf();
    const there: SendAccount = { ...ONE, workspace: "south" };
    const at = sendsAt(
      dir,
      (handed, child) => {
        if (at.calls.length === 1) {
          renews(2, ONE)(handed);
        }
        child.exits(0);
      },
      { lookEveryMs: 60_000 },
    );
    await at.sends.begin();
    at.signIns.link(ONE);
    at.signIns.link(there, 7);
    const { open } = at.signIns.keeper;
    const away = { open, renewed: () => Promise.reject(new Error("away")) };
    await send(at.sends.spawnFor(ONE, away), ONE);
    expect(inside(dir)).toHaveLength(1);
    // The other's keeper writes to the other's database: what it is asked to keep would be the
    // sign-in of its own account from now on.
    const asked: SendAccount[] = [];
    const theirs = {
      open,
      renewed: async (account: SendAccount) => {
        asked.push(account);
        return undefined;
      },
    };
    expect((await send(at.sends.spawnFor(there, theirs), there)).end.code).toBe(0);
    expect(asked).toEqual([]);
    expect(at.calls[1]?.files["home/.codex/auth.json"]).toBe(inventedSignIn(ONE, 7)["auth.json"]);
    await at.sends.recover("south", theirs);
    expect(asked).toEqual([]);
    await at.sends.recover("north", at.signIns.keeper);
    expect(at.signIns.of(ONE)?.files).toEqual(inventedSignIn(ONE, 2));
    // The other's call is over before its own folder is away.
    await expect.poll(() => inside(dir)).toEqual([]);
  });
});

describe("a process that was cut", () => {
  it("leaves a folder the next takes a new sign-in from, once, and removes", async () => {
    const dir = folderOf();
    const left = (name: string, whose: unknown, auth: string) => {
      mkdirSync(join(dir, name, "home", ".codex"), { recursive: true });
      writeFileSync(join(dir, name, "whose.json"), JSON.stringify(whose));
      writeFileSync(join(dir, name, "home", ".codex", "auth.json"), auth);
    };
    const [, , SOUTH] = ACCOUNTS as readonly [SendAccount, SendAccount, SendAccount];
    const renewed = (of: SendAccount) => inventedSignIn(of, 2)["auth.json"] ?? "";
    left("a", { ...ONE, version: 1 }, renewed(ONE));
    left("b", { ...SOUTH, version: 1 }, renewed(SOUTH));
    left("c", { nothing: true }, renewed(ONE));
    writeFileSync(join(dir, "a-file"), "of nobody's");
    const at = sendsAt(dir, (_handed, child) => child.exits(0));
    at.signIns.link(ONE);
    at.signIns.link(SOUTH);
    await at.sends.begin();
    await at.sends.recover("north", at.signIns.keeper);
    expect(at.signIns.of(ONE)?.files["auth.json"]).toBe(renewed(ONE));
    expect(at.signIns.of(SOUTH)?.version).toBe(1);
    await at.sends.recover("north", at.signIns.keeper);
    expect(at.signIns.kept).toHaveLength(1);
    // A workspace nobody looks after any more: its folder goes all the same.
    await at.sends.forget((workspace) => workspace === "south");
    expect(inside(dir)).toEqual(["b"]);
    await at.sends.forget(() => false);
    expect(inside(dir)).toEqual([]);
  });

  it("lets go of every call at once where it lost the lock, and starts none after its end", async () => {
    const dir = folderOf();
    const at = sendsAt(dir, () => undefined);
    await at.sends.begin();
    for (const account of ACCOUNTS) {
      at.signIns.link(account);
    }
    const under = ACCOUNTS.map((account) =>
      send(at.sends.spawnFor(account, at.signIns.keeper), account),
    );
    await expect.poll(() => at.calls.length).toBe(4);
    at.sends.cut();
    expect((await Promise.all(under)).map(({ end }) => end.signal)).toEqual(
      ACCOUNTS.map(() => "SIGKILL"),
    );
    await at.sends.close();
    expect(inside(dir)).toEqual([]);
    const { end } = await send(at.sends.spawnFor(ONE, at.signIns.keeper), ONE);
    expect(end.error).toBeDefined();
    expect(at.calls).toHaveLength(4);
  });
});
