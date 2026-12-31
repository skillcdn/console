import { hasForbiddenCodePoint } from "@skillcdn/console/api";
import * as z from "zod";
import { systemClock } from "../adapters/system-clock.js";
import { unofferedSaid } from "../auth/offered.js";
import type { WorkspacesConfig } from "../config/config.js";
import { boundTyped } from "../config/limit-sets.js";
import { recordOperatorAct } from "../db/control/audit.js";
import { type ControlDatabase, createControlDatabase } from "../db/control/client.js";
import { getControlSchemaStatus } from "../db/control/migrate.js";
import { closedOf, listWorkspaceRows, type WorkspaceRow } from "../db/control/workspaces.js";
import { createLogger, type Logger } from "../logger.js";
import type { Clock } from "../ports/clock.js";
import type { Quotas } from "../quotas.js";
import { ADMIN_USAGE, type AdminAnswer, adminStep, runAdmin } from "../roles/admin.js";
import { APP_NAME } from "../version.js";
import { type AdoptedWorkspace, adoptWorkspace } from "./adopt.js";
import { checkWorkspaces } from "./check.js";
import { exportWorkspace } from "./export.js";
import { wordsToFinish } from "./half-made.js";
import { workspaceHostOf } from "./host.js";
import type { Random } from "./keys.js";
import {
  type LimitsAsked,
  limitsNoted,
  limitsToKnow,
  runWorkspaceLimits,
  untilTyped,
} from "./limits.js";
import { nameSchema, slugSchema } from "./names.js";
import { stillnessTaker } from "./opening.js";
import { type OperatorAsked, runOperators } from "./operators.js";
import { type NewWorkspace, provisionWorkspace } from "./provision.js";
import { removeWorkspace } from "./removal.js";
import { forgetWorkspaceSecret, turnWorkspaceSecret } from "./rotation.js";
import { changeStanding } from "./standing.js";
import { workspaceNamed } from "./unit-config.js";

/**
 * The workspaces of a deployment that holds several, kept by its operator from the image
 * (ADR-0363, ADR-0364, ADR-0369), run by hand where the control database is reachable, as
 * `migrate` is: `admin workspace new` makes one, or finishes one a run before left half made;
 * `admin workspace list` says which there are; `admin workspace check` reads back what keeps one
 * from another; `admin workspace suspend` keeps one unchanged, `close` keeps it served to
 * nobody, and `resume` serves it again (`standing.ts`); `admin workspace export` says how one is copied out, and writes what no
 * copy carries (`export.ts`); `admin workspace adopt` takes a single console in, its database
 * where it is (`adopt.ts`); `admin workspace delete` takes one that is closed away with all it
 * holds (`removal.ts`);
 * `admin workspace rotate` turns one workspace's own secret, and with `--forget` ends that
 * rotation (`rotation.ts`); `admin operator` keeps who operates the deployment through its own
 * pages (`operators.ts`). The words of a single console, `admin list`, `grant` and
 * `revoke`, keep who administers the workspace `--workspace` names, and are not read without
 * it. Each writes what it did to the operator's record, and no login but an operator's. What it
 * did is written for whoever runs it on the standard output; a refusal on the standard error,
 * and answered `refused`.
 */
export const WORKSPACE_ADMIN_USAGE =
  "admin workspace new <slug> <login> [--name <name>] [--host <host>] | admin workspace list | admin workspace check | admin workspace suspend <slug> | admin workspace close <slug> | admin workspace resume <slug> | admin workspace export <slug> --to <file> | admin workspace adopt <slug> --host <host> [--name <name>] [--files <prefix>] | admin workspace delete <slug> --confirm <slug> [--now] | admin workspace rotate <slug> [--forget] | admin workspace limits <slug> [--set <name|none>] [--limit <bound>=<number>]... [--until <day|none>] [--clear] | admin operator list | admin operator grant <login> | admin operator revoke <login> | admin list --workspace <slug> | admin grant <login> --workspace <slug> | admin revoke <login> --workspace <slug>";

/** The most words the command reads, and the most characters of one: more is nobody's mistake. */
const ARGS_AT_MOST = 40;
const ARG_CHARACTERS_AT_MOST = 400;

export type WorkspaceStep =
  | { readonly step: "list" }
  | { readonly step: "check" }
  | ({ readonly step: "new" } & NewWorkspace)
  | { readonly step: "suspend"; readonly slug: string }
  | { readonly step: "close"; readonly slug: string }
  | { readonly step: "resume"; readonly slug: string }
  | { readonly step: "export"; readonly slug: string; readonly to: string }
  | { readonly step: "delete"; readonly slug: string; readonly atOnce: boolean }
  | ({ readonly step: "adopt" } & AdoptedWorkspace)
  | { readonly step: "rotate"; readonly slug: string; readonly forget: boolean }
  | ({ readonly step: "limits" } & LimitsAsked)
  | ({ readonly step: "operator" } & OperatorAsked)
  /** A single console's words, of the workspace named: `words` is what `adminStep` reads. */
  | { readonly step: "members"; readonly slug: string; readonly words: readonly string[] }
  | { readonly usage: string };

/** What the keys of a console's files begin with, as `S3_KEY_PREFIX` reads it. */
const filesSchema = z
  .string()
  .regex(
    /^(?:[A-Za-z0-9._-]+\/)*(?:[A-Za-z0-9._-]+)?$/,
    "must be folders such as console/, of letters, digits, dots, hyphens and underscores",
  )
  .transform((value) => (value === "" || value.endsWith("/") ? value : `${value}/`));

/** The words of a step apart from what each flag of it is given; nothing where one is not the step's, is said twice or is given nothing. */
function flagsOf<Flag extends string>(
  words: readonly string[],
  flags: readonly Flag[],
): { readonly plain: readonly string[]; readonly given: ReadonlyMap<Flag, string> } | undefined {
  const plain: string[] = [];
  const given = new Map<Flag, string>();
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index] ?? "";
    const flag = flags.find((one) => one === word);
    if (flag !== undefined) {
      const value = words[index + 1];
      if (value === undefined || given.has(flag)) {
        return undefined;
      }
      given.set(flag, value);
      index += 1;
    } else if (word.startsWith("--")) {
      return undefined;
    } else {
      plain.push(word);
    }
  }
  return { plain, given };
}

/** `admin workspace adopt`, its words read. */
function adoptStep(words: readonly string[]): WorkspaceStep {
  const read = flagsOf(words, ["--host", "--name", "--files", "--unopened", "--missing"]);
  const [typed, ...more] = read?.plain ?? [];
  if (read === undefined || typed === undefined || more.length > 0) {
    return { usage: WORKSPACE_ADMIN_USAGE };
  }
  const slug = slugSchema.safeParse(typed);
  if (!slug.success) {
    return slugUsage(slug);
  }
  const hostTyped = read.given.get("--host");
  const host = hostTyped === undefined ? undefined : workspaceHostOf(hostTyped);
  if (host === undefined) {
    return {
      usage:
        "a console that is taken in keeps the host its people reach it at: say it with --host, one name as console.example.com, no port, no address in numbers",
    };
  }
  const nameTyped = read.given.get("--name");
  const name = nameTyped === undefined ? undefined : nameSchema.safeParse(nameTyped);
  if (name?.success === false) {
    return { usage: `a workspace's name ${name.error.issues[0]?.message ?? "is not read"}` };
  }
  const filesTyped = read.given.get("--files");
  const files = filesTyped === undefined ? undefined : filesSchema.safeParse(filesTyped);
  if (files?.success === false) {
    return { usage: `--files ${files.error.issues[0]?.message ?? "is not read"}` };
  }
  const unopenedTyped = read.given.get("--unopened");
  if (unopenedTyped !== undefined && !/^[1-9]\d{0,8}$/.test(unopenedTyped)) {
    return { usage: "--unopened takes how many sealed values were lost before, a number" };
  }
  const missingTyped = read.given.get("--missing");
  if (missingTyped !== undefined && !/^[1-9]\d{0,8}$/.test(missingTyped)) {
    return { usage: "--missing takes how many files were lost before, a number" };
  }
  return {
    step: "adopt",
    slug: slug.data,
    host,
    name: name?.data,
    files: files?.data,
    unopened: unopenedTyped === undefined ? undefined : Number(unopenedTyped),
    missing: missingTyped === undefined ? undefined : Number(missingTyped),
  };
}

/** What is said of a short name that is none. */
const slugUsage = (parsed: { readonly error: z.ZodError }): { readonly usage: string } => ({
  usage: `a workspace's short name ${parsed.error.issues[0]?.message ?? "is not read"}`,
});

/**
 * The workspace a role's words name with `--workspace <slug>`, anywhere among them, and the words
 * without it; no name where it is not said. Said twice, or with nothing after it, it is not read.
 */
export function workspaceFlag(args: readonly string[]):
  | { readonly slug: string | undefined; readonly rest: readonly string[] }
  /** Not read: why, where what follows the flag is no short name; nothing where the flag itself is amiss. */
  | { readonly unread: string | undefined } {
  const rest: string[] = [];
  let slug: string | undefined;
  for (let index = 0; index < args.length; index += 1) {
    const word = args[index] ?? "";
    if (word !== "--workspace") {
      rest.push(word);
      continue;
    }
    const value = args[index + 1];
    if (value === undefined || slug !== undefined) {
      return { unread: undefined };
    }
    const parsed = slugSchema.safeParse(value);
    if (!parsed.success) {
      return { unread: slugUsage(parsed).usage };
    }
    slug = parsed.data;
    index += 1;
  }
  return { slug, rest };
}

/** What the words after `admin` ask for where a deployment holds several workspaces, or why they are not read. */
export function workspaceStep(
  args: readonly string[],
  hostPattern: string | undefined,
): WorkspaceStep {
  if (args.length > ARGS_AT_MOST || args.some((word) => word.length > ARG_CHARACTERS_AT_MOST)) {
    return { usage: WORKSPACE_ADMIN_USAGE };
  }
  if (args[0] === "operator") {
    return operatorStep(args.slice(1));
  }
  if (args[0] !== "workspace") {
    // A single console's words: of one workspace, which is named, or they are not read.
    const flag = workspaceFlag(args);
    if ("unread" in flag) {
      return { usage: flag.unread ?? WORKSPACE_ADMIN_USAGE };
    }
    if (flag.slug === undefined) {
      return { usage: WORKSPACE_ADMIN_USAGE };
    }
    const member = adminStep(flag.rest);
    if ("usage" in member) {
      return { usage: member.usage === ADMIN_USAGE ? WORKSPACE_ADMIN_USAGE : member.usage };
    }
    return { step: "members", slug: flag.slug, words: flag.rest };
  }
  const [, step, ...rest] = args;
  if ((step === "list" || step === "check") && rest.length === 0) {
    return { step };
  }
  if (step === "suspend" || step === "close" || step === "resume") {
    const [typed, ...more] = rest;
    if (typed === undefined || more.length > 0 || typed.startsWith("--")) {
      return { usage: WORKSPACE_ADMIN_USAGE };
    }
    const slug = slugSchema.safeParse(typed);
    return slug.success ? { step, slug: slug.data } : slugUsage(slug);
  }
  if (step === "export") {
    const at = rest.indexOf("--to");
    const to = at === -1 ? undefined : rest[at + 1];
    const [typed, ...more] = rest.filter((_, index) => index !== at && index !== at + 1);
    if (at === -1 || typed === undefined || more.length > 0 || typed.startsWith("--")) {
      return { usage: WORKSPACE_ADMIN_USAGE };
    }
    const slug = slugSchema.safeParse(typed);
    if (!slug.success) {
      return slugUsage(slug);
    }
    return to === undefined || to === "" || to.startsWith("--") || hasForbiddenCodePoint(to)
      ? {
          usage:
            "admin workspace export writes the workspace's secret to a file that is not there yet: say its path with --to",
        }
      : { step, slug: slug.data, to };
  }
  if (step === "delete") {
    // The short name twice: what is asked for is not undone.
    const words = rest.filter((word) => word !== "--now");
    const atOnce = rest.length - words.length;
    const at = words.indexOf("--confirm");
    const again = at === -1 ? undefined : words[at + 1];
    const [typed, ...more] = words.filter(
      (_, index) => at === -1 || (index !== at && index !== at + 1),
    );
    if (typed === undefined || more.length > 0 || atOnce > 1 || typed.startsWith("--")) {
      return { usage: WORKSPACE_ADMIN_USAGE };
    }
    const slug = slugSchema.safeParse(typed);
    if (!slug.success) {
      return slugUsage(slug);
    }
    return again === slug.data
      ? { step, slug: slug.data, atOnce: atOnce === 1 }
      : {
          usage: `admin workspace delete takes a workspace away with all it holds, and is not undone: say its short name again, admin workspace delete ${slug.data} --confirm ${slug.data}`,
        };
  }
  if (step === "rotate") {
    const plain = rest.filter((word) => word !== "--forget");
    const forget = rest.length - plain.length;
    const [typed, ...more] = plain;
    if (typed === undefined || more.length > 0 || forget > 1 || typed.startsWith("--")) {
      return { usage: WORKSPACE_ADMIN_USAGE };
    }
    const slug = slugSchema.safeParse(typed);
    return slug.success
      ? { step: "rotate", slug: slug.data, forget: forget === 1 }
      : slugUsage(slug);
  }
  if (step === "limits") {
    return limitsStep(rest);
  }
  if (step === "adopt") {
    return adoptStep(rest);
  }
  const read = step === "new" ? flagsOf(rest, ["--name", "--host"]) : undefined;
  if (read === undefined) {
    return { usage: WORKSPACE_ADMIN_USAGE };
  }
  const { plain, given } = read;
  const [slugTyped, loginTyped, ...more] = plain;
  if (slugTyped === undefined || loginTyped === undefined || more.length > 0) {
    return { usage: WORKSPACE_ADMIN_USAGE };
  }
  const slug = slugSchema.safeParse(slugTyped);
  if (!slug.success) {
    return slugUsage(slug);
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

/** What an operator who was interrupted runs, for a workspace a word left halfway; and since when one is closed, and from when it may go. */
function goesOnWith(row: WorkspaceRow, now: Date): string {
  const closed = closedOf(row, now);
  if (closed !== undefined) {
    return closedNoted(row, closed);
  }
  switch (row.state) {
    case "making":
      return `: half ${row.adoptedFrom === null ? "made" : "taken in"}, and ${wordsToFinish(row)} goes on with it`;
    case "deleting":
      return `: admin workspace delete ${row.slug} --confirm ${row.slug} goes on with it`;
    default:
      return row.adoptedFrom === null ? "" : ", taken in from a console of its own";
  }
}

/** Since when a workspace is closed, and that it may be deleted for good, by now or from when. */
const closedNoted = (
  { slug }: WorkspaceRow,
  { since, deletableAt, deletable }: NonNullable<ReturnType<typeof closedOf>>,
): string => {
  const words = `admin workspace delete ${slug} --confirm ${slug}`;
  return `: closed since ${since.toISOString()}, and ${
    deletable
      ? `${words} deletes it for good now`
      : `${words} deletes it for good from ${deletableAt.toISOString()} on`
  }`;
};

/** What the words after `admin operator` ask for, or why they are not read: a login as `admin grant` reads one. */
function operatorStep(rest: readonly string[]): WorkspaceStep {
  const [word] = rest;
  if (word !== "list" && word !== "grant" && word !== "revoke") {
    return { usage: WORKSPACE_ADMIN_USAGE };
  }
  const asked = adminStep(rest);
  if ("usage" in asked) {
    return { usage: asked.usage === ADMIN_USAGE ? WORKSPACE_ADMIN_USAGE : asked.usage };
  }
  return asked.step === "list"
    ? { step: "operator", word: "list" }
    : { step: "operator", word: asked.step, login: asked.login };
}

/** What the words after `admin workspace limits` ask for, or why they are not read. */
function limitsStep(rest: readonly string[]): WorkspaceStep {
  const [typed, ...flags] = rest;
  if (typed === undefined || typed.startsWith("--")) {
    return { usage: WORKSPACE_ADMIN_USAGE };
  }
  const slug = slugSchema.safeParse(typed);
  if (!slug.success) {
    return slugUsage(slug);
  }
  let set: string | null | undefined;
  let until: Date | null | undefined;
  let clear = false;
  const bounds: Partial<Record<keyof Quotas, number>> = {};
  for (let index = 0; index < flags.length; index += 1) {
    const word = flags[index] ?? "";
    if (word === "--clear" && !clear) {
      clear = true;
      continue;
    }
    const value = flags[index + 1];
    if (value === undefined) {
      return { usage: WORKSPACE_ADMIN_USAGE };
    }
    index += 1;
    if (word === "--set" && set === undefined) {
      if (value !== "none" && !/^[a-z][a-z0-9-]{0,39}$/.test(value)) {
        return {
          usage:
            "a set's name is lowercase letters, digits and hyphens, a letter first, forty at most; none for the deployment's default",
        };
      }
      set = value === "none" ? null : value;
    } else if (word === "--until" && until === undefined) {
      const moment = value === "none" ? null : untilTyped(value);
      if (moment === undefined) {
        return {
          usage: "an end is a day, as 2027-03-31, a moment as ISO 8601 writes one, or none",
        };
      }
      until = moment;
    } else if (word === "--limit") {
      const bound = boundTyped(value);
      if ("said" in bound) {
        return { usage: bound.said };
      }
      if (bounds[bound.bound] !== undefined) {
        return { usage: `--limit: ${bound.bound} is said twice` };
      }
      bounds[bound.bound] = bound.value;
    } else {
      return { usage: WORKSPACE_ADMIN_USAGE };
    }
  }
  return {
    step: "limits",
    slug: slug.data,
    clear,
    ...(set === undefined ? {} : { set }),
    ...(until === undefined ? {} : { until }),
    ...(Object.keys(bounds).length === 0 ? {} : { bounds }),
  };
}

export interface WorkspaceAdminOptions {
  readonly clock?: Clock | undefined;
  /** Random bytes for a new workspace's name and secrets; a test's own where it must know them. */
  readonly random?: Random | undefined;
  /** The migrations the build that makes a workspace ships: its journal's, or what a test has stand for another build's. */
  readonly ships?: readonly string[] | undefined;
  /** An open control database, where the caller holds one; the words open and close their own otherwise. */
  readonly control?: ControlDatabase | undefined;
  /** Where a step says what it is at, or how many values it sealed again: the role's own, or one made here. */
  readonly logger?: Logger | undefined;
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
    const logger = options.logger ?? createLogger({ level: config.logLevel, role: "admin" });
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
                    }, database ${row.databaseName}${limitsNoted(row, now)}${goesOnWith(row, now)}`,
                ),
              ].join("\n"),
        refused: false,
      };
    }
    if (asked.step === "check") {
      const checked = await checkWorkspaces(config, control, logger);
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
      // What there is to know of the limits (ADR-0365) beside what keeps workspaces apart.
      const rows = await listWorkspaceRows(control);
      const notes = [
        ...checked.notes,
        ...limitsToKnow(config, rows),
        ...rows.flatMap((row) => {
          const closed = closedOf(row, now);
          return closed === undefined ? [] : [`${row.slug}${closedNoted(row, closed)}`];
        }),
      ];
      const lines = [
        checked.holds
          ? `${checked.workspaces} ${checked.workspaces === 1 ? "workspace" : "workspaces"}: each one's database lets in its own role alone, and the control database is closed to them`
          : `${checked.amiss.length} of what keeps one workspace from another ${checked.amiss.length === 1 ? "does" : "do"} not hold:`,
        ...checked.amiss.map((one) => `  ${one}`),
        ...(notes.length === 0 ? [] : ["to know:", ...notes.map((one) => `  ${one}`)]),
      ];
      return { said: lines.join("\n"), refused: !checked.holds };
    }
    if (asked.step === "suspend" || asked.step === "close" || asked.step === "resume") {
      const takeStillnessOut = stillnessTaker({
        config,
        logger,
        applicationName: `${APP_NAME}-admin`,
      });
      return await changeStanding({ control, now, takeStillnessOut }, asked.step, asked.slug);
    }
    if (asked.step === "export") {
      return await exportWorkspace({ config, control, logger, now }, asked.slug, asked.to);
    }
    if (asked.step === "delete") {
      const { slug, atOnce } = asked;
      return await removeWorkspace({ config, control, logger, now, atOnce }, slug);
    }
    if (asked.step === "adopt") {
      const { step: _step, ...console } = asked;
      return await adoptWorkspace(
        { config, control, logger, now, random: options.random },
        console,
      );
    }
    if (asked.step === "rotate") {
      const rotation = {
        config,
        control,
        logger,
        now,
        random: options.random,
      };
      // Awaited here: the control database is closed once this answers.
      return await (asked.forget
        ? forgetWorkspaceSecret(rotation, asked.slug)
        : turnWorkspaceSecret(rotation, asked.slug));
    }
    if (asked.step === "limits") {
      const { step: _step, ...limits } = asked;
      // Awaited here: the control database is closed once this answers.
      return await runWorkspaceLimits({ config, control, now }, limits);
    }
    if (asked.step === "operator") {
      // Awaited here: the control database is closed once this answers.
      return await runOperators({ control, now, auth: config.auth }, asked);
    }
    if (asked.step === "members") {
      // Who administers one workspace, by a single console's own words over its database. The
      // record says the act and the workspace, never the login.
      const named = await workspaceNamed(config, control, asked.slug);
      const answered: AdminAnswer =
        "said" in named
          ? { said: named.said, refused: true }
          : await runAdmin(named.unit, asked.words, { signIn: config.auth });
      await recordOperatorAct(control, {
        act: `admin ${asked.words[0]}`,
        workspaceId: "said" in named ? undefined : named.row.id,
        outcome: "usage" in answered || answered.refused ? "refused" : "done",
        detail: { slug: asked.slug },
        now,
      });
      return answered;
    }
    const { step: _step, ...workspace } = asked;
    const nobodys = unofferedSaid(config.auth, asked.administrator);
    if (nobodys !== undefined) {
      return { said: nobodys, refused: true };
    }
    const made = await provisionWorkspace(
      { config, control, now, random: options.random, ships: options.ships },
      workspace,
    );
    switch (made.outcome) {
      case "made":
        return {
          said: `${made.workspace.slug} is ${made.resumed ? "made whole" : "made"}, and answers at ${made.workspace.host}: ${asked.administrator} is let in, and made its administrator at the first sign-in${
            made.unlisted.length === 0
              ? ""
              : `; ${made.unlisted.join(", ")}, listed by a run before, ${made.unlisted.length === 1 ? "is" : "are"} listed no more`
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
