import { hasForbiddenCodePoint } from "@skillcdn/console/api";
import * as z from "zod";
import { systemClock } from "../adapters/system-clock.js";
import type { WorkspacesConfig } from "../config/config.js";
import { recordOperatorAct } from "../db/control/audit.js";
import { type ControlDatabase, createControlDatabase } from "../db/control/client.js";
import { getControlSchemaStatus } from "../db/control/migrate.js";
import { listWorkspaceRows } from "../db/control/workspaces.js";
import type { Clock } from "../ports/clock.js";
import { type AdminAnswer, adminStep } from "../roles/admin.js";
import { APP_NAME } from "../version.js";
import { checkWorkspaces } from "./check.js";
import { workspaceHostOf } from "./host.js";
import type { Random } from "./keys.js";
import { type NewWorkspace, provisionWorkspace } from "./provision.js";

/**
 * The workspaces of a deployment that holds several, kept by its operator from the image
 * (ADR-0363, ADR-0364), run by hand where the control database is reachable, as `migrate` is:
 * `admin workspace new` makes one, or finishes one a run before left half made; `admin workspace
 * list` says which there are; `admin workspace check` reads back what keeps one from another.
 * Each writes what it did to the operator's record. What it did is written for whoever runs it
 * on the standard output; a refusal on the standard error, and answered `refused`.
 */
export const WORKSPACE_ADMIN_USAGE =
  "admin workspace new <slug> <login> [--name <name>] [--host <host>] | admin workspace list | admin workspace check";

/** The most words the command reads, and the most characters of one: more is nobody's mistake. */
const ARGS_AT_MOST = 12;
const ARG_CHARACTERS_AT_MOST = 400;

/**
 * What an operator calls a workspace by, and what stands for `{label}` in the deployment's host
 * pattern: one label of a name, lowercase. It names the workspace to people only: nothing at the
 * database or in the bucket is called by it.
 */
const slugSchema = z
  .string()
  .regex(
    /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/,
    "is lowercase letters, digits and hyphens, forty at most, a letter or a digit first and last",
  );

/** What a board is called, as `WORKSPACE_NAME` reads one. */
const nameSchema = z
  .string()
  .trim()
  .min(1, "is empty")
  .max(100, "is longer than 100 characters")
  .refine((value) => !hasForbiddenCodePoint(value), "holds control characters");

export type WorkspaceStep =
  | { readonly step: "list" }
  | { readonly step: "check" }
  | ({ readonly step: "new" } & NewWorkspace)
  | { readonly usage: string };

/** What the words after `admin` ask for where a deployment holds several workspaces, or why they are not read. */
export function workspaceStep(
  args: readonly string[],
  hostPattern: string | undefined,
): WorkspaceStep {
  if (
    args.length > ARGS_AT_MOST ||
    args.some((word) => word.length > ARG_CHARACTERS_AT_MOST) ||
    args[0] !== "workspace"
  ) {
    return { usage: WORKSPACE_ADMIN_USAGE };
  }
  const [, step, ...rest] = args;
  if ((step === "list" || step === "check") && rest.length === 0) {
    return { step };
  }
  if (step !== "new") {
    return { usage: WORKSPACE_ADMIN_USAGE };
  }
  const plain: string[] = [];
  const given = new Map<"--name" | "--host", string>();
  for (let index = 0; index < rest.length; index += 1) {
    const word = rest[index] ?? "";
    if (word === "--name" || word === "--host") {
      const value = rest[index + 1];
      if (value === undefined || given.has(word)) {
        return { usage: WORKSPACE_ADMIN_USAGE };
      }
      given.set(word, value);
      index += 1;
    } else if (word.startsWith("--")) {
      return { usage: WORKSPACE_ADMIN_USAGE };
    } else {
      plain.push(word);
    }
  }
  const [slugTyped, loginTyped, ...more] = plain;
  if (slugTyped === undefined || loginTyped === undefined || more.length > 0) {
    return { usage: WORKSPACE_ADMIN_USAGE };
  }
  const slug = slugSchema.safeParse(slugTyped);
  if (!slug.success) {
    return { usage: `a workspace's short name ${slug.error.issues[0]?.message ?? "is not read"}` };
  }
  const name = nameSchema.safeParse(given.get("--name") ?? slug.data);
  if (!name.success) {
    return { usage: `a workspace's name ${name.error.issues[0]?.message ?? "is not read"}` };
  }
  // A login as `admin grant` reads one: the same rule, said by the same words.
  const login = adminStep(["grant", loginTyped]);
  if (!("step" in login) || login.step !== "grant") {
    return "usage" in login ? login : { usage: WORKSPACE_ADMIN_USAGE };
  }
  const hostTyped = given.get("--host") ?? hostPattern?.replace("{label}", slug.data);
  if (hostTyped === undefined) {
    return {
      usage:
        "a workspace needs a host: say it with --host, or set WORKSPACE_HOST_PATTERN for every new one",
    };
  }
  const host = workspaceHostOf(hostTyped);
  if (host === undefined) {
    return {
      usage:
        "a workspace's host is one name, as console.example.com: no port, no address in numbers",
    };
  }
  return { step: "new", slug: slug.data, name: name.data, host, administrator: login.login };
}

export interface WorkspaceAdminOptions {
  readonly clock?: Clock | undefined;
  /** Random bytes for a new workspace's name and secrets; a test's own where it must know them. */
  readonly random?: Random | undefined;
  /** An open control database, where the caller holds one; the words open and close their own otherwise. */
  readonly control?: ControlDatabase | undefined;
}

export async function runWorkspaceAdmin(
  config: WorkspacesConfig,
  args: readonly string[],
  options: WorkspaceAdminOptions = {},
): Promise<AdminAnswer> {
  const asked = workspaceStep(args, config.control.hostPattern);
  if ("usage" in asked) {
    return asked;
  }
  const control =
    options.control ??
    createControlDatabase({
      connectionString: config.control.url,
      ca: config.database.ca,
      applicationName: `${APP_NAME}-admin`,
    });
  try {
    // Before anything is written: a control database `migrate` has not brought to this build is
    // said so, and not answered by a query that fails on a table it lacks.
    const schema = await getControlSchemaStatus(control);
    if (!schema.current) {
      return {
        said: `the control database is not reachable, or does not hold this build's schema yet (${schema.expected}): run migrate first`,
        refused: true,
      };
    }
    const now = (options.clock ?? systemClock).now();
    if (asked.step === "list") {
      const rows = await listWorkspaceRows(control);
      await recordOperatorAct(control, {
        act: "workspace list",
        outcome: "done",
        detail: { workspaces: rows.length },
        now,
      });
      return {
        said:
          rows.length === 0
            ? "no workspace yet: make the first with admin workspace new <slug> <login>"
            : [
                "workspaces:",
                ...rows.map(
                  (row) =>
                    `  ${row.slug} (${row.name}), ${row.host}, ${row.state}, ${
                      row.schemaVersion === null ? "no schema yet" : `schema ${row.schemaVersion}`
                    }`,
                ),
              ].join("\n"),
        refused: false,
      };
    }
    if (asked.step === "check") {
      const checked = await checkWorkspaces(config, control);
      await recordOperatorAct(control, {
        act: "workspace check",
        outcome: "done",
        detail: {
          workspaces: checked.workspaces,
          amiss: checked.amiss.length,
          behind: checked.behind,
        },
        now,
      });
      const lines = [
        checked.holds
          ? `${checked.workspaces} ${checked.workspaces === 1 ? "workspace" : "workspaces"}: each one's database is its own role's alone, and the control database is closed to them`
          : `${checked.amiss.length} of what keeps one workspace from another ${checked.amiss.length === 1 ? "does" : "do"} not hold:`,
        ...checked.amiss.map((one) => `  ${one}`),
        ...(checked.notes.length === 0
          ? []
          : ["to know:", ...checked.notes.map((one) => `  ${one}`)]),
      ];
      return { said: lines.join("\n"), refused: !checked.holds };
    }
    const { step: _step, ...workspace } = asked;
    const made = await provisionWorkspace(
      { config, control, now, random: options.random },
      workspace,
    );
    switch (made.outcome) {
      case "made":
        return {
          said: `${made.workspace.slug} is ${made.resumed ? "made whole" : "made"}, and answers at ${made.workspace.host}: ${asked.administrator} ${
            made.administrator === "listed"
              ? "is let in, and made its administrator at the first sign-in"
              : "administers it"
          }`,
          refused: false,
        };
      case "refused":
        return { said: made.said, refused: true };
      case "failed":
        return {
          said: `${asked.slug} is half made, and served to nobody: it stopped at its ${made.step}: ${made.said}. Run the same words again once that is mended`,
          refused: true,
        };
    }
  } finally {
    if (options.control === undefined) {
      await control.close();
    }
  }
}
