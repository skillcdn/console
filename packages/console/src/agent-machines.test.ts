import { describe, expect, it } from "vitest";
import { agentMachines, machinesWorthShowing } from "./agent-machines.js";
import type { RestAgent } from "./api.js";
import { agentAccount, aRunner, aStanding } from "./testing/fixtures.js";

const GIB = 1024 ** 3;
const AT = "2026-11-10T14:10:00.000Z";
const LATER = "2026-11-10T14:12:00.000Z";

/** What a runner measured: the memory its OS account holds, and what of the machine's is free. */
const measured = (memory: number | null, free: number | null, at = AT) => ({
  at,
  account: { processes: 4, memory, cpu: 10, lasting: null },
  machine: { cores: 8, cpu: 200, load: 1.2, memory: 16 * GIB, free, swap: 0 },
});

/** An account of a name, on a machine, as its runner was last heard from. */
const on = (
  handle: string,
  machine: { name?: string; os?: string; user?: string },
  load?: ReturnType<typeof measured>,
  over: Partial<RestAgent> = {},
): RestAgent => ({
  person: agentAccount({ id: handle, handle, name: handle }),
  manager: null,
  supervised: true,
  state: aStanding("running", "started"),
  runner: aRunner({
    machine: { name: "studio-2", os: "macOS 15.1", user: handle, ...machine },
    ...(load === undefined ? {} : { load }),
  }),
  ...over,
});

describe("the machines the agent accounts run on (ADR-0293)", () => {
  it("are one for each name and system, with what was measured of each last and its accounts, those that hold the most first", () => {
    const machines = agentMachines([
      on("mira", {}, measured(2 * GIB, 9 * GIB)),
      on("wren", { name: "build-1" }, measured(GIB, 12 * GIB)),
      on("nell", {}, measured(5 * GIB, 7 * GIB, LATER)),
      on("otis", { os: "Ubuntu 24.04" }),
      on("juno", {}),
    ]);
    expect(
      machines.map((machine) => [
        machine.name,
        machine.os,
        machine.at,
        machine.load?.free,
        machine.users.map(({ user, memory }) => [user, memory]),
      ]),
    ).toEqual([
      ["build-1", "macOS 15.1", AT, 12 * GIB, [["wren", GIB]]],
      [
        "studio-2",
        "macOS 15.1",
        LATER,
        7 * GIB,
        [
          ["nell", 5 * GIB],
          ["mira", 2 * GIB],
          ["juno", undefined],
        ],
      ],
      ["studio-2", "Ubuntu 24.04", undefined, undefined, [["otis", undefined]]],
    ]);
  });

  it("count accounts that share an account of the system once, and say no figure of a runner that went quiet", () => {
    const [machine] = agentMachines([
      on("mira", { user: "agents" }, measured(3 * GIB, 9 * GIB)),
      on("nell", { user: "agents" }, measured(4 * GIB, 8 * GIB, LATER)),
      on("pax", {}, measured(6 * GIB, 2 * GIB), { state: aStanding("unheard", "no_heartbeat") }),
    ]);
    expect(
      machine?.users.map(({ user, agents, memory }) => [
        user,
        agents.map((agent) => agent.person.handle),
        memory,
      ]),
    ).toEqual([
      ["agents", ["mira", "nell"], 4 * GIB],
      ["pax", ["pax"], undefined],
    ]);
  });

  it("leave out an account that is out, and one no runner has spoken for", () => {
    const out = on("mira", {}, measured(GIB, GIB));
    expect(
      agentMachines([
        { ...out, person: { ...out.person, status: "deactivated" } },
        on("nell", {}, undefined, { runner: null }),
      ]),
    ).toEqual([]);
  });

  it("are worth a place where several accounts or machines are, and the reader is answered what the machines have", () => {
    const worth = (...agents: readonly RestAgent[]) => machinesWorthShowing(agentMachines(agents));
    const mira = on("mira", {}, measured(GIB, GIB));
    expect(worth()).toBe(false);
    expect(worth(mira)).toBe(false);
    expect(worth(mira, on("nell", {}))).toBe(true);
    expect(worth(mira, on("wren", { name: "build-1" }))).toBe(true);
    // Two accounts in one account of the system are measured as one, and their pages say it.
    expect(worth(on("nell", { user: "mira" }), mira)).toBe(false);
    // Whoever is no administrator is answered an account's share alone.
    const { machine: _, ...share } = measured(GIB, GIB);
    const seen = (handle: string): RestAgent => {
      const agent = on(handle, {});
      return {
        ...agent,
        runner: agent.runner === null ? null : { ...agent.runner, load: share },
      };
    };
    expect(worth(seen("mira"), seen("nell"))).toBe(false);
  });
});
