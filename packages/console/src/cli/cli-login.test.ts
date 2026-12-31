import { describe, expect, it } from "vitest";
import { type CliIo, EXIT } from "./cli.js";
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
  WHEN_SAID,
} from "./testing/board.js";
import {
  type Answer,
  accounts,
  cliAt,
  fakeConsole,
  IN,
  MISSING,
  memoryDirectory,
  memoryStore,
  NO_LISTENS,
  NO_PROJECTS,
  NO_TURNS,
  NO_WAKES,
  ORIGIN,
  OTHER,
  one,
  pageOf,
  refusalOf,
  UNBOUND,
} from "./testing/cli.js";

/** When everything here was made as the command prints it in that same year, where it knows no time zone. */
const SAME_YEAR = WHEN_SAID.slice(5);

// Signing in and out: the page a person approves at, the token kept, and which console a command works with.

describe("the console command", () => {
  it("signs in: keeps the console and the token once the console knows the token", async () => {
    const { calls, cli, refuses } = fakeConsole({ ...NO_PROJECTS, "GET /api/v1/me": { body: ME } });
    const memory = memoryStore();
    const h = await cli("login --url https://console.test/ --token-stdin", {
      store: memory.store,
      readStdin: async () => "cns_t_new\n",
    });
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
    await refused.refuses(
      "login --url https://console.test --token-stdin",
      "does not know this token",
      { exit: EXIT.failed, store: empty.store, readStdin: async () => "cns_t_nothing\n" },
    );
    expect(empty.kept()).toBeUndefined();

    // Nothing typed, or a pipe with nothing in it, is no token: the console is not asked.
    const asked = calls.length;
    await refuses("login --url https://console.test --token-stdin", "No token was given.", {
      exit: EXIT.failed,
      store: empty.store,
      readStdin: async () => " \n",
    });
    expect(empty.kept()).toBeUndefined();
    expect(calls).toHaveLength(asked);

    await refuses("login --url https://console.test/board", "Not an origin", {
      store: memoryStore().store,
    });
  });

  it("connects with a code a person approves, and keeps the token it is then handed, never shown", async () => {
    const { calls, cli } = fakeConsole({
      "POST /api/v1/connect": { status: 201, body: CONNECTION },
      "POST /api/v1/connect/claim": [
        { status: 202, body: { status: "pending", expiresAt: WHEN } },
        { body: { status: "connected", token: TOKEN, secret: "cns_t_handed" } },
      ],
      ...NO_PROJECTS,
      "GET /api/v1/me": { body: ME },
    });
    const memory = memoryStore();
    const h = await cli(`login --url ${ORIGIN} --agent "Claude Code"`, {
      store: memory.store,
      hostname: "laptop",
    });
    expect(calls[0]?.body).toEqual({ agent: "Claude Code on laptop" });
    expect(h.out()).toContain("https://console.test/connect/ABCD-EFGH");
    expect(h.out()).toContain("code ABCD-EFGH");
    expect(h.out()).toContain('Connected as "Claude Code on laptop" to Acme');
    // The end of the wait is printed as every moment is: as the API gave it while no login at
    // this console has kept the workspace's time zone.
    expect(h.out()).toContain(`\nWaiting for that, until ${WHEN_SAID}.\n`);
    // Where the machine says its own time zone, a first sign-in's wait is printed in it: the
    // agent relays that moment to a person, who was handed a raw instant in UTC.
    const local = await fakeConsole({
      "POST /api/v1/connect": { status: 201, body: CONNECTION },
      "POST /api/v1/connect/claim": {
        body: { status: "connected", token: TOKEN, secret: "cns_t_handed" },
      },
      ...NO_PROJECTS,
      "GET /api/v1/me": { body: ME },
    }).cli(`login --url ${ORIGIN}`, {
      store: memoryStore().store,
      hostname: "laptop",
      timeZone: "Asia/Seoul",
    });
    expect(local.out()).toContain("\nWaiting for that, until 2026-10-09 19:00+09:00.\n");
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
    const second = await fakeConsole({
      "POST /api/v1/connect": { status: 201, body: CONNECTION },
      "POST /api/v1/connect/claim": {
        body: { status: "connected", token: TOKEN, secret: "cns_t_handed" },
      },
      ...NO_PROJECTS,
      "GET /api/v1/me": { body: ME },
      // The token of the login before is given back.
      "DELETE /api/v1/me/token": { status: 204 },
    }).cli(`login --url ${ORIGIN}`, { store: zoned.store, hostname: "laptop" });
    expect(second.out()).toContain("\nWaiting for that, until 2026-10-09 19:00+09:00.\n");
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
      "POST /api/v1/connect/claim": refusalOf(404, "connect.not_found", "Gone."),
    });
    const causes =
      "not approved in time, the person said it was not theirs, or it made way for others";
    await late.refuses(`login --url ${ORIGIN}`, causes, {
      exit: EXIT.failed,
      env: {},
      prints: "To connect this agent",
    });
    // Named by default after the agent the command runs under, where the environment says so.
    expect(late.calls[0]?.body).toEqual({ agent: "An agent" });
    for (const [env, agent] of [
      [{ CLAUDECODE: "1" }, "Claude Code on laptop"],
      [{ CODEX_SANDBOX: "seatbelt" }, "Codex on laptop"],
    ] as const) {
      await late.refuses(`login --url ${ORIGIN}`, "The connection was not approved in time", {
        exit: EXIT.failed,
        env,
        hostname: "laptop",
        prints: "To connect this agent",
      });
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
    const GONE = refusalOf(404, "connect.not_found", "Gone.");
    const claims = (calls: readonly { key: string }[]): number =>
      calls.filter((call) => call.key === "POST /api/v1/connect/claim").length;
    const begun = (calls: readonly { key: string }[]): number =>
      calls.filter((call) => call.key === "POST /api/v1/connect").length;

    it("the first call says the address and the code and ends at once; the next waits for the approval and keeps the token", async () => {
      const { calls, cli } = fakeConsole({
        "POST /api/v1/connect": { status: 201, body: CONNECTION },
        "POST /api/v1/connect/claim": CONNECTED,
        ...NO_PROJECTS,
        "GET /api/v1/me": { body: ME },
      });
      const memory = memoryStore();
      const time = clock();
      const first = await cli(`login --url ${ORIGIN} --agent "Claude Code"`, {
        store: memory.store,
        hostname: "laptop",
        terminal: false,
        ...time,
      });
      // Everything a person needs, in what the host shows when the command ends: now. The
      // telling is a sentence of its own and comes before the command, since an agent that read
      // the two in one sentence ran the command first and told its person after; and the wait
      // of the next call is said apart from the code's end, which an agent took for the wait.
      expect(first.out()).toBe(
        "To connect this agent, a person opens https://console.test/connect/ABCD-EFGH signed in, checks that the page shows the code ABCD-EFGH, names the agent and approves.\n" +
          "Tell the person that address and that code now, in a message of its own, before you run the command again.\n" +
          `Then run console login --url https://console.test again: it waits for the approval up to 90 seconds a call, and the code lasts until ${SAME_YEAR}.\n`,
      );
      // Nothing was waited for, and nothing claimed.
      expect(claims(calls)).toBe(0);
      expect(time.now()).toBe(START);
      // The connection rests with the credentials, its secret never printed.
      expect(memory.kept()).toEqual({ default: undefined, logins: [], pending: [PENDING] });
      expect(first.out() + first.err()).not.toContain("cns_");

      // The next call begins no connection: it claims the one kept, at once.
      const second = await cli(`login --url ${ORIGIN}`, {
        store: memory.store,
        hostname: "laptop",
        terminal: false,
        ...time,
      });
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
      const { calls, cli, refuses } = fakeConsole({ "POST /api/v1/connect/claim": WAITS });
      const memory = memoryStore({ default: undefined, logins: [], pending: [PENDING] });
      const time = clock();
      const h = await cli(`login --url ${ORIGIN}`, {
        store: memory.store,
        terminal: false,
        ...time,
        exit: EXIT.waiting,
      });
      // Claimed at once, then after each breath the console asked for, within ninety seconds.
      expect(time.now() - START).toBe(90_000);
      expect(claims(calls)).toBe(91);
      expect(begun(calls)).toBe(0);
      expect(h.out()).toBe(
        "Not approved yet. To connect this agent, a person opens https://console.test/connect/ABCD-EFGH signed in, checks that the page shows the code ABCD-EFGH, names the agent and approves.\n" +
          `Keep waiting with: console login --url https://console.test, as often as needed until ${SAME_YEAR}.\n`,
      );
      // The connection is kept for the call after this one, and --wait says another wait.
      expect(memory.kept()?.pending).toEqual([PENDING]);
      const before = time.now();
      await cli(`login --url ${ORIGIN} --wait 5`, {
        store: memory.store,
        terminal: false,
        ...time,
        exit: EXIT.waiting,
      });
      expect(time.now() - before).toBe(5_000);
      // No wait at all: the connection is claimed once.
      const then = claims(calls);
      await cli(`login --url ${ORIGIN} --wait 0`, {
        store: memory.store,
        terminal: false,
        ...time,
        exit: EXIT.waiting,
      });
      expect(claims(calls)).toBe(then + 1);
      // A wait that is no number of seconds is refused before anything is asked of the console.
      await refuses(`login --url ${ORIGIN} --wait soon`, "Not a number of seconds to wait: soon", {
        store: memory.store,
        terminal: false,
        ...time,
      });
      expect(claims(calls)).toBe(then + 1);
      // A wait never outlasts the code: the last claim is made while it lasts.
      time.pass(WHEN_MS - time.now() - 3_000);
      await cli(`login --url ${ORIGIN}`, {
        store: memory.store,
        terminal: false,
        ...time,
        exit: EXIT.waiting,
      });
      expect(time.now()).toBeLessThanOrEqual(WHEN_MS);
    });

    it("forgets a connection whose code ran out, or that the console no longer knows, says so and begins a new one", async () => {
      const next = { ...CONNECTION, code: "WXYZ-1234", url: `${ORIGIN}/connect/WXYZ-1234` };
      const ranOut = fakeConsole({ "POST /api/v1/connect": { status: 201, body: next } });
      const memory = memoryStore({ default: undefined, logins: [], pending: [PENDING] });
      const time = clock();
      time.pass(11 * 60_000);
      const h = await ranOut.cli(`login --url ${ORIGIN}`, {
        store: memory.store,
        terminal: false,
        ...time,
      });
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
      const r = await refused.cli(`login --url ${ORIGIN}`, {
        store: kept.store,
        terminal: false,
        ...clock(),
      });
      expect(r.out()).toContain(
        "The code ABCD-EFGH is good no longer: it ran out, a person said the connection was not theirs, or it made way for others at a console where many asked at once. A new one:\nTo connect this agent, a person opens https://console.test/connect/WXYZ-1234 signed in",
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
      const m = await other.cli(`login --url ${ORIGIN} --self`, {
        store: mixed.store,
        terminal: false,
        ...clock(),
      });
      expect(other.calls[0]?.body).toEqual({ agent: "An agent", as: "self" });
      expect(m.out()).toContain(
        "Have that done now, before you run the command again.\nThen run console login --url https://console.test --self again: it waits for the approval up to 90 seconds a call, and the code lasts until ",
      );
      expect(mixed.kept()?.pending).toEqual([
        { ...PENDING, code: "WXYZ-1234", page: `${ORIGIN}/connect/WXYZ-1234`, self: true },
      ]);
    });

    it("at a terminal it waits in the one call as before and keeps nothing; a wait said there is kept to go on with", async () => {
      const { calls, cli } = fakeConsole({
        "POST /api/v1/connect": { status: 201, body: CONNECTION },
        "POST /api/v1/connect/claim": WAITS,
      });
      const memory = memoryStore();
      const time = clock();
      const h = await cli(`login --url ${ORIGIN} --wait 3`, {
        store: memory.store,
        terminal: true,
        ...time,
        exit: EXIT.waiting,
      });
      expect(h.out()).toContain(`\nWaiting for that, until ${SAME_YEAR}.\n`);
      expect(h.out()).toContain("Keep waiting with: console login --url https://console.test,");
      expect(claims(calls)).toBe(3);
      expect(memory.kept()?.pending).toEqual([PENDING]);
      // A person who then runs it at the terminal is shown the same code, and waits for it.
      const again = fakeConsole({
        "POST /api/v1/connect/claim": [WAITS, CONNECTED],
        ...NO_PROJECTS,
        "GET /api/v1/me": { body: ME },
      });
      const a = await again.cli(`login --url ${ORIGIN} --default`, {
        store: memory.store,
        terminal: true,
        ...time,
      });
      expect(begun(again.calls)).toBe(0);
      expect(a.out()).toContain("checks that the page shows the code ABCD-EFGH");
      expect(a.out()).toContain(`\nWaiting for that, until ${SAME_YEAR}.\n`);
      expect(memory.kept()?.pending).toBeUndefined();
      expect(memory.kept()?.default).toBe(ORIGIN);

      // With no wait said, the secret never leaves the process, whatever becomes of the call.
      const plain = fakeConsole({
        "POST /api/v1/connect": { status: 201, body: CONNECTION },
        "POST /api/v1/connect/claim": GONE,
      });
      const untouched = memoryStore();
      await plain.refuses(`login --url ${ORIGIN}`, "not approved in time", {
        exit: EXIT.failed,
        store: untouched.store,
        terminal: true,
        ...clock(),
        prints: "To connect this agent",
      });
      expect(untouched.kept()).toBeUndefined();
    });

    it("at a terminal told not to wait, says that the next call waits while the code lasts, as it does there", async () => {
      // Ninety seconds a call is what a call waits where no terminal shows its words; at a
      // terminal the next call waits until the console says how the connection ended.
      const { calls, cli } = fakeConsole({
        "POST /api/v1/connect": { status: 201, body: CONNECTION },
        "POST /api/v1/connect/claim": [...Array.from({ length: 120 }, () => WAITS), CONNECTED],
        ...NO_PROJECTS,
        "GET /api/v1/me": { body: ME },
      });
      const memory = memoryStore();
      const time = clock();
      const first = await cli(`login --url ${ORIGIN} --wait 0`, {
        store: memory.store,
        terminal: true,
        ...time,
      });
      expect(first.out()).toContain(
        `\nThen run console login --url https://console.test again: it waits for the approval while the code lasts, until ${SAME_YEAR}.\n`,
      );
      expect(first.out()).not.toContain("90 seconds");
      expect(claims(calls)).toBe(0);
      await cli(`login --url ${ORIGIN}`, { store: memory.store, terminal: true, ...time });
      expect(claims(calls)).toBe(121);
      expect(time.now() - START).toBe(120_000);
      expect(memory.kept()?.pending).toBeUndefined();
    });

    it("logins says a connection that waits by its code, never its secret, and logout forgets it", async () => {
      const { cli } = fakeConsole({ "DELETE /api/v1/me/token": { status: 204 } });
      const time = clock();
      const memory = memoryStore({
        ...one(ORIGIN, "cns_t_secret"),
        pending: [
          { ...PENDING, url: "https://other.test", page: "https://other.test/connect/ABCD-EFGH" },
          { ...PENDING, url: "https://old.test", expiresAt: "2026-10-09T09:00:00.000Z" },
        ],
      });
      const listed = await cli("logins", { store: memory.store, ...time });
      expect(listed.out()).toBe(
        "https://console.test  alice  (default)\n" +
          `https://other.test  waits for a person to approve the code ABCD-EFGH, until ${SAME_YEAR}: console login --url https://other.test\n`,
      );
      const json = await cli("logins --json", { store: memory.store, ...time });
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
      await cli(`logout --url ${ORIGIN}`, { store: waiting.store, ...time });
      expect(waiting.kept()).toBeUndefined();
      // With nobody signed in, a connection that waited is forgotten all the same.
      const only = memoryStore({ default: undefined, logins: [], pending: [PENDING] });
      const o = await cli("logout", { store: only.store, ...time });
      expect(o.out()).toContain("the connection that waited for a person is forgotten");
      expect(only.kept()).toBeUndefined();
      // A token given by hand at a console ends the connection that waited there.
      const byHand = memoryStore({ default: undefined, logins: [], pending: [PENDING] });
      await fakeConsole({ ...NO_PROJECTS, "GET /api/v1/me": { body: ME } }).cli(
        `login --url ${ORIGIN} --token-stdin`,
        { store: byHand.store, readStdin: async () => "cns_t_new\n", ...time },
      );
      expect(byHand.kept()?.pending).toBeUndefined();
    });

    it("logout forgets the connection that waits at a console nobody is signed in to, and what is kept anew carries none whose code ran out", async () => {
      const there = { ...PENDING, url: OTHER, page: `${OTHER}/connect/ABCD-EFGH` };
      const { calls, cli, refuses } = fakeConsole({
        ...NO_PROJECTS,
        "GET /api/v1/me": {
          body: { ...ME, workspace: { ...ME.workspace, timeZone: "Asia/Seoul" } },
        },
      });
      const time = clock();
      // Signed in at one console, with a connection that waits at another: signing out of the
      // other leaves no secret of it here, though nobody is signed in there.
      const memory = memoryStore({ ...one(ORIGIN, "cns_t_secret"), pending: [there] });
      const h = await cli(`logout --url ${OTHER}`, { store: memory.store, ...time });
      expect(h.out()).toBe(
        "Nobody is signed in here at https://other.test; the connection that waited for a person there is forgotten.\n",
      );
      expect(memory.kept()).toEqual(one(ORIGIN, "cns_t_secret"));
      // Nothing was asked of either console: no token was given up.
      expect(calls).toHaveLength(0);
      // With nothing waiting there, it is the refusal it was, and nothing is written.
      await refuses(
        `logout --url ${OTHER}`,
        "Nobody is signed in here at https://other.test: nothing to forget.",
        { exit: EXIT.failed, store: memory.store, ...time },
      );
      expect(memory.kept()).toEqual(one(ORIGIN, "cns_t_secret"));
      // The same where an account is named that is not signed in there.
      const named = memoryStore({
        ...one(OTHER, "cns_t_other", "alice"),
        pending: [there],
      });
      const n = await cli(`logout --url ${OTHER} --account bob`, {
        store: named.store,
        ...time,
      });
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
      await cli("whoami", { store: stale.store, ...time });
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
        const { cli } = fakeConsole({
          "POST /api/v1/connect": { status: 201, body: { ...CONNECTION, ...hostile } },
        });
        const memory = memoryStore(elsewhere);
        const h = await cli(`login --url ${ORIGIN}`, {
          store: memory.store,
          terminal: false,
          ...clock(),
          exit: EXIT.failed,
        });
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
        ...NO_PROJECTS,
        "GET /api/v1/me": { body: ME },
        "DELETE /api/v1/me/token": { status: 204 },
      });
      const before = { ...one(ORIGIN, "cns_t_before"), pending: [PENDING] };
      const waiting = memoryStore(before);
      const l = await long.cli(`login --url ${ORIGIN}`, {
        store: waiting.store,
        terminal: false,
        ...clock(),
        exit: EXIT.failed,
      });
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
      await named.refuses(
        `login --url ${ORIGIN} --token-stdin`,
        "answered what the command cannot keep",
        {
          exit: EXIT.failed,
          store: byHand.store,
          readStdin: async () => "cns_t_new\n",
          ...clock(),
        },
      );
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
    const { calls, cli } = fakeConsole({
      "POST /api/v1/connect": { status: 201, body: CONNECTION },
      "POST /api/v1/connect/claim": [
        { status: 202, body: { status: "pending", expiresAt: WHEN } },
        { body: { status: "signed_in", session, secret: "cns_a_handed" } },
      ],
      ...NO_PROJECTS,
      "GET /api/v1/me": { body: itself },
    });
    const memory = memoryStore();
    const h = await cli(`login --url ${ORIGIN} --self --agent console`, {
      store: memory.store,
      hostname: "mac-mini",
    });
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
      ...NO_PROJECTS,
      "GET /api/v1/me": { body: itself },
    });
    const under = memoryStore();
    const begun = await unattended.cli(`login --url ${ORIGIN} --self`, {
      store: under.store,
      terminal: false,
    });
    const agentRead = await unattended.cli(`login --url ${ORIGIN} --self`, {
      store: under.store,
      terminal: false,
    });
    expect(agentRead.out()).toBe(
      "Signed in to Acme at https://console.test as @mira (mira@acme.example, member), the account itself, the default console here: what this command does, mira@acme.example does, and no agent is named beside it. The session is kept while it is used; its secret is kept on this machine by the command, and never shown.\n" +
        "Only a project's checkout is bound to it: console use <key> (console projects lists them).\n",
    );
    const byHand = await fakeConsole({ ...NO_PROJECTS, "GET /api/v1/me": { body: ME } }).cli(
      `login --url ${ORIGIN} --token-stdin`,
      { store: memoryStore().store, readStdin: async () => "cns_t_new\n", terminal: false },
    );
    expect(byHand.out()).toContain(
      "The token is kept on this machine by the command, and never shown.\n",
    );
    const read = await cli("logins", { store: under.store, terminal: false });
    for (const said of [begun, agentRead, byHand, read]) {
      expect(said.out() + said.err()).not.toContain("credentials.json");
      expect(said.out() + said.err()).not.toContain("/home/alice");
    }
    // What is kept is presented as a token is, and the listings say what it is.
    const listed = await cli("logins", { store: memory.store });
    expect(listed.out()).toBe(
      "https://console.test  mira@acme.example  as the account itself  since 1970-01-01  (default)\n",
    );
    const who = await cli("whoami", { store: memory.store });
    expect(new Headers(calls.at(-1)?.init?.headers).get("authorization")).toBe(
      "Bearer cns_a_handed",
    );
    expect(who.out()).toContain(
      "@mira (mira@acme.example, member) at Acme, https://console.test; no project named here, and you are in none yet; signed in as the account itself",
    );
    // Its desk names no project, and the help sends an agent here for where the skill is.
    expect(who.out()).toContain(
      'A task is worked by taking it, nothing read first: console take <number> prints the task, the rules and a run\'s commands. Work with no task: console task new "<title>" --take. For what a take leaves unsaid: the skill working-the-board, in the skills folder of the package @skillcdn/console, which this build has none of beside it.',
    );
    // A login without --self asks for nothing in particular: an agent's token, as it always was.
    await cli(`login --url ${ORIGIN}`, { store: memoryStore().store, hostname: "laptop" });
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
    const { cli } = fakeConsole({
      "GET /api/v1/me/manager": [
        { body: { manager: boss, administrators: [admin] } },
        { body: { manager: null, administrators: [admin] } },
        { body: { manager: { ...boss, status: "deactivated" }, administrators: [admin] } },
      ],
    });
    const reporting = await cli("manager");
    expect(reporting.out()).toBe("You report to: jane  (member)\n");
    const nobody = await cli("manager");
    expect(nobody.out()).toBe(
      "You report to nobody.\nThe administrators, who stand in:\n  tom  Tom, Founder  (admin)\n",
    );
    // A manager who is out is named still, with whoever stands in.
    const out = await cli("manager");
    expect(out.out()).toBe(
      "You report to: jane  (member, deactivated)\nThe administrators, who stand in:\n  tom  Tom, Founder  (admin)\n",
    );
  });

  it("signs out: gives the token up at the console and forgets it here, and forgets it when the console is out of reach", async () => {
    const { calls, cli } = fakeConsole({ "DELETE /api/v1/me/token": { status: 204 } });
    const memory = memoryStore(one(ORIGIN, "cns_t_kept"));
    const h = await cli("logout", { store: memory.store });
    expect(calls.map((call) => call.key)).toEqual(["DELETE /api/v1/me/token"]);
    expect(new Headers(calls[0]?.init?.headers).get("authorization")).toBe("Bearer cns_t_kept");
    expect(memory.kept()).toBeUndefined();
    expect(h.out()).toContain("given up at the console and forgotten here");
    const away = memoryStore(one(ORIGIN, "cns_t_kept"));
    const down = await cliAt(
      async () => {
        throw new TypeError("fetch failed");
      },
      "logout",
      { store: away.store },
    );
    expect(away.kept()).toBeUndefined();
    expect(down.out()).toContain("could not be reached");
    expect(down.out()).toContain("Agents page");
    const nobody = await cli("logout", { env: {} });
    expect(nobody.out()).toContain("nothing to forget");
    // The console keeps the token of a person who is out, for when they are back (ADR-0044).
    const refusing = fakeConsole({
      "DELETE /api/v1/me/token": refusalOf(403, "auth.deactivated", "The person is deactivated."),
    });
    const kept = memoryStore(one(ORIGIN, "cns_t_kept"));
    const outside = await refusing.cli("logout", { store: kept.store });
    expect(kept.kept()).toBeUndefined();
    expect(outside.out()).toContain("keeps the token while the person is out");
    expect(h.out() + down.out() + outside.out()).not.toContain("cns_");
  });

  it("works in the project the flag, the environment or the directory names, and says so when none does", async () => {
    const { calls, cli } = fakeConsole({
      [`GET ${IN}/tasks?open=true&limit=50&offset=0&brief=true`]: pageOf(TASK),
      "GET /api/v1/projects/ops/tasks?open=true&limit=50&offset=0&brief=true": pageOf(),
      "GET /api/v1/projects/dir/tasks?open=true&limit=50&offset=0&brief=true": pageOf(),
      "GET /api/v1/projects": {
        body: { items: [PROJECT, { ...PROJECT, key: "ops", name: "Ops" }] },
      },
    });
    await cli("tasks --project ops");
    expect(calls.at(-1)?.key).toBe(
      "GET /api/v1/projects/ops/tasks?open=true&limit=50&offset=0&brief=true",
    );
    await cli("tasks", { env: UNBOUND, directory: memoryDirectory({ project: "dir" }).store });
    expect(calls.at(-1)?.key).toBe(
      "GET /api/v1/projects/dir/tasks?open=true&limit=50&offset=0&brief=true",
    );
    const none = await cli("tasks", { env: UNBOUND, exit: EXIT.failed });
    // The projects there are to name, so that no list is asked for next.
    expect(none.err()).toBe(
      "Say which project, --project <key>: web, ops. For every command in this folder: console use <key>.\n",
    );
  });

  it("lists the projects, and keeps the one to work in with the directory", async () => {
    const { cli, refuses } = fakeConsole({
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
    const listed = await cli("projects");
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
      const none = await empty.cli("projects");
      expect(none.out(), role).toBe(said);
      // A command that needs one says so at once: there is none to name.
      const board = await empty.cli("tasks", { env: UNBOUND, exit: EXIT.failed });
      expect(board.err(), role).toBe(said);
    }
    const directory = memoryDirectory();
    const used = await cli("use web", { env: UNBOUND, directory: directory.store });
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
    await refuses("use nothing", "not_found", { exit: EXIT.failed });
    const who = await fakeConsole({
      "GET /api/v1/me": { body: ME },
      [`GET ${IN}`]: { body: PROJECT },
    }).cli("whoami");
    expect(who.out()).toBe(
      `alice (member) at Acme, ${ORIGIN}; project web (The web app), named by CONSOLE_PROJECT\nA task is worked by taking it, nothing read first: console take <number> prints the task, the rules and a run's commands. Work with no task: console task new "<title>" --take. For what a take leaves unsaid: the skill working-the-board, in the skills folder of the package @skillcdn/console, which this build has none of beside it.\nThis command is of a version it does not know; the console is 0.1.18 and takes >=0.1.18 <0.2.0; this command works with a console from 0.0.0 on.\n`,
    );
  });
});

describe("the consoles the command is signed in to (ADR-0027)", () => {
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
  /** The same, with a second account at the other. */
  const three: Credentials = {
    ...both,
    logins: [
      ...both.logins,
      { url: OTHER, account: "bob", token: "cns_t_bob", agent: undefined, since: undefined },
    ],
  };
  /** Two accounts at one console. */
  const two: Credentials = {
    default: ORIGIN,
    logins: [
      { url: ORIGIN, account: "alice", token: "cns_t_alice", agent: undefined, since: undefined },
      { url: ORIGIN, account: "bob", token: "cns_t_bob", agent: undefined, since: undefined },
    ],
  };
  const tasks = {
    [`GET ${IN}/tasks?open=true&limit=50&offset=0&brief=true`]: pageOf(TASK),
  };

  it("sends a token only to the console that issued it, as the directory, the flag or the default names it", async () => {
    const { fetch, first, second } = twoConsoles(tasks);
    // The directory bound to the other console: its token goes there, and nothing goes to the first.
    const bound = await cliAt(fetch, "tasks", {
      store: memoryStore(both).store,
      directory: memoryDirectory({ project: "web", url: OTHER }).store,
    });
    expect(first).toHaveLength(0);
    expect(new Headers(second[0]?.init?.headers).get("authorization")).toBe("Bearer cns_t_second");
    // The default console, with nothing in the directory but the project.
    const plain = await cliAt(fetch, "tasks", {
      store: memoryStore(both).store,
      directory: memoryDirectory({ project: "web" }).store,
    });
    expect(new Headers(first.at(-1)?.init?.headers).get("authorization")).toBe(
      "Bearer cns_t_first",
    );
    // A console nobody is signed in to here gets no request, whatever token is kept for another.
    const elsewhere = await cliAt(fetch, "whoami --url https://third.test", {
      store: memoryStore(both).store,
      exit: EXIT.failed,
    });
    expect(elsewhere.err()).toContain("Nobody is signed in here at https://third.test");
    expect(elsewhere.err()).toContain("console login --url https://third.test");
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(1);
    // A directory bound to a console nobody is signed in to says so, naming the directory.
    const stranded = await cliAt(fetch, "tasks", {
      store: memoryStore(one(ORIGIN, "cns_t_first")).store,
      directory: memoryDirectory({ project: "web", url: OTHER }).store,
      exit: EXIT.failed,
    });
    expect(stranded.err()).toContain(`This directory works at ${OTHER}`);
    expect(second).toHaveLength(1);
    // Half of the environment's pair is no credential at all.
    const half = await cliAt(fetch, "tasks", {
      env: { CONSOLE_URL: ORIGIN },
      store: memoryStore(both).store,
      exit: EXIT.failed,
    });
    expect(half.err()).toContain("Both CONSOLE_URL and CONSOLE_TOKEN");
    // The environment's token goes to the environment's console, and to no other.
    await cliAt(fetch, "tasks", {
      env: { CONSOLE_URL: ORIGIN, CONSOLE_TOKEN: "cns_t_env" },
      store: memoryStore(both).store,
      directory: memoryDirectory({ project: "web", url: OTHER }).store,
    });
    expect(new Headers(first.at(-1)?.init?.headers).get("authorization")).toBe("Bearer cns_t_env");
    expect(second).toHaveLength(1);
    expect(
      [bound.out(), plain.out(), elsewhere.err(), stranded.err(), half.err()].join(),
    ).not.toContain("cns_t_");
  });

  it("tells two accounts at one console apart by --account or by the directory, and asks when nothing says which", async () => {
    const { fetch, first } = twoConsoles(tasks);
    const unsaid = await cliAt(fetch, "tasks", {
      store: memoryStore(two).store,
      directory: memoryDirectory({ project: "web" }).store,
      exit: EXIT.failed,
    });
    expect(unsaid.err()).toContain(
      "Several accounts are signed in at https://console.test (alice, bob)",
    );
    expect(unsaid.err()).toContain("--account <login>");
    expect(first).toHaveLength(0);
    await cliAt(fetch, "tasks --account bob", {
      store: memoryStore(two).store,
      directory: memoryDirectory({ project: "web" }).store,
    });
    expect(new Headers(first.at(-1)?.init?.headers).get("authorization")).toBe("Bearer cns_t_bob");
    await cliAt(fetch, "tasks", {
      store: memoryStore(two).store,
      directory: memoryDirectory({ project: "web", account: "alice" }).store,
    });
    expect(new Headers(first.at(-1)?.init?.headers).get("authorization")).toBe(
      "Bearer cns_t_alice",
    );
    const nobody = await cliAt(fetch, "tasks", {
      store: memoryStore(two).store,
      directory: memoryDirectory({ project: "web", account: "carol" }).store,
      exit: EXIT.failed,
    });
    expect(nobody.err()).toContain("as carol");
    // `agent <handle>` takes a service with a name by the same flag: a login kept here is, as
    // on every command, the account it goes as, and the lines it prints say it.
    const [account] = accounts("mira")["GET /api/v1/agents"].body.items;
    const mira = twoConsoles({
      ...accounts("mira"),
      "GET /api/v1/agents/mira": { body: account },
      "GET /api/v1/agents/mira/listens": NO_LISTENS,
      "GET /api/v1/agents/mira/wakes": NO_WAKES,
      "GET /api/v1/agents/mira/turns?since=1970-01-01T00%3A00%3A00.000Z&limit=1": NO_TURNS,
    });
    await cliAt(mira.fetch, "agent mira --account bob", { store: memoryStore(two).store });
    expect(new Headers(mira.first.at(-1)?.init?.headers).get("authorization")).toBe(
      "Bearer cns_t_bob",
    );
    const neither = await cliAt(mira.fetch, "agent mira --account carol", {
      store: memoryStore(three).store,
      exit: EXIT.usage,
    });
    expect(neither.err()).toContain("--account github=acme-mira");
  });

  it("says at a sign-in which console stays the default here, and names this one on the lines to be run next", async () => {
    const signIn = { ...NO_PROJECTS, "GET /api/v1/me": { body: ME } };
    const { fetch } = twoConsoles(signIn);
    const typed = { readStdin: async () => "cns_t_new\n" };
    const second = await cliAt(fetch, `login --url ${OTHER} --token-stdin`, {
      ...typed,
      store: memoryStore(one(ORIGIN, "cns_t_first")).store,
    });
    expect(second.out()).toBe(
      `Signed in to Acme at ${OTHER} as alice (member). The token is kept in /home/alice/.config/skillcdn-console/credentials.json.\nThe default console here stays ${ORIGIN}: a command goes there unless it says --url ${OTHER}, or its directory is bound to this one.\nOnly a project's checkout is bound to it: console use <key> --url ${OTHER} (console projects --url ${OTHER} lists them).\n`,
    );
    // Made the default, or the only one there is, it needs no naming.
    for (const [args, before] of [
      [`login --url ${OTHER} --token-stdin --default`, one(ORIGIN, "cns_t_first")],
      [`login --url ${OTHER} --token-stdin`, undefined],
    ] as const) {
      const first = await cliAt(fetch, args, { ...typed, store: memoryStore(before).store });
      expect(first.out()).toContain(`at ${OTHER} as alice (member), the default console here.`);
      expect(first.out()).toContain("bound to it: console use <key> (console projects lists them)");
      expect(first.out()).not.toContain(" stays ");
    }
    // The default was signed out of and two are left: none is, and nothing is said to stay.
    const none = await cliAt(fetch, `login --url ${OTHER} --token-stdin`, {
      ...typed,
      store: memoryStore({ ...one(ORIGIN, "cns_t_first"), default: undefined }).store,
    });
    expect(none.out()).toContain(
      `\nNo console is the default here: a command says --url ${OTHER}, or its directory is bound to this one.\n`,
    );
    expect(none.out()).toContain(`console use <key> --url ${OTHER} (`);
  });

  it("names the console a command was told on the lines it prints to be run next", async () => {
    const OPS = { ...PROJECT, key: "ops", name: "Operations", role: "owner" };
    const waiting = { key: "wake", at: WHEN, text: "Look again.", createdAt: WHEN };
    const signal = {
      number: 7,
      kind: "wake",
      by: null,
      agent: null,
      plugin: null,
      source: "board",
      key: "#412",
      text: "",
      set: null,
      attachments: [],
      at: WHEN,
    };
    const agent = {
      person: { ...PERSON, login: "acme-mira", kind: "agent", handle: "mira", name: "Mira" },
      manager: null,
      supervised: true,
      state: null,
      runner: null,
      firstSignIn: "login",
    };
    const rows: readonly (readonly [string, Record<string, Answer>, readonly string[]])[] = [
      [
        "project new ops Operations",
        { "POST /api/v1/projects": { status: 201, body: OPS } },
        ["To work in it from this directory: console use ops"],
      ],
      [
        "projects",
        {
          "GET /api/v1/projects": { body: { items: [] } },
          "GET /api/v1/me": { body: { ...ME, person: { ...PERSON, role: "admin" } } },
        },
        ['Make one: console project new <key> "<name>"'],
      ],
      [
        "project archive ops",
        { "POST /api/v1/projects/ops/archive": { body: { ...OPS, archivedAt: WHEN } } },
        ["To bring it back: console project restore ops"],
      ],
      [
        "agent new mira --login acme-mira",
        { "GET /api/v1/me": { body: ME }, "POST /api/v1/agents": { status: 201, body: agent } },
        ["console member add acme-mira --project <key>", "console agent invite mira"],
      ],
      [
        "agent signals me --limit 1",
        {
          "GET /api/v1/agents/me/signals?limit=1": {
            body: { items: [signal], more: true, delivered: 7 },
          },
          "GET /api/v1/agents/me/wakes": { body: { items: [] } },
        },
        ["More before: console agent signals me --before 7"],
      ],
      [
        "agent wake me --in 30",
        {
          "GET /api/v1/me": { body: ME },
          "POST /api/v1/agents/me/wakes": { status: 201, body: { signal: null, kept: waiting } },
        },
        ["Take it away: console agent wake me --cancel"],
      ],
    ];
    for (const [args, table, lines] of rows) {
      for (const [flag, at, needed = flag, kept = both] of [
        ["", ORIGIN],
        [` --url ${OTHER}`, OTHER],
        // No more than the next one needs: the one account there, or the default, is reached
        // without being named, and one of two at a console is not.
        [` --url ${OTHER} --account alice`, OTHER, ` --url ${OTHER}`],
        [` --url ${ORIGIN} --account alice`, ORIGIN, ""],
        [` --url ${OTHER} --account alice`, OTHER, undefined, three],
      ] as const) {
        const { fetch, first, second } = twoConsoles(table);
        const ran = await cliAt(fetch, `${args}${flag}`, { store: memoryStore(kept).store });
        for (const line of lines) {
          expect(ran.out()).toContain(`${line}${needed}`);
          expect(ran.out().includes(`${line} --url`), args).toBe(needed !== "");
          expect(ran.out().includes(`${line}${needed} --account`), args).toBe(false);
        }
        expect(at === ORIGIN ? second : first, args).toEqual([]);
      }
    }
    // Named by the directory or by the environment, the console is named for the next one too.
    const { fetch } = twoConsoles(rows[0]?.[1] ?? {});
    for (const over of [
      {
        store: memoryStore(both).store,
        directory: memoryDirectory({ project: "web", url: OTHER }).store,
      },
      { env: { CONSOLE_URL: OTHER, CONSOLE_TOKEN: "cns_t_env" } },
    ]) {
      const ran = await cliAt(fetch, "project new ops Operations", over);
      expect(ran.out()).toMatch(/: console use ops\n$/);
    }
  });

  it("names the console it asked where a project is not found there", async () => {
    const gone = refusalOf(404, "project.not_found", "The project was not found.");
    const { fetch } = twoConsoles({
      "GET /api/v1/projects/trial": gone,
      "GET /api/v1/me": { body: ME },
    });
    for (const [flag, at] of [
      ["", ORIGIN],
      [` --url ${OTHER}`, OTHER],
    ] as const) {
      // Said where it is not the default: the next one goes to the console this one asked.
      const used = await cliAt(fetch, `use trial${flag}`, {
        store: memoryStore(both).store,
        exit: EXIT.failed,
      });
      expect(used.err()).toBe(
        `project.not_found: The project was not found.\nNo project has this key at ${at}, or it is not yours to see. console projects${flag} lists the projects you may work in there.\n`,
      );
    }
    // A directory's own key, asked of a console the command was told: what is run next asks there.
    const bound = await cliAt(fetch, `whoami --url ${OTHER}`, {
      store: memoryStore(both).store,
      directory: memoryDirectory({ project: "trial", url: ORIGIN }).store,
      exit: EXIT.failed,
    });
    expect(bound.err()).toContain(`project.not_found: ${OTHER} has no project trial, `);
    expect(bound.err()).toContain(
      `console member add alice --project trial --url ${OTHER}. Where the key is wrong, `,
    );
    expect(bound.err()).toContain(
      `with console use <key> --url ${OTHER}; console projects --url ${OTHER} lists `,
    );
  });

  it("lists the logins without a token, signs out of one console, and keeps the rest", async () => {
    const { fetch, first, second } = twoConsoles({ "DELETE /api/v1/me/token": { status: 204 } });
    const memory = memoryStore(both);
    const listed = await cliAt(fetch, "logins", { store: memory.store });
    expect(listed.out()).toBe(
      `${ORIGIN}  alice  (default)\n${OTHER}  alice  Codex  since ${WHEN.slice(0, 10)}\n`,
    );
    const asJson = await cliAt(fetch, "logins --json", { store: memory.store });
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
    const out = await cliAt(fetch, `logout --url ${OTHER}`, { store: memory.store });
    expect(first).toHaveLength(0);
    expect(second.map((call) => call.key)).toEqual(["DELETE /api/v1/me/token"]);
    expect(new Headers(second[0]?.init?.headers).get("authorization")).toBe("Bearer cns_t_second");
    expect(memory.kept()).toEqual({ default: ORIGIN, logins: [both.logins[0]] });
    expect(out.out()).toContain(`Signed out of ${OTHER} as alice`);
    // With several consoles, no default and nothing to say which, the command asks rather than guessing.
    const several = await cliAt(fetch, "logout", {
      store: memoryStore({ ...both, default: undefined }).store,
      exit: EXIT.failed,
    });
    expect(several.err()).toContain("console logout --url <origin>");
    // Nothing kept for the console named: nothing to forget, and no request.
    const none = await cliAt(fetch, "logout --url https://third.test", {
      store: memoryStore(both).store,
      exit: EXIT.failed,
    });
    expect(none.err()).toContain("nothing to forget");
    expect(second).toHaveLength(1);
  });

  it("signs out of the one account named where several are signed in at a console, and of none unasked", async () => {
    const { calls, cli, refuses } = fakeConsole({ "DELETE /api/v1/me/token": { status: 204 } });
    const memory = memoryStore(two);
    await refuses(
      "logout",
      `Several accounts are signed in at ${ORIGIN} (alice, bob); say which: console logout --url ${ORIGIN} --account <login>`,
      { exit: EXIT.failed, store: memory.store },
    );
    expect(memory.kept()).toEqual(two);
    expect(calls).toEqual([]);
    const out = await cli("logout --account bob", { store: memory.store });
    expect(out.out()).toContain(`Signed out of ${ORIGIN} as bob`);
    expect(calls.map((call) => new Headers(call.init?.headers).get("authorization"))).toEqual([
      "Bearer cns_t_bob",
    ]);
    expect(memory.kept()).toEqual({ default: ORIGIN, logins: [two.logins[0]] });
  });

  it.each([
    "console.test",
    "/console",
    "https://console.test/board",
    "http://console.test",
    "ftp://console.test",
  ])(
    "asks nothing of a console a directory's file names as %s, which is no origin",
    async (url) => {
      const { calls, refuses } = fakeConsole({});
      await refuses(
        "tasks",
        `.skillcdn-console.json names a console that is not an origin: ${url}`,
        {
          exit: EXIT.failed,
          store: memoryStore(one(ORIGIN, "cns_t_kept")).store,
          directory: memoryDirectory({ project: "web", url }).store,
        },
      );
      expect(calls).toEqual([]);
    },
  );

  it("binds a directory to the console and the account it used, and never to a token", async () => {
    const { fetch } = twoConsoles({ [`GET ${IN}`]: { body: PROJECT } });
    const directory = memoryDirectory();
    const other = await cliAt(fetch, `use web --url ${OTHER}`, {
      store: memoryStore(both).store,
      directory: directory.store,
    });
    expect(directory.kept()).toEqual({ project: "web", url: OTHER });
    expect(other.out()).toContain(
      `Working in The web app (web) at ${OTHER} from this directory on`,
    );
    // The default console is named too (ADR-0112): what is the default on this machine is
    // another console's on the next, and a file that said only the project would follow it there.
    const plain = memoryDirectory();
    const first = await cliAt(fetch, "use web", {
      store: memoryStore(both).store,
      directory: plain.store,
    });
    expect(plain.kept()).toEqual({ project: "web", url: ORIGIN });
    expect(first.out()).toContain(
      `Working in The web app (web) at ${ORIGIN} from this directory on`,
    );
    // Two accounts at a console: the one asked for is named, and only when it is asked for.
    const named = memoryDirectory();
    const asBob = await cliAt(fetch, "use web --account bob", {
      store: memoryStore(two).store,
      directory: named.store,
    });
    expect(named.kept()).toEqual({ project: "web", url: ORIGIN, account: "bob" });
    expect(asBob.out()).toContain(`at ${ORIGIN} as bob from this directory on`);
    // A directory that named its account before keeps it when it is bound anew; one that named
    // none gains none, so that a file to be committed never carries somebody's account unasked.
    await cliAt(fetch, "use web", { store: memoryStore(two).store, directory: named.store });
    expect(named.kept()).toEqual({ project: "web", url: ORIGIN, account: "bob" });
    const one = memoryDirectory();
    await cliAt(fetch, "use web", { store: memoryStore(both).store, directory: one.store });
    expect(one.kept()).toEqual({ project: "web", url: ORIGIN });
    expect(JSON.stringify([directory.kept(), plain.kept(), named.kept()])).not.toContain("cns_t_");
  });

  describe("the project a directory names (ADR-0112)", () => {
    const LINES =
      'A task is worked by taking it, nothing read first: console take <number> prints the task, the rules and a run\'s commands. Work with no task: console task new "<title>" --take. For what a take leaves unsaid: the skill working-the-board, in the skills folder of the package @skillcdn/console, which this build has none of beside it.\nThis command is of a version it does not know; the console is 0.1.18 and takes >=0.1.18 <0.2.0; this command works with a console from 0.0.0 on.\n';
    const table = { "GET /api/v1/me": { body: ME }, [`GET ${IN}`]: { body: PROJECT } };
    const pair = UNBOUND;
    const found = { store: memoryDirectory({ project: "web" }).store };
    /** A directory bound by the file of one above it. */
    const above: DirectoryStore = {
      load: async () => ({ project: "web", url: ORIGIN, directory: "/work" }),
      save: found.store.save,
    };
    /** A directory bound to a project the console does not have, or does not show. */
    const stale: DirectoryStore = {
      load: async () => ({ project: "elsewhere", directory: "/work/app" }),
      save: found.store.save,
    };
    // The first is for an owner to run, whose own default console is not known here.
    const TWO_CASES =
      "Where the project is there and you are not in it, one of its owners lists you: console member add alice --project elsewhere --url https://console.test. Where the key is wrong, the directory is bound to the right one, the key the repository's agreement names or the one the person says, with console use <key>; console projects lists the projects you may work in at this console.\n";
    /** A console that shows nothing of that project, whatever is asked of it. */
    const unseen = (): CliIo["fetch"] => {
      const { fetch } = fakeConsole({
        "GET /api/v1/me": { body: ME },
        [`GET /api/v1/decisions/${DECISION.id}`]: {
          body: {
            project: { key: "hr", name: "HR", color: null, symbol: null, glyph: null, icon: null },
            decision: DECISION,
            mayAnswer: true,
          },
        },
      });
      return async (url, init) =>
        url.includes("/api/v1/projects/elsewhere")
          ? Response.json(
              { error: { code: "project.not_found", message: "The project was not found." } },
              { status: 404 },
            )
          : fetch(url, init);
    };
    const kept = memoryStore(one(ORIGIN, "cns_t_kept")).store;

    it("is asked of the console, and said with where its key came from", async () => {
      // Named by the directory's file: the directory that holds it is said, since a file of a
      // folder above the checkout is the one nobody looks for.
      const { calls, cli } = fakeConsole(table);
      const fromFile = await cli("whoami", { env: pair, directory: above });
      expect(fromFile.out()).toBe(
        `alice (member) at Acme, ${ORIGIN}; project web (The web app), named by .skillcdn-console.json in /work\n${LINES}`,
      );
      expect(calls.map((call) => call.key)).toEqual(["GET /api/v1/me", `GET ${IN}`]);
      // A store that keeps no files says the file alone.
      const plain = await cli("whoami", { env: pair, directory: found.store });
      expect(plain.out()).toContain(
        "; project web (The web app), named by .skillcdn-console.json\n",
      );
      // The environment wins over the file, and the flag over both; each is named as what decided.
      const fromEnvironment = await cli("whoami", { directory: above });
      expect(fromEnvironment.out()).toContain(
        "; project web (The web app), named by CONSOLE_PROJECT\n",
      );
      const fromFlag = await cli("whoami --project web", {
        env: { ...pair, CONSOLE_PROJECT: "ops" },
        directory: above,
      });
      expect(fromFlag.out()).toContain("; project web (The web app), named by --project\n");
      // --json carries the key as before, and the name and the source beside it.
      const json = await cli("whoami --json", { env: pair, directory: above });
      expect(JSON.parse(json.out())).toMatchObject({
        project: "web",
        projectName: "The web app",
        projectSource: { kind: "directory", directory: "/work" },
      });
    });

    it("is, where none is named, one of those whoami names, or the only one there is (ADR-0112)", async () => {
      const said = async (projects: Answer) => {
        const { cli } = fakeConsole({ ...table, "GET /api/v1/projects": projects });
        const words = await cli("whoami", { env: pair });
        const json = await cli("whoami --json", { env: pair });
        const { project, projectName, projectSource, onlyProject } = JSON.parse(json.out());
        return { words: words.out(), json: { project, projectName, projectSource, onlyProject } };
      };
      const none = { project: null, projectName: null, projectSource: null, onlyProject: null };
      const several = await said(pageOf(PROJECT, { ...PROJECT, key: "ops" }));
      expect(several.words).toBe(
        `alice (member) at Acme, ${ORIGIN}; no project named here: --project <key>, of web, ops\n${LINES}`,
      );
      expect(several.json).toEqual(none);
      // The only one is no binding: an agreement sends its agents to the board where this names a
      // project, and a folder that is bound to none names none, by its words and to a program.
      const only = await said(pageOf(PROJECT));
      expect(only.words).toBe(
        `alice (member) at Acme, ${ORIGIN}; no project named here: a command on the board works in web, the only one you may work in\n${LINES}`,
      );
      expect(only.json).toEqual({ ...none, onlyProject: "web" });
      const no = await said(pageOf());
      expect(no.words).toContain("; no project named here, and you are in none yet\n");
      expect(no.json).toEqual(none);
      // A console that does not say which there are leaves the rest of the answer as it is.
      const unsaid = await said(refusalOf(503, "http.unavailable", "Not now."));
      expect(unsaid.words).toContain("; no project named here\n");
      expect(unsaid.json).toEqual(none);
    });

    it("is named by a sign-in as what a checkout is bound to, where there are some", async () => {
      const { cli } = fakeConsole({
        "GET /api/v1/me": { body: ME },
        "GET /api/v1/projects": pageOf(PROJECT, { ...PROJECT, key: "ops" }),
      });
      const h = await cli(`login --url ${ORIGIN} --token-stdin`, {
        store: memoryStore().store,
        readStdin: async () => "cns_t_new\n",
      });
      expect(h.out()).toContain(
        "Only a project's checkout is bound to it: console use <key>, of web, ops.\n",
      );
    });

    it("is said not to be there or not shown, and whoami ends as refused, or in the console's words where it refuses otherwise", async () => {
      // A project the console does not have, or does not show: who and where are still said, and
      // the command ends as refused, so that a check of the binding does not pass on a key alone.
      const gone = fakeConsole({
        "GET /api/v1/me": { body: ME },
        "GET /api/v1/projects/elsewhere": refusalOf(
          404,
          "project.not_found",
          "The project was not found.",
        ),
      });
      const missing = await gone.cli("whoami", { env: pair, directory: stale, exit: EXIT.failed });
      expect(missing.out()).toBe(
        `alice (member) at Acme, ${ORIGIN}; project elsewhere, named by .skillcdn-console.json in /work/app, which this console does not have or does not show you\n${LINES}`,
      );
      expect(missing.err()).toBe(
        `project.not_found: ${ORIGIN} has no project elsewhere, or it is not yours to see. The key is named by .skillcdn-console.json in /work/app.\n${TWO_CASES}`,
      );
      const missingJson = await gone.cli("whoami --json", {
        env: pair,
        directory: stale,
        exit: EXIT.failed,
      });
      expect(JSON.parse(missingJson.out())).toMatchObject({
        project: "elsewhere",
        projectName: null,
        projectSource: { kind: "directory", directory: "/work/app" },
      });
      expect(missingJson.err()).toContain("project.not_found: ");
      // Any other refusal of that request is the refusal itself, as of any command.
      const refusing = fakeConsole({
        "GET /api/v1/me": { body: ME },
        [`GET ${IN}`]: refusalOf(403, "auth.deactivated", "The person is out."),
      });
      await refusing.refuses("whoami", "auth.deactivated", { exit: EXIT.failed });
    });

    it("is said the same by every command that works in one, with the two things a person can do about it", async () => {
      // Every command that works in the project a directory or the environment names says the
      // same of one the console does not show: the key, the console, what named it, and the two
      // things a person can do about it, where the console's own line names none of them.
      for (const args of [["tasks"], ["rules"], ["task", "7"], ["take", "7"], ["skills"]]) {
        const refused = await cliAt(unseen(), args, {
          store: kept,
          directory: stale,
          exit: EXIT.failed,
        });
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
    });

    it("is mended where its key was said: in the environment, or on the command itself", async () => {
      // Named by the environment, the key is mended there; and a login the command does not know
      // is left for the person to fill in.
      const byEnvironment = await cliAt(unseen(), "tasks", {
        env: { ...pair, CONSOLE_PROJECT: "elsewhere" },
        exit: EXIT.failed,
      });
      expect(byEnvironment.err()).toBe(
        `project.not_found: ${ORIGIN} has no project elsewhere, or it is not yours to see. The key is named by CONSOLE_PROJECT.\nWhere the project is there and you are not in it, one of its owners lists you: console member add <your login> --project elsewhere --url ${ORIGIN}. Where the key is wrong, CONSOLE_PROJECT is set to the right one, the key the repository's agreement names or the one the person says, or unset; console projects lists the projects you may work in at this console.\n`,
      );
      // Named on the command itself, the key is in front of whoever typed it: the console's own words.
      const byFlag = await cliAt(unseen(), "tasks --project elsewhere", {
        env: pair,
        exit: EXIT.failed,
      });
      expect(byFlag.err()).toBe(
        `project.not_found: The project was not found.\nNo project has this key at ${ORIGIN}, or it is not yours to see. console projects lists the projects you may work in there.\n`,
      );
    });

    it("hides no decision from a directory whose own project is not seen", async () => {
      // A decision is still reached wherever it is, from a directory whose own project is not seen.
      const reaching = await cliAt(unseen(), `decision ${DECISION.id}`, {
        store: kept,
        directory: stale,
      });
      expect(reaching.out()).toContain(DECISION.question);
    });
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
    await cliAt(redirecting, "whoami", {
      store: memoryStore(one(ORIGIN, "cns_t_kept")).store,
      exit: EXIT.failed,
    });
    expect(calls).toEqual([{ url: `${ORIGIN}/api/v1/me`, redirect: "manual" }]);
    const { refuses } = fakeConsole({ "GET /api/v1/me": { body: ME } });
    await refuses("login --url http://console.test --token-stdin", "Not a safe origin", {
      store: memoryStore().store,
      readStdin: async () => "cns_t_x\n",
    });
    const local = await fakeConsole({
      "GET http://localhost:3000/api/v1/me": { body: ME },
      "GET http://localhost:3000/api/v1/projects": { body: { items: [] } },
    }).cli("whoami", { store: memoryStore(one("http://localhost:3000", "cns_t_local")).store });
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
    const { cli } = fakeConsole({ "GET /api/v1/me": { body: ME } });
    const h = await cli(`login --url ${ORIGIN} --token-stdin`, {
      store: broken,
      readStdin: async () => "cns_t_new\n",
      exit: EXIT.failed,
    });
    expect(h.err()).toContain("could not be read as one");
    expect(h.err()).toContain("Move it away");
  });
});
