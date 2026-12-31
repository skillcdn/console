import type { ProviderKey } from "@skillcdn/console/api";

/** Which account somebody signs in with, by the provider's own id for it and never by a login, which may pass to another. */
export interface SignInAccount {
  readonly provider: ProviderKey;
  readonly accountId: string;
}

/**
 * Whether an account is an operator's of the deployment this workspace is one of (ADR-0367). The
 * deployment knows it and a workspace asks: answered `false` where it cannot be told, never
 * thrown, since what stands on it is refused then. Asked `briefly`, for what a page says of it
 * and nothing is done by, it is answered within a small part of a second, and `false` unasked for
 * some seconds after one that was not answered.
 */
export type OperatesDeployment = (account: SignInAccount, briefly?: true) => Promise<boolean>;
