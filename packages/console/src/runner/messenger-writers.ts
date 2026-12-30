import { NO_SUPERVISOR } from "../standing.js";
import { ENDED, unlessEnded } from "./messenger-reads.js";
import type { WakeAccount, WakeHost, WakeWriter, WriterElsewhere } from "./types.js";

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
    return `${NO_SUPERVISOR}${reports === undefined ? "" : `, ${reports}`}`;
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
 * What a writer is to the agent, as far as anybody told its source (ADR-0373): a supervisor or
 * another member of the agent's own console, or a member of another it is a member of
 * (`elsewhere`); of whoever the console knows nobody for what the messenger answers of them, a
 * full member of the agent's own workspace (`colleague`), a guest there, an app, or somebody of
 * another organization (`foreign`); `nobody` where nothing more is known of such a one; and
 * `unsaid` where the console said nothing of them.
 */
export type WriterKind =
  | "supervisor"
  | "member"
  | "elsewhere"
  | "colleague"
  | "guest"
  | "app"
  | "foreign"
  | "nobody"
  | "unsaid";

/**
 * Who wrote, as a line of a source's says it, and what they are. The one answer every line goes
 * by, of the message that woke as of one before it, gathered, handed over or read, so that the
 * same writer is said the same wherever they are named; and the one the runner goes by in what
 * it says of people outside, which reads no line for it.
 */
export interface Writer {
  readonly is: WriterKind;
  readonly says: string;
}

/** A writer nothing is said of. */
export const UNSAID: Writer = { is: "unsaid", says: "" };

/**
 * What the console says of an account at a messenger, as a line of a source's says it after
 * the account (ADR-0164), or nothing where the console says nothing of it, or of no account.
 */
export type Writers = (account: WakeAccount | undefined) => Writer;
/** What is said where the console said nothing of anyone. */
export const NO_WRITERS: Writers = () => UNSAID;

/** What a line says of an account that is none of those the console is told of in a workspace. */
export const NO_MEMBER: Writer = { is: "nobody", says: " (no member the console knows)" };

/** What the first of two said of a writer, or the second where the first said nothing. */
export const saidOr = (first: Writer, other: () => Writer): Writer =>
  first.says === "" ? other() : first;

/** A member by their login at a console, unnamed where it is none or not shaped as one. */
const namedAt = (login: string | null, where: string, unnamed: string): string =>
  typeof login === "string" && LOGIN.test(login) ? `@${login} ${where}` : unnamed;

/** An account at a messenger by name, whichever message it is asked of for. */
export const accountKey = (one: WakeAccount): string => `${one.workspace} ${one.account}`;

/** Each account once, as one of its message's own workspace where it is that of any. */
export function eachOnce(accounts: readonly WakeAccount[]): Map<string, WakeAccount> {
  const each = new Map<string, WakeAccount>();
  for (const one of accounts) {
    const was = each.get(accountKey(one));
    if (was === undefined || was.place === "beside") {
      each.set(accountKey(one), one);
    }
  }
  return each;
}

/**
 * Of what other consoles say of an account, what counts for the message it is asked of for
 * (ADR-0394): each speaks for a workspace it is told of itself. Of one the message was not
 * written in it says nothing; and of whoever wrote directly, in no workspace, that they are a
 * member there, where one says so, and never that they are none.
 */
export const elsewhereOf = (asked: WakeAccount, said: WakeWriter): readonly WriterElsewhere[] =>
  asked.place === "beside"
    ? []
    : (said.elsewhere ?? []).filter(
        ({ member }) => asked.place !== "direct" || (member !== null && member !== undefined),
      );

/**
 * What other consoles the agent is a member of say of an account (ADR-0394), each for itself:
 * who they are there, or, where none of them knows them, that they are no member of those.
 * Never a supervisor of the agent's, whatever they are there: its own console alone says that.
 */
function elsewhereSaid(said: readonly WriterElsewhere[]): Writer {
  const known = said.flatMap(({ at, member }) =>
    member === null || member === undefined
      ? []
      : [
          `${namedAt(member.login, `at ${at}`, `somebody at ${at}`)}, ${
            member.administrator
              ? "an administrator"
              : member.kind === "agent"
                ? "an agent account"
                : "a member"
          } there, no supervisor of yours`,
        ],
  );
  if (known.length > 0) {
    return { is: "elsewhere", says: ` (${known.join("; ")})` };
  }
  const none = said.find((one) => one.member === null);
  return none !== undefined
    ? { is: "nobody", says: ` (no member ${none.at} knows)` }
    : said[0] === undefined
      ? UNSAID
      : { is: "unsaid", says: ` (${said[0].at} did not say who)` };
}

/**
 * Of what the console says of one account asked of as an account of several workspaces, what
 * says most of it: a supervisor of the agent's before another member, a member before no
 * member the console knows, and that before nothing. A member of another console (ADR-0394)
 * stands before no member of the agent's own, and behind one; that another did not say who it
 * is stands before nothing alone. Whoever a messenger gives one id
 * wherever they write, as Discord does across servers, is one person, and a supervisor
 * wherever the console knows them as one.
 */
export function mostSaid(said: readonly Writer[]): Writer {
  const rank = ({ is, says }: Writer): number =>
    says === "" ? 0 : ["unsaid", "nobody", "elsewhere", "member", "supervisor"].indexOf(is) + 1;
  return said.reduce((most, one) => (rank(one) > rank(most) ? one : most), UNSAID);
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
 * - where the console knows nobody for it and another the agent is a member of does, what that
 *   one says, by its host: `(@kim at a.example, a member there, no supervisor of yours)`, and
 *   where the console is told no account of that workspace and that one is, that it knows nobody
 *   for it either (ADR-0394, `elsewhereOf`);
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
  const asked = new Map(
    [...eachOnce(accounts.filter((one) => one !== undefined))].slice(0, MAX_WRITERS_ASKED),
  );
  if (host.writers === undefined || asked.size === 0 || until.aborted) {
    return NO_WRITERS;
  }
  try {
    const answered = await unlessEnded(until, host.writers([...asked.values()], until));
    if (answered === ENDED) {
      return NO_WRITERS;
    }
    const known = new Map<string, { readonly said: WakeWriter; readonly own: Writer }>();
    for (const said of answered) {
      // Only what was asked of is heard, and only an answer of the shape one has.
      if (!asked.has(accountKey(said))) {
        continue;
      }
      const member = said.told === true ? said.member : null;
      const own: Writer =
        member !== null
          ? {
              is: member.supervisor === true ? "supervisor" : "member",
              // A login that is not shaped as one is not written into a line: the member is said, unnamed.
              says: ` (${namedAt(member.login, "in the console", "a member of the console")}${member.kind === "agent" ? ", an agent account" : ""}, ${standsOf(member)})`,
            }
          : said.told === true
            ? NO_MEMBER
            : UNSAID;
      known.set(accountKey(said), { said, own });
    }
    return (one) => {
      const of = one === undefined ? undefined : known.get(accountKey(one));
      return one === undefined || of === undefined
        ? UNSAID
        : mostSaid([of.own, elsewhereSaid(elsewhereOf(one, of.said))]);
    };
  } catch {
    return NO_WRITERS;
  }
}
