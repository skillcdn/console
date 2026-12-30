import type { ProviderKey } from "@skillcdn/console/api";
import type { Database } from "../db/client.js";
import { findPersonOfAccount, type PersonRecord, savePerson } from "../db/queries/people.js";
import type { Logger } from "../logger.js";
import type { Clock } from "../ports/clock.js";
import type { ProviderAccount } from "../ports/identity-provider.js";
import type { Membership } from "./membership.js";

// What every sign-in ends in, however the console came to know who signs in: the provider asked
// here, or a ticket of the front door's read (ADR-0362). Membership is decided here and not at
// the provider.

export interface AdmissionOptions {
  readonly database: Database;
  readonly workspaceId: () => Promise<string>;
  readonly membership: Membership;
  readonly clock: Clock;
  readonly logger: Logger;
  /**
   * How many people, and how many agent accounts, the workspace holds at most (ADR-0365), read
   * as each sign-in is decided; unbounded where left out.
   */
  readonly atMost?: (() => { readonly people: number; readonly agentAccounts: number }) | undefined;
}

/**
 * Lets the account a provider named in, and writes down who it is, or refuses it: someone nothing
 * lets in, or someone deactivated, is `refused` and leaves nothing behind (ADR-0022). Someone who
 * is let in where the workspace holds as many as it may is `full`, and leaves nothing either.
 */
export async function admitAccount(
  options: AdmissionOptions,
  provider: ProviderKey,
  account: ProviderAccount,
): Promise<PersonRecord | "refused" | "full"> {
  const { database, membership, clock, logger } = options;
  const workspaceId = await options.workspaceId();
  const admission = await membership.admit(database, workspaceId, provider, account);
  if (admission === undefined) {
    logger.info({ login: account.login, provider }, "a sign-in was refused: not a member");
    return "refused";
  }
  // What a person is is the board's record, changed on the People page; the operator's grant
  // of an administrator's role to a login nobody had signed in with (ADR-0244) is given in
  // `savePerson`, at this first sign-in and once.
  const saved = await savePerson(database, {
    workspaceId,
    host: provider,
    account: {
      hostAccountId: account.accountId,
      login: account.login,
      name: account.name,
      avatarUrl: account.avatarUrl,
      email: account.email,
    },
    source: admission.source,
    listing: admission.listing,
    // An agent account whose account the host never said (ADR-0126) is bound by its login
    // where the organization read here vouched for that login at this very sign-in, and
    // where no organization is read at this provider, since then nothing can vouch.
    bindsByLogin: !membership.readsOrganizationAt(provider) || admission.source === "organization",
    atMost: options.atMost?.(),
    now: clock.now(),
  });
  if (saved === "full") {
    // Said to whoever signs in as well: something here lets them in, and an administrator who is
    // asked to add them would find them added.
    logger.info(
      { provider },
      "a sign-in was refused: the workspace holds as many members as it may",
    );
    return "full";
  }
  if (saved === "deactivated") {
    logger.info({ login: account.login, provider }, "a sign-in was refused: deactivated");
    return "refused";
  }
  if (saved === "another_account" || saved === "unconfirmed") {
    logger.info(
      { login: account.login, provider },
      saved === "another_account"
        ? "a sign-in was refused: the login is an agent account's, bound to another account of the host"
        : "a sign-in was refused: the login is an agent account's the host did not confirm, and the organization does not have it as a member",
    );
    return "refused";
  }
  const { person, joined } = saved;
  logger.info(
    { person: person.id, joined, source: admission.source, provider },
    "a person signed in",
  );
  return person;
}

/**
 * Lets in the account of somebody the workspace has written down, and writes nothing of them: the
 * sign-in of a workspace that is suspended, which is read and takes no change (ADR-0361). What a
 * sign-in otherwise writes is left as it stood: the name and the picture as the provider says
 * them now, the time, a listing bound, a person taken back in, the joining of someone new, and
 * what the board is told of each. `new` for an account nobody has signed in to this workspace
 * with, listed or not: nobody joins while that lasts. `refused` for somebody written down who is
 * out, or whom nothing lets in any more, as at any sign-in.
 */
export async function admitKnownAccount(
  options: AdmissionOptions,
  provider: ProviderKey,
  account: ProviderAccount,
): Promise<PersonRecord | "refused" | "new"> {
  const { database, membership, logger } = options;
  const workspaceId = await options.workspaceId();
  const person = await findPersonOfAccount(database, workspaceId, provider, account.accountId);
  if (person === undefined || !person.signedIn) {
    logger.info(
      { login: account.login, provider },
      "a sign-in was refused: the workspace is suspended, and nobody signs in to it for the first time",
    );
    return "new";
  }
  if (
    !membership.allows(person) ||
    (await membership.admit(database, workspaceId, provider, account)) === undefined
  ) {
    logger.info({ login: account.login, provider }, "a sign-in was refused: not a member");
    return "refused";
  }
  logger.info(
    { person: person.id, provider },
    "a person signed in to a suspended workspace: nothing of them was written",
  );
  return person;
}
