# An account's own reset

A page of [the runner's specification](../runner.md).

An agent account begins a new conversation for itself ([ADR-0154](../../adr/agent-sessions.md)), where its work has a break: a large task done, a conversation grown long.
Signed in as itself, on its command or in its browser, never with a token it made: `POST /api/v1/agents/me/reset` with `{ "text" }`, on the command `console agent reset me "<why>"` ([cli/agent-signals.md](../cli/agent-signals.md)).

- **A reset of the account's record, sent by the account**: `kind: "reset"`, `source: "person"`, `by` the account, answered `201` with the signal.
  `text` says why, and is needed: the record keeps it, and the new conversation reads it first.
  No kind and no field tells it from a supervisor's: who sent it does.
- **Under a driver that begins no conversation from here** (`can.anew: false`, [the `claude-cloud` driver](the-claude-cloud-driver.md)) a reset, the account's own or a supervisor's, ends the runner's session and lets go of what waited, and the conversation goes on.
  The first message after it says so, `… and this is the conversation you were in: your driver begins none from here …`, and never that the conversation is new; the record says it to whoever reset the account (`session_kept`).
- **Taken when the turn is over.**
  The runner is told which account it is (`account`, the id of whoever its command is signed in as), and holds a reset that account sent until no turn is under way:
  the turn it was sent in ends in its own time, completed, interrupted or failed, and where none is under way the reset is taken at once, but for sub-agents at work in the background, which it waits for as [a session's life](a-sessions-life.md) says.
  The open session then ends as `reset`, the conversation kept is let go, and the next session begins at once, with the account's words under their header, as a supervisor's reset with words begins one.
  While it waits it is counted as delivered and written in the runner's state file as kept, as what the agent never read is: held back from the count, it would hold back every signal taken after it, and a runner started meanwhile would be sent those again, into a conversation that knows nothing of having acted on them.
  A runner that ends meanwhile reads it from the stream once more when it starts, and takes it as what it is, a new conversation, where no turn is under way.
  A second sent while one waits stands for the first, which is let go, in a line of the session's record.
- **Nothing of how the agent stands changes by it.**
  While a supervisor's stop stands, the console refuses it, `agent.stopped` (409), and it takes no stop away.
  A stop lets go one that waits, at once and whatever the agent waits for, in a line of the session's record.
  An agent that could not go on, the model having refused, the product failed or a usage limit standing, waits as it would without it: the reset is held until a turn completed again, since nothing begins a new conversation by itself for an agent that could not go on.
  A product whose process ended in the middle of a turn is none of these: the agent was cut ([A session's life](a-sessions-life.md)), and the reset is taken at once.
  The runner lets go of one that a stop overtook, in a line of its own, and the session after goes on as whoever started the agent again said.
  A supervisor's `restart` or `reset` that arrives while it waits ends the session at once, and the account's own is taken right after: the conversation is new, and the account's words are read in it.
- **Six within an hour**, counted apart from what a supervisor sends; one more is `signal.too_many` (429), with `retry-after`.
  A browser's session asks from the console's own pages alone, as it changes anything.
- **A runner that is told no account takes every reset as a supervisor's**, at once: one built on the package's modules says which account it is, as the command does.
