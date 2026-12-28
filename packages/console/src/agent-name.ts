// What an agent is called: what it said of itself when it connected, which the person approving
// kept or changed, and what a run was told with `--agent`. The command proposes "<agent> on
// <machine>", so the pages say the agent and keep the machine for a hover.

import { ERASED_AGENT } from "./vocabulary.js";

/** The agent's name before where it runs: "Claude Code" of "Claude Code on a laptop"; the whole name when it names no place. */
export function agentLabel(name: string): string {
  const at = name.indexOf(" on ");
  return at > 0 && at + 4 < name.length ? name.slice(0, at) : name;
}

/**
 * What a page shows for the agent an act came through: its name before where it runs, and for
 * an act of a member who was erased (ADR-0352), whose agents keep no name, `anAgent`, the words
 * of whoever reads. `agentLabel` alone answers the console's own token for it, which is English.
 */
export function shownAgent(name: string, anAgent: string): string {
  return name === ERASED_AGENT ? anAgent : agentLabel(name);
}

/** The agent's whole name where a page says all of it, a hover or a label, and the reader's words likewise for a member who was erased. */
export function shownAgentName(name: string, anAgent: string): string {
  return name === ERASED_AGENT ? anAgent : name;
}
