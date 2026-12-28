import { createHash } from "node:crypto";
import type { ProviderKey } from "@skillcdn/console/api";
import { openJson, type Secrets, sealJson } from "../auth/secrets.js";
import { type SignInTicket, signInTicketSchema } from "../auth/ticket-login.js";
import type { ProviderAccount } from "../ports/identity-provider.js";

// The ticket a sign-in at the front door is proved to a workspace with (ADR-0362): who signed in
// at the provider, for one workspace, in answer to one browser's challenge, good for a minute and
// read once. It is sealed under the deployment's secret with a purpose of its own, so nothing a
// workspace seals, and nothing else the deployment seals, is ever read as one.
//
// The seal says what a ticket says, and is not what makes one good: the front door has a row
// written at the workspace for each ticket it issues, and a ticket with no row signs nobody in.
// The row is named by a digest of the ticket as sealed, so it is that ticket's and no other's.
// So whoever learned the deployment's secret, or the one it had before, signs in as themselves,
// as before, and as nobody else.

/** How long a ticket is good for: the time of one redirect, with room for a slow one. */
export const TICKET_TTL_MS = 60_000;

/** A ticket sealed, with what its row at the workspace is written from. */
export interface SealedSignInTicket {
  /** What the browser carries to the workspace. */
  readonly sealed: string;
  /** What its row is named by ({@link ticketRowId}). */
  readonly id: string;
  readonly expiresAt: Date;
}

/**
 * What a ticket's row at its workspace is named by: a digest of the ticket as it is sealed, in
 * the shape the column takes. A row is then one ticket's, letter for letter. An id carried
 * inside the seal would be its sealer's to write: whoever learned the deployment's secret could
 * have a ticket issued to themselves, read its id, and seal a second ticket under that id which
 * says anyone.
 */
export function ticketRowId(sealed: string): string {
  const hex = createHash("sha256").update(`sign-in-ticket\n${sealed}`).digest("hex");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join("-");
}

/**
 * Seals a ticket for a workspace. `secrets` is the deployment's sealer. The ticket signs nobody
 * in until its row is written at the workspace, which is its issuer's to have done.
 */
export function sealSignInTicket(
  secrets: Secrets,
  ticket: {
    /** The workspace's id in the registry. */
    readonly workspace: string;
    readonly provider: ProviderKey;
    readonly account: ProviderAccount;
    /** The challenge the workspace sent its browser to the front door with. */
    readonly challenge: string;
  },
  now: Date,
): SealedSignInTicket {
  const exp = now.getTime() + TICKET_TTL_MS;
  const { accountId, login, name, avatarUrl, email } = ticket.account;
  const sealed = sealJson(
    secrets,
    "workspace-ticket",
    {
      aud: ticket.workspace,
      provider: ticket.provider,
      // What the workspace writes down of a person, and no more: a domain the provider vouched
      // for lets nobody into a workspace here, so it does not travel.
      account: { accountId, login, name, avatarUrl, email },
      challenge: ticket.challenge,
      exp,
    },
    new Date(exp),
  );
  return { sealed, id: ticketRowId(sealed), expiresAt: new Date(exp) };
}

/**
 * Opens a ticket for one workspace: what it says where the deployment sealed it for that very
 * workspace and its time is not over, and nothing otherwise. While a secret is being replaced
 * it opens under either, as everything sealed does, so that a sign-in passes between processes
 * that hold the two the other way round: a ticket sealed with a secret that leaked opens too,
 * and signs nobody in, for want of a row. What is handed to a workspace's unit is this function
 * bound to its id, and never the sealer.
 */
export function openSignInTicket(
  secrets: Secrets,
  workspace: string,
  sealed: string,
  now: Date,
): SignInTicket | undefined {
  const parsed = signInTicketSchema.safeParse(openJson(secrets, "workspace-ticket", sealed, now));
  if (!parsed.success || parsed.data.aud !== workspace || parsed.data.exp <= now.getTime()) {
    return undefined;
  }
  const { provider, account, challenge, exp } = parsed.data;
  return {
    id: ticketRowId(sealed),
    provider,
    account: {
      accountId: account.accountId,
      login: account.login,
      name: account.name,
      avatarUrl: account.avatarUrl,
      email: account.email,
    },
    challenge,
    expiresAt: new Date(exp),
  };
}
