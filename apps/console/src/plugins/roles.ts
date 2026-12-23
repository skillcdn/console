// Who may do what with a plugin (docs/specs/plugins/roles-and-settings.md, "Roles and grants"): a
// plugin names roles; an administrator grants them to a person, to the members of a project, or to
// everyone; `defaultRole` is everyone's without a grant; an administrator holds every role. A
// command, a query, a page or a widget names the roles that may use it, any of them; without roles,
// every member may. Pure: the grants are read by the queries, decided here.

export interface RolesInput {
  /** Whether the person administers the workspace: then every role is theirs. */
  readonly admin: boolean;
  /** The roles the manifest declares. */
  readonly declared: readonly string[];
  /** The role every member holds without a grant, or none. */
  readonly defaultRole: string | undefined;
  /** The roles granted to the person, to the projects they are in, or to everyone, as read. */
  readonly granted: readonly string[];
  /**
   * The roles the person holds by what they are (ADR-0068): a role that follows the reporting
   * line, where someone active reports to them. None when left out.
   */
  readonly followed?: readonly string[] | undefined;
}

/** The roles a person holds in a plugin, among those the manifest declares, in the manifest's order. */
export function rolesHeld(input: RolesInput): string[] {
  if (input.admin) {
    return [...input.declared];
  }
  const held = new Set([...input.granted, ...(input.followed ?? [])]);
  if (input.defaultRole !== undefined) {
    held.add(input.defaultRole);
  }
  return input.declared.filter((role) => held.has(role));
}

/**
 * Whether a person argument that may be anyone (`arg.person({ anyone: true })`, ADR-0185) is
 * resolved among everyone of the workspace for this caller, where it is otherwise one the caller
 * may see: the plugin holds the whole directory now, the operation names roles, and the caller
 * holds one of them `apart` from what every member holds, by a grant of their own or by the
 * reporting line, or administers. Whoever reaches the operation by the default role, by a grant
 * to everyone, or because it names no roles is every member: they name whom they may see, so
 * that a refusal tells nobody whether a login they may not see exists.
 */
export function namesAnyone(input: {
  /** What the plugin was given, as its install has it now. */
  readonly consent: readonly string[];
  /** The roles the operation names, or `null` where every member may use it. */
  readonly required: readonly string[] | null;
  /** The roles the caller holds apart from every member: granted to them, or by the line. */
  readonly apart: readonly string[];
  /** Whether the caller administers the workspace, and so sees everyone already. */
  readonly admin: boolean;
}): boolean {
  if (input.required === null || !input.consent.includes("people:read:all")) {
    return false;
  }
  return input.admin || input.required.some((role) => input.apart.includes(role));
}

/**
 * Whether a person with `held` roles may use what names `required` roles: any of them. `null`
 * names none, and every member may, provided the person is in some role of the plugin, so that a
 * plugin's address and commands are closed to those it is not for; a plugin that declares no
 * roles at all is everyone's.
 */
export function mayUse(
  required: readonly string[] | null,
  held: readonly string[],
  declared: readonly string[],
): boolean {
  if (required !== null) {
    return required.some((role) => held.includes(role));
  }
  return declared.length === 0 || held.length > 0;
}
