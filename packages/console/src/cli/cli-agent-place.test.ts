import { describe, expect, it } from "vitest";
import { WHEN } from "./testing/board.js";
import { accounts, fakeConsole, NO_LISTENS, NO_TURNS, NO_WAKES } from "./testing/cli.js";

// An agent account that works in its product's cloud, as the command says it (ADR-0391).

const runner = {
  delivered: 4,
  latest: 6,
  session: null,
  machine: { name: "console", os: "hosted", user: "runner" },
  runner: "0.9.0",
  product: { driver: "codex-cloud", name: "Codex, in the cloud", version: "0.180.0", tried: true },
  offers: { models: [], efforts: [], steer: false, images: false, resume: true },
  running: null,
  settings: { model: null, effort: null },
};
const place = { works: "cloud", runner: "console", session: null };

const reading = (over: Record<string, unknown>) => {
  const [mira] = accounts("mira")["GET /api/v1/agents"].body.items;
  return fakeConsole({
    ...accounts("mira"),
    "GET /api/v1/agents/mira": {
      body: {
        ...mira,
        supervised: true,
        state: {
          state: "running",
          reason: "started",
          since: WHEN,
          reasonAt: null,
          heardAt: WHEN,
          until: null,
        },
        runner,
        place,
        ...over,
      },
    },
    "GET /api/v1/agents/mira/listens": NO_LISTENS,
    "GET /api/v1/agents/mira/wakes": NO_WAKES,
    [`GET /api/v1/agents/mira/turns?since=${encodeURIComponent(WHEN)}&limit=1`]: NO_TURNS,
  });
};
const linesOf = async (over: Record<string, unknown> = {}): Promise<string[]> =>
  (await reading(over).cli("agent mira", { now: () => Date.parse(WHEN) })).out().split("\n");

describe("an account that works in its product's cloud", () => {
  it("is said to, with the runner at the console and what nobody knows as not known", async () => {
    const lines = await linesOf();
    expect(lines).toContain("works: in its product's cloud, run by this console");
    expect(lines).toContain("conversation there: address not known");
    expect(lines).toContain("usage: not known");
    expect(lines).toContain("runner: 0.9.0 at the console");
  });

  it("is said with the machine its runner is on, and the address of its conversation where one is known", async () => {
    const lines = await linesOf({
      runner: { ...runner, machine: { name: "mac-mini", os: "macOS 15.1", user: "mira" } },
      place: { ...place, runner: "machine", session: "https://claude.ai/code/session_1" },
    });
    expect(lines).toContain("works: in its product's cloud, run from mac-mini");
    expect(lines).toContain("conversation there: https://claude.ai/code/session_1");
    expect(lines).toContain("runner: 0.9.0 on mac-mini (macOS 15.1), as mira");
    // A machine's runner that said none of its allowance is none of this.
    const machine = await linesOf({ place: { ...place, works: "machine", runner: "machine" } });
    expect(machine.some((line) => /^(works|usage|conversation there):/.test(line))).toBe(false);
  });
});
