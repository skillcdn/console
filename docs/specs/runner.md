# Spec: the runner

- Status: **Built** on both sides but for what a section says comes later; written before the runner was, and corrected where building it showed otherwise ([ADR-0085](../adr/agent-sessions.md), [ADR-0086](../adr/transcript-and-usage.md)).
  The `claude` driver was written from the product's documentation and then run against the binary, 2.1.321 first, which corrected it; a version is listed as tried once the driver was run against it.
- Where things live: the runner, its modules and their registries in `packages/console/src/runner/` (`console runner`, and `@skillcdn/console/runner` for whoever builds on them);
  what passes between it and the console in `@skillcdn/console/api` (the schemas) and [rest/agent-runner.md](rest/agent-runner.md) and [rest/agent-transcript.md](rest/agent-transcript.md) (the routes); the console's side in `apps/console/src/http/` and `apps/console/src/db/queries/`.

The runner is the program on an agent account's machine that keeps its agent going with nobody at the screen.
It runs in the agent's own OS account, signed in as the account ([ADR-0084](../adr/agent-accounts.md)): the command's session is its only credential to the console.
It starts the agent's product as a child process, the product's own unmodified binary under the agent's own subscription; feeds it what the console sends; reports what the product does; and says every thirty seconds that it is there.
An account with no machine has its runner at the console, which only hands messages over to a product at work in its provider's cloud: the console calls no model API, and no agent's work is done in it ([an agent account at the console](runner/at-the-console.md)).

## The pages

The specification is a page a subject, under [`runner/`](runner/), each read when work on its subject begins.

| Page | What it answers |
|---|---|
| [The heartbeat](runner/the-heartbeat.md) | The body of `PUT /api/v1/agents/me/runner` field by field (`state`, `reason`, `until`, `usage`, `signIn`, `kept`, `load`, `delivered`, `machine`, `sources`, `jobs`), what the console answers, when an account is `unheard`, and what its manager is told of a state |
| [Signals](runner/signals.md) | What a signal is: its kinds (`wake`, `tell`, `interrupt`, `stop`, `restart`, `reset`, `set`), sending one, one that waits, the record, the runner's stream of them and going on after a break |
| [How a signal reaches the product](runner/how-a-signal-reaches-the-product.md) | The message the agent reads: the header and the session's mark, the lines at a session's start, when a word is taken in a turn, files that come with one, grouping, when a signal counts as delivered |
| [The board's wakes](runner/the-boards-wakes.md) | What on the board wakes an agent account and what only waits, what a wake says of a task, a decision and a comment, the briefings of a day and a week, a run the console ended, the keeper's round of the pack |
| [An account's own wakes](runner/an-accounts-own-wakes.md) | `console agent wake me` as the console and the runner carry it out: the moment, the key, the bounds; a wake that comes again, every morning or each Monday |
| [An account's own reset](runner/an-accounts-own-reset.md) | `console agent reset me`: when the new conversation begins and what the agent is told first |
| [A session's life](runner/a-sessions-life.md) | When a session begins and ends, what `stop`, `restart`, `reset` and `set` do, sub-agents left at work, an agent that cannot go on and its cool-down, a product version not tried, what is kept between restarts (`work/runner-state.json`) |
| [A usage limit](runner/a-usage-limit.md) | The product's allowance is used up: how the agent stands, what is kept, when and with which words it is brought back; the word at 80% and 90% of a window |
| [Updates of the command and of the product](runner/updates.md) | A newer `console`: taken, installed, refused as too old (`client.outdated`), told to the agent; what the changelog asks of an account (`Agent accounts:`); the product kept current |
| [What the runner watches: the sign-in, the machine, the chat](runner/sign-in-machine-and-chat.md) | The end of the product's sign-in, said days ahead; what the machine and the OS account use (`load`), a process that passed a day; writing at a team's chat |
| [The transcript](runner/the-transcript.md) | What the runner reports of a session (`kind`, `text`, `data`, `files`), what is taken out before it leaves the machine, sending while the console is away, months put away, sealing an event |
| [The desk](runner/the-desk.md) | The files of an agent account's desk and what its `AGENTS.md` says and why, `records/`, `web/` and `work/`, its git and the autosave, and a person's desk |
| [An agent account's settings](runner/settings.md) | How an account runs, kept by the console: `driver`, `wake`, `conversation`, `secrets`, `cloud`, `gather`, `status`, `runs`; whose word each is, how a runner takes a change, the console away, and a desk written before 0.9 |
| [`runner.json`](runner/runner-json.md) | What a desk's file says of its machine, each key with its default: `product`, `permissions`, `autosave`, `browser`, `jobs`; the keys of a desk written before 0.9; and how a file that changed is taken |
| [Jobs](runner/jobs.md) | A command the runner runs by itself at an interval: the entry, the clock, what of its output is kept, when it wakes the agent |
| [The relay before the browser](runner/the-relay-before-the-browser.md) | `fill_secret` and `keep_secret`, how a value is typed and kept from everything the agent reads, the host a secret belongs to, pages by plain http, frames and fields with no uid, pictures of a page, the working folders, and the clipboard for the `chrome` browser |
| [Wake sources](runner/wake-sources.md) | What a wake source is, whichever messenger it listens to: its interface, how one is started again, how a wake is written in parts, where the account listens, reading, sending, gathering and a status (`read`, `say`, `gather`, `show`), and what was written while nothing listened |
| [What people outside the console write](runner/messenger-outsiders.md) | Who wrote decides whether a message wakes at once: who is outside at Slack and at Discord, a conversation the account answers in, the bounds, the account's word of a writer (`hear`), the wake that hands over what was gathered, the day's counts, and nine scenes with what each costs in wakes |
| [Another console an account is a member of](runner/other-consoles.md) | An account that is a member of a second console, as a person or as an agent account: what its runner asks there with the sign-in its command keeps, what wakes it and what is gathered, what a member is told of beside an agent account at its own console, a member, a manager and an administrator there, who wrote at a messenger only that console knows, and what such a console can do at the worst |
| [The `slack` wake source](runner/slack.md) | How an agent account hears Slack: what was seen run and what was not, the app's token and the socket, which messages wake it (a direct message, a mention, a followed thread), being added to a channel, what it reads of what was written while nothing listened |
| [What a wake from Slack says](runner/slack-wake-text.md) | The wake itself: its key and first line, which member wrote and whether a supervisor did, another workspace's account, attachments, a long message, what was said before, whether to answer |
| [What the `slack` wake source gathers](runner/slack-gathering.md) | What wakes nobody, handed over at an interval: which conversations, how they are read, the bounds, what is left out |
| [Status, sending and reading at Slack](runner/slack-status-and-sending.md) | The member's status while the agent works or waits for a limit; `console agent say` and `console agent messages` at Slack |
| [The `discord` wake source](runner/discord.md) | How an agent account hears Discord: the bot's token, every call and its limits, the connection to the gateway (a session begun, gone on with, refused for good), what is read of a message (its words, what hangs under it, who wrote, how a place is named), which messages wake it (a direct message, a mention, a reply, a call, a followed thread), what waits for an event still to come, where the account listens, and what the source keeps |
| [What a wake from Discord says](runner/discord-wake-text.md) | The wake itself: its key and first line, a following begun, a long message, the message it answers and what was said before, whether to answer, and how: a reply or a thread |
| [What the `discord` wake source gathers](runner/discord-gathering.md) | What wakes nobody in a channel the account follows, handed over at an interval: how a channel is read, what the wake says, what is left out, what Discord refuses its bot |
| [What was written at Discord while nothing listened](runner/discord-gap.md) | What is read once a session is begun anew after a gap: when, which places and in which order, the read of a place, one wake a place, Discord's limits on requests, what one pass asks at the most, the runner's line, what is not found and what is assumed of Discord |
| [Status, sending and reading at Discord](runner/discord-status-and-sending.md) | The words beside the bot's name while the agent thinks, works or waits for a limit, and the sign that the bot types where a message is on its way; `console agent say` and `console agent messages` at Discord: a reply, a thread opened by a name, words in several messages |
| [The service](runner/the-service.md) | How the runner is kept running (`launchd`, `launchd-daemon`, `systemd-user`, `task-scheduler`), what a logout ends, holding the machine awake, and what is said after a stretch it did not run |
| [An agent account at the console](runner/at-the-console.md) | `runs: hosted`, an account with no machine: the image's role `runner`, when such an account runs, rests or waits and why (`waits`), its session, the sign-in of its product and who links one, the product's command and a call of it |
| [The driver](runner/the-driver.md) | What every driver is to the runner: its interface, what it can (`can`: `steer`, `resume`, `images`), what it says (`taken`, `turn_completed`, `background`, `cannot_go_on`, `usage`, `conversation`), and what comes with a new one |
| [A desk away](runner/a-desk-away.md) | A driver whose product works on a machine the runner cannot reach (`desk: "away"`): what the runner leaves undone there, what the agent reads in its place, a message the product may have taken (`outcome_unknown`), and what the product's own session reports (`told`) |
| [The `claude` driver](runner/the-claude-driver.md) | Claude Code: its flags and permission mode, its classifier, steering a turn, what is read of its stream, its allowance and limit, model and effort, signing in |
| [The `codex` driver](runner/the-codex-driver.md) | Codex, as its app server: the sandbox and the mode, the browser, a turn and steering it, what is read, what stops it, pictures |
| [The `codex-cloud` driver](runner/the-codex-cloud-driver.md) | Codex at work on its provider's machines, outside what 0.9 promises to keep: a call a turn, whether a message was sent, a message held while a turn runs there, what is read and what is not, what the command refuses, what was seen run |
| [The `claude-cloud` driver](runner/the-claude-cloud-driver.md) | Claude Code at work on its provider's machines, outside what 0.9 promises to keep: a call a message, the session the account's settings name, whether a message was sent, a turn's end by the session's own report or let go, a reset that goes on in the same session, what the command refuses, what was seen run |
| [The `acp` driver](runner/the-acp-driver.md) | Any product that speaks the Agent Client Protocol: the command, the session, the browser, a turn, the permissions it asks, what was run against it and what was not |

## Words

| Word | Meaning |
|---|---|
| runner | `console runner`: one process per agent account on its machine, started by hand or kept running by a service |
| product | The agent product the runner starts: Claude Code first. The runner never modifies it and keeps none of its credentials, handing it the secrets of the account's store that the account's settings map |
| driver | The module that speaks to one product: starts it, sends it messages, reads what it does. `claude` first, then `codex`, `acp` for whichever product speaks the Agent Client Protocol, and `codex-cloud` and `claude-cloud` for Codex and Claude Code at work on their providers' machines |
| wake source | A module that raises wakes from outside the console, a messenger say. `console`, the console's own stream of signals, is built in |
| service | The module that keeps the runner running across restarts of the machine: `launchd` first |
| boundary | What keeps one agent apart from another on a machine: `os-user`, an OS account each |
| session | The lifetime of one process of the product. One main session per agent account at a time |
| conversation | What the product resumes from one session to the next: continuous unless the configuration, a supervisor or the account itself says otherwise |
| signal | What the console sends the runner for its agent: a record numbered per account, with who sent it |
| event | One whole block of a session's transcript, numbered per session by the runner |
| state | How the agent stands, in one word: `running`, `stopped`, `refused`, `failed`, `unheard` |
