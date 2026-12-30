import {
  type FrontInvitation,
  type FrontWorkspaces,
  frontCodeSchema,
  frontNewWorkspaceSchema,
  INVITATION_CODE,
} from "@skillcdn/console/front-door/api";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { hashToken } from "../auth/secrets.js";
import type { WorkspacesConfig } from "../config/config.js";
import type { ControlDatabase } from "../db/control/client.js";
import { readFreeConnections } from "../db/control/cluster.js";
import { listWorkspacesOf } from "../db/control/identities.js";
import {
  findInvitation,
  type InvitationRow,
  noteInvitationRefused,
} from "../db/control/invitations.js";
import { readUnderWay } from "../db/control/making.js";
import { findWorkspaceRow, type WorkspaceRow } from "../db/control/workspaces.js";
import { errorBody } from "../http/error-body.js";
import type { Problem } from "../http/problem.js";
import type { AppEnv } from "../http/request-context.js";
import type { Logger } from "../logger.js";
import type { SignedInAccount } from "../operator/ports.js";
import type { Clock } from "../ports/clock.js";
import { type RefusalCode, statusOf } from "../refusals.js";
import { frontDoorHostOf, workspaceHostOf, workspaceOriginOf } from "./host.js";
import type { Makings } from "./makings.js";
import { isReservedLabel, nameProblem, nameSchema, slugSchema } from "./names.js";
import { countWrongCodes, type Visitors } from "./visitors.js";

// What the front door answers somebody who is signed in to nothing (ADR-0368): the workspaces
// their account signs in to, and the workspace an invitation makes for them. Everything here is
// asked with the sealed word of who they are (`visitors.ts`), and answers of nobody else. A code
// that opens nothing for them is answered one way, whether it never was, is over, was used or is
// meant for another, and what stopped a making is said to them without a word of the server's.

const MAX_BODY_BYTES = 8 * 1024;

type VisitorEnv = AppEnv & { Variables: { visitor: SignedInAccount } };
type Asked = Context<VisitorEnv>;

export interface FrontRoutesOptions {
  readonly config: WorkspacesConfig;
  readonly control: ControlDatabase;
  readonly visitors: Visitors;
  readonly makings: Pick<Makings, "begin">;
  readonly clock: Clock;
  readonly logger: Logger;
}

export function frontRoutes(options: FrontRoutesOptions): Hono<VisitorEnv> {
  const { config, control, visitors, makings, clock, logger } = options;
  const { publicUrl } = config.auth;
  const front = frontDoorHostOf(publicUrl);
  const { hostPattern } = config.control;
  const wrongCodes = countWrongCodes(clock);

  const refuse = (c: Asked, code: RefusalCode, said: string | Problem): Response =>
    c.json(errorBody(code, said), statusOf(code));
  const nothing = (c: Asked): Response => refuse(c, "not_found", "There is nothing at this path.");
  const bodyOf = async (c: Asked): Promise<unknown> => {
    try {
      return await c.req.json();
    } catch {
      return undefined;
    }
  };

  /** The hash of a code as it was typed or followed, or nothing for what is no code's shape. */
  const hashOf = (code: string): string | undefined =>
    INVITATION_CODE.test(code) ? hashToken(code) : undefined;
  const keyOf = (who: SignedInAccount): string => `${who.provider}:${who.accountId}`;
  const unknownCode = (c: Asked): Response => {
    wrongCodes.add(keyOf(c.get("visitor")));
    return refuse(
      c,
      "invitation.unknown",
      "This invitation is over, was used, or is for another account.",
    );
  };
  const tooMany = (c: Asked): Response | undefined => {
    if (!wrongCodes.isOver(keyOf(c.get("visitor")))) {
      return undefined;
    }
    c.header("retry-after", "60");
    return refuse(c, "invitation.too_many", "Too many codes were tried. Wait a minute.");
  };

  /** An invitation as whoever holds it reads it: what it makes an address of, and the workspace it is making. */
  const invitationOf = (row: WorkspaceRow | undefined, underWay: boolean): FrontInvitation => ({
    hostPattern: hostPattern ?? "",
    workspace:
      row === undefined
        ? null
        : {
            name: row.name,
            host: row.host,
            url: workspaceOriginOf(publicUrl, row.host),
            state: row.state,
            making:
              row.state === "making"
                ? { step: row.makingStep, stopped: row.makingStoppedAt !== null || !underWay }
                : null,
          },
  });
  /** The workspace an invitation has made, or that it made none yet, or one that was taken away since. */
  const madeBy = async (invitation: InvitationRow): Promise<WorkspaceRow | "none" | "gone"> => {
    if (invitation.workspaceId === null) {
      return "none";
    }
    const row = await findWorkspaceRow(control, { id: invitation.workspaceId });
    return row === undefined || row.state === "deleting" ? "gone" : row;
  };

  const app = new Hono<VisitorEnv>();
  app.use(async (c, next) => {
    c.header("cache-control", "no-store");
    const visitor = visitors.resolve(c.req.header("cookie"));
    if (visitor === undefined) {
      return refuse(c, "visitor.required", "Sign in to continue.");
    }
    if (c.req.method !== "GET" && c.req.header("origin") !== publicUrl) {
      return refuse(
        c,
        "auth.forbidden_origin",
        "This request must come from the console's own pages.",
      );
    }
    c.set("visitor", visitor);
    return next();
  });
  app.use(
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: (c) => c.json(errorBody("request.too_large", "The request body is too large."), 413),
    }),
  );

  app.post("/sign-out", (c) => {
    c.header("set-cookie", visitors.end());
    return c.body(null, 204);
  });

  app.get("/workspaces", async (c) => {
    const rows = await listWorkspacesOf(control, c.get("visitor"));
    return c.json({
      workspaces: rows.map((row) => ({
        name: row.name,
        host: row.host,
        url: workspaceOriginOf(publicUrl, row.host),
        suspended: row.state === "suspended",
      })),
    } satisfies FrontWorkspaces);
  });

  // Asked with the code in the body, so that no address of the API's, which a proxy may write
  // down, carries one.
  app.post("/invitation", async (c) => {
    const over = tooMany(c);
    if (over !== undefined) {
      return over;
    }
    const body = frontCodeSchema.safeParse(await bodyOf(c));
    const hash = body.success ? hashOf(body.data.code) : undefined;
    const invitation =
      hash === undefined
        ? undefined
        : await findInvitation(control, hash, c.get("visitor"), clock.now());
    if (invitation === undefined) {
      return unknownCode(c);
    }
    const made = await madeBy(invitation);
    if (made === "gone") {
      return unknownCode(c);
    }
    const row = made === "none" ? undefined : made;
    const underWay = row?.state === "making" && (await readUnderWay(control))(row.id);
    return c.json(invitationOf(row, underWay));
  });

  app.post("/invitation/workspace", async (c) => {
    const over = tooMany(c);
    if (over !== undefined) {
      return over;
    }
    const body = frontNewWorkspaceSchema.safeParse(await bodyOf(c));
    if (!body.success) {
      return refuse(c, "request.invalid", "A workspace is a name and an address of its own.");
    }
    const visitor = c.get("visitor");
    const now = clock.now();
    const hash = hashOf(body.data.code);
    const found =
      hash === undefined ? undefined : await findInvitation(control, hash, visitor, now);
    if (hash === undefined || found === undefined) {
      return unknownCode(c);
    }
    const before = await madeBy(found);
    if (before === "gone") {
      return unknownCode(c);
    }
    if (before !== "none" && before.state !== "making") {
      // Made while they were away, or by a second press of the button.
      return c.json(invitationOf(before, false));
    }
    if (before !== "none" && before.makingStoppedAt === null) {
      // It is being made this moment, whoever asked for that: there is nothing to go on with.
      if ((await readUnderWay(control))(before.id)) {
        return c.json(invitationOf(before, true), 202);
      }
    }

    // What is asked for: what they typed, or, of one half made, what it was begun as.
    let asked: { readonly slug: string; readonly name: string; readonly host: string };
    if (before === "none") {
      const name = nameSchema.safeParse(body.data.name ?? "");
      if (!name.success) {
        return refuse(c, "invitation.name_invalid", nameProblem(name.error));
      }
      const label = slugSchema.safeParse((body.data.label ?? "").trim().toLowerCase());
      if (!label.success) {
        return refuse(
          c,
          "invitation.label_invalid",
          "An address is lowercase letters, digits and hyphens, forty at most, a letter or a digit first and last.",
        );
      }
      const host = workspaceHostOf((hostPattern ?? "").replace("{label}", label.data));
      if (host === undefined) {
        return refuse(
          c,
          "invitation.no_address",
          "This deployment makes no address of its own for a workspace.",
        );
      }
      // One answer for every label that is not theirs to have, whoever or whatever has it.
      if (
        host === front ||
        isReservedLabel(label.data) ||
        (await findWorkspaceRow(control, { slug: label.data })) !== undefined ||
        (await findWorkspaceRow(control, { host })) !== undefined
      ) {
        return refuse(c, "invitation.label_taken", "That address is taken. Choose another.");
      }
      asked = { slug: label.data, name: name.data, host };
    } else {
      asked = { slug: before.slug, name: before.name, host: before.host };
    }

    // The server is asked first whether it has room for what a workspace may hold, and nothing
    // is begun where it has none: a making that stopped for it would stand half made in the way
    // of the rest. The words send whoever asks to the operator, who then finds why.
    const free = await readFreeConnections(control);
    const needed = config.control.connectionLimit;
    if (free < needed) {
      if (await noteInvitationRefused(control, found.id, "no_room", now)) {
        logger.warn(
          { invitation: found.id, free, needed },
          "an invitation made no workspace: the server has fewer connections left than one may hold (WORKSPACE_CONNECTION_LIMIT)",
        );
      }
      return refuse(
        c,
        "invitation.no_room",
        "There is no room for another workspace here now. Tell whoever invited you.",
      );
    }
    const begun = await makings.begin(undefined, {
      ...asked,
      administrator: visitor.login,
      invitation: {
        id: found.id,
        by: { provider: visitor.provider, accountId: visitor.accountId },
        limitSet: found.limitSet,
      },
    });
    if ("begun" in begun) {
      return c.json(invitationOf(begun.begun, true), 202);
    }
    // Two presses at once: the one that came second finds what the first began, and of two
    // people with one invitation the second finds that it is over.
    const standing = await findInvitation(control, hash, visitor, now);
    if (standing === undefined) {
      return unknownCode(c);
    }
    const other = await madeBy(standing);
    if (typeof other !== "string") {
      return c.json(invitationOf(other, (await readUnderWay(control))(other.id)), 202);
    }
    if (begun.step === "row") {
      return refuse(c, "invitation.label_taken", "That address is taken. Choose another.");
    }
    if (begun.why !== "busy") {
      // What the server refused is in the log by now (`makings.ts`), which is where the note leads.
      await noteInvitationRefused(control, found.id, "server", now);
    }
    return refuse(
      c,
      "invitation.not_now",
      "The workspace could not be made now. Try again in a minute.",
    );
  });

  app.all("*", nothing);
  return app;
}
