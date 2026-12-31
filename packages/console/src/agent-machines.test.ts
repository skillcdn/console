import { describe, expect, it } from "vitest";
import { HOSTED_MACHINE } from "./agent-hosting.js";
import {
  agentMachines,
  machineInUse,
  machineSystem,
  machinesWorthShowing,
  partOf,
} from "./agent-machines.js";
import type { RestAgent } from "./api.js";
import { agentAccount, aRunner, aStanding } from "./testing/fixtures.js";

const GIB = 1024 ** 3;
const AT = "2026-11-10T14:10:00.000Z";
const LATER = "2026-11-10T14:12:00.000Z";

/** What a runner measured: the memory its OS account holds, what of the machine's is free, and the account's work. */
const measured = (
  memory: number | null,
  free: number | null,
  at = AT,
  cpu: number | null = 10,
) => ({
  at,
  account: { processes: 4, memory, cpu, lasting: null },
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
  it("are none of an account the console runs itself (ADR-0380)", () => {
    const machines = agentMachines([on("mira", {}), on("wren", HOSTED_MACHINE)]);
    expect(machines.map((machine) => machine.name)).toEqual(["studio-2"]);
  });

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
      // Stopped, and its machine's runner silent since: the console calls that no more than stopped.
      on("quinn", {}, measured(5 * GIB, 2 * GIB), {
        state: aStanding("stopped", "stop", { heardAt: AT }),
      }),
      on("rhea", {}, measured(GIB, 2 * GIB), {
        state: aStanding("stopped", "stop", { heardAt: new Date().toISOString() }),
      }),
    ]);
    expect(
      machine?.users.map(({ user, agents, memory }) => [
        user,
        agents.map((agent) => agent.person.handle),
        memory,
      ]),
    ).toEqual([
      ["agents", ["mira", "nell"], 4 * GIB],
      ["rhea", ["rhea"], GIB],
      ["pax", ["pax"], undefined],
      ["quinn", ["quinn"], undefined],
    ]);
  });

  it("say each account's work by the look that says what it holds, and none where that look gave none", () => {
    const [machine] = agentMachines([
      on("mira", {}, measured(2 * GIB, 9 * GIB, AT, 340)),
      // A first look, or a system that lists no account's processes: nothing, and never a nought.
      on("nell", {}, measured(null, 9 * GIB, AT, null)),
      on("ivo", {}, measured(GIB, 9 * GIB, AT, 0)),
      // Two in one account of the system: what the newer look of the two said.
      on("otis", { user: "agents" }, measured(3 * GIB, 9 * GIB, AT, 20)),
      on("wren", { user: "agents" }, measured(3 * GIB, 9 * GIB, LATER, 80)),
      on("pax", {}, measured(6 * GIB, 2 * GIB, AT, 500), {
        state: aStanding("unheard", "no_heartbeat"),
      }),
    ]);
    expect(machine?.users.map(({ user, cpu, memory }) => [user, cpu, memory])).toEqual([
      ["agents", 80, 3 * GIB],
      ["mira", 340, 2 * GIB],
      ["ivo", 0, GIB],
      ["nell", undefined, undefined],
      ["pax", undefined, undefined],
    ]);
  });

  it("say, of each account, what the accounts with newer looks use (ADR-0350)", () => {
    const at = (seconds: number) => new Date(Date.parse(LATER) - seconds * 1000).toISOString();
    const [machine] = agentMachines([
      on("mira", {}, measured(5 * GIB, 9 * GIB, LATER, 100)),
      // A look that gave no figure is newer all the same, and adds none.
      on("juno", {}, measured(null, 9 * GIB, at(20), null)),
      on("nell", {}, measured(4 * GIB, 9 * GIB, at(50), 40)),
      // Two looks of one moment: neither is newer than the other.
      on("ivo", {}, measured(3 * GIB, 9 * GIB, at(100), 20)),
      on("otis", {}, measured(2 * GIB, 9 * GIB, at(100), 10)),
      // Two in one account of the system are one look, the newer of the two, counted once.
      on("wren", { user: "agents" }, measured(GIB, 9 * GIB, at(300), 7)),
      on("kit", { user: "agents" }, measured(GIB, 9 * GIB, at(200), 5)),
      // A runner that went quiet says no figure, and none of it is counted against another.
      on("pax", {}, measured(6 * GIB, 2 * GIB, at(10), 500), {
        state: aStanding("unheard", "no_heartbeat"),
      }),
      on("bare", {}),
    ]);
    expect(machine?.at).toBe(LATER);
    expect(
      Object.fromEntries(machine?.users.map(({ user, newer }) => [user, newer]) ?? []),
    ).toEqual({
      mira: { cpu: 0, memory: 0 },
      juno: { cpu: 100, memory: 5 * GIB },
      nell: { cpu: 100, memory: 5 * GIB },
      ivo: { cpu: 140, memory: 9 * GIB },
      otis: { cpu: 140, memory: 9 * GIB },
      agents: { cpu: 170, memory: 14 * GIB },
      pax: undefined,
      bare: undefined,
    });
    // A time that does not read is none to go by: nothing is said for it, nor counted of it.
    const [unread] = agentMachines([
      on("mira", {}, measured(5 * GIB, 9 * GIB, LATER, 100)),
      on("wren", {}, measured(GIB, 9 * GIB, "not a time", 30)),
    ]);
    expect(unread?.users.map(({ user, newer }) => [user, newer])).toEqual([
      ["mira", { cpu: 0, memory: 0 }],
      ["wren", undefined],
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

  it("are called by the word people call their system by (ADR-0350)", () => {
    // A runner says the kernel's name and its release, as its runtime does.
    expect(machineSystem("Darwin 24.1.0")).toBe("Mac");
    expect(machineSystem("Linux 6.8.0-49-generic")).toBe("Linux");
    expect(machineSystem("Windows_NT 10.0.26100")).toBe("Windows");
    expect(machineSystem("macOS 15.1")).toBe("Mac");
    expect(machineSystem("  linux  ")).toBe("Linux");
    // What has no such word stands as its runner said it.
    expect(machineSystem("FreeBSD 14.1")).toBe("FreeBSD 14.1");
    expect(machineSystem("")).toBe("");
  });

  it("say what is in use of one as shares of what it has, and nothing of what was not measured", () => {
    const whole = measured(GIB, 4 * GIB).machine;
    expect(machineInUse(whole)).toEqual({ busy: 0.25, used: 12 * GIB, held: 0.75 });
    expect(machineInUse({ ...whole, cpu: null, free: null })).toEqual({
      busy: undefined,
      used: undefined,
      held: undefined,
    });
    expect(machineInUse({ ...whole, cores: null, memory: null }).busy).toBeUndefined();
    // More free than there is, as two readings a moment apart may say, is none in use.
    expect(machineInUse({ ...whole, free: 17 * GIB }).used).toBe(0);
    expect(partOf(3, 4)).toBe(0.75);
    expect(partOf(5, 4)).toBe(1);
    expect(partOf(1, 0)).toBeUndefined();
    expect(partOf(null, 4)).toBeUndefined();
  });

  it("are worth a place where several accounts or machines are, and the reader is answered what the machines have", () => {
    const worth = (...agents: readonly RestAgent[]) => machinesWorthShowing(agentMachines(agents));
    const mira = on("mira", {}, measured(GIB, GIB));
    expect(worth()).toBe(false);
    expect(worth(mira)).toBe(false);
    expect(worth(mira, on("nell", {}))).toBe(true);
    expect(worth(mira, on("wren", { name: "build-1" }))).toBe(true);
    // Two accounts in one account of the system share its machine as two of their own do.
    expect(worth(on("nell", { user: "mira" }), mira)).toBe(true);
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
