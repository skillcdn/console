import type { HostedDriver } from "@skillcdn/console/api";
import type { Secrets } from "../auth/secrets.js";
import type { Database } from "../db/client.js";
import type { HostedRow } from "../db/queries/hosting.js";
import {
  forgetLinks,
  keepRenewed,
  linkedAmong,
  noteSignInEnd,
  openSignIn,
  signInOut,
  tellSignInEnds,
} from "../db/queries/product-sign-ins.js";
import type { Clock } from "../ports/clock.js";
import type { SendAccount, SignInKeeper } from "./sends.js";

/** The products' sign-ins of a workspace's accounts, as the role reads them. */
export interface SignIns {
  readonly keeper: SignInKeeper;
  /** Of some accounts, those with a sign-in of the product their settings name that stands: by their ids, and nothing of a sign-in. */
  linked(accounts: readonly HostedRow[]): Promise<ReadonlySet<string>>;
  /** The product said when the account's sign-in ends. */
  ends(account: SendAccount, endsAt: Date): Promise<void>;
  /** The product said that nobody is signed in with what it was handed last. */
  out(account: SendAccount): Promise<void>;
  /** Tells whoever linked one that it ends within days, or that it ended; and lets go of what was begun and came to nothing long ago. */
  lookAfter(): Promise<void>;
}

const keyOf = (account: SendAccount): string => `${account.personId}/${account.driver}`;

/** The sign-ins of one workspace's database, opened for the process of the role that has the account. */
export function createSignIns(options: {
  readonly database: Database;
  readonly secrets: Secrets;
  readonly instance: string;
  readonly clock: Clock;
}): SignIns {
  const { database, secrets, instance, clock } = options;
  /** The writing an account's last call was handed: what the product says of its sign-in it says of that one. */
  const handed = new Map<string, number>();
  const of = (account: SendAccount): { personId: string; driver: HostedDriver } => ({
    personId: account.personId,
    driver: account.driver,
  });
  return {
    keeper: {
      async open(account) {
        const opened = await openSignIn(database, secrets, { ...of(account), instance });
        if (opened === undefined) {
          handed.delete(keyOf(account));
        } else {
          handed.set(keyOf(account), opened.version);
        }
        return opened;
      },
      async renewed(account, from) {
        const version = await keepRenewed(database, secrets, { ...of(account), ...from });
        if (version !== undefined) {
          handed.set(keyOf(account), version);
        }
        return version;
      },
    },
    linked: (rows) =>
      linkedAmong(
        database,
        rows.map((row) => ({ personId: row.person.id, driver: row.driver })),
      ),
    async ends(account, endsAt) {
      const version = handed.get(keyOf(account));
      if (version !== undefined) {
        await noteSignInEnd(database, { ...of(account), version, endsAt });
      }
    },
    async out(account) {
      const version = handed.get(keyOf(account));
      if (version !== undefined) {
        await signInOut(database, { ...of(account), version, now: clock.now() });
      }
    },
    async lookAfter() {
      await tellSignInEnds(database, clock.now());
      await forgetLinks(database, clock.now());
    },
  };
}
