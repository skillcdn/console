/**
 * The roles of the one image, selected by the container command (ADR-0002): the three a
 * deployment runs, `runner`, which one that runs agent accounts itself starts beside them
 * (ADR-0380), `verify`, which whoever keeps the database runs by hand to check the
 * transcript against its chains (ADR-0090), and `admin`, which the operator runs by hand to
 * keep who administers the workspace (ADR-0244). `migrate` reads one word after it, `reseal`.
 */
export const ROLES = ["api", "worker", "runner", "migrate", "verify", "admin"] as const;

export type Role = (typeof ROLES)[number];

/**
 * What a role exits with beside 0, which the image keeps (docs/specs/stability.md): 1 where
 * `verify` found a transcript that does not hold, `migrate reseal` left a value under the
 * secret before, `migrate` left a workspace behind, or `admin` refused what it was asked; 64
 * for words it does not read; 70 for a failure of its own; 78 for a configuration it cannot
 * run with.
 */
export const IMAGE_EXIT = { refused: 1, usage: 64, failure: 70, configuration: 78 } as const;

/** The words `migrate` and `verify` read after them, as a misuse is answered with them. */
export const ROLE_USAGE = {
  migrate: "migrate [reseal]",
  verify: "verify [<month>...]",
} as const;

export type RoleSelection =
  | { readonly ok: true; readonly role: Role; readonly args: readonly string[] }
  | { readonly ok: false; readonly reason: "missing" | "unknown" };

const isRole = (value: string): value is Role => (ROLES as readonly string[]).includes(value);

/**
 * What the words after `migrate` ask for: none, the migrations a rollout begins with; `reseal`,
 * the step that ends a rotation of the deployment's secret (ADR-0127), run by hand. Anything else
 * is not read, and says so, since a word mistyped must not run the other step.
 */
export function migrateStep(args: readonly string[]): "migrate" | "reseal" | undefined {
  if (args.length === 0) {
    return "migrate";
  }
  return args.length === 1 && args[0] === "reseal" ? "reseal" : undefined;
}

/** The role the command line asks for: its first argument, with the words after it, which are the role's own to read. */
export function selectRole(args: readonly string[]): RoleSelection {
  const [first, ...rest] = args;
  if (first === undefined) {
    return { ok: false, reason: "missing" };
  }
  return isRole(first) ? { ok: true, role: first, args: rest } : { ok: false, reason: "unknown" };
}
