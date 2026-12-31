import { HOSTED_MACHINE } from "./agent-hosting.js";
import { isUnheard } from "./agent-state.js";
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
   * What the accounts whose looks are newer than that one use together, in the same units
   * (ADR-0350). Each runner looks at its own times, so an account's figures are up to a look
   * older than its machine's: what a newer look found in another account is that much of what
   * the machine does now which the older figure cannot be. Nothing where the account has no
   * look, or its time does not read.
   */
  readonly newer: { readonly cpu: number; readonly memory: number } | undefined;
}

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
    if (
      machine !== null &&
      machine !== undefined &&
      machine.os !== HOSTED_MACHINE.os &&
      agent.person.status === "active"
    ) {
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
          .map(([user, its]) => ({ user, agents: its, look: lookOf(its) }))
          .map(({ look, ...one }, _, all) => ({
            ...one,
            memory: look?.account?.memory ?? undefined,
            cpu: look?.account?.cpu ?? undefined,
            newer:
              look === undefined
                ? undefined
                : newerThan(
                    look,
                    all.flatMap((it) => it.look ?? []),
                  ),
          }))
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
 * The look an OS account's figures are of: what a runner of its agent accounts that is heard
 * from measured last. A figure that look gave none of is none, never a nought in its place.
 */
const lookOf = (agents: readonly RestAgent[]): RunnerLoad | undefined =>
  newestOf(agents.filter((agent) => !isUnheard(agent.state)));

/**
 * What the looks newer than one found in their accounts, together; nothing where that look's
 * time does not read. A look of the same moment is not newer, and one that gave no figure
 * adds none.
 */
function newerThan(look: RunnerLoad, looks: readonly RunnerLoad[]): MachineUser["newer"] {
  const at = Date.parse(look.at);
  if (Number.isNaN(at)) {
    return undefined;
  }
  let cpu = 0;
  let memory = 0;
  for (const other of looks) {
    if (Date.parse(other.at) > at) {
      cpu += other.account?.cpu ?? 0;
      memory += other.account?.memory ?? 0;
    }
  }
  return { cpu, memory };
}

/**
 * Whether the machines say anything the accounts' own pages do not: which agent accounts share
 * one, by one account of the system or by several, or how several stand beside each other. A workspace of one account on one machine has its page.
 */
export const machinesWorthShowing = (machines: readonly AgentMachine[]): boolean =>
  machines.some((machine) => machine.load !== undefined) &&
  (machines.length > 1 || (machines[0]?.users.flatMap((user) => user.agents).length ?? 0) > 1);
