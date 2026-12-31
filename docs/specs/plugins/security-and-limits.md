# Security and limits

A page of [the specification of plugins](../plugins.md), whose words it uses.

## Security model

The install path is the first line (a release of the deployment, from a lockfile, under review); the host is the second; the capabilities and the roles the third; the record the last.
What follows holds for a plugin that is malicious.

**The ceiling.**
Whatever its manifest asks and whatever was consented to, a plugin cannot:

| | Held by |
|---|---|
| read a secret, a credential or the environment | the host's empty environment; secrets used by the parent, never sent, and taken out of what an answer sends back; what an answer is to give up, withheld where it cannot be sealed; what the plugin names to withhold, kept nowhere |
| reach the database | no connection in the host; `ctx.sql` on the plugin's own role, which may use its own schema and no other of the console's or the plugins' (["SQL"](records-and-sql.md#sql)) |
| read a file outside its own directory, or write any file | the permission model |
| start a process, load an addon, open a socket | the permission model, the module hook, the removed globals |
| answer a decision as itself, or act for a person without `people:act` | no such call; every call is the caller's or the console's, or with the capability the person's, within what they may do as a member |
| change a person beyond which account at a messenger is theirs (`people:accounts`), a role, a membership, a project's settings or the workspace's | no such call |
| read another plugin's records or secrets, or write outside its collections, its schema and its folder | the parent's checks on every call |
| make a request a person could not make | the person's own policy on every read |
| hold the console: run past its time, grow past its memory, send more than fits | the bounds; the thread ended, with its own host and no other |
| hide: run a command, change the board or fail without a trace | the events and the log |

**The reach, by capability,** is the last column of the catalogue under [Capabilities](capabilities.md).
In sum: a plugin reaches what its role holders may see through it and what its consented capabilities open; sending anything out needs an `outbound` capability the administrator consented to; what it does on a board is marked and reversible.

**Who may do what on the board** is one model ([ADR-0080](../../adr/plugin-permissions.md)), each rule the shape of one in wide use, and a new rule is weighed against them:

| Rule | On the board |
|---|---|
| A principal's own permission is what was granted to it | a person: their standing in the workspace and in each project; a plugin: the capabilities an administrator consented to, the roles granted to it, its board project and the projects it is placed on, read on every call |
| A plugin reaches its board project and the projects it is placed on, and no other | as itself and for anyone; a person's call takes it nowhere else |
| Acting for a person is the intersection, recorded with the actor | what the plugin may do and what the person may do as a member, both, never the person's administration; the event names the person, the plugin whose code acted and the plugin that acted for them, `via` ([ADR-0072](../../adr/plugin-permissions.md), [ADR-0076](../../adr/plugin-permissions.md)) |
| A decision reaches its parties | whoever may work in its project; whom it is addressed to and who raised it; the managers above a decider, for a plugin's; a person's own within its project alone, but for one an answer of theirs was written down to ([ADR-0068](../../adr/decisions-and-notifications.md), [ADR-0077](../../adr/decisions-and-notifications.md)) |
| Whoever may use a plugin is a requester in its board project | they raise a decision there through the plugin, themselves or through a plugin acting for them, and read it as its raiser; nothing else of the project opens to them |
| A plugin's own acts are the console's, through no one | recorded as the administrator who enabled it, with the plugin's key beside; an identity of the plugin's own on the board is an open question ([architecture.md](../../architecture.md)) |

**Whose account at a messenger is whose** is said by a plugin and by nothing else ([ADR-0164](../../adr/messenger.md)), and it is the one thing a plugin says that an agent account acts on as a person's standing: a supervisor's own word at the messenger instructs the accounts they supervise.
So it has a capability to itself, which no other implies; the console reads what was said only while the plugin that said it is enabled and holds the capability; no plugin says over another; and the record of every change is the workspace's own, under the plugin's name.
What a plugin's page, a person's argument or a message says of an account reaches the console's answer only through the plugin's own call, so a plugin that holds the capability matches by what its design says, and its tests hold it to that.

**What is checked, not enforced.**
The hardening of a thread is defence in depth: a sandbox of its own would be a host container without egress, left to later.
`console-plugin check` scans a plugin for what the host refuses, so that an author learns before an administrator does.

**The pages.**
A frame's code runs in an opaque origin and reaches the console through the bridge alone, which performs its plugin's own routes and nothing else; it holds the person's authority within its plugin, exactly as the plugin's server does.
A file of its bundle, which a frame may go to, carries a policy of its own and runs nothing as a document.
A frame holds no WebRTC either, which `connect-src` does not govern and no policy a browser honours closes: every script of a bundle is served beginning with a line that takes it out of wherever the script runs, the frame or a frame made inside it ([ADR-0064](../../adr/plugin-frames.md)).
The line deletes every global whose name begins with `RTC` or `webkitRTC`, read from the realm it runs in, so that what a browser adds under those names goes with it.
A script that shadows what the line reads, a hoisted function named `globalThis` say, fails at that line, and nothing of the file runs.
A plugin that holds `outbound:webrtc` is served its scripts without that line; no host opens it, and it opens no host.
One that lists it as optional is served its scripts uncached, so that it is gone from the next time a frame loads once it is withdrawn; a consent a new version no longer asks opens nothing, and a frame runs its own version's scripts alone ([ADR-0066](../../adr/plugin-frames.md)).
Nothing a plugin writes is rendered as HTML by the console's pages: a tab, a sub-tab and a widget's name are text.

**The record.**
Who did what, through which plugin, is on the board: `plugin.command` for every command, the board's own events with the plugin's key for every change, `plugin.enabled` and its kin for every administrative act.
The settings page shows a plugin's events, and a feed is filtered by plugin.
What was read, queried, received and run on schedule is in the operational log, a line each, with the plugin, the person, the name, the duration and the outcome.
An `api` call between plugins is a line there too, with the plugin called, the name, the plugin that called (`by`), what it called as (`as`), the person it called for where there is one (`for`), and the outcome ([ADR-0072](../../adr/plugin-permissions.md)).

## Limits and refusals

| Bound | Value |
|---|---|
| a command; a query or an endpoint; a hook; a job; `onEnable`, `onDisable`, an upgrade | 30 s; 10 s; 30 s; 5 min; 10 min |
| a message between host and parent, as JSON with its bytes counted as bytes; the bytes a call on `ctx` carries beside it; a query's answer, its export among it; an endpoint's body and answer | 4 MiB; 10 MiB; 4 MiB; 1 MiB and 4 MiB |
| a command line sent to `invoke`; one word of it; the files of one command | 200 words; 50,000 characters; 20 |
| a plugin's memory; what it may hold beside, its bytes and what it handed over and the console has not read yet | `PLUGIN_MEMORY_MB_AT_MOST`, 256 unless set; 256 MiB |
| a thread's work with no call running in it | half a minute |
| where a deployment holds several workspaces: what one plugin reads and is answered ([Several workspaces](host-and-lifecycle.md#several-workspaces)) | some 15 MB a second, or 600,000 values, five times that at once; past it a pause of a quarter of a second or so, time and again |
| records in a plugin; a record; versions of a record; the files' bytes in a plugin | 100,000; 64 KiB; 100; `PLUGIN_FILE_BYTES_AT_MOST`, none unless set |
| a plugin's own events | 100,000 kept, 90 days |
| a collection's retention | 1 to 3650 days; swept hourly |
| outbound requests; a request's body; an answer, as it came and with its marks in it; its time | 60 a minute per plugin; 10 MiB; 10 MiB; 10 s |
| webhook requests | 600 a minute per plugin |
| `ctx.log` | 100 lines a minute, each 2,000 characters and 16 KiB of fields |
| calls on `ctx` | 4 at once per plugin, the rest waiting in order within their call's time; 1,000 waiting per plugin, their arguments 64 MiB together; 32 arguments a call; half of `DATABASE_POOL_MAX`, 1 at least, at once across the plugins of a role, `ctx.fetch` and `ctx.plugins` apart |
| collections; commands and queries; endpoints; pages; widgets; roles; settings; groups of settings; indexes of a collection | 50; 100; 20; 12; 4; 10; 50; 10; 8 |
| notices of a plugin; items of one at once for a member; people a call shows one to, or clears it for; values in its description, and as much of one as is shown; its item and its occasion ([Notices](notices.md#how-much-a-plugin-may-say)) | 20; 20; 5,000; 5, 80 characters; 200 and 100 characters |
| SQL: a statement; a transaction; a migration; a result; connections | 10 s; 1 min; 10 min; 10,000 rows and 4 MiB, cut off as it comes past twice that; 4 for the role, in every process together, an idle one given back after 2 s |
| a page of a list | 200 |
| a file of a plugin's package as `console-plugin check` reads it | 4 MiB; one larger is refused by its size and not read |

| Status | `code` | When |
|---|---|---|
| 404 | `plugin.not_found` | no plugin has the key |
| 409 | `plugin.disabled` | the plugin is installed and not enabled |
| 503 | `plugin.unavailable` | the plugin failed to load, its host is away, or this deployment lacks what it needs; or it was ended while the call ran, and `error.ended` says why |
| 403 | `plugin.forbidden` | the caller lacks the role, the plugin lacks the capability, or the item is another's |
| 400 | `plugin.invalid_args` | the words or the arguments do not fit the definition; the message names the first at fault |
| 504 | `plugin.timeout` | the plugin's code ran past its bound, by its number in `error.ended` |
| 409 | `plugin.too_many` | a quota of the plugin is reached, a thousand calls on `ctx` waiting among them |
| 409 | `plugin.conflict` | the record moved on since `baseVersion`, or since the update read it |
| 409 | `plugin.secret_unset` | a call that uses a secret with no value to use: never set, forgotten, past its expiry, or sealed under a key this deployment no longer has; `data.secret` is the setting's name |
| 409 | `plugin.needs_consent` | enabling, or a call, before the capabilities are consented to |
| 409 | `workspace.too_many_plugins` | enabling one plugin more than the deployment lets the workspace have on ([deploy/README.md](../../../deploy/README.md#what-a-workspace-may-hold)); a plugin that is on is enabled again whatever the bound |
| 409 | `plugin.requires` | a required plugin is not enabled or not in range |
| 409 | `plugin.required_by` | another enabled plugin requires this one |
| 429 | `plugin.rate_limited` | more webhook or outbound requests than the bound |
| 500 | `plugin.failed` | the plugin's code threw what is not its own refusal, or the console could not perform a call on `ctx`; what was said is in the log, never in the answer |
| 409 | `project.archived` | a write on `ctx.console` in a project that is archived ([ADR-0193](../../adr/workspace.md)): the one refusal of the console's own that reaches the call under its own code, as it answers anyone's write there (`CONSOLE_REFUSALS` of the package names those that do). |
| 400 | `plugin.<key>.<code>` | the plugin's own refusal, `code` as the plugin says, the message its own |

One of these needs more than its row:

- `project.archived`: Whatever else the board refuses of what the plugin asked for, a decider who may not decide, a category nobody has, a page that moved on, reaches the call as `plugin.invalid_args`, the board's code first in its message (`decision.invalid_decider: ...`).
