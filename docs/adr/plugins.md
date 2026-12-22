# Decisions: plugins

What a plugin is: the package and its enabling, the capabilities it requires or can go without, the host process and its bounds, its data, its command, its jobs, and its outbound requests with their secrets.
Who may do what through a plugin, its board project and acting for a person among it, is in [plugin-permissions.md](plugin-permissions.md), and its pages and widgets in a frame in [plugin-frames.md](plugin-frames.md).
The image a deployment builds its plugins into is in [deploy.md](deploy.md).
How these pages are kept is in [README.md](README.md).

## ADR-0049: A plugin is one npm package, installed by building the image and enabled by an administrator

A plugin is one npm package whose manifest, `console-plugin.json`, is data read without running anything, and whose `key` names it everywhere.
Installing is building the image: a deployment lists its plugins in a `package.json` of its own and installs them from its lockfile, with no install scripts, into the directory `PLUGINS_DIR` names, which the console reads at boot.
An installed plugin does nothing until an administrator enables it; disabling keeps its data, and so does a package that is gone, until an administrator purges it.
The plugin API has a major of its own, `pluginApi`, and this repository ships the contract, the authoring command and an example, and no plugin, and its published image carries none.
Why: a package comes with a registry, versions and a lockfile with integrity hashes, and a console that installs code into itself at runtime gives up the image its operator built and reviewed.
Rejected: installing from the pages or a registry at runtime, since a running console writes no code into itself; plugins in a custom console's build, whose web code would run with the person's whole authority.
Open: a store, an index an administrator reads, whose install is a task for the deployment's agent.
Spec: [plugins.md](../specs/plugins.md), "The package", "The manifest" and "Lifecycle"; [deploy/README.md](../../deploy/README.md), "Plugins in the image".

## ADR-0060: What a plugin asks is required or optional, and the optional are the administrator's to choose

A manifest names the capabilities the plugin requires and, apart from them, those it can go without.
Enabling the plugin consents to every one it requires, which are not the administrator's to turn off: whoever would refuse one leaves the plugin disabled.
An optional capability is off until an administrator turns it on, when enabling or at any time after, and may be turned off again while the version stays: what the plugin no longer holds is refused from its next call on.
`storage:sql`, a database schema of the plugin's own (ADR-0051), is never optional, and a new version waits for consent only where it requires more than its install was consented to.
The plugin is told what it holds, so that it offers what it can do.
Why: a list in which every capability must be ticked reads as a choice and chooses nothing, and a plugin with one part that reaches an outside service has to ask that host of everyone or leave the part out for everyone; permissions fail closed, so what is optional is off until someone chooses it.
Spec: [plugins.md](../specs/plugins.md), "The manifest" and "Capabilities"; [cli.md](../specs/cli.md), "Commands for skills, rules and plugins".

## ADR-0050: Plugin code holds nothing of the console and reaches it only through calls the parent decides

Plugin code runs outside the console's process, in a host (ADR-0238) with an empty environment, under Node's permission model, in a thread hardened before its module loads: defence in depth over the process boundary, no sandbox.
Everything a plugin does to the console is a call on `ctx`, a message the parent decides by the capabilities an administrator consented to and performs itself; none opens a secret in the clear, the console's tables, another plugin's data, or a change to people, roles or settings but for whose an account at a messenger is (ADR-0164).
Roles are the other layer: a plugin declares them, an administrator grants them, and the parent holds each command, query and page to the roles it names before plugin code runs.
Every call is bounded, and every command and change on the board is recorded with the plugin's key beside the person.
Why: code loaded into the console's process is the console, reading every secret and stopping every request with one loop, and trust in the install path alone leaves an administrator's consent unenforced.
Rejected: capability objects inside the console's process, which nothing in Node enforces; a container for each plugin, a network boundary of its own in every deployment.
Open: a host container without egress, to complete the hardening.
Spec: [plugins.md](../specs/plugins.md), "Capabilities", "Roles and grants" and "Security model".

## ADR-0238, ADR-0239, ADR-0266, ADR-0284: Each plugin runs in a host process of its own, heard in frames and held to bounds

The `api`, `worker` and `migrate` roles spawn one host process for each plugin, and a message is the plugin's whose host it came from.
Parent and host speak in frames of V8's serialization over descriptors of the host's own, not Node's channel: a frame over its bound, or a value that is no host's message, ends that host alone, and each value is measured before use.
A frame's bound follows the longest answer the console hands a plugin whole and the bytes a call carries, counted as bytes and held to the package's bounds by a test; neither side writes a longer one: what no frame holds is refused with a code, and the host stays up.
The parent runs `CONTEXT_CALLS_AT_ONCE` of a plugin's calls on `ctx` at once, the rest waiting in order, and the plugins of a process hold at most half its database pool; neither bound has a setting of its own.
Why: a thread writes to its process's open descriptors, so plugins in one host can speak as one another, and Node reads its own channel in the parent before any check; calls without a bound hold the pool the console's own requests use.
Rejected: one host that tells its plugins apart; checking what Node's channel delivers; bytes passed in parts or by a handle, which far longer answers need; refusing a call at the bound, which fails code that starts its calls together.
Spec: [plugins.md](../specs/plugins.md), "The host" and "Limits and refusals".

## ADR-0051: A plugin keeps its data in records the console holds, or in a schema of its own by consent

Every plugin has collections it declares, kept by the console in tables of its own with versions, files, links, search and quotas; they are read under the roles a collection names and a person's sight of a linked project, and written by plugin code alone.
A plugin that holds `storage:sql` gets a PostgreSQL schema and a login role of its own in the console's database: its migrations ship in its package and are applied as that role when the plugin is enabled and when a process of the console starts, `migrate` first, and `ctx.sql` runs on that role and no other (ADR-0133 and ADR-0148 say what the role reaches and how it is made).
No capability reads or writes the console's own tables, and purging a plugin removes all it kept, its schema and role among it; what it put on the board stays, marked as its (ADR-0052).
Why: a plugin handed the console's database holds every table and its removal is a hunt, and one handed nothing keeps its state elsewhere; most plugins keep documents and want search, history and files for free, and some run relational queries over many rows.
Rejected: records alone, a ceiling on what a plugin can be; SQL on the console's own connection, with no boundary and no clean removal; `SET ROLE` there, undone by `RESET ROLE`; a database for each plugin, against one database (ADR-0002).
Spec: [plugins.md](../specs/plugins.md), "Records" and "SQL".

## ADR-0133, ADR-0148: A plugin's database role uses its own schema alone, and every process arrives at its password

A plugin's role may use no schema of the console's nor another plugin's, and its own schema is its alone.
Provisioning a plugin with `storage:sql` takes from `PUBLIC` what it holds on the console's schemas, which the console's own migrations never do; where the console's user may not, the capability is refused with the statement the database's owner runs once.
The role's password is derived by each process from the one in the console's database address, kept nowhere, and provisioning brings the schema and the role to one state whoever ran it last.
The console's user holds what the role holds and may not become it, so that a purge ends the role's sessions and drops all it owns.
Why: a role that may use a schema can name a table in it, which takes a lock before any right is asked, and a right held through `PUBLIC` is not revoked from one member; a deployment is several processes over one database, and a password each draws shuts the others out.
Rejected: revoking in the console's migrations, which takes `public` from every other role of a database with no plugin; moving the console's tables out of `public`, for what a revoke does; a password derived from `AUTH_SECRET`, which not every role of the image is given; a password sealed in a row, a credential at rest.
Spec: [plugins.md](../specs/plugins.md), "SQL"; [deploy/README.md](../../deploy/README.md), "Plugins in the image".

## ADR-0053: Agents reach a plugin through one command whose definitions the console holds

`console plugins` and `console plugin <key>` reach every plugin: the command sends the words as typed, and the console parses them against the definition the plugin's server module declared, so that adding or changing a plugin changes no command.
Commands, which write, and queries, which read, are a plugin's surface, for its pages too, run as the person with their roles; inbound requests are named endpoints by capability, a person's or a webhook's, and a plugin has no other route.
A plugin reaches an agent with the rules, a line for each plugin of the project that the caller holds a role in, and its skills are a pack in its package that the console reads.
Why: commands of a plugin's own mean a release of the command for every plugin, a new word in every agent's context and help nobody keeps in step; a plugin an agent never uses should cost it nothing.
Rejected: a top-level `console <key>`, a collision with the console's own words waiting to happen; arbitrary server routes, which let the pages do what an agent cannot; every plugin's commands in `console help`, context spent on what is not used.
Spec: [plugins.md](../specs/plugins.md), "The command" and "REST"; [cli.md](../specs/cli.md), "Commands for skills, rules and plugins".

## ADR-0128: A plugin's jobs are seen, and one that keeps failing is a problem of its plugin

Each job a plugin declares is answered as the scheduler keeps it, with how its last run went, when it runs next and since when it has failed run after run, on the plugin's route, its command and its settings page.
A job that failed twice running is a problem of its plugin until its next run goes well, shown to whoever lists the plugins; the plugin stays enabled and its state unchanged.
A plugin's events are read from the command, each reader what is theirs: an administrator every event, anyone else those of a project they may see, their own doing, and what the console says of the plugin with nobody in it.
Why: a failed job leaves a log line and an event that reach nobody, so a plugin reads as enabled and without a problem while its jobs fail for days; a command's event names who ran it and with what, which no project opens to another reader.
Rejected: a problem at the first failure, since a job that reaches another service fails now and then, and a problem that comes and goes is read by nobody; a state of its own, since a state decides what runs and nothing here stops running; holding a plugin whose records are behind its code as failed, which takes down the commands and pages that read them.
Spec: [plugins.md](../specs/plugins.md), "Events, hooks and jobs", "REST" and "The command".

## ADR-0070, ADR-0075, ADR-0079, ADR-0267, ADR-0269: A secret is sealed by the console from an answer and never comes back to the plugin

A plugin never holds a secret's value: the console puts a secret setting into an outbound request where the plugin names it, and seals as a setting a value of the answer that the plugin names, handing the answer over with a mark where it stood.
A setting may name the hosts its secret goes to and is sealed from, and no other; one that verifies signatures signs nothing and goes into no request; a secret keeps where it came from and when it expires, and stands unset past that.
Sealing fails closed: a value named to seal never reaches the plugin, and the answer says what became of it.
Nothing a request carried comes back: every secret placed and every value sealed or withheld is taken out of the answer in every encoding the console knows; an answer its marks make longer than an answer may be is refused, and a value longer than a secret may be is replaced only where it stood.
Why: a service's credentials arrive in answers to requests the plugin made, and an answer handed over whole is the plugin's to log and to keep in a record; a seal that fails open hands over the token the plugin believes sealed, and a host that echoes a request carries a secret back.
Rejected: withholding whole a body its marks make too long, an empty answer to a call that succeeded; a mark as long as its value, which says the length.
Spec: [plugins.md](../specs/plugins.md), "The context" and "Settings".

## ADR-0111: A secret setting may keep one value per key

A secret setting declared keyed keeps one value for each key, up to a number it names, in a table of its own beside the secrets of one value.
A key is no secret: the plugin names it or the console reads it from the answer the value is sealed from, and pages, commands and the feed show it.
A value is sealed, placed, listed, forgotten and moved by its key, and an administrator sets or removes one key at a time; a keyed secret is never required and goes into requests alone, and all that holds of a seal holds of one under a key.
Why: a plugin never holds a secret's value, so it cannot keep in its records the tokens of a service installed in several places at once, which hands out one for each installation.
Rejected: a number of fixed settings, a limit chosen by hand and empty settings on the administrator's page; a setting and a secret for each project, which copies a token that belongs to an installation into every project of it; keyed signing secrets, which no plugin needs yet.
Spec: [plugins.md](../specs/plugins.md), "The manifest", "The context" and "Settings".

## ADR-0264, ADR-0273: A plugin names values of an answer the console withholds and keeps nowhere

An outbound request may name values of the answer's JSON to withhold: the console takes each out before the plugin reads the answer, a mark in its place, seals it as nothing and stores and logs it nowhere.
A string withheld is taken out of the rest of the answer as a sealed one is (ADR-0079); withholding fails closed and the answer says what became of each value, as for a seal, and one value is sealed or withheld, never both.
One code of the package reads the paths and replaces the values, for the console and for the context a plugin's own tests run on.
Withholding is the plugin's own care, with no setting and no capability, and no guard against the plugin.
`console-plugin check` refuses a server module that names `withhold` where the consoles its manifest admits include one that does not know the option.
Why: a service hands out more credentials than a plugin uses, and one the plugin read is a careless line away from a log or a record; a console that does not know the option hands the answer over whole without a word, after the request has taken effect at the service.
Rejected: a secret setting declared to be discarded, a row of settings for a value kept nowhere; withholding every field named like a credential, a guess wrong both ways; a warning from the check, read past at the cost of a credential.
Spec: [plugins.md](../specs/plugins.md), "The context" and "Authoring".
