# The host and a plugin's lifecycle

A page of [the specification of plugins](../plugins.md), whose words it uses.

## Lifecycle

| State | How it comes about | What works |
|---|---|---|
| installed | the package is in `PLUGINS_DIR` with a manifest, and loads | listed in the settings; nothing else |
| failed | the manifest is invalid, another package claims the key too (both fail, each naming the other), `pluginApi` is not served, the console is outside `console`, `requires` names a plugin that is missing, the server module does not load, or the installed `dataVersion` is newer than the code's | listed with its reasons; a `plugin.failed` event; the console boots on |
| enabled | an administrator consented to the capabilities, bound the board, named the projects and filled the required settings, and `onEnable` ran | everything |
| needs consent | the version here asks capabilities the install lacks, looked at whenever the install is read and not as a process starts alone | nothing but the settings, until consented; commands `plugin.needs_consent` |
| disabled | an administrator disabled it, and `onDisable` ran where it was enabled till then, or a required plugin is gone | nothing; the data kept; the tabs gone; commands `plugin.disabled` |
| orphaned | the package left the directory while the install stays | nothing; the settings offer export and purge |
| purged | an administrator purged it, naming the key again | nothing remains but the board's items, marked |

A plugin waits for consent in the process that has its new version, while one of the version before may still run it: there no command, hook or job of it runs, and what it said of whose an account at a messenger is does not count.
Disabling and purging go by the state kept for every process: such a plugin is disabled first and purged after, its `onDisable` run where that state still says enabled.
A process that starts with the new version writes that the plugin waits: disabled then, none of its code is run.
`enabledAt` of what the console answers of a plugin says so: when it was enabled by that state, `null` where there is nothing to disable; the settings offer to disable by it, and to purge where it is `null`.

A plugin that is off has no host.
Once `onDisable` ran, failed or reached its bound, the process that disables it ends its host, with whatever still ran in it, before it answers, and so does a purge.
Every other process that has a host of it ends that within ten seconds, by the state that is kept, and one that was read and never enabled too; what is cut off so counts as no failure.
Enabled again it begins in a new host, with nothing in its module's memory, in a process that had not ended the one before yet as well.
A package that leaves the directory is noticed as a process starts, and its host ended with the process before.

Upgrades: the `migrate` role, before the `api` and `worker` roles start on a new image, runs each enabled plugin's SQL migrations and `upgrades` from the installed versions to the manifest's, in a host of its own, under the console's migration lock.
An upgrade runs as the plugin itself, with every role of its own, and reaches through `ctx` what a job reaches: its records, its SQL, the board within its capabilities, its events and its outbound requests; its secrets only where the role is given the sign-in configuration the `api` role has, which a deployment need not give it.
Each step that went through moves the install one data version on and leaves `plugin.upgraded`; a step that fails stops that plugin there with `plugin.failed` and its reason, and the other plugins go on.
The role's last line, `plugin upgrades applied`, says how many steps ran and how many plugins are left behind their code (`failed`, with their keys in `behind`), and is an error where there is one; the role ends well either way, since the console's own migrations went through.
An enabled plugin this image does not take, a version whose `console` leaves this console out say, or one whose package is not in it, is a warning of its own before that line, `an enabled plugin will not run after this`, with its key (`plugin`) and why (`problems`): the role ends well all the same, and the workspace is served without it.
Where there is no `PLUGINS_DIR` any more it says so of each plugin that is on, and nothing is upgraded.
Where another run holds the migrations' lock for longer than it waits, or its own session that waits for it or holds it is ended, the role ends with `70` instead, in words that name the plugin and say to run it again: a process that serves tries the migrations again and never the upgrades.

A plugin whose records are behind its code, because the role did not run or a step failed, stays enabled and is loaded: a plugin is written to read the records of the version before.
It is said, though: `problems` on `GET /api/v1/plugins` names the data version of the records and of the code, and `console plugins` prints it.
`GET /readyz` is the console's; a plugin's state is on `GET /api/v1/plugins`.

### Why a plugin does not run

`problems` on `GET /api/v1/plugins` and on a plugin's own route says in English why a plugin does not run, or what is wrong in one that runs; the command prints it.
`reasons` says the same in the same order, each by a word and what it names: `{ "why": "console", "range": ">=0.8 <0.9", "version": "0.9.0" }` for a version made for another console.
The words are those of `restPluginReasonSchema`.
A plugin that is on and whose package the image does not have, one with no `PLUGINS_DIR` any more say, stays on an administrator's list by its key with `not_installed`, and is disabled there as any other.
One whose package is there and whose manifest cannot be read, or names no key, stays by its key too, with `package` and what is wrong in `detail`, and has no second row by the package's name.
No path of the server is in either, nor in the event: a file is said from the plugins' directory or its package's own, and the log alone says where that is.
The settings pages say each in the reader's language with what to do about it, in the list of the plugins and on the plugin's page, and a reason they have no words for as `problems` has it.
What the plugin's own code said is in `said`, shown as it is and marked as the plugin's words; what the console or its database has to say beyond the reason is in `detail`, in English.
The `plugin.failed` event of a plugin that does not run carries its `reasons`, five at most.

## The host

- The `api` and `worker` roles each spawn a child process for each plugin from the console's own code (`dist/plugin-host.js`), as `node --permission --allow-fs-read=<PLUGINS_DIR>,<each plugin's directory>,<the host's own directory> --allow-worker dist/plugin-host.js`.
  It has an environment of nothing but what Node and its C library need, no database credentials, and no configuration but what the parent sends it:
  the plugin to load and its limits ([ADR-0238](../../adr/plugins.md)).
  The parent writes to the host's standard input and reads from its fourth descriptor frames of a length in four bytes and a value in V8's serialization, not Node's IPC channel: a plugin's thread can write into its host's descriptors, so a frame over its bound, one that does not read as a value, or a value that is no host's message ends that host, which is started again as one that died.
  A frame holds 11 MiB at most: the longest of twice the bound of a message, the longest answer the console hands a plugin whole, a file or an outbound answer of 10 MiB, and the bytes a call on `ctx` carries, a request's body of 10 MiB, and a mebibyte for what stands around the bytes.
  The console writes none longer, since a host ends on one as the console ends a host:
  an answer to a call on `ctx` that no frame holds is refused to the plugin as `plugin.too_many`, a call into a plugin that none holds is not made, and the host stays up ([ADR-0266](../../adr/plugins.md)).
  Nor does the host: a call on `ctx` that no frame holds is refused to the plugin as `plugin.too_many`, and an answer that none holds fails its call so ([ADR-0284](../../adr/plugins.md)).
  Every value read is walked first, each place it stands counted, a shared reference and a cycle each time they are met: past a million places, 256 levels, or twice a frame's bytes in characters and binary bytes, or of a kind V8 does not read back, it is no message; a call on `ctx` carries 32 arguments at most.
  An answer over the bound of a message fails its call.
  A line a plugin logs is cut to 2,000 characters, its fields left out past 16 KiB, as its thread hands it over, one that says what its code failed with too, and counted among its lines a minute before the host writes it; both once more as the console reads it, wherever in the host it was written.
  What a thread hands over is its own until the console has read it: what waits in its host's channel counts with the bytes the thread holds, and is looked at for every 64 MiB that are written besides.
  Whose a host is stands in the machine's list of processes, `--plugin=<key>` at the end of its line and, where a deployment holds several workspaces, `--workspace=<id>` after it.
  With `LOG_LEVEL=debug` the log says each start and end of one, `the plugin's host is started` and `the plugin's host is gone`, with the process's number as `hostPid`.
  A message is the plugin's whose host it came from, whatever it names; what a host writes to its standard output and error is logged under its plugin, within its lines a minute.
  A plugin's directory is its real path, so a package linked into `PLUGINS_DIR` from a checkout, as it is while a plugin is written, is read where it is.
  No `--allow-fs-write`, `--allow-child-process`, `--allow-addons` or `--allow-wasi`.
- The host loads its plugin's server module in a worker thread, with `resourceLimits` from `PLUGIN_MEMORY_MB_AT_MOST`, after hardening the thread:
  a module hook refuses `node:net`, `node:http`, `node:https`, `node:http2`, `node:tls`, `node:dgram`, `node:dns`, `node:child_process`, `node:cluster`, `node:worker_threads`, `node:vm`, `node:inspector`, `node:repl`, `node:wasi` and `node:v8`, as well as the names Node keeps for compatibility that reach the same network (`node:_http_client` and its kin, `node:_tls_wrap`),
  by whichever way they are asked for, `process.getBuiltinModule` too, and whatever name a resolver the plugin patched turns into one of them; the thread registers no module hook of its own (`module.registerHooks` and `module.register` are refused);
  `globalThis.fetch`, `WebSocket`, `EventSource` and `process.binding` are removed; `process.kill`, a socket's `connect` and a server's `listen` are refused, whatever built-in reaches them; `process.env` is emptied.
  Reading files is the plugins' directories and the console's own code, by the permission model; writing is nowhere.
- The parent runs four calls on `ctx` of a plugin at once; the rest wait their turn in order, each within its own call's time, and a plugin keeps a thousand waiting at most, carrying 64 MiB of arguments together at most.
  Across the plugins of a role, at most half of `DATABASE_POOL_MAX`, one at least, run at once; a call on `ctx.fetch` or `ctx.plugins` takes its plugin's turn alone ([ADR-0239](../../adr/plugins.md)).
  A call still waiting when the call it was made in reaches its bound is refused `plugin.timeout`, one whose turn comes after that call ended is dropped unperformed, and what waits of a plugin whose host ends is refused `plugin.unavailable`.
- The host's main thread is the broker: a call on `ctx` is a message from the thread to the broker to the parent, which decides and performs it and answers; a message is JSON up to 4 MiB, its bytes counted as bytes:
  a call's bytes, a request's body or a payload to sign, up to 10 MiB beside its JSON, and an answer's, a query's export, with its JSON ([ADR-0284](../../adr/plugins.md)); files a person sends travel as handles the parent resolves.
- A thread is over when a call runs past its time (`ctx.signal` fires first, half a second before), when it grows past its memory, when it works on for half a minute with no call running in it, and when it crashes or ends itself.
  It is past its memory with more in its heap than `PLUGIN_MEMORY_MB_AT_MOST`, which V8 bounds, and with more than that and 256 MiB in all with its bytes, which are outside the heap and are read of its host's process twice a second.
  Before bytes end a thread it is told once to let go of what nobody holds, and what is there half a second later counts; past twice the 256 MiB it is ended at once.
  The host says which of these it was, and says it by its exit as well (64 and after, in the order of `THREAD_ENDS`), since what it wrote last may not have been read.
  Whoever made a call that ended with it is told which, in the console's words and never in the plugin's: `error.ended` beside the code, `{ "why": "memory", "memoryMb": 512 }`, `time` and `stray` with their `seconds`, or `itself`; of the memory the bound that was met, the heap's or that of all of it.
  Whoever looks after the plugin reads it on the plugin's page, in a `plugin.failed` event with the same `ended`: that of the job or the hook that failed so, named in `during`.
  Where neither ran, a later try of the hook goes well, or the job told of a failure within the hour already, the event is one of its own, once an hour for each reason in a process.
  How it was ended at the tries of an event is kept with its place in the streams, and told once that event is over, whichever process makes the last try.
  A stranger at a webhook's address is told that the plugin did not answer.
  The setting that bounds the memory stands in the log's line alone, `a plugin's thread ended, and its host with it`: whoever makes the plugin mends it, or whoever runs the deployment gives it more.
- **A host ends with its thread, whatever ended that**, and the next one is a new process: a process keeps much of what its thread let go, which would count against the thread after it.
  The call that ran past its time fails as `plugin.timeout`, whatever else ran as `plugin.unavailable`.
  Module-level state does not survive; state is in records.
  So that a thread that goes on is not held to account for what it let go either, a host's C library is told to give pieces of 32 KiB and more back at once (`MALLOC_MMAP_THRESHOLD_` and its kin, which glibc reads).
- A host that was up for ten seconds is started again at once, whatever ended it, and a call that comes meanwhile waits for it.
  One that ended sooner, or did not start, is let be first, for a second and twice as long after each in a row, thirty seconds at most; until then its plugin's calls are `plugin.unavailable`.
  Every other plugin and the console answer on.
- A module that did not load leaves no host, and is asked for again once a minute is over: by the next call into the plugin, which waits for it as long as for a place, by the look for hooks and jobs, and by whoever lists the plugins, one attempt for all of them.
  Once it loads the plugin is what it was, with nothing restarted: its problem is gone, its board is told so (`plugin.recovered`), the events that came meanwhile are delivered in their order and the jobs that were due run.
  Until then the log says once that they wait (`the hooks and jobs of a plugin wait until its module loads`).
- The `migrate` role spawns the hosts to run upgrades and stops them.
  `WORKER_IN_PROCESS` means one set of hosts.
  Each host is a Node process of about 49 MiB beside its plugin's thread (Node 24, under the permission model).

## Several workspaces

Where a deployment holds several workspaces ([ADR-0372](../../adr/workspaces.md)), everything on these pages is a workspace's own: its installs, consent, settings, secrets, grants, records, schema, events, cursors and jobs are in its database, and a plugin on in two workspaces knows nothing of the one in the other.
What differs is how the hosts are kept:

- `PLUGINS_DIR` is the deployment's, read once a process, with what each server module declares, in a host that is handed nothing of any workspace and is ended after.
  A module that did not load is read again once a minute is over, for the first workspace that asks.
- A host is one plugin's in one workspace, started by the first call into it, a command, a query, an endpoint, a hook or a job, and ended with that workspace's connections, when nobody uses it.
  Where the `api` does the worker's work, a plugin's hooks and jobs have a host beside the one its commands are answered from.
- A process has at most `WORKSPACES_PLUGIN_HOSTS_AT_MOST` hosts up at once, every workspace's together, and one workspace at most half of them, two at least.
  Past that the host that was called longest ago, of those in which nothing runs, is ended for the next; the plugin notices nothing but that its module is loaded again, as after any restart.
  A call that finds every host at work waits ten seconds at most, beside its own time, and is refused `plugin.unavailable`.
- A host that ended by itself is started again by the next call, once it was let be where it ended soon.
- What a host takes of the one thread that serves every workspace is counted.
  Reading what it writes and writing it the answers of its calls on `ctx` counts by the clock.
  What those calls read counts by what came, whether it arrived, was cut off or was refused: a millisecond for 110,000 bytes and one for 3,000 values, a row being two more, as measured with the database's driver.
  Past a fifth of the thread's time, and a second at once, the host's pipes are left unread and its next call on `ctx` gets no turn until it has made up for what it took, a quarter of a second or so each time it goes on.
  So a host that pours waits by itself, nothing it wrote is lost, and what a person asks of a plugin waits a moment behind what its job reads and not for all of it.
  A console of one workspace counts none of this: whom its plugin keeps waiting is whoever installed it.
- A hook or a job that found no place, or was cut off as the process ended its work for the workspace, has failed at nothing: no try is counted, no event says so, and the next pass runs it.
  Such an end waits ten seconds for what runs.
- A workspace in use has its hooks and jobs by the same timers as one console's.
  A quiet one has a pass every five minutes, apart from the pass of its other jobs, four workspaces at a time and ten minutes each at most; a plugin's job that is due more often runs once a pass there.
- What a plugin with `storage:sql` still reads of the others is what every role of a PostgreSQL server may: how many databases there are and how busy each is, and the names of roles, which are drawn at random and say which plugins are on.
  What it asks of that server's processors, memory, disk and queue of notifications is asked of the one server they share, and no right takes that away: a deployment bounds it there, or installs no plugin that asks for `storage:sql`.
- A suspended workspace lists its plugins as they stand and runs none of their code: a query and an endpoint are refused `workspace.suspended`, as a command is, and no hook or job runs until it is served again.
  Its hosts end as it is suspended, with what ran in them, and none is started; a closed one's do the same, and what it is asked for is refused `workspace.closed`.
- `migrate` runs each workspace's plugin migrations and `upgrades` after its own schema, with the line `plugin upgrades applied` for each, and its last line sums them up (`pluginUpgrades`, with the plugins left behind by workspace).
  A plugin that fails is left behind in that workspace alone.
  Where they could not be run at all, the migrations' lock held by another run among it, the workspace is one of those left behind and the role ends with `1`.
- The failure of a plugin that is enabled is told on a workspace's board once a process, however often the workspace is opened, and that it works again once.

## Environment

| Variable | Default | Meaning |
|---|---|---|
| `PLUGINS_DIR` | unset | the directory of the installed plugins; unset, the console has no plugins, spawns no host and answers `GET /api/v1/plugins` with none |
| `PLUGIN_FILE_BYTES_AT_MOST` | unset | the bytes a plugin's files may hold together; unset, no bound |
| `PLUGIN_MEMORY_MB_AT_MOST` | 256 | the memory a plugin's thread may hold |
| `WORKSPACES_PLUGIN_HOSTS_AT_MOST` | 8 | where a deployment holds several workspaces, how many hosts a process has up at once, every workspace's together; two at least |

Plugin pages need `PUBLIC_URL`, as signing in does; `ctx.console.workspace().url` and `ctx.endpoints.url` read it too.
The preview console (`pnpm dev:plugins`) answers as the console's own version, so that the real `console` command signs in to it (`console login --url <its address>`) and runs a plugin's commands as an agent would, and serves the bundles uncached.
A deployment installs its plugins by building them into its image from a list and a lockfile, with no install scripts, and names the directory ([deploy/README.md](../../../deploy/README.md), "Plugins in the image", which says the rest: the list, the git installs, `CREATEROLE` for `storage:sql`, the bounds):

```dockerfile
FROM node:24-bookworm-slim AS plugins
WORKDIR /plugins
COPY plugins/package.json plugins/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts

FROM <the console image>
COPY --from=plugins --chown=node:node /plugins/ /app/plugins/
ENV PLUGINS_DIR=/app/plugins
```
