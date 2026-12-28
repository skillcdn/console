import type { RestAgent, RestAgentRunner } from "./schemas.js";

// The machines the agent accounts run on (ADR-0293), as an administrator looks after them: what
// each account's runner last measured, put together by machine. The console keeps no machine of
// its own: one is what the runners call by one name on one operating system.

type RunnerLoad = NonNullable<RestAgentRunner["load"]>;

/** Whether anything a page says was measured of a machine as a whole: a Windows runner measures none of some of it. */
export const machineMeasured = (machine: NonNullable<RunnerLoad["machine"]>): boolean =>
  (machine.cpu !== null && machine.cores !== null) ||
  machine.memory !== null ||
  machine.swap !== null ||
  machine.load !== null;

/**
 * A machine's system in the word people call it by (ADR-0350). A runner names it as its runtime
 * does, the kernel's name and its release, which says `Darwin` of a Mac; what is none of these
 * stands as the runner said it.
 */
export function machineSystem(os: string): string {
  const [kernel = ""] = os.trim().split(/\s+/);
  return SYSTEMS.get(kernel.toLowerCase()) ?? os;
}

const SYSTEMS: ReadonlyMap<string, string> = new Map([
  ["darwin", "Mac"],
  ["macos", "Mac"],
  ["linux", "Linux"],
  ["windows_nt", "Windows"],
  ["windows", "Windows"],
]);

/** A part of a whole as a meter draws it, from nought to one; nothing where either is not known. */
export function partOf(
  part: number | null | undefined,
  whole: number | null | undefined,
): number | undefined {
  return part === null || part === undefined || whole === null || whole === undefined || whole <= 0
    ? undefined
    : Math.min(1, Math.max(0, part / whole));
}

/**
 * What is in use of a machine as a whole, each a share of what it has, with the memory in use
 * in bytes beside its share; nothing of what was not measured.
 */
export function machineInUse(machine: NonNullable<RunnerLoad["machine"]>): {
  readonly busy: number | undefined;
  readonly used: number | undefined;
  readonly held: number | undefined;
} {
  const { cores, cpu, free, memory } = machine;
  // A count of work is hundredths of one core: against as many hundreds as the machine has cores.
  const busy = partOf(cpu, cores === null ? null : cores * 100);
  const used = memory === null || free === null ? undefined : Math.max(0, memory - free);
  return { busy, used, held: partOf(used, memory) };
}

/** An OS account of a machine and what it uses of it: one agent account's as a rule. */
export interface MachineUser {
  readonly user: string;
  /** The agent accounts that run in it, by handle. */
  readonly agents: readonly RestAgent[];
  /** What it holds in bytes; nothing where nothing measured it, or it was measured before its runner went quiet. */
  readonly memory: number | undefined;
  /** The work its processes did, in hundredths of one core, by the same look; nothing likewise. */
  readonly cpu: number | undefined;
  /**
   * Whether that look is the one the machine's figures are of, or one within moments of it
   * (`LOOKS_TOGETHER_MS`): each runner looks at its own times, so an account's figures are up
   * to a look older than its machine's, and say nothing of what the machine does now.
   */
  readonly together: boolean;
}

/**
 * How far before the machine's look an account's own may be and still be of the stretch the
 * machine's figures are of (ADR-0350): runners that began together look within moments of each
 * other, and a look takes its seconds.
 */
export const LOOKS_TOGETHER_MS = 10_000;

export interface AgentMachine {
  readonly name: string;
  readonly os: string;
  /** The newest any account's runner measured of the machine, and when. */
  readonly load: NonNullable<RunnerLoad["machine"]> | undefined;
  readonly at: string | undefined;
  /** Its OS accounts, those that hold the most of the memory first. */
  readonly users: readonly MachineUser[];
}

/** The machines the active accounts among some run on, by name, each with what was measured of it last. */
export function agentMachines(agents: readonly RestAgent[]): readonly AgentMachine[] {
  const machines = new Map<string, RestAgent[]>();
  for (const agent of agents) {
    const machine = agent.runner?.machine;
    if (machine !== null && machine !== undefined && agent.person.status === "active") {
      const key = JSON.stringify([machine.name, machine.os]);
      machines.set(key, [...(machines.get(key) ?? []), agent]);
    }
  }
  return [...machines.values()]
    .map((on) => {
      const { name, os } = on[0]?.runner?.machine ?? { name: "", os: "" };
      const newest = newestOf(
        on.filter((agent) => {
          const whole = agent.runner?.load?.machine;
          return whole !== undefined && machineMeasured(whole);
        }),
      );
      const users = new Map<string, RestAgent[]>();
      for (const agent of on) {
        const user = agent.runner?.machine?.user ?? "";
        users.set(user, [...(users.get(user) ?? []), agent]);
      }
      return {
        name,
        os,
        load: newest?.machine,
        at: newest?.at,
        users: [...users]
          .map(([user, its]) => ({ user, agents: its, ...usedBy(its, newest?.at) }))
          .sort((one, other) => (other.memory ?? -1) - (one.memory ?? -1)),
      };
    })
    .sort((one, other) => one.name.localeCompare(other.name) || one.os.localeCompare(other.os));
}

/** What the runners of some accounts measured last; nothing where none measured anything. */
const newestOf = (agents: readonly RestAgent[]): RunnerLoad | undefined =>
  agents
    .flatMap((agent) => agent.runner?.load ?? [])
    .sort((one, other) => Date.parse(other.at) - Date.parse(one.at))[0];

/**
 * What the OS account of some agent accounts uses, as a runner of theirs that is heard from
 * measured it last: a figure of none where that look gave none, never a nought in its place.
 */
function usedBy(
  agents: readonly RestAgent[],
  machineAt: string | undefined,
): Pick<MachineUser, "memory" | "cpu" | "together"> {
  const look = newestOf(agents.filter((agent) => agent.state?.state !== "unheard"));
  const before =
    look === undefined || machineAt === undefined
      ? Number.NaN
      : Date.parse(machineAt) - Date.parse(look.at);
  return {
    memory: look?.account?.memory ?? undefined,
    cpu: look?.account?.cpu ?? undefined,
    together: before <= LOOKS_TOGETHER_MS,
  };
}

/**
 * Whether the machines say anything the accounts' own pages do not: which agent accounts share
 * one, by one account of the system or by several, or how several stand beside each other. A workspace of one account on one machine has its page.
 */
export const machinesWorthShowing = (machines: readonly AgentMachine[]): boolean =>
  machines.some((machine) => machine.load !== undefined) &&
  (machines.length > 1 || (machines[0]?.users.flatMap((user) => user.agents).length ?? 0) > 1);
