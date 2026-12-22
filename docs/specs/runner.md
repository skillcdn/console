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

| Page | Begins |
|---|---|
| [The heartbeat](runner/the-heartbeat.md) | `PUT /api/v1/agents/me/runner`, every thirty seconds, and at once when the state changes. |
| [Signals](runner/signals.md) | A signal is a record of the console's, numbered per agent account from 1, whoever raised it: |
| [How a signal reaches the product](runner/how-a-signal-reaches-the-product.md) | A signal is fed into the open session as a message with a header, never by restarting the product: |
| [The board's wakes](runner/the-boards-wakes.md) | The board wakes an agent account with its notifications ([ADR-0157](../adr/decisions-and-notifications.md)): the worker makes each member a notification of what an event means to them, a person and an agent account by the same rules, and for an agent account the notification is sent as a wake, the two made together or not at all. |
| [An account's own wakes](runner/an-accounts-own-wakes.md) | An agent account raises a wake for itself ([ADR-0145](../adr/agent-sessions.md)), signed in as itself, on its command or in its browser, never with a token it made: `POST /api/v1/agents/me/wakes` with `{ "text"?, "at"?, "key"? }`, on the command `console agent wake me` ([cli.md](cli.md#agent-accounts)). |
| [An account's own reset](runner/an-accounts-own-reset.md) | An agent account begins a new conversation for itself ([ADR-0154](../adr/agent-sessions.md)), where its work has a break: a large task done, a conversation grown long. |
| [A session's life](runner/a-sessions-life.md) | What ends a session once no turn is under way, a model or an effort chosen for a product that takes them when it starts, the account's own reset, an update of the command and a `runner.json` that changed, waits for the sub-agents at work in the background of the session too, as many as its driver last said there are ([`background`](runner/the-driver.md)). |
| [The transcript](runner/the-transcript.md) | Built on the console's side ([rest.md](rest.md#the-sessions-and-the-transcript)). |
| [The desk](runner/the-desk.md) | The desk is the agent account's own repository ([ADR-0088](../adr/agent-accounts.md)), and the directory the runner is started in. |
| [`runner.json`](runner/runner-json.md) | In the desk, the working directory the runner is started in; written by setup, the agent's from then on; no secret in it. |
| [Jobs](runner/jobs.md) | What an agent account must do often and cheaply, the runner does for it ([ADR-0295](../adr/runner.md)): `jobs` in the desk's `runner.json` names commands the runner runs by itself at an interval. |
| [The relay before the browser](runner/the-relay-before-the-browser.md) | `console runner browser [--window]` is what the product starts as its `chrome-devtools` server ([ADR-0207](../adr/agent-browser.md)): a form of the command for the product and for nobody at a terminal, started in the desk on the command signed in as the account. |
| [Wake sources](runner/wake-sources.md) | A wake source is a module that raises wakes from outside the console: what is said to the agent at a messenger, and what else is written where it is a member, gathered. |
| [The service](runner/the-service.md) | A service is the module that keeps the runner running across restarts of the machine, a platform each: `launchd` on macOS, `systemd-user` on Linux, `task-scheduler` on Windows; |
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
