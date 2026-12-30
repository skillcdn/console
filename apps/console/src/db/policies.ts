// The row policies a plugin has in its schema, which may name the roles they are for. A role is the
// server's and is called otherwise wherever the plugin works: at a console of its own, in a
// workspace, in a copy of either that a role of another kind reads. So a policy of a database that
// moves is turned to whoever works there now (ADR-0370), and one that goes on naming the role that
// did before hides every row from the plugin where row security is forced, and keeps that role
// from being dropped.

/** A row policy that names roles, as the catalogue has it; one that is for every role names none and is not read. */
export interface NamingPolicy {
  /** The policy and its table as a statement names them. */
  readonly policy: string;
  readonly schema: string;
  /** Whose the table is. */
  readonly owner: string;
  readonly roles: readonly string[];
}

/** Every such policy of the database, read by whoever may connect; no name in it is looked up but the catalogue's. */
export const NAMING_POLICIES = `
  select pg_catalog.format('%I on %I.%I', p.polname, n.nspname, c.relname) as policy, n.nspname::pg_catalog.text as schema,
         pg_catalog.pg_get_userbyid(c.relowner)::pg_catalog.text as owner,
         array(select r.rolname::pg_catalog.text from pg_catalog.pg_roles r where r.oid = any(p.polroles) order by 1) as roles
    from pg_catalog.pg_policy p join pg_catalog.pg_class c on c.oid = p.polrelid
         join pg_catalog.pg_namespace n on n.oid = c.relnamespace
   where not 0::pg_catalog.oid = any(p.polroles)
   order by 1`;

/** Whether a role is the one a plugin works by in its schema, at a console of its own or in some workspace. */
const worksIn = (schema: string, role: string): boolean =>
  /^plugin_[a-z0-9_]+$/.test(schema) && role.replace(/^cw_[0-9a-f]{16}_p_/, "plugin_") === schema;

/**
 * The roles of a policy that stand for whoever works in its schema: the table's owner, the roles
 * its plugin has had anywhere, and `others`, those that were the console's own there.
 */
export const workersOf = (policy: NamingPolicy, others: readonly string[] = []): string[] =>
  policy.roles.filter(
    (role) => role === policy.owner || others.includes(role) || worksIn(policy.schema, role),
  );

/** The roles a policy names once those that work there are `to`; nothing where it stays as it is. */
export function turnedTo(
  policy: NamingPolicy,
  to: string,
  others: readonly string[] = [],
): readonly string[] | undefined {
  const workers = workersOf(policy, others);
  return workers.every((role) => role === to)
    ? undefined
    : [...new Set([to, ...policy.roles.filter((role) => !workers.includes(role))])];
}
