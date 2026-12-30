import { ENDED, unlessEnded } from "./messenger-reads.js";
import type { WakeAccount, WakeHost, WakeWriter } from "./types.js";

// Who wrote at a messenger, as the console knows them (ADR-0164) and as a line of a wake source
// says it after the account, whichever messenger the source listens to: the member an account
// is, and how that member stands to the agent. A source names the account as its messenger
// does, and asks here what the console says of it.

/** Of so many accounts the console is asked at once who they are: what one asking takes. */
export const MAX_WRITERS_ASKED = 100;

/** A login as a line of a source's carries one: a name of the console's, and never anything a line could be made of. */
export const LOGIN = /^[A-Za-z0-9][A-Za-z0-9._@+-]{0,99}$/;

/**
 * How a member stands to the agent, as a line says it after who they are: a supervisor of its
 * own or none, and where the console says more, how: its manager, anyone above its manager or
 * an administrator, who supervises from outside the line and may stand in it too; and of
 * anyone below the agent in its line, that they report to it, themselves or through others.
 * A console that says only whether a member supervises is said as it was.
 */
export function standsOf(member: NonNullable<WakeWriter["member"]>): string {
  const reports =
    member.line === "report"
      ? "reports to you"
      : member.line === "below"
        ? "reports to you through others"
        : undefined;
  // A supervisor only where the console says so in so many words: how it is one says more of
  // it, and never makes one.
  if (member.supervisor !== true) {
    return `no supervisor of yours${reports === undefined ? "" : `, ${reports}`}`;
  }
  const how = [
    member.line === "manager"
      ? "your manager"
      : member.line === "above"
        ? "above your manager"
        : undefined,
    member.administrator === true ? "an administrator" : undefined,
  ].filter((one) => one !== undefined);
  return `a supervisor of yours${how.length === 0 ? "" : `: ${how.join(" and ")}`}${reports === undefined ? "" : `, who ${reports}`}`;
}

/**
 * What the console says of an account at a messenger, as a line of a source's says it after
 * the account (ADR-0164), or nothing where the console says nothing of it, or of no account.
 */
export type Writers = (account: WakeAccount | undefined) => string;
/** What is said where the console said nothing of anyone. */
export const NO_WRITERS: Writers = () => "";

/** What a line says of an account that is none of those the console is told of in a workspace. */
export const NO_MEMBER = " (no member the console knows)";

/** What a hand-over says after a writer from outside the console. */
export const OUTSIDE_CONSOLE = ", outside the console";

/** What it says of one the console can say nothing of, whom the account takes so by its word of all of those (ADR-0355). */
export const AS_OUTSIDE = ", taken as outside the console";

/** Whether what is said of an account says that it is a supervisor's of the agent. */
export const bySupervisor = (said: string): boolean => said.includes(", a supervisor of yours");

/**
 * Of what the console says of one account asked of as an account of several workspaces, what
 * says most of it: a supervisor of the agent's before another member, a member before no
 * member the console knows, and that before nothing. Whoever a messenger gives one id
 * wherever they write, as Discord does across servers, is one person, and a supervisor
 * wherever the console knows them as one.
 */
export function mostSaid(said: readonly string[]): string {
  const rank = (one: string): number =>
    one === "" ? 0 : one === NO_MEMBER ? 1 : bySupervisor(one) ? 3 : 2;
  return said.reduce((most, one) => (rank(one) > rank(most) ? one : most), "");
}

/**
 * Asks the console who wrote (ADR-0164), of so many accounts at once, and answers what a line
 * says of each after the account:
 *
 * - the member it is, by their login in the console, an agent account said as one, and whether
 *   they supervise the agent: `(@kim in the console, a supervisor of yours: your manager)`,
 *   with how, its manager, anyone above its manager or an administrator, and of anyone below
 *   the agent in its line that they report to it, themselves or through others (`standsOf`);
 * - that it is no member the console knows, where the console is told the accounts of that
 *   workspace and not this one: what it is told may be short of one, so a supervisor's own word
 *   that names the account, a tell or a message in an account known to be a supervisor's
 *   (ADR-0173), still tells whose it is;
 * - nothing, where the console is told no account of that workspace, where it does not answer
 *   before the signal ends, or where it is older than the question: the line is then as the
 *   messenger alone has it. Where the signal has ended already, the console is not asked.
 *
 * An account that is none, a message whose writer nothing names say, is asked of nobody and
 * said nothing of. It is the console's answer and nothing else's: no word of a message, no name
 * the messenger shows and no id alone makes an account a supervisor's, and a login that is not
 * shaped as one is left out. An agent takes a supervisor's own word at the messenger as an
 * instruction (ADR-0160), and this is how a wake says that one wrote.
 */
export async function writersOf(
  host: Pick<WakeHost, "writers">,
  accounts: readonly (WakeAccount | undefined)[],
  until: AbortSignal,
): Promise<Writers> {
  const keyOf = (one: WakeAccount): string => `${one.workspace} ${one.account}`;
  const asked = new Map<string, WakeAccount>();
  for (const one of accounts) {
    if (one !== undefined && asked.size < MAX_WRITERS_ASKED) {
      asked.set(keyOf(one), one);
    }
  }
  if (host.writers === undefined || asked.size === 0 || until.aborted) {
    return NO_WRITERS;
  }
  try {
    const answered = await unlessEnded(until, host.writers([...asked.values()], until));
    if (answered === ENDED) {
      return NO_WRITERS;
    }
    const known = new Map<string, string>();
    for (const one of answered) {
      // Only what was asked of is heard, and only an answer of the shape one has.
      if (!asked.has(keyOf(one)) || one.told !== true) {
        continue;
      }
      const member = one.member;
      // A login that is not shaped as one is not written into a line: the member is said, unnamed.
      const named =
        member !== null && typeof member.login === "string" && LOGIN.test(member.login)
          ? `@${member.login} in the console`
          : "a member of the console";
      known.set(
        keyOf(one),
        member === null
          ? NO_MEMBER
          : ` (${named}${member.kind === "agent" ? ", an agent account" : ""}, ${standsOf(member)})`,
      );
    }
    return (one) => (one === undefined ? "" : (known.get(keyOf(one)) ?? ""));
  } catch {
    return NO_WRITERS;
  }
}
