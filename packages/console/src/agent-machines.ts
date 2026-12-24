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

/** An OS account of a machine and what it holds of the memory: one agent account's as a rule. */
export interface MachineUser {
  readonly user: string;
  /** The agent accounts that run in it, by handle. */
  readonly agents: readonly RestAgent[];
  /** What it holds in bytes; nothing where nothing measured it, or it was measured before its runner went quiet. */
  readonly memory: number | undefined;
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
          .map(([user, its]) => ({ user, agents: its, memory: heldBy(its) }))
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

/** What the OS account of some agent accounts holds, as a runner of theirs that is heard from measured it last. */
const heldBy = (agents: readonly RestAgent[]): number | undefined =>
  newestOf(agents.filter((agent) => agent.state?.state !== "unheard"))?.account.memory ?? undefined;

/**
 * Whether the machines say anything the accounts' own pages do not: which agent accounts share
 * one, by one account of the system or by several, or how several stand beside each other. A workspace of one account on one machine has its page.
 */
export const machinesWorthShowing = (machines: readonly AgentMachine[]): boolean =>
  machines.some((machine) => machine.load !== undefined) &&
  (machines.length > 1 || (machines[0]?.users.flatMap((user) => user.agents).length ?? 0) > 1);
