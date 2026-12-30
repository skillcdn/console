// How a member stands to an agent account, as the account reads it wherever something of theirs
// reaches it (ADR-0260): in a wake of the board's, in a line of a messenger's wake (ADR-0164) and
// in what the command prints of a task and of a decision. The console says it, by its policy, so
// that nothing is left for the account to look up or to guess.

/** What is said of a member, or of a plugin, that supervises the account that reads not. */
export const NO_SUPERVISOR = "no supervisor of yours";

/**
 * Who did or said a thing, for the agent account that reads it: by their name alone where they
 * supervise it, and with the words that they do not where they do not. Where nothing says how
 * they stand, to a person say, whom nobody supervises, the name alone too.
 */
export const namedTo = (name: string, supervisor: boolean | undefined): string =>
  supervisor === false ? `${name}, ${NO_SUPERVISOR}` : name;
