import { ApiError } from "../client.js";
import type { OtherConsoles } from "./consoles.js";
import { consolePlace } from "./consoles.js";
import { MAX_WRITERS_ASKED } from "./messenger-writers.js";
import type { WakeAccount, WakeHost, WakeWriter, WriterElsewhere } from "./types.js";

// Who wrote at a messenger the account's own console is told nothing of (ADR-0394,
// docs/specs/runner/other-consoles.md): asked of the other consoles the account is a member of,
// each with the sign-in it gave. A console is asked of a workspace first, by nobody's account,
// and of who writes there only where it is told of that workspace: it learns of no other who
// writes to the account. What it answers is untrusted, and lifts no bound (`consoleStands`).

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

const keyOf = (one: WakeAccount): string => `${one.workspace} ${one.account}`;

/** What the other consoles say of accounts at a messenger, by `workspace account`; of one none is told of, nothing. */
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
    const all = (await others().catch(() => [])).filter((one) => !off(consolePlace(one.url)));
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
        const says = (account: WakeAccount, member: WriterElsewhere["member"]): void => {
          found.set(keyOf(account), [...(found.get(keyOf(account)) ?? []), { at, member }]);
        };
        /** Of a console that was told of a workspace, what is asked now and not answered. */
        const unanswered = (some: readonly WakeAccount[]): void => {
          for (const account of some) {
            if (told.get(nameOf(account.workspace))?.told === true) {
              says(account, undefined);
            }
          }
        };
        if (now() < (resting.get(one.url) ?? 0)) {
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
            const answers = new Map((await ask(some)).map((answer) => [keyOf(answer), answer]));
            for (const account of some) {
              const answer = answers.get(keyOf(account));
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
            resting.set(one.url, now() + (refused ? UNTOLD_FOR_MS : AGAIN_AFTER_MS));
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
 * where it is told nothing of a workspace. What they say goes beside its answer, each by name.
 */
export const alsoElsewhere =
  (
    ask: NonNullable<WakeHost["writers"]>,
    messenger: string,
    elsewhere: AskedElsewhere,
  ): NonNullable<WakeHost["writers"]> =>
  async (accounts, signal) => {
    const answered = await ask(accounts, signal);
    const said = new Map(answered.map((one) => [keyOf(one), one]));
    const rest = accounts.filter((one) => said.get(keyOf(one))?.told !== true);
    const beside =
      rest.length === 0
        ? new Map()
        : await elsewhere(messenger, rest, signal).catch(() => new Map());
    return beside.size === 0
      ? answered
      : accounts.map((one) => {
          const own = said.get(keyOf(one)) ?? { ...one, told: false, member: null };
          const others = beside.get(keyOf(one));
          return others === undefined ? own : { ...own, elsewhere: others };
        });
  };
