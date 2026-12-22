# Spec: the runner

- Status: **Built** on both sides but for what a section says comes later; written before the runner was, and corrected where building it showed otherwise ([ADR-0085](../adr/agent-sessions.md), [ADR-0086](../adr/transcript-and-usage.md)).
  The `claude` driver was written from the product's documentation and then run against the binary, 2.1.321 first, which corrected it; a version is listed as tried once the driver was run against it.
- Where things live: the runner, its modules and their registries in `packages/console/src/runner/` (`console runner`, and `@skillcdn/console/runner` for whoever builds on them); what passes between it and the console in `@skillcdn/console/api` (the schemas) and [rest.md](rest.md#agent-accounts) (the routes); the console's side in `apps/console/src/http/` and `apps/console/src/db/queries/`.

The runner is the program on an agent account's machine that keeps its agent going with nobody at the screen.
It runs in the agent's own OS account, signed in as the account ([ADR-0084](../adr/agent-accounts.md)): the command's session is its only credential to the console.
It starts the agent's product as a child process, the product's own unmodified binary under the agent's own subscription; feeds it what the console sends; reports what the product does; and says every thirty seconds that it is there.
The console calls no model API and starts no agent, still.

## The pages

The specification is a page a subject, under [`runner/`](runner/), each read when work on its subject begins.

| Page | What it answers |
|---|---|
| [The heartbeat](runner/the-heartbeat.md) | The body of `PUT /api/v1/agents/me/runner` field by field (`state`, `reason`, `until`, `usage`, `signIn`, `kept`, `load`, `delivered`, `machine`, `sources`, `jobs`), what the console answers, when an account is `unheard`, and what its manager is told of a state |
| [Signals](runner/signals.md) | What a signal is: its kinds (`wake`, `tell`, `interrupt`, `stop`, `restart`, `reset`, `set`), sending one, one that waits, the record, the runner's stream of them and going on after a break |
| [How a signal reaches the product](runner/how-a-signal-reaches-the-product.md) | The message the agent reads: the header and the session's mark, the lines at a session's start, when a word is taken in a turn, files that come with one, grouping, when a signal counts as delivered |
| [The board's wakes](runner/the-boards-wakes.md) | What on the board wakes an agent account and what only waits, what a wake says of a task, a decision and a comment, the briefings of a day and a week, a run the console ended, the keeper's round of the pack |
| [An account's own wakes](runner/an-accounts-own-wakes.md) | `console agent wake me` as the console and the runner carry it out: the moment, the key, the bounds |
| [An account's own reset](runner/an-accounts-own-reset.md) | `console agent reset me`: when the new conversation begins and what the agent is told first |
| [A session's life](runner/a-sessions-life.md) | What ends a session once no turn is under way, a model or an effort chosen for a product that takes them when it starts, the account's own reset, an update of the command and a `runner.json` that changed, waits for the sub-agents at work in the background of the session too, as many as its driver last said there are ([`background`](runner/the-driver.md)). |
| [The transcript](runner/the-transcript.md) | What the runner reports of a session (`kind`, `text`, `data`, `files`), what is taken out before it leaves the machine, sending while the console is away, months put away, sealing an event |
| [The desk](runner/the-desk.md) | The files of an agent account's desk and what its `AGENTS.md` says and why, `records/`, `web/` and `work/`, its git and the autosave, and a person's desk |
| [`runner.json`](runner/runner-json.md) | Every key of the file and its default: `driver`, `conversation`, `secrets`, `permissions`, `autosave`, `browser`, `wake`, `gather`, `status`, `jobs`; and how a file that changed is taken |
| [Jobs](runner/jobs.md) | A command the runner runs by itself at an interval: the entry, the clock, what of its output is kept, when it wakes the agent |
| [The relay before the browser](runner/the-relay-before-the-browser.md) | `fill_secret` and `keep_secret`, how a value is typed and kept from everything the agent reads, the host a secret belongs to, pages by plain http, frames and fields with no uid, pictures of a page, the working folders, and the clipboard for the `chrome` browser |
| [Wake sources](runner/wake-sources.md) | A wake source is a module that raises wakes from outside the console: what is said to the agent at a messenger, and what else is written where it is a member, gathered. |
| [The service](runner/the-service.md) | How the runner is kept running (`launchd`, `launchd-daemon`, `systemd-user`, `task-scheduler`), what a logout ends, holding the machine awake, and what is said after a stretch it did not run |
| [The driver](runner/the-driver.md) | The runner knows its modules by name, from four registries (`createRunnerModules`): drivers, wake sources, services and boundaries. |

## Words

| Word | Meaning |
|---|---|
| runner | `console runner`: one process per agent account on its machine, started by hand or kept running by a service |
| product | The agent product the runner starts: Claude Code first. The runner never modifies it and keeps none of its credentials, handing it the secrets of the account's store that `runner.json` maps |
| driver | The module that speaks to one product: starts it, sends it messages, reads what it does. `claude` first, then `codex`, and `acp` for whichever product speaks the Agent Client Protocol |
| wake source | A module that raises wakes from outside the console, a messenger say. `console`, the console's own stream of signals, is built in |
| service | The module that keeps the runner running across restarts of the machine: `launchd` first |
| boundary | What keeps one agent apart from another on a machine: `os-user`, an OS account each |
| session | The lifetime of one process of the product. One main session per agent account at a time |
| conversation | What the product resumes from one session to the next: continuous unless the configuration, a supervisor or the account itself says otherwise |
| signal | What the console sends the runner for its agent: a record numbered per account, with who sent it |
| event | One whole block of a session's transcript, numbered per session by the runner |
| state | How the agent stands, in one word: `running`, `stopped`, `refused`, `failed`, `unheard` |
