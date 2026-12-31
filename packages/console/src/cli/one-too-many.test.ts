import { describe, expect, it } from "vitest";
import { EXIT } from "./cli.js";
import { ANSWERED, CONNECTION, DECISION, ME, PERSON, TOKEN, WHEN } from "./testing/board.js";
import {
  type Answer,
  accounts,
  cliAt,
  fakeConsole,
  IN,
  memoryStore,
  NO_LISTENS,
  NO_PROJECTS,
  NO_TURNS,
  ORIGIN,
  one,
  pageOf,
  refusalOf,
  SIGNED_IN,
} from "./testing/cli.js";

// A console that refuses one request as one too many (`429 request.limited`, ADR-0366) says
// nothing of what was asked: whoever goes on after it asks the same again when the console said,
// and whoever asks once says when to try again and ends. By a clock the command's pauses move.

const LIMITED: Answer = {
  ...refusalOf(429, "request.limited", "Too many requests in a short time."),
  headers: { "retry-after": "45", "console-version": "0.9.0" },
};
const SAID =
  "The console lets only so many requests through in a minute: going on in 45 seconds.\n";

/** A clock the command's own pauses move, and what each was. */
function clock() {
  const start = Date.parse("2026-10-09T09:50:00.000Z");
  let at = start;
  const slept: number[] = [];
  return {
    slept,
    /** How long it stood, in seconds. */
    stood: () => (at - start) / 1000,
    io: {
      now: () => at,
      sleep: async (ms: number) => {
        slept.push(ms);
        at += ms;
      },
    },
  };
}
const times = (calls: readonly { readonly key: string }[], key: string): number =>
  calls.filter((call) => call.key === key).length;

const CLAIM = "POST /api/v1/connect/claim";
const CONNECTED: Answer = { body: { status: "connected", token: TOKEN, secret: "cns_t_handed" } };

describe("a sign-in that waits for its person", () => {
  it("claims again when the console said, whatever its own pause is, and is signed in", async () => {
    const time = clock();
    const memory = memoryStore();
    const { calls, cli } = fakeConsole({
      "POST /api/v1/connect": { status: 201, body: CONNECTION },
      [CLAIM]: [LIMITED, CONNECTED],
      ...NO_PROJECTS,
      "GET /api/v1/me": { body: ME },
    });
    await cli(`login --url ${ORIGIN}`, { store: memory.store, hostname: "laptop", ...time.io });
    expect(memory.kept()?.logins).toMatchObject([{ token: "cns_t_handed" }]);
    expect(times(calls, CLAIM)).toBe(2);
    // The breath of its own before the first claim, and what the console said before the second.
    expect(time.slept).toEqual([1000, 45_000]);
  });

  it("keeps the token it was answered once, though asking whose it is was one too many", async () => {
    const time = clock();
    const memory = memoryStore();
    const { cli } = fakeConsole({
      "POST /api/v1/connect": { status: 201, body: CONNECTION },
      [CLAIM]: CONNECTED,
      ...NO_PROJECTS,
      "GET /api/v1/me": [LIMITED, { body: ME }],
    });
    const h = await cli(`login --url ${ORIGIN}`, {
      store: memory.store,
      hostname: "laptop",
      ...time.io,
    });
    expect(memory.kept()?.logins).toMatchObject([{ token: "cns_t_handed" }]);
    // The wait is said, once, where nobody asked for one.
    expect(h.err()).toBe(SAID);
  });

  it("waits no longer than the call was given, and leaves the connection for the next call", async () => {
    const time = clock();
    const memory = memoryStore({
      default: undefined,
      logins: [],
      pending: [
        {
          url: ORIGIN,
          secret: "cns_c_secret",
          code: "ABCD-EFGH",
          page: `${ORIGIN}/connect/ABCD-EFGH`,
          expiresAt: WHEN,
          interval: 1,
        },
      ],
    });
    const { calls, cli } = fakeConsole({
      [CLAIM]: [LIMITED, CONNECTED],
      ...NO_PROJECTS,
      "GET /api/v1/me": { body: ME },
    });
    const over = { store: memory.store, terminal: false, ...time.io };
    await cli(`login --url ${ORIGIN} --wait 20`, { ...over, exit: EXIT.waiting });
    expect(times(calls, CLAIM)).toBe(1);
    // It stood as long as it was given, and no longer: called again at once, it waits the rest.
    expect(time.stood()).toBe(20);
    expect(memory.kept()?.pending).toHaveLength(1);
    await cli(`login --url ${ORIGIN} --wait 60`, over);
    expect(memory.kept()?.logins).toMatchObject([{ token: "cns_t_handed" }]);
  });
});

describe("a wait for a decision", () => {
  const key = (seconds: number) => `GET ${IN}/decisions/${DECISION.id}?wait=${seconds}`;

  it("asks again when the console said, and prints the answer", async () => {
    const time = clock();
    const { calls, cli } = fakeConsole({
      [`GET ${IN}/decisions/${DECISION.id}`]: { body: DECISION },
      [key(50)]: [LIMITED, { body: ANSWERED }],
    });
    const h = await cli(`decision ${DECISION.id} --wait 100`, time.io);
    expect(h.out()).toContain("Answered: 2) Change it, by bob");
    expect(times(calls, key(50))).toBe(2);
    expect(time.stood()).toBe(45);
  });

  it("says that it waits still where its own time is over first", async () => {
    const time = clock();
    const { calls, cli } = fakeConsole({
      [`GET ${IN}/decisions/${DECISION.id}`]: { body: DECISION },
      [key(20)]: LIMITED,
    });
    const h = await cli(`decision ${DECISION.id} --wait 20`, { ...time.io, exit: EXIT.waiting });
    expect(h.out()).toContain("still waits for a person");
    expect(times(calls, key(20))).toBe(1);
    expect(time.stood()).toBe(20);
  });

  // A workspace whose agents only wait gives its place to another where a process holds many
  // (ADR-0360): the wait goes on, or an agent would take the refusal for the decision's.
  const AWAY: Answer = {
    ...refusalOf(503, "workspace.unavailable", "This workspace cannot be reached for now."),
    headers: { "retry-after": "5", "console-version": "0.9.0" },
  };

  it("asks again where the workspace cannot be reached for a moment, as often as that is so", async () => {
    const time = clock();
    const { calls, cli } = fakeConsole({
      [`GET ${IN}/decisions/${DECISION.id}`]: { body: DECISION },
      [key(50)]: [{ body: DECISION }, AWAY, AWAY, { body: ANSWERED }],
    });
    const h = await cli(`decision ${DECISION.id} --wait 100`, time.io);
    expect(h.out()).toContain("Answered: 2) Change it, by bob");
    expect(h.err()).toBe("");
    expect(times(calls, key(50))).toBe(4);
    expect(time.slept).toEqual([500, 5_000, 5_000]);
  });

  it("says that it waits still where the workspace cannot be reached for the whole of its time", async () => {
    const time = clock();
    const { cli } = fakeConsole({
      [`GET ${IN}/decisions/${DECISION.id}`]: { body: DECISION },
      [key(7)]: AWAY,
      [key(2)]: AWAY,
    });
    const h = await cli(`decision ${DECISION.id} --wait 7`, { ...time.io, exit: EXIT.waiting });
    expect(h.out()).toContain("still waits for a person");
    expect(time.stood()).toBe(7);
  });
});

describe("a command that is part of the way through", () => {
  it("removes the rest of what an outsider wrote when the console said", async () => {
    const time = clock();
    const none = { words: 0, counts: 0, signals: 0, events: 0, monthsAway: [], textsLeft: [] };
    const erase = "POST /api/v1/outsiders/erase";
    const { calls, cli } = fakeConsole({
      [erase]: [
        { body: { ...none, words: 2, more: true, cursor: "after-two" } },
        LIMITED,
        { body: { ...none, words: 3, more: false } },
      ],
    });
    const h = await cli("person erase --writer slack:U0GUEST99 --for-good", time.io);
    expect(times(calls, erase)).toBe(3);
    expect(h.err()).toContain(SAID);
  });

  it("gives the token up at the console before it forgets it here", async () => {
    const time = clock();
    const memory = memoryStore(one(ORIGIN, "cns_t_kept"));
    const { calls, cli } = fakeConsole({
      "DELETE /api/v1/me/token": [LIMITED, { status: 204 }],
    });
    const h = await cli("logout", { store: memory.store, ...time.io });
    expect(times(calls, "DELETE /api/v1/me/token")).toBe(2);
    expect(memory.kept()?.logins ?? []).toEqual([]);
    expect(h.err()).toBe(SAID);
  });

  it("connects a pack its person approved meanwhile", async () => {
    const started = {
      code: "ABCD-EFGH",
      url: "https://skillcdn.test/connect/ABCD-EFGH",
      expiresAt: WHEN,
      intervalSeconds: 1,
    };
    const claim = "POST /api/v1/workspace/pack-token/connect/claim";
    const time = clock();
    const { calls, cli } = fakeConsole({
      "POST /api/v1/workspace/pack-token/connect": { status: 201, body: started },
      [claim]: [
        { body: { status: "pending", ...started } },
        LIMITED,
        { body: { status: "connected", workspace: ME.workspace } },
      ],
    });
    const h = await cli("workspace pack-token --connect", time.io);
    expect(h.out()).toContain("Connected.");
    expect(times(calls, claim)).toBe(3);
  });
});

describe("a command that leaves out what it is refused", () => {
  const FORBIDDEN = refusalOf(403, "auth.forbidden", "Only a supervisor may.");
  const LISTENS = "GET /api/v1/agents/mira/listens";
  const WAKES = "GET /api/v1/agents/mira/wakes";
  const TURNS = "GET /api/v1/agents/mira/turns?since=1970-01-01T00%3A00%3A00.000Z&limit=1";
  const RUNS = `GET ${IN}/runs?open=true&mine=true&brief=true`;
  const THEIRS = `GET ${IN}/runs?open=true&person=${PERSON.id}&brief=true`;
  const [mira] = accounts("mira")["GET /api/v1/agents"].body.items;
  const base = {
    ...accounts("mira"),
    "GET /api/v1/agents/mira": { body: { ...mira, supervised: true } },
    [LISTENS]: NO_LISTENS,
    [TURNS]: NO_TURNS,
    "GET /api/v1/agents/mira/signals": { body: { items: [], more: false, delivered: 0 } },
    [WAKES]: { body: { items: [] } },
    "GET /api/v1/agents/me/listens": NO_LISTENS,
    "GET /api/v1/agents/me": { body: { ...mira, supervised: false } },
    "POST /api/v1/agents/mira/signals": FORBIDDEN,
    "GET /api/v1/agents/mira/secrets": FORBIDDEN,
    "GET /api/v1/me": { body: ME },
    [RUNS]: pageOf(),
    [THEIRS]: pageOf(),
  };
  // What each would say of the console's silence: that the account listens nowhere, that it has
  // no conversation or no wake that comes again, that no signal is kept for later, and that a step
  // or a run is not whose it is.
  it.each([
    ["agent mira", LISTENS],
    ["agent mira", TURNS],
    ["agent mira", WAKES],
    ["agent signals mira", WAKES],
    ["agent hear", "GET /api/v1/agents/me"],
    ["agent wake mira", "GET /api/v1/me"],
    ["agent secrets mira", "GET /api/v1/me"],
    ["report Done", "GET /api/v1/me"],
    ["report Done", THEIRS],
  ])("ends %s where %s is not answered, and says why", async (line, key) => {
    for (const [answer, code] of [
      [LIMITED, "request.limited"],
      [refusalOf(500, "internal", "Something went wrong."), "internal"],
    ] as const) {
      const { cli, calls } = fakeConsole({ ...base, [key]: answer });
      const h = await cli(line, { exit: EXIT.failed });
      expect(h.err(), code).toContain(code);
      expect(h.out(), code).toBe("");
      expect(calls.map((call) => call.key)).toContain(key);
    }
  });

  it.each([
    ["agent mira", LISTENS],
    ["agent mira", TURNS],
    ["agent mira", WAKES],
    ["agent signals mira", WAKES],
    ["agent hear", "GET /api/v1/agents/me"],
  ])("goes on with %s where %s is refused to who asks", async (line, key) => {
    const { cli } = fakeConsole({ ...base, [key]: FORBIDDEN });
    const h = await cli(line);
    expect(h.err()).toBe("");
    expect(h.out()).not.toBe("");
  });
});

describe("a sign-in in place of another", () => {
  it.each([
    [refusalOf(500, "internal", "Something failed."), "could not be given up at the console"],
    [refusalOf(401, "auth.required", "Sign in first."), ""],
    [{ status: 204 }, ""],
  ])(
    "says that the token it replaces stands at the console only where it does (%#)",
    async (answer, said) => {
      const memory = memoryStore(one(ORIGIN, "cns_t_before"));
      const { calls, cli } = fakeConsole({
        ...NO_PROJECTS,
        "GET /api/v1/me": { body: ME },
        "DELETE /api/v1/me/token": answer,
      });
      const h = await cli(`login --url ${ORIGIN} --token-stdin`, {
        store: memory.store,
        readStdin: async () => "cns_t_new\n",
        ...clock().io,
      });
      expect(times(calls, "DELETE /api/v1/me/token")).toBe(1);
      expect(memory.kept()?.logins).toMatchObject([{ token: "cns_t_new" }]);
      if (said === "") {
        expect(h.err()).toBe("");
      } else {
        expect(h.err()).toContain(said);
      }
    },
  );
});

describe("a command that asks once", () => {
  it.each([
    ["tasks", "GET /api/v1/projects/web/tasks"],
    ["whoami", "GET /api/v1/me"],
  ])("ends at once at %s, and says when to try again", async (line) => {
    const time = clock();
    let asked = 0;
    const h = await cliAt(
      async () => {
        asked += 1;
        return new Response(JSON.stringify(LIMITED.body), {
          status: 429,
          headers: { "content-type": "application/json", ...LIMITED.headers },
        });
      },
      line,
      { env: SIGNED_IN, exit: EXIT.failed, ...time.io },
    );
    expect(h.err()).toContain("request.limited");
    expect(h.err()).toContain("45");
    expect(asked).toBe(1);
    expect(time.stood()).toBe(0);
  });

  it("does not take it for a console that names no login, nor for a workspace with no git host", async () => {
    const time = clock();
    // Asked for the login it derives from the workspace, the console could not answer just then:
    // to ask for one with --login would be to say what is not so.
    const { calls, refuses } = fakeConsole({ "GET /api/v1/me": LIMITED });
    await refuses("agent new mira", "request.limited", { exit: EXIT.failed, ...time.io });
    expect(calls).toHaveLength(1);
  });

  it("is not held back by a bound on one kind of request, which says when to try again as well", async () => {
    const time = clock();
    const { calls, refuses } = fakeConsole({
      [`GET ${IN}/decisions/${DECISION.id}?wait=50`]: {
        ...refusalOf(429, "feed.too_many", "Too many streams."),
        headers: { "retry-after": "45", "console-version": "0.9.0" },
      },
      [`GET ${IN}/decisions/${DECISION.id}`]: { body: DECISION },
      "GET /api/v1/me": pageOf(),
    });
    await refuses(`decision ${DECISION.id} --wait 100`, "feed.too_many", {
      exit: EXIT.failed,
      ...time.io,
    });
    expect(times(calls, `GET ${IN}/decisions/${DECISION.id}?wait=50`)).toBe(1);
  });
});
