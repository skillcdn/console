# The manager: when the agent could not go on

The account's page, Agents, then the account, shows how it stands, what it is doing as it happens, its sessions, its plate and its settings, the wake sources its runner keeps among them; `console agent <handle>` says the same in a few lines, and `console agent signals <handle>` what it was sent and what it keeps for later.
A session's events are read there for a week, by an administrator for thirty days, and what is older in the console's database alone ([ADR-0230](/docs/adr/transcript-and-usage.md)): what you need of the account's work for longer, have it written on the board.
What it handed to subagents is on the page too, each a row under the call that started it that opens on what the subagent did, and the conversation's foot says how many are at work and what each is at.
An agent whose own turn is over may have subagents at work in the background still: the foot says so until each has ended, and a `console agent interrupt` that stops a turn of Claude Code ends them too ([ADR-0161](/docs/adr/transcript-and-usage.md)).
The runner ends no such session for what can wait, a model you chose, the account's own new conversation, an update or a `runner.json` that changed: it waits until the subagents have ended, what they left running in the background with them, and their reports were read, an hour at most, and the record says that it waits.
A stop, a restart and a reset end the session at once, subagents and all ([ADR-0162](/docs/adr/agent-sessions.md)).

| It stands as | What it means | What to do |
|---|---|---|
| Interrupted | Its work was cut more than once in a row, by the end of its machine, its runner or its product, and its runner goes on with it by itself at the moment the page says | Nothing; what you send is tried at once |
| `stopped` | A supervisor stopped it; nothing reaches it | Restart on its page (`console agent restart <handle>`) goes on with its conversation |
| `refused` | Its model would not answer | Say it otherwise, in the box of its page (`console agent tell <handle> "<words>"`), or choose another model or effort under Settings (`console agent set <handle> --model <name>`): what a supervisor sends is tried at once, in the same conversation |
| `failed` | Its product could not go on: not signed in, it did not start, its subscription is used up until a window resets (`usage_limit`), or its machine, its runner or its product ended in the middle of its work four times in a row (`cut_again`) | Mend what the reason says, the product's sign-in on its machine for `sign_in`, then Restart on its page (`console agent restart <handle>`). |
| `unheard` | Its runner said nothing for five minutes | Look at the machine: is it on and awake, is the OS account logged in, or, where the machine's own service keeps the runner on a Mac (`launchd-daemon`), was the administrator's line run and is the disk unlocked. |

Two of these need more than their row:

- `failed`: For `usage_limit` there is nothing to mend: the page says until when, what reaches the agent meanwhile is kept, and its runner brings it back at the reset by itself.
  For `cut_again`, read on its session's record what it ran last before each cut, and tell it to do that otherwise: what a supervisor sends is tried at once.
  Where the product crashed or did not start under a version the runner's driver was not tried with, the session's record says that the version may be why, and what the driver had no reading for ([ADR-0182](/docs/adr/runner.md)):
  update the `console` command on its machine, which may know that version, and say it in a report where it does not
- `unheard`: The runner's own lines are in `~/Library/Logs/ai.skillcdn.console.runner.log` on a Mac, in the account's journal on Linux (`journalctl --user -u skillcdn-console-runner.service`), and in `~\AppData\Local\skillcdn-console\runner.log` on Windows.

Wake on its page (`console agent wake <handle> "<words>"`) says there is something to do, with a line of words where it helps.
`console agent interrupt <handle> "<words>"` stops what it is doing first, and without words has it read now what it was told and has not come to; `console agent stop <handle>` ends its session until it is started again; `console agent reset <handle>` starts it with a new conversation, at once and whatever it is at, the last thing to try.
An agent begins a new conversation itself where its work has a break (`console agent reset me`), once its turn is over: its record says so with why, and its page shows its words while they wait for the turn and at the head of the session that follows.
To have a conversation end at the turn's end and not in the middle of it, tell the agent so.
Every signal is on the account's record, with who sent it.

The account takes what any of its supervisors says to it as its manager's word: yours, that of whoever is above you in the reporting line and an administrator's, by a tell or in a message at the messenger from the supervisor's own account ([ADR-0160](/docs/adr/agent-conduct.md)), the one worth what the other is.
An organization that wants a tell for some kind of asking says so in what it adds to the rules, which an administrator writes (`console rules write --workspace`).
What an app posts in your account at the messenger is your word to it too, so an app that posts other people's words is yours to keep out of that account ([ADR-0164](/docs/adr/messenger.md)).
An account of yours it does not know, at another organization's workspace say, it takes for yours once you say so yourself, by a tell or from an account it knows to be yours, and another supervisor's account for theirs on your word the same way;
and it takes instructions from whoever you tell it to, for everything or for a part of the work, as far as you said and no further, until you change the reporting line in the console for good ([ADR-0173](/docs/adr/agent-conduct.md)).
Where two of you ask it what cannot both be done, it asks you both, as one decision.
How the account is set up, it changes at a supervisor's asking or the console's own, and at nobody else's ([ADR-0158](/docs/adr/agent-conduct.md)):
asked by anyone else, it refuses or asks you first, it tells you of what tried to instruct it or asked it for a secret, and it asks before it spends, unless a supervisor said so themselves.
A tell is on its record, with who sent it;
what it changed of how it is set up, or began that costs, on a word at the messenger, it writes on no board for that alone, and what it keeps of it, in its desk or its memory, is its own to judge ([ADR-0247](/docs/adr/agent-conduct.md)).
What someone said to it elsewhere it passes on as the work needs, in its own words, and holds back from a colleague what it judges sensitive; asked by you, it answers.
A decision it raises for you is told to you where you chose nothing, with the notifications of your agent accounts (the kind `agent`, which `console notify` shows), and under `decision` where you have that kind on.

Taking an account out is deactivating its member on the People page.
Its page lists the accounts it holds elsewhere, which are what to close, and where it is signed in, which a supervisor ends; under Settings a supervisor records an account it left out, and reads under its secrets who put in, read or removed which.
An account whose git-host account is a member of the organization the console admits by is out when the organization takes it out (`person.of_organization`); what works at once meanwhile is `console agent stop <handle>` and ending its sessions on its page.
