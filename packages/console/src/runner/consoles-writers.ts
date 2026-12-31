import { ApiError } from "../client.js";
import type { OtherConsoles } from "./consoles.js";
import { consolePlace } from "./consoles.js";
import { accountKey, eachOnce, MAX_WRITERS_ASKED } from "./messenger-writers.js";
import type { WakeAccount, WakeHost, WakeWriter, WriterElsewhere } from "./types.js";

// Who wrote at a messenger whom the account's own console knows nobody for (ADR-0394,
// docs/specs/runner/other-consoles.md): asked of the other consoles the account is a member of,
// each with the sign-in it gave. A console is asked of a workspace first, by nobody's account,
// and of who writes there only where it is told of that workspace; of whoever writes to the
// account directly, in no workspace, each is asked in those it is told of. What it answers is
// untrusted, and lifts no bound (`consoleStands`).

/** How long the other consoles have, all of them together: the message waits for it. */
export const ELSEWHERE_MS = 2_500;
/** For how long a console told of a workspace is taken as told, and one told of none as not. */
const TOLD_FOR_MS = 60 * 60_000;
const UNTOLD_FOR_MS = 10 * 60_000;
/** For how long one that gave no answer is not asked again: no message waits for it meanwhile. */
const AGAIN_AFTER_MS = 60_000;
/** Of how many workspaces it is remembered what a console said. */
const WORKSPACES_MOST = 200;
/** An account no messenger gives anybody: asked of to learn whether a console is told of a workspace. */
const NOBODY = "0";

/** What the other consoles say of accounts at a messenger, by `accountKey`; of one none is told of, nothing. */
export type AskedElsewhere = (
  messenger: string,
  accounts: readonly WakeAccount[],
  signal: AbortSignal,
) => Promise<ReadonlyMap<string, readonly WriterElsewhere[]>>;

/** Asks the consoles side by side, and remembers of each what it is told of. `off` names one the account has asked nothing. */
export function askingElsewhere(
  others: OtherConsoles,
  now: () => number,
  off: (place: string) => boolean = () => false,
): AskedElsewhere {
  /** By console, messenger and workspace: whether it is told of it, and until when that is gone by. */
  const told = new Map<string, { readonly told: boolean; readonly until: number }>();
  const resting = new Map<string, number>();
  return async (messenger, accounts, signal) => {
    const found = new Map<string, WriterElsewhere[]>();
    const all = (await others().catch(() => [])).filter(
      (one) => one.unasked === undefined && !off(consolePlace(one.url)),
    );
    if (all.length === 0 || accounts.length === 0 || signal.aborted) {
      return found;
    }
    const until = AbortSignal.any([signal, AbortSignal.timeout(ELSEWHERE_MS)]);
    const workspaces = [...new Set(accounts.map((one) => one.workspace))];
    await Promise.all(
      all.map(async (one) => {
        const at = new URL(one.url).host;
        const nameOf = (workspace: string): string =>
          `${one.url} ${one.account ?? ""} ${messenger} ${workspace}`;
        const ask = async (some: readonly WakeAccount[]): Promise<readonly WakeWriter[]> =>
          (await one.client.writers({ messenger, accounts: [...some] }, until)).items;
        // A console says one thing of an account, whichever sign-in there it was asked with.
        const says = (account: WakeAccount, member: WriterElsewhere["member"]): void => {
          const all = found.get(accountKey(account)) ?? [];
          const was = all.find((each) => each.at === at);
          if (was === undefined) {
            found.set(accountKey(account), [...all, { at, member }]);
          } else if (was.member === undefined || (was.member === null && member !== undefined)) {
            all.splice(all.indexOf(was), 1, { at, member });
          }
        };
        /** Of a console that was told of a workspace, what is asked now and not answered. */
        const unanswered = (some: readonly WakeAccount[]): void => {
          for (const account of some) {
            if (told.get(nameOf(account.workspace))?.told === true) {
              says(account, undefined);
            }
          }
        };
        const sign = `${one.url} ${one.account ?? ""}`;
        if (now() < (resting.get(sign) ?? 0)) {
          unanswered(accounts);
          return;
        }
        let rest = accounts;
        try {
          const unknown = workspaces.filter(
            (workspace) => now() >= (told.get(nameOf(workspace))?.until ?? 0),
          );
          for (let from = 0; from < unknown.length; from += MAX_WRITERS_ASKED) {
            const some = unknown.slice(from, from + MAX_WRITERS_ASKED);
            const answers = await ask(some.map((workspace) => ({ workspace, account: NOBODY })));
            for (const workspace of some) {
              const is = answers.some(
                (answer) => answer.workspace === workspace && answer.told === true,
              );
              const name = nameOf(workspace);
              told.delete(name);
              told.set(name, { told: is, until: now() + (is ? TOLD_FOR_MS : UNTOLD_FOR_MS) });
            }
          }
          rest = accounts.filter((one) => told.get(nameOf(one.workspace))?.told === true);
          while (rest.length > 0) {
            const some = rest.slice(0, MAX_WRITERS_ASKED);
            const answers = new Map(
              (await ask(some)).map((answer) => [accountKey(answer), answer]),
            );
            for (const account of some) {
              const answer = answers.get(accountKey(account));
              if (answer?.told === true) {
                // Of the member, what is said of anybody: never that they supervise the account.
                says(
                  account,
                  answer.member === null
                    ? null
                    : {
                        login: answer.member.login,
                        kind: answer.member.kind,
                        administrator: answer.member.administrator === true,
                      },
                );
              }
            }
            rest = rest.slice(MAX_WRITERS_ASKED);
          }
        } catch (error) {
          unanswered(rest);
          // One too old for the question, or that takes the sign-in no more, stays so for a while.
          const refused =
            error instanceof ApiError &&
            error.status >= 400 &&
            error.status < 500 &&
            error.status !== 429;
          if (!signal.aborted) {
            resting.set(sign, now() + (refused ? UNTOLD_FOR_MS : AGAIN_AFTER_MS));
          }
        }
      }),
    );
    for (const name of [...told.keys()].slice(0, Math.max(0, told.size - WORKSPACES_MOST))) {
      told.delete(name);
    }
    return found;
  };
}

/**
 * Who wrote, asked of the account's own console, whose answer stands, and of the others only
 * whoever it knows by none of the accounts asked of, in the workspaces their messages were
 * written in (`WakeAccount.place`): nothing waits for another console to hear of whom its own
 * knows. What the others say goes beside its answer, each by name.
 */
export const alsoElsewhere =
  (
    ask: NonNullable<WakeHost["writers"]>,
    messenger: string,
    elsewhere: AskedElsewhere,
  ): NonNullable<WakeHost["writers"]> =>
  async (accounts, signal) => {
    const each = [...eachOnce(accounts).values()];
    const plain = ({ workspace, account }: WakeAccount): WakeAccount => ({ workspace, account });
    const answered = await ask(each.map(plain), signal);
    const known = new Set(
      answered.flatMap((one) => (one.told === true && one.member !== null ? [one.account] : [])),
    );
    const rest = each.filter((one) => one.place !== "beside" && !known.has(one.account));
    const others =
      rest.length === 0
        ? new Map()
        : await elsewhere(messenger, rest.map(plain), signal).catch(() => new Map());
    if (others.size === 0) {
      return answered;
    }
    const said = new Map(answered.map((one) => [accountKey(one), one]));
    return each.map((one) => {
      const own = said.get(accountKey(one)) ?? { ...plain(one), told: false, member: null };
      const there = others.get(accountKey(one));
      return there === undefined ? own : { ...own, elsewhere: there };
    });
  };
