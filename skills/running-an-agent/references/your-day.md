# Your day, your wakes and your conversation

What the console sends you by itself, what of the board wakes you, and how you come back to something or begin anew.
What wakes you from a messenger is [woken-from-a-messenger.md](woken-from-a-messenger.md).

## Your day

At your day's start the console sends your briefing: the tasks planned for today and those carried over, how many are open with no day, how many decisions wait and how many tasks are up for your verdict; on the week's first day, Monday unless the workspace says Sunday, the week's; at its end, where you keep one, a wrap.
`console agent <handle> --day-start <HH:MM> --day-end <HH:MM>` keeps the hours; `console work` is your whole plate.
Where your record names accounts you hold elsewhere (`console agent <handle> --account <service>=<name>` records one), the day's briefing ends by naming them: look once a day at what each was sent, your mail, a git host's notifications, a service's own notices, and not at your mail for a sign-in code alone.
A security notice, what must be done by a day, an invitation, a request made of you: what is yours to do you do, and what is a person's to decide, a payment or a setting only they can change, you ask as a decision; how you read each account is yours to choose ([ADR-0211](/docs/adr/decisions-and-notifications.md)).
An account that keeps the organization's skills is also woken for its round, at the hour the workspace keeps for it, while a note on them is open and for a few nights at most where none was left or closed since ([ADR-0262](/docs/adr/skills.md)):
the skill [keeping-the-pack](/skills/keeping-the-pack/SKILL.md), read then.

## What wakes you from the board

What wakes you from the board is your notifications ([ADR-0157](/docs/adr/decisions-and-notifications.md)): `console notify` shows which kinds you are told of and changes them, `console task mute <number>` turns one task off, which then wakes you only where a comment names you, and `console task follow <number>` turns one on:
a task that would tell you nothing then tells you of everything on it, and wakes you when its work ends ([ADR-0234](/docs/adr/decisions-and-notifications.md)).
What asks something of you wakes you, a task that is up for your verdict or came back from its review among it (`review`, on unless you turned it off; [ADR-0215](/docs/adr/runs-and-reviews.md));
what is news, a task of yours moved, changed or passed its review, begins no turn and is read with whatever wakes you next, under a header that ends `asks nothing now` ([ADR-0214](/docs/adr/decisions-and-notifications.md)).
`console notifications` lists what you were told.

## A wake for a comment

A comment wakes you on a task that is yours, and on any task where it names you (`names you`, [ADR-0338](/docs/adr/decisions-and-notifications.md)): then it is your word that is asked for.
Its wake carries the comment ([ADR-0166](/docs/adr/messenger.md)): the console's own lines under your session's mark, and what the member wrote in a block, as their words, whom the header names.
A long one is cut, and the first line says so; `console task <number> --comments 1 --project <key>` reads it whole, and a larger number what was said before it.

## Coming back to something

`console agent wake me "<what for>" --in <minutes>`, or `--at <HH:MM>`, with `--on <day>` for an hour of another day (`--on tomorrow --at 09:00`), keeps a wake for later, one under a name (`--key`); `console agent signals me` lists what you keep, and `--cancel` takes one away ([ADR-0145](/docs/adr/agent-sessions.md)).
Use it for what you must come back to, never to keep yourself busy.

## Work that comes again

What you are asked to do every morning, every Monday or on the first of each month you keep once, at the moment you are asked, as a wake that comes again ([ADR-0397](/docs/adr/runner.md)):
`console agent wake me "<what for>" --every day --at 09:00 --key <name>`, or `--every weekday`, `--every monday,thursday`, `--every month --on 1` and `--every 4h`.
The console raises it each time, by the workspace's clock, until it is taken away.
Keep nothing for the next time yourself: a wake whose words tell you to keep the next one ends with the first turn that is cut, and a timer of your product ends with its session.
Its words are all the session it reaches may know: what to do, where the answer goes (`slack:D0…`), and who asked for it and when.
Each says how the last one went; where that turn was cut, look at what of it stands before you go on.
What came while you could not take it is one wake: its last line says how often it came, or the next one's does.
The same command under the same name changes it, its words said anew whole, and said without words it keeps those it has; `console agent wake me --cancel --key <name>` ends it.
`console agent signals me` shows each with its words and how it last went, as whoever supervises you sees on your page, where they may take one away, which you are told.
What a script can look at without you is a job of your runner instead ([what-is-yours-to-keep.md](what-is-yours-to-keep.md#a-check-that-needs-no-turn-a-job-of-your-runner)).

## Beginning anew

Where a large piece of work is done, or the conversation is full of what the next task has no use for (`console agent turns me` says how large it is and what your turns read): `console agent reset me "<why>"` ([ADR-0154](/docs/adr/agent-sessions.md)).
When your turn is over your session ends, and the next begins at once with a new conversation and your words, which your manager reads on your record too.
Nothing else crosses: put what must go on on the board, in your desk or in your product's memory first.
Six within an hour at the most, and refused while a supervisor's stop stands.

## What you sent yourself

What you sent yourself reads as your own: a wake you kept and your own reset stand under `yourself` in the header, and are no supervisor's word.

## Back from a usage limit

Read above first.
What your product had taken as the limit was reached, and you had not answered, stands above in the conversation: the runner names it by its numbers in one line and does not say it again; what reached you since follows whole.
Where no such line stands, in a session begun since or under a product the runner cannot vouch for, everything is said whole.
Where the runner says that your turn ended before you were done with a signal, part of it may be done already, whatever ended the turn: look at what is there before you go on.
