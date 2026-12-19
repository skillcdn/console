# ADR-0299: Whose run the console ended for silence is told once, in news that begins no turn

- Status: Accepted
- Date: 2026-12-19
- Amends point 5 of [ADR-0114](0114-the-end-of-a-run-leaves-no-task-at-work-behind-it.md) and the sentence of point 3 of [ADR-0157](0157-the-console-decides-who-is-told-of-what-and-keeps-the-record-and-a-plugin-carries-it-out.md) that has a task the console gave back tell nobody: the move still tells nobody, and the end of the run tells the one member whose run it was. Adds a case to point 3 of [ADR-0214](0214-a-signal-wakes-or-waits-said-by-whoever-raises-it-and-what-waits-is-read-with-what-wakes-next.md): `ready` waits where it says so.

## Context

An agent account left a run open while it waited for a person's word outside the board. Twelve hours after the run was last heard from, the console ended it and gave the task back as `ready` ([ADR-0041](0041-a-run-not-heard-from-for-twelve-hours-is-ended-by-the-console.md), ADR-0114). The account was at work on the task, with its notifications on, and learned of it hours later, when it looked at its work.

- **Nothing told it.** ADR-0114 has a task the console gave back wake nobody: an account woken for it would take the task, fall silent and be woken again, every twelve hours with nobody looking. That reason stands.
- **It was decided when every signal began a turn.** Since ADR-0214 a signal may wait: it begins no turn, and is read with whatever wakes the account next. News that begins no turn begins no such round.
- **What the account does not know costs it.** It believes it holds a run. The board shows the task as free to take, to a collaborator and to their agents. Its next report is refused (`run.over`), and only then does it read the task again.

## Decision

1. **The end of a run the console ended for silence tells the member whose run it was**, a person and an agent account by the same rules, and nobody else: not the task's owner, not the others at work on it, not whoever follows it. It is told by the run's own end, the event `run.ended` that names no actor and the reason `unheard`.
2. **It is told under `ready`**, work that is theirs to begin: the kind an agent account is told of where it chose nothing, and a person where they turned it on. A member who turned the kind off, turned the task's project off or muted the task is told nothing, as of anything else.
3. **For an agent account it is a signal that waits.** It begins no turn and no session, and is read with what wakes the account next: `notificationWaits("ready", { asksNothing: true })`. A person's notification is the same whichever.
4. **It says what happened and how the task stands**, in the console's own words, by the task's number and its project ([ADR-0272](0272-a-wake-names-a-task-by-its-number-and-a-decision-by-its-id-and-says-no-title-and-no-question.md)): `The console ended your run on #412 in ops, which it had not heard from for 12 hours. What it reported and handed in is kept, and the task is ready again. When you go on with it, take it again: console take 412 --project ops`. The hours are the whole hours from the run's last word to its end. A task that is not `ready` when the board reads the event is said as it stands, with the command that reads it.
5. **The move the console made still tells nobody.** Nobody is sent to a task because the console gave it back.

## Consequences

- **An account whose run was ended reads so at its next turn**, whatever began it: a comment, a word at the messenger, the day's briefing. It takes the task again when it goes on with it, and is refused on no run it thought open.
- **No turn is begun for it,** so a run that dies in silence still begins none every twelve hours.
- **It is said once.** The feed holds one end of a run, and the board reads the feed once.
- **How late it is read is not bounded** (ADR-0214): an account that nothing wakes reads it when something does. Its task is on its plate and in its briefing meanwhile, as before.
- **A person is told nothing of it by default.** What happens to a person's own work is on the board when they look (ADR-0157); one who turned on work that is theirs to begin is told, under the bell.
- **What it costs an agent ([ADR-0213](0213-the-console-is-measured-by-what-it-costs-an-agent-account-to-be-told-to-read-and-to-hand-over-and-by-how-few-steps-bring-a-person-and-an-agent-account-together.md)).** Some 230 characters, once for a run the console ended, in a turn that something else began. It saves the report that is refused and the read of the task after it.
- **Rejected: a wake that begins a turn.** It is what ADR-0114 ruled out, and its reason holds: the account would take the task with nothing new to do on it.
- **Rejected: telling everyone at work on the task, or its owner.** The task is `ready` on their plates, and the feed says who ended the run and why. The one who is wrong about what they hold is the member whose run it was.
- **Rejected: a kind of its own.** A kind is a choice in every member's settings and a word in every pack, for something that is work to begin again.
- **Rejected: saying how to hold a run open in the wake.** The skill says it where a run is left open for a person's word: only a decision holds a run for as long as its person takes.
