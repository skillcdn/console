import { takenText } from "@skillcdn/console/api";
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

/** What a board is called, as `WORKSPACE_NAME` reads one. */
export const nameSchema = z
  .string()
  .trim()
  .min(1, "is empty")
  .max(100, "is longer than 100 characters")
  .superRefine(takenText("line"));

/** Why a name is not taken, as a page's request is refused with it: in words, and the character where it is one that does not show. */
export function nameProblem(refused: z.ZodError): Problem {
  const { message, character } = problemOf(refused.issues);
  return { message: `The name ${message}.`, character };
}
