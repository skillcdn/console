import { hostOfLogin } from "@skillcdn/console/api";
import { FRONT_PAGES } from "@skillcdn/console/front-door/api";
import { unofferedSaid } from "../auth/offered.js";
import type { AuthConfig } from "../config/config.js";
import { recordOperatorAct } from "../db/control/audit.js";
import type { ControlDatabase } from "../db/control/client.js";
import { grantOperator, listOperators, revokeOperator } from "../db/control/operators.js";
import type { AdminAnswer } from "../roles/admin.js";

// Who operates the deployment through its pages (ADR-0367), kept from the image: `admin operator
// grant <login>`, `list` and `revoke <login>`, run where the control database is reachable. No
// page grants it, so that whoever holds an operator's browser makes no other operator.

export type OperatorAsked =
  { readonly word: "list" } | { readonly word: "grant" | "revoke"; readonly login: string };

export async function runOperators(
  context: {
    readonly control: ControlDatabase;
    readonly now: Date;
    /** The deployment's own origin, where its operators sign in, and the providers they do it through. */
    readonly auth: Pick<AuthConfig, "publicUrl" | "github" | "google">;
  },
  asked: OperatorAsked,
): Promise<AdminAnswer> {
  const { control, now, auth } = context;
  if (asked.word === "list") {
    const standing = await listOperators(control);
    await recordOperatorAct(control, {
      act: "operator list",
      outcome: "done",
      detail: { operators: standing.length },
      now,
    });
    return {
      said:
        standing.length === 0
          ? "nobody operates the deployment through its pages: grant one with admin operator grant <login>"
          : [
              "operators:",
              ...standing.map(
                (one) =>
                  `  ${one.login} (${one.provider}), ${
                    one.lastSignedInAt === null
                      ? "not signed in yet"
                      : `last signed in ${one.lastSignedInAt.toISOString()}`
                  }`,
              ),
            ].join("\n"),
      refused: false,
    };
  }
  const input = { provider: hostOfLogin(asked.login), login: asked.login, now };
  if (asked.word === "grant") {
    const nobodys = unofferedSaid(auth, asked.login);
    if (nobodys !== undefined) {
      return { said: nobodys, refused: true };
    }
    return (await grantOperator(control, input)) === "granted"
      ? {
          said: `${asked.login} operates the deployment at ${auth.publicUrl}${FRONT_PAGES.operator}, from the first sign-in there: whoever holds that login then is bound to the grant`,
          refused: false,
        }
      : { said: `${asked.login} operates the deployment already`, refused: false };
  }
  return (await revokeOperator(control, input)) === "revoked"
    ? {
        said: `${asked.login} operates the deployment no more, and is signed out of its pages`,
        refused: false,
      }
    : { said: `${asked.login} operates nothing here`, refused: true };
}
