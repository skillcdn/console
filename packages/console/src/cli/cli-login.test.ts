import { describe, expect, it } from "vitest";
import { type CliIo, EXIT, runCli } from "./cli.js";
import { type CredentialStore, type Credentials, CredentialsError } from "./credentials.js";
import type { DirectoryStore } from "./directory.js";
import {
  COMMAND_SESSION,
  CONNECTION,
  DECISION,
  ME,
  PERSON,
  PROJECT,
  TASK,
  TOKEN,
  WHEN,
} from "./testing/board.js";
import {
  type Answer,
  fakeConsole,
  harness,
  IN,
  MISSING,
  memoryDirectory,
  memoryStore,
  ORIGIN,
  one,
  SIGNED_IN,
} from "./testing/cli.js";

// Signing in and out: the page a person approves at, the token kept, and which console a command works with.

describe("the console command", () => {
  it("signs in: keeps the console and the token once the console knows the token", async () => {
    const { fetch, calls } = fakeConsole({ "GET /api/v1/me": { body: ME } });
    const memory = memoryStore();
    const h = harness({
      fetch,
      store: memory.store,
      readStdin: async () => "cns_t_new\n",
    });
    expect(await runCli(["login", "--url", "https://console.test/", "--token-stdin"], h.io)).toBe(
      EXIT.ok,
    );
    expect(h.out()).toContain("Signed in to Acme at https://console.test as alice (member)");
    expect(h.out()).toContain("the default console here");
    expect(memory.kept()).toEqual({
      default: ORIGIN,
      logins: [
        {
          url: ORIGIN,
          account: "alice",
          token: "cns_t_new",
          agent: undefined,
          since: "1970-01-01T00:00:00.000Z",
        },
      ],
    });
    expect(new Headers(calls[0]?.init?.headers).get("authorization")).toBe("Bearer cns_t_new");
    expect(calls[0]?.init?.credentials).toBe("omit");

    const refused = fakeConsole({ "GET /api/v1/me": { body: { ...ME, person: null } } });
    const empty = memoryStore();
    const r = harness({
      fetch: refused.fetch,
      store: empty.store,
      readStdin: async () => "cns_t_nothing\n",
    });
    expect(await runCli(["login", "--url", "https://console.test", "--token-stdin"], r.io)).toBe(
      EXIT.failed,
    );
    expect(r.err()).toContain("does not know this token");
    expect(empty.kept()).toBeUndefined();

    const path = harness({ fetch, store: memoryStore().store });
    expect(await runCli(["login", "--url", "https://console.test/board"], path.io)).toBe(
      EXIT.usage,
    );
    expect(path.err()).toContain("Not an origin");
  });

  it("connects with a code a person approves, and keeps the token it is then handed, never shown", async () => {
    const { fetch, calls } = fakeConsole({
      "POST /api/v1/connect": { status: 201, body: CONNECTION },
      "POST /api/v1/connect/claim": [
        { status: 202, body: { status: "pending", expiresAt: WHEN } },
        { body: { status: "connected", token: TOKEN, secret: "cns_t_handed" } },
      ],
      "GET /api/v1/me": { body: ME },
    });
    const memory = memoryStore();
    const h = harness({ fetch, store: memory.store, hostname: "laptop" });
    expect(await runCli(["login", "--url", ORIGIN, "--agent", "Claude Code"], h.io)).toBe(EXIT.ok);
    expect(calls[0]?.body).toEqual({ agent: "Claude Code on laptop" });
    expect(h.out()).toContain("https://console.test/connect/ABCD-EFGH");
    expect(h.out()).toContain("code ABCD-EFGH");
    expect(h.out()).toContain('Connected as "Claude Code on laptop" to Acme');
    // The end of the wait is printed as every moment is: as the API gave it while no login at
    // this console has kept the workspace's time zone.
    expect(h.out()).toContain(`\nWaiting for that, until ${WHEN}.\n`);
    // Where the machine says its own time zone, a first sign-in's wait is printed in it: the
    // agent relays that moment to a person, who was handed a raw instant in UTC.
    const local = harness({
      fetch: fakeConsole({
        "POST /api/v1/connect": { status: 201, body: CONNECTION },
        "POST /api/v1/connect/claim": {
          body: { status: "connected", token: TOKEN, secret: "cns_t_handed" },
        },
        "GET /api/v1/me": { body: ME },
      }).fetch,
      store: memoryStore().store,
      hostname: "laptop",
      timeZone: "Asia/Seoul",
    });
    expect(await runCli(["login", "--url", ORIGIN], local.io)).toBe(EXIT.ok);
    expect(local.out()).toContain("\nWaiting for that, until 2026-10-09T19:00:00+09:00.\n");
    // Last, what holds where, and no next step: a folder that is no checkout of a project's
    // repository, a desk say, was bound to a project because the line said to do so next.
    expect(
      h
        .out()
        .endsWith(
          "The token is kept in /home/alice/.config/skillcdn-console/credentials.json.\nOnly a project's checkout is bound to it: console use <key> (console projects lists them).\n",
        ),
    ).toBe(true);
    expect(h.out()).not.toContain("Next,");
    expect(
      "Only a project's checkout is bound to it: console use <key> (console projects lists them)."
        .length,
    ).toBeLessThanOrEqual(
      "Next, say which project this directory works in: console use <key> (console projects lists them)."
        .length,
    );
    // Signed in again where a login kept the workspace's time zone: the wait ends in it.
    const zoned = memoryStore({
      default: ORIGIN,
      logins: [
        {
          url: ORIGIN,
          account: "alice",
          token: "cns_t_before",
          agent: undefined,
          since: undefined,
          timeZone: "Asia/Seoul",
        },
      ],
    });
    const second = harness({
      fetch: fakeConsole({
        "POST /api/v1/connect": { status: 201, body: CONNECTION },
        "POST /api/v1/connect/claim": {
          body: { status: "connected", token: TOKEN, secret: "cns_t_handed" },
        },
        "GET /api/v1/me": { body: ME },
        // The token of the login before is given back.
        "DELETE /api/v1/me/token": { status: 204 },
      }).fetch,
      store: zoned.store,
      hostname: "laptop",
    });
    expect(await runCli(["login", "--url", ORIGIN], second.io)).toBe(EXIT.ok);
    expect(second.out()).toContain("\nWaiting for that, until 2026-10-09T19:00:00+09:00.\n");
    expect(memory.kept()?.logins).toEqual([
      {
        url: ORIGIN,
        account: "alice",
        token: "cns_t_handed",
        agent: "Claude Code on laptop",
        since: "1970-01-01T00:00:00.000Z",
      },
    ]);
    expect(
      calls.filter((call) => call.key === "POST /api/v1/connect/claim").map((call) => call.body),
    ).toEqual([{ secret: "cns_c_secret" }, { secret: "cns_c_secret" }]);
    expect(h.out()).not.toContain("cns_");
    expect(h.err()).not.toContain("cns_");

    const late = fakeConsole({
      "POST /api/v1/connect": { status: 201, body: CONNECTION },
      "POST /api/v1/connect/claim": {
        status: 404,
        body: { error: { code: "connect.not_found", message: "Gone." } },
      },
    });
    const l = harness({ fetch: late.fetch });
    expect(await runCli(["login", "--url", ORIGIN], l.io)).toBe(EXIT.failed);
    expect(l.err()).toContain("not approved in time");
    // Named by default after the agent the command runs under, where the environment says so.
    expect(late.calls[0]?.body).toEqual({ agent: "An agent" });
    for (const [env, agent] of [
      [{ CLAUDECODE: "1" }, "Claude Code on laptop"],
      [{ CODEX_SANDBOX: "seatbelt" }, "Codex on laptop"],
    ] as const) {
      const u = harness({ fetch: late.fetch, env, hostname: "laptop" });
      expect(await runCli(["login", "--url", ORIGIN], u.io)).toBe(EXIT.failed);
      expect(late.calls.at(-2)?.body).toEqual({ agent });
    }
  });

  describe("login where no terminal shows its words (ADR-0129)", () => {
    // A machine whose clock moves as the command sleeps: the code lasts ten minutes from now.
    const START = Date.parse("2026-10-09T09:50:00.000Z");
    const WHEN_MS = Date.parse(WHEN);
    function clock() {
      let now = START;
      return {
        now: () => now,
        sleep: async (ms: number) => {
          now += ms;
        },
        pass: (ms: number) => {
          now += ms;
        },
      };
    }
    const PENDING = {
      url: ORIGIN,
      secret: "cns_c_secret",
      code: "ABCD-EFGH",
      page: "https://console.test/connect/ABCD-EFGH",
      expiresAt: WHEN,
      interval: 1,
    };
    const CONNECTED = { body: { status: "connected", token: TOKEN, secret: "cns_t_handed" } };
    const WAITS = { status: 202, body: { status: "pending", expiresAt: WHEN } };
    const GONE = { status: 404, body: { error: { code: "connect.not_found", message: "Gone." } } };
    const claims = (calls: readonly { key: string }[]): number =>
      calls.filter((call) => call.key === "POST /api/v1/connect/claim").length;
    const begun = (calls: readonly { key: string }[]): number =>
      calls.filter((call) => call.key === "POST /api/v1/connect").length;

    it("the first call says the address and the code and ends at once; the next waits for the approval and keeps the token", async () => {
      const { fetch, calls } = fakeConsole({
        "POST /api/v1/connect": { status: 201, body: CONNECTION },
        "POST /api/v1/connect/claim": CONNECTED,
        "GET /api/v1/me": { body: ME },
      });
      const memory = memoryStore();
      const time = clock();
      const first = harness({
        fetch,
        store: memory.store,
        hostname: "laptop",
        terminal: false,
        ...time,
      });
      expect(await runCli(["login", "--url", ORIGIN, "--agent", "Claude Code"], first.io)).toBe(
        EXIT.ok,
      );
      // Everything a person needs, in what the host shows when the command ends: now. The
      // telling is a sentence of its own and comes before the command, since an agent that read
      // the two in one sentence ran the command first and told its person after; and the wait
      // of the next call is said apart from the code's end, which an agent took for the wait.
      expect(first.out()).toBe(
        "To connect this agent, a person opens https://console.test/connect/ABCD-EFGH signed in, checks that the page shows the code ABCD-EFGH, names the agent and approves.\n" +
          "Tell the person that address and that code now, in a message of its own, before you run the command again.\n" +
          `Then run console login --url https://console.test again: it waits for the approval up to 90 seconds a call, and the code lasts until ${WHEN}.\n`,
      );
      // Nothing was waited for, and nothing claimed.
      expect(claims(calls)).toBe(0);
      expect(time.now()).toBe(START);
      // The connection rests with the credentials, its secret never printed.
      expect(memory.kept()).toEqual({ default: undefined, logins: [], pending: [PENDING] });
      expect(first.out() + first.err()).not.toContain("cns_");

      // The next call begins no connection: it claims the one kept, at once.
      const second = harness({
        fetch,
        store: memory.store,
        hostname: "laptop",
        terminal: false,
        ...time,
      });
      expect(await runCli(["login", "--url", ORIGIN], second.io)).toBe(EXIT.ok);
      expect(begun(calls)).toBe(1);
      expect(claims(calls)).toBe(1);
      expect(time.now()).toBe(START);
      // Where the token is kept is said without the file's path: under an agent the path would
      // be handed to the one reader that must never open that file.
      expect(second.out()).toBe(
        'Connected as "Claude Code on laptop" to Acme at https://console.test as alice (member), the default console here. The token is kept on this machine by the command, and never shown.\n' +
          "Only a project's checkout is bound to it: console use <key> (console projects lists them).\n",
      );
      expect(memory.kept()).toEqual({
        default: ORIGIN,
        logins: [
          {
            url: ORIGIN,
            account: "alice",
            token: "cns_t_handed",
            agent: "Claude Code on laptop",
            since: new Date(START).toISOString(),
          },
        ],
      });
      expect(memory.kept()?.pending).toBeUndefined();
      expect(second.out() + second.err()).not.toContain("cns_");
    });

    it("a call that goes on waits ninety seconds at most, says the code again and how to wait on, and ends with the code of a wait", async () => {
      const { fetch, calls } = fakeConsole({ "POST /api/v1/connect/claim": WAITS });
      const memory = memoryStore({ default: undefined, logins: [], pending: [PENDING] });
      const time = clock();
      const h = harness({ fetch, store: memory.store, terminal: false, ...time });
      expect(await runCli(["login", "--url", ORIGIN], h.io)).toBe(EXIT.waiting);
      // Claimed at once, then after each breath the console asked for, within ninety seconds.
      expect(time.now() - START).toBe(90_000);
      expect(claims(calls)).toBe(91);
      expect(begun(calls)).toBe(0);
      expect(h.out()).toBe(
        "Not approved yet. To connect this agent, a person opens https://console.test/connect/ABCD-EFGH signed in, checks that the page shows the code ABCD-EFGH, names the agent and approves.\n" +
          `Keep waiting with: console login --url https://console.test, as often as needed until ${WHEN}.\n`,
      );
      // The connection is kept for the call after this one, and --wait says another wait.
      expect(memory.kept()?.pending).toEqual([PENDING]);
      const short = harness({ fetch, store: memory.store, terminal: false, ...time });
      const before = time.now();
      expect(await runCli(["login", "--url", ORIGIN, "--wait", "5"], short.io)).toBe(EXIT.waiting);
      expect(time.now() - before).toBe(5_000);
      // No wait at all: the connection is claimed once.
      const none = harness({ fetch, store: memory.store, terminal: false, ...time });
      const then = claims(calls);
      expect(await runCli(["login", "--url", ORIGIN, "--wait", "0"], none.io)).toBe(EXIT.waiting);
      expect(claims(calls)).toBe(then + 1);
      // A wait that is no number of seconds is refused before anything is asked of the console.
      const bad = harness({ fetch, store: memory.store, terminal: false, ...time });
      expect(await runCli(["login", "--url", ORIGIN, "--wait", "soon"], bad.io)).toBe(EXIT.usage);
      expect(claims(calls)).toBe(then + 1);
      // A wait never outlasts the code: the last claim is made while it lasts.
      time.pass(WHEN_MS - time.now() - 3_000);
      const late = harness({ fetch, store: memory.store, terminal: false, ...time });
      expect(await runCli(["login", "--url", ORIGIN], late.io)).toBe(EXIT.waiting);
      expect(time.now()).toBeLessThanOrEqual(WHEN_MS);
    });

    it("forgets a connection whose code ran out, or that the console no longer knows, says so and begins a new one", async () => {
      const next = { ...CONNECTION, code: "WXYZ-1234", url: `${ORIGIN}/connect/WXYZ-1234` };
      const ranOut = fakeConsole({ "POST /api/v1/connect": { status: 201, body: next } });
      const memory = memoryStore({ default: undefined, logins: [], pending: [PENDING] });
      const time = clock();
      time.pass(11 * 60_000);
      const h = harness({ fetch: ranOut.fetch, store: memory.store, terminal: false, ...time });
      expect(await runCli(["login", "--url", ORIGIN], h.io)).toBe(EXIT.ok);
      // The code that ran out is never claimed with: the console is asked for a new one.
      expect(claims(ranOut.calls)).toBe(0);
      expect(h.out()).toContain(
        "The code ABCD-EFGH ran out before a person approved it. A new one:\nTo connect this agent, a person opens https://console.test/connect/WXYZ-1234 signed in",
      );
      expect(memory.kept()?.pending).toEqual([
        { ...PENDING, code: "WXYZ-1234", page: `${ORIGIN}/connect/WXYZ-1234` },
      ]);

      // One the console no longer knows: a person said it was not theirs, or it ran out there.
      const refused = fakeConsole({
        "POST /api/v1/connect": { status: 201, body: next },
        "POST /api/v1/connect/claim": GONE,
      });
      const kept = memoryStore({ ...one(ORIGIN, "cns_t_before"), pending: [PENDING] });
      const r = harness({ fetch: refused.fetch, store: kept.store, terminal: false, ...clock() });
      expect(await runCli(["login", "--url", ORIGIN], r.io)).toBe(EXIT.ok);
      expect(r.out()).toContain(
        "The code ABCD-EFGH is good no longer: it ran out, or a person said the connection was not theirs. A new one:\nTo connect this agent, a person opens https://console.test/connect/WXYZ-1234 signed in",
      );
      expect(kept.kept()?.pending).toEqual([
        { ...PENDING, code: "WXYZ-1234", page: `${ORIGIN}/connect/WXYZ-1234` },
      ]);
      // The login that was there is as it was.
      expect(kept.kept()?.logins).toEqual(one(ORIGIN, "cns_t_before").logins);
      expect(r.out() + r.err()).not.toContain("cns_");

      // A call that asks to be the account itself does not go on with an agent's connection.
      const other = fakeConsole({ "POST /api/v1/connect": { status: 201, body: next } });
      const mixed = memoryStore({ default: undefined, logins: [], pending: [PENDING] });
      const m = harness({ fetch: other.fetch, store: mixed.store, terminal: false, ...clock() });
      expect(await runCli(["login", "--url", ORIGIN, "--self"], m.io)).toBe(EXIT.ok);
      expect(other.calls[0]?.body).toEqual({ agent: "An agent", as: "self" });
      expect(m.out()).toContain(
        "Have that done now, before you run the command again.\nThen run console login --url https://console.test --self again: it waits for the approval up to 90 seconds a call, and the code lasts until ",
      );
      expect(mixed.kept()?.pending).toEqual([
        { ...PENDING, code: "WXYZ-1234", page: `${ORIGIN}/connect/WXYZ-1234`, self: true },
      ]);
    });

    it("at a terminal it waits in the one call as before and keeps nothing; a wait said there is kept to go on with", async () => {
      const { fetch, calls } = fakeConsole({
        "POST /api/v1/connect": { status: 201, body: CONNECTION },
        "POST /api/v1/connect/claim": WAITS,
      });
      const memory = memoryStore();
      const time = clock();
      const h = harness({ fetch, store: memory.store, terminal: true, ...time });
      expect(await runCli(["login", "--url", ORIGIN, "--wait", "3"], h.io)).toBe(EXIT.waiting);
      expect(h.out()).toContain(`\nWaiting for that, until ${WHEN}.\n`);
      expect(h.out()).toContain("Keep waiting with: console login --url https://console.test,");
      expect(claims(calls)).toBe(3);
      expect(memory.kept()?.pending).toEqual([PENDING]);
      // A person who then runs it at the terminal is shown the same code, and waits for it.
      const again = fakeConsole({
        "POST /api/v1/connect/claim": [WAITS, CONNECTED],
        "GET /api/v1/me": { body: ME },
      });
      const a = harness({ fetch: again.fetch, store: memory.store, terminal: true, ...time });
      expect(await runCli(["login", "--url", ORIGIN, "--default"], a.io)).toBe(EXIT.ok);
      expect(begun(again.calls)).toBe(0);
      expect(a.out()).toContain("checks that the page shows the code ABCD-EFGH");
      expect(a.out()).toContain(`\nWaiting for that, until ${WHEN}.\n`);
      expect(memory.kept()?.pending).toBeUndefined();
      expect(memory.kept()?.default).toBe(ORIGIN);

      // With no wait said, the secret never leaves the process, whatever becomes of the call.
      const plain = fakeConsole({
        "POST /api/v1/connect": { status: 201, body: CONNECTION },
        "POST /api/v1/connect/claim": GONE,
      });
      const untouched = memoryStore();
      const p = harness({ fetch: plain.fetch, store: untouched.store, terminal: true, ...clock() });
      expect(await runCli(["login", "--url", ORIGIN], p.io)).toBe(EXIT.failed);
      expect(p.err()).toContain("not approved in time");
      expect(untouched.kept()).toBeUndefined();
    });

    it("at a terminal told not to wait, says that the next call waits while the code lasts, as it does there", async () => {
      // Ninety seconds a call is what a call waits where no terminal shows its words; at a
      // terminal the next call waits until the console says how the connection ended.
      const { fetch, calls } = fakeConsole({
        "POST /api/v1/connect": { status: 201, body: CONNECTION },
        "POST /api/v1/connect/claim": [...Array.from({ length: 120 }, () => WAITS), CONNECTED],
        "GET /api/v1/me": { body: ME },
      });
      const memory = memoryStore();
      const time = clock();
      const first = harness({ fetch, store: memory.store, terminal: true, ...time });
      expect(await runCli(["login", "--url", ORIGIN, "--wait", "0"], first.io)).toBe(EXIT.ok);
      expect(first.out()).toContain(
        `\nThen run console login --url https://console.test again: it waits for the approval while the code lasts, until ${WHEN}.\n`,
      );
      expect(first.out()).not.toContain("90 seconds");
      expect(claims(calls)).toBe(0);
      const second = harness({ fetch, store: memory.store, terminal: true, ...time });
      expect(await runCli(["login", "--url", ORIGIN], second.io)).toBe(EXIT.ok);
      expect(claims(calls)).toBe(121);
      expect(time.now() - START).toBe(120_000);
      expect(memory.kept()?.pending).toBeUndefined();
    });

    it("logins says a connection that waits by its code, never its secret, and logout forgets it", async () => {
      const { fetch } = fakeConsole({ "DELETE /api/v1/me/token": { status: 204 } });
      const time = clock();
      const memory = memoryStore({
        ...one(ORIGIN, "cns_t_secret"),
        pending: [
          { ...PENDING, url: "https://other.test", page: "https://other.test/connect/ABCD-EFGH" },
          { ...PENDING, url: "https://old.test", expiresAt: "2026-10-09T09:00:00.000Z" },
        ],
      });
      const listed = harness({ fetch, store: memory.store, ...time });
      expect(await runCli(["logins"], listed.io)).toBe(EXIT.ok);
      expect(listed.out()).toBe(
        "https://console.test  alice  (default)\n" +
          `https://other.test  waits for a person to approve the code ABCD-EFGH, until ${WHEN}: console login --url https://other.test\n`,
      );
      const json = harness({ fetch, store: memory.store, ...time });
      expect(await runCli(["logins", "--json"], json.io)).toBe(EXIT.ok);
      expect(JSON.parse(json.out()).waiting).toEqual([
        { url: "https://other.test", code: "ABCD-EFGH", expiresAt: WHEN, self: false },
      ]);
      expect(listed.out() + json.out()).not.toContain("cns_");

      // Signing out of a console forgets the connection that waited there, and any that ran out.
      const waiting = memoryStore({
        ...one(ORIGIN, "cns_t_secret"),
        pending: [
          PENDING,
          { ...PENDING, url: "https://old.test", expiresAt: "2026-10-09T09:00:00.000Z" },
        ],
      });
      const out = harness({ fetch, store: waiting.store, ...time });
      expect(await runCli(["logout", "--url", ORIGIN], out.io)).toBe(EXIT.ok);
      expect(waiting.kept()).toBeUndefined();
      // With nobody signed in, a connection that waited is forgotten all the same.
      const only = memoryStore({ default: undefined, logins: [], pending: [PENDING] });
      const o = harness({ fetch, store: only.store, ...time });
      expect(await runCli(["logout"], o.io)).toBe(EXIT.ok);
      expect(o.out()).toContain("the connection that waited for a person is forgotten");
      expect(only.kept()).toBeUndefined();
      // A token given by hand at a console ends the connection that waited there.
      const byHand = memoryStore({ default: undefined, logins: [], pending: [PENDING] });
      const t = harness({
        fetch: fakeConsole({ "GET /api/v1/me": { body: ME } }).fetch,
        store: byHand.store,
        readStdin: async () => "cns_t_new\n",
        ...time,
      });
      expect(await runCli(["login", "--url", ORIGIN, "--token-stdin"], t.io)).toBe(EXIT.ok);
      expect(byHand.kept()?.pending).toBeUndefined();
    });

    it("logout forgets the connection that waits at a console nobody is signed in to, and what is kept anew carries none whose code ran out", async () => {
      const OTHER = "https://other.test";
      const there = { ...PENDING, url: OTHER, page: `${OTHER}/connect/ABCD-EFGH` };
      const { fetch, calls } = fakeConsole({
        "GET /api/v1/me": {
          body: { ...ME, workspace: { ...ME.workspace, timeZone: "Asia/Seoul" } },
        },
      });
      const time = clock();
      // Signed in at one console, with a connection that waits at another: signing out of the
      // other leaves no secret of it here, though nobody is signed in there.
      const memory = memoryStore({ ...one(ORIGIN, "cns_t_secret"), pending: [there] });
      const h = harness({ fetch, store: memory.store, ...time });
      expect(await runCli(["logout", "--url", OTHER], h.io)).toBe(EXIT.ok);
      expect(h.out()).toBe(
        "Nobody is signed in here at https://other.test; the connection that waited for a person there is forgotten.\n",
      );
      expect(memory.kept()).toEqual(one(ORIGIN, "cns_t_secret"));
      // Nothing was asked of either console: no token was given up.
      expect(calls).toHaveLength(0);
      // With nothing waiting there, it is the refusal it was, and nothing is written.
      const again = harness({ fetch, store: memory.store, ...time });
      expect(await runCli(["logout", "--url", OTHER], again.io)).toBe(EXIT.failed);
      expect(again.err()).toContain(
        "Nobody is signed in here at https://other.test: nothing to forget.",
      );
      expect(memory.kept()).toEqual(one(ORIGIN, "cns_t_secret"));
      // The same where an account is named that is not signed in there.
      const named = memoryStore({
        ...one(OTHER, "cns_t_other", "alice"),
        pending: [there],
      });
      const n = harness({ fetch, store: named.store, ...time });
      expect(await runCli(["logout", "--url", OTHER, "--account", "bob"], n.io)).toBe(EXIT.ok);
      expect(n.out()).toBe(
        "Nobody is signed in here at https://other.test as bob; the connection that waited for a person there is forgotten.\n",
      );
      expect(named.kept()).toEqual(one(OTHER, "cns_t_other", "alice"));

      // Whatever the command keeps anew carries none whose code ran out: whoami keeps the
      // workspace's time zone on its login, and a secret past its code's end goes with that.
      const stale = memoryStore({
        ...one(ORIGIN, "cns_t_secret"),
        pending: [{ ...there, expiresAt: "2026-10-09T09:00:00.000Z" }, PENDING],
      });
      const w = harness({ fetch, store: stale.store, ...time });
      expect(await runCli(["whoami"], w.io)).toBe(EXIT.ok);
      expect(stale.kept()?.logins[0]?.timeZone).toBe("Asia/Seoul");
      expect(stale.kept()?.pending).toEqual([PENDING]);
    });

    it("keeps nothing a console answered that the credentials file would not read back, and says so", async () => {
      // What anything at the address may answer to nobody, and the file's own shape refuses:
      // kept, it would have every later command stop on a file it cannot read, at every console.
      const elsewhere = one("https://other.test", "cns_t_other");
      for (const hostile of [
        { interval: 601 },
        { code: "" },
        { url: `${ORIGIN}/connect/${"A".repeat(2049)}` },
        { secret: "s".repeat(1025) },
        { expiresAt: `2026-10-09T10:00:00.${"0".repeat(30)}Z` },
      ]) {
        const { fetch } = fakeConsole({
          "POST /api/v1/connect": { status: 201, body: { ...CONNECTION, ...hostile } },
        });
        const memory = memoryStore(elsewhere);
        const h = harness({ fetch, store: memory.store, terminal: false, ...clock() });
        expect(await runCli(["login", "--url", ORIGIN], h.io)).toBe(EXIT.failed);
        // The login that was there is as it was, and no code is said of a connection the next
        // call could not go on with.
        expect(memory.kept()).toEqual(elsewhere);
        expect(h.out()).toBe("");
        expect(h.err()).not.toBe("");
      }

      // The same of what the console hands over once a person approved: a token longer than the
      // file reads is not kept, in words, and the connection that waited is as it was.
      const long = fakeConsole({
        "POST /api/v1/connect/claim": {
          body: { status: "connected", token: TOKEN, secret: "t".repeat(1025) },
        },
        "GET /api/v1/me": { body: ME },
        "DELETE /api/v1/me/token": { status: 204 },
      });
      const before = { ...one(ORIGIN, "cns_t_before"), pending: [PENDING] };
      const waiting = memoryStore(before);
      const l = harness({ fetch: long.fetch, store: waiting.store, terminal: false, ...clock() });
      expect(await runCli(["login", "--url", ORIGIN], l.io)).toBe(EXIT.failed);
      expect(l.err()).toBe(
        "https://console.test answered what the command cannot keep: a code, a token or a name beyond the bounds a console's have. Nothing was kept. Check that the address is the console's, and sign in again.\n",
      );
      expect(waiting.kept()).toEqual(before);
      // The token the login would have replaced is not given up for one that was never kept.
      expect(long.calls.map((call) => call.key)).not.toContain("DELETE /api/v1/me/token");
      // And of who the console says the token is: a login longer than an account's is.
      const named = fakeConsole({
        "GET /api/v1/me": { body: { ...ME, person: { ...PERSON, login: "a".repeat(255) } } },
      });
      const byHand = memoryStore(elsewhere);
      const n = harness({
        fetch: named.fetch,
        store: byHand.store,
        readStdin: async () => "cns_t_new\n",
        ...clock(),
      });
      expect(await runCli(["login", "--url", ORIGIN, "--token-stdin"], n.io)).toBe(EXIT.failed);
      expect(n.err()).toContain("answered what the command cannot keep");
      expect(byHand.kept()).toEqual(elsewhere);
    });
  });

  it("signs in as the account itself with --self: a session of the command's, kept as a token is, and said to be one (ADR-0084)", async () => {
    const session = COMMAND_SESSION;
    const itself = {
      ...ME,
      person: { ...PERSON, login: "mira@acme.example", kind: "agent", handle: "mira" },
      agent: null,
      session: { kind: "command", name: "console on mac-mini" },
    };
    const { fetch, calls } = fakeConsole({
      "POST /api/v1/connect": { status: 201, body: CONNECTION },
      "POST /api/v1/connect/claim": [
        { status: 202, body: { status: "pending", expiresAt: WHEN } },
        { body: { status: "signed_in", session, secret: "cns_a_handed" } },
      ],
      "GET /api/v1/me": { body: itself },
    });
    const memory = memoryStore();
    const h = harness({ fetch, store: memory.store, hostname: "mac-mini" });
    expect(await runCli(["login", "--url", ORIGIN, "--self", "--agent", "console"], h.io)).toBe(
      EXIT.ok,
    );
    // The command says what it asks to be; the account says "this is me" on the page.
    expect(calls[0]?.body).toEqual({ agent: "console on mac-mini", as: "self" });
    expect(h.out()).toContain("signed in as that account");
    expect(h.out()).toContain("code ABCD-EFGH");
    expect(h.out()).toContain(
      "Signed in to Acme at https://console.test as @mira (mira@acme.example, member), the account itself",
    );
    // At a terminal, a person is told the file its secret is kept in.
    expect(h.out()).toContain(
      "The session is kept while it is used; its secret is kept in /home/alice/.config/skillcdn-console/credentials.json.\n",
    );
    expect(memory.kept()?.logins).toEqual([
      {
        url: ORIGIN,
        account: "mira@acme.example",
        token: "cns_a_handed",
        agent: undefined,
        since: "1970-01-01T00:00:00.000Z",
        self: true,
      },
    ]);
    expect(h.out()).not.toContain("cns_");
    // Where no terminal shows the words, an agent reads them: the file is not named to it,
    // for the account itself as for an agent's token, and for a token given by hand.
    const unattended = fakeConsole({
      "POST /api/v1/connect": { status: 201, body: CONNECTION },
      "POST /api/v1/connect/claim": {
        body: { status: "signed_in", session, secret: "cns_a_handed" },
      },
      "GET /api/v1/me": { body: itself },
    });
    const under = memoryStore();
    const begun = harness({ fetch: unattended.fetch, store: under.store, terminal: false });
    expect(await runCli(["login", "--url", ORIGIN, "--self"], begun.io)).toBe(EXIT.ok);
    const agentRead = harness({ fetch: unattended.fetch, store: under.store, terminal: false });
    expect(await runCli(["login", "--url", ORIGIN, "--self"], agentRead.io)).toBe(EXIT.ok);
    expect(agentRead.out()).toBe(
      "Signed in to Acme at https://console.test as @mira (mira@acme.example, member), the account itself, the default console here: what this command does, mira@acme.example does, and no agent is named beside it. The session is kept while it is used; its secret is kept on this machine by the command, and never shown.\n" +
        "Only a project's checkout is bound to it: console use <key> (console projects lists them).\n",
    );
    const byHand = harness({
      fetch: fakeConsole({ "GET /api/v1/me": { body: ME } }).fetch,
      store: memoryStore().store,
      readStdin: async () => "cns_t_new\n",
      terminal: false,
    });
    expect(await runCli(["login", "--url", ORIGIN, "--token-stdin"], byHand.io)).toBe(EXIT.ok);
    expect(byHand.out()).toContain(
      "The token is kept on this machine by the command, and never shown.\n",
    );
    const read = harness({ fetch, store: under.store, terminal: false });
    expect(await runCli(["logins"], read.io)).toBe(EXIT.ok);
    for (const said of [begun, agentRead, byHand, read]) {
      expect(said.out() + said.err()).not.toContain("credentials.json");
      expect(said.out() + said.err()).not.toContain("/home/alice");
    }
    // What is kept is presented as a token is, and the listings say what it is.
    const listed = harness({ fetch, store: memory.store });
    expect(await runCli(["logins"], listed.io)).toBe(EXIT.ok);
    expect(listed.out()).toBe(
      "https://console.test  mira@acme.example  as the account itself  since 1970-01-01  (default)\n",
    );
    const who = harness({ fetch, store: memory.store });
    expect(await runCli(["whoami"], who.io)).toBe(EXIT.ok);
    expect(new Headers(calls.at(-1)?.init?.headers).get("authorization")).toBe(
      "Bearer cns_a_handed",
    );
    expect(who.out()).toContain(
      "@mira (mira@acme.example, member) at Acme, https://console.test; no project named here; signed in as the account itself",
    );
    // Its desk names no project, and the help sends an agent here for where the skill is.
    expect(who.out()).toContain(
      "A task is worked by taking it, nothing read first: console take <number> begins your run and prints the task, the board's rules and a run's commands. Work with no task: console task new \"<title>\" --take. The skill working-the-board (in the skills folder of the package @skillcdn/console, which this build has none of beside it) is for what a take leaves unsaid, console help <command> for flags.",
    );
    // A login without --self asks for nothing in particular: an agent's token, as it always was.
    const plain = harness({ fetch, store: memoryStore().store, hostname: "laptop" });
    await runCli(["login", "--url", ORIGIN], plain.io);
    expect(calls.filter((call) => call.key === "POST /api/v1/connect").at(-1)?.body).toEqual({
      agent: "An agent on laptop",
    });
  });

  it("says whom one reports to, and the administrators where there is nobody (ADR-0084)", async () => {
    const boss = { ...PERSON, id: "0199c4d8-0000-7000-8000-0000000000b1", login: "jane" };
    const admin = {
      ...PERSON,
      id: "0199c4d8-0000-7000-8000-0000000000b2",
      login: "tom",
      name: "Tom",
      role: "admin",
      title: "Founder",
    };
    const { fetch } = fakeConsole({
      "GET /api/v1/me/manager": [
        { body: { manager: boss, administrators: [admin] } },
        { body: { manager: null, administrators: [admin] } },
        { body: { manager: { ...boss, status: "deactivated" }, administrators: [admin] } },
      ],
    });
    const reporting = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["manager"], reporting.io)).toBe(EXIT.ok);
    expect(reporting.out()).toBe("You report to: jane  (member)\n");
    const nobody = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["manager"], nobody.io)).toBe(EXIT.ok);
    expect(nobody.out()).toBe(
      "You report to nobody.\nThe administrators, who stand in:\n  tom  Tom, Founder  (admin)\n",
    );
    // A manager who is out is named still, with whoever stands in.
    const out = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["manager"], out.io)).toBe(EXIT.ok);
    expect(out.out()).toBe(
      "You report to: jane  (member, deactivated)\nThe administrators, who stand in:\n  tom  Tom, Founder  (admin)\n",
    );
  });

  it("signs out: gives the token up at the console and forgets it here, and forgets it when the console is out of reach", async () => {
    const { fetch, calls } = fakeConsole({ "DELETE /api/v1/me/token": { status: 204 } });
    const memory = memoryStore(one(ORIGIN, "cns_t_kept"));
    const h = harness({ fetch, store: memory.store });
    expect(await runCli(["logout"], h.io)).toBe(EXIT.ok);
    expect(calls.map((call) => call.key)).toEqual(["DELETE /api/v1/me/token"]);
    expect(new Headers(calls[0]?.init?.headers).get("authorization")).toBe("Bearer cns_t_kept");
    expect(memory.kept()).toBeUndefined();
    expect(h.out()).toContain("given up at the console and forgotten here");
    const away = memoryStore(one(ORIGIN, "cns_t_kept"));
    const down = harness({
      fetch: async () => {
        throw new TypeError("fetch failed");
      },
      store: away.store,
    });
    expect(await runCli(["logout"], down.io)).toBe(EXIT.ok);
    expect(away.kept()).toBeUndefined();
    expect(down.out()).toContain("could not be reached");
    expect(down.out()).toContain("Agents page");
    const nobody = harness({ fetch });
    expect(await runCli(["logout"], nobody.io)).toBe(EXIT.ok);
    expect(nobody.out()).toContain("nothing to forget");
    // The console keeps the token of a person who is out, for when they are back (ADR-0044).
    const refusing = fakeConsole({
      "DELETE /api/v1/me/token": {
        status: 403,
        body: { error: { code: "auth.deactivated", message: "The person is deactivated." } },
      },
    });
    const kept = memoryStore(one(ORIGIN, "cns_t_kept"));
    const outside = harness({ fetch: refusing.fetch, store: kept.store });
    expect(await runCli(["logout"], outside.io)).toBe(EXIT.ok);
    expect(kept.kept()).toBeUndefined();
    expect(outside.out()).toContain("keeps the token while the person is out");
    expect(h.out() + down.out() + outside.out()).not.toContain("cns_");
  });

  it("works in the project the flag, the environment or the directory names, and says so when none does", async () => {
    const { fetch, calls } = fakeConsole({
      [`GET ${IN}/tasks?limit=50&offset=0&brief=true`]: { body: { more: false, items: [TASK] } },
      "GET /api/v1/projects/ops/tasks?limit=50&offset=0&brief=true": {
        body: { more: false, items: [] },
      },
      "GET /api/v1/projects/dir/tasks?limit=50&offset=0&brief=true": {
        body: { more: false, items: [] },
      },
    });
    const flagged = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["tasks", "--project", "ops"], flagged.io)).toBe(EXIT.ok);
    expect(calls.at(-1)?.key).toBe("GET /api/v1/projects/ops/tasks?limit=50&offset=0&brief=true");
    const fromDirectory = harness({
      fetch,
      env: { CONSOLE_URL: ORIGIN, CONSOLE_TOKEN: "cns_t_secret" },
      directory: memoryDirectory({ project: "dir" }).store,
    });
    expect(await runCli(["tasks"], fromDirectory.io)).toBe(EXIT.ok);
    expect(calls.at(-1)?.key).toBe("GET /api/v1/projects/dir/tasks?limit=50&offset=0&brief=true");
    const none = harness({ fetch, env: { CONSOLE_URL: ORIGIN, CONSOLE_TOKEN: "cns_t_secret" } });
    expect(await runCli(["tasks"], none.io)).toBe(EXIT.failed);
    expect(none.err()).toContain("console use <key>");
    expect(none.err()).toContain("--project <key>");
  });

  it("lists the projects, and keeps the one to work in with the directory", async () => {
    const { fetch } = fakeConsole({
      "GET /api/v1/projects": {
        body: {
          items: [
            PROJECT,
            { ...PROJECT, key: "ops", name: "Ops", role: "owner", openDecisions: 0, openRuns: 2 },
          ],
        },
      },
      [`GET ${IN}`]: { body: PROJECT },
      "GET /api/v1/projects/nothing": MISSING,
    });
    const listed = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["projects"], listed.io)).toBe(EXIT.ok);
    expect(listed.out()).toBe(
      "web  The web app  (member; 1 decision waiting)\nops  Ops  (owner)\n",
    );
    // In none: an administrator makes one; anyone else is listed in one by an administrator.
    for (const [role, said] of [
      ["admin", 'No projects you may work in. Make one: console project new <key> "<name>"\n'],
      [
        "member",
        "No projects you may work in. An administrator lists you in one, or opens one to the workspace, which has everyone in it.\n",
      ],
    ] as const) {
      const empty = fakeConsole({
        "GET /api/v1/projects": { body: { items: [] } },
        "GET /api/v1/me": { body: { ...ME, person: { ...PERSON, role } } },
      });
      const none = harness({ fetch: empty.fetch, env: SIGNED_IN });
      expect(await runCli(["projects"], none.io), role).toBe(EXIT.ok);
      expect(none.out(), role).toBe(said);
    }
    const directory = memoryDirectory();
    const used = harness({
      fetch,
      env: { CONSOLE_URL: ORIGIN, CONSOLE_TOKEN: "cns_t_secret" },
      directory: directory.store,
    });
    expect(await runCli(["use", "web"], used.io)).toBe(EXIT.ok);
    // The file names the console every time, the default one too: a clone on a machine whose
    // default login is another console works at this one all the same (ADR-0112).
    expect(used.out()).toContain(
      `Working in The web app (web) at ${ORIGIN} from this directory on`,
    );
    expect(used.out()).toContain("names the project and the console, never a token");
    expect(used.out()).toContain("left out of a public one");
    expect(used.out()).toContain("/work/app/.skillcdn-console.json");
    // The sentence says to check, where it stated a condition: a condition nobody tested is
    // passed over, and an agent that never ran whoami began work with no task.
    expect(
      used
        .out()
        .endsWith(
          "\n\n**Bound to a console?** Before the first step, run `console whoami`: when it names a project, or `.skillcdn-console.json` is in this checkout, work the task through that SkillCDN console (its answer says how).\n",
        ),
    ).toBe(true);
    expect(directory.kept()).toEqual({ project: "web", url: ORIGIN });
    const unknown = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["use", "nothing"], unknown.io)).toBe(EXIT.failed);
    expect(unknown.err()).toContain("not_found");
    const who = harness({
      fetch: fakeConsole({ "GET /api/v1/me": { body: ME }, [`GET ${IN}`]: { body: PROJECT } })
        .fetch,
      env: SIGNED_IN,
    });
    expect(await runCli(["whoami"], who.io)).toBe(EXIT.ok);
    expect(who.out()).toBe(
      `alice (member) at Acme, ${ORIGIN}; project web (The web app), named by CONSOLE_PROJECT\nA task is worked by taking it, nothing read first: console take <number> begins your run and prints the task, the board's rules and a run's commands. Work with no task: console task new "<title>" --take. The skill working-the-board (in the skills folder of the package @skillcdn/console, which this build has none of beside it) is for what a take leaves unsaid, console help <command> for flags.\nThis command is of a version it does not know; the console is 0.1.18 and takes >=0.1.18 <0.2.0; this command works with a console from 0.0.0 on.\n`,
    );
  });
});

describe("the consoles the command is signed in to (ADR-0027)", () => {
  const OTHER = "https://other.test";
  /** Two consoles, told apart by their origin: what each was asked. */
  function twoConsoles(table: Record<string, Answer | Answer[]>) {
    const first = fakeConsole(table);
    const second = fakeConsole(table);
    const fetch: CliIo["fetch"] = (url, init) =>
      url.startsWith(OTHER)
        ? second.fetch(url.replace(OTHER, ORIGIN), init)
        : first.fetch(url, init);
    return { fetch, first: first.calls, second: second.calls };
  }
  const both: Credentials = {
    default: ORIGIN,
    logins: [
      { url: ORIGIN, account: "alice", token: "cns_t_first", agent: undefined, since: undefined },
      { url: OTHER, account: "alice", token: "cns_t_second", agent: "Codex", since: WHEN },
    ],
  };
  const tasks = {
    [`GET ${IN}/tasks?limit=50&offset=0&brief=true`]: { body: { more: false, items: [TASK] } },
  };

  it("sends a token only to the console that issued it, as the directory, the flag or the default names it", async () => {
    const { fetch, first, second } = twoConsoles(tasks);
    // The directory bound to the other console: its token goes there, and nothing goes to the first.
    const bound = harness({
      fetch,
      store: memoryStore(both).store,
      directory: memoryDirectory({ project: "web", url: OTHER }).store,
    });
    expect(await runCli(["tasks"], bound.io)).toBe(EXIT.ok);
    expect(first).toHaveLength(0);
    expect(new Headers(second[0]?.init?.headers).get("authorization")).toBe("Bearer cns_t_second");
    // The default console, with nothing in the directory but the project.
    const plain = harness({
      fetch,
      store: memoryStore(both).store,
      directory: memoryDirectory({ project: "web" }).store,
    });
    expect(await runCli(["tasks"], plain.io)).toBe(EXIT.ok);
    expect(new Headers(first.at(-1)?.init?.headers).get("authorization")).toBe(
      "Bearer cns_t_first",
    );
    // A console nobody is signed in to here gets no request, whatever token is kept for another.
    const elsewhere = harness({ fetch, store: memoryStore(both).store });
    expect(await runCli(["whoami", "--url", "https://third.test"], elsewhere.io)).toBe(EXIT.failed);
    expect(elsewhere.err()).toContain("Nobody is signed in here at https://third.test");
    expect(elsewhere.err()).toContain("console login --url https://third.test");
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(1);
    // A directory bound to a console nobody is signed in to says so, naming the directory.
    const stranded = harness({
      fetch,
      store: memoryStore(one(ORIGIN, "cns_t_first")).store,
      directory: memoryDirectory({ project: "web", url: OTHER }).store,
    });
    expect(await runCli(["tasks"], stranded.io)).toBe(EXIT.failed);
    expect(stranded.err()).toContain(`This directory works at ${OTHER}`);
    expect(second).toHaveLength(1);
    // Half of the environment's pair is no credential at all.
    const half = harness({ fetch, env: { CONSOLE_URL: ORIGIN }, store: memoryStore(both).store });
    expect(await runCli(["tasks"], half.io)).toBe(EXIT.failed);
    expect(half.err()).toContain("Both CONSOLE_URL and CONSOLE_TOKEN");
    // The environment's token goes to the environment's console, and to no other.
    const env = harness({
      fetch,
      env: { CONSOLE_URL: ORIGIN, CONSOLE_TOKEN: "cns_t_env" },
      store: memoryStore(both).store,
      directory: memoryDirectory({ project: "web", url: OTHER }).store,
    });
    expect(await runCli(["tasks"], env.io)).toBe(EXIT.ok);
    expect(new Headers(first.at(-1)?.init?.headers).get("authorization")).toBe("Bearer cns_t_env");
    expect(second).toHaveLength(1);
    expect(
      [bound.out(), plain.out(), elsewhere.err(), stranded.err(), half.err()].join(),
    ).not.toContain("cns_t_");
  });

  it("tells two accounts at one console apart by --account or by the directory, and asks when nothing says which", async () => {
    const { fetch, first } = twoConsoles(tasks);
    const two: Credentials = {
      default: ORIGIN,
      logins: [
        { url: ORIGIN, account: "alice", token: "cns_t_alice", agent: undefined, since: undefined },
        { url: ORIGIN, account: "bob", token: "cns_t_bob", agent: undefined, since: undefined },
      ],
    };
    const unsaid = harness({
      fetch,
      store: memoryStore(two).store,
      directory: memoryDirectory({ project: "web" }).store,
    });
    expect(await runCli(["tasks"], unsaid.io)).toBe(EXIT.failed);
    expect(unsaid.err()).toContain(
      "Several accounts are signed in at https://console.test (alice, bob)",
    );
    expect(unsaid.err()).toContain("--account <login>");
    expect(first).toHaveLength(0);
    const flagged = harness({
      fetch,
      store: memoryStore(two).store,
      directory: memoryDirectory({ project: "web" }).store,
    });
    expect(await runCli(["tasks", "--account", "bob"], flagged.io)).toBe(EXIT.ok);
    expect(new Headers(first.at(-1)?.init?.headers).get("authorization")).toBe("Bearer cns_t_bob");
    const fromDirectory = harness({
      fetch,
      store: memoryStore(two).store,
      directory: memoryDirectory({ project: "web", account: "alice" }).store,
    });
    expect(await runCli(["tasks"], fromDirectory.io)).toBe(EXIT.ok);
    expect(new Headers(first.at(-1)?.init?.headers).get("authorization")).toBe(
      "Bearer cns_t_alice",
    );
    const nobody = harness({
      fetch,
      store: memoryStore(two).store,
      directory: memoryDirectory({ project: "web", account: "carol" }).store,
    });
    expect(await runCli(["tasks"], nobody.io)).toBe(EXIT.failed);
    expect(nobody.err()).toContain("as carol");
  });

  it("lists the logins without a token, signs out of one console, and keeps the rest", async () => {
    const { fetch, first, second } = twoConsoles({ "DELETE /api/v1/me/token": { status: 204 } });
    const memory = memoryStore(both);
    const listed = harness({ fetch, store: memory.store });
    expect(await runCli(["logins"], listed.io)).toBe(EXIT.ok);
    expect(listed.out()).toBe(
      `${ORIGIN}  alice  (default)\n${OTHER}  alice  Codex  since ${WHEN.slice(0, 10)}\n`,
    );
    const asJson = harness({ fetch, store: memory.store });
    expect(await runCli(["logins", "--json"], asJson.io)).toBe(EXIT.ok);
    expect(JSON.parse(asJson.out())).toEqual({
      default: ORIGIN,
      logins: [
        { url: ORIGIN, account: "alice", agent: null, self: false, since: null, default: true },
        {
          url: OTHER,
          account: "alice",
          agent: "Codex",
          self: false,
          since: WHEN,
          default: false,
        },
      ],
    });
    expect(asJson.out()).not.toContain("cns_t_");
    const out = harness({ fetch, store: memory.store });
    expect(await runCli(["logout", "--url", OTHER], out.io)).toBe(EXIT.ok);
    expect(first).toHaveLength(0);
    expect(second.map((call) => call.key)).toEqual(["DELETE /api/v1/me/token"]);
    expect(new Headers(second[0]?.init?.headers).get("authorization")).toBe("Bearer cns_t_second");
    expect(memory.kept()).toEqual({ default: ORIGIN, logins: [both.logins[0]] });
    expect(out.out()).toContain(`Signed out of ${OTHER} as alice`);
    // With several consoles, no default and nothing to say which, the command asks rather than guessing.
    const several = harness({ fetch, store: memoryStore({ ...both, default: undefined }).store });
    expect(await runCli(["logout"], several.io)).toBe(EXIT.failed);
    expect(several.err()).toContain("console logout --url <origin>");
    // Nothing kept for the console named: nothing to forget, and no request.
    const none = harness({ fetch, store: memoryStore(both).store });
    expect(await runCli(["logout", "--url", "https://third.test"], none.io)).toBe(EXIT.failed);
    expect(none.err()).toContain("nothing to forget");
    expect(second).toHaveLength(1);
  });

  it("binds a directory to the console and the account it used, and never to a token", async () => {
    const { fetch } = twoConsoles({ [`GET ${IN}`]: { body: PROJECT } });
    const directory = memoryDirectory();
    const other = harness({ fetch, store: memoryStore(both).store, directory: directory.store });
    expect(await runCli(["use", "web", "--url", OTHER], other.io)).toBe(EXIT.ok);
    expect(directory.kept()).toEqual({ project: "web", url: OTHER });
    expect(other.out()).toContain(
      `Working in The web app (web) at ${OTHER} from this directory on`,
    );
    // The default console is named too (ADR-0112): what is the default on this machine is
    // another console's on the next, and a file that said only the project would follow it there.
    const plain = memoryDirectory();
    const first = harness({ fetch, store: memoryStore(both).store, directory: plain.store });
    expect(await runCli(["use", "web"], first.io)).toBe(EXIT.ok);
    expect(plain.kept()).toEqual({ project: "web", url: ORIGIN });
    expect(first.out()).toContain(
      `Working in The web app (web) at ${ORIGIN} from this directory on`,
    );
    // Two accounts at a console: the one asked for is named, and only when it is asked for.
    const two: Credentials = {
      default: ORIGIN,
      logins: [
        { url: ORIGIN, account: "alice", token: "cns_t_alice", agent: undefined, since: undefined },
        { url: ORIGIN, account: "bob", token: "cns_t_bob", agent: undefined, since: undefined },
      ],
    };
    const named = memoryDirectory();
    const asBob = harness({ fetch, store: memoryStore(two).store, directory: named.store });
    expect(await runCli(["use", "web", "--account", "bob"], asBob.io)).toBe(EXIT.ok);
    expect(named.kept()).toEqual({ project: "web", url: ORIGIN, account: "bob" });
    expect(asBob.out()).toContain(`at ${ORIGIN} as bob from this directory on`);
    // A directory that named its account before keeps it when it is bound anew; one that named
    // none gains none, so that a file to be committed never carries somebody's account unasked.
    const again = harness({ fetch, store: memoryStore(two).store, directory: named.store });
    expect(await runCli(["use", "web"], again.io)).toBe(EXIT.ok);
    expect(named.kept()).toEqual({ project: "web", url: ORIGIN, account: "bob" });
    const one = memoryDirectory();
    const alone = harness({ fetch, store: memoryStore(both).store, directory: one.store });
    expect(await runCli(["use", "web"], alone.io)).toBe(EXIT.ok);
    expect(one.kept()).toEqual({ project: "web", url: ORIGIN });
    expect(JSON.stringify([directory.kept(), plain.kept(), named.kept()])).not.toContain("cns_t_");
  });

  it("asks the console for the project a directory names, and says where its key came from (ADR-0112)", async () => {
    const LINES =
      "A task is worked by taking it, nothing read first: console take <number> begins your run and prints the task, the board's rules and a run's commands. Work with no task: console task new \"<title>\" --take. The skill working-the-board (in the skills folder of the package @skillcdn/console, which this build has none of beside it) is for what a take leaves unsaid, console help <command> for flags.\nThis command is of a version it does not know; the console is 0.1.18 and takes >=0.1.18 <0.2.0; this command works with a console from 0.0.0 on.\n";
    const table = { "GET /api/v1/me": { body: ME }, [`GET ${IN}`]: { body: PROJECT } };
    const pair = { CONSOLE_URL: ORIGIN, CONSOLE_TOKEN: "cns_t_secret" };
    // Named by the directory's file: the directory that holds it is said, since a file of a
    // folder above the checkout is the one nobody looks for.
    const { fetch, calls } = fakeConsole(table);
    const found = { store: memoryDirectory({ project: "web" }).store };
    const above: DirectoryStore = {
      load: async () => ({ project: "web", url: ORIGIN, directory: "/work" }),
      save: found.store.save,
    };
    const fromFile = harness({ fetch, env: pair, directory: above });
    expect(await runCli(["whoami"], fromFile.io)).toBe(EXIT.ok);
    expect(fromFile.out()).toBe(
      `alice (member) at Acme, ${ORIGIN}; project web (The web app), named by .skillcdn-console.json in /work\n${LINES}`,
    );
    expect(calls.map((call) => call.key)).toEqual(["GET /api/v1/me", `GET ${IN}`]);
    // A store that keeps no files says the file alone.
    const plain = harness({ fetch, env: pair, directory: found.store });
    expect(await runCli(["whoami"], plain.io)).toBe(EXIT.ok);
    expect(plain.out()).toContain("; project web (The web app), named by .skillcdn-console.json\n");
    // The environment wins over the file, and the flag over both; each is named as what decided.
    const fromEnvironment = harness({ fetch, env: SIGNED_IN, directory: above });
    expect(await runCli(["whoami"], fromEnvironment.io)).toBe(EXIT.ok);
    expect(fromEnvironment.out()).toContain(
      "; project web (The web app), named by CONSOLE_PROJECT\n",
    );
    const fromFlag = harness({
      fetch,
      env: { ...pair, CONSOLE_PROJECT: "ops" },
      directory: above,
    });
    expect(await runCli(["whoami", "--project", "web"], fromFlag.io)).toBe(EXIT.ok);
    expect(fromFlag.out()).toContain("; project web (The web app), named by --project\n");
    // --json carries the key as before, and the name and the source beside it.
    const json = harness({ fetch, env: pair, directory: above });
    expect(await runCli(["whoami", "--json"], json.io)).toBe(EXIT.ok);
    expect(JSON.parse(json.out())).toMatchObject({
      project: "web",
      projectName: "The web app",
      projectSource: { kind: "directory", directory: "/work" },
    });
    // No project named: nothing is asked of the console about one, and the command ends well.
    const none = fakeConsole(table);
    const unnamed = harness({ fetch: none.fetch, env: pair });
    expect(await runCli(["whoami"], unnamed.io)).toBe(EXIT.ok);
    expect(unnamed.out()).toBe(
      `alice (member) at Acme, ${ORIGIN}; no project named here\n${LINES}`,
    );
    expect(none.calls.map((call) => call.key)).toEqual(["GET /api/v1/me"]);
    const unnamedJson = harness({ fetch: none.fetch, env: pair });
    expect(await runCli(["whoami", "--json"], unnamedJson.io)).toBe(EXIT.ok);
    expect(JSON.parse(unnamedJson.out())).toMatchObject({
      project: null,
      projectName: null,
      projectSource: null,
    });
    // A project the console does not have, or does not show: who and where are still said, and
    // the command ends as refused, so that a check of the binding does not pass on a key alone.
    const gone = fakeConsole({
      "GET /api/v1/me": { body: ME },
      "GET /api/v1/projects/elsewhere": {
        status: 404,
        body: { error: { code: "project.not_found", message: "The project was not found." } },
      },
    });
    const stale: DirectoryStore = {
      load: async () => ({ project: "elsewhere", directory: "/work/app" }),
      save: found.store.save,
    };
    const missing = harness({ fetch: gone.fetch, env: pair, directory: stale });
    expect(await runCli(["whoami"], missing.io)).toBe(EXIT.failed);
    expect(missing.out()).toBe(
      `alice (member) at Acme, ${ORIGIN}; project elsewhere, named by .skillcdn-console.json in /work/app, which this console does not have or does not show you\n${LINES}`,
    );
    expect(missing.err()).toBe(
      `project.not_found: ${ORIGIN} has no project elsewhere, or it is not yours to see. The key is named by .skillcdn-console.json in /work/app.\nWhere the project is there and you are not in it, one of its owners lists you: console member add alice --project elsewhere. Where the key is wrong, the directory is bound to the right one, the key the repository's agreement names or the one the person says, with console use <key>; console projects lists the projects you may work in at this console.\n`,
    );
    const missingJson = harness({ fetch: gone.fetch, env: pair, directory: stale });
    expect(await runCli(["whoami", "--json"], missingJson.io)).toBe(EXIT.failed);
    expect(JSON.parse(missingJson.out())).toMatchObject({
      project: "elsewhere",
      projectName: null,
      projectSource: { kind: "directory", directory: "/work/app" },
    });
    expect(missingJson.err()).toContain("project.not_found: ");
    // Every command that works in the project a directory or the environment names says the
    // same of one the console does not show: the key, the console, what named it, and the two
    // things a person can do about it, where the console's own line names none of them.
    const answered = fakeConsole({
      "GET /api/v1/me": { body: ME },
      [`GET /api/v1/decisions/${DECISION.id}`]: {
        body: {
          project: { key: "hr", name: "HR", color: null, symbol: null, glyph: null, icon: null },
          decision: DECISION,
          mayAnswer: true,
        },
      },
    });
    const unseen: { fetch: CliIo["fetch"] } = {
      fetch: async (url, init) =>
        url.includes("/api/v1/projects/elsewhere")
          ? Response.json(
              { error: { code: "project.not_found", message: "The project was not found." } },
              { status: 404 },
            )
          : answered.fetch(url, init),
    };
    const TWO_CASES =
      "Where the project is there and you are not in it, one of its owners lists you: console member add alice --project elsewhere. Where the key is wrong, the directory is bound to the right one, the key the repository's agreement names or the one the person says, with console use <key>; console projects lists the projects you may work in at this console.\n";
    const kept = memoryStore(one(ORIGIN, "cns_t_kept")).store;
    for (const args of [["tasks"], ["rules"], ["task", "7"], ["take", "7"], ["skills"]]) {
      const refused = harness({ fetch: unseen.fetch, store: kept, directory: stale });
      expect(await runCli(args, refused.io), args.join(" ")).toBe(EXIT.failed);
      expect(refused.out()).toBe("");
      expect(refused.err(), args.join(" ")).toBe(
        `project.not_found: ${ORIGIN} has no project elsewhere, or it is not yours to see. The key is named by .skillcdn-console.json in /work/app.\n${TWO_CASES}`,
      );
    }
    // The second case says who settles it and with what, and hands the reader no command to
    // run: an agent told to do as it sees fit ran "console use" at once and went on with no task.
    expect(TWO_CASES).not.toMatch(/\bbind this directory\b/);
    expect(TWO_CASES).toContain(
      "the key the repository's agreement names or the one the person says",
    );
    // Named by the environment, the key is mended there; and a login the command does not know
    // is left for the person to fill in.
    const byEnvironment = harness({
      fetch: unseen.fetch,
      env: { ...pair, CONSOLE_PROJECT: "elsewhere" },
    });
    expect(await runCli(["tasks"], byEnvironment.io)).toBe(EXIT.failed);
    expect(byEnvironment.err()).toBe(
      `project.not_found: ${ORIGIN} has no project elsewhere, or it is not yours to see. The key is named by CONSOLE_PROJECT.\nWhere the project is there and you are not in it, one of its owners lists you: console member add <your login> --project elsewhere. Where the key is wrong, CONSOLE_PROJECT is set to the right one, the key the repository's agreement names or the one the person says, or unset; console projects lists the projects you may work in at this console.\n`,
    );
    // Named on the command itself, the key is in front of whoever typed it: the console's own words.
    const byFlag = harness({ fetch: unseen.fetch, env: pair });
    expect(await runCli(["tasks", "--project", "elsewhere"], byFlag.io)).toBe(EXIT.failed);
    expect(byFlag.err()).toBe(
      "project.not_found: The project was not found.\nNo project has this key, or it is not yours to see. console projects lists the projects you may work in.\n",
    );
    // A decision is still reached wherever it is, from a directory whose own project is not seen.
    const reaching = harness({ fetch: unseen.fetch, store: kept, directory: stale });
    expect(await runCli(["decision", DECISION.id], reaching.io)).toBe(EXIT.ok);
    expect(reaching.out()).toContain(DECISION.question);
    // Any other refusal of that request is the refusal itself, as of any command.
    const refusing = fakeConsole({
      "GET /api/v1/me": { body: ME },
      [`GET ${IN}`]: {
        status: 403,
        body: { error: { code: "auth.deactivated", message: "The person is out." } },
      },
    });
    const out = harness({ fetch: refusing.fetch, env: SIGNED_IN });
    expect(await runCli(["whoami"], out.io)).toBe(EXIT.failed);
    expect(out.err()).toContain("auth.deactivated");
  });

  it("does not follow a redirect with the token, and takes an http console on this machine alone", async () => {
    // Held after the run: the client takes what a fetch throws for a network that failed.
    const calls: { url: string; redirect: RequestRedirect | undefined }[] = [];
    const redirecting: CliIo["fetch"] = async (url, init) => {
      calls.push({ url, redirect: init?.redirect });
      return new Response(null, {
        status: 302,
        headers: { location: "https://elsewhere.test/api/v1/me" },
      });
    };
    const h = harness({ fetch: redirecting, store: memoryStore(one(ORIGIN, "cns_t_kept")).store });
    expect(await runCli(["whoami"], h.io)).toBe(EXIT.failed);
    expect(calls).toEqual([{ url: `${ORIGIN}/api/v1/me`, redirect: "manual" }]);
    const { fetch } = fakeConsole({ "GET /api/v1/me": { body: ME } });
    const clear = harness({
      fetch,
      store: memoryStore().store,
      readStdin: async () => "cns_t_x\n",
    });
    expect(await runCli(["login", "--url", "http://console.test", "--token-stdin"], clear.io)).toBe(
      EXIT.usage,
    );
    expect(clear.err()).toContain("Not a safe origin");
    const local = harness({
      fetch: fakeConsole({ "GET http://localhost:3000/api/v1/me": { body: ME } }).fetch,
      store: memoryStore(one("http://localhost:3000", "cns_t_local")).store,
    });
    expect(await runCli(["whoami"], local.io)).toBe(EXIT.ok);
    expect(local.out()).toContain("alice (member) at Acme, http://localhost:3000");
  });

  it("refuses to write over a credentials file it cannot read", async () => {
    const broken: CredentialStore = {
      load: async () => {
        throw new CredentialsError(
          "credentials.malformed",
          "/home/alice/.config/skillcdn-console/credentials.json",
        );
      },
      save: async () => {
        throw new Error("must not be written");
      },
      clear: async () => undefined,
    };
    const { fetch } = fakeConsole({ "GET /api/v1/me": { body: ME } });
    const h = harness({ fetch, store: broken, readStdin: async () => "cns_t_new\n" });
    expect(await runCli(["login", "--url", ORIGIN, "--token-stdin"], h.io)).toBe(EXIT.failed);
    expect(h.err()).toContain("could not be read as one");
    expect(h.err()).toContain("Move it away");
  });
});
