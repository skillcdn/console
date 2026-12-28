import type { HostedRow } from "../db/queries/hosting.js";
import type { SignInKeeper } from "./sends.js";

/** The products' sign-ins of a workspace's accounts, as the role reads them. */
export interface SignIns {
  readonly keeper: SignInKeeper;
  /** Of some accounts, those with a sign-in of the product their settings name that stands: by their ids, and nothing of a sign-in. */
  linked(accounts: readonly HostedRow[]): Promise<ReadonlySet<string>>;
}

/** A console no sign-in is linked at: every account waits for one. */
export const noSignIns = (): SignIns => ({
  keeper: { open: async () => undefined, renewed: async () => undefined },
  linked: async () => new Set(),
});
