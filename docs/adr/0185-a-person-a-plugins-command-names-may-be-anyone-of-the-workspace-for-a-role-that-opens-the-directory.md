# ADR-0185: A person a plugin's command names may be anyone of the workspace, for a role that opens the directory

- Status: Accepted
- Date: 2026-12-01
- Adds to [ADR-0168](0168-a-plugin-that-holds-the-whole-directory-reads-the-people-its-caller-may-see-where-it-asks.md), under which a plugin that holds the whole directory keeps the unnarrowed read for what is its own to decide, and to [ADR-0035](0035-who-may-see-whom-is-decided-by-one-policy-and-the-workspace-keeps-its-settings.md), under which one policy decides who sees whom.

## Context

A person argument of a plugin's command (`arg.person()`) is a login the console resolves to one the caller may see, and refuses where it is none. Where a console keeps its people apart (`peopleVisibility: shared_projects`), that is the people the caller shares a project with, themselves, the administrators and their own line.

A plugin that holds `people:read:all` may show a role of its own the whole directory by its own read, which ADR-0168 leaves it: whoever keeps the leave reads everyone. The command such a role works with then refused the login the page had just shown. A holder of the role who is no administrator could name nobody outside their projects, to enrol them or to read what is kept of them, by the command or from the page, which runs the same command. An integration test reproduced it. An administrator sees everyone and never met it.

## Decision

1. **A person argument says where it may be anyone:** `arg.person({ anyone: true })`. The console then resolves the login among everyone of the workspace where three things hold, and in the caller's view otherwise:
   - the plugin holds `people:read:all` now, by its install's consent;
   - the command or the query names roles;
   - the caller holds one of those roles apart from what every member holds: granted to them by name, to a team they are in, or to the members of a private project that lists them; or held by the reporting line (a role that `follows: "reports"`); or the caller administers the workspace.
2. **Whoever runs it as every member does names whom they may see.** By the default role, by a grant to everyone or to a project open to the workspace, which has everyone in it, or where the operation names no roles, the option changes nothing. Else any member would learn, by whether a login is refused, that someone they may not see is in the workspace, which is what keeping the people apart keeps.
3. **In the caller's view one refusal says both:** `<argument>: no person <login> you may see`, for a login nobody has and for one outside the view. Where the caller may name anyone, a login nobody has is said as that (`no person <login> in the workspace`), since they learn nothing by it.
4. **Without the option nothing changes**, and a console older than 0.6.4 reads past it and resolves in the caller's view: it fails closed. A plugin that relies on it names 0.6.4 as the oldest console it runs on.
5. **No capability and no consent anew.** The option opens to a role's holders what `people:read:all` opened to the plugin's own reads, and the console keeps the matching: an exact login, `me`, and the refusal.
6. **`console-plugin check` says where the option does nothing:** in a manifest that does not declare `people:read:all`, and on an operation that names no roles.

## Consequences

- Who holds a role apart is one query beside the grants (`rolesGrantedApart`), a rule of the policy for a member by name of a private project (`listedInPrivateProject`) and one function that decides (`namesAnyone`), each with its tests; the roles a member holds, and who may use an operation, are decided as before.
- A command open to a role and to the default role beside it serves both: its role's holders name anyone, everyone else whom they see, and the plugin decides by `ctx.caller.roles` what each may do with the person named.
- An administrator who grants such a role to everyone opens nothing by it: the directory is opened by a grant that names whom it is for.
- The plugins that work a directory by a role take the option on the arguments that name a person in that role's commands; until they do, such a command is an administrator's to run for people outside the caller's projects, as it was.
- **Rejected:**
  - resolving among everyone for every caller of a plugin that holds `people:read:all`: a refusal would tell any member whether a login exists;
  - deciding by whether the caller may use the operation alone: the default role is every member's;
  - the login taken as text and resolved by the plugin's own read: every plugin writes the matching, `me` and the refusal again, and a search is no exact match;
  - a capability of its own: nothing is read that `people:read:all` does not already open;
  - refusing such a definition where the operation names no roles: the argument is still a person, resolved as any is, and the check says so to whoever writes the plugin.
