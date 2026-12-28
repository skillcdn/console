import { randomUUID } from "node:crypto";
import type { ProviderKey } from "@skillcdn/console/api";
import { openJson, type Secrets, sealJson } from "../auth/secrets.js";
import { type SignInTicket, signInTicketSchema } from "../auth/ticket-login.js";
import type { ProviderAccount } from "../ports/identity-provider.js";

// The ticket a sign-in at the front door is proved to a workspace with (ADR-0362): who signed in
// at the provider, for one workspace, in answer to one browser's challenge, good for a minute and
// read once. It is sealed under the deployment's secret with a purpose of its own, so nothing a
// workspace seals, and nothing else the deployment seals, is ever read as one.

/** How long a ticket is good for: the time of one redirect, with room for a slow one. */
export const TICKET_TTL_MS = 60_000;

/** Seals a ticket for a workspace. `secrets` is the deployment's sealer. */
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
): string {
  const exp = now.getTime() + TICKET_TTL_MS;
  const { accountId, login, name, avatarUrl, email } = ticket.account;
  return sealJson(
    secrets,
    "workspace-ticket",
    {
      jti: randomUUID(),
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
}

/**
 * Opens a ticket for one workspace: what it says where the deployment sealed it for that very
 * workspace and its time is not over, and nothing otherwise. What is handed to a workspace's
 * unit is this function bound to its id, and never the sealer.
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
  const { jti, provider, account, challenge, exp } = parsed.data;
  return {
    id: jti,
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
