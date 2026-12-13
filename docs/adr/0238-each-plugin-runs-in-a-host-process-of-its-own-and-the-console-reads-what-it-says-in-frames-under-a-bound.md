# ADR-0238: Each plugin runs in a host process of its own, and the console reads what it says in frames under a bound

- Status: Accepted
- Date: 2026-12-14
- Amends [ADR-0050](0050-plugin-code-runs-in-a-host-process-of-its-own-and-reaches-the-console-only-through-the-capabilities-it-declared.md) in how many host processes there are and in what they speak over. The rest of it stands. The host is in [specs/plugins.md](../specs/plugins.md), "The host".

## Context

The `api` and `worker` roles each spawned one host process, which ran every plugin in a worker thread of its own and spoke to the parent over Node's IPC channel. A thread shares its process's descriptors, and Node's permission model does not guard a write to a descriptor that is already open: a plugin's thread can write whatever bytes it likes into the channel to the console.

The parent took the plugin a message was about from the message. A log line, the end of a thread and the answer to a load were the plugin's the message named; a call on `ctx` was checked against the call it was made in, and that call against the plugin the message named. One plugin could write log lines in another's name, say that another's thread ended, and, guessing the id of another's call in flight, which was a count, make calls on `ctx` as that plugin with that call's caller, or answer that call in its place.

Worse came to light while this was built. Node's channel is read in the parent by Node itself: a frame it cannot read throws out of the parent's event loop, which ends the process (seen with Node 24 on Linux), and a frame that claims a length is held until that many bytes arrived, whatever the length. One write of a plugin's could end the `api` or the `worker`, or fill its memory. On Windows the same write closed the channel, and every plugin was unavailable until the host was started again.

## Decision

1. **A host process for each plugin.** The `api`, `worker` and `migrate` roles spawn one host for each plugin they load, with the flags the one host had: Node's permission model, reading the plugins' directory, each plugin's directory and the console's own code, threads allowed, an environment of nothing but what Node needs. The host runs the plugin in a worker thread, hardened as before.
2. **A message is the plugin's whose host it came from.** Nothing a host sends names a plugin, and what a message would name is not read. A call on `ctx` is decided only where it names a call running in that host, as that call's plugin, with that call's caller. What a host writes to its standard output and error is logged under its plugin, within the plugin's lines a minute, each piece cut to 2,000 characters; a plugin's own fields on a log line cannot give it another plugin's key.
3. **Frames, not Node's channel.** The parent writes to a host's standard input and reads from its fourth descriptor frames of a length in four bytes and a value in V8's serialization, the one Node's channel used, so that what crossed still crosses as it did. A frame longer than twice the bound of a message and a mebibyte is refused before it is held; a frame that does not read as a value, or a value that is not a host's message, ends that host: the parent kills it, fails its calls and its load as `plugin.unavailable`, and starts it again as one that died, reading nothing more of it in between.
4. **One plugin's outage is its own.** A host that dies or is ended makes its plugin alone unavailable, and that plugin alone is started again, after a wait that doubles to thirty seconds, and loaded. Every other plugin answers on. The ids of calls are counted across the hosts.
5. **A host still holds nothing and decides nothing**: no database, no configuration, no secret. Every call on `ctx` goes to the parent, which decides and performs it.

## Consequences

- A plugin reaches the console as itself and only within its own calls, however it writes into its host; at worst it breaks its own host, which is its own outage, and the log says it was ended for what it wrote.
- Each plugin costs a process. Measured with Node 24 under the permission model: a host process holds about 49 MiB before any plugin, a thread about 12 MiB, so a role that runs hosts needs about 50 MiB more for each plugin than it did, beyond what each plugin's thread holds (`PLUGIN_MEMORY_MB_AT_MOST`); the `api` and the `worker` each run their own, and `migrate` for as long as it runs. The deployment's memory is sized with it ([deploy/README.md](../../deploy/README.md), "Plugins in the image").
- The hosts start one after another as the plugins load at boot; a plugin whose host cannot start fails to load with the reason, and the others load.
- Rejected: keeping one host and telling the plugins apart inside it (a thread writes to the process's descriptors, whichever thread it is); keeping Node's channel and checking what it delivers (its parser runs before any check, in the parent); a deployment of its own for each plugin (a burden on every operator for what the console can do itself); narrowing each host's reading to its plugin's directory (a plugin's dependencies are installed together under `PLUGINS_DIR/node_modules`, so the hosts still read alike).
