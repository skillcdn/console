# Decisions: plugins

What a plugin is: the package and its enabling, the capabilities it requires or can go without, the host process and its bounds, its data, its command and its jobs.
Its requests to the outside and their secrets are in [plugin-outbound.md](plugin-outbound.md).
Who may do what through a plugin, its board project and acting for a person among it, is in [plugin-permissions.md](plugin-permissions.md), and its pages and widgets in a frame in [plugin-frames.md](plugin-frames.md).
The image a deployment builds its plugins into is in [deploy.md](deploy.md).
How these pages are kept is in [README.md](README.md).

## ADR-0049: A plugin is one npm package, installed by building the image and enabled by an administrator

A plugin is one npm package whose manifest, `console-plugin.json`, is data read without running anything, and whose `key` names it everywhere.
Installing is building the image: a deployment lists its plugins in a `package.json` of its own and installs them from its lockfile, with no install scripts, into the directory `PLUGINS_DIR` names, which the console reads at boot.
An installed plugin does nothing until an administrator enables it; disabling keeps its data, and so does a package that is gone, until an administrator purges it.
The plugin API has a major of its own, `pluginApi`, and this repository ships the contract, the authoring command and an example, and no plugin, nor does its published image.
Why: a package comes with a registry, versions and a lockfile with integrity hashes, and a console that installs code into itself at runtime gives up the image its operator built and reviewed.
Rejected: installing from the pages or a registry at runtime, as a running console writes no code into itself; plugins in a custom console's build, whose web code runs with the person's whole authority; building such features into the console, which every console then carries; the manifest inside `package.json`, where a file of its own is read by the authoring command and a store alike.
Open: a store, an index an administrator reads, whose install is a task for the deployment's agent.
Spec: [plugins/authoring.md](../specs/plugins/authoring.md), "The package"; [plugins/manifest.md](../specs/plugins/manifest.md), "The manifest"; [plugins/host-and-lifecycle.md](../specs/plugins/host-and-lifecycle.md), "Lifecycle"; [deploy/README.md](../../deploy/README.md), "Plugins in the image".

## ADR-0060: What a plugin asks is required or optional, and the optional are the administrator's to choose

A manifest names the capabilities the plugin requires and, apart from them, those it can go without.
Enabling the plugin consents to every one it requires, which are not the administrator's to turn off: whoever would refuse one leaves the plugin disabled.
An optional capability is off until an administrator turns it on, when enabling or at any time after, and may be turned off again while the version stays: what the plugin no longer holds is refused from its next call on.
`storage:sql`, a database schema of the plugin's own (ADR-0051), is never optional, and a new version waits for consent only where it requires more than its install was consented to.
The plugin is told what it holds, so that it offers what it can do.
Why: a list in which every capability must be ticked reads as a choice and chooses nothing, and a plugin with one part that reaches an outside service has to ask that host of everyone or leave the part out for everyone; permissions fail closed, so what is optional is off until someone chooses it.
Rejected: `storage:sql` as an optional one, since its schema, role and migrations come with enabling and the plugin's data lives there.
Spec: [plugins/manifest.md](../specs/plugins/manifest.md), "The manifest"; [plugins/capabilities.md](../specs/plugins/capabilities.md), "Capabilities"; [cli/plugins.md](../specs/cli/plugins.md), "Commands for plugins".

## ADR-0050: Plugin code holds nothing of the console and reaches it only through calls the parent decides

Plugin code runs outside the console's process, in a host (ADR-0238) with an empty environment, under Node's permission model, in a thread hardened before its module loads: defence in depth over the process boundary, no sandbox.
Everything a plugin does to the console is a call on `ctx`, a message the parent decides by the capabilities an administrator consented to and performs itself; none opens a secret in the clear, the console's tables, another plugin's data, or a change to people, roles or settings but for whose an account at a messenger is (ADR-0164).
Roles are the other layer: a plugin declares them, an administrator grants them, and the parent holds each command, query and page to the roles it names before plugin code runs.
Every call is bounded, and every command and change on the board is recorded with the plugin's key beside the person.
Why: code loaded into the console's process is the console, reading every secret and stopping every request with one loop, and trust in the install path alone leaves an administrator's consent unenforced.
Rejected: capability objects inside the console's process, which nothing in Node enforces; a container for each plugin, a network boundary in every deployment; a host reading its own plugin's directory alone, since the dependencies of all are installed together.
Open: a host container without egress, to complete the hardening.
Spec: [plugins/capabilities.md](../specs/plugins/capabilities.md), "Capabilities"; [plugins/roles-and-settings.md](../specs/plugins/roles-and-settings.md), "Roles and grants"; [plugins/security-and-limits.md](../specs/plugins/security-and-limits.md), "Security model".

## ADR-0238, ADR-0239, ADR-0266, ADR-0284: Each plugin runs in a host process of its own, heard in frames and held to bounds

The `api`, `worker` and `migrate` roles spawn one host process for each plugin, and a message is the plugin's whose host it came from.
Parent and host speak in frames of V8's serialization over descriptors of the host's own, not Node's channel: a frame over its bound, or a value that is no host's message, ends that host alone, and each value is measured before use.
A frame's bound follows the longest answer the console hands a plugin whole and the bytes a call carries, counted as bytes and held to the package's bounds by a test; neither side writes a longer one: what no frame holds is refused with a code, and the host stays up.
The parent runs `CONTEXT_CALLS_AT_ONCE` of a plugin's calls on `ctx` at once, the rest waiting in order, and the plugins of a process hold at most half its database pool.
A host has one thread in its life and ends with it, whatever ended the thread; one that was well is started again at once, one that ended soon after a wait that doubles.
Why it ended is said in the console's words alone, of a fixed set.
A plugin that is off has none, in any process, and begins with nothing in memory as it is enabled again.
Why: a thread writes to its process's open descriptors, so plugins in one host can speak as one another, and Node reads its own channel in the parent before any check; calls without a bound hold the pool the console's own requests use.
A process keeps much of what a thread let go, and what a thread holds in bytes is read off its process: the next thread in it would be ended for the last one's.
Rejected: a new thread in the process that is there, which starts sooner by a few tenths of a second; one host that tells its plugins apart; checking what Node's channel delivers; bytes passed in parts or by a handle, which far longer answers need; refusing a call at the bound, which fails code that starts its calls together.
Rejected too: a setting for either bound, since the half follows the pool, which has to bear what is raised.
Spec: [plugins/host-and-lifecycle.md](../specs/plugins/host-and-lifecycle.md), "The host"; [plugins/security-and-limits.md](../specs/plugins/security-and-limits.md), "Limits and refusals".

## ADR-0051: A plugin keeps its data in records the console holds, or in a schema of its own by consent

Every plugin has collections it declares, kept by the console in tables of its own with versions, files, links, search and quotas; they are read under the roles a collection names and a person's sight of a linked project, and written by plugin code alone.
A record goes for good, with its versions, files and links, by its plugin's own `remove`, by its collection's retention or by a purge, and by nothing else; a plugin forgets an erased person with the first (ADR-0353).
A plugin that holds `storage:sql` gets a PostgreSQL schema and a login role of its own in the console's database: its migrations ship in its package and are applied as that role when the plugin is enabled and when a process of the console starts, `migrate` first, and `ctx.sql` runs on that role and no other (ADR-0133 and ADR-0148 say what the role reaches and how it is made).
No capability reads or writes the console's own tables, and purging a plugin removes all it kept, its schema and role among it; what it put on the board stays, marked as its (ADR-0052).
Why: a plugin handed the console's database holds every table and its removal is a hunt, and one handed nothing keeps its state elsewhere; most plugins keep documents and want search, history and files for free, and some run relational queries over many rows.
Rejected: records alone, a ceiling on what a plugin can be; SQL on the console's own connection, with no boundary and no clean removal; `SET ROLE` there, undone by `RESET ROLE`; a database for each plugin, against one database (ADR-0002).
Spec: [plugins/records-and-sql.md](../specs/plugins/records-and-sql.md), "Records" and "SQL".

## ADR-0133, ADR-0148: A plugin's database role uses its own schema alone, and every process arrives at its password

A plugin's role may use no schema of the console's nor another plugin's, and its own schema is its alone.
Provisioning a plugin with `storage:sql` takes from `PUBLIC` what it holds on the console's schemas; where the console's user may not, the capability is refused with the statement the database's owner runs once.
The role's password is derived by each process from the one in the console's database address, kept nowhere, and provisioning brings the schema and the role to one state whoever ran it last.
The console's user holds what the role holds and may not become it, so that a purge ends the role's sessions and drops all it owns.
Why: a role that may use a schema can name a table in it, which takes a lock before any right is asked, and a right held through `PUBLIC` is not revoked from one member; a deployment is several processes over one database, and a password each draws shuts the others out.
Rejected: revoking in the console's migrations, which takes `public` from every other role of a database with no plugin; moving the console's tables out of `public`, for what a revoke does; a password derived from `AUTH_SECRET`, which not every role of the image is given; a password sealed in a row, a credential at rest;
a lock around provisioning, as any plugin's role may take an advisory one and the console's user may lack the right to a table's.
Spec: [plugins/records-and-sql.md](../specs/plugins/records-and-sql.md), "SQL"; [deploy/README.md](../../deploy/README.md), "Plugins in the image".

## ADR-0053: Agents reach a plugin through one command whose definitions the console holds

`console plugins` and `console plugin <key>` reach every plugin: the command sends the words as typed, and the console parses them against the definition the plugin's server module declared, so that adding or changing a plugin changes no command.
Commands, which write, and queries, which read, are a plugin's surface, for its pages too, run as the person with their roles; inbound requests are named endpoints by capability, a person's or a webhook's, and a plugin has no other route.
A plugin reaches an agent with the rules, a line for each plugin of the project that the caller holds a role in, and its skills are a pack in its package that the console reads.
Why: commands of a plugin's own mean a release of the command for every plugin, a new word in every agent's context and help nobody keeps in step; a plugin an agent never uses should cost it nothing.
Rejected: a top-level `console <key>`, a collision with the console's own words waiting to happen; arbitrary server routes, which let the pages do what an agent cannot; every plugin's commands in `console help`, context spent on what is not used.
Spec: [plugins/rest-and-command.md](../specs/plugins/rest-and-command.md), "The command" and "REST"; [cli/plugins.md](../specs/cli/plugins.md), "Commands for plugins".

## ADR-0128: A plugin's jobs are seen, and one that keeps failing is a problem of its plugin

Each job a plugin declares is answered as the scheduler keeps it, with how its last run went, when it runs next and since when it has failed run after run, on the plugin's route, command and settings page.
A job that failed twice running is a problem of its plugin until its next run goes well, shown to whoever lists the plugins, and a notice of the administrators' once it lasts (ADR-0404); the plugin stays enabled and its state unchanged.
A plugin's events are read from the command, each reader what is theirs: an administrator every event, anyone else those of a project they may see, their own doing, and what the console says of the plugin with nobody in it.
Why: a failed job leaves a log line and an event that reach nobody, so a plugin reads as enabled and well while its jobs fail for days; a command's event names who ran it and with what, which no project opens to another reader.
Rejected: a problem at the first failure, since a job that reaches another service fails now and then, and one that comes and goes is read by nobody; a state of its own, as a state decides what runs and nothing here stops running; holding a plugin whose records are behind its code as failed, which takes down the commands and pages that read them;
a longer count or some hours as the bound, as a second failure running is no passing one whatever the job's period; the start of the failures read from the events, one an hour at most and none for a run that went well.
Spec: [plugins/events-hooks-and-jobs.md](../specs/plugins/events-hooks-and-jobs.md), "Events, hooks and jobs"; [plugins/rest-and-command.md](../specs/plugins/rest-and-command.md), "REST" and "The command".
