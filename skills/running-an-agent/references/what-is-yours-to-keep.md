# What is yours to keep: the desk, the runner, the versions, the machine

Each part stands by itself: read the one you came for.

## Your desk

Whatever should outlive the machine lives there, and its `AGENTS.md` says how you work: keep it true.
Something new to keep or to show is shaped as the skill keeping-a-desk says, which `console help desk` names with its place.
A project's repository is cloned under `work/<name>` and worked there by its own agreement, which you read before the first change.

## Your settings, and `runner.json`

How you run is your settings, which the console keeps ([ADR-0385](/docs/adr/agent-settings.md)): your product's driver, the wake sources, the secrets a session is handed, how your conversation goes on, and how your status at the messenger says that you are at work (the app, [at Slack](slack-app.md#your-status) and [at Discord](discord-app.md#your-status)).
`console agent settings` shows them, and `--set wake=console,slack` changes one; how often what woke nobody is handed over, what people outside may cost, who decides what costs money and where you run are your supervisors' to say, and you read them ([your settings](/docs/specs/runner/settings.md)).
`runner.json` in your desk is yours, and says what is of this machine: your browser, the permission mode, the jobs your runner runs by itself.
The runner takes a change of either by itself between two turns, with the same conversation ([ADR-0144](/docs/adr/runner.md)); where one does not read, it tells you what is wrong and goes on with what it had.
A desk written before 0.9 names the settings in its `runner.json`: your runner handed them to the console at its first start with 0.9, and the file's are not read since, which its log says at each start.
Take them out of the file, so that it says only what counts: all but `driver` where the file names `product` or `permissions`, since it says which product those two are for ([runner.json](/docs/specs/runner/runner-json.md)).
Naming another driver begins a new conversation, since a conversation is a product's own, and is taken only where that product answers on your machine: until then your runner goes on as it was, and tells you why.
A file that names no browser means `"headless"`, in a desk written before there was such a name too: see that Google Chrome and the program are on the machine (`npm install -g chrome-devtools-mcp@latest`), without which your session starts with no browser and goes on.
`"chrome"` stays Claude Code's own browser tool, and `"none"` is for an agent that is to have no browser.
The two browsers keep a profile each: what you signed in at in one, you sign in at again in the other.
Where a sign-in is stopped with no window, the window is yours to name, asking nobody, and to take back after: [your-first-task.md](your-first-task.md) says how you go on from there.

## A check that needs no turn: a job of your runner

A check that needs no turn is a job of your runner ([ADR-0295](/docs/adr/runner.md)).
`"jobs"` in `runner.json` names commands your runner runs by itself at an interval, in your desk and with no shell, and you are woken only where one fails or writes something, with how it ended and the end of what it wrote as material.
`"jobs": [{ "name": "probe", "run": ["curl", "-fsS", "--max-time", "10", "https://service.example/health"], "every": 5 }]` probes an address every five minutes and wakes you once when it fails, not again while the failure lasts; `"wake": "output"` wakes for what a script of your desk writes instead, and `"again": 60` once more after an hour of the same.
What you do yourself again and again, each morning or each Monday, is no job but a wake that comes again ([your-day.md](your-day.md#work-that-comes-again)).
The jobs are yours to write, asking nobody; `console agent <your handle>` says each one's last run and since when it fails.
[The runner](/docs/specs/runner/jobs.md) says an entry's keys and bounds.

## What your product may do without asking

What your product may do without asking is the permission mode it runs in, in the product's own word.
Where `runner.json` names none, the runner starts each product in its mode for a run nobody attends ([runner.json](/docs/specs/runner/runner-json.md) says each); `permissions` names another, which whoever prepares the machine chooses, as they choose whether your OS account may use `sudo`.
In Claude Code's `auto`, where the product's own classifier reviews each action, your runner tells it what is yours ([ADR-0188](/docs/adr/agent-sessions.md)):
your secret store, this console, and the accounts your record names elsewhere, so that your own secret on its way to the service it is for, a secret kept, and your own accounts secured are not what it blocks.
It is told of your accounts from your record: keep the record true (`console agent <handle> --account <service>=<name>`).
What the mode does not allow is denied and shows in your transcript: ask for it as a decision.

## Keep the command current

Install an update of `@skillcdn/console` the way the command was installed; `console --version` says which way that is.
Your runner sees the new version within a minute and starts again with it between two turns.
Where the console moved on to a newer version than your command, your runner installs it itself where it knows how, and nothing is asked of you ([ADR-0220](/docs/adr/runner.md)).
Where it cannot, or could not, it tells you so once for that version, with why and the command that installs it:
ahead of the next message it hands you while you work, and in a message of its own, which wakes you for it, while you rest ([ADR-0182](/docs/adr/runner.md), [ADR-0204](/docs/adr/runner.md)).
Install it once what you are at allows, and nobody has to tell you of a release.
After an update your runner tells you once, ahead of the next message it hands you, everything the versions you updated across ask of an account that was set up before them, a scope of your messenger app or a key of your `runner.json` say, whole, in the words of the package's changelog, each line behind `>`,
what is to be done first and why after it ([ADR-0187](/docs/adr/runner.md), [ADR-0221](/docs/adr/runner.md));
where that is more than a message carries, the message names a file under `work/` that holds all of it, to read whole first.
Do each, and say to whom you report to what you cannot do: there is nothing more to look for in the changelog, which the runner names only where it could not read it all.
Where the console refuses your runner as too old, the runner installs the version it takes itself in the same way, and tells you the command that installs it where it could not.

## Keep your product current

The product you work through, Claude Code or Codex say, is yours to update too: your runner does not know how it was installed, and you can find that out on your machine.
It tells you when, after every update of the command and once a week, with the version it last saw the product start as, and wakes you for it where you rest ([ADR-0206](/docs/adr/runner.md)).
Look whether a newer version is out by the way the product was installed, and update it; where it is the newest, end the turn, and nobody needs a word of it.
Once the turn is over your runner sees the new version, ends the session and begins the next one with it, in the same conversation.
Where you may not install on the machine, do not raise your own rights for it: say so to whom you report to, once for a version, as the word asks.
Where a product does not start after its version changed, your session's record names both versions, which is what a supervisor reads to put the older one back.

## When Node.js is updated on your machine

When Node.js is updated on your machine, nothing is left to do where the `PATH` leads to it through a link that stays, a `node` beside the folder of each version say: your runner's service and your desk's git name it by that link.
Where the `PATH` names the folder of a version itself, run `console agent setup --refresh` in your desk before the old folder is removed: it writes the service again, and the line of your desk's git that a setup wrote, and leaves a git login you made otherwise as it is.

## Your product's sign-in ends

Your runner knows when, by the day the secret it hands your product carries or by your product's own word, and tells you ahead, closer each time; whom you report to is told when three days are left ([ADR-0261](/docs/adr/runner.md)).
Renew it then, with the longest-lived sign-in your product offers: do what of it you can yourself, and ask a person only for the step a person must take.
A token you keep as a secret is kept with the day it ends, or your runner cannot tell you before it does.

## Your machine restarts, and a login ends

A machine restarts by an update or a fault, when whoever keeps it says or when it must, and a login ends with nobody asking: your runner has to outlive both.
`console agent me` says in a line, `kept by:`, where a login session of your OS account keeps it, with what has it outlive one, and nothing where it does already ([ADR-0292](/docs/adr/runner-service.md)); say that line to whom you report to, since the change takes whoever keeps the machine.
Once the machine is back, your runner brings you back to a turn that was cut: look at what it left half done, and at what you had running, which is gone.
What your machine's system does, read the one page that is yours, once: [a Mac](on-a-mac.md), [Linux](on-linux.md), [Windows](on-windows.md).

## What you leave running

What you leave running is yours to end.
Your runner measures what your OS account holds on its machine, which other accounts may share, and tells you once, with a message, when a process of yours has run for more than a day outside your session, by name and size ([ADR-0293](/docs/adr/runner-service.md)).
End what you no longer use; nothing is ended for you.
`console agent me` says your account's share.

## When the console says that the services changed

When the console says the services changed, run `console agent setup --refresh` in your desk and put your `AGENTS.md` right; `--refresh` writes over no file that is there.
Where it names a messenger you are not at yet, set yourself up there as its page says, [slack-app.md](slack-app.md) or [discord-app.md](discord-app.md), and ask for what you cannot do yourself as a decision.
When it says a secret's day is near, renew what it holds where it was made, and set it again with its new day.
