# Roles and settings

A page of [the specification of plugins](../plugins.md), whose words it uses.

## Roles and grants

- A plugin declares roles; what each means is the plugin's to say in its description and to enforce where it reads, since the console knows a role by its name alone.
- A grant is an administrator's: a role to a person, to the members of a project (a grant that follows the membership), to a team ([ADR-0073](../../adr/workspace.md)),
  whose members hold it as the membership stands, to everyone, or to another plugin, which holds it as itself ([ADR-0072](../../adr/plugin-permissions.md)).
  `defaultRole` is everyone's without a grant.
  A role with `follows: "reports"` is held by whoever someone active reports to, read from the directory on every call, so that it comes and goes with the reporting line ([ADR-0068](../../adr/decisions-and-notifications.md));
  `ctx.console.people.granted(role)` lists them, with whoever was granted the role besides, and the settings page says so.
  An administrator holds every role of every plugin.
- A command, query, page, widget or endpoint names the roles that may use it (any of them); without `roles`, every member may.
  A collection names the roles that read it, and those that read their own records in it.
- **A person argument that may be anyone** ([ADR-0185](../../adr/plugin-permissions.md)).
  `arg.person()` is one the caller may see, which on a console that keeps its people apart is whom they share a project with, themselves, the administrators and their line.
  A command a role works the whole directory with, an enrolment say, marks its argument `arg.person({ anyone: true })`, and the console then resolves the login among everyone of the workspace where the plugin holds `people:read:all` now, the command or the query names roles, and the caller holds one of them apart from what every member holds:
  granted to them by name, to a team they are in or to the members of a private project that lists them, held by the reporting line, or as an administrator.
  Whoever runs it by the default role, by a grant to everyone or to a project open to the workspace, or where it names no roles, names whom they may see, whatever the option says: a refusal then tells no member whether a login they may not see exists, and reads the same for one nobody has (`<argument>: no person <login> you may see`).
  Where the caller may name anyone, a login nobody has is refused as that (`<argument>: no person <login> in the workspace`).
  `console-plugin check` says where the option does nothing: a manifest that does not declare `people:read:all`, an operation that names no roles.
- A token acts with its person's roles; nothing is granted to an agent ([ADR-0021](../../adr/sign-in.md)).
- A plugin asks roles of other plugins in its manifest (`grants: { <key>: { roles, why } }`, [ADR-0072](../../adr/plugin-permissions.md)):
  the enable form offers to grant each whose plugin is enabled, the plugin's page lists them with how they stand, `GET /api/v1/plugins/<key>` answers them as `asks` to an administrator, a role the plugin holds as the callee's `defaultRole` standing as granted, and the plugin reads what it holds as `ctx.plugin.grants`.
  A plugin holds the roles granted to it by key and the callee's `defaultRole`, as a member does; never an administrator's standing, never a grant to everyone.
  What it does for a person is the person's act, within what both may do.
- A person without a role in a plugin sees none of its tabs or widgets, and its pages and commands are `plugin.forbidden`; the plugin itself is listed, so that the person knows what to ask for.

## Settings

The form on `/settings/plugins/<key>` and `console plugin <key> settings --set` come from the manifest's `settings`.
A setting of words is held to the characters the console takes ([Conventions](../rest.md#conventions)), one of several lines as a text.
A `secret` is sealed with the deployment's secret (`AUTH_SECRET`, with the purpose `plugin-secret`), never returned by any route or shown in any form (only whether and when it was set), and used by the console where the plugin names it: `ctx.fetch`'s `secret` and `secrets`, `ctx.secrets.sign` and `verify`, a webhook's `secret`.
A secret is set by an administrator, or sealed by the console from an answer the plugin received (`ctx.fetch`'s `seal`, [ADR-0070](../../adr/plugin-outbound.md));
the page and `console plugin <key> settings` say which, with the host it came from and when it expires, and a secret past its expiry stands unset until it is set or sealed again.
A secret declared `keyed` keeps a value per key, a workspace of a service say, each sealed, placed, listed and removed by its key; the page and `console plugin <key> settings` list its keys with how each value stands, and an administrator sets or removes one key at a time ([ADR-0111](../../adr/plugin-outbound.md)).
A setting changed from keyed back to one value leaves the values under its keys kept and unread until the plugin is purged.
A deployment without `AUTH_SECRET` refuses settings of type `secret`.
`person` and `project` settings hold ids and are shown as names, chosen on the page among the workspace's people and projects; a person who left or a project put away makes the setting invalid, which the pages show.
A `time` is `HH:MM`, read in the workspace's time zone, which the form says beside it; where the workspace has none, a plugin with a `time` setting or a job at a time of day runs on UTC, and the plugin's settings page and `console plugin <key> enable` tell the administrator so (`needsTimeZone` on `GET /api/v1/plugins/<key>`), with the way to set one.
A job's next time follows the zone: set or changed, the next run is computed again at the job's time of day in the new zone.
A `list` has a control for its kind of item: a list of an `enum` is a pill per choice (a column of boxes past eight), a list of `person` or `project` the chips of those chosen with one choice to add another, a list of anything else the items as chips with a field that adds one, `min` and `max` bounding how many; `--set` takes a list with commas between, as before.
The form is divided into the `settingGroups` the manifest declares, a titled block each in the manifest's order, the settings without a group above them.
The page saves the settings changed on it and no other, so that two administrators who have it open at once undo nothing of each other's: what somebody else saves meanwhile is shown where nothing was changed here, and what was put on a list here and taken off it is laid on the list as it stands, which is read within the save.
A setting nobody gave a value holds none, and the plugin reads its `default`.
Settings are the workspace's; a plugin that needs a value per project keeps a record linked to the project.

## The settings pages

The Settings page lists the plugins with their state, for an administrator, and under each that does not run or runs with a problem [why](host-and-lifecycle.md#why-a-plugin-does-not-run), one that runs with a problem marked beside it, each leading to its own page, and `/settings/plugins` is that list alone.
`/settings/plugins/<key>` is one, read at a glance and with as few words as it takes: its name, key, version and state in the head, with the way to disable it, one that waits for consent or fails too;
why it cannot run, where it cannot, and its problems where it runs with one, a job that keeps failing ([ADR-0128](../../adr/plugins.md));
a row each for its board project, the projects it is on, the capabilities it holds, those it can go without each with a box to turn it on or off, that one alone, its jobs, each with how its last run went, since when it has failed and when it runs next, its commands and queries, and what agents read of it; where it is not enabled, the form that enables it, in three parts:
the capabilities, each by the name the pages give it in the person's language with one sentence of what it opens (the packs' `plugins.capability`; the catalogue under [Capabilities](capabilities.md) is what they say), in two lists:
those it requires, on and not the administrator's to turn off, one a new version asks marked as new, and those it can go without, off until turned on, those consented to before on already;
the board project, to make (the form filled from `board.defaults`, with the mark as it will be beside the icon and the colour, to keep or change) or to choose; the projects, all or some; the settings form from the manifest, and each secret with when it was set, never its value, a keyed one with each of its keys, how its value stands and the way to remove it, and a key and a value to set one;
the roles the plugin declares, each with what it is for and who holds it, every member for `defaultRole`, each grant (a person, a project's members, a team, another plugin, everyone) a chip with the way to revoke it, and one choice to grant the role to someone not holding it yet;
the plugin's events; export and purge, the latter offered once the plugin is disabled and asking for the key to be typed.
Administrators only; no plugin code runs on these pages.
