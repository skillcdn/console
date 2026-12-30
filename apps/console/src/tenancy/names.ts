import { takenText } from "@skillcdn/console/api";
import { INVITATION_NOTE_AT_MOST } from "@skillcdn/console/front-door/api";
import * as z from "zod";
import { type Problem, problemOf } from "../http/problem.js";

// What a workspace of a deployment is called, read the same wherever somebody types it: an
// operator at the image's words or at the pages, and whoever was invited to make one.

/**
 * What an operator calls a workspace by, and what stands for `{label}` in the deployment's host
 * pattern: one label of a name, lowercase. It names the workspace to people only: nothing at the
 * database or in the bucket is called by it.
 */
export const slugSchema = z
  .string()
  .regex(
    /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/,
    "is lowercase letters, digits and hyphens, forty at most, a letter or a digit first and last",
  );

/**
 * The labels nobody who was invited is given, beside the front door's own: a name somebody would
 * take for the deployment itself, or for where it writes from, and one that programs under the
 * deployment's name ask by themselves, for a proxy, a mail server or a mail's policy. An
 * operator may still use one.
 */
const RESERVED_LABELS: ReadonlySet<string> = new Set([
  "account",
  "accounts",
  "admin",
  "administrator",
  "api",
  "app",
  "auth",
  "autoconfig",
  "autodiscover",
  "billing",
  "console",
  "docs",
  "front",
  "help",
  "imap",
  "localhost",
  "login",
  "mail",
  "mta-sts",
  "operator",
  "operators",
  "pop",
  "root",
  "security",
  "signin",
  "signup",
  "smtp",
  "sso",
  "status",
  "support",
  "system",
  "workspaces",
  "wpad",
  "www",
]);

/**
 * Whether a label is kept from whoever makes a workspace by an invitation: a reserved one, or one
 * that begins as the letters of another script are written in a host (`xn--`), which a browser
 * may show as a name that looks like somebody else's.
 */
export const isReservedLabel = (label: string): boolean =>
  RESERVED_LABELS.has(label) || label.startsWith("xn--");

/** What a board is called, as `WORKSPACE_NAME` reads one. */
export const nameSchema = z
  .string()
  .trim()
  .min(1, "is empty")
  .max(100, "is longer than 100 characters")
  .superRefine(takenText("line"));

/** What an operator notes on an invitation: a line, or nothing. */
export const noteSchema = z
  .string()
  .trim()
  .max(INVITATION_NOTE_AT_MOST, `is longer than ${INVITATION_NOTE_AT_MOST} characters`)
  .superRefine((note, context) => {
    if (note !== "") {
      takenText("line")(note, context);
    }
  });

/** Why a line is not taken, as a page's request is refused with it: in words, and the character where it is one that does not show. */
export function nameProblem(refused: z.ZodError, what = "name"): Problem {
  const { message, character } = problemOf(refused.issues);
  return { message: `The ${what} ${message}.`, character };
}
